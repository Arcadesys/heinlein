use super::{
    canonicalize,
    fs::{
        flock, linkat, mkdirat, openat, renameat, unlinkat, AtFlags, Dir, FlockOperation, Mode,
        OFlags,
    },
    io::{self, Errno},
    lstat, open_root, stat, sync_directory, FileExt, MetadataExt,
};
use std::{
    fs::File,
    io::{Read, Write},
    path::PathBuf,
};

fn temp() -> (tempfile::TempDir, PathBuf, File) {
    let temp = tempfile::tempdir().unwrap();
    let root = canonicalize(temp.path()).unwrap();
    let held = walk(&root).unwrap();
    (temp, root, held)
}
fn directory() -> OFlags {
    OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC
}
fn walk(path: &std::path::Path) -> io::Result<File> {
    let mut fd = open_root(path, directory())?;
    for part in path.components() {
        if let std::path::Component::Normal(name) = part {
            fd = openat(&fd, name, directory(), Mode::empty())?;
        }
    }
    Ok(File::from(fd))
}
fn create(root: &File, name: &str, text: &str) -> io::Result<()> {
    let flags = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW;
    let mut file = File::from(openat(root, name, flags, Mode::from_bits_truncate(0o600))?);
    file.write_all(text.as_bytes()).unwrap();
    file.sync_all().unwrap();
    Ok(())
}
fn read(root: &File, name: &str) -> io::Result<String> {
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK;
    let mut text = String::new();
    File::from(openat(root, name, flags, Mode::empty())?)
        .read_to_string(&mut text)
        .unwrap();
    Ok(text)
}

