//! Hält Verbindung und Aufnahme zusammen. Die Oberfläche fragt den Stand regelmäßig ab.
use crate::capture;
use crate::local::{self, LocalStatus, TOKEN_KEY};
use crate::mixer::{MuteThread, Wish};
use crate::secret;
use crate::settings::{Mode, Selection, Settings, SettingsFile};
use crate::shared::Shared;
use relay_core::board::Board;
use relay_core::client::{run, Channels, Command, Credential, Event, AUDIO_QUEUE};
use relay_core::protocol::{check_url, Status};
use relay_core::sidecar::{check_owner_id, check_token, is_invite, LocalEvent, Sidecar};
use relay_core::status_icon::Health;
use relay_core::switch::Switch;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, watch};

#[derive(Debug, Clone, Default, Serialize)]
pub struct Link {
    /// "offline" | "connecting" | "online" | "retrying"
    pub state: &'static str,
    pub message: String,
    pub bot: Status,
}

struct Connection {
    streaming: watch::Sender<bool>,
    stop: watch::Sender<bool>,
    commands: mpsc::Sender<Command>,
    audio: mpsc::Sender<Vec<u8>>,
}

pub struct Engine {
    file: SettingsFile,
    settings: Settings,
    link: Arc<Mutex<Link>>,
    connection: Option<Connection>,
    capture: Shared,
    mute_local: Arc<AtomicBool>,
    mute_note: Arc<Mutex<String>>,
    mute: MuteThread,
    /// zwischengespeichert: die Oberfläche fragt oft, der Schlüsselspeicher des Systems soll das nicht jedes Mal sehen
    paired: Arc<AtomicBool>,
    /// zählt Verbindungen: Meldungen einer ersetzten dürfen die neue nicht überschreiben
    generation: Arc<AtomicU32>,
    /// der mitgelieferte Bot, solange er läuft
    sidecar: Option<Sidecar>,
    local: LocalStatus,
    /// einmal beim Start festgestellt: die Oberfläche fragt den Stand oft ab
    local_available: bool,
}

/// Für den Info-Reiter; beides kommt aus der Cargo.toml der App.
#[derive(Serialize)]
pub struct About {
    version: &'static str,
    repository: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    about: About,
    settings: Settings,
    paired: bool,
    link: Link,
    streaming: bool,
    level: u32,
    capture_note: String,
    /// The note only says the chosen program is not running: a hint, no error
    capture_waiting: bool,
    mute_note: String,
    local: LocalStatus,
    /// false: der Bot wurde bei der Installation abgewählt
    local_available: bool,
}

/// Was das Menü im Infobereich anzeigen muss.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TrayState {
    pub streaming: bool,
    pub can_toggle: bool,
    pub in_channel: bool,
    pub health: Health,
}

/// „Gekoppelt“ heißt: für die gewählte Art ist alles eingerichtet.
fn configured(settings: &Settings) -> bool {
    match settings.mode {
        Mode::Remote => {
            !settings.server_url.is_empty() && secret::load(&settings.server_url).is_some()
        }
        Mode::Local => !settings.local_owner_id.is_empty() && secret::load(TOKEN_KEY).is_some(),
    }
}

impl Engine {
    pub fn new(file: SettingsFile) -> Self {
        let settings = file.load();
        // an explicit language applies right away; "auto" waits for the interface, which knows the system language
        relay_core::i18n::set_language(&settings.language);
        let capture = Shared {
            switch: Switch::default(),
            selection: Arc::new(Mutex::new(settings.selection.clone())),
            volume: Arc::new(AtomicU32::new(settings.volume.to_bits())),
            bitrate: Arc::new(AtomicU32::new(settings.bitrate)),
            #[cfg(target_os = "macos")]
            silence: Arc::new(AtomicBool::new(false)),
            boost: Arc::new(AtomicU32::new(0)),
            level: Arc::new(AtomicU32::new(0)),
            note: Arc::new(Mutex::new(String::new())),
            board: Board::default(),
        };
        let link = Arc::new(Mutex::new(Link {
            state: "offline",
            ..Default::default()
        }));
        let mute_local = Arc::new(AtomicBool::new(settings.mute_local));
        let mute_note = Arc::new(Mutex::new(String::new()));
        let mute = {
            let (wanted, switch, link, selection) = (
                mute_local.clone(),
                capture.switch.clone(),
                link.clone(),
                capture.selection.clone(),
            );
            let current = move || {
                // leise nur, solange der Bot wirklich spielt: bei Stopp oder Abbruch ist der Ton hier sofort wieder da
                if !wanted.load(Ordering::Relaxed) || !switch.running() {
                    return None;
                }
                let playing = link
                    .lock()
                    .map(|l| l.state == "online" && l.bot.streaming)
                    .unwrap_or(false);
                let chosen = selection.lock().ok()?.clone();
                // nur ein einzelnes Programm: „alles …“ leise zu stellen ergäbe keinen Sinn
                chosen.filter(|s| playing && matches!(s, Selection::App { .. }))
            };
            MuteThread::start(
                file.0.with_file_name("quiet.json"),
                Wish {
                    current: Box::new(current),
                    note: mute_note.clone(),
                    boost: capture.boost.clone(),
                    #[cfg(target_os = "macos")]
                    silence: capture.silence.clone(),
                },
            )
        };
        let paired = Arc::new(AtomicBool::new(configured(&settings)));
        Self {
            mute_local,
            mute_note,
            mute,
            paired,
            file,
            settings,
            link,
            connection: None,
            capture,
            generation: Arc::new(AtomicU32::new(0)),
            sidecar: None,
            local: LocalStatus::default(),
            local_available: local::available(),
        }
    }

