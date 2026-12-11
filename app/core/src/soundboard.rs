//! Soundboard-Speicher: die Klänge, ihre Tastenkürzel und Einstellungen in `soundboard.json`, dazu die Klangdateien im Ordner `sounds`.
//! Gespielt wird über die Aufnahme (siehe `board`): ein Klang wird in den laufenden Strom gemischt, also nur, solange „Start“ läuft.
//! Fenster und globale Tastenkürzel gehören dem Betriebssystem-Teil (Tauri); er übergibt eine Prüfung für Kürzel.
use crate::board::{decode_file, Board, Clip, Playing};
use crate::i18n::{t, tf};
use crate::switch::Switch;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

const MAX_SOUNDS: usize = 60;
const MAX_NAME: usize = 40;

/// Kennung eines Tastenkürzels, gleich für gleichbedeutende Schreibweisen; `None`: kein gültiges Kürzel.
pub type ShortcutId = Arc<dyn Fn(&str) -> Option<u64> + Send + Sync>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    pub id: String,
    pub name: String,
    /// Dateiname im Ordner `sounds` neben den Einstellungen
    pub file: String,
    /// z. B. "Ctrl+Shift+KeyA"; leer: keins
    #[serde(default)]
    pub shortcut: String,
    /// 1.0 = unverändert
    pub volume: f32,
    pub seconds: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Prefs {
    /// Deckkraft des Hintergrunds 0…1 (die Knöpfe bleiben lesbar)
    pub opacity: f32,
    /// Gesamtlautstärke der Klänge, 1.0 = unverändert
    pub volume: f32,
    /// Immer im Vordergrund
    pub pinned: bool,
    /// Position und Größe gesperrt
    pub locked: bool,
    /// Tastenkürzel „alle stoppen“
    pub stop_shortcut: String,
    /// Fensterposition (physische Pixel) und -größe (logisch)
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: f64,
    pub height: f64,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            opacity: 0.85,
            volume: 1.0,
            pinned: false,
            locked: false,
            stop_shortcut: String::new(),
            x: None,
            y: None,
            width: 360.0,
            height: 280.0,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Data {
    sounds: Vec<Sound>,
    prefs: Prefs,
}

/// Was die Oberfläche des Soundboards braucht.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardState {
    sounds: Vec<Sound>,
    prefs: Prefs,
    playing: Vec<PlayingInfo>,
    streaming: bool,
    /// Kürzel, die sich nicht belegen ließen: Sound-ID (bzw. "stop") → Grund
    shortcut_errors: HashMap<String, String>,
}

#[derive(Serialize)]
struct PlayingInfo {
    id: String,
    progress: f32,
}

/// Teil-Änderung der Einstellungen; was fehlt, bleibt.
#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PrefsPatch {
    pub opacity: Option<f32>,
    pub volume: Option<f32>,
    pub pinned: Option<bool>,
    pub locked: Option<bool>,
    pub stop_shortcut: Option<String>,
}

pub struct Store {
    /// Gibt für ein Tastenkürzel eine Kennung, die für gleichbedeutende Schreibweisen gleich ist; `None`: ungültig.
    /// Das Betriebssystem-Teil (Tauri) liefert sie, der Kern kennt das Format nicht.
    shortcut_id: ShortcutId,
    file: PathBuf,
    sounds_dir: PathBuf,
    data: Mutex<Data>,
    clips: Mutex<HashMap<String, Clip>>,
    errors: Mutex<HashMap<String, String>>,
    board: Board,
    switch: Switch,
    counter: AtomicU32,
}

