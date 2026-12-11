//! Aufnahme über Core-Audio-Prozess-Taps (macOS ab 14.4). Die Aufrufe selbst stehen in native/macos_tap.m, welche Prozesse
//! gemeint sind, entscheidet `relay_core::procs`.
use crate::settings::Selection;
use crate::shared::Shared;
use relay_core::apps::App;
use relay_core::audio::{apply_gain, Framer, OpusEncoder};
use relay_core::procs::{apps, excluded, of_app, AudioProcess};
use relay_core::resample::Resampler;
use relay_core::switch::Run;
use std::ffi::{c_char, c_void, CStr};
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::{error::TrySendError, Sender};

const RECHECK: Duration = Duration::from_secs(1);
/// So lange nur Nullen, obwohl das Gewählte spielt: dann fehlt vermutlich die Freigabe.
const SILENT_WARNING: Duration = Duration::from_secs(5);
/// Höchstens eine Sekunde Rückstand puffern (verschränktes Stereo)
const MAX_QUEUED: usize = 192_000 * 2;
const MAX_PROCESSES: usize = 512;

// muss zu den Gegenstücken in macos_tap.m passen
#[repr(C)]
#[derive(Clone, Copy)]
struct RawProcess {
    object: u32,
    pid: i32,
    owner: i32,
    playing: i32,
    regular: i32,
    name: [c_char; 256],
    bundle: [c_char; 256],
}

type Samples = extern "C" fn(*mut c_void, *const f32, u32, u32);

extern "C" {
    fn relay_processes(out: *mut RawProcess, capacity: i32, status: *mut i32) -> i32;
    fn relay_output_device(out: *mut c_char, capacity: i32) -> i32;
    fn relay_tap_open(
        objects: *const u32,
        count: i32,
        exclude: i32,
        mute: i32,
        callback: Samples,
        context: *mut c_void,
        rate: *mut f64,
        status: *mut i32,
        step: *mut i32,
    ) -> *mut c_void;
    fn relay_tap_close(tap: *mut c_void);
}

