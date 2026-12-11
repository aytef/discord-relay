//! Soundboard: Dateien zu 48-kHz-Stereo dekodieren und mehrere Klänge in den Strom der Aufnahme mischen.
//! Gemischt wird in der Aufnahme, Paket für Paket (20 ms): so läuft der Klang mit dem übrigen Ton durch denselben Opus-Encoder.
use crate::audio::SAMPLE_RATE;
use crate::i18n::{t, tf};
use crate::resample::Resampler;
use std::path::Path;
use std::sync::{Arc, Mutex};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as DecodeError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

/// Länger darf ein Klang nicht sein: er liegt dekodiert im Speicher (eine Minute Stereo ≈ 23 MB).
pub const MAX_SECONDS: usize = 120;
/// Größer darf die Datei nicht sein.
pub const MAX_FILE_BYTES: u64 = 40 * 1024 * 1024;
/// Gleichzeitig hörbare Klänge; weitere ältere werden abgelöst.
const MAX_VOICES: usize = 16;
/// Ausblenden beim Stoppen, damit es nicht knackt (ein Paket).
const FADE: usize = 960;

/// Ein dekodierter Klang: verschachteltes Stereo, 48 kHz.
#[derive(Clone)]
pub struct Clip {
    pub samples: Arc<Vec<f32>>,
}

impl Clip {
    pub fn seconds(&self) -> f32 {
        self.samples.len() as f32 / 2.0 / SAMPLE_RATE as f32
    }
}

/// Datei lesen und dekodieren (mp3, wav, ogg, flac, m4a/aac).
pub fn decode_file(path: &Path) -> Result<Clip, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err(t("board.notAFile"));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(tf("board.tooLarge", &[("size", &(meta.len() / 1_048_576).to_string()), ("max", &(MAX_FILE_BYTES / 1_048_576).to_string())]));
    }
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    decode(MediaSourceStream::new(Box::new(file), Default::default()), hint)
}

/// Aus dem Speicher (für Tests und eingebettete Töne).
pub fn decode_bytes(bytes: Vec<u8>, extension: &str) -> Result<Clip, String> {
    let mut hint = Hint::new();
    hint.with_extension(extension);
    decode(MediaSourceStream::new(Box::new(std::io::Cursor::new(bytes)), Default::default()), hint)
}

fn decode(stream: MediaSourceStream, hint: Hint) -> Result<Clip, String> {
    let probed = symphonia::default::get_probe()
        .format(&hint, stream, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|_| t("board.unknownFormat"))?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| t("board.noTrack"))?;
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|_| t("board.unsupported"))?;

    let mut rate = track.codec_params.sample_rate.unwrap_or(0);
    let mut stereo: Vec<f32> = Vec::new();
    let mut scratch: Option<SampleBuffer<f32>> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(DecodeError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(DecodeError::ResetRequired) => break,
            Err(e) => return Err(e.to_string()),
        };
        if packet.track_id() != id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(DecodeError::DecodeError(_)) => continue, // ein kaputtes Paket überspringen
            Err(DecodeError::IoError(_)) => break,
            Err(e) => return Err(e.to_string()),
        };
        let spec = *decoded.spec();
        rate = spec.rate;
        let channels = spec.channels.count();
        if channels == 0 {
            continue;
        }
        let buffer = scratch.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
        if buffer.capacity() < decoded.frames() * channels {
            *buffer = SampleBuffer::new(decoded.capacity() as u64, spec);
        }
        buffer.copy_interleaved_ref(decoded);
        for frame in buffer.samples().chunks_exact(channels) {
            // Mono doppeln; bei mehr als zwei Kanälen die ersten beiden (vorn links/rechts)
            let (l, r) = if channels == 1 { (frame[0], frame[0]) } else { (frame[0], frame[1]) };
            stereo.push(l);
            stereo.push(r);
        }
        if rate > 0 && stereo.len() / 2 > MAX_SECONDS * rate as usize {
            return Err(tf("board.tooLong", &[("seconds", &MAX_SECONDS.to_string())]));
        }
    }
    if stereo.is_empty() || rate == 0 {
        return Err(t("board.empty"));
    }
    let samples = match Resampler::new(rate) {
        Some(mut resampler) => {
            let mut out = Vec::with_capacity(stereo.len() * SAMPLE_RATE as usize / rate as usize + 64);
            resampler.push(&stereo, &mut out);
            out
        }
        None => stereo,
    };
    // NaN/∞ aus fehlerhaften Dateien würden den Encoder stören
    let samples = samples.into_iter().map(|s| if s.is_finite() { s } else { 0.0 }).collect();
    Ok(Clip { samples: Arc::new(samples) })
}

