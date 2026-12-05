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
mod tray;

#[cfg(any(windows, target_os = "macos"))]
mod ui {
    use crate::engine::{Engine, Snapshot};
    use crate::settings::{Mode, Selection, SettingsFile};
    use relay_core::apps::App;
    use std::sync::Mutex;
    use tauri::{Manager, State};

    type Shared<'a> = State<'a, Mutex<Engine>>;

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

    #[tauri::command]
    fn window_minimize(window: tauri::WebviewWindow) {
        let _ = window.minimize();
    }
    /// „Schließen“ heißt: in den Infobereich. Beendet wird über das Menü dort.
    #[tauri::command]
    fn window_close(window: tauri::WebviewWindow) {
        let _ = window.hide();
    }

    pub fn run() {
        tauri::Builder::default()
            // muss zuerst kommen: ein zweiter Start holt nur das Fenster hervor (zwei Instanzen würden sich
            // um Verbindung und Lautstärken streiten)
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                crate::tray::show_window(app)
            }))
            .on_window_event(|window, event| {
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
                app.manage(Mutex::new(engine));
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
                open_repository,
                set_mode,
                set_language,
                start,
                stop,
                leave,
                set_selection,
                set_audio,
                set_mute_local,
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
