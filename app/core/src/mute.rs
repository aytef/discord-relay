//! „Hier stumm, im Kanal hörbar“: die Audio-Sitzungen des gewählten Programms im Windows-Mixer stummschalten, solange
//! gesendet wird. Windows merkt sich eine Stummschaltung oft über Neustarts des Programms hinweg. Deshalb gilt:
//! wir geben alles zurück, was WIR stumm geschaltet haben, und merken es uns **vorher** auf der Platte (Absturz).
use std::collections::{BTreeSet, HashMap, HashSet};

#[derive(Debug, Clone)]
pub struct Session {
    /// Eindeutig für diese Sitzung; ändert sich, wenn das Programm neu startet.
    pub id: String,
    /// Oberster Prozess des Programms und dessen Name.
    pub root: u32,
    pub name: String,
    pub muted: bool,
}

pub trait Mixer {
    fn sessions(&mut self) -> Result<Vec<Session>, String>;
    fn set_mute(&mut self, id: &str, muted: bool) -> Result<(), String>;
}

/// Dauerhaftes Gedächtnis: Programmnamen (klein geschrieben), deren Stummschaltung noch zurückzunehmen ist.
pub trait Journal {
    fn save(&mut self, names: &BTreeSet<String>) -> Result<(), String>;
}

pub struct MuteKeeper<J: Journal> {
    journal: J,
    owed: BTreeSet<String>,
    /// Von uns stumm geschaltete Sitzungen (Kennung → Programmname)
    ours: HashMap<String, String>,
    /// Vom Benutzer selbst stumm geschaltet: fassen wir nie an, auch nicht beim Zurückgeben nach Programmnamen
    theirs: HashSet<String>,
    /// Schon einmal behandelt: hebt der Benutzer die Stummschaltung selbst auf, bleibt es dabei
    seen: HashSet<String>,
    target: Option<u32>,
}

impl<J: Journal> MuteKeeper<J> {
    pub fn new(journal: J, owed: BTreeSet<String>) -> Self {
        Self {
            journal,
            owed,
            ours: HashMap::new(),
            theirs: HashSet::new(),
            seen: HashSet::new(),
            target: None,
        }
    }

    /// Gibt es noch etwas zurückzugeben oder zu tun? Sonst muss der Mixer gar nicht befragt werden.
    pub fn idle(&self, target: Option<u32>) -> bool {
        target.is_none() && self.ours.is_empty() && self.owed.is_empty()
    }

