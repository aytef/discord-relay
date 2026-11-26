//! „Hier stumm, im Kanal hörbar“: das gewählte Programm im Windows-Mixer fast unhörbar leise stellen, solange gesendet
//! wird, und die Aufnahme digital wieder verstärken. Echtes Stummschalten geht nicht: auf echtem Windows ist dann
//! auch die Aufnahme stumm. Windows merkt sich die Lautstärke oft über Neustarts des Programms hinweg. Deshalb gilt:
//! wir geben alles zurück, was WIR verstellt haben, und merken uns den alten Wert **vorher** auf der Platte (Absturz).
use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::{Duration, Instant};

/// Lautstärke im Mixer während des Sendens: 0,1 % (−60 dB).
pub const QUIET: f32 = 0.001;
/// Bis hierhin gilt eine Sitzung als „noch auf unserem leisen Wert“ (Rundung durch Windows).
const STILL_QUIET: f32 = QUIET * 1.5;

#[derive(Debug, Clone)]
pub struct Session {
    /// Eindeutig für diese Sitzung; ändert sich, wenn das Programm neu startet.
    pub id: String,
    /// Oberster Prozess des Programms und dessen Name.
    pub root: u32,
    pub name: String,
    pub volume: f32,
    pub muted: bool,
}

pub trait Mixer {
    fn sessions(&mut self) -> Result<Vec<Session>, String>;
    fn set_volume(&mut self, id: &str, volume: f32) -> Result<(), String>;
}

/// Noch zurückzugeben: Programmname (klein geschrieben) → Lautstärke vorher.
pub type Debts = BTreeMap<String, f32>;

pub trait Journal {
    fn save(&mut self, debts: &Debts) -> Result<(), String>;
}

pub struct MuteKeeper<J: Journal> {
    journal: J,
    owed: Debts,
    /// Von uns leise gestellte Sitzungen (Kennung → Programmname)
    ours: HashMap<String, String>,
    /// Vom Benutzer selbst stumm oder ganz leise gestellt: fassen wir nie an
    theirs: HashSet<String>,
    /// Schon einmal behandelt: stellt der Benutzer die Lautstärke selbst um, bleibt es dabei
    seen: HashSet<String>,
    target: Option<u32>,
    factor: Option<f32>,
}

impl<J: Journal> MuteKeeper<J> {
    pub fn new(journal: J, owed: Debts) -> Self {
        Self {
            journal,
            owed,
            ours: HashMap::new(),
            theirs: HashSet::new(),
            seen: HashSet::new(),
            target: None,
            factor: None,
        }
    }

    /// Gibt es noch etwas zurückzugeben oder zu tun? Sonst muss der Mixer gar nicht befragt werden.
    pub fn idle(&self, target: Option<u32>) -> bool {
        target.is_none() && self.ours.is_empty() && self.owed.is_empty()
    }

    /// Um so viel muss die Aufnahme verstärkt werden, damit sie wie vorher klingt; `None` = nicht verstärken.
    pub fn factor(&self) -> Option<f32> {
        self.factor
    }

