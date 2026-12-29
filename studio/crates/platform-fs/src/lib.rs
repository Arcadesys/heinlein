//! One descriptor-relative file API for every Heinlein store.
//!
//! On Unix this is `rustix`, unchanged. On Windows the same small set of calls is
//! implemented over NT handles, so opens stay relative to a held directory, refuse
//! links at every step, and replace or publish files atomically.
//!
//! Windows has no owner/mode bits. Private stores live under the user's AppData and
//! rely on the access list Windows gives that folder; `Stat::mode` only reports the
//! read-only attribute.
#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::*;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::*;

/// The names a writer sees for this computer and its deleted-files folder.
pub const COMPUTER: &str = if cfg!(windows) { "PC" } else { "Mac" };
pub const TRASH: &str = if cfg!(windows) {
    "Recycle Bin"
} else {
    "Trash"
};

/// A project-relative path as projects record it: always with forward slashes.
/// Windows hands back backslashes; elsewhere a backslash is part of a name.
pub fn project_path(relative: &std::path::Path) -> Option<String> {
    let text = relative.to_str()?;
    Some(if cfg!(windows) {
        text.replace('\\', "/")
    } else {
        text.to_owned()
    })
}

#[cfg(all(test, any(unix, windows)))]
mod tests;
