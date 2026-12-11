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
const MAX_GROUPS: usize = 30;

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
    /// ID der Gruppe (Ordner); leer: liegt oben, ohne Gruppe
    #[serde(default)]
    pub group: String,
}

/// Ein Ordner für Klänge. Die Reihenfolge der Klänge in der Liste bestimmt die Reihenfolge innerhalb der Gruppe.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    /// zugeklappt
    #[serde(default)]
    pub collapsed: bool,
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

/// Soundboard per Handy (siehe `remote`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RemoteConfig {
    pub enabled: bool,
    pub port: u16,
    /// Zugangscode; leer, solange der Zugang nie eingeschaltet war
    pub token: String,
    /// Adresse, unter der der Server von außen erreichbar ist (z. B. hinter einem Reverse Proxy mit TLS); leer: die lokale
    pub public_url: String,
}

impl Default for RemoteConfig {
    fn default() -> Self {
        Self { enabled: false, port: 8787, token: String::new(), public_url: String::new() }
    }
}

/// Was die Oberfläche über den Handy-Zugang braucht.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub enabled: bool,
    pub port: u16,
    pub public_url: String,
    /// Der Server läuft wirklich (er kann am Port scheitern)
    pub running: bool,
    pub error: String,
    /// Adresse mit Zugangscode zum Öffnen am Handy; leer, solange aus
    pub url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Data {
    sounds: Vec<Sound>,
    groups: Vec<Group>,
    prefs: Prefs,
    remote: RemoteConfig,
}

/// Was die Oberfläche des Soundboards braucht.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardState {
    pub remote: RemoteInfo,
    sounds: Vec<Sound>,
    groups: Vec<Group>,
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