    /// `target`: Programm, das gerade leise sein soll, oder `None`. Regelmäßig aufrufen.
    pub fn tick(&mut self, mixer: &mut dyn Mixer, target: Option<u32>) -> Result<(), String> {
        self.factor = None; // bei jedem Fehler lieber nicht verstärken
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
        let mut restored: HashSet<String> = HashSet::new();
        let mut failed: HashSet<String> = HashSet::new();
        for s in &sessions {
            let name = s.name.to_lowercase();
            if Some(s.root) == target || target_names.contains(&name) || self.theirs.contains(&s.id)
            {
                continue;
            }
            // eigene Sitzung, oder (nach Absturz/Neustart des Programms) eine übernommene
            let Some(&before) = self.owed.get(&name) else {
                continue;
            };
            // nur zurückstellen, was noch auf unserem Wert steht: sonst hat der Benutzer selbst geregelt
            let result = if s.volume <= STILL_QUIET {
                mixer.set_volume(&s.id, before)
            } else {
                Ok(())
            };
            match result {
                Ok(()) => {
                    self.ours.remove(&s.id);
                    restored.insert(name);
                }
                Err(_) => {
                    failed.insert(name);
                }
            }
        }
        // verschwundene Sitzungen vergessen; die Schuld (nach Name) bleibt, bis das Programm wieder auftaucht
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
                changed |= self.owed.remove(&name).is_some();
            }
        }
        if changed {
            self.journal.save(&self.owed)?;
        }

        // 2. leise stellen: neue Sitzungen des Ziels. Ob eine schon leise Sitzung uns gehört, entscheidet der Stand
        // VOR diesem Durchgang, sonst hinge es von der Reihenfolge ab
        let owed_before: HashSet<String> = self.owed.keys().cloned().collect();
        let mut quieted: HashSet<&str> = HashSet::new();
        for s in sessions.iter().filter(|s| Some(s.root) == target) {
            if !self.seen.insert(s.id.clone()) {
                continue;
            }
            let name = s.name.to_lowercase();
            if s.muted || s.volume <= STILL_QUIET {
                if !s.muted && owed_before.contains(&name) && !self.theirs.contains(&s.id) {
                    self.ours.insert(s.id.clone(), name);
                } else if !self.ours.contains_key(&s.id) {
                    self.theirs.insert(s.id.clone());
                }
                continue;
            }
            // erst merken, dann leise stellen: stürzt die App dazwischen ab, wird trotzdem zurückgegeben
            if !self.owed.contains_key(&name) {
                self.owed.insert(name.clone(), s.volume);
                if let Err(e) = self.journal.save(&self.owed) {
                    self.owed.remove(&name);
                    self.seen.remove(&s.id);
                    return Err(format!(
                        "nicht leise gestellt, Merkdatei nicht schreibbar: {e}"
                    ));
                }
            }
            mixer.set_volume(&s.id, QUIET)?;
            quieted.insert(&s.id);
            self.ours.insert(s.id.clone(), name);
        }

        // verstärkt wird nur, wenn wir selbst etwas vom Ziel leise gestellt haben und nichts davon laut ist
        // (z. B. hat der Benutzer den Regler wieder hochgezogen)
        if sessions.iter().any(|s| {
            Some(s.root) == target
                && !s.muted
                && s.volume > STILL_QUIET
                && !quieted.contains(s.id.as_str())
        }) {
            return Ok(());
        }
        self.factor = sessions
            .iter()
            .filter(|s| Some(s.root) == target && self.ours.contains_key(&s.id))
            .find_map(|s| self.owed.get(&s.name.to_lowercase()))
            .map(|before| before / QUIET);
        Ok(())
    }
}

/// So weit darf das Verstärkte über die Vollaussteuerung gehen, bevor etwas nicht stimmen kann.
const LIMIT: f32 = 1.25;
const HOLD: Duration = Duration::from_millis(500);
/// So viele Eingriffe ohne eine einzige Verstärkung dazwischen (1 s lauter Ton): die Leisestellung wirkt nicht.
const GIVE_UP: u32 = 50;

/// Verstärkt die leise Aufnahme, mit Sicherung: **korrekt** leiser Ton kann verstärkt nie über die Vollaussteuerung
/// kommen. Passiert das doch (die Leisestellung wirkt nicht oder noch nicht), wird nicht verstärkt, sonst käme im
/// Kanal ein ohrenbetäubendes Zerrsignal an.
#[derive(Default)]
pub struct Boost {
    blocked_until: Option<Instant>,
    /// So oft hintereinander musste die Sicherung eingreifen.
    trips: u32,
}

impl Boost {
    /// Die Aufnahme bleibt laut, obwohl leise gestellt wurde: bis zum nächsten Neuansetzen wird nicht verstärkt.
    pub fn gave_up(&self) -> bool {
        self.trips >= GIVE_UP
    }

