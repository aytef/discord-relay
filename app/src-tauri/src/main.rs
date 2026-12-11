// im fertigen Programm kein Konsolenfenster
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(windows, target_os = "macos")))]
fn main() {
    eprintln!("Die Companion-App läuft nur unter Windows und macOS. Auf anderen Systemen lässt sich der Kern prüfen: cargo test -p relay-core");
}

// Aufnahme und „hier stumm“ hängen am Betriebssystem; alles andere ist gemeinsam
#[cfg(windows)]
mod capture;
#[cfg(target_os = "macos")]
#[path = "macos/capture.rs"]
mod capture;
#[cfg(windows)]
mod mixer;
#[cfg(target_os = "macos")]
#[path = "macos/mixer.rs"]
mod mixer;

#[cfg(any(windows, target_os = "macos"))]
mod engine;
#[cfg(any(windows, target_os = "macos"))]
mod local;
#[cfg(any(windows, target_os = "macos"))]
mod secret;
#[cfg(any(windows, target_os = "macos"))]
mod settings;
#[cfg(any(windows, target_os = "macos"))]
mod shared;
#[cfg(any(windows, target_os = "macos"))]
mod soundboard;
#[cfg(any(windows, target_os = "macos"))]
mod tray;

#[cfg(any(windows, target_os = "macos"))]
mod ui {
    use crate::engine::{Engine, Snapshot};
    use crate::settings::{Mode, Selection, SettingsFile};
    use relay_core::soundboard::{BoardState, Imported, PrefsPatch, Store as Soundboard};
    use relay_core::apps::App;
    use serde::Serialize;
    use std::path::Path;
    use std::sync::{Arc, Mutex};
    use tauri::{Manager, State};

    type Shared<'a> = State<'a, Mutex<Engine>>;
    type Board<'a> = State<'a, Arc<Soundboard>>;

    #[tauri::command]
    fn get_state(engine: Shared) -> Snapshot {
        let mut e = engine.lock().unwrap();
        e.reconcile();
        e.snapshot()
    }
    #[tauri::command]
    async fn list_apps() -> Result<Vec<App>, String> {
        crate::capture::list_apps()
    }
    #[tauri::command]
    fn pair(engine: Shared, url: String, code: String) -> Result<(), String> {
        engine.lock().unwrap().pair(&url, &code)
    }
    #[tauri::command]
    fn unpair(engine: Shared) {
        engine.lock().unwrap().unpair()
    }
    #[tauri::command]
    fn setup_local(engine: Shared, owner_id: String, token: String) -> Result<(), String> {
        engine.lock().unwrap().setup_local(&owner_id, &token)
    }
    #[tauri::command]
    fn set_mode(engine: Shared, mode: Mode) -> Result<(), String> {
        engine.lock().unwrap().set_mode(mode)
    }
    #[tauri::command]
    fn restart_local(engine: Shared) -> Result<(), String> {
        engine.lock().unwrap().restart_local()
    }
    #[tauri::command]
    fn stop_local(engine: Shared) {
        engine.lock().unwrap().halt_local()
    }
    #[tauri::command]
    fn rename_bot(engine: Shared, name: String) -> Result<(), String> {
        engine.lock().unwrap().rename_bot(&name)
    }
    /// Ohne Argument: die Oberfläche kann keine eigene Adresse öffnen lassen.
    #[tauri::command]
    fn open_invite(engine: Shared) -> Result<(), String> {
        let url = engine.lock().unwrap().invite()?;
        crate::local::open_in_browser(&url)
    }
    /// Nur die in der Cargo.toml eingetragene Adresse.
    #[tauri::command]
    fn open_repository() -> Result<(), String> {
        let url = env!("CARGO_PKG_REPOSITORY");
        if !url.starts_with("https://") {
            return Err(relay_core::i18n::t("app.noRepository"));
        }
        crate::local::open_in_browser(url)
    }
    /// `setting`: what the user chose ("auto" or a language code), `resolved`: the language in use.
    #[tauri::command]
    fn set_language(engine: Shared, setting: String, resolved: String) -> Result<(), String> {
        engine.lock().unwrap().set_language(&setting, &resolved)
    }
    #[tauri::command]
    fn connect(engine: Shared) -> Result<(), String> {
        engine.lock().unwrap().connect()
    }
    #[tauri::command]
    fn start(engine: Shared) -> Result<(), String> {
        engine.lock().unwrap().start()
    }
    #[tauri::command]
    fn stop(engine: Shared) {
        engine.lock().unwrap().stop()
    }
    #[tauri::command]
    fn leave(engine: Shared) {
        engine.lock().unwrap().leave()
    }
    #[tauri::command]
    fn set_selection(engine: Shared, selection: Selection) -> Result<(), String> {
        engine.lock().unwrap().set_selection(selection)
    }
    #[tauri::command]
    fn set_audio(engine: Shared, volume: f32, bitrate: u32) -> Result<(), String> {
        engine.lock().unwrap().set_audio(volume, bitrate)
    }

