//! How loud the voice is at each effect, shared between the plug-in inside the Windows audio engine
//! and the app's window. Both map the same small file; the plug-in only writes to memory.
//! The other way the app tells the settings while a knob is being turned: Equalizer APO hears of them
//! only through its file, and then starts all effects anew.

use std::{
    ffi::c_void,
    fs::{File, OpenOptions},
    io,
    os::windows::io::AsRawHandle,
    path::{Path, PathBuf},
    ptr::null,
    sync::atomic::{fence, AtomicU32, Ordering::{Acquire, Relaxed, Release}},
};

#[link(name = "kernel32")]
extern "system" {
    fn CreateFileMappingW(file: *mut c_void, security: *const c_void, protect: u32, high: u32, low: u32, name: *const u16) -> *mut c_void;
    fn MapViewOfFile(map: *mut c_void, access: u32, high: u32, low: u32, size: usize) -> *mut c_void;
    fn UnmapViewOfFile(at: *const c_void) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
    fn GetModuleHandleExW(flags: u32, at: *const c_void, module: *mut *mut c_void) -> i32;
    fn GetModuleFileNameW(module: *mut c_void, name: *mut u16, size: u32) -> u32;
}

/// Another name whenever `Shared` changes: an older plug-in may still have the old one open.
pub const FILE: &str = "javelin-mic-levels-6.bin";
/// As many effects as the window lets you add for one input (MOST in ui/mic.js).
pub const LIST: usize = 16;
pub const STAGES: usize = 2 * LIST;
const WORDS: usize = 2048; // of four letters: more than the longest settings

/// The highest samples since the window last looked, as bits of an f32. Those of numbers that are
/// not negative sort like the numbers.
#[repr(C)]
struct Shared {
    beat: AtomicU32,
    late: [AtomicU32; 2],
    notes: [AtomicU32; 2],
    ends: [[AtomicU32; 2]; 2],
    stages: [[AtomicU32; 2]; STAGES],
    /// Goes up by two with every new text, and is odd while that is being written.
    told: AtomicU32,
    length: AtomicU32,
    text: [AtomicU32; WORDS],
}
const SIZE: usize = size_of::<Shared>();

/// Before and after: all the effects of each voice, then each effect. How many ms each voice is late, and the notes the tuners hear in Hz.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Tops {
    pub late: [f32; 2],
    pub notes: [f32; 2],
    pub ends: [[f32; 2]; 2],
    pub stages: [[f32; 2]; STAGES],
}

pub struct Levels(*const Shared);
// SAFETY: it only holds atomics, and the memory stays mapped as long as this lives.
unsafe impl Send for Levels {}

