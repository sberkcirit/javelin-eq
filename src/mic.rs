//! The microphone side: the effects plug-in for Equalizer APO, and hearing yourself through it.

use crate::{
    asio::{self, Controls},
    store,
};
use javelin_mic::levels::{self, Levels};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs,
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        mpsc, Arc, Mutex,
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};
use windows::Win32::{
    Media::Audio::{
        eCapture, eConsole, eRender, Endpoints::IAudioEndpointVolume, IAudioCaptureClient, IAudioClient, IAudioRenderClient, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
        AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
        DEVICE_STATE_ACTIVE, WAVEFORMATEX,
    },
    System::Com::{CLSIDFromString, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED},
};

/// Built from mic/ by build.rs.
const PLUGIN: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/javelin_mic.dll"));
const PREFIX: &str = "javelin-mic-";

/// Puts the plug-in where the audio engine may read it. While in use the file cannot be replaced,
/// so every version has its own name and the old ones go when they can.
fn install(dir: &Path) -> std::io::Result<String> {
    let hash: String = Sha256::digest(PLUGIN).iter().take(5).map(|b| format!("{b:02x}")).collect();
    let name = format!("{PREFIX}{hash}.dll");
    let path = dir.join(&name);
    Levels::create(&dir.join(levels::FILE))?; // where the plug-in tells how loud it is
    if fs::read(&path).ok().as_deref() != Some(PLUGIN) {
        fs::write(&path, PLUGIN)?;
    }
    for old in fs::read_dir(dir)?.flatten() {
        let file = old.file_name().to_string_lossy().into_owned();
        if file.starts_with(PREFIX) && (file.ends_with(".dll") || file.ends_with(".bin")) && file != name && file != levels::FILE {
            let _ = fs::remove_file(old.path());
        }
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn mic_plugin() -> Result<String, String> {
    install(&store::config_dir()?).map_err(|e| format!("Mikrofon eklentisi yazılamadı: {e}"))
}

/// Keeps the microphone open while the window shows how loud it is: without someone listening,
/// Windows does not run the effects at all. The sound itself is thrown away.
#[derive(Default)]
struct Open {
    asked: Option<Instant>,
    running: bool,
    top: f32,
    device: Option<String>,
}
#[derive(Default)]
pub struct Watching {
    open: Arc<Mutex<Open>>,
    levels: Mutex<Shared>,
}
#[derive(Default)]
struct Shared(Option<Levels>, u32, String); // with the last beat, and what was told last
impl Shared {
    fn open(&mut self) -> Option<&Levels> {
        if self.0.is_none() {
            self.0 = store::config_dir().ok().and_then(|d| Levels::open(&d.join(levels::FILE)).ok());
        }
        self.0.as_ref()
    }
}

/// Highest samples since the last question: before and after all effects of each of the two voices, then around each effect.
#[derive(Serialize)]
pub struct MicLevels {
    ends: [[f32; 2]; 2],
    stages: Vec<[f32; 2]>,
    late: [f32; 2],
    /// What the tuner on each input hears, in Hz.
    notes: [f32; 2],
}

/// `device` is the microphone that was chosen; none is any with the effects on it.
#[tauri::command]
pub fn mic_levels(state: tauri::State<Watching>, device: Option<String>) -> MicLevels {
    let heard = {
        let mut o = state.open.lock().unwrap();
        (o.asked, o.device) = (Some(Instant::now()), device);
        if !o.running {
            o.running = true;
            let open = state.open.clone();
            std::thread::spawn(move || {
                // SAFETY: COM calls; everything made in there is used and dropped on this thread.
                let _ = unsafe { watch(&open) };
                std::thread::sleep(Duration::from_millis(500)); // not again at once when it cannot be opened
                *open.lock().unwrap() = Open::default();
            });
        }
        std::mem::take(&mut o.top)
    };
    let mut l = state.levels.lock().unwrap();
    if let Some((beat, tops)) = l.open().map(Levels::take) {
        if beat != std::mem::replace(&mut l.1, beat) {
            return MicLevels { ends: tops.ends, stages: tops.stages.into(), late: tops.late, notes: tops.notes };
        }
    }
    MicLevels { ends: [[heard; 2]; 2], stages: vec![], late: [0.0; 2], notes: [0.0; 2] } // no effects are running
}

unsafe fn watch(open_for: &Mutex<Open>) -> windows::core::Result<()> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let device = open_for.lock().unwrap().device.clone();
    let client = open(&microphone(&devices, device.as_deref())?)?;
    let capture: IAudioCaptureClient = client.GetService()?;
    client.Start()?;
    let result = (|| loop {
        let mut top = 0f32;
        while capture.GetNextPacketSize()? > 0 {
            let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
            capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 == 0 && !data.is_null() {
                top = std::slice::from_raw_parts(data as *const f32, frames as usize * 2).iter().fold(top, |t, x| t.max(x.abs()));
            }
            capture.ReleaseBuffer(frames)?;
        }
        let mut o = open_for.lock().unwrap();
        o.top = o.top.max(top);
        if o.device != device || o.asked.is_none_or(|t| t.elapsed() > Duration::from_secs(1)) {
            return Ok(());
        }
        drop(o);
        std::thread::sleep(Duration::from_millis(10));
    })();
    let _ = client.Stop();
    result
}

/// Hearing yourself: the thread that plays, and what it is told meanwhile.
struct Player {
    stop: AtomicBool,
    controls: Controls,
    /// How much quieter than full, as the headphone's EQ is. Bits of an f32.
    gain: AtomicU32,
    /// Through the sound card's own driver: its delay in ms.
    asio: Mutex<Option<f64>>,
}
#[derive(Default)]
pub struct Listening(Mutex<Option<(Arc<Player>, JoinHandle<()>)>>);

impl Listening {
    pub fn stop(&self) {
        if let Some((player, _)) = self.0.lock().unwrap().as_ref() {
            player.stop.store(true, Ordering::Relaxed);
        }
    }
    /// Stops, and waits until the devices are free again (at most a second).
    pub fn finish(&self) {
        self.stop();
        let Some((_, thread)) = self.0.lock().unwrap().take() else { return };
        for _ in 0..100 {
            if thread.is_finished() {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}

#[derive(Serialize)]
pub struct Heard {
    on: bool,
    asio: Option<f64>,
}

/// Plays the microphone on the default output, so you hear what others hear. Without `on` it only
/// tells whether that is running. `settings` are the effects, `gain` how loud (1 is unchanged),
/// `buffer` the samples the driver handles at a time (none: a good small size, 0: leave the driver's).
#[tauri::command(async)] // opening the devices can take a moment
pub fn mic_listen(state: tauri::State<Listening>, on: Option<bool>, settings: String, gain: f32, buffer: Option<i32>, device: Option<String>) -> Result<Heard, String> {
    match on {
        None => {}
        Some(false) => state.stop(),
        Some(true) => {
            state.finish();
            let player = Arc::new(Player {
                stop: AtomicBool::new(false),
                controls: Controls::new(settings),
                gain: AtomicU32::new(gain.clamp(0.0, 1.0).to_bits()),
                asio: Mutex::new(None),
            });
            let (tell, started) = mpsc::channel();
            let p = player.clone();
            let buffer = match buffer {
                None => asio::Buffer::Quick,
                Some(n) if n <= 0 => asio::Buffer::Own,
                Some(n) => asio::Buffer::Samples(n),
            };
            let thread = std::thread::spawn(move || {
                // Straight through the sound card's driver where that can be done, else through Windows.
                if !p.stop.load(Ordering::Relaxed) && direct(&p, buffer, device.as_deref(), &tell).is_none() {
                    // SAFETY: COM calls; everything made in there is used and dropped on this thread.
                    if let Err(e) = unsafe { play(&p.stop, device.as_deref(), &tell) } {
                        let _ = tell.send(Err(format!("Mikrofon dinlenemedi: {}", e.message())));
                    }
                }
                p.stop.store(true, Ordering::Relaxed);
            });
            *state.0.lock().unwrap() = Some((player, thread));
            started.recv().unwrap_or(Ok(()))?;
        }
    }
    let state = state.0.lock().unwrap();
    let player = state.as_ref().map(|(p, _)| p).filter(|p| !p.stop.load(Ordering::Relaxed));
    Ok(Heard { on: player.is_some(), asio: player.and_then(|p| *p.asio.lock().unwrap()) })
}

/// The effects or the volume changed. They are heard at once: by you, and by others through the plug-in
/// that is running. It gets the same again from Equalizer APO's file, once that is written.
#[tauri::command]
pub fn mic_update(state: tauri::State<Listening>, watching: tauri::State<Watching>, settings: String, gain: f32) {
    let mut shared = watching.levels.lock().unwrap();
    if shared.2 != settings {
        if let Some(levels) = shared.open() {
            levels.tell(&settings);
            shared.2.clone_from(&settings);
        }
    }
    drop(shared);
    if let Some((player, _)) = state.0.lock().unwrap().as_ref() {
        player.controls.set(settings);
        player.gain.store(gain.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }
}

/// The driver that has both the microphone and the headphones on it, and which of its sockets.
unsafe fn driver(buffer: asio::Buffer, device: Option<&str>) -> Option<(asio::Request, IAudioEndpointVolume)> {
    let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
    let (mic, out) = (microphone(&devices, device).ok()?, devices.GetDefaultAudioEndpoint(eRender, eConsole).ok()?);
    let (mic, name) = (store::device_names(true, &id_of(&mic).ok()?)?, store::device_names(false, &id_of(&out).ok()?)?);
    let drivers = store::asio_drivers();
    let found = asio::pick(&mic.0, &drivers)?;
    if asio::pick(&name.0, &drivers)? != found {
        return None;
    }
    let clsid = CLSIDFromString(&windows::core::HSTRING::from(&found.1)).ok()?;
    let request = asio::Request { clsid, input: asio::first_channel(&mic.1), output: asio::first_channel(&name.1), buffer };
    Some((request, out.Activate(CLSCTX_ALL, None).ok()?))
}

/// None when there is no such driver or it did not open, so nothing was played.
fn direct(player: &Player, buffer: asio::Buffer, device: Option<&str>, tell: &mpsc::Sender<Result<(), String>>) -> Option<()> {
    // SAFETY: COM on this thread, in the kind of apartment the drivers want.
    let _com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let result = unsafe { driver(buffer, device) }.and_then(|(request, volume)| {
        let done = asio::play(
            &request,
            &player.controls,
            &player.stop,
            |o| {
                *player.asio.lock().unwrap() = Some(o.ms);
                let _ = tell.send(Ok(()));
            },
            || {
                // The driver is past Windows' volume, so that is applied here: never louder than expected.
                let windows = unsafe {
                    match (volume.GetMute(), volume.GetMasterVolumeLevel()) {
                        (Ok(muted), Ok(db)) if !muted.as_bool() => 10f32.powf(db.min(0.0) / 20.0),
                        _ => 0.0,
                    }
                };
                player.controls.volume(windows * f32::from_bits(player.gain.load(Ordering::Relaxed)));
            },
        );
        // Once it has played, a failure is the end of listening, not a reason to start another way.
        (done.is_ok() || player.asio.lock().unwrap().is_some()).then_some(())
    });
    unsafe { CoUninitialize() };
    result
}

const RATE: usize = 48000;

unsafe fn id_of(device: &IMMDevice) -> windows::core::Result<String> {
    let raw = device.GetId()?;
    let id = raw.to_string().unwrap_or_default();
    CoTaskMemFree(Some(raw.0 as _));
    Ok(id)
}

/// The microphone with the effects on it: the chosen one, else the default one if it has them.
unsafe fn microphone(devices: &IMMDeviceEnumerator, chosen: Option<&str>) -> windows::core::Result<IMMDevice> {
    let has = |d: &IMMDevice| id_of(d).map(|id| store::has_effects(&id) && store::is_chosen(&id, chosen));
    let default = devices.GetDefaultAudioEndpoint(eCapture, eConsole);
    if let Ok(d) = &default {
        if has(d)? {
            return default;
        }
    }
    let all = devices.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
    for i in 0..all.GetCount()? {
        let d = all.Item(i)?;
        if has(&d)? {
            return Ok(d);
        }
    }
    default
}

unsafe fn open(device: &IMMDevice) -> windows::core::Result<IAudioClient> {
    let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
    // 32-bit float, two channels. Windows converts from and to what the device uses.
    let format = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
    let flags = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 1_000_000, 0, &format, None)?;
    Ok(client)
}

unsafe fn play(stop: &AtomicBool, device: Option<&str>, tell: &mpsc::Sender<Result<(), String>>) -> windows::core::Result<()> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let (mic, out) = (open(&microphone(&devices, device)?)?, open(&devices.GetDefaultAudioEndpoint(eRender, eConsole)?)?);
    let (capture, render): (IAudioCaptureClient, IAudioRenderClient) = (mic.GetService()?, out.GetService()?);
    let size = out.GetBufferSize()?;
    mic.Start()?;
    out.Start()?;
    let _ = tell.send(Ok(()));

    let ahead = (RATE / 50).min(size as usize) as u32; // 20 ms in the output's buffer
    let mut waiting: VecDeque<[f32; 2]> = VecDeque::new();
    let mut result = Ok(());
    while !stop.load(Ordering::Relaxed) && result.is_ok() {
        result = (|| {
            while capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    waiting.extend(std::iter::repeat_n([0.0; 2], frames as usize));
                } else {
                    waiting.extend(std::slice::from_raw_parts(data as *const [f32; 2], frames as usize));
                }
                capture.ReleaseBuffer(frames)?;
            }
            // The two devices do not run at exactly the same speed: never fall far behind.
            if waiting.len() > RATE / 20 {
                waiting.drain(..waiting.len() - RATE / 100);
            }
            let frames = ahead.saturating_sub(out.GetCurrentPadding()?).min(waiting.len() as u32);
            if frames > 0 {
                let to = std::slice::from_raw_parts_mut(render.GetBuffer(frames)? as *mut [f32; 2], frames as usize);
                for (slot, sample) in to.iter_mut().zip(waiting.drain(..frames as usize)) {
                    *slot = sample;
                }
                render.ReleaseBuffer(frames, 0)?;
            }
            Ok(())
        })();
        std::thread::sleep(Duration::from_millis(3));
    }
    let _ = (mic.Stop(), out.Stop());
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Opens a microphone by the name in JAVELIN_MIC and the default output, without a sound.
    #[test]
    #[ignore]
    fn devices_open() {
        // SAFETY: as in `play`.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).unwrap();
            let id = std::env::var("JAVELIN_MIC").unwrap();
            let mic = open(&devices.GetDevice(&windows::core::HSTRING::from(id)).unwrap()).unwrap();
            let out = open(&devices.GetDefaultAudioEndpoint(eRender, eConsole).unwrap()).unwrap();
            let capture: IAudioCaptureClient = mic.GetService().unwrap();
            let _: IAudioRenderClient = out.GetService().unwrap();
            mic.Start().unwrap();
            std::thread::sleep(Duration::from_millis(200));
            println!("waiting: {}, output buffer: {}", capture.GetNextPacketSize().unwrap(), out.GetBufferSize().unwrap());
            mic.Stop().unwrap();
        }
    }

    /// Opens the real driver for two seconds with the volume at zero, and prints its delay.
    #[test]
    #[ignore]
    fn the_driver_plays_in_silence() {
        let buffer = std::env::var("JAVELIN_BUFFER").ok().and_then(|n| n.parse().ok()).map_or(asio::Buffer::Quick, asio::Buffer::Samples);
        let controls = Controls::new("input 3\ncomp -26 3 5".into());
        let stop = AtomicBool::new(false);
        let ticks = AtomicU32::new(0);
        let _com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let (request, _) = unsafe { driver(buffer, None) }.expect("a driver with both");
        let opened = Mutex::new(None);
        asio::play(&request, &controls, &stop, |o| *opened.lock().unwrap() = Some(o), || {
            let n = ticks.fetch_add(1, Ordering::Relaxed);
            controls.set(format!("input 3\ncomp -26 3 {n}"));
            stop.store(n > 8, Ordering::Relaxed);
        })
        .unwrap();
        println!("{:?} blocks: {}", opened.lock().unwrap(), asio::BLOCKS.load(Ordering::Relaxed));
        assert!(asio::BLOCKS.load(Ordering::Relaxed) > 10);
    }

    /// Listens to the real microphone for a second and prints how loud it is.
    #[test]
    #[ignore]
    fn the_microphone_has_a_level() {
        let open = Arc::new(Mutex::new(Open { asked: Some(Instant::now()), running: true, ..Default::default() }));
        let levels = Levels::open(&store::config_dir().unwrap().join(levels::FILE));
        let before = levels.as_ref().ok().map(|l| l.take().0);
        unsafe { watch(&open) }.unwrap();
        println!("heard {}, plug-in {:?} -> {:?}", open.lock().unwrap().top, before, levels.map(|l| l.take()));
        assert!(open.lock().unwrap().top > 0.0);
    }

    #[test]
    fn the_plugin_is_written_once_and_replaces_older_ones() {
        let dir = std::env::temp_dir().join(format!("javelin-mic-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("javelin-mic-old.dll"), "x").unwrap();
        fs::write(dir.join("other.dll"), "x").unwrap();
        fs::write(dir.join("javelin-mic-levels.bin"), "x").unwrap();
        let path = install(&dir).unwrap();
        assert_eq!(install(&dir).unwrap(), path);
        assert_eq!(fs::read(&path).unwrap(), PLUGIN);
        assert!(Levels::open(&dir.join(levels::FILE)).is_ok());
        assert!(!dir.join("javelin-mic-levels.bin").exists());
        assert!(!dir.join("javelin-mic-old.dll").exists() && dir.join("other.dll").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