    pub fn snapshot(&self) -> Snapshot {
        let capture_note = self.capture.note.lock().unwrap().clone();
        Snapshot {
            about: About {
                version: env!("CARGO_PKG_VERSION"),
                repository: env!("CARGO_PKG_REPOSITORY"),
            },
            settings: self.settings.clone(),
            paired: self.paired.load(Ordering::Relaxed),
            link: self.link.lock().unwrap().clone(),
            streaming: self.capture.switch.running(),
            level: self.capture.level.load(Ordering::Relaxed),
            capture_waiting: capture_note == relay_core::i18n::t("capture.appNotRunning"),
            capture_note,
            mute_note: self.mute_note.lock().unwrap().clone(),
            local: self.local.clone(),
            local_available: self.local_available,
        }
    }

    /// Für das Soundboard: was spielt, und läuft die Übertragung.
    pub fn board_link(&self) -> (Board, Switch) {
        (self.capture.board.clone(), self.capture.switch.clone())
    }

    pub fn tray_state(&self) -> TrayState {
        let streaming = self.capture.switch.running();
        let link = self.link.lock().unwrap();
        TrayState {
            health: Health::of(link.state, link.bot.channel.as_deref()),
            streaming,
            can_toggle: streaming
                || (self.paired.load(Ordering::Relaxed) && self.settings.selection.is_some()),
            in_channel: link.bot.channel.is_some(),
        }
    }

    /// Start bzw. Stopp aus dem Menü. Ein Fehler landet in der Meldung, die das Fenster zeigt.
    pub fn toggle(&mut self) -> Result<(), String> {
        if self.capture.switch.running() {
            self.stop();
            return Ok(());
        }
        let result = self.start();
        if let Err(e) = &result {
            self.link.lock().unwrap().message = e.clone();
        }
        result
    }

    fn stop_capture(&self) {
        self.capture.switch.stop();
    }

    pub fn disconnect(&mut self) {
        self.stop_capture();
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Some(c) = self.connection.take() {
            let _ = c.stop.send(true);
        }
        *self.link.lock().unwrap() = Link {
            state: "offline",
            ..Default::default()
        };
    }