/// Was eine Sicherung beim Einspielen ergab.
#[derive(Debug, Serialize)]
pub struct Imported {
    /// Die Einstellungen der App aus der Sicherung (die Oberfläche und die App wenden sie an)
    pub app: Option<serde_json::Value>,
    /// Anzahl der übernommenen Klänge; `None`: die Sicherung enthält kein Soundboard
    pub sounds: Option<usize>,
    /// Klänge, die nicht mitkamen (Datei fehlt oder nicht abspielbar)
    pub skipped: usize,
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
    /// (läuft, Fehler) des Handy-Servers; setzt der Betriebssystem-Teil
    remote_status: Mutex<(bool, String)>,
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
            remote_status: Mutex::new((false, String::new())),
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
            remote: self.remote_info(&data.remote),
            sounds: data.sounds,
            groups: data.groups,
            prefs: data.prefs,
            playing: self.board.playing().into_iter().map(|Playing { id, progress }| PlayingInfo { id, progress }).collect(),
            streaming: self.switch.running(),
            shortcut_errors: self.errors.lock().unwrap().clone(),
        }
    }

    fn remote_info(&self, cfg: &RemoteConfig) -> RemoteInfo {
        let (running, error) = self.remote_status.lock().unwrap().clone();
        RemoteInfo {
            enabled: cfg.enabled,
            port: cfg.port,
            public_url: cfg.public_url.clone(),
            running,
            error,
            url: if cfg.enabled { crate::remote::access_url(&cfg.public_url, cfg.port, &cfg.token) } else { String::new() },
        }
    }

    pub fn remote(&self) -> RemoteConfig {
        self.data.lock().unwrap().remote.clone()
    }

    pub fn remote_url(&self) -> String {
        self.remote_info(&self.remote()).url
    }

    /// Der Handy-Zugang ein-/ausschalten und einstellen. Beim ersten Einschalten entsteht der Zugangscode.
    pub fn set_remote(&self, enabled: bool, port: u16, public_url: &str) -> Result<RemoteConfig, String> {
        if port < 1024 {
            return Err(t("board.badPort"));
        }
        let public_url = public_url.trim();
        if !public_url.is_empty() && (public_url.len() > 200 || !(public_url.starts_with("http://") || public_url.starts_with("https://")) || public_url.chars().any(char::is_whitespace)) {
            return Err(t("board.badUrl"));
        }
        let mut data = self.data.lock().unwrap();
        data.remote.enabled = enabled;
        data.remote.port = port;
        data.remote.public_url = public_url.to_string();
        if data.remote.token.is_empty() {
            data.remote.token = crate::remote::new_token();
        }
        self.save(&data)?;
        Ok(data.remote.clone())
    }

    /// Einen neuen Zugangscode: der alte QR-Code und alle Handys, die ihn kennen, sind damit ausgesperrt.
    pub fn new_remote_token(&self) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        data.remote.token = crate::remote::new_token();
        self.save(&data)
    }

    pub fn set_remote_status(&self, running: bool, error: String) {
        *self.remote_status.lock().unwrap() = (running, error);
    }

    /// Was die Handy-Seite sehen darf: Namen, Gruppen, was spielt. Keine Tastenkürzel, Dateien oder Einstellungen.
    pub fn remote_view(&self) -> serde_json::Value {
        let data = self.data.lock().unwrap();
        serde_json::json!({
            "sounds": data.sounds.iter().map(|s| serde_json::json!({ "id": s.id, "name": s.name, "group": s.group, "seconds": s.seconds })).collect::<Vec<_>>(),
            "groups": data.groups,
            "playing": self.board.playing().into_iter().map(|p| serde_json::json!({ "id": p.id, "progress": p.progress })).collect::<Vec<_>>(),
            "streaming": self.switch.running(),
        })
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
        let sound = Sound { id: id.clone(), name, file: file.clone(), shortcut: String::new(), volume: 1.0, seconds: clip.seconds(), group: String::new() };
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

    /// Einen Platz nach vorn (`delta` < 0) oder hinten verschieben, innerhalb der eigenen Gruppe.
    pub fn shift(&self, id: &str, delta: i32) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let Some(at) = data.sounds.iter().position(|s| s.id == id) else {
            return Ok(());
        };
        let group = data.sounds[at].group.clone();
        // die Plätze (in der Gesamtliste) der Klänge dieser Gruppe
        let slots: Vec<usize> = data.sounds.iter().enumerate().filter(|(_, s)| s.group == group).map(|(i, _)| i).collect();
        let index = slots.iter().position(|&i| i == at).unwrap_or(0);
        let to = (index as i64 + delta as i64).clamp(0, slots.len() as i64 - 1) as usize;
        if to != index {
            let sound = data.sounds.remove(at);
            let target = slots[to];
            data.sounds.insert(target, sound);
        }
        self.save(&data)
    }

    /// Einen Klang in eine Gruppe ("" = oben, ohne Gruppe) verschieben, vor den Klang `before` oder ans Ende.
    pub fn move_sound(&self, id: &str, group: &str, before: Option<&str>) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        if !group.is_empty() && !data.groups.iter().any(|g| g.id == group) {
            return Err(t("board.noGroup"));
        }
        let Some(at) = data.sounds.iter().position(|s| s.id == id) else {
            return Ok(());
        };
        let mut sound = data.sounds.remove(at);
        sound.group = group.to_string();
        let position = before
            .filter(|b| *b != id)
            .and_then(|b| data.sounds.iter().position(|s| s.id == b && s.group == group))
            // ans Ende der Gruppe: hinter ihren letzten Klang, sonst ans Ende der Liste
            .or_else(|| data.sounds.iter().rposition(|s| s.group == group).map(|i| i + 1))
            .unwrap_or(data.sounds.len());
        data.sounds.insert(position, sound);
        self.save(&data)
    }

    pub fn add_group(&self, name: &str) -> Result<Group, String> {
        let mut data = self.data.lock().unwrap();
        if data.groups.len() >= MAX_GROUPS {
            return Err(tf("board.tooManyGroups", &[("max", &MAX_GROUPS.to_string())]));
        }
        let name: String = name.trim().chars().take(MAX_NAME).collect();
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let group = Group {
            id: format!("g{:x}{:x}", nanos, self.counter.fetch_add(1, Ordering::Relaxed)),
            name: if name.is_empty() { t("board.newGroup") } else { name },
            collapsed: false,
        };
        data.groups.push(group.clone());
        if let Err(e) = self.save(&data) {
            data.groups.pop();
            return Err(e);
        }
        Ok(group)
    }

    pub fn rename_group(&self, id: &str, name: &str) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let name: String = name.trim().chars().take(MAX_NAME).collect();
        let group = data.groups.iter_mut().find(|g| g.id == id).ok_or_else(|| t("board.noGroup"))?;
        if !name.is_empty() {
            group.name = name;
        }
        self.save(&data)
    }

    pub fn set_collapsed(&self, id: &str, collapsed: bool) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let group = data.groups.iter_mut().find(|g| g.id == id).ok_or_else(|| t("board.noGroup"))?;
        group.collapsed = collapsed;
        self.save(&data)
    }

    /// Die Gruppe fällt weg, ihre Klänge bleiben (oben, ohne Gruppe).
    pub fn remove_group(&self, id: &str) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        data.groups.retain(|g| g.id != id);
        for s in data.sounds.iter_mut().filter(|s| s.group == id) {
            s.group.clear();
        }
        self.save(&data)
    }

    /// Eine Gruppe vor die Gruppe `before` oder ans Ende setzen.
    pub fn move_group(&self, id: &str, before: Option<&str>) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let Some(at) = data.groups.iter().position(|g| g.id == id) else {
            return Ok(());
        };
        let group = data.groups.remove(at);
        let position = before.filter(|b| *b != id).and_then(|b| data.groups.iter().position(|g| g.id == b)).unwrap_or(data.groups.len());
        data.groups.insert(position, group);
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

    /// Das Soundboard samt Klangdateien in eine Sicherung schreiben; `app` sind die Einstellungen der App (kommen von dort).
    /// Fensterlage und Handy-Zugang gehören dem Rechner und bleiben draußen.
    pub fn export(&self, path: &Path, app: Option<serde_json::Value>) -> Result<(), String> {
        let data = self.data.lock().unwrap().clone();
        let sounds: Vec<&Sound> = data.sounds.iter().filter(|s| self.sounds_dir.join(&s.file).is_file()).collect();
        let files: Vec<(String, PathBuf)> = sounds.iter().map(|s| (s.file.clone(), self.sounds_dir.join(&s.file))).collect();
        let prefs = &data.prefs;
        let mut manifest = serde_json::json!({
            "board": {
                "sounds": sounds,
                "groups": data.groups,
                "prefs": { "opacity": prefs.opacity, "volume": prefs.volume, "pinned": prefs.pinned, "locked": prefs.locked, "stopShortcut": prefs.stop_shortcut },
            },
        });
        if let Some(app) = app {
            manifest["app"] = app;
        }
        crate::backup::write(path, manifest, &files)
    }

    /// Eine Sicherung einspielen: die Klänge und Gruppen werden **ersetzt**. Was sich nicht abspielen lässt oder kein gültiges
    /// Kürzel hat, kommt nicht mit (`skipped`). Schlägt etwas fehl, bleibt alles wie es war.
    pub fn import(&self, path: &Path) -> Result<Imported, String> {
        let dir = self.sounds_dir.with_file_name("sounds.import");
        let _ = std::fs::remove_dir_all(&dir);
        let result = self.import_from(path, &dir);
        let _ = std::fs::remove_dir_all(&dir);
        result
    }

    fn import_from(&self, path: &Path, dir: &Path) -> Result<Imported, String> {
        let manifest = crate::backup::read(path, dir)?;
        let app = manifest.get("app").cloned();
        let Some(board) = manifest.get("board") else {
            return if app.is_some() { Ok(Imported { app, sounds: None, skipped: 0 }) } else { Err(t("backup.empty")) };
        };
        let mut sounds: Vec<Sound> = serde_json::from_value(board["sounds"].clone()).unwrap_or_default();
        let mut groups: Vec<Group> = serde_json::from_value(board["groups"].clone()).unwrap_or_default();
        let wanted = sounds.len();
        // Gruppen: gültige, einmalige IDs
        let mut seen = std::collections::HashSet::new();
        groups.retain(|g| crate::backup::safe_name(&g.id) && seen.insert(g.id.clone()));
        groups.truncate(MAX_GROUPS);
        for g in &mut groups {
            g.name = g.name.trim().chars().take(MAX_NAME).collect();
        }
        // Klänge: Datei muss da sein und sich dekodieren lassen
        let mut ids = std::collections::HashSet::new();
        let mut clips = HashMap::new();
        sounds.retain_mut(|s| {
            if !crate::backup::safe_name(&s.id) || !crate::backup::safe_name(&s.file) || !ids.insert(s.id.clone()) {
                return false;
            }
            let Ok(clip) = decode_file(&dir.join(&s.file)) else { return false };
            s.seconds = clip.seconds();
            s.volume = if s.volume.is_finite() { s.volume.clamp(0.0, 2.0) } else { 1.0 };
            let name: String = s.name.trim().chars().take(MAX_NAME).collect();
            if !name.is_empty() {
                s.name = name;
            }
            if !groups.iter().any(|g| g.id == s.group) {
                s.group.clear();
            }
            clips.insert(s.id.clone(), clip);
            true
        });
        sounds.truncate(MAX_SOUNDS);
        clips.retain(|id, _| sounds.iter().any(|s| &s.id == id));
        // Kürzel: gültig und nur einmal vergeben
        let mut taken: Vec<String> = Vec::new();
        let mut claim = |text: &str| -> String {
            let Ok(text) = self.clean_shortcut(text) else { return String::new() };
            if text.is_empty() || taken.iter().any(|t| self.same_shortcut(t, &text)) {
                return String::new();
            }
            taken.push(text.clone());
            text
        };
        for s in &mut sounds {
            s.shortcut = claim(&s.shortcut);
        }
        let stop_shortcut = claim(board["prefs"]["stopShortcut"].as_str().unwrap_or(""));
        let keep: std::collections::HashSet<&str> = sounds.iter().map(|s| s.file.as_str()).collect();
        for entry in std::fs::read_dir(dir).map_err(|e| tf("backup.ioFailed", &[("error", &e.to_string())]))?.flatten() {
            if !keep.contains(entry.file_name().to_string_lossy().as_ref()) {
                let _ = std::fs::remove_file(entry.path());
            }
        }

        self.board.stop_all();
        let mut data = self.data.lock().unwrap();
        let previous = data.clone();
        let p = &board["prefs"];
        let num = |key: &str, min: f64, max: f64, fallback: f32| p[key].as_f64().filter(|v| v.is_finite()).map_or(fallback, |v| v.clamp(min, max) as f32);
        data.prefs.opacity = num("opacity", 0.0, 1.0, data.prefs.opacity);
        data.prefs.volume = num("volume", 0.0, 2.0, data.prefs.volume);
        data.prefs.pinned = p["pinned"].as_bool().unwrap_or(data.prefs.pinned);
        data.prefs.locked = p["locked"].as_bool().unwrap_or(data.prefs.locked);
        data.prefs.stop_shortcut = stop_shortcut;
        let count = sounds.len();
        data.sounds = sounds;
        data.groups = groups;
        // die alten Klangdateien beiseite, die neuen an ihre Stelle; scheitert etwas, kommt alles zurück
        let old = self.sounds_dir.with_file_name("sounds.old");
        let _ = std::fs::remove_dir_all(&old);
        let had_old = self.sounds_dir.exists();
        let swapped = (|| -> Result<(), String> {
            let fail = |e: std::io::Error| tf("backup.ioFailed", &[("error", &e.to_string())]);
            if had_old {
                std::fs::rename(&self.sounds_dir, &old).map_err(fail)?;
            }
            if let Err(e) = std::fs::rename(dir, &self.sounds_dir) {
                if had_old {
                    let _ = std::fs::rename(&old, &self.sounds_dir);
                }
                return Err(fail(e));
            }
            Ok(())
        })();
        let saved = swapped.and_then(|()| {
            self.save(&data).inspect_err(|_| {
                let _ = std::fs::rename(&self.sounds_dir, dir);
                if had_old {
                    let _ = std::fs::rename(&old, &self.sounds_dir);
                }
            })
        });
        if let Err(e) = saved {
            *data = previous;
            return Err(e);
        }
        self.board.set_master(data.prefs.volume);
        drop(data);
        let _ = std::fs::remove_dir_all(&old);
        *self.clips.lock().unwrap() = clips;
        Ok(Imported { app, sounds: Some(count), skipped: wanted.saturating_sub(count) })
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
pub(crate) mod tests {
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

    pub(crate) struct Fixture {
        pub(crate) dir: PathBuf,
        pub(crate) store: Arc<Store>,
        pub(crate) board: Board,
        pub(crate) switch: Switch,
    }
    impl Fixture {
        pub(crate) fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("relay-store-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self::at(dir)
        }
        pub(crate) fn at(dir: PathBuf) -> Self {
            let (board, switch) = (Board::default(), Switch::default());
            let store = Store::load(&dir.join("config"), board.clone(), switch.clone(), rules());
            Self { dir, store, board, switch }
        }
        pub(crate) fn source(&self, name: &str, seconds: f32) -> PathBuf {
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

    #[test]
    fn gruppen_anlegen_umbenennen_zuklappen_und_loeschen() {
        let f = Fixture::new("groups");
        let a = f.store.add(&f.source("a.wav", 0.1)).unwrap();
        let g = f.store.add_group("  Memes  ").unwrap();
        assert_eq!(g.name, "Memes");
        assert!(!f.store.add_group("").unwrap().name.is_empty()); // Standardname
        f.store.rename_group(&g.id, "Meme-Ordner").unwrap();
        f.store.rename_group(&g.id, "   ").unwrap(); // leer: der alte bleibt
        f.store.set_collapsed(&g.id, true).unwrap();
        f.store.move_sound(&a.id, &g.id, None).unwrap();
        assert!(f.store.rename_group("nope", "x").is_err());
        let again = Fixture::at(f.dir.clone()); // gespeichert
        let state = again.store.state();
        assert_eq!((state.groups[0].name.as_str(), state.groups[0].collapsed, state.sounds[0].group.as_str()), ("Meme-Ordner", true, g.id.as_str()));
        std::mem::forget(again);
        // Gruppe löschen: der Klang bleibt, oben ohne Gruppe
        f.store.remove_group(&g.id).unwrap();
        let state = f.store.state();
        assert_eq!(state.groups.len(), 1);
        assert_eq!((state.sounds.len(), state.sounds[0].group.as_str()), (1, ""));
    }

    #[test]
    fn nicht_mehr_als_die_hoechstzahl_an_gruppen() {
        let f = Fixture::new("manygroups");
        for _ in 0..MAX_GROUPS {
            f.store.add_group("g").unwrap();
        }
        assert!(f.store.add_group("g").is_err());
    }

    fn layout(f: &Fixture) -> Vec<String> {
        f.store.state().sounds.iter().map(|s| format!("{}:{}", if s.group.is_empty() { "-" } else { &s.group }, s.name)).collect()
    }

    #[test]
    fn klaenge_zwischen_gruppen_und_positionen_verschieben() {
        let f = Fixture::new("move");
        let ids: Vec<_> = ["a", "b", "c", "d"].iter().map(|n| f.store.add(&f.source(&format!("{n}.wav"), 0.1)).unwrap().id).collect();
        let g = f.store.add_group("G").unwrap().id;
        // ans Ende einer leeren Gruppe
        f.store.move_sound(&ids[1], &g, None).unwrap();
        assert_eq!(layout(&f), ["-:a", "-:c", "-:d", &format!("{g}:b")]);
        // vor einen Klang der Gruppe
        f.store.move_sound(&ids[3], &g, Some(&ids[1])).unwrap();
        assert_eq!(layout(&f), ["-:a", "-:c", &format!("{g}:d"), &format!("{g}:b")]);
        // ans Ende der Gruppe: hinter den letzten ihrer Klänge, nicht ans Ende der Liste
        f.store.move_sound(&ids[0], &g, None).unwrap();
        assert_eq!(layout(&f), ["-:c", &format!("{g}:d"), &format!("{g}:b"), &format!("{g}:a")]);
        // zurück nach oben, vor einen Klang ohne Gruppe; „vor“ in einer anderen Gruppe zählt nicht
        f.store.move_sound(&ids[1], "", Some(&ids[2])).unwrap();
        assert_eq!(layout(&f), ["-:b", "-:c", &format!("{g}:d"), &format!("{g}:a")]);
        f.store.move_sound(&ids[0], "", Some(&ids[3])).unwrap(); // d liegt in G, nicht oben: ans Ende der oberen Klänge
        assert_eq!(layout(&f), ["-:b", "-:c", "-:a", &format!("{g}:d")]);
        // vor sich selbst und unbekannte Ziele
        f.store.move_sound(&ids[2], "", Some(&ids[2])).unwrap();
        assert!(f.store.move_sound(&ids[2], "gibt-es-nicht", None).is_err());
        f.store.move_sound("gibt-es-nicht", "", None).unwrap();
        assert_eq!(f.store.state().sounds.len(), 4);
    }

    #[test]
    fn verschieben_mit_den_pfeilen_bleibt_in_der_gruppe() {
        let f = Fixture::new("shiftgroup");
        let ids: Vec<_> = ["a", "b", "c", "d"].iter().map(|n| f.store.add(&f.source(&format!("{n}.wav"), 0.1)).unwrap().id).collect();
        let g = f.store.add_group("G").unwrap().id;
        f.store.move_sound(&ids[1], &g, None).unwrap();
        f.store.move_sound(&ids[3], &g, None).unwrap(); // G: b, d; oben: a, c
        f.store.shift(&ids[3], -1).unwrap();
        assert_eq!(layout(&f), ["-:a", "-:c", &format!("{g}:d"), &format!("{g}:b")]);
        f.store.shift(&ids[2], -1).unwrap(); // c vor a, nicht in die Gruppe
        assert_eq!(layout(&f), ["-:c", "-:a", &format!("{g}:d"), &format!("{g}:b")]);
        f.store.shift(&ids[2], 9).unwrap(); // ans Ende der eigenen Gruppe, nicht in G
        assert_eq!(layout(&f), ["-:a", "-:c", &format!("{g}:d"), &format!("{g}:b")]);
    }

    #[test]
    fn gruppen_umordnen() {
        let f = Fixture::new("movegroup");
        let ids: Vec<_> = ["x", "y", "z"].iter().map(|n| f.store.add_group(n).unwrap().id).collect();
        let order = |f: &Fixture| f.store.state().groups.iter().map(|g| g.name.clone()).collect::<Vec<_>>();
        f.store.move_group(&ids[2], Some(&ids[0])).unwrap();
        assert_eq!(order(&f), ["z", "x", "y"]);
        f.store.move_group(&ids[2], None).unwrap();
        assert_eq!(order(&f), ["x", "y", "z"]);
        f.store.move_group(&ids[0], Some(&ids[0])).unwrap(); // vor sich selbst: ans Ende
        assert_eq!(order(&f), ["y", "z", "x"]);
        f.store.move_group("nope", None).unwrap();
    }

    #[test]
    fn alte_datei_ohne_gruppen_wird_gelesen() {
        let f = Fixture::new("legacy");
        std::fs::create_dir_all(f.dir.join("config")).unwrap();
        std::fs::write(
            f.dir.join("config/soundboard.json"),
            r#"{"sounds":[{"id":"s1","name":"Alt","file":"s1.wav","shortcut":"","volume":1.0,"seconds":1.0}],"prefs":{"opacity":0.5}}"#,
        )
        .unwrap();
        let again = Fixture::at(f.dir.clone());
        let state = again.store.state();
        assert_eq!((state.sounds[0].group.as_str(), state.groups.len(), state.prefs.opacity), ("", 0, 0.5));
        std::mem::forget(again);
    }

    fn add(f: &Fixture, name: &str) -> Sound {
        f.store.add(&f.source(name, 0.2)).unwrap()
    }

    #[test]
    fn export_and_import_replace_the_board() {
        let a = Fixture::new("exp-a");
        let horn = add(&a, "Air Horn.wav");
        let clap = add(&a, "Clap.wav");
        let g = a.store.add_group("Memes").unwrap();
        a.store.move_sound(&horn.id, &g.id, None).unwrap();
        a.store.update(&horn.id, "Horn", "Ctrl+Shift+KeyA", 1.5).unwrap();
        a.store.set_prefs(PrefsPatch { opacity: Some(0.4), stop_shortcut: Some("Ctrl+KeyS".into()), pinned: Some(true), ..Default::default() }).unwrap();
        a.store.set_remote(true, 9000, "").unwrap();
        let file = a.dir.join("save.relaybackup");
        a.store.export(&file, Some(serde_json::json!({ "volume": 0.7 }))).unwrap();

        let b = Fixture::new("exp-b");
        let old = add(&b, "Old.wav");
        let got = b.store.import(&file).unwrap();
        assert_eq!(got.sounds, Some(2));
        assert_eq!(got.skipped, 0);
        assert_eq!(got.app.unwrap()["volume"], 0.7);
        let state = b.store.state();
        assert_eq!(state.sounds.len(), 2); // ersetzt, nicht ergänzt
        assert!(state.sounds.iter().all(|s| s.id != old.id));
        let horn2 = state.sounds.iter().find(|s| s.id == horn.id).unwrap();
        assert_eq!((horn2.name.as_str(), horn2.shortcut.as_str(), horn2.group.as_str(), horn2.volume), ("Horn", "Ctrl+Shift+KeyA", g.id.as_str(), 1.5));
        assert_eq!(state.groups.len(), 1);
        assert_eq!(state.prefs.stop_shortcut, "Ctrl+KeyS");
        assert!(state.prefs.pinned && (state.prefs.opacity - 0.4).abs() < 1e-6);
        assert!(!state.remote.enabled, "Handy-Zugang gehört dem Rechner");
        // Dateien liegen da, der alte Klang ist weg, nichts bleibt liegen
        assert!(b.dir.join("config/sounds").join(&horn.file).is_file() && b.dir.join("config/sounds").join(&clap.file).is_file());
        assert!(!b.dir.join("config/sounds").join(&old.file).exists());
        assert!(!b.dir.join("config/sounds.import").exists() && !b.dir.join("config/sounds.old").exists());
        // überlebt einen Neustart
        let again = Fixture::at(b.dir.clone());
        assert_eq!(again.store.state().sounds.len(), 2);
    }

    #[test]
    fn import_of_a_broken_file_changes_nothing() {
        let a = Fixture::new("imp-bad");
        let keep = add(&a, "Keep.wav");
        std::fs::write(a.dir.join("x.relaybackup"), b"nope").unwrap();
        assert!(a.store.import(&a.dir.join("x.relaybackup")).is_err());
        assert!(a.store.import(&a.dir.join("fehlt.relaybackup")).is_err());
        assert_eq!(a.store.state().sounds.len(), 1);
        assert!(a.dir.join("config/sounds").join(&keep.file).is_file());
    }

    #[test]
    fn import_skips_unplayable_sounds_and_clashing_shortcuts() {
        let a = Fixture::new("imp-skip");
        let s1 = add(&a, "One.wav");
        let s2 = add(&a, "Two.wav");
        a.store.update(&s1.id, "One", "Ctrl+KeyA", 1.0).unwrap();
        let file = a.dir.join("s.relaybackup");
        a.store.export(&file, None).unwrap();
        // Kürzel doppelt und eine Datei kaputt: von Hand die Beschreibung ändern
        let dir = a.dir.join("raw");
        let mut manifest = crate::backup::read(&file, &dir).unwrap();
        manifest["board"]["sounds"][1]["shortcut"] = serde_json::json!("ctrl+keya");
        manifest["board"]["sounds"].as_array_mut().unwrap().push(serde_json::json!({ "id": "bad", "name": "Bad", "file": "bad.wav", "volume": 1.0, "seconds": 1.0 }));
        std::fs::write(dir.join("bad.wav"), b"kein Ton").unwrap();
        let files: Vec<(String, std::path::PathBuf)> = vec![(s1.file.clone(), dir.join(&s1.file)), (s2.file.clone(), dir.join(&s2.file)), ("bad.wav".into(), dir.join("bad.wav"))];
        crate::backup::write(&file, manifest, &files).unwrap();
        let b = Fixture::new("imp-skip-b");
        let got = b.store.import(&file).unwrap();
        assert_eq!((got.sounds, got.skipped), (Some(2), 1));
        let state = b.store.state();
        assert_eq!(state.sounds[0].shortcut, "Ctrl+KeyA");
        assert_eq!(state.sounds[1].shortcut, "", "dasselbe Kürzel nur einmal");
    }

    #[test]
    fn import_without_board_part_only_hands_back_the_app_settings() {
        let a = Fixture::new("imp-app");
        let keep = add(&a, "Keep.wav");
        let file = a.dir.join("app.relaybackup");
        crate::backup::write(&file, serde_json::json!({ "app": { "bitrate": 96 } }), &[]).unwrap();
        let got = a.store.import(&file).unwrap();
        assert_eq!((got.sounds, got.app.unwrap()["bitrate"].as_u64()), (None, Some(96)));
        assert_eq!(a.store.state().sounds.len(), 1);
        assert!(a.dir.join("config/sounds").join(&keep.file).is_file());
        crate::backup::write(&file, serde_json::json!({}), &[]).unwrap();
        assert!(a.store.import(&file).is_err());
    }
}
