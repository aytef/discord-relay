//! Was sich die Aufnahme (je Betriebssystem eine eigene) und die Steuerung teilen.
use crate::settings::Selection;
use relay_core::switch::Switch;
use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
// unter macOS liest noch keine Aufnahme diese Werte
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub struct Shared {
    pub switch: Switch,
    pub selection: Arc<Mutex<Option<Selection>>>,
    /// f32 als Bits
    pub volume: Arc<AtomicU32>,
    pub bitrate: Arc<AtomicU32>,
    /// „hier stumm“ unter Windows: so viel verstärken (f32-Bits, 0 = nicht)
    pub boost: Arc<AtomicU32>,
    /// Spitzenpegel 0…1000 für die Anzeige
    pub level: Arc<AtomicU32>,
    /// Was die Aufnahme gerade tut, für die Anzeige
    pub note: Arc<Mutex<String>>,
}
