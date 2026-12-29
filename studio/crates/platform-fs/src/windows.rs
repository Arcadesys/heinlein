use std::{
    fs::File,
    io::Result,
    os::windows::io::{AsHandle, AsRawHandle, BorrowedHandle, HandleOrInvalid, OwnedHandle},
    path::{Component, Path, PathBuf, Prefix},
};
use windows_sys::Win32::{Foundation as f, Storage::FileSystem as wfs};

pub mod fd {
    pub use std::os::windows::io::{AsHandle as AsFd, OwnedHandle as OwnedFd};
}
pub mod fs;
pub mod io {
    use std::os::windows::io::{AsHandle, OwnedHandle};
    pub type Result<T> = std::result::Result<T, Errno>;
    /// The few conditions callers tell apart. Everything else keeps its Windows code.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct Errno(pub(crate) u32);
    impl Errno {
        pub const NOENT: Self = Self(windows_sys::Win32::Foundation::ERROR_FILE_NOT_FOUND);
        pub const EXIST: Self = Self(windows_sys::Win32::Foundation::ERROR_ALREADY_EXISTS);
        pub const NOTDIR: Self = Self(windows_sys::Win32::Foundation::ERROR_DIRECTORY);
        pub const LOOP: Self = Self(windows_sys::Win32::Foundation::ERROR_CANT_RESOLVE_FILENAME);
        pub const WOULDBLOCK: Self = Self(windows_sys::Win32::Foundation::ERROR_LOCK_VIOLATION);
        pub const INVAL: Self = Self(windows_sys::Win32::Foundation::ERROR_INVALID_NAME);
        pub(crate) fn win32(code: u32) -> Self {
            use windows_sys::Win32::Foundation as f;
            match code {
                f::ERROR_PATH_NOT_FOUND => Self::NOENT,
                f::ERROR_FILE_EXISTS => Self::EXIST,
                f::ERROR_IO_PENDING => Self::WOULDBLOCK,
                other => Self(other),
            }
        }
        pub(crate) fn from_io(error: &std::io::Error) -> Self {
            Self::win32(
                error
                    .raw_os_error()
                    .map_or(windows_sys::Win32::Foundation::ERROR_GEN_FAILURE, |code| {
                        code as u32
                    }),
            )
        }
        pub(crate) fn last() -> Self {
            Self::from_io(&std::io::Error::last_os_error())
        }
    }
    impl From<Errno> for std::io::Error {
        fn from(error: Errno) -> Self {
            Self::from_raw_os_error(error.0 as i32)
        }
    }
    impl std::fmt::Display for Errno {
        fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            std::io::Error::from(*self).fmt(out)
        }
    }
    impl std::error::Error for Errno {}
    pub fn dup(handle: impl AsHandle) -> Result<OwnedHandle> {
        handle
            .as_handle()
            .try_clone_to_owned()
            .map_err(|e| Errno::from_io(&e))
    }
}
pub mod process {
    /// Windows has no numeric owner; see the crate documentation.
    pub struct Uid;
    impl Uid {
        pub fn as_raw(&self) -> u32 {
            0
        }
    }
    pub fn geteuid() -> Uid {
        Uid
    }
    pub fn getuid() -> Uid {
        Uid
    }
}

