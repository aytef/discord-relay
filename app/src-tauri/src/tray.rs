//! Symbol im Infobereich (Windows) bzw. in der Menüleiste (macOS). Das Fenster lässt sich schließen, die App läuft dort weiter; beendet wird sie über das Menü.
use crate::engine::Engine;
use relay_core::status_icon::{with_dot, Health};
use std::sync::Mutex;
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Wry};

const ID: &str = "main";

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn install(app: &App) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let show = item("show", "Fenster anzeigen")?;
    let toggle = item("toggle", "Start")?;
    let leave = item("leave", "Kanal verlassen")?;
    let quit = item("quit", "Beenden")?;
    let (above, below) = (
        PredefinedMenuItem::separator(app)?,
        PredefinedMenuItem::separator(app)?,
    );
    let menu = Menu::with_items(app, &[&show, &above, &toggle, &leave, &below, &quit])?;

    let tray = TrayIconBuilder::with_id(ID)
        .menu(&menu)
        // in der macOS-Menüleiste öffnet ein Linksklick üblicherweise das Menü; unter Windows zeigt er das Fenster
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .tooltip("Discord Relay")
        .on_menu_event(|app, event| {
            let engine = app.state::<Mutex<Engine>>();
            match event.id().as_ref() {
                "show" => show_window(app),
                "toggle" => {
                    let failed = engine.lock().unwrap().toggle().is_err();
                    if failed {
                        show_window(app); // dort steht, woran es liegt
                    }
                }
                "leave" => engine.lock().unwrap().leave(),
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    show_window(tray.app_handle());
                }
            }
        });
    tray.icon(status_icon(Health::Offline)).build(app)?;

    keep_current(app.handle().clone(), toggle, leave);
    Ok(())
}

fn status_icon(health: Health) -> Image<'static> {
    let base = tauri::include_image!("icons/tray.png");
    let (width, height) = (base.width(), base.height());
    Image::new_owned(with_dot(base.rgba(), width, height, health), width, height)
}

/// Hält Symbol, Menü und Hinweistext aktuell, auch bei verstecktem Fenster.
fn keep_current(app: AppHandle, toggle: MenuItem<Wry>, leave: MenuItem<Wry>) {
    std::thread::spawn(move || {
        let mut shown = None;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            // die Sperre muss vor den Menü-Aufrufen wieder frei sein: die laufen auf dem Hauptthread, und der
            // wartet bei Befehlen aus der Oberfläche selbst auf diese Sperre
            let state = {
                let engine = app.state::<Mutex<Engine>>();
                let mut engine = engine.lock().unwrap();
                engine.reconcile();
                engine.tray_state()
            };
            if shown == Some(state) {
                continue;
            }
            shown = Some(state);
            let _ = toggle.set_text(if state.streaming { "Stopp" } else { "Start" });
            let _ = toggle.set_enabled(state.can_toggle);
            let _ = leave.set_enabled(state.in_channel);
            if let Some(tray) = app.tray_by_id(ID) {
                let _ = tray.set_icon(Some(status_icon(state.health)));
                let running = if state.streaming { ", läuft" } else { "" };
                let _ = tray.set_tooltip(Some(format!(
                    "Discord Relay: {}{running}",
                    state.health.label()
                )));
            }
        }
    });
}