struct Voice {
    id: String,
    clip: Arc<Vec<f32>>,
    position: usize,
    gain: f32,
    /// Ausblenden läuft; danach ist der Klang weg
    fading: bool,
}

#[derive(Default)]
struct Inner {
    voices: Vec<Voice>,
    /// 1.0 = unverändert
    master: Option<f32>,
}

/// Was gerade spielt. Wird von der Aufnahme (mischen) und der Steuerung (starten, stoppen) geteilt.
#[derive(Clone, Default)]
pub struct Board {
    inner: Arc<Mutex<Inner>>,
}

/// Ein spielender Klang für die Anzeige.
#[derive(Debug, Clone, PartialEq)]
pub struct Playing {
    pub id: String,
    /// 0…1
    pub progress: f32,
}

impl Board {
    /// Spielt den Klang von vorn. Läuft derselbe schon, beginnt er neu (der alte blendet aus).
    pub fn play(&self, id: &str, clip: &Clip, gain: f32) {
        let mut inner = self.inner.lock().unwrap();
        for v in inner.voices.iter_mut().filter(|v| v.id == id) {
            v.fading = true;
        }
        inner.voices.push(Voice {
            id: id.to_string(),
            clip: clip.samples.clone(),
            position: 0,
            gain: if gain.is_finite() { gain.clamp(0.0, 4.0) } else { 1.0 },
            fading: false,
        });
        while inner.voices.len() > MAX_VOICES {
            inner.voices.remove(0);
        }
    }

    pub fn stop(&self, id: &str) {
        for v in self.inner.lock().unwrap().voices.iter_mut().filter(|v| v.id == id) {
            v.fading = true;
        }
    }

    pub fn stop_all(&self) {
        for v in self.inner.lock().unwrap().voices.iter_mut() {
            v.fading = true;
        }
    }

    /// Gesamtlautstärke aller Klänge (1.0 = unverändert).
    pub fn set_master(&self, volume: f32) {
        self.inner.lock().unwrap().master = Some(if volume.is_finite() { volume.clamp(0.0, 2.0) } else { 1.0 });
    }

    pub fn playing(&self) -> Vec<Playing> {
        let inner = self.inner.lock().unwrap();
        inner
            .voices
            .iter()
            .filter(|v| !v.fading)
            .map(|v| Playing { id: v.id.clone(), progress: v.position as f32 / v.clip.len().max(1) as f32 })
            .collect()
    }

    /// Alles wegnehmen, ohne Ausblenden (Aufnahme beendet).
    pub fn clear(&self) {
        self.inner.lock().unwrap().voices.clear();
    }

    /// Mischt zu einem Paket (verschachteltes Stereo) dazu und begrenzt. Liefert den Spitzenpegel des ganzen Pakets 0…1.
    pub fn mix_into(&self, frame: &mut [f32]) -> f32 {
        let mut inner = self.inner.lock().unwrap();
        let master = inner.master.unwrap_or(1.0);
        if !inner.voices.is_empty() {
            for voice in inner.voices.iter_mut() {
                let gain = voice.gain * master;
                let count = frame.len().min(voice.clip.len() - voice.position);
                for (i, out) in frame[..count].iter_mut().enumerate() {
                    let fade = if voice.fading { 1.0 - (i as f32 / FADE as f32).min(1.0) } else { 1.0 };
                    *out += voice.clip[voice.position + i] * gain * fade;
                }
                voice.position += count;
                if voice.fading && frame.len() >= FADE {
                    voice.position = voice.clip.len(); // abgeklungen
                }
            }
            inner.voices.retain(|v| v.position < v.clip.len());
        }
        let mut peak = 0f32;
        for s in frame.iter_mut() {
            *s = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 };
            peak = peak.max(s.abs());
        }
        peak
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::audio::FRAME_SAMPLES;

    /// WAV (16 Bit, PCM) mit einem Sinuston
    pub(crate) fn wav(rate: u32, channels: u16, seconds: f32) -> Vec<u8> {
        let frames = (rate as f32 * seconds) as usize;
        let mut data = Vec::new();
        for i in 0..frames {
            let v = ((i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5 * 32767.0) as i16;
            for _ in 0..channels {
                data.extend_from_slice(&v.to_le_bytes());
            }
        }
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&channels.to_le_bytes());
        out.extend_from_slice(&rate.to_le_bytes());
        out.extend_from_slice(&(rate * channels as u32 * 2).to_le_bytes());
        out.extend_from_slice(&(channels * 2).to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&data);
        out
    }

