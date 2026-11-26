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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub server_url: String,
    pub selection: Option<Selection>,
    /// 1.0 = unverändert.
    pub volume: f32,
    pub bitrate: u32,
    /// Die gewählte Quelle hier am PC unhörbar machen, solange sie gesendet wird.
    pub mute_local: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            server_url: String::new(),
            selection: None,
            volume: 1.0,
            bitrate: 128,
            mute_local: false,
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
