//! Move folders to the Trash or Recycle Bin so the author can put them back.
use std::path::Path;

#[cfg(target_os = "macos")]
pub(crate) fn move_to_trash(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let text = path
        .to_str()
        .ok_or("This folder's location is not valid text")?;
    let url = NSURL::fileURLWithPath_isDirectory(&NSString::from_str(text), true);
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| {
            format!(
                "macOS could not move the folder to the Trash: {}",
                e.localizedDescription()
            )
        })
}

#[cfg(windows)]
pub(crate) fn move_to_trash(path: &Path) -> Result<(), String> {
    platform_fs::recycle(path).map_err(|e| e.to_string())
}

#[cfg(not(any(target_os = "macos", windows)))]
pub(crate) fn move_to_trash(_: &Path) -> Result<(), String> {
    Err("Moving folders to the Trash is only available on macOS and Windows".into())
}
