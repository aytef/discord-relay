//! Aufnahme über WASAPI „Process Loopback“: der Ton eines Programms (samt Unterprozessen) oder alles außer einem.
use crate::settings::Selection;
use relay_core::apps::{find_root, group, App, Process};
use relay_core::audio::{apply_gain, Framer, OpusEncoder, CHANNELS, SAMPLE_RATE};
use relay_core::mute::Boost;
use relay_core::switch::{Run, Switch};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use tokio::sync::mpsc::{error::TrySendError, Sender};
use wasapi::{
    initialize_mta, AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, Handle,
    SampleType, SessionState, StreamMode, WaveFormat,
};

const DISCORD: [&str; 3] = ["Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe"];
const RECHECK: Duration = Duration::from_secs(2);

pub fn processes(system: &mut System) -> HashMap<u32, Process> {
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    system
        .processes()
        .iter()
        .map(|(pid, p)| {
            let pid = pid.as_u32();
            (
                pid,
                Process {
                    pid,
                    parent: p.parent().map(|x| x.as_u32()),
                    name: p.name().to_string_lossy().into_owned(),
                },
            )
        })
        .collect()
}

/// Programme mit Audio-Sitzung auf einem der aktiven Ausgabegeräte, spielende zuerst.
pub fn list_apps() -> Result<Vec<App>, String> {
    // eigener Thread: COM lässt sich auf einem Thread nur in einer Betriebsart starten
    std::thread::spawn(|| -> Result<Vec<App>, String> {
        let _ = initialize_mta();
        let err = |e: wasapi::WasapiError| e.to_string();
        let devices = DeviceEnumerator::new()
            .map_err(err)?
            .get_device_collection(Direction::Render)
            .map_err(err)?;
        let mut found = Vec::new();
        for d in 0..devices.get_nbr_devices().map_err(err)? {
            // ein Gerät, das sich nicht befragen lässt, darf die anderen nicht verdecken
            let Ok(sessions) = devices
                .get_device_at_index(d)
                .and_then(|x| x.get_iaudiosessionmanager())
                .and_then(|m| m.get_audiosessionenumerator())
            else {
                continue;
            };
            for i in 0..sessions.get_count().unwrap_or(0) {
                let Ok(session) = sessions.get_session(i) else {
                    continue;
                };
                let Ok(state) = session.get_state() else {
                    continue;
                };
                if state == SessionState::Expired {
                    continue;
                }
                if let Ok(pid) = session.get_process_id() {
                    found.push((pid, state == SessionState::Active))
                }
            }
        }
        Ok(group(
            &found,
            &processes(&mut System::new()),
            std::process::id(),
        ))
    })
    .join()
    .map_err(|_| "Programme konnten nicht gelesen werden".to_string())?
}

/// Welchen Prozess aufnehmen bzw. ausschließen? `None`: das gewählte Programm läuft gerade nicht.
pub fn resolve(selection: &Selection, table: &HashMap<u32, Process>) -> Option<(u32, bool)> {
    match selection {
        Selection::App { name, pid } => match table.get(pid) {
            Some(p) if p.name.eq_ignore_ascii_case(name) => Some((*pid, true)),
            _ => find_root(name, table).map(|pid| (pid, true)), // Programm neu gestartet
        },
        // Windows kann nur EINEN Prozessbaum ausschließen. Ohne laufendes Discord: nur uns selbst (wir spielen nichts ab)
        Selection::AllExceptDiscord => Some((
            DISCORD
                .iter()
                .find_map(|n| find_root(n, table))
                .unwrap_or_else(std::process::id),
            false,
        )),
        Selection::All => Some((std::process::id(), false)),
    }
}

struct Stream {
    client: AudioClient,
    reader: AudioCaptureClient,
    event: Handle,
}

impl Stream {
    fn open(pid: u32, include: bool) -> Result<Self, wasapi::WasapiError> {
        // `include = false` bedeutet in der Bibliothek: alles AUSSER diesem Prozessbaum
        let mut client = AudioClient::new_application_loopback_client(pid, include)?;
        let format = WaveFormat::new(
            32,
            32,
            SampleType::Float,
            SAMPLE_RATE as usize,
            CHANNELS,
            None,
        );
        client.initialize_client(
            &format,
            Direction::Capture,
            StreamMode::EventsShared {
                autoconvert: true,
                buffer_duration_hns: 0,
            },
            None,
        )?;
        let event = client.set_get_eventhandle()?;
        let reader = client.get_audiocaptureclient()?;
        client.start_stream()?;
        Ok(Self {
            client,
            reader,
            event,
        })
    }

