//! Loudness of the sound before and after the EQ, for the window's level bars.
//! Windows hands out the sound as it leaves the EQ; undoing the EQ on it gives the sound that went in.
//! Only the peaks are kept. It runs while the window asks for them and stops by itself.

use crate::store;
use serde::Serialize;
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use windows::Win32::{
    Media::Audio::{
        eConsole, eRender, Endpoints::IAudioMeterInformation, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
        AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
    },
    System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED},
};

/// Highest samples since the last question, left and right. 1 is full scale.
#[derive(Clone, Copy, Default, Serialize)]
pub struct Levels {
    rate: u32,
    before: [f32; 2],
    after: [f32; 2],
}

#[derive(Default)]
struct Shared {
    asked: Option<Instant>,
    running: bool,
    /// The output that was chosen; none is any with the EQ on it.
    device: Option<String>,
    gain: f64,
    bands: Vec<[f64; 5]>,
    levels: Option<Levels>,
}

#[derive(Default)]
pub struct Meter(Arc<Mutex<Shared>>);

/// `gain` and `bands` ([b0, b1, b2, a1, a2] each) are the EQ to undo. Nothing comes back
/// when the default output has no EQ on it.
#[tauri::command]
pub fn meter(state: tauri::State<Meter>, gain: f64, bands: Vec<[f64; 5]>, device: Option<String>) -> Option<Levels> {
    let mut s = state.0.lock().unwrap();
    (s.asked, s.gain, s.bands, s.device) = (Some(Instant::now()), gain, bands, device);
    if !s.running {
        s.running = true;
        let shared = state.0.clone();
        std::thread::spawn(move || listen(&shared));
    }
    let levels = s.levels;
    if let Some(l) = &mut s.levels {
        (l.before, l.after) = Default::default();
    }
    levels
}

/// Runs the bands backwards on one channel. All of them can be: their gain never reaches zero.
#[derive(Default)]
struct Undo(Vec<[f64; 2]>);

impl Undo {
    fn run(&mut self, sample: f64, gain: f64, bands: &[[f64; 5]]) -> f64 {
        self.0.resize(bands.len(), [0.0; 2]);
        let mut x = sample / gain;
        for ([b0, b1, b2, a1, a2], s) in bands.iter().zip(&mut self.0) {
            let y = (x + s[0]) / b0;
            *s = [a1 * x - b1 * y + s[1], a2 * x - b2 * y];
            x = y;
        }
        x
    }
}

struct Stream {
    client: IAudioClient,
    capture: IAudioCaptureClient,
    channels: usize,
    undo: [Undo; 2],
    heard: Instant,
}

struct Output {
    device: IMMDevice,
    id: String,
    peak: IAudioMeterInformation,
    stream: Option<Stream>,
}

fn listen(shared: &Mutex<Shared>) {
    let mut output: Option<Output> = None;
    let mut chosen = None;
    let mut checked: Option<Instant> = None;
    // SAFETY: plain COM calls; everything made here is used and dropped on this thread.
    let devices: windows::core::Result<IMMDeviceEnumerator> = unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
    };
    loop {
        {
            let mut s = shared.lock().unwrap();
            if chosen != s.device {
                (output, checked, chosen) = (None, None, s.device.clone());
            }
            if devices.is_err() || s.asked.is_none_or(|t| t.elapsed() > Duration::from_secs(1)) {
                (s.running, s.levels) = (false, None);
                return;
            }
        }
        // The default output can change at any time.
        if checked.is_none_or(|t| t.elapsed() > Duration::from_secs(1)) {
            checked = Some(Instant::now());
            let now = devices.as_ref().ok().and_then(|d| default_output(d).ok());
            if now.as_ref().map(|o| &o.id) != output.as_ref().map(|o| &o.id) {
                output = now.filter(|o| store::has_eq(&o.id) && store::is_chosen(&o.id, chosen.as_deref()));
                shared.lock().unwrap().levels = output.as_ref().map(|_| Levels::default());
            }
        }
        if output.as_mut().is_some_and(|o| o.read(shared).is_err()) {
            output = None; // unplugged or its format changed: found again within a second
        }
        std::thread::sleep(Duration::from_millis(15));
    }
}