    /// `target`: Programm, das gerade stumm sein soll, oder `None`. Regelmäßig aufrufen.
    pub fn tick(&mut self, mixer: &mut dyn Mixer, target: Option<u32>) -> Result<(), String> {
        let sessions = mixer.sessions()?;
        if target != self.target {
            self.seen.clear();
            self.target = target;
        }

        // 1. zurückgeben: alles, was nicht (mehr) zum Ziel gehört
        let target_names: HashSet<String> = sessions
            .iter()
            .filter(|s| Some(s.root) == target)
            .map(|s| s.name.to_lowercase())
            .collect();
        let mut restored: BTreeSet<String> = BTreeSet::new();
        let mut failed: BTreeSet<String> = BTreeSet::new();
        for s in &sessions {
            let name = s.name.to_lowercase();
            if Some(s.root) == target || target_names.contains(&name) || self.theirs.contains(&s.id)
            {
                continue;
            }
            // eigene Sitzung, oder (nach Absturz/Neustart des Programms) eine übernommene Stummschaltung
            if self.ours.contains_key(&s.id) || self.owed.contains(&name) {
                match if s.muted {
                    mixer.set_mute(&s.id, false)
                } else {
                    Ok(())
                } {
                    Ok(()) => {
                        self.ours.remove(&s.id);
                        restored.insert(name);
                    }
                    Err(_) => {
                        failed.insert(name);
                    }
                }
            }
        }
        // Sitzungen, die es nicht mehr gibt, vergessen wir; die Schuld (nach Name) bleibt, bis das Programm wieder auftaucht
        let alive: HashSet<&str> = sessions.iter().map(|s| s.id.as_str()).collect();
        let gone: HashSet<String> = self
            .ours
            .iter()
            .filter(|(id, _)| !alive.contains(id.as_str()))
            .map(|(_, n)| n.clone())
            .collect();
        self.ours.retain(|id, _| alive.contains(id.as_str()));
        self.theirs.retain(|id| alive.contains(id.as_str()));
        let mut changed = false;
        for name in restored {
            if !failed.contains(&name)
                && !gone.contains(&name)
                && !self.ours.values().any(|n| *n == name)
            {
                changed |= self.owed.remove(&name);
            }
        }
        if changed {
            self.journal.save(&self.owed)?;
        }

        // 2. stummschalten: neue Sitzungen des Ziels. Ob eine schon stumme Sitzung uns gehört, entscheidet der Stand
        // VOR diesem Durchgang, sonst hinge es von der Reihenfolge ab
        let owed_before = self.owed.clone();
        for s in sessions.iter().filter(|s| Some(s.root) == target) {
            if !self.seen.insert(s.id.clone()) {
                continue;
            }
            let name = s.name.to_lowercase();
            if s.muted {
                // schon stumm: gehört uns nur, wenn es unsere alte Stummschaltung ist, sonst die des Benutzers
                if owed_before.contains(&name) && !self.theirs.contains(&s.id) {
                    self.ours.insert(s.id.clone(), name);
                } else if !self.ours.contains_key(&s.id) {
                    self.theirs.insert(s.id.clone());
                }
                continue;
            }
            // erst merken, dann stummschalten: stürzt die App dazwischen ab, wird trotzdem zurückgegeben
            if self.owed.insert(name.clone()) {
                if let Err(e) = self.journal.save(&self.owed) {
                    self.owed.remove(&name);
                    self.seen.remove(&s.id);
                    return Err(format!(
                        "nicht stumm geschaltet, Merkdatei nicht schreibbar: {e}"
                    ));
                }
            }
            mixer.set_mute(&s.id, true)?;
            self.ours.insert(s.id.clone(), name);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    #[derive(Default)]
    struct Fake {
        list: Vec<Session>,
    }
    impl Mixer for Fake {
        fn sessions(&mut self) -> Result<Vec<Session>, String> {
            Ok(self.list.clone())
        }
        fn set_mute(&mut self, id: &str, muted: bool) -> Result<(), String> {
            self.list
                .iter_mut()
                .find(|s| s.id == id)
                .ok_or("weg")?
                .muted = muted;
            Ok(())
        }
    }
    #[derive(Clone, Default)]
    struct Disk(Rc<RefCell<BTreeSet<String>>>, Rc<RefCell<bool>>);
    impl Journal for Disk {
        fn save(&mut self, names: &BTreeSet<String>) -> Result<(), String> {
            if *self.1.borrow() {
                return Err("voll".into());
            }
            *self.0.borrow_mut() = names.clone();
            Ok(())
        }
    }
    fn s(id: &str, root: u32, name: &str, muted: bool) -> Session {
        Session {
            id: id.into(),
            root,
            name: name.into(),
            muted,
        }
    }
    fn muted(f: &Fake) -> Vec<&str> {
        f.list
            .iter()
            .filter(|s| s.muted)
            .map(|s| s.id.as_str())
            .collect()
    }

    #[test]
    fn nur_das_ziel_wird_stumm_und_alles_kommt_zurueck() {
        let disk = Disk::default();
        let mut k = MuteKeeper::new(disk.clone(), BTreeSet::new());
        let mut m = Fake {
            list: vec![
                s("a", 1, "Firefox.exe", false),
                s("b", 1, "Firefox.exe", false),
                s("c", 2, "game.exe", false),
            ],
        };
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(muted(&m), ["a", "b"]);
        assert!(disk.0.borrow().contains("firefox.exe"));
        m.list.push(s("d", 1, "Firefox.exe", false)); // neuer Tab mit eigener Sitzung
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(muted(&m), ["a", "b", "d"]);
        k.tick(&mut m, None).unwrap();
        assert!(muted(&m).is_empty() && disk.0.borrow().is_empty() && k.idle(None));
    }

    #[test]
    fn eigene_stummschaltungen_gelten_auch_in_anderer_reihenfolge() {
        let mut k = MuteKeeper::new(Disk::default(), BTreeSet::new());
        let mut m = Fake {
            list: vec![s("b", 1, "p.exe", false), s("a", 1, "p.exe", true)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        k.tick(&mut m, Some(2)).unwrap(); // Quellenwechsel
        k.tick(&mut m, Some(1)).unwrap(); // und zurück
        k.tick(&mut m, None).unwrap();
        assert_eq!(muted(&m), ["a"]);
    }

    #[test]
    fn eigene_stummschaltungen_des_benutzers_bleiben_unberuehrt() {
        let mut k = MuteKeeper::new(Disk::default(), BTreeSet::new());
        let mut m = Fake {
            list: vec![
                s("a", 1, "p.exe", true),
                s("b", 1, "p.exe", false),
                s("x", 2, "q.exe", true),
            ],
        };
        k.tick(&mut m, Some(1)).unwrap();
        m.list[1].muted = false; // Benutzer hebt es im Mixer selbst auf
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(muted(&m), ["a", "x"]);
        k.tick(&mut m, None).unwrap();
        assert_eq!(muted(&m), ["a", "x"]);
    }

    #[test]
    fn quellenwechsel_gibt_die_alte_quelle_frei() {
        let mut k = MuteKeeper::new(Disk::default(), BTreeSet::new());
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", false), s("b", 2, "q.exe", false)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        k.tick(&mut m, Some(2)).unwrap();
        assert_eq!(muted(&m), ["b"]);
    }

    #[test]
    fn nach_absturz_oder_geschlossenem_programm_wird_nachgeholt() {
        let disk = Disk::default();
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", false)],
        };
        MuteKeeper::new(disk.clone(), BTreeSet::new())
            .tick(&mut m, Some(1))
            .unwrap(); // „Absturz“
        assert_eq!(muted(&m), ["a"]);
        let owed = disk.0.borrow().clone();
        let mut again = MuteKeeper::new(disk.clone(), owed);
        // das Programm ist gerade zu: die Schuld bleibt bestehen
        let mut empty = Fake::default();
        again.tick(&mut empty, None).unwrap();
        assert!(!again.idle(None) && disk.0.borrow().contains("p.exe"));
        // es startet neu, Windows hat sich „stumm“ gemerkt
        let mut back = Fake {
            list: vec![s("neu", 7, "P.exe", true)],
        };
        again.tick(&mut back, None).unwrap();
        assert!(muted(&back).is_empty() && disk.0.borrow().is_empty());
    }

    #[test]
    fn neustart_waehrend_des_sendens_bleibt_unsere_stummschaltung() {
        let disk = Disk::default();
        let mut k = MuteKeeper::new(disk.clone(), BTreeSet::new());
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", false)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        m.list = vec![s("a2", 9, "p.exe", true)];
        k.tick(&mut m, Some(9)).unwrap();
        k.tick(&mut m, None).unwrap();
        assert!(muted(&m).is_empty() && disk.0.borrow().is_empty());
    }

    #[test]
    fn ohne_merkdatei_wird_gar_nicht_stumm_geschaltet() {
        let disk = Disk::default();
        *disk.1.borrow_mut() = true;
        let mut k = MuteKeeper::new(disk, BTreeSet::new());
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", false)],
        };
        assert!(k.tick(&mut m, Some(1)).is_err());
        assert!(muted(&m).is_empty());
    }
}
