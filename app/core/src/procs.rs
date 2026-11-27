//! macOS: aus den Audio-Prozessen die wählbaren Programme bilden und bestimmen, was ein Tap erfassen soll. Anders als unter
//! Windows lassen sich mehrere Prozesse zugleich erfassen oder ausschließen. Welcher Prozess zu welchem Programm gehört, sagt
//! das System (siehe native/macos_tap.m): bei Safari und Chrome spielt nicht das Programm selbst, sondern ein Hilfsprozess.
use crate::apps::App;

#[derive(Debug, Clone)]
pub struct AudioProcess {
    /// Core-Audio-Kennung, die der Tap erwartet
    pub object: u32,
    pub pid: u32,
    /// Prozess, Name und Bundle-Kennung des Programms, zu dem er gehört
    pub owner: u32,
    pub name: String,
    pub bundle: String,
    pub playing: bool,
    /// Programm mit eigener Oberfläche (Dock); alles andere zeigt die Liste nur, während es spielt
    pub regular: bool,
}

/// Die wählbaren Programme, spielende zuerst.
pub fn apps(processes: &[AudioProcess], own_pid: u32) -> Vec<App> {
    let mut found: Vec<(App, bool)> = Vec::new();
    for p in processes {
        if p.owner == own_pid || p.pid == own_pid || p.name.is_empty() {
            continue;
        }
        match found.iter_mut().find(|(a, _)| a.pid == p.owner) {
            Some((a, regular)) => {
                a.playing |= p.playing;
                *regular |= p.regular;
            }
            None => found.push((
                App {
                    name: p.name.clone(),
                    pid: p.owner,
                    playing: p.playing,
                },
                p.regular,
            )),
        }
    }
    let mut apps: Vec<App> = found
        .into_iter()
        .filter(|(a, regular)| a.playing || *regular)
        .map(|(a, _)| a)
        .collect();
    apps.sort_by_key(|a| (!a.playing, a.name.to_lowercase()));
    apps
}

fn sorted(mut objects: Vec<u32>) -> Vec<u32> {
    objects.sort_unstable();
    objects
}

/// Alle Prozesse eines Programms. Nach dessen Neustart stimmt die PID nicht mehr, dann zählt der Name. Leer: läuft nicht.
pub fn of_app(processes: &[AudioProcess], name: &str, pid: u32) -> Vec<u32> {
    let same = |p: &&AudioProcess| p.name.eq_ignore_ascii_case(name);
    let owner = processes
        .iter()
        .filter(same)
        .find(|p| p.owner == pid)
        .or_else(|| processes.iter().find(same))
        .map(|p| p.owner);
    sorted(
        processes
            .iter()
            .filter(|p| Some(p.owner) == owner)
            .map(|p| p.object)
            .collect(),
    )
}

/// Was beim Erfassen von „allem“ draußen bleibt: wir selbst, auf Wunsch auch Discord (samt PTB und Canary).
pub fn excluded(processes: &[AudioProcess], own_pid: u32, discord: bool) -> Vec<u32> {
    sorted(
        processes
            .iter()
            .filter(|p| {
                p.pid == own_pid
                    || p.owner == own_pid
                    || (discord && p.bundle.to_lowercase().starts_with("com.hnc.discord"))
            })
            .map(|p| p.object)
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(object: u32, pid: u32, owner: u32, name: &str, bundle: &str) -> AudioProcess {
        AudioProcess {
            object,
            pid,
            owner,
            name: name.into(),
            bundle: bundle.into(),
            playing: false,
            regular: true,
        }
    }
    fn list() -> Vec<AudioProcess> {
        let mut l = vec![
            p(10, 100, 100, "Musik", "com.apple.Music"),
            p(30, 301, 300, "Safari", "com.apple.Safari"),
            p(20, 300, 300, "Safari", "com.apple.Safari"),
            p(40, 400, 400, "Discord", "com.hnc.Discord"),
            p(41, 401, 400, "Discord", "com.hnc.Discord"),
            p(50, 500, 500, "audiomxd", ""),
            p(60, 900, 900, "Discord Relay", "de.aytef.discordrelay"),
        ];
        l[1].playing = true; // Safaris Hilfsprozess
        l[5].regular = false;
        l
    }

    #[test]
    fn hilfsprozesse_zaehlen_zum_programm_und_dienste_fehlen() {
        let names: Vec<(String, bool)> = apps(&list(), 900)
            .into_iter()
            .map(|a| (a.name, a.playing))
            .collect();
        assert_eq!(
            names,
            [
                ("Safari".to_string(), true),
                ("Discord".into(), false),
                ("Musik".into(), false)
            ]
        );
        let mut playing = list();
        playing[5].playing = true; // ein Dienst, der gerade spielt, ist wählbar
        assert!(apps(&playing, 900).iter().any(|a| a.name == "audiomxd"));
    }

    #[test]
    fn programm_samt_hilfsprozessen_auch_nach_neustart() {
        assert_eq!(of_app(&list(), "Safari", 300), [20, 30]);
        assert_eq!(of_app(&list(), "safari", 1), [20, 30]);
        assert!(of_app(&list(), "Spotify", 100).is_empty()); // die PID eines anderen Programms zählt nicht
    }

    #[test]
    fn ausschluss() {
        assert_eq!(excluded(&list(), 900, false), [60]);
        assert_eq!(excluded(&list(), 900, true), [40, 41, 60]);
    }
}
