//! Vom Aufnahmestrom (beliebig große Stücke, bei Funkstille gar nichts) zu gleichmäßigen 20-ms-Opus-Paketen.
use opus2::{Application, Bitrate, Channels, Encoder, Signal};
use std::time::{Duration, Instant};

pub const SAMPLE_RATE: u32 = 48_000;
pub const CHANNELS: usize = 2;
/// Werte (beide Kanäle verschachtelt) in einem Paket von 20 ms.
pub const FRAME_SAMPLES: usize = 960 * CHANNELS;
pub const FRAME: Duration = Duration::from_millis(20);
/// So lange darf die Aufnahme schweigen, bevor Stille nachgeschoben wird.
const QUIET_AFTER: Duration = Duration::from_millis(60);
/// Nach einem Hänger des Rechners nicht beliebig viel Stille nachholen.
const MAX_CATCH_UP: u32 = 5;

/// Sammelt Aufnahmestücke zu ganzen Paketen. Getaktet wird von der Aufnahme selbst (kein Auseinanderlaufen zweier
/// Uhren); nur wenn sie schweigt (Windows liefert dann nichts), füllt `tick` im Takt mit Stille auf.
pub struct Framer {
    buffer: Vec<f32>,
    last_input: Instant,
    silence_due: Option<Instant>,
}

impl Framer {
    pub fn new(now: Instant) -> Self {
        Self {
            buffer: Vec::with_capacity(FRAME_SAMPLES * 4),
            last_input: now,
            silence_due: None,
        }
    }

    pub fn push(&mut self, samples: &[f32], now: Instant) -> Vec<Vec<f32>> {
        if samples.is_empty() {
            return Vec::new();
        }
        self.last_input = now;
        self.silence_due = None;
        self.buffer.extend_from_slice(samples);
        let mut frames = Vec::new();
        while self.buffer.len() >= FRAME_SAMPLES {
            frames.push(self.buffer.drain(..FRAME_SAMPLES).collect());
        }
        frames
    }

    pub fn tick(&mut self, now: Instant) -> Vec<Vec<f32>> {
        if now.duration_since(self.last_input) < QUIET_AFTER {
            return Vec::new();
        }
        let mut frames = Vec::new();
        let mut due = *self.silence_due.get_or_insert(now);
        while due <= now && (frames.len() as u32) < MAX_CATCH_UP {
            // ein angefangenes Paket zuerst mit Stille vollmachen, damit nichts davon verloren geht
            let mut frame = std::mem::take(&mut self.buffer);
            frame.resize(FRAME_SAMPLES, 0.0);
            frames.push(frame);
            due += FRAME;
        }
        self.silence_due = Some(if due <= now { now + FRAME } else { due });
        frames
    }
}

/// Lautstärke anwenden und begrenzen (über 100 % darf es nicht krachend überlaufen). Liefert den Spitzenpegel 0…1.
pub fn apply_gain(frame: &mut [f32], gain: f32) -> f32 {
    let mut peak = 0f32;
    for s in frame.iter_mut() {
        let v = if s.is_finite() {
            (*s * gain).clamp(-1.0, 1.0)
        } else {
            0.0
        };
        *s = v;
        peak = peak.max(v.abs());
    }
    peak
}

pub struct OpusEncoder {
    inner: Encoder,
}

