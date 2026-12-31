//! Reads and writes the files Equalizer APO watches. All EQ maths lives in ui/eq.js.

use serde::Serialize;
use std::{
    ffi::c_void,
    fs::{self, OpenOptions},
    io::{self, Write},
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt},
    path::{Path, PathBuf},
    ptr::null,
    thread::sleep,
    time::Duration,
};
use winreg::{enums::*, RegKey};

/// First line of every config we write. No colon: Equalizer APO ignores such lines.
const MARKER: &str = "# HD600-EQ";
const STATE_FILE: &str = "hd600-eq.json";
const APP_KEY: &str = r"SOFTWARE\EqualizerAPO";
const RENDER_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render";
const CAPTURE_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Capture";
const APO_GUIDS: [&str; 2] = [
    "{EACD2258-FCAC-4FF4-B36D-419E924A6D79}",
    "{EC1CC9CE-FAED-4822-828A-82A81A6F018F}",
];

#[derive(Serialize)]
pub struct Loaded {
    config: String,
    state: Option<serde_json::Value>,
    /// Connected outputs on which Equalizer APO is registered.
    outputs: Vec<Device>,
}

/// A connected device Equalizer APO is on. `id` is what its config calls it by.
#[derive(Serialize)]
pub struct Device {
    id: String,
    name: String,
    detail: String,
}
const DEVICE: &str = "{b3f8fa53-0004-438e-9003-51a46e139bfc},6";
const SOCKET: &str = "{a45c254e-df1c-4efd-8020-67d146a850e0},2";

fn app_value(name: &str) -> Result<PathBuf, String> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(APP_KEY, KEY_READ | KEY_WOW64_64KEY)
        .and_then(|k| k.get_value::<String, _>(name))
        .map(PathBuf::from)
        .map_err(|_| "Equalizer APO bulunamadı.".into())
}

pub fn config_dir() -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("HD600_EQ_CONFIG_DIR") {
        return Ok(dir.into());
    }
    app_value("ConfigPath")
}

fn read_or_empty(path: &Path) -> io::Result<String> {
    match fs::read(path) {
        Ok(b) => Ok(String::from_utf8_lossy(&b).into_owned()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e),
    }
}

/// Writes in place with no sharing, so the audio engine never sees half a file.
/// It retries by itself while the file is locked, and so do we.
fn write_exclusive(path: &Path, text: &str) -> io::Result<()> {
    const ERROR_SHARING_VIOLATION: i32 = 32;
    let mut tries = 0;
    let mut file = loop {
        match OpenOptions::new().write(true).create(true).truncate(true).share_mode(0).open(path) {
            Err(e) if e.raw_os_error() == Some(ERROR_SHARING_VIOLATION) && tries < 200 => {
                tries += 1;
                sleep(Duration::from_millis(5));
            }
            other => break other?,
        }
    };
    file.write_all(text.as_bytes())
}

/// Keeps a config that somebody else wrote before we replace it.
fn back_up_foreign(dir: &Path, current: &str) -> io::Result<()> {
    if current.trim().is_empty() || current.starts_with(MARKER) {
        return Ok(());
    }
    let path = (1..)
        .map(|n| dir.join(format!("config.yedek-{n}.txt")))
        .find(|p| !p.exists())
        .expect("unbounded range");
    fs::copy(dir.join("config.txt"), path).map(|_| ())
}

fn save(dir: &Path, config: &str, state: &serde_json::Value) -> io::Result<()> {
    let config_path = dir.join("config.txt");
    let state_path = dir.join(STATE_FILE);
    let current = read_or_empty(&config_path)?;
    let state_text = serde_json::to_string_pretty(state)?;
    if read_or_empty(&state_path)? != state_text {
        write_exclusive(&state_path, &state_text)?;
    }
    if current != config {
        back_up_foreign(dir, &current)?;
        write_exclusive(&config_path, config)?;
    }
    Ok(())
}

/// Whether Equalizer APO is registered on an output or a microphone, given its registry key.
fn registered(device: &RegKey) -> bool {
    const FX: &str = "{d04e05a6-594b-4fb6-a80d-01af5eed7d1d}";
    device.open_subkey_with_flags("FxProperties", KEY_READ | KEY_WOW64_64KEY).is_ok_and(|fx| {
        [1, 2, 5, 6, 7].iter().any(|n| {
            fx.get_value::<String, _>(format!("{FX},{n}"))
                .is_ok_and(|v| APO_GUIDS.iter().any(|g| g.eq_ignore_ascii_case(&v)))
        })
    })
}

/// The same for an output's Windows id, which ends in the name of that key.
pub fn has_eq(id: &str) -> bool {
    runs_on(RENDER_KEY, id)
}
/// And for a microphone's.
pub fn has_effects(id: &str) -> bool {
    runs_on(CAPTURE_KEY, id)
}
fn runs_on(root: &str, id: &str) -> bool {
    let key = format!(r"{root}\{}", id.rsplit('.').next().unwrap_or(id));
    RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(key, KEY_READ | KEY_WOW64_64KEY).is_ok_and(|d| registered(&d))
}

/// Whether a Windows id is that of the chosen device. Without a choice every one is.
pub fn is_chosen(id: &str, chosen: Option<&str>) -> bool {
    chosen.is_none_or(|c| id.rsplit('.').next().is_some_and(|key| key.eq_ignore_ascii_case(c)))
}

/// Connected outputs on which Equalizer APO is registered, by the name of the device.
#[tauri::command]
pub fn outputs() -> Vec<Device> {
    devices(RENDER_KEY, DEVICE, SOCKET)
}

/// The same for microphones, by the name of the socket: one device can have several.
#[tauri::command]
pub fn mics() -> Vec<Device> {
    devices(CAPTURE_KEY, SOCKET, DEVICE)
}

