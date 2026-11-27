//! Abtastrate auf 48 kHz bringen. macOS liefert den Ton in der Rate des Ausgabegeräts (oft 48, aber auch 44,1 oder 96 kHz).
//! Gefensterter Sinus mit vorberechneter Tabelle; beim Heruntertakten wird zugleich passend gefiltert.
use crate::audio::SAMPLE_RATE;
use std::f64::consts::PI;

const HALF: usize = 16;
const TAPS: usize = HALF * 2;
const PHASES: usize = 512;

pub struct Resampler {
    /// Eingabewerte je Ausgabewert
    step: f64,
    table: Vec<[f32; TAPS]>,
    pending: Vec<[f32; 2]>,
    position: f64,
}

impl Resampler {
    /// `None`: nichts umzurechnen.
    pub fn new(from_hz: u32) -> Option<Self> {
        if from_hz == SAMPLE_RATE || from_hz == 0 {
            return None;
        }
        let step = f64::from(from_hz) / f64::from(SAMPLE_RATE);
        // etwas unter der halben (kleineren) Rate abschneiden, sonst spiegeln sich hohe Töne
        let cutoff = (1.0 / step).min(1.0) * 0.95;
        let table = (0..=PHASES)
            .map(|phase| {
                let mut row = [0f64; TAPS];
                for (k, value) in row.iter_mut().enumerate() {
                    let t = k as f64 - (HALF - 1) as f64 - phase as f64 / PHASES as f64;
                    let x = PI * cutoff * t;
                    let sinc = if x.abs() < 1e-9 { 1.0 } else { x.sin() / x };
                    let w = PI * t / HALF as f64;
                    let window = 0.42 + 0.5 * w.cos() + 0.08 * (2.0 * w).cos();
                    *value = sinc * window;
                }
                let sum: f64 = row.iter().sum();
                row.map(|v| (v / sum) as f32)
            })
            .collect();
        Some(Self {
            step,
            table,
            pending: vec![[0.0; 2]; HALF - 1],
            position: (HALF - 1) as f64,
        })
    }

    /// Verschränktes Stereo hinein, verschränktes Stereo mit 48 kHz heraus. Stückelung der Eingabe ist egal.
    pub fn push(&mut self, input: &[f32], output: &mut Vec<f32>) {
        self.pending
            .extend(input.chunks_exact(2).map(|f| [f[0], f[1]]));
        loop {
            let center = self.position as usize;
            if center + HALF >= self.pending.len() {
                break;
            }
            let phase = ((self.position - center as f64) * PHASES as f64).round() as usize;
            let mut sample = [0f32; 2];
            let window = &self.pending[center + 1 - HALF..center + 1 + HALF];
            for (weight, frame) in self.table[phase].iter().zip(window) {
                sample[0] += weight * frame[0];
                sample[1] += weight * frame[1];
            }
            output.extend_from_slice(&sample);
            self.position += self.step;
        }
        let used = (self.position as usize + 1).saturating_sub(HALF);
        let used = used.min(self.pending.len());
        self.pending.drain(..used);
        self.position -= used as f64;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(hz: f64, rate: u32, frames: usize) -> Vec<f32> {
        (0..frames)
            .flat_map(|i| {
                let v = (2.0 * PI * hz * i as f64 / f64::from(rate)).sin() as f32 * 0.5;
                [v, -v]
            })
            .collect()
    }
    fn rms(samples: &[f32]) -> f64 {
        let middle = &samples[400..samples.len() - 400];
        (middle.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>() / middle.len() as f64).sqrt()
    }
    fn run(rate: u32, input: &[f32], chunk: usize) -> Vec<f32> {
        let mut r = Resampler::new(rate).unwrap();
        let mut out = Vec::new();
        for part in input.chunks(chunk * 2) {
            r.push(part, &mut out);
        }
        out
    }

    #[test]
    fn gleiche_rate_braucht_nichts() {
        assert!(Resampler::new(48_000).is_none());
        assert!(Resampler::new(0).is_none());
    }

    #[test]
    fn laenge_pegel_und_tonhoehe_bleiben() {
        for rate in [44_100u32, 88_200, 96_000, 24_000] {
            let out = run(rate, &sine(1000.0, rate, rate as usize), 512);
            let frames = out.len() / 2;
            assert!((47_950..=48_000).contains(&frames), "{rate}: {frames}");
            assert!((rms(&out) - 0.3536).abs() < 0.004, "{rate}: {}", rms(&out));
            // Nulldurchgänge: 1000 Hz bleiben 1000 Hz
            let left: Vec<f32> = out.iter().step_by(2).copied().collect();
            let rising = left
                .windows(2)
                .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
                .count();
            assert!((996..=1001).contains(&rising), "{rate}: {rising}");
            assert!(out.chunks(2).all(|f| (f[0] + f[1]).abs() < 1e-6), "Kanäle");
        }
    }

    #[test]
    fn stueckelung_aendert_nichts() {
        let input = sine(440.0, 44_100, 5000);
        let whole = run(44_100, &input, 5000);
        for chunk in [1, 7, 441] {
            assert_eq!(run(44_100, &input, chunk), whole, "{chunk}");
        }
    }

    #[test]
    fn zu_hohe_toene_spiegeln_sich_beim_heruntertakten_nicht() {
        // 36 kHz bei 96 kHz Eingabe wären in 48 kHz ein Störton bei 12 kHz
        let out = run(96_000, &sine(36_000.0, 96_000, 96_000), 480);
        assert!(rms(&out) < 0.004, "{}", rms(&out));
    }
}
