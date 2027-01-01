//! A small ASIO host: the microphone straight from the sound card's own driver to the headphones,
//! through the effects. This way past Windows is what makes hearing yourself nearly instant.
//! The driver interface is described here by hand; none of Steinberg's SDK is used.

use javelin_mic::{chain::Chain, dsp::NoDenormals};
use std::{
    ffi::{c_char, c_void},
    panic::{catch_unwind, AssertUnwindSafe},
    ptr::{null_mut, NonNull},
    sync::{
        atomic::{AtomicBool, AtomicPtr, AtomicU32, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use windows::{
    core::{Interface, GUID, HRESULT},
    Win32::{
        System::Com::{CoGetClassObject, CoInitializeEx, CoUninitialize, IClassFactory, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
        UI::WindowsAndMessaging::{DispatchMessageW, GetDesktopWindow, PeekMessageW, MSG, PM_REMOVE},
    },
};

type Error = i32;
const OK: Error = 0;

#[repr(C)]
struct Vtable {
    query: usize,
    add_ref: usize,
    release: unsafe extern "system" fn(*mut Driver) -> u32,
    init: unsafe extern "system" fn(*mut Driver, *mut c_void) -> i32,
    name: usize,
    version: usize,
    error: unsafe extern "system" fn(*mut Driver, *mut c_char),
    start: unsafe extern "system" fn(*mut Driver) -> Error,
    stop: unsafe extern "system" fn(*mut Driver) -> Error,
    channels: unsafe extern "system" fn(*mut Driver, *mut i32, *mut i32) -> Error,
    latencies: unsafe extern "system" fn(*mut Driver, *mut i32, *mut i32) -> Error,
    buffer_size: unsafe extern "system" fn(*mut Driver, *mut i32, *mut i32, *mut i32, *mut i32) -> Error,
    can_rate: usize,
    rate: unsafe extern "system" fn(*mut Driver, *mut f64) -> Error,
    set_rate: usize,
    clocks: usize,
    set_clock: usize,
    position: usize,
    channel_info: unsafe extern "system" fn(*mut Driver, *mut ChannelInfo) -> Error,
    create_buffers: unsafe extern "system" fn(*mut Driver, *mut BufferInfo, i32, i32, *const Callbacks) -> Error,
    dispose_buffers: unsafe extern "system" fn(*mut Driver) -> Error,
    control_panel: usize,
    future: usize,
    output_ready: unsafe extern "system" fn(*mut Driver) -> Error,
}
#[repr(C)]
struct Driver(*const Vtable);

#[repr(C)]
struct ChannelInfo {
    channel: i32,
    input: i32,
    active: i32,
    group: i32,
    kind: i32,
    name: [u8; 32],
}
#[repr(C)]
struct BufferInfo {
    input: i32,
    channel: i32,
    buffers: [*mut c_void; 2],
}
#[repr(C)]
struct Callbacks {
    switch: extern "system" fn(i32, i32),
    rate_changed: extern "system" fn(f64),
    message: extern "system" fn(i32, i32, *mut c_void, *mut f64) -> i32,
    switch_timed: extern "system" fn(*mut c_void, i32, i32) -> *mut c_void,
}
static CALLBACKS: Callbacks = Callbacks { switch, rate_changed, message, switch_timed };

/// How a driver stores its samples. Every sound card made for Windows uses one of these.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Int16,
    Int24,
    Int32,
    Float32,
}
impl Kind {
    fn new(kind: i32) -> Option<Self> {
        Some(match kind {
            16 => Self::Int16,
            17 => Self::Int24,
            18 => Self::Int32,
            19 => Self::Float32,
            _ => return None,
        })
    }
    /// The buffer must hold more than `i` samples of this kind.
    unsafe fn read(self, from: *const c_void, i: usize) -> f32 {
        match self {
            Self::Int16 => *(from as *const i16).add(i) as f32 / 32768.0,
            Self::Int24 => {
                let b = (from as *const u8).add(i * 3);
                i32::from_le_bytes([0, *b, *b.add(1), *b.add(2)]) as f32 / 2147483648.0
            }
            Self::Int32 => *(from as *const i32).add(i) as f32 / 2147483648.0,
            Self::Float32 => *(from as *const f32).add(i),
        }
    }
    unsafe fn write(self, to: *mut c_void, i: usize, x: f32) {
        let x = x.clamp(-1.0, 1.0);
        match self {
            Self::Int16 => *(to as *mut i16).add(i) = (x * 32767.0) as i16,
            Self::Int24 => {
                let v = ((x as f64 * 8388607.0) as i32).to_le_bytes();
                std::ptr::copy_nonoverlapping(v.as_ptr(), (to as *mut u8).add(i * 3), 3);
            }
            Self::Int32 => *(to as *mut i32).add(i) = (x as f64 * 2147483647.0) as i32,
            Self::Float32 => *(to as *mut f32).add(i) = x,
        }
    }
}

/// What can change while it plays.
pub struct Controls {
    settings: Mutex<(String, bool)>,
    volume: AtomicU32,
}
impl Controls {
    pub fn new(settings: String) -> Self {
        Self { settings: Mutex::new((settings, true)), volume: AtomicU32::new(0) }
    }
    pub fn set(&self, settings: String) {
        let mut s = self.settings.lock().unwrap();
        if s.0 != settings {
            *s = (settings, true);
        }
    }
    /// 1 leaves the sound as loud as it is.
    pub fn volume(&self, volume: f32) {
        self.volume.store(volume.to_bits(), Ordering::Relaxed);
    }
}

struct Channel {
    buffers: [*mut c_void; 2],
    kind: Kind,
}
/// Everything the driver's own thread works with. Only that thread touches it while it plays.
struct Engine {
    driver: *mut Driver,
    controls: *const Controls,
    inputs: Vec<Channel>,
    outputs: Vec<Channel>,
    frames: usize,
    chain: Option<Box<Chain>>,
    old: Option<Box<Chain>>,
    fade: usize,
    fade_len: usize,
    volume: f32,
    smooth: f32,
    ready: bool,
    swap: Arc<Mutex<Swap>>,
}
#[derive(Default)]
struct Swap {
    next: Option<Box<Chain>>,
    used: Option<Box<Chain>>, // dropped outside the driver's thread
}

// The driver's calls carry no pointer of ours, so there is one engine at a time.
static ENGINE: AtomicPtr<Engine> = AtomicPtr::new(null_mut());
static RESET: AtomicBool = AtomicBool::new(false);
#[cfg(test)]
pub static BLOCKS: AtomicU32 = AtomicU32::new(0);
static ONE: Mutex<()> = Mutex::new(());

extern "system" fn switch(index: i32, _direct: i32) {
    if let Some(engine) = NonNull::new(ENGINE.load(Ordering::Acquire)) {
        // SAFETY: `Session` keeps it alive until the driver has stopped and given up its buffers.
        let _ = catch_unwind(AssertUnwindSafe(|| unsafe { (*engine.as_ptr()).run(index as usize & 1) }));
    }
}
extern "system" fn switch_timed(time: *mut c_void, index: i32, direct: i32) -> *mut c_void {
    switch(index, direct);
    time
}
extern "system" fn rate_changed(_: f64) {
    RESET.store(true, Ordering::Relaxed);
}
extern "system" fn message(selector: i32, value: i32, _: *mut c_void, _: *mut f64) -> i32 {
    match selector {
        1 => matches!(value, 1 | 2 | 3 | 5 | 6) as i32, // which of these are understood
        2 => 2,                                         // the ASIO version
        3 | 5 | 6 => {
            RESET.store(true, Ordering::Relaxed); // its settings changed: open it again
            1
        }
        _ => 0,
    }
}

impl Engine {
    unsafe fn run(&mut self, half: usize) {
        let _guard = NoDenormals::new();
        #[cfg(test)]
        BLOCKS.fetch_add(1, Ordering::Relaxed);
        if self.old.is_none() {
            if let Ok(mut s) = self.swap.try_lock() {
                if s.used.is_none() && s.next.is_some() {
                    self.old = std::mem::replace(&mut self.chain, s.next.take());
                    self.fade = 0;
                    if let (Some(new), Some(old)) = (&mut self.chain, &self.old) {
                        new.keep(old); // echoes go on while a knob is turned
                    }
                }
            }
        }
        let volume = f32::from_bits((*self.controls).volume.load(Ordering::Relaxed));
        for i in 0..self.frames {
            let input = |c: usize| self.inputs.get(c).or(self.inputs.first()).map_or(0.0, |c| c.kind.read(c.buffers[half], i));
            let (left, right) = (input(0), input(1));
            let mut y = self.chain.as_mut().map_or(0.0, |c| c.run(left, right));
            if let Some(old) = &mut self.old {
                let t = self.fade as f32 / self.fade_len as f32;
                y = y * t + old.run(left, right) * (1.0 - t);
                self.fade += 1;
                if self.fade >= self.fade_len {
                    if let Ok(mut s) = self.swap.try_lock() {
                        s.used = self.old.take();
                    } else {
                        self.fade = self.fade_len; // still fully the new one; tried again next sample
                    }
                }
            }
            self.volume += (volume - self.volume) * self.smooth;
            for c in &self.outputs {
                c.kind.write(c.buffers[half], i, y * self.volume);
            }
        }
        if self.ready {
            ((*(*self.driver).0).output_ready)(self.driver);
        }
    }
}

struct Session {
    driver: *mut Driver,
    engine: *mut Engine,
    swap: Arc<Mutex<Swap>>,
    buffers: bool,
    /// The buffer size to put back, and channels to do it with.
    restore: Option<(i32, Vec<BufferInfo>)>,
}
impl Drop for Session {
    fn drop(&mut self) {
        // SAFETY: in this order nothing of ours is in use any more when it is freed.
        unsafe {
            let v = &*(*self.driver).0;
            if self.buffers {
                (v.stop)(self.driver);
                (v.dispose_buffers)(self.driver);
            }
            if let Some((frames, infos)) = &mut self.restore {
                if (v.create_buffers)(self.driver, infos.as_mut_ptr(), infos.len() as i32, *frames, &CALLBACKS) == OK {
                    (v.dispose_buffers)(self.driver);
                }
            }
            ENGINE.store(null_mut(), Ordering::Release);
            if !self.engine.is_null() {
                drop(Box::from_raw(self.engine));
            }
            (v.release)(self.driver);
        }
    }
}

/// What opened: the time from the microphone to the headphones, as the driver gives it.
#[derive(Clone, Copy, Debug)]
pub struct Opened {
    pub rate: f64,
    #[allow(dead_code)] // the test prints it
    pub frames: i32,
    pub ms: f64,
}

/// Which channels: the first of the microphone's pair and of the headphones' pair, from 0.
pub struct Request {
    pub clsid: GUID,
    pub input: i32,
    pub output: i32,
    pub buffer: Buffer,
}

/// How many samples the driver handles at a time while this plays.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Buffer {
    /// A small one, unless the driver's own is smaller still.
    Quick,
    /// The one set in the driver.
    Own,
    Samples(i32),
}

/// Plays until `stop`. `opened` is called each time the driver starts, `tick` a few times a second.
pub fn play(request: &Request, controls: &Controls, stop: &AtomicBool, opened: impl Fn(Opened), tick: impl Fn()) -> Result<(), String> {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    // SAFETY: the driver lives and dies on this thread, in the apartment its class asks for.
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let mut small = true;
        let result = (|| {
            while !stop.load(Ordering::Relaxed) {
                RESET.store(false, Ordering::Relaxed);
                let (session, info) = open(request, controls, small)?;
                opened(info);
                let mut round = 0;
                while !stop.load(Ordering::Relaxed) && !RESET.load(Ordering::Relaxed) {
                    let mut msg = MSG::default();
                    while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                        DispatchMessageW(&msg);
                    }
                    if round % 10 == 0 {
                        tick();
                    }
                    round += 1;
                    renew(&session.swap, controls, info.rate);
                    std::thread::sleep(Duration::from_millis(20));
                }
                controls.volume(0.0);
                std::thread::sleep(Duration::from_millis(40)); // ends without a click
                drop(session);
                if !stop.load(Ordering::Relaxed) {
                    small = false; // someone chose another size, or another program needs its own
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            Ok(())
        })();
        if com {
            CoUninitialize();
        }
        result
    }
}

/// Builds the effects again after a change, and frees the ones no longer used.
fn renew(swap: &Mutex<Swap>, controls: &Controls, rate: f64) {
    let used = swap.lock().unwrap().used.take();
    drop(used); // after the lock, so the sound never waits for it
    let mut settings = controls.settings.lock().unwrap();
    if settings.1 {
        settings.1 = false;
        let chain = Box::new(Chain::new(&settings.0, rate as f32, true));
        let unused = swap.lock().unwrap().next.replace(chain);
        drop(unused);
    }
}

/// About 1.3 ms: 64 samples at 48 kHz.
fn quick(rate: f64) -> i32 {
    (rate / 750.0) as i32
}

/// `want` samples, or the next size up that the driver takes.
fn fitting(want: i32, low: i32, high: i32, step: i32) -> i32 {
    if low <= 0 || low >= high || want <= low {
        return low.max(1);
    }
    let mut size = low;
    while size < want {
        size = if step > 0 { size + step } else { size * 2 }; // a step of -1 means powers of two
    }
    size.min(high)
}

unsafe fn open(request: &Request, controls: &Controls, small: bool) -> Result<(Session, Opened), String> {
    let factory: IClassFactory = CoGetClassObject(&request.clsid, CLSCTX_INPROC_SERVER, None).map_err(|e| e.message())?;
    let mut raw = null_mut();
    // An ASIO driver's interface has the same id as its class.
    let made: HRESULT = (factory.vtable().CreateInstance)(factory.as_raw(), null_mut(), &request.clsid, &mut raw);
    made.ok().map_err(|e| e.message())?;
    let driver = raw as *mut Driver;
    if driver.is_null() {
        return Err("no driver".into());
    }
    let v = &*(*driver).0;
    let mut session = Session { driver, engine: null_mut(), swap: Default::default(), buffers: false, restore: None };
    let check = |what: &str, code: Error| {
        if code == OK {
            return Ok(());
        }
        let mut text = [0u8; 256];
        (v.error)(driver, text.as_mut_ptr() as _);
        let end = text.iter().position(|b| *b == 0).unwrap_or(0);
        Err(format!("{what} {code} {}", String::from_utf8_lossy(&text[..end])))
    };
    if (v.init)(driver, GetDesktopWindow().0) == 0 {
        check("init", -1)?;
    }
    let (mut ins, mut outs) = (0, 0);
    check("channels", (v.channels)(driver, &mut ins, &mut outs))?;
    let (mut low, mut high, mut frames, mut step) = (0, 0, 0, 0);
    check("buffer size", (v.buffer_size)(driver, &mut low, &mut high, &mut frames, &mut step))?;
    #[cfg(test)]
    println!("buffers {low}..{high} step {step}, set to {frames}");
    let mut rate = 0.0;
    check("rate", (v.rate)(driver, &mut rate))?;
    // A pair starts at `first`; a device with fewer channels gives what it has.
    let pair = |first: i32, count: i32| {
        let first = if first + 1 < count { first } else { 0 };
        first..(first + 2).min(count)
    };
    let (input, output) = (pair(request.input, ins), pair(request.output, outs));
    if input.is_empty() || output.is_empty() || frames <= 0 || !(8000.0..=384000.0).contains(&rate) {
        return Err(format!("{ins} inputs, {outs} outputs, {frames} frames, {rate} Hz"));
    }
    let count = input.len();
    let mut infos: Vec<BufferInfo> =
        input.map(|c| (1, c)).chain(output.map(|c| (0, c))).map(|(input, channel)| BufferInfo { input, channel, buffers: [null_mut(); 2] }).collect();
    let mut kinds = vec![];
    for b in &infos {
        let mut info = ChannelInfo { channel: b.channel, input: b.input, active: 0, group: 0, kind: 0, name: [0; 32] };
        check("channel", (v.channel_info)(driver, &mut info))?;
        kinds.push(Kind::new(info.kind).ok_or(format!("sample type {}", info.kind))?);
    }
    // A driver keeps the size it was last given, for every program. So the small one that makes this
    // quick is only borrowed: `Session` puts the user's own back.
    let wanted = match request.buffer {
        Buffer::Quick => fitting(quick(rate), low, high, step).min(frames),
        Buffer::Own => frames,
        Buffer::Samples(n) => fitting(n, low, high, step),
    };
    if small && wanted != frames {
        session.restore = Some((frames, infos.iter().map(|b| BufferInfo { buffers: [null_mut(); 2], ..*b }).collect()));
        if (v.create_buffers)(driver, infos.as_mut_ptr(), infos.len() as i32, wanted, &CALLBACKS) == OK {
            frames = wanted;
            session.buffers = true;
        }
    }
    if !session.buffers {
        check("buffers", (v.create_buffers)(driver, infos.as_mut_ptr(), infos.len() as i32, frames, &CALLBACKS))?;
    }
    session.buffers = true;
    let mut channels: Vec<Channel> = infos.iter().zip(kinds).map(|(b, kind)| Channel { buffers: b.buffers, kind }).collect();
    if channels.iter().any(|c| c.buffers.iter().any(|b| b.is_null())) {
        return Err("no buffers".into());
    }
    let outputs = channels.split_off(count);
    for c in &outputs {
        for b in c.buffers {
            (0..frames as usize).for_each(|i| c.kind.write(b, i, 0.0));
        }
    }
    let (mut before, mut after) = (0, 0);
    check("latencies", (v.latencies)(driver, &mut before, &mut after))?;
    controls.volume(0.0);
    controls.settings.lock().unwrap().1 = true;
    session.engine = Box::into_raw(Box::new(Engine {
        driver,
        controls,
        inputs: channels,
        outputs,
        frames: frames as usize,
        chain: None,
        old: None,
        fade: 0,
        fade_len: (rate / 100.0) as usize,
        volume: 0.0,
        smooth: 1.0 - (-1.0 / (0.01 * rate as f32)).exp(),
        ready: (v.output_ready)(driver) == OK,
        swap: session.swap.clone(),
    }));
    renew(&session.swap, controls, rate);
    ENGINE.store(session.engine, Ordering::Release);
    check("start", (v.start)(driver))?;
    Ok((session, Opened { rate, frames, ms: (before + after) as f64 * 1000.0 / rate }))
}

/// The driver made for a sound card: the one whose name shares the most words with the device's.
pub fn pick<'a>(device: &str, drivers: &'a [(String, String)]) -> Option<&'a (String, String)> {
    let words = |s: &str| s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && !["audio", "asio"].contains(w)).map(String::from).collect::<Vec<_>>();
    let device = words(device);
    let score = |d: &(String, String)| {
        let name = words(&d.0);
        // Virtual devices need their own program, and a maker's name has to match, not only "USB".
        if name.iter().any(|w| w == "virtual") || !device.contains(name.first()?) {
            return None;
        }
        Some(name.iter().filter(|w| device.contains(w)).count())
    };
    drivers.iter().filter_map(|d| Some((score(d)?, d))).max_by_key(|(s, _)| *s).map(|(_, d)| d)
}

