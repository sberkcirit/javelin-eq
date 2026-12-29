//! Updates from the project's GitHub releases: size and SHA-256 are checked before the installer runs.

use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::Path,
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager};

type Result<T> = std::result::Result<T, String>;

const REPOSITORY: &str = "sberkcirit/javelin-eq";
const MAX_DOWNLOAD: u64 = 200 * 1024 * 1024;
const MAX_MANIFEST: u64 = 32 * 1024;
const HOSTS: [&str; 3] =
    ["release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com"];
const INVALID: &str = "Güncelleme bilgisi geçersiz.";
const NOT_DOWNLOADED: &str = "Güncelleme indirilemedi. Bağlantını kontrol edip tekrar dene.";

#[derive(Clone, Debug, PartialEq)]
struct Release {
    version: String,
    size: u64,
    digest: String,
}

impl Release {
    fn file(&self) -> String {
        format!("Javelin-EQ-{}-Windows-x64.exe", self.version)
    }
    fn url(&self) -> String {
        format!("https://github.com/{REPOSITORY}/releases/download/v{}/{}", self.version, self.file())
    }
}

fn version(text: &str) -> Option<[u32; 3]> {
    let parts: Vec<&str> = text.split('.').collect();
    let valid = |p: &&str| (1..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit());
    if parts.len() != 3 || !parts.iter().all(valid) {
        return None;
    }
    Some([parts[0].parse().ok()?, parts[1].parse().ok()?, parts[2].parse().ok()?])
}

/// Reads the manifest written by tools/package.mjs. None means there is nothing newer.
fn newer(manifest: &Value, current: &str) -> Result<Option<Release>> {
    let name = manifest["version"].as_str().ok_or(INVALID)?;
    let number = version(name).ok_or(INVALID)?;
    if manifest["schema"] != 1 {
        return Err(INVALID.into());
    }
    if number <= version(current).ok_or(INVALID)? {
        return Ok(None);
    }
    let size = manifest["size"].as_u64().filter(|s| (1..=MAX_DOWNLOAD).contains(s)).ok_or(INVALID)?;
    let digest = manifest["sha256"]
        .as_str()
        .filter(|d| d.len() == 64 && d.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(INVALID)?
        .to_ascii_lowercase();
    Ok(Some(Release { version: name.into(), size, digest }))
}

fn client(seconds: u64) -> Result<reqwest::blocking::Client> {
    let redirects = reqwest::redirect::Policy::custom(|attempt| {
        let url = attempt.url();
        // The latest-release link first redirects to its tag in the same repository.
        let own = url.host_str() == Some("github.com")
            && url.path().starts_with(&format!("/{REPOSITORY}/releases/download/v"));
        let known = own || url.host_str().is_some_and(|h| HOSTS.contains(&h));
        if attempt.previous().len() < 4 && url.scheme() == "https" && known {
            attempt.follow()
        } else {
            attempt.error("unexpected address")
        }
    });
    reqwest::blocking::Client::builder()
        .user_agent("Javelin-EQ-Updater")
        .https_only(true)
        .redirect(redirects)
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(|_| NOT_DOWNLOADED.into())
}

fn latest(current: &str) -> Result<Option<Release>> {
    let failed = |_| "Güncellemeler denetlenemedi. Bağlantını kontrol edip tekrar dene.";
    let url = format!("https://github.com/{REPOSITORY}/releases/latest/download/update.json");
    let response = client(15)?.get(url).send().map_err(failed)?;
    if !response.status().is_success() {
        return Err(format!("Güncelleme bilgisi alınamadı: HTTP {}", response.status().as_u16()));
    }
    let mut data = vec![];
    response.take(MAX_MANIFEST).read_to_end(&mut data).map_err(|_| INVALID)?;
    newer(&serde_json::from_slice(&data).map_err(|_| INVALID)?, current)
}

fn verify(input: &mut impl Read, out: &mut impl Write, release: &Release) -> Result<()> {
    let (mut hash, mut total) = (Sha256::new(), 0u64);
    let mut buffer = vec![0; 64 * 1024];
    loop {
        let read = input.read(&mut buffer).map_err(|_| NOT_DOWNLOADED)?;
        if read == 0 {
            break;
        }
        total += read as u64;
        if total > release.size {
            break;
        }
        hash.update(&buffer[..read]);
        out.write_all(&buffer[..read]).map_err(|e| format!("Güncelleme kaydedilemedi: {e}"))?;
    }
    let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if total != release.size || digest != release.digest {
        return Err("İndirilen güncelleme doğrulanamadı, kurulmadı.".into());
    }
    Ok(())
}

fn download(release: &Release, file: &Path) -> Result<()> {
    let mut response =
        client(600)?.get(release.url()).send().and_then(|r| r.error_for_status()).map_err(|_| NOT_DOWNLOADED)?;
    let mut out = File::create(file).map_err(|e| format!("Güncelleme kaydedilemedi: {e}"))?;
    let result = verify(&mut response, &mut out, release);
    drop(out);
    if result.is_err() {
        let _ = fs::remove_file(file);
    }
    result
}

/// The newer release found by the last check, and a lock so that only one download runs.
#[derive(Default)]
pub struct Updater {
    found: Mutex<Option<Release>>,
    installing: Mutex<()>,
}

/// The version of a newer release, if there is one.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>> {
    blocking(move || {
        let found = latest(&app.package_info().version.to_string())?;
        let name = found.as_ref().map(|r| r.version.clone());
        *app.state::<Updater>().found.lock().unwrap() = found;
        Ok(name)
    })
    .await
}

