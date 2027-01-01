//! The icon on the taskbar and next to the clock: no background, the javelin white on a dark taskbar and black on a light one.
//! Everywhere Windows takes the icon from the file itself it is icons/icon.ico, which has a background.

use tauri::{image::Image, AppHandle, Manager, WebviewWindow};
use windows::Win32::{
    Foundation::{LPARAM, WPARAM},
    System::Registry::{RegNotifyChangeKeyValue, HKEY, REG_NOTIFY_CHANGE_LAST_SET},
    UI::{Shell::SetCurrentProcessExplicitAppUserModelID, WindowsAndMessaging::{
        CreateIconFromResourceEx, DestroyIcon, GetSystemMetrics, SendMessageW, HICON, ICON_BIG, LR_DEFAULTCOLOR, SM_CXSMICON, WM_SETICON,
    }},
};
use winreg::{enums::*, RegKey};

const ON_DARK: &[u8] = include_bytes!("../icons/on-dark.ico");
const ON_LIGHT: &[u8] = include_bytes!("../icons/on-light.ico");

/// Makes the taskbar show the window's icon. Without an ID of its own Windows recognises the app by its shortcut in
/// the Start menu, and shows the icon of that. Must come before the first window.
pub fn own_id(app: &str) {
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&windows::core::HSTRING::from(format!("{app}.window"))) };
}

fn key() -> std::io::Result<RegKey> {
    // HD600_EQ_THEME_KEY points tests at another key.
    let path = std::env::var("HD600_EQ_THEME_KEY").unwrap_or_else(|_| r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize".into());
    RegKey::predef(HKEY_CURRENT_USER).open_subkey(path)
}

/// The drawing for the taskbar's colour, which Windows sets apart from the colour of apps.
fn drawing() -> &'static [u8] {
    let light = key().and_then(|k| k.get_value::<u32, _>("SystemUsesLightTheme")).is_ok_and(|v| v != 0);
    if light { ON_LIGHT } else { ON_DARK }
}

/// The PNG in an .ico file that is `size` pixels wide, or else the next larger one.
fn png(ico: &[u8], size: u32) -> &[u8] {
    let number = |at: usize| u32::from_le_bytes(ico[at..at + 4].try_into().unwrap()) as usize;
    let entry = ico[6..].chunks(16).take(ico[4].into()).enumerate()
        .map(|(i, e)| (if e[0] == 0 { 256 } else { e[0].into() }, 6 + i * 16)) // a width of 256 is written as 0
        .min_by_key(|&(width, _)| (width < size, width.abs_diff(size)))
        .expect("the icon has pictures").1;
    &ico[number(entry + 12)..][..number(entry + 8)]
}

/// The icon next to the clock, and in the corner of a window.
pub fn small() -> tauri::Result<Image<'static>> {
    Image::from_bytes(png(drawing(), unsafe { GetSystemMetrics(SM_CXSMICON) } as u32))
}

/// Gives a window its icons, also the one the taskbar shows.
fn dress(window: &WebviewWindow) -> tauri::Result<()> {
    window.set_icon(small()?)?;
    let size = (24.0 * window.scale_factor()?).round() as u32; // the size on the taskbar
    unsafe {
        if let Ok(icon) = CreateIconFromResourceEx(png(drawing(), size), true, 0x30000, size as i32, size as i32, LR_DEFAULTCOLOR) {
            let old = SendMessageW(window.hwnd()?, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(icon.0 as isize)));
            let _ = DestroyIcon(HICON(old.0 as *mut _)); // only this function sets the big icon
        }
    }
    Ok(())
}

/// Puts the right icon on everything that is open.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Ok(icon)) = (app.tray_by_id("tray"), small()) {
        let _ = tray.set_icon(Some(icon));
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = dress(&window);
    }
}

/// Follows the taskbar's colour for as long as the app runs.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let Ok(key) = key() else { return };
        while unsafe { RegNotifyChangeKeyValue(HKEY(key.raw_handle() as *mut _), false, REG_NOTIFY_CHANGE_LAST_SET, None, false) }.is_ok() {
            refresh(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_picture_that_fits() {
        for ico in [ON_DARK, ON_LIGHT] {
            for (size, width) in [(16, 16), (24, 24), (36, 36), (42, 48), (200, 256), (400, 256)] {
                let png = png(ico, size);
                assert!(png.starts_with(b"\x89PNG"));
                assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), width);
            }
        }
    }
}