/// "Analogue 3 + 4" is the pair that starts at channel 2, counted from 0.
pub fn first_channel(endpoint: &str) -> i32 {
    let numbers: Vec<i32> = endpoint.split(|c: char| !c.is_ascii_digit()).filter_map(|n| n.parse().ok()).collect();
    match numbers[..] {
        [a, b] if a >= 1 && b == a + 1 => a - 1,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_survive_every_format() {
        for kind in [Kind::Int16, Kind::Int24, Kind::Int32, Kind::Float32] {
            let mut buffer = [0u32; 8];
            for (i, x) in [0.0, 0.5, -0.5, 0.999, -1.0, 2.0].into_iter().enumerate() {
                // SAFETY: 32 bytes hold 6 samples of at most 4.
                let back = unsafe {
                    kind.write(buffer.as_mut_ptr() as _, i, x);
                    kind.read(buffer.as_ptr() as _, i)
                };
                assert!((back - x.clamp(-1.0, 1.0)).abs() < 1e-4, "{kind:?} {x} {back}");
            }
        }
    }

    #[test]
    fn a_small_buffer_the_driver_takes() {
        assert_eq!([32, 128, 256].map(|n| fitting(n, 16, 1024, 16)), [32, 128, 256]);
        assert_eq!(fitting(256, 16, 192, 16), 192);
        assert_eq!(fitting(quick(48000.0), 16, 1024, 16), 64);
        assert_eq!(fitting(quick(96000.0), 64, 2048, -1), 128);
        assert_eq!(fitting(64, 256, 256, 0), 256);
        assert_eq!(fitting(quick(44100.0), 100, 1000, 7), 100);
        assert_eq!(fitting(64, 0, 512, -1), 1); // nonsense from the driver must not hang
    }

    #[test]
    fn the_driver_that_belongs_to_the_device() {
        let drivers = ["Ableton Move", "Focusrite Thunderbolt ASIO", "Focusrite USB ASIO", "Realtek ASIO", "Voicemeeter Virtual ASIO"].map(|n| (n.to_string(), String::new()));
        let name = |d| pick(d, &drivers).map(|d| d.0.as_str());
        assert_eq!(name("Focusrite USB Audio"), Some("Focusrite USB ASIO"));
        assert_eq!(name("Realtek(R) Audio"), Some("Realtek ASIO"));
        assert_eq!(name("VB-Audio Voicemeeter VAIO"), None);
        assert_eq!(name("USB Audio Device"), None);
        assert_eq!((first_channel("Analogue 1 + 2"), first_channel("Analogue 3 + 4"), first_channel("Mikrofon 2")), (0, 2, 0));
    }
}