/// What a device is called and what its socket is called, from its Windows id.
pub fn device_names(capture: bool, id: &str) -> Option<(String, String)> {
    let key = format!(r"{}\{}\Properties", if capture { CAPTURE_KEY } else { RENDER_KEY }, id.rsplit('.').next()?);
    let key = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(key, KEY_READ | KEY_WOW64_64KEY).ok()?;
    Some((key.get_value(DEVICE).ok()?, key.get_value(SOCKET).ok()?))
}

/// The ASIO drivers on this computer: name and class id.
pub fn asio_drivers() -> Vec<(String, String)> {
    let flags = KEY_READ | KEY_WOW64_64KEY;
    let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(r"SOFTWARE\ASIO", flags) else {
        return vec![];
    };
    key.enum_keys().flatten().filter_map(|name| Some((name.clone(), key.open_subkey_with_flags(&name, flags).ok()?.get_value("CLSID").ok()?))).collect()
}

fn devices(root: &str, name: &str, detail: &str) -> Vec<Device> {
    let flags = KEY_READ | KEY_WOW64_64KEY;
    let Ok(devices) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(root, flags) else {
        return vec![];
    };
    devices
        .enum_keys()
        .flatten()
        .filter_map(|id| {
            let device = devices.open_subkey_with_flags(&id, flags).ok()?;
            if device.get_value::<u32, _>("DeviceState").ok()? != 1 {
                return None;
            }
            if !registered(&device) {
                return None;
            }
            let properties = device.open_subkey_with_flags("Properties", flags).ok()?;
            Some(Device { name: properties.get_value(name).ok()?, detail: properties.get_value(detail).unwrap_or_default(), id })
        })
        .collect()
}

/// Opens Equalizer APO's own window for choosing outputs. It needs administrator rights,
/// so it is started through the shell, which lets Windows ask for them.
#[tauri::command(async)] // waits for the Windows permission prompt, so not on the window's thread
pub fn choose_outputs() -> Result<(), String> {
    let dir = app_value("InstallPath")?;
    let selector = dir.join("DeviceSelector.exe");
    if !selector.exists() {
        return Err("Equalizer APO’nun seçim penceresi bulunamadı.".into());
    }
    // It looks for its Qt files in the folder it is started in, so it must be started in its own.
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<u16>>();
    let (file, folder) = (wide(&selector), wide(&dir));
    let code = unsafe { ShellExecuteW(null(), null(), file.as_ptr(), null(), folder.as_ptr(), 1) };
    match code {
        5 | 33.. => Ok(()), // 5: the user said no to the permission prompt
        _ => Err(format!("Seçim penceresi açılamadı: {code}")),
    }
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(window: *const c_void, verb: *const u16, file: *const u16, args: *const u16, folder: *const u16, show: i32) -> isize;
}

/// Whether the user chose English, for the tray menu while no window is open.
pub fn english() -> bool {
    let raw = config_dir().ok().and_then(|d| fs::read_to_string(d.join(STATE_FILE)).ok());
    raw.and_then(|r| serde_json::from_str::<serde_json::Value>(&r).ok()).is_some_and(|s| s["lang"] == "en")
}

#[tauri::command]
pub fn load() -> Result<Loaded, String> {
    let dir = config_dir()?;
    let config = read_or_empty(&dir.join("config.txt")).map_err(|e| format!("Ayar dosyası okunamadı: {e}"))?;
    let raw = read_or_empty(&dir.join(STATE_FILE)).map_err(|e| format!("Profiller okunamadı: {e}"))?;
    let state = if raw.trim().is_empty() {
        None
    } else {
        // Never fall back to defaults here: the next save would erase the user's profiles.
        Some(serde_json::from_str(&raw).map_err(|e| format!("Profil dosyası bozuk: {e}"))?)
    };
    Ok(Loaded { config, state, outputs: outputs() })
}

#[tauri::command]
pub fn apply(config: String, state: serde_json::Value) -> Result<(), String> {
    save(&config_dir()?, &config, &state).map_err(|e| format!("Ayar dosyası yazılamadı: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hd600-eq-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backs_up_a_foreign_config_once() {
        let dir = temp("backup");
        fs::write(dir.join("config.txt"), "Preamp: -6 dB").unwrap();
        save(&dir, "# HD600-EQ\r\nPreamp: -1 dB", &json!({"a": 1})).unwrap();
        save(&dir, "# HD600-EQ\r\nPreamp: -2 dB", &json!({"a": 2})).unwrap();
        assert_eq!(fs::read_to_string(dir.join("config.yedek-1.txt")).unwrap(), "Preamp: -6 dB");
        assert!(!dir.join("config.yedek-2.txt").exists());
        assert!(fs::read_to_string(dir.join("config.txt")).unwrap().ends_with("-2 dB"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn knows_the_chosen_device() {
        let id = "{0.0.1.00000000}.{b78ca148-2231-4561-84ed-f40b61f85ba7}";
        assert!(is_chosen(id, None) && is_chosen(id, Some("{B78CA148-2231-4561-84ed-f40b61f85ba7}")));
        assert!(!is_chosen(id, Some("{568757db-0301-48a5-a1cd-9c3d5d3a9e28}")) && !is_chosen(id, Some("")));
    }

    #[test]
    fn waits_for_a_locked_file() {
        let dir = temp("lock");
        let path = dir.join("config.txt");
        let lock = OpenOptions::new().write(true).create(true).truncate(true).share_mode(0).open(&path).unwrap();
        let t = std::thread::spawn(move || {
            sleep(Duration::from_millis(60));
            drop(lock);
        });
        write_exclusive(&path, "ok").unwrap();
        t.join().unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "ok");
        fs::remove_dir_all(dir).unwrap();
    }
}