    #[tauri::command]
    fn set_mute_local(engine: Shared, on: bool) -> Result<(), String> {
        engine.lock().unwrap().set_mute_local(on)
    }

    // ----- Soundboard -----
    #[tauri::command]
    fn board_state(board: Board) -> BoardState {
        board.state()
    }
    /// Der Klang wird dekodiert, also nicht auf dem Hauptthread.
    #[tauri::command]
    async fn board_play(board: Board<'_>, id: String) -> Result<(), String> {
        let board = board.inner().clone();
        tauri::async_runtime::spawn_blocking(move || board.play(&id))
            .await
            .map_err(|e| e.to_string())?
    }
    #[tauri::command]
    fn board_stop_all(board: Board) {
        board.stop_all()
    }
    #[derive(Serialize)]
    struct Added {
        added: usize,
        errors: Vec<String>,
    }
    /// Dateien aufnehmen; was nicht geht, steht mit dem Dateinamen in `errors`.
    #[tauri::command]
    async fn board_add(board: Board<'_>, paths: Vec<String>) -> Result<Added, String> {
        let board = board.inner().clone();
        tauri::async_runtime::spawn_blocking(move || {
            let mut result = Added { added: 0, errors: Vec::new() };
            for path in paths {
                match board.add(Path::new(&path)) {
                    Ok(_) => result.added += 1,
                    Err(e) => {
                        let name = Path::new(&path).file_name().and_then(|n| n.to_str()).unwrap_or("?").to_string();
                        result.errors.push(format!("{name}: {e}"))
                    }
                }
            }
            result
        })
        .await
        .map_err(|e| e.to_string())
    }
    #[tauri::command]
    fn board_update(app: tauri::AppHandle, board: Board, id: String, name: String, shortcut: String, volume: f32) -> Result<(), String> {
        let result = board.update(&id, &name, &shortcut, volume);
        crate::soundboard::apply_shortcuts(&board, &app);
        result
    }
    #[tauri::command]
    fn board_remove(app: tauri::AppHandle, board: Board, id: String) -> Result<(), String> {
        let result = board.remove(&id);
        crate::soundboard::apply_shortcuts(&board, &app);
        result
    }
    #[tauri::command]
    fn board_shift(board: Board, id: String, delta: i32) -> Result<(), String> {
        board.shift(&id, delta)
    }
    #[tauri::command]
    fn board_move_sound(board: Board, id: String, group: String, before: Option<String>) -> Result<(), String> {
        board.move_sound(&id, &group, before.as_deref())
    }
    #[tauri::command]
    fn board_group_add(board: Board, name: String) -> Result<relay_core::soundboard::Group, String> {
        board.add_group(&name)
    }
    #[tauri::command]
    fn board_group_rename(board: Board, id: String, name: String) -> Result<(), String> {
        board.rename_group(&id, &name)
    }
    #[tauri::command]
    fn board_group_collapse(board: Board, id: String, collapsed: bool) -> Result<(), String> {
        board.set_collapsed(&id, collapsed)
    }
    #[tauri::command]
    fn board_group_remove(board: Board, id: String) -> Result<(), String> {
        board.remove_group(&id)
    }
    #[tauri::command]
    fn board_group_move(board: Board, id: String, before: Option<String>) -> Result<(), String> {
        board.move_group(&id, before.as_deref())
    }
    #[tauri::command]
    fn board_remote_set(board: Board, host: State<crate::soundboard::RemoteHost>, enabled: bool, port: u16, public_url: String) -> Result<(), String> {
        let result = board.set_remote(enabled, port, &public_url).map(|_| ());
        crate::soundboard::apply_remote(&board, &host);
        result
    }
    /// Neuer Zugangscode: Handys mit dem alten sind ausgesperrt.
    #[tauri::command]
    fn board_remote_code(board: Board) -> Result<(), String> {
        board.new_remote_token()
    }
    /// Der QR-Code zur Adresse mit Zugangscode (SVG); leer, solange der Zugang aus ist.
    #[tauri::command]
    fn board_remote_qr(board: Board) -> Result<String, String> {
        let url = board.remote_url();
        if url.is_empty() {
            return Ok(String::new());
        }
        relay_core::remote::qr_svg(&url)
    }
    #[tauri::command]
    fn board_prefs(app: tauri::AppHandle, board: Board, patch: PrefsPatch) -> Result<(), String> {
        let result = board.set_prefs(patch);
        if let Ok(prefs) = &result {
            crate::soundboard::apply_window(&app, prefs);
        }
        crate::soundboard::apply_shortcuts(&board, &app);
        result.map(|_| ())
    }
    /// Einstellungen und Soundboard in eine Sicherungsdatei schreiben.
    #[tauri::command]
    async fn backup_export(engine: Shared<'_>, board: Board<'_>, path: String, ui: serde_json::Value) -> Result<(), String> {
        let mut part = engine.lock().unwrap().backup_part();
        // Design, Akzent und Ansicht liegen in der Oberfläche; sie reicht sie an und bekommt sie beim Einspielen zurück
        part["ui"] = ui;
        let board = board.inner().clone();
        tauri::async_runtime::spawn_blocking(move || board.export(Path::new(&path), Some(part)))
            .await
            .map_err(|e| e.to_string())?
    }
    /// Eine Sicherung einspielen (ersetzt die Klänge). Die Antwort enthält die Einstellungen; die Sprache setzt die Oberfläche.
    #[tauri::command]
    async fn backup_import(app: tauri::AppHandle, engine: Shared<'_>, board: Board<'_>, path: String) -> Result<Imported, String> {
        let store = board.inner().clone();
        let got = tauri::async_runtime::spawn_blocking(move || store.import(Path::new(&path)))
            .await
            .map_err(|e| e.to_string())??;
        if got.sounds.is_some() {
            crate::soundboard::apply_window(&app, &board.prefs());
            crate::soundboard::apply_shortcuts(&board, &app);
        }
        if let Some(part) = &got.app {
            engine.lock().unwrap().restore_part(part)?;
        }
        Ok(got)
    }
    /// Muss `async` sein: ein Fenster anlegen darf unter Windows nicht im Hauptthread geschehen, in dem synchrone Befehle laufen
    /// (der Hauptthread wartete auf sich selbst, die ganze App fror ein).
    #[tauri::command]
    async fn board_open(app: tauri::AppHandle, board: Board<'_>) -> Result<(), String> {
        crate::soundboard::open(&app, &board)
    }

