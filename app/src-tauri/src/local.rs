//! Startet den mitgelieferten Bot und merkt sich, was er meldet.
use crate::secret;
use relay_core::sidecar::Sidecar;
use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

/// Eintrag im Schlüsselspeicher für den Discord-Token des lokalen Bots (Server-Schlüssel stehen unter ihrer Adresse).
pub const TOKEN_KEY: &str = "local-bot-token";

#[derive(Debug, Clone, Serialize)]
pub struct LocalStatus {
    /// "stopped" | "starting" | "running" | "error"
    pub state: &'static str,
    pub message: String,
    pub bot: String,
    pub invite: String,
    pub servers: u32,
    /// Eine Namensänderung läuft gerade (Discord antwortet noch)
    pub renaming: bool,
}

impl Default for LocalStatus {
    fn default() -> Self {
        Self {
            state: "stopped",
            message: String::new(),
            bot: String::new(),
            invite: String::new(),
            servers: 0,
            renaming: false,
        }
    }
}

/// Wurde der Bot mitinstalliert? Der Windows-Installer lässt ihn abwählen.
pub fn available() -> bool {
    program().is_ok()
}

/// Tauri legt das Beiprogramm neben die App (siehe `externalBin` in tauri.conf.json).
fn program() -> Result<PathBuf, String> {
    let app = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = app.with_file_name(format!("relay-bot{}", std::env::consts::EXE_SUFFIX));
    if path.is_file() {
        return Ok(path);
    }
    Err(format!("Der mitgelieferte Bot fehlt: {}", path.display()))
}

/// Mit Bordmitteln und ohne Shell: die Adresse ist ein einzelnes Argument (geprüft mit `is_invite`).
pub fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    let mut command = {
        let mut c = Command::new("rundll32.exe");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = Command::new("/usr/bin/open");
    command
        .arg(url)
        .spawn()
        .map(|mut child| {
            // abholen, damit unter macOS kein toter Prozess stehen bleibt
            std::thread::spawn(move || child.wait());
        })
        .map_err(|e| relay_core::i18n::tf("local.browserFailed", &[("error", &e.to_string())]))
}

pub fn spawn(owner_id: &str, data: PathBuf) -> Result<Sidecar, String> {
    let token = secret::load(TOKEN_KEY).ok_or("Kein Bot-Token gespeichert.")?;
    let mut command = Command::new(program()?);
    // der Token geht nur über die Umgebung an den Bot: nie als Argument (für alle sichtbar), nie in eine Datei
    command
        .env("RELAY_LOCAL", "1")
        .env("DISCORD_TOKEN", token)
        .env("DISCORD_OWNER_ID", owner_id)
        .env("DATA_DIR", data)
        // the bot answers in this language where it does not know the user's own (its presence, start errors)
        .env("BOT_LANGUAGE", relay_core::i18n::language());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: kein Konsolenfenster
    }
    Sidecar::spawn(command).map_err(|e| relay_core::i18n::tf("local.botStartFailed", &[("error", &e.to_string())]))
}
