//! Der Kopplungs-Schlüssel liegt in der Windows-Anmeldeinformationsverwaltung bzw. im macOS-Schlüsselbund, nicht in einer Datei.
//! Er gehört zu genau einer Server-Adresse und wird nie an eine andere geschickt.
use keyring::Entry;

fn entry(url: &str) -> Result<Entry, String> {
    Entry::new("DiscordRelayCompanion", url).map_err(|e| e.to_string())
}
pub fn load(url: &str) -> Option<String> {
    entry(url).ok()?.get_password().ok()
}
pub fn save(url: &str, token: &str) -> Result<(), String> {
    entry(url)?.set_password(token).map_err(|e| e.to_string())
}
pub fn delete(url: &str) {
    if let Ok(e) = entry(url) {
        let _ = e.delete_credential();
    }
}
