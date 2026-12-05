use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Was aufgenommen wird.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Selection {
    /// Ein Programm samt Unterprozessen.
    App { name: String, pid: u32 },
    /// Alles außer Discord: die Stimmen aus dem Sprachkanal landen nicht wieder im Kanal.
    AllExceptDiscord,
    /// Der gesamte Ton des PCs.
    All,
}

/// Wo der Bot läuft.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Irgendwo anders; die App kennt seine Adresse.
    #[default]
    Remote,
    /// Mitgeliefert: die App startet ihn selbst.
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub mode: Mode,
    /// Nur lokal: die eigene Discord-Benutzer-ID. Der Token dazu liegt im Schlüsselspeicher, nicht hier.
    pub local_owner_id: String,
    pub server_url: String,
    pub selection: Option<Selection>,
    /// 1.0 = unverändert.
    pub volume: f32,
    pub bitrate: u32,
    /// Die gewählte Quelle hier am PC unhörbar machen, solange sie gesendet wird.
    pub mute_local: bool,
    /// Language of the interface: "auto" (follow the system) or a language code such as "de".
    pub language: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            mode: Mode::Remote,
            local_owner_id: String::new(),
            server_url: String::new(),
            selection: None,
            volume: 1.0,
            bitrate: 128,
            mute_local: false,
            language: "auto".into(),
        }
    }
}

pub struct SettingsFile(pub PathBuf);

impl SettingsFile {
    pub fn load(&self) -> Settings {
        std::fs::read_to_string(&self.0)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }
    pub fn save(&self, settings: &Settings) -> Result<(), String> {
        if let Some(dir) = self.0.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let next = self.0.with_extension("neu");
        std::fs::write(
            &next,
            serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        std::fs::rename(next, &self.0).map_err(|e| e.to_string())
    }
}
