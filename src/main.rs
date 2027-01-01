#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod asio;
mod autostart;
mod icon;
mod meter;
mod mic;
mod store;
mod update;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
};

/// Opens a page in the browser: the one OPRA asks its users to link to, or this project's.
#[tauri::command]
fn open_page(page: &str) -> Result<(), String> {
    let url = match page {
        "opra" => "https://github.com/opra-project/OPRA",
        _ => "https://github.com/sberkcirit/javelin-eq",
    };
    std::process::Command::new("explorer.exe").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// The tray menu's two items, kept to rename them when the language changes.
struct TrayMenu([MenuItem<tauri::Wry>; 2]);

#[tauri::command]
fn tray_menu(items: tauri::State<TrayMenu>, open: &str, quit: &str) -> Result<(), String> {
    items.0[0].set_text(open).and_then(|_| items.0[1].set_text(quit)).map_err(|e| e.to_string())
}

/// Shows the window. Closing destroys it, so in the tray the app uses almost no memory.
fn open_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    let app = app.clone();
    // Building a window inside an event handler deadlocks on Windows, so it gets its own thread.
    std::thread::spawn(move || {
        let mut win = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
            .title("Javelin EQ")
            .inner_size(1040.0, 760.0)
            .min_inner_size(800.0, 600.0)
            .decorations(false)
            .background_color(tauri::window::Color(0, 0, 0, 255));
        // HD600_EQ_POS="x,y" opens the window there without taking focus (for testing).
        let pos = std::env::var("HD600_EQ_POS").ok().and_then(|v| {
            let (x, y) = v.split_once(',')?;
            Some((x.trim().parse::<f64>().ok()?, y.trim().parse::<f64>().ok()?))
        });
        win = match pos {
            Some((x, y)) => win.position(x, y).focused(false),
            None => win.center(),
        };
        if let Ok(icon) = icon::small() {
            win = win.icon(icon).expect("the icon is a picture");
        }
        if win.build().is_ok() {
            icon::refresh(&app);
        }
    });
}

fn main() {
    let context = tauri::generate_context!();
    icon::own_id(&context.config().identifier);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| open_window(app)))
        .invoke_handler(tauri::generate_handler![store::load, store::apply, store::outputs, store::mics, store::choose_outputs, mic::mic_plugin, mic::mic_listen, mic::mic_update, mic::mic_levels, open_page, tray_menu, autostart::autostart, meter::meter, update::update_check, update::update_install])
        .manage(update::Updater::default())
        .manage(meter::Meter::default())
        .manage(mic::Listening::default())
        .manage(mic::Watching::default())
        .setup(|app| {
            let names = if store::english() { ["Open", "Quit"] } else { ["Aç", "Çık"] };
            let open = MenuItem::with_id(app, "open", names[0], true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", names[1], true, None::<&str>)?;
            app.manage(TrayMenu([open.clone(), quit.clone()]));
            TrayIconBuilder::with_id("tray")
                .icon(icon::small()?)
                .tooltip("Javelin EQ")
                .menu(&Menu::with_items(app, &[&open, &quit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => open_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        open_window(tray.app_handle());
                    }
                })
                .build(app)?;
            icon::watch(app.handle().clone());
            if !std::env::args().any(|a| a == autostart::TRAY_ARG) {
                open_window(app.handle());
            }
            Ok(())
        })
        .build(context)
        .expect("Javelin EQ could not start")
        .run(|app, event| {
            if let RunEvent::WindowEvent { event: tauri::WindowEvent::Destroyed, .. } = event {
                app.state::<mic::Listening>().stop(); // there would be no button left to stop it with
            }
            if let RunEvent::WindowEvent { event: tauri::WindowEvent::ScaleFactorChanged { .. }, .. } = event {
                let app = app.clone();
                std::thread::spawn(move || icon::refresh(&app)); // another screen may need another size
            }
            if let RunEvent::Exit = event {
                app.state::<mic::Listening>().finish(); // a driver must not be left running
            }
            // No code means the last window closed: stay in the tray.
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}
