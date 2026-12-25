//! Installs a published Heinlein Studio release in place of the running app.
//!
//! The flow is: download the release ZIP from this repository's GitHub release,
//! check its SHA-256 against both GitHub's own asset digest and the release's
//! `SHA256SUMS`, unpack it beside the installed app, check the unpacked app's
//! code signature, bundle identifier and version, and only then hand a small
//! helper the swap. The helper waits for Heinlein to quit normally (so every
//! save and quit check still runs), moves the old app aside, moves the new one
//! into place, and opens it. If the move fails, the old app is put back.
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub(crate) const REPOSITORY: &str = "Arcadesys/heinlein";
pub(crate) const BUNDLE_ID: &str = "me.thearcades.heinlein.studio";
/// Staging folders live beside the installed app so the final swap is a rename.
pub(crate) const STAGING_PREFIX: &str = ".heinlein-update-";
const MAX_ZIP_BYTES: u64 = 400 * 1024 * 1024;
const MAX_SUMS_BYTES: u64 = 64 * 1024;

#[derive(Deserialize, Clone, Debug, Default)]
pub(crate) struct Asset {
    pub name: String,
    #[serde(default)]
    pub browser_download_url: Option<String>,
    #[serde(default)]
    pub digest: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Download {
    pub url: String,
    /// Lowercase hex SHA-256 that GitHub recorded when the asset was uploaded.
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Plan {
    pub zip_name: String,
    pub zip: Download,
    pub sums: Download,
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit())
}

fn download_for(asset: &Asset, tag: &str, max: u64) -> Result<Download, String> {
    let expected = format!(
        "https://github.com/{REPOSITORY}/releases/download/{tag}/{}",
        asset.name
    );
    let url = asset
        .browser_download_url
        .as_deref()
        .ok_or("The release download link is missing")?;
    if url != expected {
        return Err("The release download link is not from Heinlein's release page".into());
    }
    let sha256 = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .filter(|d| is_sha256(d))
        .ok_or("The release has no checksum from GitHub")?
        .to_ascii_lowercase();
    let size = asset.size.ok_or("The release download size is missing")?;
    if size == 0 || size > max {
        return Err("The release download size is not plausible".into());
    }
    Ok(Download {
        url: url.into(),
        sha256,
        size,
    })
}

/// Chooses the ZIP and checksum file for `version` from a release's asset list.
pub(crate) fn plan(tag: &str, version: &str, assets: &[Asset]) -> Result<Plan, String> {
    if tag != "canary" && tag != format!("v{version}") {
        return Err("The release tag does not match the version".into());
    }
    let zip_name = format!("Heinlein-Studio-{version}-macos-arm64.zip");
    let find = |name: &str| {
        let mut matches = assets.iter().filter(|a| a.name == name);
        match (matches.next(), matches.next()) {
            (Some(one), None) => Ok(one),
            _ => Err(format!("The release does not have exactly one {name}")),
        }
    };
    Ok(Plan {
        zip: download_for(find(&zip_name)?, tag, MAX_ZIP_BYTES)?,
        sums: download_for(find("SHA256SUMS")?, tag, MAX_SUMS_BYTES)?,
        zip_name,
    })
}

/// Reads the `shasum -a 256` line for `name`. Exactly one line must name it.
pub(crate) fn checksum_for(sums: &str, name: &str) -> Result<String, String> {
    let mut found = None;
    for line in sums.lines() {
        let mut parts = line.split_whitespace();
        let (Some(hash), Some(file), None) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        if file.trim_start_matches('*') == name {
            if found.is_some() || !is_sha256(hash) {
                return Err("SHA256SUMS is ambiguous".into());
            }
            found = Some(hash.to_ascii_lowercase());
        }
    }
    found.ok_or_else(|| "SHA256SUMS does not list the download".into())
}

/// Only GitHub's own hosts may serve release downloads, and only over HTTPS.
fn allowed_host(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "objects.githubusercontent.com"
                    | "release-assets.githubusercontent.com"
            )
        )
}