/// The parts of a file's metadata that Heinlein's checks use, read from its handle.
#[derive(Clone, Debug)]
pub struct Stat {
    volume: u64,
    index: u64,
    links: u64,
    len: u64,
    directory: bool,
    link: bool,
    readonly: bool,
}
impl Stat {
    pub fn is_dir(&self) -> bool {
        self.directory && !self.link
    }
    pub fn is_file(&self) -> bool {
        !self.directory && !self.link
    }
    pub fn is_symlink(&self) -> bool {
        self.link
    }
    pub fn len(&self) -> u64 {
        self.len
    }
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}
pub trait MetadataExt {
    fn dev(&self) -> u64;
    fn ino(&self) -> u64;
    fn nlink(&self) -> u64;
    fn uid(&self) -> u32;
    fn mode(&self) -> u32;
}
impl MetadataExt for Stat {
    fn dev(&self) -> u64 {
        self.volume
    }
    fn ino(&self) -> u64 {
        self.index
    }
    fn nlink(&self) -> u64 {
        self.links
    }
    fn uid(&self) -> u32 {
        0
    }
    fn mode(&self) -> u32 {
        // A folder's read-only attribute is only a hint to Explorer, not a permission.
        match (self.directory, self.readonly) {
            (true, _) => 0o700,
            (false, true) => 0o400,
            (false, false) => 0o600,
        }
    }
}
/// Whether a reparse point redirects somewhere else (symlink, junction). Cloud
/// placeholders such as OneDrive's are also reparse points but are ordinary files.
pub(crate) fn redirects(handle: BorrowedHandle<'_>) -> Result<bool> {
    let mut info = wfs::FILE_ATTRIBUTE_TAG_INFO::default();
    let ok = unsafe {
        wfs::GetFileInformationByHandleEx(
            handle.as_raw_handle() as _,
            wfs::FileAttributeTagInfo,
            (&raw mut info).cast(),
            size_of::<wfs::FILE_ATTRIBUTE_TAG_INFO>() as u32,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error());
    }
    const NAME_SURROGATE: u32 = 0x2000_0000;
    Ok(info.FileAttributes & wfs::FILE_ATTRIBUTE_REPARSE_POINT != 0
        && info.ReparseTag & NAME_SURROGATE != 0)
}
pub(crate) fn stat_handle(handle: BorrowedHandle<'_>) -> Result<Stat> {
    let mut info = wfs::BY_HANDLE_FILE_INFORMATION::default();
    if unsafe { wfs::GetFileInformationByHandle(handle.as_raw_handle() as _, &mut info) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    let pair = |high: u32, low: u32| (u64::from(high) << 32) | u64::from(low);
    let reparse = info.dwFileAttributes & wfs::FILE_ATTRIBUTE_REPARSE_POINT != 0;
    Ok(Stat {
        volume: u64::from(info.dwVolumeSerialNumber),
        index: pair(info.nFileIndexHigh, info.nFileIndexLow),
        links: u64::from(info.nNumberOfLinks),
        len: pair(info.nFileSizeHigh, info.nFileSizeLow),
        directory: info.dwFileAttributes & wfs::FILE_ATTRIBUTE_DIRECTORY != 0,
        link: reparse && redirects(handle)?,
        readonly: info.dwFileAttributes & wfs::FILE_ATTRIBUTE_READONLY != 0,
    })
}

pub trait FileExt {
    fn stat(&self) -> Result<Stat>;
    fn sync_directory(&self) -> Result<()>;
    /// Flush a finished file through a handle opened only for reading.
    fn sync_saved(&self) -> Result<()>;
}
impl FileExt for File {
    fn stat(&self) -> Result<Stat> {
        stat_handle(self.as_handle())
    }
    /// Flush a folder's entries. NTFS journals them, and filesystems that cannot flush
    /// a folder (or folders the user cannot write) refuse the call outright.
    fn sync_directory(&self) -> Result<()> {
        match self.sync_all() {
            Err(error)
                if matches!(
                    error.raw_os_error().map(|code| code as u32),
                    Some(
                        f::ERROR_ACCESS_DENIED
                            | f::ERROR_INVALID_FUNCTION
                            | f::ERROR_INVALID_PARAMETER
                            | f::ERROR_NOT_SUPPORTED
                    )
                ) =>
            {
                Ok(())
            }
            result => result,
        }
    }
    fn sync_saved(&self) -> Result<()> {
        File::from(fs::reopen_for_write(self)?).sync_all()
    }
}

pub(crate) fn wide(text: &std::ffi::OsStr) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    text.encode_wide().chain([0]).collect()
}
fn open_path(path: &Path, follow: bool) -> Result<OwnedHandle> {
    let path = wide(std::path::absolute(path)?.as_os_str());
    let link = if follow {
        0
    } else {
        wfs::FILE_FLAG_OPEN_REPARSE_POINT
    };
    let handle = unsafe {
        wfs::CreateFileW(
            path.as_ptr(),
            wfs::FILE_READ_ATTRIBUTES,
            wfs::FILE_SHARE_READ | wfs::FILE_SHARE_WRITE | wfs::FILE_SHARE_DELETE,
            std::ptr::null(),
            wfs::OPEN_EXISTING,
            wfs::FILE_FLAG_BACKUP_SEMANTICS | link,
            std::ptr::null_mut(),
        )
    };
    let handle = unsafe { HandleOrInvalid::from_raw_handle(handle as _) };
    OwnedHandle::try_from(handle).map_err(|_| std::io::Error::last_os_error())
}
pub fn stat(path: impl AsRef<Path>) -> Result<Stat> {
    stat_handle(open_path(path.as_ref(), true)?.as_handle())
}
pub fn lstat(path: impl AsRef<Path>) -> Result<Stat> {
    stat_handle(open_path(path.as_ref(), false)?.as_handle())
}
pub fn sync_directory(path: impl AsRef<Path>) -> Result<()> {
    File::from(fs::open(
        path.as_ref(),
        fs::OFlags::RDONLY | fs::OFlags::DIRECTORY,
        fs::Mode::empty(),
    )?)
    .sync_directory()
}
/// The drive or share `path` hangs from, for a no-follow walk down its components.
pub fn open_root(path: &Path, flags: fs::OFlags) -> io::Result<OwnedHandle> {
    let mut components = path.components();
    let (Some(Component::Prefix(prefix)), Some(Component::RootDir)) =
        (components.next(), components.next())
    else {
        return Err(io::Errno::INVAL);
    };
    let mut root = PathBuf::from(prefix.as_os_str());
    root.push(std::path::MAIN_SEPARATOR_STR);
    fs::open(&root, flags, fs::Mode::empty())
}
/// Canonical path in the ordinary `C:\` or `\\server\share` spelling, which the rest of
/// the app, Git and people can read. Paths only the `\\?\` form can name keep it.
pub fn canonicalize(path: impl AsRef<Path>) -> Result<PathBuf> {
    let full = std::fs::canonicalize(path)?;
    let mut components = full.components();
    let Some(Component::Prefix(prefix)) = components.next() else {
        return Ok(full);
    };
    let mut plain = match prefix.kind() {
        Prefix::VerbatimDisk(letter) => format!("{}:\\", letter as char),
        Prefix::VerbatimUNC(server, share) => match (server.to_str(), share.to_str()) {
            (Some(server), Some(share)) => format!("\\\\{server}\\{share}\\"),
            _ => return Ok(full),
        },
        _ => return Ok(full),
    };
    let mut names = Vec::new();
    for component in components {
        match component {
            Component::RootDir => {}
            Component::Normal(name) => match name.to_str() {
                Some(name) if fs::ordinary(name) => names.push(name),
                _ => return Ok(full),
            },
            _ => return Ok(full),
        }
    }
    plain.push_str(&names.join("\\"));
    if plain.encode_utf16().count() >= 248 {
        return Ok(full);
    }
    Ok(plain.into())
}
/// Move a file or folder on one volume, never onto something that already exists.
pub fn rename_new(from: &Path, to: &Path) -> Result<()> {
    let held = |path: &Path| -> Result<(OwnedHandle, std::ffi::OsString)> {
        let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(io::Errno::INVAL.into());
        };
        let flags = fs::OFlags::RDONLY | fs::OFlags::DIRECTORY;
        Ok((fs::open(parent, flags, fs::Mode::empty())?, name.to_owned()))
    };
    let (source, old) = held(from)?;
    let (target, new) = held(to)?;
    fs::renameat_with(source, old, target, new, fs::RenameFlags::NOREPLACE)?;
    Ok(())
}
/// Move a folder to the Recycle Bin. Windows warns instead of deleting outright when
/// the folder is too large, or on a drive that has no Recycle Bin.
pub fn recycle(path: &Path) -> Result<()> {
    use windows_sys::Win32::UI::Shell as shell;
    // The shell takes a list, so the path ends with two terminators.
    let mut from = wide(std::path::absolute(path)?.as_os_str());
    from.push(0);
    let mut operation = shell::SHFILEOPSTRUCTW {
        wFunc: shell::FO_DELETE,
        pFrom: from.as_ptr(),
        fFlags: (shell::FOF_ALLOWUNDO
            | shell::FOF_NOCONFIRMATION
            | shell::FOF_NOERRORUI
            | shell::FOF_SILENT
            | shell::FOF_WANTNUKEWARNING) as u16,
        ..Default::default()
    };
    let code = unsafe { shell::SHFileOperationW(&mut operation) };
    if code != 0 || operation.fAnyOperationsAborted != 0 {
        return Err(std::io::Error::other(
            "Windows did not move the folder to the Recycle Bin",
        ));
    }
    Ok(())
}