    fn rms(samples: &[f32]) -> f32 {
        (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
    }

    #[test]
    fn wav_48k_stereo_bleibt_wie_es_ist() {
        let clip = decode_bytes(wav(48_000, 2, 0.5), "wav").unwrap();
        assert_eq!(clip.samples.len(), 48_000);
        assert!((clip.seconds() - 0.5).abs() < 0.001);
        assert!((rms(&clip.samples) - 0.35).abs() < 0.03, "{}", rms(&clip.samples));
    }

    #[test]
    fn mono_wird_gedoppelt() {
        let clip = decode_bytes(wav(48_000, 1, 0.1), "wav").unwrap();
        assert_eq!(clip.samples.len(), 9_600);
        assert!(clip.samples.chunks(2).all(|p| p[0] == p[1]));
    }

    #[test]
    fn andere_rate_wird_auf_48k_umgerechnet() {
        let clip = decode_bytes(wav(44_100, 2, 1.0), "wav").unwrap();
        let frames = clip.samples.len() / 2;
        assert!((47_900..=48_100).contains(&frames), "{frames}");
        assert!((rms(&clip.samples[2000..90_000]) - 0.35).abs() < 0.04);
    }

    #[test]
    fn muell_und_leeres_werden_abgelehnt() {
        assert!(decode_bytes(vec![1, 2, 3, 4, 5, 6, 7, 8], "mp3").is_err());
        assert!(decode_bytes(wav(48_000, 2, 0.0), "wav").is_err());
        assert!(decode_file(Path::new("/nicht/da.wav")).is_err());
    }

    fn constant(value: f32, packets: usize) -> Clip {
        Clip { samples: Arc::new(vec![value; FRAME_SAMPLES * packets]) }
    }

    #[test]
    fn mischt_dazu_und_endet_von_selbst() {
        let board = Board::default();
        board.play("a", &constant(0.25, 2), 1.0);
        let mut frame = vec![0.5; FRAME_SAMPLES];
        let peak = board.mix_into(&mut frame);
        assert_eq!((frame[0], frame[FRAME_SAMPLES - 1], peak), (0.75, 0.75, 0.75));
        assert_eq!(board.playing().len(), 1);
        board.mix_into(&mut vec![0.0; FRAME_SAMPLES]);
        assert!(board.playing().is_empty());
        let mut silent = vec![0.0; FRAME_SAMPLES];
        assert_eq!(board.mix_into(&mut silent), 0.0);
    }

    #[test]
    fn begrenzt_statt_zu_uebersteuern() {
        let board = Board::default();
        board.play("a", &constant(0.9, 1), 1.0);
        board.play("b", &constant(0.9, 1), 1.0);
        let mut frame = vec![0.0; FRAME_SAMPLES];
        assert_eq!(board.mix_into(&mut frame), 1.0);
        assert!(frame.iter().all(|s| *s <= 1.0));
    }

    #[test]
    fn dasselbe_erneut_beginnt_von_vorn_und_blendet_das_alte_aus() {
        let board = Board::default();
        board.play("a", &constant(0.5, 10), 1.0);
        board.mix_into(&mut vec![0.0; FRAME_SAMPLES]);
        board.play("a", &constant(0.5, 10), 1.0);
        assert_eq!(board.playing().len(), 1); // das alte klingt nur noch aus
        let mut frame = vec![0.0; FRAME_SAMPLES];
        board.mix_into(&mut frame);
        assert!(frame[0] > 0.9 && frame[0] <= 1.0); // beide gemeinsam am Anfang
        assert!((frame[FRAME_SAMPLES - 1] - 0.5).abs() < 1e-6); // das alte ist weg
    }

    #[test]
    fn stopp_blendet_aus_und_lautstaerke_wirkt() {
        let board = Board::default();
        board.play("a", &constant(1.0, 10), 0.5);
        board.set_master(0.5);
        let mut frame = vec![0.0; FRAME_SAMPLES];
        board.mix_into(&mut frame);
        assert!((frame[10] - 0.25).abs() < 1e-6);
        board.stop_all();
        assert!(board.playing().is_empty());
        let mut frame = vec![0.0; FRAME_SAMPLES];
        board.mix_into(&mut frame);
        assert!(frame[0] > frame[FRAME_SAMPLES / 4] && frame[FRAME_SAMPLES / 4] > frame[FRAME_SAMPLES - 1]);
        let mut after = vec![0.0; FRAME_SAMPLES];
        assert_eq!(board.mix_into(&mut after), 0.0);
    }

    #[test]
    fn viele_gleichzeitig_werden_gedeckelt() {
        let board = Board::default();
        for i in 0..40 {
            board.play(&format!("s{i}"), &constant(0.01, 5), 1.0);
        }
        assert_eq!(board.playing().len(), MAX_VOICES);
    }
}
