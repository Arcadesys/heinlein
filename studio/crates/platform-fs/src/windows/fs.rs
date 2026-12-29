//! The `rustix::fs` calls Heinlein uses, over NT handles.
use super::{io::Errno, io::Result, redirects, stat_handle, wide};
use std::{
    collections::HashMap,
    ffi::OsStr,
    fs::File,
    ops::{BitOr, BitOrAssign},
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsHandle, AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::Path,
    ptr::{null, null_mut},
    sync::{LazyLock, Mutex},
};
use windows_sys::{
    Wdk::{Foundation::OBJECT_ATTRIBUTES, Storage::FileSystem as nt},
    Win32::{
        Foundation::{self as f, HANDLE, NTSTATUS, UNICODE_STRING},
        Storage::FileSystem as wfs,
        System::IO::{IO_STATUS_BLOCK, OVERLAPPED},
    },
};

macro_rules! flags {
    ($name:ident { $($flag:ident = $value:expr),* $(,)? }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub struct $name(u32);
        impl $name {
            $(pub const $flag: Self = Self($value);)*
            pub const fn empty() -> Self {
                Self(0)
            }
            pub const fn contains(self, other: Self) -> bool {
                self.0 & other.0 == other.0
            }
        }
        impl BitOr for $name {
            type Output = Self;
            fn bitor(self, other: Self) -> Self {
                Self(self.0 | other.0)
            }
        }
        impl BitOrAssign for $name {
            fn bitor_assign(&mut self, other: Self) {
                self.0 |= other.0;
            }
        }
    };
}
// Handles here are never inherited, never follow links unless asked to, and Windows has
// no blocking opens, so CLOEXEC and NONBLOCK only keep the shared call sites readable.
flags!(OFlags {
    RDONLY = 0,
    WRONLY = 1,
    RDWR = 2,
    CREATE = 4,
    EXCL = 8,
    DIRECTORY = 16,
    NOFOLLOW = 32,
    NONBLOCK = 64,
    CLOEXEC = 128,
});
flags!(AtFlags { REMOVEDIR = 1, SYMLINK_NOFOLLOW = 2 });
flags!(RenameFlags { NOREPLACE = 1 });

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Mode(u32);
impl Mode {
    pub const fn empty() -> Self {
        Self(0)
    }
    pub const fn from_bits_truncate(bits: u32) -> Self {
        Self(bits & 0o7777)
    }
    pub const fn from_raw_mode(bits: u32) -> Self {
        Self::from_bits_truncate(bits)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FlockOperation {
    LockExclusive,
    NonBlockingLockExclusive,
    Unlock,
}

fn check(status: NTSTATUS) -> Result<()> {
    if status >= 0 {
        return Ok(());
    }
    // These lose their meaning, or collapse together, when translated to Win32 codes.
    Err(match status {
        f::STATUS_OBJECT_NAME_NOT_FOUND
        | f::STATUS_OBJECT_PATH_NOT_FOUND
        | f::STATUS_DELETE_PENDING => Errno::NOENT,
        f::STATUS_OBJECT_NAME_COLLISION => Errno::EXIST,
        f::STATUS_NOT_A_DIRECTORY => Errno::NOTDIR,
        _ => Errno::win32(unsafe { f::RtlNtStatusToDosError(status) }),
    })
}
/// A virus scanner, indexer or sync client may hold a file open for a moment.
fn patiently(mut attempt: impl FnMut() -> Result<()>) -> Result<()> {
    let mut wait = 5;
    loop {
        match attempt() {
            Err(Errno(f::ERROR_SHARING_VIOLATION | f::ERROR_ACCESS_DENIED)) if wait <= 160 => {
                std::thread::sleep(std::time::Duration::from_millis(wait));
                wait *= 2;
            }
            result => return result,
        }
    }
}

/// A name every Windows program can open. NT itself would accept `aux.md` or `scene.`
/// and create files that Explorer cannot rename, open or delete.
pub(crate) fn ordinary(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let upper = stem.to_ascii_uppercase();
    let numbered = |prefix: &str| {
        upper.strip_prefix(prefix).is_some_and(|rest| {
            matches!(
                rest,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    };
    !(name.ends_with(['.', ' '])
        || matches!(
            upper.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || numbered("COM")
        || numbered("LPT"))
}
/// One path component. Separators would escape the held directory and `:` would name
/// an alternate stream, so neither may ever reach the kernel.
fn component(name: &OsStr, create: bool) -> Result<Vec<u16>> {
    let Some(text) = name.to_str() else {
        return Err(Errno::INVAL);
    };
    if text == "." {
        return Ok(Vec::new());
    }
    if text.is_empty()
        || text == ".."
        || text
            .chars()
            .any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
        || (create && !ordinary(text))
    {
        return Err(Errno::INVAL);
    }
    Ok(text.encode_utf16().collect())
}
struct Open {
    access: u32,
    disposition: u32,
    options: u32,
}
fn nt_open(root: HANDLE, name: &mut [u16], open: &Open) -> Result<OwnedHandle> {
    let bytes = u16::try_from(name.len() * 2).map_err(|_| Errno::INVAL)?;
    let text = UNICODE_STRING {
        Length: bytes,
        MaximumLength: bytes,
        Buffer: name.as_mut_ptr(),
    };
    let attributes = OBJECT_ATTRIBUTES {
        Length: size_of::<OBJECT_ATTRIBUTES>() as u32,
        RootDirectory: root,
        ObjectName: &text,
        Attributes: f::OBJ_CASE_INSENSITIVE,
        SecurityDescriptor: null(),
        SecurityQualityOfService: null(),
    };
    let mut handle: HANDLE = null_mut();
    let mut status = IO_STATUS_BLOCK::default();
    check(unsafe {
        nt::NtCreateFile(
            &mut handle,
            open.access | wfs::SYNCHRONIZE | wfs::FILE_READ_ATTRIBUTES,
            &attributes,
            &mut status,
            null(),
            wfs::FILE_ATTRIBUTE_NORMAL,
            wfs::FILE_SHARE_READ | wfs::FILE_SHARE_WRITE | wfs::FILE_SHARE_DELETE,
            open.disposition,
            open.options | nt::FILE_SYNCHRONOUS_IO_NONALERT,
            null(),
            0,
        )
    })?;
    Ok(unsafe { OwnedHandle::from_raw_handle(handle as _) })
}
/// Open without following links. A redirecting reparse point fails; one that merely
/// marks a cloud-backed file is reopened normally so its contents are available.
fn nt_open_nofollow(root: HANDLE, name: &mut [u16], open: &Open) -> Result<OwnedHandle> {
    let direct = Open {
        options: open.options | nt::FILE_OPEN_REPARSE_POINT,
        ..*open
    };
    let handle = nt_open(root, name, &direct)?;
    let mut info = wfs::FILE_ATTRIBUTE_TAG_INFO::default();
    if unsafe {
        wfs::GetFileInformationByHandleEx(
            handle.as_raw_handle() as _,
            wfs::FileAttributeTagInfo,
            (&raw mut info).cast(),
            size_of::<wfs::FILE_ATTRIBUTE_TAG_INFO>() as u32,
        )
    } == 0
    {
        return Err(Errno::last());
    }
    if info.FileAttributes & wfs::FILE_ATTRIBUTE_REPARSE_POINT == 0 {
        return Ok(handle);
    }
    if redirects(handle.as_handle()).map_err(|e| Errno::from_io(&e))? {
        return Err(Errno::LOOP);
    }
    let expected = stat_handle(handle.as_handle()).map_err(|e| Errno::from_io(&e))?;
    let opened = nt_open(
        root,
        name,
        &Open {
            disposition: nt::FILE_OPEN,
            ..*open
        },
    )?;
    let actual = stat_handle(opened.as_handle()).map_err(|e| Errno::from_io(&e))?;
    if (expected.volume, expected.index) != (actual.volume, actual.index) {
        return Err(Errno::LOOP);
    }
    Ok(opened)
}
const READ_DIRECTORY: u32 = wfs::FILE_LIST_DIRECTORY | wfs::FILE_TRAVERSE;
/// Folder entries can only be flushed through a handle that may add files. Parents such
/// as `C:\Users` do not grant that, and are only ever walked through.
fn open_directory(root: HANDLE, name: &mut [u16], disposition: u32) -> Result<OwnedHandle> {
    let mut open = Open {
        access: READ_DIRECTORY | wfs::FILE_ADD_FILE | wfs::FILE_ADD_SUBDIRECTORY,
        disposition,
        options: nt::FILE_DIRECTORY_FILE,
    };
    match nt_open_nofollow(root, name, &open) {
        Err(Errno(
            f::ERROR_ACCESS_DENIED | f::ERROR_SHARING_VIOLATION | f::ERROR_WRITE_PROTECT,
        )) => {
            open.access = READ_DIRECTORY;
            nt_open_nofollow(root, name, &open)
        }
        result => result,
    }
}
fn open_relative(root: HANDLE, name: &mut [u16], flags: OFlags) -> Result<OwnedHandle> {
    if flags.contains(OFlags::DIRECTORY) {
        return open_directory(root, name, nt::FILE_OPEN);
    }
    let disposition = match (flags.contains(OFlags::CREATE), flags.contains(OFlags::EXCL)) {
        (true, true) => nt::FILE_CREATE,
        (true, false) => nt::FILE_OPEN_IF,
        _ => nt::FILE_OPEN,
    };
    let write = flags.contains(OFlags::WRONLY) || flags.contains(OFlags::RDWR);
    let read = !flags.contains(OFlags::WRONLY);
    let mut access = 0;
    if read {
        access |= wfs::FILE_GENERIC_READ;
    }
    if write {
        access |= wfs::FILE_GENERIC_WRITE;
    }
    let handle = nt_open_nofollow(
        root,
        name,
        &Open {
            access,
            disposition,
            options: if write {
                nt::FILE_NON_DIRECTORY_FILE
            } else {
                0
            },
        },
    )?;
    // A plain read-only open may name a folder; give it the same handle as any other.
    if !write
        && stat_handle(handle.as_handle())
            .map_err(|e| Errno::from_io(&e))?
            .is_dir()
    {
        return open_directory(handle.as_raw_handle() as _, &mut [], nt::FILE_OPEN);
    }
    Ok(handle)
}

pub fn open(path: impl AsRef<Path>, flags: OFlags, _mode: Mode) -> Result<OwnedHandle> {
    let path = std::path::absolute(path).map_err(|e| Errno::from_io(&e))?;
    let text: Vec<u16> = wide(path.as_os_str());
    let text = &text[..text.len() - 1];
    let separators: Vec<u16> = "\\\\".encode_utf16().collect();
    let verbatim: Vec<u16> = "\\\\?\\".encode_utf16().collect();
    let (prefix, rest) = if text.starts_with(&verbatim) {
        ("\\??\\", &text[4..])
    } else if text.starts_with(&separators) {
        ("\\??\\UNC\\", &text[2..])
    } else {
        ("\\??\\", text)
    };
    let mut name: Vec<u16> = prefix.encode_utf16().chain(rest.iter().copied()).collect();
    open_relative(null_mut(), &mut name, flags)
}
pub fn openat(
    directory: impl AsHandle,
    name: impl AsRef<OsStr>,
    flags: OFlags,
    _mode: Mode,
) -> Result<OwnedHandle> {
    let mut name = component(name.as_ref(), flags.contains(OFlags::CREATE))?;
    open_relative(directory.as_handle().as_raw_handle() as _, &mut name, flags)
}
pub fn mkdirat(directory: impl AsHandle, name: impl AsRef<OsStr>, _mode: Mode) -> Result<()> {
    let mut name = component(name.as_ref(), true)?;
    let created = nt_open(
        directory.as_handle().as_raw_handle() as _,
        &mut name,
        &Open {
            access: READ_DIRECTORY,
            disposition: nt::FILE_CREATE,
            options: nt::FILE_DIRECTORY_FILE,
        },
    );
    created.map(drop)
}
pub fn statat(
    directory: impl AsHandle,
    name: impl AsRef<OsStr>,
    _flags: AtFlags,
) -> Result<super::Stat> {
    let mut name = component(name.as_ref(), false)?;
    let handle = nt_open(
        directory.as_handle().as_raw_handle() as _,
        &mut name,
        &Open {
            access: 0,
            disposition: nt::FILE_OPEN,
            options: nt::FILE_OPEN_REPARSE_POINT,
        },
    )?;
    stat_handle(handle.as_handle()).map_err(|e| Errno::from_io(&e))
}

fn set_information(handle: &OwnedHandle, buffer: &mut [u64], len: usize, class: i32) -> Result<()> {
    let mut status = IO_STATUS_BLOCK::default();
    check(unsafe {
        nt::NtSetInformationFile(
            handle.as_raw_handle() as _,
            &mut status,
            buffer.as_mut_ptr().cast(),
            len as u32,
            class,
        )
    })
}
/// `FILE_RENAME_INFORMATION` and `FILE_LINK_INFORMATION` share one layout: flags, the
/// destination folder's handle, then a counted name.
fn retarget(
    source: &OwnedHandle,
    directory: HANDLE,
    name: &[u16],
    flags: u32,
    class: i32,
) -> Result<()> {
    const NAME: usize = std::mem::offset_of!(nt::FILE_RENAME_INFORMATION, FileName);
    let len = (NAME + name.len() * 2).max(size_of::<nt::FILE_RENAME_INFORMATION>());
    let mut buffer = vec![0u64; len.div_ceil(8)];
    unsafe {
        let info = buffer.as_mut_ptr().cast::<nt::FILE_RENAME_INFORMATION>();
        (&raw mut (*info).Anonymous).cast::<u32>().write(flags);
        (*info).RootDirectory = directory;
        (*info).FileNameLength = (name.len() * 2) as u32;
        std::ptr::copy_nonoverlapping(
            name.as_ptr(),
            buffer.as_mut_ptr().cast::<u8>().add(NAME).cast::<u16>(),
            name.len(),
        );
    }
    set_information(source, &mut buffer, len, class)
}
/// Older or non-NTFS filesystems lack POSIX renames, deletes or hard links.
fn unsupported(error: Errno) -> bool {
    matches!(
        error.0,
        f::ERROR_INVALID_PARAMETER | f::ERROR_INVALID_FUNCTION | f::ERROR_NOT_SUPPORTED
    )
}
/// Windows only flushes through a handle that may write.
pub(crate) fn reopen_for_write(file: impl AsHandle) -> Result<OwnedHandle> {
    let raw = file.as_handle().as_raw_handle() as HANDLE;
    open_for(raw, &[], wfs::FILE_GENERIC_WRITE)
}
fn open_for(directory: HANDLE, name: &[u16], access: u32) -> Result<OwnedHandle> {
    nt_open(
        directory,
        &mut name.to_vec(),
        &Open {
            access,
            disposition: nt::FILE_OPEN,
            options: nt::FILE_OPEN_REPARSE_POINT,
        },
    )
}
fn rename(source: &OwnedHandle, directory: HANDLE, name: &[u16], replace: bool) -> Result<()> {
    const REPLACE: u32 = 1;
    const POSIX: u32 = 2;
    let flags = if replace { REPLACE } else { 0 };
    match retarget(
        source,
        directory,
        name,
        flags | POSIX,
        nt::FileRenameInformationEx,
    ) {
        Err(error) if unsupported(error) => {
            retarget(source, directory, name, flags, nt::FileRenameInformation)
        }
        result => result,
    }
}
pub fn renameat(
    from: impl AsHandle,
    old: impl AsRef<OsStr>,
    to: impl AsHandle,
    new: impl AsRef<OsStr>,
) -> Result<()> {
    rename_handles(from, old, to, new, true)
}
pub fn renameat_with(
    from: impl AsHandle,
    old: impl AsRef<OsStr>,
    to: impl AsHandle,
    new: impl AsRef<OsStr>,
    flags: RenameFlags,
) -> Result<()> {
    rename_handles(from, old, to, new, !flags.contains(RenameFlags::NOREPLACE))
}
fn rename_handles(
    from: impl AsHandle,
    old: impl AsRef<OsStr>,
    to: impl AsHandle,
    new: impl AsRef<OsStr>,
    replace: bool,
) -> Result<()> {
    let old = component(old.as_ref(), false)?;
    let new = component(new.as_ref(), true)?;
    patiently(|| {
        let source = open_for(from.as_handle().as_raw_handle() as _, &old, wfs::DELETE)?;
        rename(&source, to.as_handle().as_raw_handle() as _, &new, replace)
    })
}
/// Publish a finished file under a new name, never replacing one already there.
pub fn linkat(
    from: impl AsHandle,
    old: impl AsRef<OsStr>,
    to: impl AsHandle,
    new: impl AsRef<OsStr>,
    _flags: AtFlags,
) -> Result<()> {
    let old = component(old.as_ref(), false)?;
    let new = component(new.as_ref(), true)?;
    let to = to.as_handle().as_raw_handle() as HANDLE;
    patiently(|| {
        let source = open_for(
            from.as_handle().as_raw_handle() as _,
            &old,
            wfs::DELETE | wfs::FILE_WRITE_ATTRIBUTES,
        )?;
        match retarget(&source, to, &new, 0, nt::FileLinkInformation) {
            // exFAT and some sync drives have no hard links. A rename that refuses to
            // replace gives callers the same exclusive publish.
            Err(error) if unsupported(error) => rename(&source, to, &new, false),
            result => result,
        }
    })
}
pub fn unlinkat(directory: impl AsHandle, name: impl AsRef<OsStr>, flags: AtFlags) -> Result<()> {
    let name = component(name.as_ref(), false)?;
    let kind = if flags.contains(AtFlags::REMOVEDIR) {
        nt::FILE_DIRECTORY_FILE
    } else {
        nt::FILE_NON_DIRECTORY_FILE
    };
    patiently(|| {
        let handle = nt_open(
            directory.as_handle().as_raw_handle() as _,
            &mut name.clone(),
            &Open {
                access: wfs::DELETE,
                disposition: nt::FILE_OPEN,
                options: nt::FILE_OPEN_REPARSE_POINT | kind,
            },
        )?;
        const DELETE: u64 = 1;
        const POSIX: u64 = 2;
        match set_information(
            &handle,
            &mut [DELETE | POSIX],
            4,
            nt::FileDispositionInformationEx,
        ) {
            Err(error) if unsupported(error) => {
                set_information(&handle, &mut [DELETE], 1, nt::FileDispositionInformation)
            }
            result => result,
        }
    })
}
/// Only the write bits have a Windows meaning: without them the file is read-only.
pub fn fchmod(file: impl AsHandle, mode: Mode) -> Result<()> {
    if mode.0 & 0o222 != 0 {
        return Ok(());
    }
    let info = wfs::FILE_BASIC_INFO {
        FileAttributes: wfs::FILE_ATTRIBUTE_READONLY,
        ..Default::default()
    };
    if unsafe {
        wfs::SetFileInformationByHandle(
            file.as_handle().as_raw_handle() as _,
            wfs::FileBasicInfo,
            (&raw const info).cast(),
            size_of::<wfs::FILE_BASIC_INFO>() as u32,
        )
    } == 0
    {
        return Err(Errno::last());
    }
    Ok(())
}

pub struct Dir(std::vec::IntoIter<DirEntry>);
pub struct DirEntry(FileName);
pub struct FileName(std::ffi::OsString);
impl FileName {
    pub fn to_str(&self) -> std::result::Result<&str, NotUnicode> {
        self.0.to_str().ok_or(NotUnicode)
    }
}
#[derive(Clone, Copy, Debug)]
pub struct NotUnicode;
impl DirEntry {
    pub fn file_name(&self) -> &FileName {
        &self.0
    }
}
impl Dir {
    pub fn read_from(directory: impl AsHandle) -> Result<Self> {
        // A separate handle, so a listing never moves the caller's own position.
        let handle = open_directory(
            directory.as_handle().as_raw_handle() as _,
            &mut [],
            nt::FILE_OPEN,
        )?;
        let mut names = Vec::new();
        let mut buffer = vec![0u64; 8192];
        let mut class = wfs::FileFullDirectoryRestartInfo;
        loop {
            let ok = unsafe {
                wfs::GetFileInformationByHandleEx(
                    handle.as_raw_handle() as _,
                    class,
                    buffer.as_mut_ptr().cast(),
                    (buffer.len() * 8) as u32,
                )
            };
            if ok == 0 {
                match Errno::last() {
                    Errno(f::ERROR_NO_MORE_FILES) | Errno::NOENT => break,
                    error => return Err(error),
                }
            }
            class = wfs::FileFullDirectoryInfo;
            let mut at = 0;
            loop {
                let (next, name) = unsafe {
                    let entry = buffer.as_ptr().cast::<u8>().add(at);
                    let info = entry.cast::<wfs::FILE_FULL_DIR_INFO>();
                    let text = entry.add(std::mem::offset_of!(wfs::FILE_FULL_DIR_INFO, FileName));
                    (
                        (*info).NextEntryOffset as usize,
                        std::slice::from_raw_parts(
                            text.cast::<u16>(),
                            (*info).FileNameLength as usize / 2,
                        ),
                    )
                };
                use std::os::windows::ffi::OsStringExt;
                names.push(DirEntry(FileName(std::ffi::OsString::from_wide(name))));
                if next == 0 {
                    break;
                }
                at += next;
            }
        }
        Ok(Self(names.into_iter()))
    }
}
impl Iterator for Dir {
    type Item = Result<DirEntry>;
    fn next(&mut self) -> Option<Self::Item> {
        self.0.next().map(Ok)
    }
}

/// Windows locks byte ranges and blocks other handles from reading them. Locking one
/// byte far past any real content keeps the lock advisory, as `flock` is.
fn lock_file(file: HANDLE, operation: FlockOperation) -> Result<()> {
    let mut position = OVERLAPPED::default();
    position.Anonymous.Anonymous.OffsetHigh = 0x4000_0000;
    let ok = unsafe {
        match operation {
            FlockOperation::Unlock => wfs::UnlockFileEx(file, 0, 1, 0, &mut position),
            FlockOperation::LockExclusive => {
                wfs::LockFileEx(file, wfs::LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &mut position)
            }
            FlockOperation::NonBlockingLockExclusive => wfs::LockFileEx(
                file,
                wfs::LOCKFILE_EXCLUSIVE_LOCK | wfs::LOCKFILE_FAIL_IMMEDIATELY,
                0,
                1,
                0,
                &mut position,
            ),
        }
    };
    if ok == 0 {
        return Err(Errno::last());
    }
    Ok(())
}
/// Folders cannot be locked on Windows. Each locked folder gets an empty companion file,
/// named by the folder's identity, that every Heinlein process of this user agrees on.
static DIRECTORY_LOCKS: LazyLock<Mutex<HashMap<usize, File>>> = LazyLock::new(Default::default);
fn companion(stat: &super::Stat) -> std::io::Result<File> {
    let home = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(std::env::temp_dir)
        .join("Heinlein Studio")
        .join("locks");
    std::fs::create_dir_all(&home)?;
    std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        // Not shared for deletion: a cleaner must not split one lock into two.
        .share_mode(wfs::FILE_SHARE_READ | wfs::FILE_SHARE_WRITE)
        .open(home.join(format!("{:x}-{:x}.lock", stat.volume, stat.index)))
}
/// Folder locks must be released with `Unlock`, as every caller's guard does.
pub fn flock(file: impl AsHandle, operation: FlockOperation) -> Result<()> {
    let raw = file.as_handle().as_raw_handle();
    let stat = stat_handle(file.as_handle()).map_err(|e| Errno::from_io(&e))?;
    if !stat.is_dir() {
        return lock_file(raw as _, operation);
    }
    let held = || DIRECTORY_LOCKS.lock().unwrap_or_else(|e| e.into_inner());
    if operation == FlockOperation::Unlock {
        drop(held().remove(&(raw as usize)));
        return Ok(());
    }
    if held().contains_key(&(raw as usize)) {
        return Ok(());
    }
    let companion = companion(&stat).map_err(|e| Errno::from_io(&e))?;
    lock_file(companion.as_raw_handle() as _, operation)?;
    held().insert(raw as usize, companion);
    Ok(())
}