fn default_output(devices: &IMMDeviceEnumerator) -> windows::core::Result<Output> {
    // SAFETY: the id is a string Windows allocated for us, freed once copied.
    unsafe {
        let device = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let raw = device.GetId()?;
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as _));
        let peak = device.Activate(CLSCTX_ALL, None)?;
        Ok(Output { device, id, peak, stream: None })
    }
}

impl Output {
    fn read(&mut self, shared: &Mutex<Shared>) -> windows::core::Result<()> {
        // An open stream can keep the computer awake, so there is only one while something plays.
        if self.stream.as_ref().is_some_and(|s| s.heard.elapsed() > Duration::from_secs(5)) {
            self.stream = None;
        }
        // SAFETY: the buffer holds `frames * channels` floats until it is released.
        unsafe {
            if self.stream.is_none() {
                if self.peak.GetPeakValue()? == 0.0 {
                    return Ok(());
                }
                self.open(shared)?;
            }
            let Some(s) = &mut self.stream else { return Ok(()) };
            while s.capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                s.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 == 0 && !data.is_null() {
                    let samples = std::slice::from_raw_parts(data as *const f32, frames as usize * s.channels);
                    s.measure(samples, &mut shared.lock().unwrap());
                }
                s.capture.ReleaseBuffer(frames)?;
            }
        }
        Ok(())
    }

    unsafe fn open(&mut self, shared: &Mutex<Shared>) -> windows::core::Result<()> {
        let client: IAudioClient = self.device.Activate(CLSCTX_ALL, None)?;
        let format = client.GetMixFormat()?; // always 32-bit float in shared mode
        let (channels, rate) = ((*format).nChannels as usize, (*format).nSamplesPerSec);
        let started = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, format, None);
        CoTaskMemFree(Some(format as _));
        started?;
        let capture = client.GetService()?;
        client.Start()?;
        shared.lock().unwrap().levels = Some(Levels { rate, ..Default::default() });
        self.stream = Some(Stream { client, capture, channels, undo: Default::default(), heard: Instant::now() });
        Ok(())
    }
}

impl Stream {
    fn measure(&mut self, samples: &[f32], s: &mut Shared) {
        let Shared { gain, bands, levels: Some(levels), .. } = s else { return };
        for frame in samples.chunks_exact(self.channels) {
            for side in 0..2 {
                let sample = frame[side.min(self.channels - 1)];
                let before = self.undo[side].run(sample as f64, *gain, bands) as f32;
                levels.after[side] = levels.after[side].max(sample.abs());
                levels.before[side] = levels.before[side].max(before.abs());
            }
            if frame.iter().any(|v| *v != 0.0) {
                self.heard = Instant::now();
            }
        }
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: stopping a stream we started.
        let _ = unsafe { self.client.Stop() };
    }
}

#[cfg(test)]
mod tests {
    use super::Undo;

    #[test]
    fn undoing_the_eq_gives_the_sound_back() {
        // A +5.5 dB low shelf at 105 Hz and a -4 dB bell at 1 kHz, 48 kHz.
        let bands = [
            [1.003207, -1.981062, 0.978095, -1.981146, 0.981218],
            [0.971243, -1.910217, 0.955492, -1.910217, 0.926735],
        ];
        let (mut state, mut undo, mut noise) = ([[0.0f64; 2]; 2], Undo::default(), 1u32);
        for _ in 0..48000 {
            noise = noise.wrapping_mul(1664525).wrapping_add(1013904223);
            let dry = noise as f64 / u32::MAX as f64 - 0.5;
            let mut x = dry * 0.35;
            for ([b0, b1, b2, a1, a2], s) in bands.iter().zip(&mut state) {
                let y = b0 * x + s[0];
                *s = [b1 * x - a1 * y + s[1], b2 * x - a2 * y];
                x = y;
            }
            assert!((undo.run(x, 0.35, &bands) - dry).abs() < 1e-6);
        }
    }
}
