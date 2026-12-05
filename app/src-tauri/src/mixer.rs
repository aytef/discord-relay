//! Die Audio-Sitzungen im Windows-Lautstärkemixer (alle aktiven Ausgabegeräte) und der Thread, der „hier stumm“ pflegt.
use crate::capture::{processes, resolve};
use crate::settings::Selection;
use relay_core::apps::root_of;
use relay_core::mute::{Debts, Journal, Mixer, MuteKeeper, Session};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use sysinfo::System;
use windows::core::Interface;
use windows::Win32::Media::Audio::{
    eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
    MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED,
};

#[derive(Default)]
struct WindowsMixer {
    system: System,
    volumes: HashMap<String, ISimpleAudioVolume>,
}

impl WindowsMixer {
    fn list(&mut self) -> windows::core::Result<Vec<Session>> {
        let table = processes(&mut self.system);
        self.volumes.clear();
        let mut found = Vec::new();
        // SAFETY: gewöhnliche COM-Aufrufe auf einem Thread, der COM selbst gestartet hat
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let collection = devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            for d in 0..collection.GetCount()? {
                let Ok(manager) = collection
                    .Item(d)
                    .and_then(|x| x.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
                else {
                    continue;
                };
                let Ok(sessions) = manager.GetSessionEnumerator() else {
                    continue;
                };
                for i in 0..sessions.GetCount().unwrap_or(0) {
                    let Ok(control) = sessions
                        .GetSession(i)
                        .and_then(|c| c.cast::<IAudioSessionControl2>())
                    else {
                        continue;
                    };
                    let Ok(pid) = control.GetProcessId() else {
                        continue;
                    };
                    if pid == 0 {
                        continue; // Systemklänge
                    }
                    let root = root_of(pid, &table);
                    let Some(process) = table.get(&root) else {
                        continue;
                    };
                    let Ok(raw) = control.GetSessionInstanceIdentifier() else {
                        continue;
                    };
                    let id = raw.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(raw.0 as *const _));
                    let Ok(volume) = control.cast::<ISimpleAudioVolume>() else {
                        continue;
                    };
                    let (Ok(level), Ok(muted)) = (volume.GetMasterVolume(), volume.GetMute())
                    else {
                        continue;
                    };
                    found.push(Session {
                        id: id.clone(),
                        root,
                        name: process.name.clone(),
                        volume: level,
                        muted: muted.as_bool(),
                    });
                    self.volumes.insert(id, volume);
                }
            }
        }
        Ok(found)
    }
}

impl Mixer for WindowsMixer {
    fn sessions(&mut self) -> Result<Vec<Session>, String> {
        self.list().map_err(|e| e.to_string())
    }
    fn set_volume(&mut self, id: &str, volume: f32) -> Result<(), String> {
        let session = self.volumes.get(id).ok_or_else(|| relay_core::i18n::t("mixer.sessionGone"))?;
        // SAFETY: gültige COM-Schnittstelle aus dem letzten Durchgang
        unsafe { session.SetMasterVolume(volume.clamp(0.0, 1.0), std::ptr::null()) }
            .map_err(|e| e.to_string())
    }
}

struct File(PathBuf);

impl File {
    fn load(&self) -> Debts {
        std::fs::read_to_string(&self.0)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }
}

impl Journal for File {
    fn save(&mut self, debts: &Debts) -> Result<(), String> {
        if let Some(dir) = self.0.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let next = self.0.with_extension("neu");
        std::fs::write(
            &next,
            serde_json::to_string(debts).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        std::fs::rename(next, &self.0).map_err(|e| e.to_string())
    }
}

/// Was der Thread wissen muss.
pub struct Wish {
    /// Soll gerade leise gestellt sein, und wenn ja, welche Quelle?
    pub current: Box<dyn Fn() -> Option<Selection> + Send>,
    pub note: Arc<Mutex<String>>,
    /// Verstärkung für die Aufnahme als f32-Bits, 0 = keine
    pub boost: Arc<AtomicU32>,
}

pub struct MuteThread {
    quit: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl MuteThread {
    pub fn start(journal: PathBuf, wish: Wish) -> Self {
        let quit = Arc::new(AtomicBool::new(false));
        let stop = quit.clone();
        let handle = std::thread::spawn(move || {
            // SAFETY: einmal je Thread, vor allen COM-Aufrufen
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let file = File(journal);
            let owed = file.load(); // noch nicht zurückgegebene Lautstärken von einem früheren Lauf
            let mut keeper = MuteKeeper::new(file, owed);
            let mut mixer = WindowsMixer::default();
            let mut table_source = System::new();
            let mut last_target = None;
            let mut waited = 0u32;
            loop {
                let quitting = stop.load(Ordering::SeqCst);
                let selection = if quitting { None } else { (wish.current)() };
                let target = selection
                    .as_ref()
                    .and_then(|s| resolve(s, &processes(&mut table_source)))
                    .map(|(pid, _)| pid);
                // beim Senden oder bei einem Wechsel sofort, sonst (nur noch Offenes nachholen) alle 2 s
                waited += 1;
                if !keeper.idle(target)
                    && (quitting || target.is_some() || target != last_target || waited >= 8)
                {
                    waited = 0;
                    // vor dem Zurückgeben aufhören zu verstärken
                    if target != last_target {
                        wish.boost.store(0, Ordering::SeqCst);
                    }
                    let result = keeper.tick(&mut mixer, target);
                    let factor = keeper.factor().map_or(0, f32::to_bits);
                    wish.boost.store(factor, Ordering::SeqCst);
                    *wish.note.lock().unwrap() = result
                        .err()
                        .map(|e| format!("Hier stumm: {e}"))
                        .unwrap_or_default();
                }
                last_target = target;
                if quitting {
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
        });
        Self {
            quit,
            handle: Some(handle),
        }
    }

    /// Beim Beenden: alles zurückgeben und darauf warten.
    pub fn shutdown(&mut self) {
        self.quit.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}
