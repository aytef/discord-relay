//! Platzhalter für „hier stumm“. Unter macOS braucht es keinen Mixer-Umweg wie unter Windows: der Prozess-Tap stellt das
//! Original selbst stumm (CATapMuteBehavior). Das kommt mit der Aufnahme.
#![allow(dead_code)] // gleiche Schnittstelle wie unter Windows, hier noch ohne Nutzer
use crate::settings::Selection;
use std::path::PathBuf;
use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex};

pub struct Wish {
    pub current: Box<dyn Fn() -> Option<Selection> + Send>,
    pub note: Arc<Mutex<String>>,
    pub boost: Arc<AtomicU32>,
}

pub struct MuteThread;

impl MuteThread {
    pub fn start(_journal: PathBuf, _wish: Wish) -> Self {
        Self
    }
    pub fn shutdown(&mut self) {}
}
