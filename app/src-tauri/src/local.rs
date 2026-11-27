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
}

impl Default for LocalStatus {
    fn default() -> Self {
        Self {
            state: "stopped",
            message: String::new(),
            bot: String::new(),
            invite: String::new(),
            servers: 0,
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

pub fn spawn(owner_id: &str, data: PathBuf) -> Result<Sidecar, String> {
    let token = secret::load(TOKEN_KEY).ok_or("Kein Bot-Token gespeichert.")?;
    let mut command = Command::new(program()?);
    // der Token geht nur über die Umgebung an den Bot: nie als Argument (für alle sichtbar), nie in eine Datei
    command
        .env("RELAY_LOCAL", "1")
        .env("DISCORD_TOKEN", token)
        .env("DISCORD_OWNER_ID", owner_id)
        .env("DATA_DIR", data);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: kein Konsolenfenster
    }
    Sidecar::spawn(command).map_err(|e| format!("Bot lässt sich nicht starten: {e}"))
}