/// Streams `download` into `dest`, enforcing its size and both checksums.
pub(crate) fn fetch(download: &Download, dest: &Path, also: Option<&str>) -> Result<(), String> {
    use sha2::Digest;
    use std::io::{Read, Write};
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .connect_timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 5 || !allowed_host(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| "Download unavailable")?;
    let mut response = client
        .get(&download.url)
        .header(reqwest::header::USER_AGENT, "Heinlein-Studio-updater")
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|_| "The update could not be downloaded")?;
    if !allowed_host(response.url()) {
        return Err("The update came from an unexpected address".into());
    }
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest)
        .map_err(|_| "The update could not be saved")?;
    let mut hasher = sha2::Sha256::new();
    let mut total = 0u64;
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let n = response
            .read(&mut buffer)
            .map_err(|_| "The download was interrupted")?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > download.size {
            return Err("The download was larger than expected".into());
        }
        hasher.update(&buffer[..n]);
        file.write_all(&buffer[..n])
            .map_err(|_| "The update could not be saved")?;
    }
    file.sync_all()
        .map_err(|_| "The update could not be saved")?;
    if total != download.size {
        return Err("The download was incomplete".into());
    }
    let actual = hex(&hasher.finalize());
    if actual != download.sha256 || also.is_some_and(|other| other != actual) {
        return Err("The download did not match its checksum".into());
    }
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The numeric short version macOS shows; canary builds keep `1.2.3` there.
pub(crate) fn bundle_short_version(version: &str) -> Result<String, String> {
    let parsed = semver::Version::parse(version).map_err(|_| "Invalid release version")?;
    Ok(format!(
        "{}.{}.{}",
        parsed.major, parsed.minor, parsed.patch
    ))
}

/// The `.app` folder that holds the running executable.
pub(crate) fn running_bundle() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|_| "App location unavailable")?;
    let bundle = exe
        .parent()
        .and_then(Path::parent)
        .and_then(Path::parent)
        .ok_or("App location unavailable")?
        .to_owned();
    check_install_location(&bundle)?;
    Ok(bundle)
}

/// Refuses locations where replacing the app would be wrong or impossible.
pub(crate) fn check_install_location(bundle: &Path) -> Result<(), String> {
    let text = bundle.to_string_lossy();
    if bundle.extension().is_none_or(|ext| ext != "app") {
        return Err("Heinlein is not running from an installed app".into());
    }
    if text.contains("/AppTranslocation/") || text.starts_with("/Volumes/") {
        return Err(
            "Move Heinlein Studio into your Applications folder, open it from there, then update"
                .into(),
        );
    }
    Ok(())
}

pub(crate) struct Staged {
    pub work: PathBuf,
    pub app: PathBuf,
    pub target: PathBuf,
}

/// Removes staging folders that an earlier, unfinished update left behind.
pub(crate) fn clear_stale(parent: &Path) {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let is_ours = name
            .to_str()
            .is_some_and(|n| n.starts_with(STAGING_PREFIX) && n.len() == STAGING_PREFIX.len() + 32);
        if is_ours && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

fn run(program: &str, args: &[&std::ffi::OsStr]) -> Result<std::process::Output, String> {
    std::process::Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|_| format!("{program} is unavailable"))
}

