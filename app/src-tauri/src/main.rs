// im fertigen Programm kein Konsolenfenster
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() {
    eprintln!("Die Companion-App läuft nur unter Windows. Auf anderen Systemen lässt sich der Kern prüfen: cargo test -p relay-core");
}

#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod engine;
#[cfg(windows)]
mod mixer;
#[cfg(windows)]
mod secret;
#[cfg(windows)]
mod settings;

#[cfg(windows)]
mod ui {
    use crate::engine::{Engine, Snapshot};
    use crate::settings::{Selection, SettingsFile};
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

    pub fn run() {
        tauri::Builder::default()
            .setup(|app| {
                let file = SettingsFile(app.path().app_config_dir()?.join("settings.json"));
                let mut engine = Engine::new(file);
                // gekoppelt: gleich verbinden (gesendet wird erst nach „Start“)
                let _ = engine.connect();
                app.manage(Mutex::new(engine));
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                get_state,
                list_apps,
                pair,
                unpair,
                connect,
                start,
                stop,
                leave,
                set_selection,
                set_audio,
                set_mute_local
            ])
            .build(tauri::generate_context!())
            .expect("Discord Relay konnte nicht starten")
            .run(|app, event| {
                // wichtig: Stummschaltungen zurückgeben, bevor das Programm endet
                if let tauri::RunEvent::Exit = event {
                    if let Some(engine) = app.try_state::<Mutex<Engine>>() {
                        engine.lock().unwrap().shutdown();
                    }
                }
            });
    }
}

#[cfg(windows)]
fn main() {
    ui::run()
}
