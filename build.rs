use std::{env, path::PathBuf, process::Command};

fn main() {
    // The microphone plug-in is a program of its own that src/mic.rs carries inside the app.
    println!("cargo:rerun-if-changed=mic/src");
    println!("cargo:rerun-if-changed=mic/Cargo.toml");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    // It must not need the C runtime's DLLs: the audio engine does not look for them next to it.
    let mut flags = env::var("CARGO_ENCODED_RUSTFLAGS").unwrap_or_default();
    if !flags.is_empty() {
        flags.push('\x1f');
    }
    flags.push_str("-Ctarget-feature=+crt-static");
    let built = Command::new(env::var("CARGO").unwrap())
        .args(["build", "--release", "--manifest-path", "mic/Cargo.toml", "--target-dir"])
        .arg(out.join("mic"))
        .env("CARGO_ENCODED_RUSTFLAGS", flags)
        .status()
        .expect("cargo runs");
    assert!(built.success(), "the microphone plug-in did not build");
    std::fs::copy(out.join("mic/release/javelin_mic.dll"), out.join("javelin_mic.dll")).unwrap();

    tauri_build::build()
}