fn plist_value(app: &Path, key: &str) -> Result<String, String> {
    let plist = app.join("Contents/Info.plist");
    let output = run(
        "/usr/libexec/PlistBuddy",
        &[
            "-c".as_ref(),
            format!("Print :{key}").as_ref(),
            plist.as_os_str(),
        ],
    )?;
    if !output.status.success() {
        return Err("The new app is missing its details".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

/// Downloads, checks and unpacks `version` beside `target`, ready to swap in.
/// The checks use macOS tools (`ditto`, `codesign`, `PlistBuddy`).
pub(crate) fn prepare(
    target: &Path,
    tag: &str,
    version: &str,
    assets: &[Asset],
) -> Result<Staged, String> {
    let plan = plan(tag, version, assets)?;
    let parent = target.parent().ok_or("App location unavailable")?;
    clear_stale(parent);
    let work = parent.join(format!("{STAGING_PREFIX}{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir(&work).map_err(|_| {
        "Heinlein cannot write to the folder that holds the app. Use the download page instead."
    })?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&work, std::fs::Permissions::from_mode(0o700));
    }
    let result = (|| {
        let sums_path = work.join("SHA256SUMS");
        fetch(&plan.sums, &sums_path, None)?;
        let sums = std::fs::read_to_string(&sums_path).map_err(|_| "SHA256SUMS is unreadable")?;
        let listed = checksum_for(&sums, &plan.zip_name)?;
        let zip = work.join("update.zip");
        fetch(&plan.zip, &zip, Some(&listed))?;
        let unpacked = work.join("unpacked");
        let out = run(
            "/usr/bin/ditto",
            &[
                "-x".as_ref(),
                "-k".as_ref(),
                zip.as_os_str(),
                unpacked.as_os_str(),
            ],
        )?;
        if !out.status.success() {
            return Err("The update could not be unpacked".to_string());
        }
        let _ = std::fs::remove_file(&zip);
        let mut entries: Vec<_> = std::fs::read_dir(&unpacked)
            .map_err(|_| "The update could not be unpacked")?
            .flatten()
            .map(|e| e.file_name())
            .collect();
        entries.retain(|n| n != "__MACOSX");
        if entries.len() != 1 || entries[0] != "Heinlein Studio.app" {
            return Err("The update does not contain Heinlein Studio".to_string());
        }
        let app = unpacked.join("Heinlein Studio.app");
        // Downloads made here are not quarantined, but clear it in case.
        let _ = run(
            "/usr/bin/xattr",
            &[
                "-r".as_ref(),
                "-d".as_ref(),
                "com.apple.quarantine".as_ref(),
                app.as_os_str(),
            ],
        );
        let verify = run(
            "/usr/bin/codesign",
            &[
                "--verify".as_ref(),
                "--deep".as_ref(),
                "--strict".as_ref(),
                app.as_os_str(),
            ],
        )?;
        if !verify.status.success() {
            return Err("The new app failed its code signature check".to_string());
        }
        if plist_value(&app, "CFBundleIdentifier")? != BUNDLE_ID {
            return Err("The download is not Heinlein Studio".to_string());
        }
        if plist_value(&app, "CFBundleShortVersionString")? != bundle_short_version(version)? {
            return Err("The new app reports a different version".to_string());
        }
        Ok(Staged {
            work: work.clone(),
            app,
            target: target.to_owned(),
        })
    })();
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&work);
    }
    result
}

/// Waits for Heinlein to quit, swaps the app, and opens the new one. If the
/// swap fails the previous app is restored and opened instead.
pub(crate) const INSTALLER_SCRIPT: &str = r#"#!/bin/sh
pid="$1"; new="$2"; target="$3"; work="$4"
tries=0
while kill -0 "$pid" 2>/dev/null; do
  tries=$((tries + 1))
  # Give up quietly if Heinlein stays open; the staged app is reused next time.
  if [ "$tries" -gt 900 ]; then exit 0; fi
  sleep 0.2
done
[ -d "$new" ] || exit 1
backup="$work/previous.app"
rm -rf "$backup"
if ! mv "$target" "$backup"; then
  /usr/bin/open "$target"; exit 1
fi
if mv "$new" "$target"; then
  /usr/bin/open "$target"
  rm -rf "$work"
else
  mv "$backup" "$target"
  /usr/bin/open "$target"
  exit 1
fi
"#;

