//! Ein/Aus für die Aufnahme. Jeder Lauf bekommt seinen eigenen Merker (ein auslaufender alter Thread bleibt beendet),
//! und `stop` trifft von überall immer den **aktuellen** Lauf, auch über Kopien, die vor dessen Start entstanden sind.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Clone, Default)]
pub struct Switch {
    current: Arc<Mutex<Arc<AtomicBool>>>,
}

/// Gehört genau einem Lauf.
#[derive(Clone)]
pub struct Run(Arc<AtomicBool>);

impl Run {
    pub fn active(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    pub fn end(&self) {
        self.0.store(false, Ordering::SeqCst)
    }
}

impl Switch {
    /// Neuer Lauf, oder `None`, wenn schon einer läuft.
    pub fn start(&self) -> Option<Run> {
        let mut current = self.current.lock().unwrap();
        if current.load(Ordering::SeqCst) {
            return None;
        }
        *current = Arc::new(AtomicBool::new(true));
        Some(Run(current.clone()))
    }
    pub fn stop(&self) {
        self.current.lock().unwrap().store(false, Ordering::SeqCst)
    }
    pub fn running(&self) -> bool {
        self.current.lock().unwrap().load(Ordering::SeqCst)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stop_ueber_eine_fruehere_kopie_trifft_den_aktuellen_lauf() {
        let switch = Switch::default();
        let watcher = switch.clone(); // wie die Überwachung der Verbindung: entsteht VOR dem Start
        let first = switch.start().unwrap();
        assert!(switch.start().is_none());
        watcher.stop();
        assert!(!first.active() && !switch.running());
        let second = switch.start().unwrap();
        assert!(second.active() && !first.active()); // der alte Lauf lebt nicht wieder auf
        first.end(); // ein auslaufender alter Thread darf den neuen nicht beenden
        assert!(watcher.running());
        watcher.stop();
        assert!(!second.active());
    }
}