/// Downloads and checks the installer, starts it without a window and quits. It opens the new version when done.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<()> {
    blocking(move || {
        let updater = app.state::<Updater>();
        let Ok(_guard) = updater.installing.try_lock() else { return Ok(()) };
        let release = updater.found.lock().unwrap().clone().ok_or(INVALID)?;
        let folder = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("updates");
        let _ = fs::remove_dir_all(&folder); // earlier installers
        fs::create_dir_all(&folder).map_err(|e| format!("Güncelleme kaydedilemedi: {e}"))?;
        let file = folder.join(release.file());
        download(&release, &file)?;
        std::process::Command::new(&file)
            .args(["/S", "/R", "/UPDATE"])
            .spawn()
            .map_err(|e| format!("Kurulum başlatılamadı: {e}"))?;
        app.exit(0);
        Ok(())
    })
    .await
}

async fn blocking<T: Send + 'static>(run: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(run).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_only_newer_valid_manifests() {
        let manifest = |v: &str, d: &str| json!({ "schema": 1, "version": v, "size": 3, "sha256": d });
        let good = "A".repeat(64);
        let found = newer(&manifest("0.10.0", &good), "0.9.0").unwrap().unwrap();
        assert!(found.url().ends_with("/javelin-eq/releases/download/v0.10.0/Javelin-EQ-0.10.0-Windows-x64.exe"));
        assert_eq!(newer(&manifest("0.9.0", &good), "0.10.0"), Ok(None));
        assert_eq!(newer(&manifest("0.9.0", &good), "0.9.0"), Ok(None));
        for bad in [
            manifest("0.10.0", "zz"),
            manifest("../1", &good),
            json!({ "schema": 2, "version": "1.0.0" }),
            json!({ "schema": 1, "version": "1.0.0", "size": MAX_DOWNLOAD + 1, "sha256": good }),
            json!(null),
        ] {
            assert!(newer(&bad, "0.1.0").is_err());
        }
    }

    #[test]
    fn rejects_changed_packages() {
        let digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let r = Release { version: "1.0.0".into(), size: 3, digest: digest.into() };
        assert!(verify(&mut &b"abc"[..], &mut vec![], &r).is_ok());
        for bad in [&b"abd"[..], b"ab", b"abcd"] {
            assert!(verify(&mut &bad[..], &mut vec![], &r).is_err());
        }
    }

    /// Downloads and checks the published installer without starting it.
    #[test]
    #[ignore = "needs the public release and internet access"]
    fn published_release() {
        let release = latest("0.0.1").unwrap().unwrap();
        let file = std::env::temp_dir().join(format!("{}-{}", std::process::id(), release.file()));
        let result = download(&release, &file);
        let _ = fs::remove_file(&file);
        result.unwrap();
    }
}