impl Store {
    pub fn load(config_dir: &Path, board: Board, switch: Switch, shortcut_id: ShortcutId) -> Arc<Self> {
        let file = config_dir.join("soundboard.json");
        let data: Data = std::fs::read_to_string(&file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        board.set_master(data.prefs.volume);
        Arc::new(Self {
            shortcut_id,
            sounds_dir: config_dir.join("sounds"),
            file,
            data: Mutex::new(data),
            clips: Mutex::new(HashMap::new()),
            errors: Mutex::new(HashMap::new()),
            board,
            switch,
            counter: AtomicU32::new(0),
        })
    }

    fn save(&self, data: &Data) -> Result<(), String> {
        let fail = |e: std::io::Error| tf("board.saveFailed", &[("error", &e.to_string())]);
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir).map_err(fail)?;
        }
        let next = self.file.with_extension("neu");
        let text = serde_json::to_string_pretty(data).map_err(|e| tf("board.saveFailed", &[("error", &e.to_string())]))?;
        std::fs::write(&next, text).map_err(fail)?;
        std::fs::rename(next, &self.file).map_err(fail)
    }

    fn clean_shortcut(&self, text: &str) -> Result<String, String> {
        let text = text.trim();
        if text.is_empty() {
            return Ok(String::new());
        }
        (self.shortcut_id)(text).ok_or_else(|| tf("board.badShortcut", &[("shortcut", text)]))?;
        Ok(text.to_string())
    }

    fn same_shortcut(&self, a: &str, b: &str) -> bool {
        match ((self.shortcut_id)(a), (self.shortcut_id)(b)) {
            (Some(a), Some(b)) => a == b,
            _ => false,
        }
    }

    pub fn state(&self) -> BoardState {
        let data = self.data.lock().unwrap().clone();
        BoardState {
            sounds: data.sounds,
            prefs: data.prefs,
            playing: self.board.playing().into_iter().map(|Playing { id, progress }| PlayingInfo { id, progress }).collect(),
            streaming: self.switch.running(),
            shortcut_errors: self.errors.lock().unwrap().clone(),
        }
    }

    pub fn prefs(&self) -> Prefs {
        self.data.lock().unwrap().prefs.clone()
    }

    fn clip(&self, sound: &Sound) -> Result<Clip, String> {
        if let Some(c) = self.clips.lock().unwrap().get(&sound.id) {
            return Ok(c.clone());
        }
        // dekodieren ohne gehaltene Sperre: das dauert bei langen Dateien einen Moment
        let clip = decode_file(&self.sounds_dir.join(&sound.file)).map_err(|e| tf("board.fileMissing", &[("error", &e)]))?;
        self.clips.lock().unwrap().insert(sound.id.clone(), clip.clone());
        Ok(clip)
    }

    /// Spielt den Klang in den Kanal. Nur während „Start“.
    pub fn play(&self, id: &str) -> Result<(), String> {
        if !self.switch.running() {
            return Err(t("board.notRunning"));
        }
        let sound = self
            .data
            .lock()
            .unwrap()
            .sounds
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| t("board.noSound"))?;
        let clip = self.clip(&sound)?;
        self.board.play(&sound.id, &clip, sound.volume);
        Ok(())
    }

    pub fn stop_all(&self) {
        self.board.stop_all();
    }

    pub fn add(&self, source: &Path) -> Result<Sound, String> {
        if self.data.lock().unwrap().sounds.len() >= MAX_SOUNDS {
            return Err(tf("board.tooMany", &[("max", &MAX_SOUNDS.to_string())]));
        }
        let clip = decode_file(source)?; // prüft Format, Größe und Länge, bevor etwas kopiert wird
        let ext: String = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("bin")
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .take(5)
            .collect::<String>()
            .to_lowercase();
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let id = format!("s{:x}{:x}", nanos, self.counter.fetch_add(1, Ordering::Relaxed));
        let file = format!("{id}.{ext}");
        std::fs::create_dir_all(&self.sounds_dir).map_err(|e| tf("board.copyFailed", &[("error", &e.to_string())]))?;
        std::fs::copy(source, self.sounds_dir.join(&file)).map_err(|e| tf("board.copyFailed", &[("error", &e.to_string())]))?;
        let name: String = source
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Sound")
            .trim()
            .chars()
            .take(MAX_NAME)
            .collect();
        let sound = Sound { id: id.clone(), name, file: file.clone(), shortcut: String::new(), volume: 1.0, seconds: clip.seconds() };
        let mut data = self.data.lock().unwrap();
        data.sounds.push(sound.clone());
        if let Err(e) = self.save(&data) {
            data.sounds.pop();
            let _ = std::fs::remove_file(self.sounds_dir.join(&file));
            return Err(e);
        }
        drop(data);
        self.clips.lock().unwrap().insert(id, clip);
        Ok(sound)
    }

    /// Name, Tastenkürzel und Lautstärke ändern. Das Kürzel muss gültig und noch frei sein.
    pub fn update(&self, id: &str, name: &str, shortcut: &str, volume: f32) -> Result<(), String> {
        let shortcut = self.clean_shortcut(shortcut)?;
        let mut data = self.data.lock().unwrap();
        if !shortcut.is_empty() {
            let other = data
                .sounds
                .iter()
                .filter(|s| s.id != id)
                .find(|s| self.same_shortcut(&s.shortcut, &shortcut))
                .map(|s| s.name.clone())
                .or_else(|| self.same_shortcut(&data.prefs.stop_shortcut, &shortcut).then(|| t("board.stopAll")));
            if let Some(name) = other {
                return Err(tf("board.shortcutTaken", &[("shortcut", &shortcut), ("name", &name)]));
            }
        }
        let sound = data.sounds.iter_mut().find(|s| s.id == id).ok_or_else(|| t("board.noSound"))?;
        let name: String = name.trim().chars().take(MAX_NAME).collect();
        sound.name = if name.is_empty() { sound.name.clone() } else { name };
        sound.shortcut = shortcut;
        sound.volume = if volume.is_finite() { volume.clamp(0.0, 2.0) } else { 1.0 };
        self.save(&data)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        self.board.stop(id);
        let mut data = self.data.lock().unwrap();
        let Some(at) = data.sounds.iter().position(|s| s.id == id) else {
            return Ok(());
        };
        let sound = data.sounds.remove(at);
        let result = self.save(&data);
        drop(data);
        self.clips.lock().unwrap().remove(id);
        let _ = std::fs::remove_file(self.sounds_dir.join(&sound.file));
        result
    }

    /// Einen Platz nach vorn (`delta` < 0) oder hinten verschieben.
    pub fn shift(&self, id: &str, delta: i32) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let Some(at) = data.sounds.iter().position(|s| s.id == id) else {
            return Ok(());
        };
        let to = (at as i64 + delta as i64).clamp(0, data.sounds.len() as i64 - 1) as usize;
        let sound = data.sounds.remove(at);
        data.sounds.insert(to, sound);
        self.save(&data)
    }

    pub fn set_prefs(&self, patch: PrefsPatch) -> Result<Prefs, String> {
        let mut data = self.data.lock().unwrap();
        if let Some(v) = patch.opacity.filter(|v| v.is_finite()) {
            data.prefs.opacity = v.clamp(0.0, 1.0);
        }
        if let Some(v) = patch.volume.filter(|v| v.is_finite()) {
            data.prefs.volume = v.clamp(0.0, 2.0);
            self.board.set_master(data.prefs.volume);
        }
        if let Some(v) = patch.pinned {
            data.prefs.pinned = v;
        }
        if let Some(v) = patch.locked {
            data.prefs.locked = v;
        }
        if let Some(text) = patch.stop_shortcut {
            let text = self.clean_shortcut(&text)?;
            if !text.is_empty() {
                if let Some(s) = data.sounds.iter().find(|s| self.same_shortcut(&s.shortcut, &text)) {
                    return Err(tf("board.shortcutTaken", &[("shortcut", &text), ("name", &s.name)]));
                }
            }
            data.prefs.stop_shortcut = text;
        }
        self.save(&data)?;
        Ok(data.prefs.clone())
    }

    /// Fensterlage merken (ohne gleich zu schreiben: das passiert beim Verstecken und Beenden)
    pub fn remember_position(&self, x: i32, y: i32) {
        let mut data = self.data.lock().unwrap();
        data.prefs.x = Some(x);
        data.prefs.y = Some(y);
    }
    pub fn remember_size(&self, width: f64, height: f64) {
        let mut data = self.data.lock().unwrap();
        if width >= 100.0 && height >= 60.0 {
            data.prefs.width = width;
            data.prefs.height = height;
        }
    }
    pub fn flush(&self) {
        let data = self.data.lock().unwrap();
        let _ = self.save(&data);
    }

    /// Die Kürzel, die sich nicht belegen ließen (setzt die Tauri-Seite nach jedem Belegen).
    pub fn set_shortcut_errors(&self, errors: HashMap<String, String>) {
        *self.errors.lock().unwrap() = errors;
    }

    /// Alle Kürzel: (Schlüssel, Kürzel, was tun). Schlüssel ist die Sound-ID bzw. "stop".
    pub fn shortcuts(&self) -> Vec<(String, String, Action)> {
        let data = self.data.lock().unwrap();
        let mut all: Vec<_> = data.sounds.iter().filter(|s| !s.shortcut.is_empty()).map(|s| (s.id.clone(), s.shortcut.clone(), Action::Play(s.id.clone()))).collect();
        if !data.prefs.stop_shortcut.is_empty() {
            all.push(("stop".into(), data.prefs.stop_shortcut.clone(), Action::StopAll));
        }
        all
    }

    /// Führt die Aktion eines Kürzels aus.
    pub fn run(&self, action: &Action) -> Result<(), String> {
        match action {
            Action::Play(id) => self.play(id),
            Action::StopAll => {
                self.stop_all();
                Ok(())
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    Play(String),
    StopAll,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::board::tests::wav;
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    /// Wie das echte Format: gleich, egal in welcher Reihenfolge und Schreibweise; „bad“ ist ungültig
    fn rules() -> ShortcutId {
        Arc::new(|text| {
            let mut parts: Vec<String> = text.split('+').map(|p| p.trim().to_lowercase()).collect();
            if parts.iter().any(|p| p.is_empty() || p == "bad") {
                return None;
            }
            parts.sort();
            let mut h = DefaultHasher::new();
            parts.hash(&mut h);
            Some(h.finish())
        })
    }

    struct Fixture {
        dir: PathBuf,
        store: Arc<Store>,
        board: Board,
        switch: Switch,
    }
    impl Fixture {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("relay-store-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self::at(dir)
        }
        fn at(dir: PathBuf) -> Self {
            let (board, switch) = (Board::default(), Switch::default());
            let store = Store::load(&dir.join("config"), board.clone(), switch.clone(), rules());
            Self { dir, store, board, switch }
        }
        fn source(&self, name: &str, seconds: f32) -> PathBuf {
            let path = self.dir.join(name);
            std::fs::write(&path, wav(48_000, 2, seconds)).unwrap();
            path
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn hinzufuegen_kopiert_die_datei_und_merkt_sich_alles() {
        let f = Fixture::new("add");
        let sound = f.store.add(&f.source("Air Horn.wav", 0.5)).unwrap();
        assert_eq!(sound.name, "Air Horn");
        assert!((sound.seconds - 0.5).abs() < 0.01);
        assert!(f.dir.join("config/sounds").join(&sound.file).is_file());
        // Quelle löschen: der Klang liegt in der App
        std::fs::remove_file(f.dir.join("Air Horn.wav")).unwrap();
        // neu laden: alles ist noch da
        let again = Fixture::at(f.dir.clone());
        assert_eq!(again.store.state().sounds.len(), 1);
        again.switch.start().unwrap();
        again.store.play(&sound.id).unwrap();
        assert_eq!(again.board.playing().len(), 1);
        std::mem::forget(again); // das Verzeichnis gehört f
    }

    #[test]
    fn nur_erlaubtes_kommt_hinein() {
        let f = Fixture::new("reject");
        std::fs::write(f.dir.join("kaputt.mp3"), b"das ist kein Ton").unwrap();
        assert!(f.store.add(&f.dir.join("kaputt.mp3")).is_err());
        assert!(f.store.add(&f.dir.join("fehlt.wav")).is_err());
        assert!(f.store.state().sounds.is_empty());
        assert!(!f.dir.join("config/sounds").exists() || std::fs::read_dir(f.dir.join("config/sounds")).unwrap().count() == 0);
        let one = f.source("x.wav", 0.1);
        for _ in 0..MAX_SOUNDS {
            f.store.add(&one).unwrap();
        }
        assert!(f.store.add(&one).is_err());
    }

    #[test]
    fn spielen_geht_nur_waehrend_der_uebertragung() {
        let f = Fixture::new("play");
        let sound = f.store.add(&f.source("a.wav", 0.5)).unwrap();
        assert!(f.store.play(&sound.id).is_err());
        assert!(f.board.playing().is_empty());
        f.switch.start().unwrap();
        f.store.play(&sound.id).unwrap();
        assert_eq!(f.board.playing().len(), 1);
        assert!(f.store.play("gibt-es-nicht").is_err());
        f.store.stop_all();
        assert!(f.board.playing().is_empty());
    }

    #[test]
    fn tastenkuerzel_pruefen_und_doppelte_ablehnen() {
        let f = Fixture::new("keys");
        let a = f.store.add(&f.source("a.wav", 0.1)).unwrap();
        let b = f.store.add(&f.source("b.wav", 0.1)).unwrap();
        f.store.update(&a.id, "Alpha", "Ctrl+Shift+KeyA", 1.0).unwrap();
        // dasselbe Kürzel in anderer Reihenfolge und Schreibweise ist dasselbe
        let err = f.store.update(&b.id, "Beta", "shift+KEYA+ctrl", 1.0).unwrap_err();
        assert!(err.contains("Alpha"), "{err}");
        assert!(f.store.update(&b.id, "Beta", "bad", 1.0).is_err());
        f.store.update(&b.id, "Beta", "F5", 1.0).unwrap();
        // das eigene Kürzel erneut speichern ist erlaubt
        f.store.update(&a.id, "Alpha 2", "Ctrl+Shift+KeyA", 1.0).unwrap();
        // „alle stoppen“ teilt sich keins mit einem Klang
        assert!(f.store.set_prefs(PrefsPatch { stop_shortcut: Some("F5".into()), ..Default::default() }).is_err());
        f.store.set_prefs(PrefsPatch { stop_shortcut: Some("F6".into()), ..Default::default() }).unwrap();
        assert!(f.store.update(&a.id, "Alpha", "F6", 1.0).is_err());
        let keys: Vec<_> = f.store.shortcuts().into_iter().map(|(k, _, _)| k).collect();
        assert_eq!(keys, vec![a.id.clone(), b.id.clone(), "stop".to_string()]);
        // leer entfernt
        f.store.update(&b.id, "Beta", "", 1.0).unwrap();
        assert_eq!(f.store.shortcuts().len(), 2);
    }

    #[test]
    fn name_und_lautstaerke_werden_bereinigt() {
        let f = Fixture::new("clean");
        let a = f.store.add(&f.source("a.wav", 0.1)).unwrap();
        f.store.update(&a.id, "  ", "", f32::NAN).unwrap();
        let s = &f.store.state().sounds[0];
        assert_eq!((s.name.as_str(), s.volume), ("a", 1.0)); // leerer Name: der alte bleibt
        f.store.update(&a.id, &"x".repeat(100), "", 9.0).unwrap();
        let s = &f.store.state().sounds[0];
        assert_eq!((s.name.chars().count(), s.volume), (40, 2.0));
    }

    #[test]
    fn entfernen_loescht_die_datei_und_stoppt_den_klang() {
        let f = Fixture::new("remove");
        let a = f.store.add(&f.source("a.wav", 1.0)).unwrap();
        f.switch.start().unwrap();
        f.store.play(&a.id).unwrap();
        f.store.remove(&a.id).unwrap();
        assert!(f.board.playing().is_empty());
        assert!(f.store.state().sounds.is_empty());
        assert!(!f.dir.join("config/sounds").join(&a.file).exists());
        f.store.remove(&a.id).unwrap(); // zweimal ist kein Fehler
    }

    #[test]
    fn reihenfolge_aendern() {
        let f = Fixture::new("shift");
        let ids: Vec<_> = ["a", "b", "c"].iter().map(|n| f.store.add(&f.source(&format!("{n}.wav"), 0.1)).unwrap().id).collect();
        let order = |f: &Fixture| f.store.state().sounds.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
        f.store.shift(&ids[2], -1).unwrap();
        assert_eq!(order(&f), ["a", "c", "b"]);
        f.store.shift(&ids[0], 5).unwrap(); // über das Ende hinaus: ans Ende
        assert_eq!(order(&f), ["c", "b", "a"]);
        f.store.shift(&ids[0], 1).unwrap(); // schon am Ende
        assert_eq!(order(&f), ["c", "b", "a"]);
    }

    #[test]
    fn einstellungen_werden_begrenzt_und_gespeichert() {
        let f = Fixture::new("prefs");
        let p = f.store.set_prefs(PrefsPatch { opacity: Some(7.0), volume: Some(-3.0), pinned: Some(true), locked: Some(true), ..Default::default() }).unwrap();
        assert_eq!((p.opacity, p.volume, p.pinned, p.locked), (1.0, 0.0, true, true));
        f.store.set_prefs(PrefsPatch { opacity: Some(f32::NAN), ..Default::default() }).unwrap();
        f.store.remember_position(40, 50);
        f.store.remember_size(500.0, 300.0);
        f.store.remember_size(3.0, 3.0); // unsinnig klein: ignoriert
        f.store.flush();
        let again = Fixture::at(f.dir.clone());
        let p = again.store.prefs();
        assert_eq!((p.opacity, p.pinned, p.locked, p.x, p.y, p.width, p.height), (1.0, true, true, Some(40), Some(50), 500.0, 300.0));
        std::mem::forget(again);
    }

    #[test]
    fn gesamtlautstaerke_gilt_fuer_die_klaenge() {
        let f = Fixture::new("master");
        let a = f.store.add(&f.source("a.wav", 1.0)).unwrap();
        f.store.set_prefs(PrefsPatch { volume: Some(0.0), ..Default::default() }).unwrap();
        f.switch.start().unwrap();
        f.store.play(&a.id).unwrap();
        let mut frame = vec![0.0; crate::audio::FRAME_SAMPLES];
        assert_eq!(f.board.mix_into(&mut frame), 0.0);
    }
}