#[test]
fn a_walk_reaches_the_same_folder_and_metadata_agrees() {
    let (_temp, root, held) = temp();
    let by_path = stat(&root).unwrap();
    let by_handle = held.stat().unwrap();
    assert!(by_handle.is_dir());
    assert_eq!(
        (by_path.dev(), by_path.ino()),
        (by_handle.dev(), by_handle.ino())
    );
    create(&held, "scene — 🦊.md", "Words\r\n").unwrap();
    let file = lstat(root.join("scene — 🦊.md")).unwrap();
    assert!(file.is_file());
    assert_eq!(
        (file.len(), file.nlink(), file.mode() & 0o777),
        (7, 1, 0o600)
    );
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW;
    let saved = openat(&held, "scene — 🦊.md", flags, Mode::empty()).unwrap();
    File::from(saved).sync_saved().unwrap();
    held.sync_directory().unwrap();
    sync_directory(&root).unwrap();
}
#[test]
fn publishing_never_replaces_and_replacing_is_atomic() {
    let (_temp, _root, held) = temp();
    create(&held, "new", "new").unwrap();
    create(&held, "kept", "old").unwrap();
    assert_eq!(create(&held, "kept", "x").unwrap_err(), Errno::EXIST);
    assert_eq!(
        linkat(&held, "new", &held, "kept", AtFlags::empty()).unwrap_err(),
        Errno::EXIST
    );
    assert_eq!(read(&held, "kept").unwrap(), "old");
    linkat(&held, "new", &held, "published", AtFlags::empty()).unwrap();
    unlinkat(&held, "new", AtFlags::empty()).unwrap();
    assert_eq!(read(&held, "new").unwrap_err(), Errno::NOENT);
    // A reader with the old file open neither blocks the replacement nor sees it.
    let mut reader = File::from(
        openat(
            &held,
            "kept",
            OFlags::RDONLY | OFlags::NOFOLLOW,
            Mode::empty(),
        )
        .unwrap(),
    );
    renameat(&held, "published", &held, "kept").unwrap();
    let mut before = String::new();
    reader.read_to_string(&mut before).unwrap();
    assert_eq!(
        (before.as_str(), read(&held, "kept").unwrap().as_str()),
        ("old", "new")
    );
}
#[test]
fn folders_are_created_listed_and_removed_through_the_held_folder() {
    let (_temp, _root, held) = temp();
    mkdirat(&held, "part", Mode::from_bits_truncate(0o700)).unwrap();
    assert_eq!(
        mkdirat(&held, "part", Mode::from_bits_truncate(0o700)).unwrap_err(),
        Errno::EXIST
    );
    let part = File::from(openat(&held, "part", directory(), Mode::empty()).unwrap());
    for index in 0..600 {
        create(
            &part,
            &format!("a scene with a fairly long name {index}.md"),
            "",
        )
        .unwrap();
    }
    for _ in 0..2 {
        let mut names: Vec<_> = Dir::read_from(&part)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_str().unwrap().to_owned())
            .filter(|name| name != "." && name != "..")
            .collect();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), 600);
    }
    assert!(openat(
        &part,
        "a scene with a fairly long name 1.md",
        directory(),
        Mode::empty()
    )
    .is_err());
    mkdirat(&held, "empty", Mode::from_bits_truncate(0o700)).unwrap();
    unlinkat(&held, "empty", AtFlags::REMOVEDIR).unwrap();
    assert_eq!(
        openat(&held, "empty", directory(), Mode::empty()).unwrap_err(),
        Errno::NOENT
    );
}
#[test]
fn file_and_folder_locks_exclude_another_opening_until_released() {
    let (_temp, root, held) = temp();
    let open = || {
        let flags = OFlags::RDWR | OFlags::CREATE | OFlags::NOFOLLOW;
        File::from(openat(&held, "a.lock", flags, Mode::from_bits_truncate(0o600)).unwrap())
    };
    for (first, second) in [
        (open(), open()),
        (walk(&root).unwrap(), walk(&root).unwrap()),
    ] {
        flock(&first, FlockOperation::NonBlockingLockExclusive).unwrap();
        assert_eq!(
            flock(&second, FlockOperation::NonBlockingLockExclusive).unwrap_err(),
            Errno::WOULDBLOCK
        );
        flock(&first, FlockOperation::Unlock).unwrap();
        flock(&second, FlockOperation::LockExclusive).unwrap();
        flock(&second, FlockOperation::Unlock).unwrap();
    }
    // The lock is advisory: its holder never stops anyone from reading.
    let first = open();
    flock(&first, FlockOperation::NonBlockingLockExclusive).unwrap();
    assert_eq!(read(&held, "a.lock").unwrap(), "");
    drop(first);
    flock(open(), FlockOperation::NonBlockingLockExclusive).unwrap();
}
#[cfg(windows)]
#[test]
fn names_cannot_escape_the_folder_or_become_unusable_files() {
    let (_temp, root, held) = temp();
    for name in ["..", "a\\b", "a/b", "a:stream", "C:", ""] {
        assert_eq!(
            create(&held, name, "x").unwrap_err(),
            Errno::INVAL,
            "{name}"
        );
        assert_eq!(read(&held, name).unwrap_err(), Errno::INVAL, "{name}");
    }
    for name in ["aux.md", "NUL", "com1.txt", "scene.", "scene "] {
        assert_eq!(
            create(&held, name, "x").unwrap_err(),
            Errno::INVAL,
            "{name}"
        );
    }
    create(&held, "auxiliary.md", "x").unwrap();
    assert!(!root.to_str().unwrap().starts_with("\\\\?\\"));
}
#[cfg(windows)]
#[test]
fn junctions_are_refused_at_every_step() {
    let (_temp, root, held) = temp();
    std::fs::create_dir(root.join("real")).unwrap();
    std::fs::write(root.join("real").join("scene.md"), "x").unwrap();
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(root.join("linked"))
        .arg(root.join("real"))
        .output()
        .unwrap();
    assert!(made.status.success());
    assert_eq!(
        openat(&held, "linked", directory(), Mode::empty()).unwrap_err(),
        Errno::LOOP
    );
    assert_eq!(walk(&root.join("linked")).unwrap_err(), Errno::LOOP);
    assert_eq!(read(&held, "linked").unwrap_err(), Errno::LOOP);
    assert!(lstat(root.join("linked")).unwrap().is_symlink());
}
#[cfg(windows)]
#[test]
fn a_read_only_file_reports_it() {
    use super::fs::fchmod;
    let (_temp, root, held) = temp();
    create(&held, "scene.md", "x").unwrap();
    let flags = OFlags::RDWR | OFlags::NOFOLLOW;
    let file = File::from(openat(&held, "scene.md", flags, Mode::empty()).unwrap());
    fchmod(&file, Mode::from_bits_truncate(0o600)).unwrap();
    assert_eq!(file.stat().unwrap().mode(), 0o600);
    fchmod(&file, Mode::from_bits_truncate(0o400)).unwrap();
    assert_eq!(file.stat().unwrap().mode(), 0o400);
    drop(file);
    let mut permissions = std::fs::metadata(root.join("scene.md"))
        .unwrap()
        .permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(root.join("scene.md"), permissions).unwrap();
}

#[test]
fn project_paths_always_use_forward_slashes() {
    let nested = std::path::Path::new("ms").join("part one").join("scene.md");
    assert_eq!(crate::project_path(&nested).unwrap(), "ms/part one/scene.md");
}