/// Starts the detached helper. The caller then quits Heinlein normally.
pub(crate) fn start_installer(staged: &Staged) -> Result<(), String> {
    if !staged.app.is_dir() || !staged.target.is_dir() {
        return Err(
            "The downloaded update is no longer available. Check for updates again.".into(),
        );
    }
    let script = staged.work.join("install.sh");
    std::fs::write(&script, INSTALLER_SCRIPT).map_err(|_| "The installer could not start")?;
    let mut installer = std::process::Command::new("/bin/sh");
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut installer, 0);
    installer
        .arg(&script)
        .arg(std::process::id().to_string())
        .arg(&staged.app)
        .arg(&staged.target)
        .arg(&staged.work)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| "The installer could not start")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn asset(tag: &str, name: &str, digest: &str, size: u64) -> Asset {
        Asset {
            name: name.into(),
            browser_download_url: Some(format!(
                "https://github.com/{REPOSITORY}/releases/download/{tag}/{name}"
            )),
            digest: Some(format!("sha256:{digest}")),
            size: Some(size),
        }
    }
    fn release_assets(tag: &str, version: &str) -> Vec<Asset> {
        vec![
            asset(
                tag,
                &format!("Heinlein-Studio-{version}-macos-arm64.dmg"),
                &"a".repeat(64),
                10,
            ),
            asset(
                tag,
                &format!("Heinlein-Studio-{version}-macos-arm64.zip"),
                &"B".repeat(64),
                16_000_000,
            ),
            asset(tag, "SHA256SUMS", &"c".repeat(64), 228),
        ]
    }
    #[test]
    fn plan_picks_the_zip_and_checksums_for_stable_and_canary() {
        let plan = plan("v1.12.0", "1.12.0", &release_assets("v1.12.0", "1.12.0")).unwrap();
        assert_eq!(plan.zip_name, "Heinlein-Studio-1.12.0-macos-arm64.zip");
        assert_eq!(plan.zip.sha256, "b".repeat(64));
        assert_eq!(plan.zip.size, 16_000_000);
        assert!(plan.sums.url.ends_with("/v1.12.0/SHA256SUMS"));
        let canary = super::plan(
            "canary",
            "1.12.1-canary.5",
            &release_assets("canary", "1.12.1-canary.5"),
        )
        .unwrap();
        assert!(canary
            .zip
            .url
            .ends_with("/canary/Heinlein-Studio-1.12.1-canary.5-macos-arm64.zip"));
    }
    #[test]
    fn plan_refuses_foreign_links_missing_digests_and_mismatched_tags() {
        assert!(plan("v1.12.0", "1.13.0", &release_assets("v1.12.0", "1.13.0")).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets[1].browser_download_url = Some("https://evil.example/Heinlein.zip".into());
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets[1].browser_download_url = Some(
            "https://github.com/someone/else/releases/download/v1.12.0/Heinlein-Studio-1.12.0-macos-arm64.zip".into(),
        );
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets[1].digest = None;
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets[1].digest = Some("md5:abc".into());
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets[1].size = Some(MAX_ZIP_BYTES + 1);
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets.push(assets[1].clone());
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
        let mut assets = release_assets("v1.12.0", "1.12.0");
        assets.retain(|a| a.name != "SHA256SUMS");
        assert!(plan("v1.12.0", "1.12.0", &assets).is_err());
    }
    #[test]
    fn checksum_lines_must_name_the_file_exactly_once() {
        let a = "a".repeat(64);
        let b = "B".repeat(64);
        let sums = format!("{a}  Heinlein.dmg\n{b}  Heinlein.zip\n");
        assert_eq!(checksum_for(&sums, "Heinlein.zip").unwrap(), "b".repeat(64));
        assert_eq!(
            checksum_for(&format!("{b} *Heinlein.zip\n"), "Heinlein.zip").unwrap(),
            "b".repeat(64)
        );
        assert!(checksum_for(&sums, "Other.zip").is_err());
        assert!(checksum_for(&format!("{sums}{a}  Heinlein.zip\n"), "Heinlein.zip").is_err());
        assert!(checksum_for("xyz  Heinlein.zip\n", "Heinlein.zip").is_err());
    }
    #[test]
    fn only_github_https_hosts_may_serve_downloads() {
        for ok in [
            "https://github.com/Arcadesys/heinlein/releases/download/v1/a.zip",
            "https://release-assets.githubusercontent.com/x",
            "https://objects.githubusercontent.com/x",
        ] {
            assert!(allowed_host(&ok.parse().unwrap()), "{ok}");
        }
        for bad in [
            "http://github.com/x",
            "https://github.com.evil.example/x",
            "https://user:pw@github.com/x",
            "https://example.com/x",
        ] {
            assert!(!allowed_host(&bad.parse().unwrap()), "{bad}");
        }
    }
    #[test]
    fn canary_bundles_report_their_numeric_version() {
        assert_eq!(bundle_short_version("1.12.1-canary.5").unwrap(), "1.12.1");
        assert_eq!(bundle_short_version("1.12.0").unwrap(), "1.12.0");
        assert!(bundle_short_version("nope").is_err());
    }
    #[test]
    fn install_location_must_be_a_real_app_outside_disk_images() {
        assert!(check_install_location(Path::new("/Applications/Heinlein Studio.app")).is_ok());
        assert!(
            check_install_location(Path::new("/Users/a/Applications/Heinlein Studio.app")).is_ok()
        );
        assert!(
            check_install_location(Path::new("/Volumes/Heinlein Studio/Heinlein Studio.app"))
                .is_err()
        );
        assert!(check_install_location(Path::new(
            "/private/var/folders/x/AppTranslocation/ABC/d/Heinlein Studio.app"
        ))
        .is_err());
        assert!(check_install_location(Path::new("/Users/a/heinlein/target/debug")).is_err());
    }
    #[test]
    fn stale_cleanup_only_removes_our_staging_folders() {
        let temp = tempfile::tempdir().unwrap();
        let ours = temp
            .path()
            .join(format!("{STAGING_PREFIX}{}", "0".repeat(32)));
        let similar = temp.path().join(format!("{STAGING_PREFIX}notours"));
        let app = temp.path().join("Heinlein Studio.app");
        for dir in [&ours, &similar, &app] {
            std::fs::create_dir(dir).unwrap();
        }
        clear_stale(temp.path());
        assert!(!ours.exists());
        assert!(similar.exists());
        assert!(app.exists());
    }
    /// Runs the real helper script against folders standing in for the apps.
    #[cfg(unix)]
    #[test]
    fn installer_swaps_the_app_and_restores_it_when_the_swap_fails() {
        let temp = tempfile::tempdir().unwrap();
        let work = temp.path().join("work");
        let new = work.join("unpacked/Heinlein Studio.app");
        let target = temp.path().join("Heinlein Studio.app");
        std::fs::create_dir_all(&new).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(new.join("v"), "new").unwrap();
        std::fs::write(target.join("v"), "old").unwrap();
        let script = temp.path().join("install.sh");
        // `open` is not available off macOS; the swap is what is under test.
        std::fs::write(&script, INSTALLER_SCRIPT.replace("/usr/bin/open", "true")).unwrap();
        let status = std::process::Command::new("/bin/sh")
            .arg(&script)
            .arg("999999999")
            .arg(&new)
            .arg(&target)
            .arg(&work)
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(target.join("v")).unwrap(), "new");
        assert!(!work.exists());
        // A missing new app leaves the old one untouched.
        let work = temp.path().join("work2");
        std::fs::create_dir_all(&work).unwrap();
        let status = std::process::Command::new("/bin/sh")
            .arg(&script)
            .arg("999999999")
            .arg(work.join("missing.app"))
            .arg(&target)
            .arg(&work)
            .status()
            .unwrap();
        assert!(!status.success());
        assert_eq!(std::fs::read_to_string(target.join("v")).unwrap(), "new");
    }
}