    /// `remember`: den beim Koppeln erhaltenen Schlüssel behalten. Lokal nicht: dort wechselt der Port, und gekoppelt wird
    /// bei jedem Start neu.
    fn open(&mut self, url: String, credential: Credential, remember: bool) {
        self.disconnect();
        let (streaming, streaming_rx) = watch::channel(false);
        let (stop, stop_rx) = watch::channel(false);
        let (commands, commands_rx) = mpsc::channel(4);
        let (audio, audio_rx) = mpsc::channel(AUDIO_QUEUE);
        let (events, mut inbox) = mpsc::unbounded_channel();
        self.connection = Some(Connection {
            streaming,
            stop,
            commands,
            audio,
        });
        let paired = self.paired.clone();
        let (link, generation, switch, address) = (
            self.link.clone(),
            self.generation.clone(),
            self.capture.switch.clone(),
            url.clone(),
        );
        let mine = generation.load(Ordering::SeqCst);
        link.lock().unwrap().state = "connecting";
        tauri::async_runtime::spawn(run(
            url,
            credential,
            Channels {
                streaming: streaming_rx,
                audio: audio_rx,
                commands: commands_rx,
                stop: stop_rx,
                events,
            },
        ));
        tauri::async_runtime::spawn(async move {
            while let Some(event) = inbox.recv().await {
                // ein neuer Schlüssel wird immer gespeichert, auch wenn die Verbindung gerade ersetzt wird
                if let (Event::Paired(token), true) = (&event, remember) {
                    match secret::save(&address, token) {
                        Ok(()) => paired.store(true, Ordering::Relaxed),
                        Err(e) => {
                            link.lock().unwrap().message =
                                relay_core::i18n::tf("engine.keyNotSaved", &[("error", &e.to_string())])
                        }
                    }
                }
                if generation.load(Ordering::SeqCst) != mine {
                    continue;
                }
                let mut l = link.lock().unwrap();
                match event {
                    Event::Connecting => l.state = "connecting",
                    Event::Paired(_) => {}
                    Event::Ready(bot) => {
                        l.state = "online";
                        l.message.clear();
                        l.bot = bot
                    }
                    Event::Status(bot) => l.bot = bot,
                    Event::Problem(text) => {
                        l.message = text;
                        // z. B. „du bist in keinem Sprachkanal“: nicht weiter aufnehmen, als liefe alles
                        if !l.bot.streaming {
                            switch.stop()
                        }
                    }
                    Event::Retrying(reason, wait) => {
                        l.state = "retrying";
                        l.message = format!("{reason}. Neuer Versuch in {} s.", wait.as_secs())
                    }
                    Event::Closed(reason) => {
                        l.state = "offline";
                        if !reason.is_empty() {
                            l.message = reason
                        }
                        l.bot = Status::default();
                        switch.stop();
                    }
                }
            }
        });
    }

    pub fn pair(&mut self, url: &str, code: &str) -> Result<(), String> {
        let url = check_url(url)?;
        let code = code.trim();
        if code.len() < 8 {
            return Err("Bitte den Code aus /pair eingeben.".into());
        }
        // eine neue Adresse ist erst gekoppelt, wenn der neue Schlüssel da ist
        self.paired.store(
            secret::load(&url).is_some() && url == self.settings.server_url,
            Ordering::Relaxed,
        );
        self.stop_local();
        self.settings.mode = Mode::Remote;
        self.settings.server_url = url.clone();
        self.file.save(&self.settings)?;
        self.open(url, Credential::Code(code.to_string()), true);
        Ok(())
    }

    /// Zwischen Server-Adresse und eigenem Bot wechseln. Beide Einrichtungen bleiben gespeichert; fehlt die der neuen Art,
    /// zeigt die Oberfläche die Einrichtung.
    pub fn set_mode(&mut self, mode: Mode) -> Result<(), String> {
        if mode == self.settings.mode {
            return Ok(());
        }
        let previous = self.settings.mode;
        self.settings.mode = mode;
        if let Err(e) = self.file.save(&self.settings) {
            self.settings.mode = previous;
            return Err(e);
        }
        self.disconnect();
        self.stop_local(); // der eigene Bot läuft nur, solange er benutzt wird
        self.paired
            .store(configured(&self.settings), Ordering::Relaxed);
        if self.paired.load(Ordering::Relaxed) {
            self.launch();
        }
        Ok(())
    }

    /// Beim Programmstart und nach einem Wechsel: tun, was für die gewählte Art nötig ist. Fehler stehen danach in der Meldung.
    pub fn launch(&mut self) {
        if let Err(e) = self.connect() {
            if self.settings.mode == Mode::Local && self.paired.load(Ordering::Relaxed) {
                self.local_failed(e);
            }
        }
    }

    pub fn connect(&mut self) -> Result<(), String> {
        if self.settings.mode == Mode::Local {
            // die Verbindung entsteht, sobald der Bot „bereit“ meldet
            return match self.sidecar {
                Some(_) => Ok(()),
                None => self.start_local(),
            };
        }
        let url = check_url(&self.settings.server_url)?;
        let token = secret::load(&url).ok_or_else(|| relay_core::i18n::t("engine.notPaired"))?;
        self.open(url, Credential::Token(token), true);
        Ok(())
    }

    /// Den mitgelieferten Bot einrichten und starten. Leerer Token: den gespeicherten behalten.
    pub fn setup_local(&mut self, owner_id: &str, token: &str) -> Result<(), String> {
        let owner_id = check_owner_id(owner_id)?;
        if !token.trim().is_empty() {
            secret::save(TOKEN_KEY, &check_token(token)?)?;
        } else if secret::load(TOKEN_KEY).is_none() {
            return Err("Bitte den Bot-Token eingeben.".into());
        }
        self.disconnect();
        self.stop_local();
        self.settings.mode = Mode::Local;
        self.settings.local_owner_id = owner_id;
        self.file.save(&self.settings)?;
        self.paired.store(true, Ordering::Relaxed);
        self.start_local()
    }

