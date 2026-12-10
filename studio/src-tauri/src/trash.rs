//! Move folders to the macOS Trash so the author can put them back from Finder.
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

#[cfg(not(target_os = "macos"))]
pub(crate) fn move_to_trash(_: &Path) -> Result<(), String> {
    Err("Moving folders to the Trash is only available on macOS".into())
}