    /// Merkt sich, welche Fenster gerade auf ihren Inhalt angepasst sind und wie hoch sie vorher waren (logische Pixel).
    #[derive(Default)]
    pub struct Fit(Mutex<std::collections::HashMap<String, f64>>);

    /// Das Fenster auf die Höhe `height` des Inhalts bringen (nicht kleiner als 260, nicht höher als 90 % des Bildschirms), die Breite bleibt.
    /// Beim ersten Mal wird die bisherige Höhe gemerkt, `window_fit_end` stellt sie wieder her. Ragt das Fenster danach unten aus
    /// dem Bildschirm, wird es hochgeschoben.
    #[tauri::command]
    fn window_fit(window: tauri::WebviewWindow, fit: State<Fit>, height: f64) {
        use tauri::{LogicalSize, PhysicalPosition};
        let Ok(scale) = window.scale_factor() else { return };
        let Ok(inner) = window.inner_size() else { return };
        let inner = inner.to_logical::<f64>(scale);
        fit.0.lock().unwrap().entry(window.label().to_string()).or_insert(inner.height);
        let limit = window.current_monitor().ok().flatten().map(|m| m.size().height as f64 / m.scale_factor() * 0.9).unwrap_or(900.0);
        let target = height.clamp(260.0, limit.max(260.0)).round();
        if (target - inner.height).abs() < 1.0 {
            return;
        }
        let _ = window.set_size(LogicalSize::new(inner.width, target));
        if let (Ok(Some(monitor)), Ok(position), Ok(outer)) = (window.current_monitor(), window.outer_position(), window.outer_size()) {
            let bottom = monitor.position().y + monitor.size().height as i32;
            let overflow = position.y + outer.height as i32 - bottom;
            if overflow > 0 {
                let y = (position.y - overflow).max(monitor.position().y);
                let _ = window.set_position(PhysicalPosition::new(position.x, y));
            }
        }
    }
    #[tauri::command]
    fn window_fit_end(window: tauri::WebviewWindow, fit: State<Fit>) {
        use tauri::LogicalSize;
        let before = fit.0.lock().unwrap().remove(window.label());
        let (Some(height), Ok(scale), Ok(inner)) = (before, window.scale_factor(), window.inner_size()) else { return };
        let _ = window.set_size(LogicalSize::new(inner.to_logical::<f64>(scale).width, height));
    }