fn text(raw: &[c_char]) -> String {
    // SAFETY: die C-Seite schließt jeden Text mit 0 ab
    unsafe { CStr::from_ptr(raw.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

fn processes() -> Result<Vec<AudioProcess>, String> {
    let empty = RawProcess {
        object: 0,
        pid: 0,
        owner: 0,
        playing: 0,
        regular: 0,
        name: [0; 256],
        bundle: [0; 256],
    };
    let mut raw = vec![empty; MAX_PROCESSES];
    let mut status = 0;
    // SAFETY: Puffer und Länge passen zusammen
    let count = unsafe { relay_processes(raw.as_mut_ptr(), MAX_PROCESSES as i32, &mut status) };
    if count < 0 {
        return Err(relay_core::i18n::tf("capture.appsNotReadStatus", &[("status", &status.to_string())]));
    }
    Ok(raw[..count as usize]
        .iter()
        .map(|p| AudioProcess {
            object: p.object,
            pid: p.pid as u32,
            owner: p.owner as u32,
            name: text(&p.name),
            bundle: text(&p.bundle),
            playing: p.playing != 0,
            regular: p.regular != 0,
        })
        .collect())
}

fn output_device() -> String {
    let mut raw = [0 as c_char; 256];
    // SAFETY: Puffer und Länge passen zusammen
    if unsafe { relay_output_device(raw.as_mut_ptr(), raw.len() as i32) } == 0 {
        return String::new();
    }
    text(&raw)
}

/// Lässt sich auf diesem System aufnehmen? Die Mindestversion stellt schon das Paket sicher.
pub fn check() -> Result<(), String> {
    Ok(())
}

pub fn list_apps() -> Result<Vec<App>, String> {
    Ok(apps(&processes()?, std::process::id()))
}

/// Alles, wovon ein Tap abhängt: ändert sich etwas, wird er neu angelegt.
#[derive(Clone, PartialEq)]
struct Wanted {
    objects: Vec<u32>,
    exclude: bool,
    mute: bool,
    output: String,
}

/// Was aufgenommen werden soll (`None`: das gewählte Programm läuft nicht) und ob davon gerade etwas spielt.
fn wanted(selection: &Selection, mute: bool) -> Result<(Option<Wanted>, bool), String> {
    let list = processes()?;
    let own = std::process::id();
    let (objects, exclude) = match selection {
        Selection::App { name, pid } => (of_app(&list, name, *pid), false),
        Selection::AllExceptDiscord => (excluded(&list, own, true), true),
        Selection::All => (excluded(&list, own, false), true),
    };
    if !exclude && objects.is_empty() {
        return Ok((None, false));
    }
    let playing = list
        .iter()
        .any(|p| p.playing && objects.contains(&p.object) != exclude);
    let target = Wanted {
        objects,
        exclude,
        mute: mute && !exclude,
        output: output_device(),
    };
    Ok((Some(target), playing))
}

type Queue = Mutex<Vec<f32>>;

/// Läuft im Audio-Thread von Core Audio: nur kopieren, auf Stereo bringen.
extern "C" fn on_samples(context: *mut c_void, samples: *const f32, frames: u32, channels: u32) {
    if context.is_null() || samples.is_null() || channels == 0 {
        return;
    }
    // SAFETY: `context` ist die Warteschlange des Taps und lebt, bis er geschlossen ist; die Länge nennt die C-Seite
    let (queue, input) = unsafe {
        (
            &*(context as *const Queue),
            std::slice::from_raw_parts(samples, frames as usize * channels as usize),
        )
    };
    let Ok(mut queue) = queue.lock() else { return };
    if queue.len() >= MAX_QUEUED {
        return;
    }
    let channels = channels as usize;
    for frame in input.chunks_exact(channels) {
        queue.push(frame[0]);
        queue.push(frame[1.min(channels - 1)]);
    }
}

struct Tap {
    handle: *mut c_void,
    queue: Box<Queue>,
    resampler: Option<Resampler>,
}

impl Tap {
    fn open(target: &Wanted) -> Result<Self, String> {
        let queue: Box<Queue> = Box::new(Mutex::new(Vec::new()));
        let (mut rate, mut status, mut step) = (0f64, 0i32, 0i32);
        // SAFETY: die Warteschlange bleibt an ihrer Adresse, bis `drop` den Tap geschlossen hat
        let handle = unsafe {
            relay_tap_open(
                target.objects.as_ptr(),
                target.objects.len() as i32,
                i32::from(target.exclude),
                i32::from(target.mute),
                on_samples,
                &*queue as *const Queue as *mut c_void,
                &mut rate,
                &mut status,
                &mut step,
            )
        };
        if handle.is_null() {
            return Err(relay_core::i18n::tf("capture.failedStep", &[("step", &step.to_string()), ("status", &status.to_string())]));
        }
        Ok(Self {
            handle,
            queue,
            resampler: Resampler::new(rate.round() as u32),
        })
    }

    /// Was seit dem letzten Mal ankam, als 48-kHz-Stereo.
    fn read(&mut self) -> Vec<f32> {
        let raw = self
            .queue
            .lock()
            .map(|mut q| std::mem::take(&mut *q))
            .unwrap_or_default();
        match &mut self.resampler {
            None => raw,
            Some(r) => {
                let mut out = Vec::with_capacity(raw.len() * 2);
                r.push(&raw, &mut out);
                out
            }
        }
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        // SAFETY: gültiger Tap, wird genau einmal geschlossen; danach ruft die C-Seite nicht mehr zurück
        unsafe { relay_tap_close(self.handle) }
    }
}

/// Läuft in einem eigenen Thread, bis dieser Lauf beendet wird. Schickt fertige Opus-Pakete an die Verbindung.
pub fn run(shared: Shared, this: Run, audio: Sender<Vec<u8>>) {
    let note = |text: String| {
        if let Ok(mut n) = shared.note.lock() {
            *n = text
        }
    };
    let mut bitrate = shared.bitrate.load(Ordering::Relaxed);
    let mut encoder = match OpusEncoder::new(bitrate) {
        Ok(e) => e,
        Err(e) => return note(format!("Opus: {e}")),
    };
    let mut framer = Framer::new(Instant::now());
    let mut tap: Option<(Wanted, Tap)> = None;
    let mut checked: Option<(Instant, Option<Selection>, bool)> = None;
    let mut playing = false;
    let mut heard = Instant::now();
    let mut warned = false;

    while this.active() {
        let selection = shared.selection.lock().ok().and_then(|s| s.clone());
        let mute = shared.silence.load(Ordering::SeqCst);
        let due = checked.as_ref().is_none_or(|(at, old, muted)| {
            at.elapsed() >= RECHECK || *old != selection || *muted != mute
        });
        if due {
            checked = Some((Instant::now(), selection.clone(), mute));
            match selection.as_ref().map(|s| wanted(s, mute)) {
                Some(Ok((Some(target), now_playing))) => {
                    playing = now_playing;
                    if tap.as_ref().map(|(t, _)| t) != Some(&target) {
                        tap = None; // erst den alten schließen, sonst bliebe das Original kurz doppelt erfasst
                        match Tap::open(&target) {
                            Ok(opened) => {
                                tap = Some((target, opened));
                                heard = Instant::now();
                                warned = false;
                                note(String::new())
                            }
                            Err(e) => note(e),
                        }
                    }
                }
                Some(Ok((None, _))) | None => {
                    tap = None;
                    note(relay_core::i18n::t("capture.appNotRunning"))
                }
                Some(Err(e)) => note(e),
            }
        }

        std::thread::sleep(Duration::from_millis(5));
        let samples = tap.as_mut().map(|(_, t)| t.read()).unwrap_or_default();
        if !playing || samples.iter().any(|&s| s != 0.0) {
            heard = Instant::now();
            if warned {
                warned = false;
                note(String::new())
            }
        } else if tap.is_some() && !warned && heard.elapsed() >= SILENT_WARNING {
            warned = true;
            note(relay_core::i18n::t("capture.onlySilence"));
        }

        let now = Instant::now();
        let mut frames = framer.push(&samples, now);
        frames.extend(framer.tick(now));
        let rate = shared.bitrate.load(Ordering::Relaxed);
        if rate != bitrate && encoder.set_bitrate(rate).is_ok() {
            bitrate = rate
        }
        let volume = f32::from_bits(shared.volume.load(Ordering::Relaxed));
        for mut frame in frames {
            apply_gain(&mut frame, volume);
            // Soundboard nach Lautstärke: die Klänge werden weder verstärkt noch leiser
            let peak = shared.board.mix_into(&mut frame);
            shared
                .level
                .store((peak * 1000.0) as u32, Ordering::Relaxed);
            match encoder.encode(&frame) {
                // voll = die Leitung kommt nicht nach: verwerfen, nicht aufstauen
                Ok(packet) => {
                    if let Err(TrySendError::Closed(_)) = audio.try_send(packet) {
                        this.end()
                    }
                }
                Err(e) => note(format!("Opus: {e}")),
            }
        }
    }
    shared.board.clear();
    shared.level.store(0, Ordering::Relaxed);
}