    pub fn apply(&mut self, frame: &mut [f32], factor: Option<f32>, now: Instant) {
        let Some(factor) = factor.filter(|f| f.is_finite() && *f > 1.0) else {
            self.blocked_until = None;
            self.trips = 0;
            return;
        };
        let peak = frame
            .iter()
            .fold(0f32, |m, s| if s.is_finite() { m.max(s.abs()) } else { m });
        if peak * factor > LIMIT {
            self.blocked_until = Some(now + HOLD);
            self.trips = self.trips.saturating_add(1);
            return;
        }
        if self.gave_up() {
            return;
        }
        // nach einem Eingriff kurz warten: leise Stellen eines NICHT abgesenkten Signals würden sonst hochgerissen
        if self.blocked_until.is_some_and(|until| now < until) {
            return;
        }
        self.trips = 0;
        for s in frame.iter_mut() {
            *s *= factor;
        }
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
        fn set_volume(&mut self, id: &str, volume: f32) -> Result<(), String> {
            self.list
                .iter_mut()
                .find(|s| s.id == id)
                .ok_or("weg")?
                .volume = volume;
            Ok(())
        }
    }
    #[derive(Clone, Default)]
    struct Disk(Rc<RefCell<Debts>>, Rc<RefCell<bool>>);
    impl Journal for Disk {
        fn save(&mut self, debts: &Debts) -> Result<(), String> {
            if *self.1.borrow() {
                return Err("voll".into());
            }
            *self.0.borrow_mut() = debts.clone();
            Ok(())
        }
    }
    fn s(id: &str, root: u32, name: &str, volume: f32) -> Session {
        Session {
            id: id.into(),
            root,
            name: name.into(),
            volume,
            muted: false,
        }
    }
    fn volumes(f: &Fake) -> Vec<f32> {
        f.list.iter().map(|s| s.volume).collect()
    }
    fn keeper() -> MuteKeeper<Disk> {
        MuteKeeper::new(Disk::default(), Debts::new())
    }

    #[test]
    fn nur_das_ziel_wird_leise_und_bekommt_den_alten_wert_zurueck() {
        let disk = Disk::default();
        let mut k = MuteKeeper::new(disk.clone(), Debts::new());
        let mut m = Fake {
            list: vec![s("a", 1, "Firefox.exe", 0.5), s("c", 2, "game.exe", 0.8)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(volumes(&m), [QUIET, 0.8]);
        assert_eq!(disk.0.borrow().get("firefox.exe"), Some(&0.5));
        assert_eq!(k.factor(), Some(0.5 / QUIET)); // im Kanal so laut wie vorher
        m.list.push(s("d", 1, "Firefox.exe", 0.5)); // neue Sitzung desselben Programms
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(volumes(&m), [QUIET, 0.8, QUIET]);
        k.tick(&mut m, None).unwrap();
        assert_eq!(volumes(&m), [0.5, 0.8, 0.5]);
        assert!(disk.0.borrow().is_empty() && k.idle(None) && k.factor().is_none());
    }

    #[test]
    fn eigene_einstellungen_des_benutzers_bleiben_unberuehrt() {
        let mut k = keeper();
        let mut m = Fake {
            list: vec![
                s("b", 1, "p.exe", 1.0),
                s("a", 1, "p.exe", 0.0),
                s("x", 2, "q.exe", 0.3),
            ],
        };
        m.list.push(Session {
            muted: true,
            ..s("stumm", 1, "p.exe", 1.0)
        });
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(volumes(&m), [QUIET, 0.0, 0.3, 1.0]);
        k.tick(&mut m, Some(2)).unwrap(); // Quellenwechsel und zurück
        k.tick(&mut m, Some(1)).unwrap();
        k.tick(&mut m, None).unwrap();
        assert_eq!(volumes(&m), [1.0, 0.0, 0.3, 1.0]);
    }

    #[test]
    fn selbst_nachgeregelt_wird_nicht_ueberschrieben() {
        let mut k = keeper();
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", 0.6)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        m.list[0].volume = 0.2; // Benutzer zieht den Regler selbst hoch
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!((volumes(&m), k.factor()), (vec![0.2], None));
        k.tick(&mut m, None).unwrap();
        assert_eq!(volumes(&m), [0.2]);
        assert!(k.idle(None));
    }

    #[test]
    fn ohne_eigene_absenkung_wird_nicht_verstaerkt() {
        let mut k = keeper();
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", 0.0)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        assert_eq!(k.factor(), None);
        k.tick(&mut m, Some(99)).unwrap(); // Programm ohne Sitzung
        assert_eq!(k.factor(), None);
    }

    #[test]
    fn nach_absturz_oder_geschlossenem_programm_wird_nachgeholt() {
        let disk = Disk::default();
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", 0.7)],
        };
        MuteKeeper::new(disk.clone(), Debts::new())
            .tick(&mut m, Some(1))
            .unwrap(); // „Absturz“
        let owed = disk.0.borrow().clone();
        let mut again = MuteKeeper::new(disk.clone(), owed);
        let mut empty = Fake::default(); // Programm gerade zu: die Schuld bleibt
        again.tick(&mut empty, None).unwrap();
        assert!(!again.idle(None) && disk.0.borrow().contains_key("p.exe"));
        let mut back = Fake {
            list: vec![s("neu", 7, "P.exe", QUIET)],
        }; // Windows hat sich „leise“ gemerkt
        again.tick(&mut back, None).unwrap();
        assert_eq!(volumes(&back), [0.7]);
        assert!(disk.0.borrow().is_empty());
    }

    #[test]
    fn neustart_waehrend_des_sendens_behaelt_den_alten_wert() {
        let disk = Disk::default();
        let mut k = MuteKeeper::new(disk.clone(), Debts::new());
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", 0.4)],
        };
        k.tick(&mut m, Some(1)).unwrap();
        m.list = vec![s("a2", 9, "p.exe", QUIET)];
        k.tick(&mut m, Some(9)).unwrap();
        assert_eq!(k.factor(), Some(0.4 / QUIET));
        k.tick(&mut m, None).unwrap();
        assert_eq!(volumes(&m), [0.4]);
    }