impl OpusEncoder {
    pub fn new(bitrate_kbps: u32) -> Result<Self, String> {
        let mut inner = Encoder::new(SAMPLE_RATE, Channels::Stereo, Application::Audio)
            .map_err(|e| e.to_string())?;
        inner.set_signal(Signal::Music).map_err(|e| e.to_string())?;
        let mut me = Self { inner };
        me.set_bitrate(bitrate_kbps)?;
        Ok(me)
    }
    pub fn set_bitrate(&mut self, kbps: u32) -> Result<(), String> {
        self.inner
            .set_bitrate(Bitrate::Bits(kbps.clamp(32, 256) as i32 * 1000))
            .map_err(|e| e.to_string())
    }
    pub fn encode(&mut self, frame: &[f32]) -> Result<Vec<u8>, String> {
        if frame.len() != FRAME_SAMPLES {
            return Err(format!(
                "Paket hat {} statt {FRAME_SAMPLES} Werte",
                frame.len()
            ));
        }
        self.inner
            .encode_vec_float(frame, 4000)
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use opus2::Decoder;

    #[test]
    fn framer_baut_ganze_pakete_aus_beliebigen_stuecken() {
        let t = Instant::now();
        let mut f = Framer::new(t);
        let input: Vec<f32> = (0..FRAME_SAMPLES * 3 + 10).map(|i| i as f32).collect();
        let mut out = Vec::new();
        for chunk in input.chunks(441 * 2) {
            out.extend(f.push(chunk, t));
        }
        assert_eq!(out.len(), 3);
        assert_eq!(out.concat(), input[..FRAME_SAMPLES * 3]);
    }

    #[test]
    fn framer_fuellt_funkstille_im_takt_ohne_nachholflut() {
        let t = Instant::now();
        let ms = |n| t + Duration::from_millis(n);
        let mut f = Framer::new(t);
        f.push(&vec![0.5; 100], t);
        assert!(f.tick(ms(59)).is_empty());
        let first = f.tick(ms(60));
        assert_eq!(first.len(), 1);
        assert_eq!((first[0][0], first[0][99], first[0][100]), (0.5, 0.5, 0.0)); // Angefangenes geht nicht verloren
        let mut sent = 0;
        for step in 1..=100u64 {
            sent += f.tick(ms(60 + step * 10)).len();
        }
        assert_eq!(sent, 50); // eine Sekunde Stille = 50 Pakete
        assert_eq!(f.tick(ms(60_000)).len(), MAX_CATCH_UP as usize);
        assert!(f.tick(ms(60_001)).is_empty());
        assert_eq!(f.push(&vec![0.1; FRAME_SAMPLES], ms(60_010)).len(), 1);
        assert!(f.tick(ms(60_040)).is_empty()); // Ton da: keine Stille dazwischen
    }

    #[test]
    fn lautstaerke_begrenzt_und_vertraegt_unsinn() {
        let mut frame = vec![0.5, -0.9, f32::NAN, f32::INFINITY];
        assert_eq!(apply_gain(&mut frame, 2.0), 1.0);
        assert_eq!(frame, vec![1.0, -1.0, 0.0, 0.0]);
        assert_eq!(apply_gain(&mut [0.4, -0.2], 0.5), 0.2);
    }

    #[test]
    fn opus_stereo_rundlauf_behaelt_den_ton() {
        let mut enc = OpusEncoder::new(128).unwrap();
        let mut dec = Decoder::new(SAMPLE_RATE, Channels::Stereo).unwrap();
        let mut energy = [0f32; 2];
        let mut bytes = 0;
        for n in 0..50 {
            // links Ton, rechts Stille: die Kanäle dürfen nicht vermischt werden
            let frame: Vec<f32> = (0..FRAME_SAMPLES)
                .map(|i| {
                    if i % 2 == 0 {
                        ((n * 960 + i / 2) as f32 * 440.0 * std::f32::consts::TAU / 48_000.0).sin()
                            * 0.5
                    } else {
                        0.0
                    }
                })
                .collect();
            let packet = enc.encode(&frame).unwrap();
            assert!(packet.len() > 2 && packet.len() < 4000);
            bytes += packet.len();
            let mut pcm = vec![0f32; FRAME_SAMPLES];
            assert_eq!(dec.decode_float(&packet, &mut pcm, false).unwrap(), 960);
            if n > 5 {
                for pair in pcm.chunks(2) {
                    energy[0] += pair[0] * pair[0];
                    energy[1] += pair[1] * pair[1];
                }
            }
        }
        assert!(energy[0] > 100.0 * energy[1], "{energy:?}");
        assert!(bytes < 25_000, "eine Sekunde bei 128 kbit/s: {bytes} Bytes");
        assert!(enc.encode(&[0.0; 100]).is_err());
    }
}