    pub fn restart_local(&mut self) -> Result<(), String> {
        if self.settings.mode != Mode::Local {
            return Ok(());
        }
        self.disconnect();
        self.stop_local();
        self.start_local()
    }

    /// Den eigenen Bot anhalten; die Einrichtung bleibt. Er läuft wieder nach „bot starten“, „Start“ oder dem nächsten Programmstart.
    pub fn halt_local(&mut self) {
        if self.settings.mode == Mode::Local {
            self.disconnect();
            self.stop_local();
        }
    }

    /// Der Einladungslink des laufenden eigenen Bots.
    pub fn invite(&self) -> Result<String, String> {
        if is_invite(&self.local.invite) {
            Ok(self.local.invite.clone())
        } else {
            Err("Gerade gibt es keinen Einladungslink.".into())
        }
    }

    /// Den Namen des lokalen Bots bei Discord ändern. Die Antwort kommt später als Ereignis des Bots.
    pub fn rename_bot(&mut self, name: &str) -> Result<(), String> {
        let name = name.trim();
        if !(2..=32).contains(&name.chars().count()) {
            return Err(relay_core::i18n::t("engine.nameLength"));
        }
        if self.settings.mode != Mode::Local || self.local.state != "running" {
            return Err(relay_core::i18n::t("engine.botNotRunning"));
        }
        if self.local.renaming {
            return Ok(());
        }
        let sidecar = self.sidecar.as_mut().ok_or_else(|| relay_core::i18n::t("engine.botNotRunning"))?;
        sidecar.send(&serde_json::json!({ "cmd": "rename", "name": name }))?;
        self.local.renaming = true;
        self.link.lock().unwrap().message.clear();
        Ok(())
    }

    fn start_local(&mut self) -> Result<(), String> {
        let data = self.file.0.with_file_name("bot");
        self.sidecar = Some(local::spawn(&self.settings.local_owner_id, data)?);
        self.local = LocalStatus {
            state: "starting",
            ..Default::default()
        };
        self.link.lock().unwrap().message.clear();
        Ok(())
    }

    fn stop_local(&mut self) {
        self.sidecar = None; // beendet den Prozess
        self.local = LocalStatus::default();
    }

    fn local_failed(&mut self, message: String) {
        self.local.state = "error";
        self.local.message = message.clone();
        self.link.lock().unwrap().message = message;
    }

    fn follow_local(&mut self) {
        let events = match &mut self.sidecar {
            Some(s) => s.poll(),
            None => return,
        };
        for event in events {
            match event {
                LocalEvent::Ready {
                    port,
                    code,
                    bot,
                    invite,
                    servers,
                } => {
                    self.local = LocalStatus {
                        state: "running",
                        message: String::new(),
                        bot,
                        invite,
                        servers,
                        renaming: false,
                    };
                    let url = format!("ws://127.0.0.1:{port}/relay");
                    self.open(url, Credential::Code(code), false);
                }
                LocalEvent::Servers { servers } => self.local.servers = servers,
                LocalEvent::Renamed { bot } => {
                    self.local.bot = bot;
                    self.local.renaming = false;
                }
                LocalEvent::RenameFailed { message, .. } => {
                    self.local.renaming = false;
                    self.link.lock().unwrap().message = message;
                }
                LocalEvent::Error { message, .. } => self.local_failed(message),
                LocalEvent::Exited => {
                    self.disconnect();
                    self.sidecar = None;
                    // eine genauere Meldung des Bots bleibt stehen
                    let message = if self.local.state == "error" {
                        self.local.message.clone()
                    } else {
                        relay_core::i18n::t("engine.botExited")
                    };
                    self.local_failed(message);
                }
            }
        }
    }

    /// Lokal: Bot beenden und Token vergessen. Sonst: beim Server abmelden.
    pub fn unpair(&mut self) {
        self.disconnect();
        if self.settings.mode == Mode::Local {
            self.stop_local();
            secret::delete(TOKEN_KEY);
        } else {
            secret::delete(&self.settings.server_url);
        }
        self.paired.store(false, Ordering::Relaxed);
    }