    #[test]
    fn ohne_merkdatei_wird_gar_nichts_verstellt() {
        let disk = Disk::default();
        *disk.1.borrow_mut() = true;
        let mut k = MuteKeeper::new(disk, Debts::new());
        let mut m = Fake {
            list: vec![s("a", 1, "p.exe", 1.0)],
        };
        assert!(k.tick(&mut m, Some(1)).is_err());
        assert_eq!((volumes(&m), k.factor()), (vec![1.0], None));
    }

    fn tone(level: f32) -> Vec<f32> {
        (0..1920)
            .map(|i| if i % 2 == 0 { level } else { -level })
            .collect()
    }

    #[test]
    fn verstaerkung_stellt_den_ton_wieder_her() {
        let mut b = Boost::default();
        let now = Instant::now();
        for original in [1.0f32, 0.5, 0.01] {
            let mut frame = tone(original * QUIET);
            b.apply(&mut frame, Some(1.0 / QUIET), now);
            assert!(
                (frame[0] - original).abs() < original * 0.001,
                "{}",
                frame[0]
            );
        }
        let mut frame = tone(0.5);
        b.apply(&mut frame, None, now);
        assert_eq!(frame[0], 0.5);
    }

    #[test]
    fn sicherung_laute_aufnahme_wird_nie_vertausendfacht() {
        let mut b = Boost::default();
        let t = Instant::now();
        let mut loud = tone(0.5); // die Absenkung wirkt nicht
        b.apply(&mut loud, Some(1000.0), t);
        assert_eq!(loud[0], 0.5);
        let mut quiet_part = tone(0.001); // leise Stelle direkt danach: nicht hochreißen
        b.apply(
            &mut quiet_part,
            Some(1000.0),
            t + Duration::from_millis(100),
        );
        assert_eq!(quiet_part[0], 0.001);
        let mut later = tone(0.0005); // wirklich abgesenkt: nach der Wartezeit wieder verstärken
        b.apply(&mut later, Some(1000.0), t + Duration::from_millis(700));
        assert!((later[0] - 0.5).abs() < 0.001);
        for i in 0..200 {
            let mut frame = tone(0.4);
            b.apply(
                &mut frame,
                Some(1000.0),
                t + Duration::from_millis(1000 + i * 20),
            );
            assert_eq!(frame[0], 0.4);
        }
        assert!(b.gave_up());
        let mut pause = tone(0.001); // lange leise Stelle: bleibt trotzdem unverstärkt
        b.apply(&mut pause, Some(1000.0), t + Duration::from_secs(60));
        assert_eq!(pause[0], 0.001);
        b.apply(&mut pause, None, t); // neu angesetzt
        assert!(!b.gave_up());
    }
}
