//! The plug-in interface Equalizer APO speaks (the VST 2 binary layout), reduced to what it calls.
//! The settings arrive as text in the "chunk", see `chain::Chain::new`.

pub mod chain;
pub mod dsp;
pub mod guitar;
pub mod levels;
pub mod pitch;

use chain::Chain;
use levels::Levels;
use std::{
    ffi::{c_char, c_void},
    panic::{catch_unwind, AssertUnwindSafe},
    ptr::null_mut,
    slice,
};

type Host = unsafe extern "C" fn(*mut Effect, i32, i32, isize, *mut c_void, f32) -> isize;
type Process = unsafe extern "C" fn(*mut Effect, *mut *mut f32, *mut *mut f32, i32);

#[repr(C)]
pub struct Effect {
    magic: i32,
    dispatcher: unsafe extern "C" fn(*mut Effect, i32, i32, isize, *mut c_void, f32) -> isize,
    process: Process,
    set_parameter: unsafe extern "C" fn(*mut Effect, i32, f32),
    get_parameter: unsafe extern "C" fn(*mut Effect, i32) -> f32,
    programs: i32,
    params: i32,
    inputs: i32,
    outputs: i32,
    flags: i32,
    reserved: [isize; 2],
    delay: i32,
    qualities: [i32; 2],
    ratio: f32,
    object: *mut c_void,
    user: *mut c_void,
    id: i32,
    version: i32,
    process_replacing: Process,
    process_double: *mut c_void,
    future: [u8; 56],
}

const MAGIC: i32 = i32::from_be_bytes(*b"VstP");
const CAN_REPLACE: i32 = 1 << 4;
const USES_CHUNKS: i32 = 1 << 5;
const HOST_PIN_CONNECTED: i32 = 4;

struct Plugin {
    host: Host,
    rate: f32,
    settings: Vec<u8>,
    chain: Option<Chain>,
    levels: Option<Levels>,
    stereo: bool,
    /// The number of the last settings from the app's window, and the chain before those with how much of it is left.
    seen: u32,
    old: Option<(Chain, f32)>,
}

unsafe fn plugin<'a>(e: *mut Effect) -> &'a mut Plugin {
    &mut *((*e).object as *mut Plugin)
}

unsafe extern "C" fn dispatcher(e: *mut Effect, op: i32, _index: i32, value: isize, ptr: *mut c_void, opt: f32) -> isize {
    let run = AssertUnwindSafe(|| {
        let p = plugin(e);
        match op {
            1 => {
                drop(Box::from_raw((*e).object as *mut Plugin));
                drop(Box::from_raw(e));
            }
            0 => p.levels = Levels::beside_this_dll(),
            10 => p.rate = opt,
            // On and off. What needs memory happens here; while sound is running only for a moment when a knob is turned.
            12 => {
                (p.chain, p.old) = (None, None);
                if value != 0 {
                    p.stereo = (p.host)(e, HOST_PIN_CONNECTED, 1, 0, null_mut(), 0.0) == 0;
                    p.chain = Some(Chain::new(&String::from_utf8_lossy(&p.settings), p.rate, p.stereo));
                    p.seen = p.levels.as_ref().map_or(0, Levels::told); // those before came with the file
                }
            }
            23 if !ptr.is_null() => {
                *(ptr as *mut *const u8) = p.settings.as_ptr();
                return p.settings.len() as isize;
            }
            24 if !ptr.is_null() && (0..1 << 16).contains(&value) => {
                p.settings = slice::from_raw_parts(ptr as *const u8, value as usize).to_vec();
                return 1;
            }
            8 if !ptr.is_null() => *(ptr as *mut c_char) = 0,
            45 | 47 | 48 if !ptr.is_null() => {
                let name = b"Javelin Mic\0";
                std::ptr::copy_nonoverlapping(name.as_ptr(), ptr as *mut u8, name.len());
                return 1;
            }
            58 => return 2400,
            _ => {}
        }
        0
    });
    catch_unwind(run).unwrap_or(0)
}

unsafe extern "C" fn process(e: *mut Effect, input: *mut *mut f32, output: *mut *mut f32, frames: i32) {
    let (i, o) = ([*input, *input.add(1)], [*output, *output.add(1)]);
    let n = frames.max(0) as usize;
    let p = plugin(e);
    let run = AssertUnwindSafe(|| {
        let Some(chain) = &mut p.chain else { return false };
        let _fast = dsp::NoDenormals::new();
        if p.old.is_none() {
            if let Some(settings) = p.levels.as_ref().and_then(|l| l.news(&mut p.seen)) {
                let mut new = Chain::new(&settings, p.rate, p.stereo);
                new.keep(chain);
                p.old = Some((std::mem::replace(chain, new), 1.0));
            }
        }
        let step = 100.0 / p.rate.max(8000.0); // from one to the other in 10 ms
        for k in 0..n {
            let (left, right) = (*i[0].add(k), *i[1].add(k));
            let mut y = chain.run(left, right);
            if let Some((old, much)) = &mut p.old {
                y += (old.run(left, right) - y) * *much;
                *much -= step;
                if *much <= 0.0 {
                    p.old = None;
                }
            }
            *o[0].add(k) = y;
            *o[1].add(k) = y;
        }
        let mut tops = std::mem::take(&mut chain.tops);
        (tops.late, tops.notes) = (chain.late(), chain.notes());
        if let Some(levels) = &p.levels {
            levels.add(&tops);
        }
        true
    });
    // Without a chain, or after a bug in one, the voice passes through untouched.
    if !catch_unwind(run).unwrap_or(false) {
        (p.chain, p.old) = (None, None);
        for c in 0..2 {
            std::ptr::copy(i[c], o[c], n);
        }
    }
}

unsafe extern "C" fn set_parameter(_: *mut Effect, _: i32, _: f32) {}
unsafe extern "C" fn get_parameter(_: *mut Effect, _: i32) -> f32 {
    0.0
}

/// # Safety
/// Called by the host with its own callback.
#[no_mangle]
pub unsafe extern "C" fn VSTPluginMain(host: Host) -> *mut Effect {
    let plugin = Box::new(Plugin { host, rate: 48000.0, settings: vec![], chain: None, levels: None, stereo: false, seen: 0, old: None });
    Box::into_raw(Box::new(Effect {
        magic: MAGIC,
        dispatcher,
        process,
        set_parameter,
        get_parameter,
        programs: 0,
        params: 0,
        inputs: 2,
        outputs: 2,
        flags: CAN_REPLACE | USES_CHUNKS,
        reserved: [0; 2],
        delay: 0,
        qualities: [0; 2],
        ratio: 1.0,
        object: Box::into_raw(plugin) as *mut c_void,
        user: null_mut(),
        id: i32::from_be_bytes(*b"JvMc"),
        version: 1,
        process_replacing: process,
        process_double: null_mut(),
        future: [0; 56],
    }))
}