impl Levels {
    pub fn open(path: &Path) -> io::Result<Self> {
        let file = OpenOptions::new().read(true).write(true).open(path)?;
        if file.metadata()?.len() != SIZE as u64 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        // SAFETY: the file is as long as what is mapped; the mapping outlives its handles.
        unsafe {
            let map = CreateFileMappingW(file.as_raw_handle(), null(), 4, 0, SIZE as u32, null());
            if map.is_null() {
                return Err(io::Error::last_os_error());
            }
            let at = MapViewOfFile(map, 6, 0, 0, SIZE);
            let error = io::Error::last_os_error();
            CloseHandle(map);
            if at.is_null() { Err(error) } else { Ok(Self(at as *const Shared)) }
        }
    }
    /// The app makes the file; the plug-in finds it there.
    pub fn create(path: &Path) -> io::Result<Self> {
        if std::fs::metadata(path).map(|m| m.len()).ok() != Some(SIZE as u64) {
            File::create(path)?.set_len(SIZE as u64)?;
        }
        Self::open(path)
    }
    /// The file next to the DLL this code is in.
    pub fn beside_this_dll() -> Option<Self> {
        let mut name = [0u16; 1024];
        // SAFETY: asks for the module that holds this static, without keeping it loaded.
        let len = unsafe {
            let mut module = std::ptr::null_mut();
            if GetModuleHandleExW(4 | 2, FILE.as_ptr() as *const c_void, &mut module) == 0 {
                return None;
            }
            GetModuleFileNameW(module, name.as_mut_ptr(), 1024) as usize
        };
        let dll = PathBuf::from(String::from_utf16(name.get(..len)?).ok()?);
        Self::open(&dll.with_file_name(FILE)).ok()
    }
    fn shared(&self) -> &Shared {
        // SAFETY: mapped until drop, zeroed or written by this same code, and all of it is atomic.
        unsafe { &*self.0 }
    }
    /// Never waits, so it can be called where the sound is made.
    pub fn add(&self, tops: &Tops) {
        let s = self.shared();
        let top = |to: &AtomicU32, x: f32| {
            if x.is_finite() {
                to.fetch_max(x.max(0.0).to_bits(), Relaxed);
            }
        };
        s.ends.iter().flatten().zip(tops.ends.iter().flatten()).for_each(|(to, x)| top(to, *x));
        s.stages.iter().flatten().zip(tops.stages.iter().flatten()).for_each(|(to, x)| top(to, *x));
        s.late.iter().zip(tops.late).chain(s.notes.iter().zip(tops.notes)).for_each(|(to, hz)| to.store(hz.to_bits(), Relaxed));
        s.beat.fetch_add(1, Relaxed);
    }
    /// Tells the plug-in other settings. For one writer at a time.
    pub fn tell(&self, settings: &str) {
        let s = self.shared();
        let bytes = settings.as_bytes();
        if bytes.len() > WORDS * 4 {
            return; // these come with the file
        }
        let words = bytes.chunks(4).map(|c| u32::from_le_bytes(std::array::from_fn(|i| c.get(i).copied().unwrap_or(0))));
        let told = s.told.load(Relaxed) & !1; // odd when the app ended in the middle of it
        s.told.store(told | 1, Relaxed);
        fence(Release);
        s.length.store(bytes.len() as u32, Relaxed);
        words.zip(&s.text).for_each(|(a, b)| b.store(a, Relaxed));
        s.told.store(told.wrapping_add(2), Release);
    }
    /// The number of the settings told last.
    pub fn told(&self) -> u32 {
        self.shared().told.load(Relaxed)
    }
    /// The settings, when there are others than those with the number `seen`. Never waits.
    pub fn news(&self, seen: &mut u32) -> Option<String> {
        let s = self.shared();
        let told = s.told.load(Acquire);
        if told == *seen || told & 1 == 1 {
            return None;
        }
        let length = (s.length.load(Relaxed) as usize).min(WORDS * 4);
        let mut bytes: Vec<u8> = s.text[..length.div_ceil(4)].iter().flat_map(|w| w.load(Relaxed).to_le_bytes()).collect();
        fence(Acquire);
        if s.told.load(Relaxed) != told {
            return None; // newer ones are on their way
        }
        *seen = told;
        bytes.truncate(length);
        String::from_utf8(bytes).ok()
    }
    /// What came in since the last time, and a number that moves while the plug-in runs.
    pub fn take(&self) -> (u32, Tops) {
        let s = self.shared();
        let get = |from: &AtomicU32| Some(f32::from_bits(from.swap(0, Relaxed))).filter(|x| x.is_finite()).unwrap_or(0.0);
        let now = |from: &AtomicU32| Some(f32::from_bits(from.load(Relaxed))).filter(|x| x.is_finite()).unwrap_or(0.0);
        let pair = |from: &[AtomicU32; 2]| [get(&from[0]), get(&from[1])];
        let tops = Tops { late: [now(&s.late[0]), now(&s.late[1])], notes: [now(&s.notes[0]), now(&s.notes[1])], ends: [pair(&s.ends[0]), pair(&s.ends[1])], stages: std::array::from_fn(|i| pair(&s.stages[i])) };
        (s.beat.load(Relaxed), tops)
    }
}
impl Drop for Levels {
    fn drop(&mut self) {
        // SAFETY: mapped in `open`.
        unsafe { UnmapViewOfFile(self.0 as *const c_void) };
    }
}