    fn read(&self, bytes: &mut VecDeque<u8>) -> Result<(), wasapi::WasapiError> {
        while self.reader.get_next_packet_size()?.unwrap_or(0) > 0 {
            self.reader.read_from_device_to_deque(bytes)?;
        }
        Ok(())
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        let _ = self.client.stop_stream();
    }
}

#[derive(Clone)]
pub struct Shared {
    pub switch: Switch,
    pub selection: Arc<Mutex<Option<Selection>>>,
    /// f32 als Bits
    pub volume: Arc<AtomicU32>,
    pub bitrate: Arc<AtomicU32>,
    /// „hier stumm“: so viel verstärken (f32-Bits, 0 = nicht)
    pub boost: Arc<AtomicU32>,
    /// Spitzenpegel 0…1000 für die Anzeige
    pub level: Arc<AtomicU32>,
    /// Was die Aufnahme gerade tut, für die Anzeige
    pub note: Arc<Mutex<String>>,
}

/// Läuft in einem eigenen Thread, bis dieser Lauf beendet wird. Schickt fertige Opus-Pakete an die Verbindung.
pub fn run(shared: Shared, this: Run, audio: Sender<Vec<u8>>) {
    let _ = initialize_mta();
    let note = |text: String| *shared.note.lock().unwrap() = text;
    let mut bitrate = shared.bitrate.load(Ordering::Relaxed);
    let mut encoder = match OpusEncoder::new(bitrate) {
        Ok(e) => e,
        Err(e) => return note(format!("Opus: {e}")),
    };
    let mut system = System::new();
    let mut framer = Framer::new(Instant::now());
    let mut boost = Boost::default();
    let mut warned = false;
    let mut stream: Option<((u32, bool), Stream)> = None;
    let mut bytes: VecDeque<u8> = VecDeque::new();
    let mut checked: Option<(Instant, Option<Selection>)> = None;

    while this.active() {
        let selection = shared.selection.lock().unwrap().clone();
        let due = checked
            .as_ref()
            .is_none_or(|(at, old)| at.elapsed() >= RECHECK || *old != selection);
        if due {
            checked = Some((Instant::now(), selection.clone()));
            let target = selection
                .as_ref()
                .and_then(|s| resolve(s, &processes(&mut system)));
            if stream.as_ref().map(|(t, _)| *t) != target {
                stream = None;
                bytes.clear();
                match target.map(|t| (t, Stream::open(t.0, t.1))) {
                    Some((t, Ok(s))) => {
                        stream = Some((t, s));
                        note(String::new())
                    }
                    Some((_, Err(e))) => note(format!("Aufnahme nicht möglich: {e}")),
                    None => {
                        note("Das gewählte Programm läuft gerade nicht. Ich warte darauf.".into())
                    }
                }
            }
        }

        match &stream {
            Some((_, s)) => {
                // Zeitüberschreitung heißt nur: gerade kein Ton
                let _ = s.event.wait_for_event(10);
                if let Err(e) = s.read(&mut bytes) {
                    note(format!("Aufnahme unterbrochen: {e}"));
                    stream = None;
                    checked = None;
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            None => std::thread::sleep(Duration::from_millis(10)),
        }

        let whole = bytes.len() / 4 * 4;
        let raw: Vec<u8> = bytes.drain(..whole).collect();
        let samples: Vec<f32> = raw
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        let now = Instant::now();
        let mut frames = framer.push(&samples, now);
        frames.extend(framer.tick(now));

        let wanted = shared.bitrate.load(Ordering::Relaxed);
        if wanted != bitrate && encoder.set_bitrate(wanted).is_ok() {
            bitrate = wanted
        }
        let volume = f32::from_bits(shared.volume.load(Ordering::Relaxed));
        let factor = f32::from_bits(shared.boost.load(Ordering::SeqCst));
        for mut frame in frames {
            boost.apply(&mut frame, Some(factor), now);
            if boost.gave_up() != warned {
                warned = boost.gave_up();
                note(if warned {
                    "„hier stumm“ wirkt auf diesem PC nicht wie erwartet. Bitte ausschalten.".into()
                } else {
                    String::new()
                });
            }
            let peak = apply_gain(&mut frame, volume);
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
    shared.level.store(0, Ordering::Relaxed);
}
