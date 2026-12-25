use std::{
    fs::File,
    io::Result,
    path::{Path, PathBuf},
};

pub use rustix::{fd, fs, io, process};
pub use std::os::unix::fs::MetadataExt;
pub type Stat = std::fs::Metadata;

pub trait FileExt {
    fn stat(&self) -> Result<Stat>;
    fn sync_directory(&self) -> Result<()>;
    /// Flush a finished file through a handle opened only for reading.
    fn sync_saved(&self) -> Result<()>;
}
impl FileExt for File {
    fn stat(&self) -> Result<Stat> {
        self.metadata()
    }
    fn sync_directory(&self) -> Result<()> {
        self.sync_all()
    }
    fn sync_saved(&self) -> Result<()> {
        self.sync_all()
    }
}
/// The filesystem root `path` hangs from, for a no-follow walk down its components.
pub fn open_root(_path: &Path, flags: fs::OFlags) -> io::Result<fd::OwnedFd> {
    fs::open("/", flags, fs::Mode::empty())
}
pub fn stat(path: impl AsRef<Path>) -> Result<Stat> {
    std::fs::metadata(path)
}
pub fn lstat(path: impl AsRef<Path>) -> Result<Stat> {
    std::fs::symlink_metadata(path)
}
pub fn canonicalize(path: impl AsRef<Path>) -> Result<PathBuf> {
    std::fs::canonicalize(path)
}
pub fn sync_directory(path: impl AsRef<Path>) -> Result<()> {
    File::open(path)?.sync_all()
}
/// Move a file or folder on one volume, never onto something that already exists.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn rename_new(from: &Path, to: &Path) -> Result<()> {
    fs::renameat_with(fs::CWD, from, fs::CWD, to, fs::RenameFlags::NOREPLACE)?;
    Ok(())
}
