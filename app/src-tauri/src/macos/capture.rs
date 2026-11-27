//! Platzhalter: die Aufnahme über Core-Audio-Prozess-Taps ist noch nicht umgesetzt (siehe docs/MACOS.md und
//! tools/macos-probe). Oberfläche, Kopplung, Verbindung und Menüleiste funktionieren unabhängig davon.
use crate::shared::Shared;
use relay_core::apps::App;
use relay_core::switch::Run;
use tokio::sync::mpsc::Sender;

const MISSING: &str = "Die Tonaufnahme ist unter macOS noch nicht eingebaut.";

/// Vor dem Start gefragt: so tritt der Bot gar nicht erst bei, um dann nichts zu spielen.
pub fn check() -> Result<(), String> {
    Err(MISSING.into())
}

pub fn list_apps() -> Result<Vec<App>, String> {
    Err(MISSING.into())
}

pub fn run(shared: Shared, this: Run, _audio: Sender<Vec<u8>>) {
    if let Ok(mut note) = shared.note.lock() {
        *note = MISSING.into();
    }
    this.end();
}