    #[tauri::command]
    fn window_minimize(window: tauri::WebviewWindow) {
        let _ = window.minimize();
    }
    /// „Schließen“ heißt: in den Infobereich. Beendet wird über das Menü dort.
    #[tauri::command]
    fn window_close(window: tauri::WebviewWindow) {
        if window.label() == crate::soundboard::LABEL {
            if let Some(board) = window.app_handle().try_state::<Arc<Soundboard>>() {
                board.flush(); // Lage und Größe festhalten
            }
        }
        let _ = window.hide();
    }

    pub fn run() {
        tauri::Builder::default()
            // muss zuerst kommen: ein zweiter Start holt nur das Fenster hervor (zwei Instanzen würden sich
            // um Verbindung und Lautstärken streiten)
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                crate::tray::show_window(app)
            }))
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_dialog::init())
            .on_window_event(|window, event| {
                // Lage und Größe des Soundboard-Fensters merken (geschrieben wird beim Schließen und Beenden)
                if window.label() == crate::soundboard::LABEL {
                    if let Some(board) = window.app_handle().try_state::<Arc<Soundboard>>() {
                        match event {
                            tauri::WindowEvent::Moved(p) => board.remember_position(p.x, p.y),
                            // solange das Fenster auf seinen Inhalt angepasst ist, ist seine Höhe nicht die, die der Benutzer gewählt hat
                            tauri::WindowEvent::Resized(_) if window.app_handle().try_state::<Fit>().is_some_and(|fit| fit.0.lock().unwrap().contains_key(window.label())) => {}
                            tauri::WindowEvent::Resized(s) => {
                                let scale = window.scale_factor().unwrap_or(1.0);
                                let logical = s.to_logical::<f64>(scale);
                                board.remember_size(logical.width, logical.height)
                            }
                            tauri::WindowEvent::CloseRequested { .. } => board.flush(),
                            _ => {}
                        }
                    }
                }
                // auch Alt+F4, die Taskleiste und der rote Knopf unter macOS schließen nur in den Infobereich
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            })
            .setup(|app| {
                let file = SettingsFile(app.path().app_config_dir()?.join("settings.json"));
                let mut engine = Engine::new(file);
                // eingerichtet: gleich verbinden bzw. den eigenen Bot starten (gesendet wird erst nach „Start“)
                engine.launch();
                app.manage(Fit::default());
                let (mixer, switch) = engine.board_link();
                app.manage(Mutex::new(engine));
                let board = Soundboard::load(&app.path().app_config_dir()?, mixer, switch, crate::soundboard::shortcut_id());
                crate::soundboard::apply_shortcuts(&board, app.handle());
                let host = crate::soundboard::RemoteHost::default();
                crate::soundboard::apply_remote(&board, &host);
                app.manage(host);
                app.manage(board);
                crate::tray::install(app)?;
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                get_state,
                list_apps,
                pair,
                unpair,
                connect,
                setup_local,
                restart_local,
                stop_local,
                open_invite,
                rename_bot,
                open_repository,
                set_mode,
                set_language,
                start,
                stop,
                leave,
                set_selection,
                set_audio,
                set_mute_local,
                board_state,
                board_play,
                board_stop_all,
                board_add,
                board_update,
                board_remove,
                board_shift,
                board_remote_set,
                board_remote_code,
                board_remote_qr,
                board_move_sound,
                board_group_add,
                board_group_rename,
                board_group_collapse,
                board_group_remove,
                board_group_move,
                board_prefs,
                board_open,
                backup_export,
                backup_import,
                window_fit,
                window_fit_end,
                window_minimize,
                window_close
            ])
            .build(tauri::generate_context!())
            .expect("Discord Relay konnte nicht starten")
            .run(|app, event| {
                // macOS: ein Klick auf das Dock-Symbol holt das geschlossene Fenster zurück
                #[cfg(target_os = "macos")]
                if let tauri::RunEvent::Reopen { .. } = event {
                    crate::tray::show_window(app);
                }
                // wichtig: Lautstärken zurückgeben, bevor das Programm endet
                if let tauri::RunEvent::Exit = event {
                    if let Some(board) = app.try_state::<Arc<Soundboard>>() {
                        board.flush();
                    }
                    if let Some(engine) = app.try_state::<Mutex<Engine>>() {
                        engine.lock().unwrap().shutdown();
                    }
                }
            });
    }
}

#[cfg(any(windows, target_os = "macos"))]
fn main() {
    ui::run()
}
