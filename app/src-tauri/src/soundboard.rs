//! Soundboard im Betriebssystem: globale Tastenkürzel und das eigene Fenster. Die Klänge und Einstellungen verwaltet
//! `relay_core::soundboard::Store`.
use relay_core::i18n::tf;
use relay_core::soundboard::{Prefs, Store};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const LABEL: &str = "soundboard";

/// Der Webserver für das Handy, solange er eingeschaltet ist.
#[derive(Default)]
pub struct RemoteHost(std::sync::Mutex<Option<relay_core::remote::Server>>);

/// Server zum gespeicherten Stand der Einstellungen passend starten oder beenden; ein Fehler (Port belegt) steht danach im Stand.
pub fn apply_remote(store: &Arc<Store>, host: &RemoteHost) {
    let mut running = host.0.lock().unwrap();
    *running = None; // der alte hört auf und gibt den Port frei
    let cfg = store.remote();
    if !cfg.enabled {
        store.set_remote_status(false, String::new());
        return;
    }
    match relay_core::remote::Server::start(&format!("0.0.0.0:{}", cfg.port), store.clone()) {
        Ok(server) => {
            *running = Some(server);
            store.set_remote_status(true, String::new());
        }
        Err(e) => store.set_remote_status(false, e),
    }
}

/// Prüfung für den Speicher: gleiche Kennung = dasselbe Kürzel (z. B. "Ctrl+KeyA" und "Control+KeyA").
pub fn shortcut_id() -> relay_core::soundboard::ShortcutId {
    Arc::new(|text| Shortcut::from_str(text).ok().map(|s| u64::from(s.id())))
}

/// Belegt alle Tastenkürzel neu (nach jeder Änderung), in einem eigenen Thread: das Betriebssystem fragt dabei den Hauptthread,
/// und der darf nicht selbst darauf warten (Start und Befehle laufen dort). Was sich nicht belegen lässt, steht danach in den
/// Fehlern des Speichers.
pub fn apply_shortcuts(store: &Arc<Store>, app: &AppHandle) {
    let (store, app) = (store.clone(), app.clone());
    std::thread::spawn(move || register_all(&store, &app));
}

fn register_all(store: &Arc<Store>, app: &AppHandle) {
    // zwei Neubelegungen gleichzeitig würden sich gegenseitig die Kürzel wieder abnehmen
    static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let global = app.global_shortcut();
    let _ = global.unregister_all();
    let mut errors = HashMap::new();
    for (key, text, action) in store.shortcuts() {
        let Ok(shortcut) = Shortcut::from_str(&text) else {
            continue;
        };
        let (store, handle) = (store.clone(), app.clone());
        let result = global.on_shortcut(shortcut, move |_, _, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let (store, handle, action) = (store.clone(), handle.clone(), action.clone());
            // nicht im Tastaturhaken arbeiten: Dekodieren kann dauern
            std::thread::spawn(move || {
                if let Err(message) = store.run(&action) {
                    let _ = handle.emit("board-note", message);
                }
            });
        });
        if let Err(e) = result {
            errors.insert(key, tf("board.shortcutFailed", &[("shortcut", &text), ("error", &e.to_string())]));
        }
    }
    store.set_shortcut_errors(errors);
}

/// Liegt der Punkt auf einem angeschlossenen Bildschirm? Eine gemerkte Lage kann nach dem Abziehen eines Monitors ins Leere zeigen.
fn on_screen(app: &AppHandle, x: i32, y: i32) -> bool {
    app.available_monitors()
        .map(|list| {
            list.iter().any(|m| {
                let (p, s) = (m.position(), m.size());
                x >= p.x - 20 && y >= p.y - 20 && x < p.x + s.width as i32 - 40 && y < p.y + s.height as i32 - 40
            })
        })
        .unwrap_or(true)
}

/// Fenster zeigen; beim ersten Mal anlegen.
pub fn open(app: &AppHandle, board: &Store) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        let _ = window.set_focus();
        return Ok(());
    }
    let prefs = board.prefs();
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?view=soundboard".into()))
        .title("Soundboard")
        .inner_size(prefs.width, prefs.height)
        .min_inner_size(300.0, 110.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .maximizable(false)
        .resizable(!prefs.locked)
        .always_on_top(prefs.pinned)
        .visible(false)
        .build()
        .map_err(|e| tf("board.windowFailed", &[("error", &e.to_string())]))?;
    match (prefs.x, prefs.y) {
        (Some(x), Some(y)) if on_screen(app, x, y) => {
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
        _ => {
            let _ = window.center();
        }
    }
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

/// Pinnen und Sperren auf das Fenster übertragen (falls es schon da ist).
pub fn apply_window(app: &AppHandle, prefs: &Prefs) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.set_always_on_top(prefs.pinned);
        let _ = window.set_resizable(!prefs.locked);
    }
}
