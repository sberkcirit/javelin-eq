//! Loads the finished DLL and calls it the way Equalizer APO does.
use std::{ffi::*, ptr::null_mut};

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryW(path: *const u16) -> *mut c_void;
    fn GetProcAddress(module: *mut c_void, name: *const c_char) -> *mut c_void;
    fn FreeLibrary(module: *mut c_void) -> i32;
}
type Dispatch = unsafe extern "C" fn(*mut u8, i32, i32, isize, *mut c_void, f32) -> isize;
type Process = unsafe extern "C" fn(*mut u8, *mut *mut f32, *mut *mut f32, i32);
unsafe extern "C" fn mono(_: *mut u8, op: i32, index: i32, _: isize, _: *mut c_void, _: f32) -> isize {
    (op == 4 && index >= 1) as isize // the second channel is not connected
}

#[test]
fn works_through_the_plugin_interface() {
    // `cargo test` does not renew the DLL, so an old one could pass here.
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let built = std::process::Command::new(env!("CARGO")).current_dir(root).args(["build", "--release", "--target-dir", "target/host"]).status().unwrap();
    assert!(built.success());
    let dll = root.join("target/host/release/javelin_mic.dll");
    let path: Vec<u16> = dll.to_str().unwrap().encode_utf16().chain([0]).collect();
    let shared = javelin_mic::levels::Levels::create(&dll.with_file_name(javelin_mic::levels::FILE)).unwrap();
    let mut beat = shared.take().0;
    for settings in ["comp -30 4 0", "delay nan", "\u{1F600} \0 x", ""] {
        unsafe {
            let module = LoadLibraryW(path.as_ptr());
            assert!(!module.is_null(), "{dll:?}: {}", std::io::Error::last_os_error());
            let main: unsafe extern "C" fn(*const c_void) -> *mut u8 = std::mem::transmute(GetProcAddress(module, c"VSTPluginMain".as_ptr()));
            let e = main(mono as *const c_void);
            // Where the x64 interface has them.
            let int = |at: usize| *(e.add(at) as *const i32);
            assert_eq!((int(0), int(48), int(52)), (i32::from_be_bytes(*b"VstP"), 2, 2));
            assert_eq!(int(56) & 0x30, 0x30);
            let call: Dispatch = *(e.add(8) as *const Dispatch);
            let process: Process = *(e.add(120) as *const Process);
            let op = |op, value, ptr, opt| call(e, op, 0, value, ptr, opt);
            op(0, 0, null_mut(), 0.0);
            op(10, 0, null_mut(), 48000.0);
            op(11, 480, null_mut(), 0.0);
            let mut buf = settings.as_bytes().to_vec();
            op(24, buf.len() as isize, buf.as_mut_ptr() as *mut c_void, 0.0);
            op(12, 1, null_mut(), 0.0);
            op(71, 0, null_mut(), 0.0);
            let (mut a, mut b, mut c) = (vec![0.0f32; 480], vec![0.0f32; 480], vec![0.0f32; 480]);
            let mut top = 0f32;
            for block in 0..100 {
                for (i, v) in a.iter_mut().enumerate() {
                    *v = 0.316 * ((block * 480 + i) as f32 * 0.0654).sin(); // 500 Hz at -10 dB
                }
                let mut input = [a.as_mut_ptr(), b.as_mut_ptr()];
                let mut output = [a.as_mut_ptr(), c.as_mut_ptr()]; // in place
                process(e, input.as_mut_ptr(), output.as_mut_ptr(), 480);
                top = if block > 80 { a.iter().fold(top, |m, v| m.max(v.abs())) } else { 0.0 };
            }
            let db = 20.0 * top.log10();
            let want = if settings.starts_with("comp") { -25.0 } else { -10.0 };
            assert!((db - want).abs() < 1.2, "{settings:?}: {db}");
            let (now, tops) = shared.take();
            assert_eq!(now, beat.wrapping_add(100));
            assert!((1.4..1.7).contains(&tops.late[0]), "{tops:?}");
            assert!((tops.ends[0][0] - 0.316).abs() < 0.01 && tops.ends[0][1] > 0.0, "{tops:?}");
            if settings.starts_with("comp") {
                assert!((tops.stages[0][0] - 0.316).abs() < 0.01 && tops.stages[1] == [0.0; 2], "{tops:?}");
            }
            // Other settings from the window are heard without a new start, in between and at the end.
            let mut play = |blocks: i32| {
                let mut top = 0f32;
                for block in 0..blocks {
                    a.iter_mut().enumerate().for_each(|(i, v)| *v = 0.316 * ((block * 480 + i as i32) as f32 * 0.0654).sin());
                    let mut input = [a.as_mut_ptr(), b.as_mut_ptr()];
                    let mut output = [a.as_mut_ptr(), c.as_mut_ptr()];
                    process(e, input.as_mut_ptr(), output.as_mut_ptr(), 480);
                    top = if block + 5 > blocks { a.iter().fold(top, |m, v| m.max(v.abs())) } else { 0.0 };
                }
                20.0 * top.log10()
            };
            for want in [-16.0, -22.0, -16.0] {
                shared.tell(&format!("vol {}", want + 10.0));
                let db = play(20);
                assert!((db - want).abs() < 0.3, "told {want}: {db}");
            }
            beat = shared.take().0;
            op(72, 0, null_mut(), 0.0);
            op(12, 0, null_mut(), 0.0);
            op(1, 0, null_mut(), 0.0);
            FreeLibrary(module);
        }
    }
}

#[test]
fn settings_arrive_whole() {
    use javelin_mic::levels::Levels;
    let path = std::env::temp_dir().join(format!("javelin-told-{}.bin", std::process::id()));
    let (app, plugin) = (Levels::create(&path).unwrap(), Levels::open(&path).unwrap());
    let mut seen = plugin.told();
    assert_eq!(plugin.news(&mut seen), None);
    app.tell("gate -50\ncomp");
    assert_eq!(plugin.news(&mut seen).as_deref(), Some("gate -50\ncomp"));
    assert_eq!(plugin.news(&mut seen), None); // once is enough
    app.tell(&"x".repeat(9000)); // too long: left to the file
    assert_eq!(plugin.news(&mut seen), None);
    std::thread::scope(|s| {
        s.spawn(move || (0..20000).for_each(|i| app.tell(&["a", "b", "c"][i % 3].repeat(1 + i % 5000))));
        for _ in 0..20000 {
            if let Some(text) = plugin.news(&mut seen) {
                assert!(text.bytes().all(|b| b == text.as_bytes()[0]), "a mixture");
            }
        }
    });
    drop(plugin);
    std::fs::remove_file(path).unwrap();
}
