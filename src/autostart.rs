//! "Start with Windows": one value under the user's Run key, starting the app in the tray.

use std::io;
use winreg::{enums::*, RegKey};

pub const TRAY_ARG: &str = "--tray";
const VALUE: &str = "Javelin EQ";

fn key() -> io::Result<RegKey> {
    // HD600_EQ_RUN_KEY points tests at another key.
    let path = std::env::var("HD600_EQ_RUN_KEY").unwrap_or_else(|_| r"Software\Microsoft\Windows\CurrentVersion\Run".into());
    RegKey::predef(HKEY_CURRENT_USER).create_subkey(path).map(|(k, _)| k)
}

fn command() -> io::Result<String> {
    Ok(format!("\"{}\" {TRAY_ARG}", std::env::current_exe()?.display()))
}

/// Turns it on or off if `on` is given, and returns whether it is on.
fn set(on: Option<bool>) -> io::Result<bool> {
    let key = key()?;
    match on {
        Some(true) => key.set_value(VALUE, &command()?)?,
        Some(false) => match key.delete_value(VALUE) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        },
        None => {}
    }
    let saved: io::Result<String> = key.get_value(VALUE);
    Ok(saved.is_ok_and(|v| Some(v) == command().ok()))
}

#[tauri::command]
pub fn autostart(on: Option<bool>) -> Result<bool, String> {
    set(on).map_err(|e| format!("Windows ile başlatma ayarlanamadı: {e}"))
}