    pub fn start(&mut self) -> Result<(), String> {
        if self.settings.selection.is_none() {
            return Err(relay_core::i18n::t("engine.chooseSource"));
        }
        capture::check()?;
        let offline = self.link.lock().unwrap().state == "offline";
        if offline {
            self.connect()?;
            if self.settings.mode == Mode::Local {
                return Err(relay_core::i18n::t("engine.botNotReady"));
            }
        }
        let connection = self.connection.as_ref().ok_or_else(|| relay_core::i18n::t("engine.noConnection"))?;
        let Some(this_run) = self.capture.switch.start() else {
            return Ok(());
        };
        self.link.lock().unwrap().message.clear();
        let shared = self.capture.clone();
        let audio = connection.audio.clone();
        std::thread::spawn(move || capture::run(shared, this_run, audio));
        // auch nach einem fehlgeschlagenen Start muss „start“ erneut gesendet werden
        connection.streaming.send_replace(false);
        connection.streaming.send_replace(true);
        Ok(())
    }

    pub fn stop(&mut self) {
        self.stop_capture();
        if let Some(c) = &self.connection {
            c.streaming.send_replace(false);
        }
    }

    pub fn leave(&mut self) {
        self.stop();
        if let Some(c) = &self.connection {
            let _ = c.commands.try_send(Command::Leave);
        }
    }

    pub fn set_selection(&mut self, selection: Selection) -> Result<(), String> {
        *self.capture.selection.lock().unwrap() = Some(selection.clone());
        self.settings.selection = Some(selection);
        self.file.save(&self.settings)
    }

    pub fn set_audio(&mut self, volume: f32, bitrate: u32) -> Result<(), String> {
        self.settings.volume = if volume.is_finite() {
            volume.clamp(0.0, 2.0)
        } else {
            1.0
        };
        self.settings.bitrate = bitrate.clamp(32, 256);
        self.capture
            .volume
            .store(self.settings.volume.to_bits(), Ordering::Relaxed);
        self.capture
            .bitrate
            .store(self.settings.bitrate, Ordering::Relaxed);
        self.file.save(&self.settings)
    }

    /// The interface tells which language is in use: `setting` is what the user chose ("auto" or a code), `resolved` the language
    /// that results (for "auto" the system language). All texts of the Rust side follow from now on.
    pub fn set_language(&mut self, setting: &str, resolved: &str) -> Result<(), String> {
        relay_core::i18n::set_language(resolved);
        if self.settings.language == setting {
            return Ok(());
        }
        self.settings.language = setting.to_string();
        self.file.save(&self.settings)
    }

    /// Die Einstellungen, die in eine Sicherung gehören: nichts, was zu diesem Rechner, Konto oder Bot gehört
    /// (Bot-Adresse, Kopplung, Discord-ID, gewähltes Programm).
    pub fn backup_part(&self) -> serde_json::Value {
        serde_json::json!({
            "volume": self.settings.volume,
            "bitrate": self.settings.bitrate,
            "muteLocal": self.settings.mute_local,
            "language": self.settings.language,
        })
    }

    /// Einstellungen aus einer Sicherung übernehmen; was fehlt oder nicht passt, bleibt wie es ist.
    /// Die Sprache setzt die Oberfläche selbst (sie kennt die Systemsprache).
    pub fn restore_part(&mut self, part: &serde_json::Value) -> Result<(), String> {
        let volume = part["volume"].as_f64().map_or(self.settings.volume, |v| v as f32);
        let bitrate = part["bitrate"].as_u64().map_or(self.settings.bitrate, |v| v.min(u64::from(u32::MAX)) as u32);
        self.set_audio(volume, bitrate)?;
        if let Some(on) = part["muteLocal"].as_bool() {
            self.set_mute_local(on)?;
        }
        Ok(())
    }

    pub fn set_mute_local(&mut self, on: bool) -> Result<(), String> {
        self.mute_local.store(on, Ordering::Relaxed);
        self.settings.mute_local = on;
        self.file.save(&self.settings)
    }

    /// Programmende: Aufnahme beenden und alle Lautstärken zurückgeben.
    pub fn shutdown(&mut self) {
        self.disconnect();
        self.stop_local();
        self.mute.shutdown();
    }

    /// Hat die Aufnahme von selbst aufgehört, soll auch der Bot still werden.
    pub fn reconcile(&mut self) {
        self.follow_local();
        if let Some(c) = &self.connection {
            if *c.streaming.borrow() && !self.capture.switch.running() {
                c.streaming.send_replace(false);
            }
        }
    }
}
