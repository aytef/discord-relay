//! Welche Programme lassen sich auswählen? Browser und viele Player spielen aus einem Unterprozess ab; aufgenommen
//! wird deshalb der oberste Prozess desselben Programms samt allen Unterprozessen.
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct Process {
    pub pid: u32,
    pub parent: Option<u32>,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct App {
    /// Programmname, z. B. "firefox.exe": überlebt einen Neustart des Programms (die PID nicht).
    pub name: String,
    pub pid: u32,
    pub playing: bool,
}

pub fn root_of(pid: u32, processes: &HashMap<u32, Process>) -> u32 {
    let mut current = pid;
    // begrenzt: PIDs werden wiederverwendet, so können scheinbare Kreise entstehen
    for _ in 0..32 {
        let Some(p) = processes.get(&current) else {
            break;
        };
        match p.parent.and_then(|id| processes.get(&id)) {
            Some(parent) if parent.pid != current && parent.name.eq_ignore_ascii_case(&p.name) => {
                current = parent.pid
            }
            _ => break,
        }
    }
    current
}

/// Aus den Audio-Sitzungen (PID, spielt gerade) die wählbaren Programme, spielende zuerst.
pub fn group(
    sessions: &[(u32, bool)],
    processes: &HashMap<u32, Process>,
    own_pid: u32,
) -> Vec<App> {
    let mut apps: Vec<App> = Vec::new();
    for &(pid, playing) in sessions {
        let root = root_of(pid, processes);
        let Some(p) = processes.get(&root) else {
            continue;
        };
        if pid == 0 || root == own_pid {
            continue; // 0 = Systemklänge
        }
        match apps.iter_mut().find(|a| a.pid == root) {
            Some(a) => a.playing |= playing,
            None => apps.push(App {
                name: p.name.clone(),
                pid: root,
                playing,
            }),
        }
    }
    apps.sort_by(|a, b| {
        b.playing
            .cmp(&a.playing)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then(a.pid.cmp(&b.pid))
    });
    apps
}

/// Oberster Prozess eines Programms nach Name (ohne Groß-/Kleinschreibung), z. B. "discord.exe".
pub fn find_root(name: &str, processes: &HashMap<u32, Process>) -> Option<u32> {
    processes
        .values()
        .filter(|p| p.name.eq_ignore_ascii_case(name))
        .map(|p| root_of(p.pid, processes))
        .min()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn table(list: &[(u32, Option<u32>, &str)]) -> HashMap<u32, Process> {
        list.iter()
            .map(|&(pid, parent, name)| {
                (
                    pid,
                    Process {
                        pid,
                        parent,
                        name: name.into(),
                    },
                )
            })
            .collect()
    }

    #[test]
    fn unterprozesse_werden_zum_programm_zusammengefasst() {
        let p = table(&[
            (1, None, "explorer.exe"),
            (10, Some(1), "chrome.exe"),
            (11, Some(10), "chrome.exe"),
            (12, Some(11), "Chrome.exe"),
            (20, Some(1), "Spotify.exe"),
            (30, Some(1), "relay.exe"),
        ]);
        let apps = group(
            &[
                (12, true),
                (11, false),
                (20, false),
                (30, true),
                (0, true),
                (999, true),
            ],
            &p,
            30,
        );
        assert_eq!(
            apps,
            vec![
                App {
                    name: "chrome.exe".into(),
                    pid: 10,
                    playing: true
                },
                App {
                    name: "Spotify.exe".into(),
                    pid: 20,
                    playing: false
                }
            ]
        );
        assert_eq!(find_root("spotify.exe", &p), Some(20));
        assert_eq!(find_root("discord.exe", &p), None);
    }

    #[test]
    fn kreise_in_der_prozesstabelle_haengen_nicht() {
        let p = table(&[
            (1, Some(2), "a.exe"),
            (2, Some(1), "a.exe"),
            (3, Some(3), "b.exe"),
        ]);
        let _ = root_of(1, &p);
        assert_eq!(root_of(3, &p), 3);
    }
}
