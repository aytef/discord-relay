//! „Hier stumm“ unter macOS: kein Umweg über den Mixer wie unter Windows. Der Prozess-Tap stellt das Original selbst stumm;
//! hier wird nur laufend weitergegeben, ob er das gerade soll. Ohne Tap (Stopp, Abbruch, Programmende) ist der Ton wieder da.
use crate::settings::Selection;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[allow(dead_code)] // `note` und `boost` braucht nur die Windows-Fassung
pub struct Wish {
    /// Soll gerade stumm sein, und wenn ja, welche Quelle?
    pub current: Box<dyn Fn() -> Option<Selection> + Send>,
    pub note: Arc<Mutex<String>>,
    pub boost: Arc<std::sync::atomic::AtomicU32>,
    /// liest die Aufnahme
    pub silence: Arc<AtomicBool>,
}

pub struct MuteThread {
    quit: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl MuteThread {
    pub fn start(_journal: PathBuf, wish: Wish) -> Self {
        let quit = Arc::new(AtomicBool::new(false));
        let stop = quit.clone();
        let handle = std::thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                wish.silence
                    .store((wish.current)().is_some(), Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(100));
            }
            wish.silence.store(false, Ordering::SeqCst);
        });
        Self {
            quit,
            handle: Some(handle),
        }
    }

    pub fn shutdown(&mut self) {
        self.quit.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}
