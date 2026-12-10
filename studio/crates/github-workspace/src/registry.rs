use crate::{uuid_id, Error, RepoInfo, Result};
#[cfg(unix)]
use rustix::fs::{
    flock, mkdirat, open, openat, renameat, unlinkat, AtFlags, FlockOperation, Mode, OFlags,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
/// Private descriptor-anchored records; locks never get unlinked or replaced.
pub struct StateDir {
    path: PathBuf,
    fd: File,
}
pub struct Lock {
    file: File,
    #[cfg(unix)]
    _local: local_lock::Lease,
}
// Native commands run on separate worker threads. Queue contention inside this
// process before attempting the nonblocking OS lock; another process must still
// be refused. Key by inode so separately opened directories and hard links agree.
#[cfg(unix)]
mod local_lock {
    use super::*;
    use std::{
        collections::HashMap,
        os::unix::fs::MetadataExt,
        sync::{Arc, Condvar, Mutex, OnceLock, Weak},
        thread::{self, ThreadId},
        time::{Duration, Instant},
    };
    #[derive(Default)]
    struct Gate {
        owner: Mutex<Option<ThreadId>>,
        changed: Condvar,
    }
    pub(super) struct Lease(Arc<Gate>);
    impl Lease {
        pub(super) fn acquire(file: &File) -> Result<Self> {
            type Gates = Mutex<HashMap<(u64, u64), Weak<Gate>>>;
            static GATES: OnceLock<Gates> = OnceLock::new();
            let metadata = file.metadata()?;
            let gate = {
                let mut gates = GATES
                    .get_or_init(Default::default)
                    .lock()
                    .map_err(|_| Error::Storage)?;
                gates.retain(|_, gate| gate.strong_count() > 0);
                let entry = gates.entry((metadata.dev(), metadata.ino())).or_default();
                match entry.upgrade() {
                    Some(gate) => gate,
                    None => {
                        let gate = Arc::new(Gate::default());
                        *entry = Arc::downgrade(&gate);
                        gate
                    }
                }
            };
            let current = thread::current().id();
            let deadline = Instant::now() + Duration::from_secs(2);
            let mut owner = gate.owner.lock().map_err(|_| Error::Storage)?;
            while let Some(thread) = *owner {
                // Recursive acquisition remains an error, never a deadlock.
                if thread == current {
                    return Err(Error::Busy);
                }
                let remaining = deadline
                    .checked_duration_since(Instant::now())
                    .ok_or(Error::Busy)?;
                owner = gate
                    .changed
                    .wait_timeout(owner, remaining)
                    .map_err(|_| Error::Storage)?
                    .0;
            }
            *owner = Some(current);
            drop(owner);
            Ok(Self(gate))
        }
    }
    impl Drop for Lease {
        fn drop(&mut self) {
            if let Ok(mut owner) = self.0.owner.lock() {
                *owner = None;
                self.0.changed.notify_one();
            }
        }
    }
}
/// Proof that this registry workspace lock is already held; never recursively flock it.
pub struct WorkspaceLock {
    id: String,
    registry: PathBuf,
    _lock: Lock,
}
#[path = "metadata.rs"]
mod metadata;
impl Drop for Lock {
    fn drop(&mut self) {
        #[cfg(unix)]
        let _ = flock(&self.file, FlockOperation::Unlock);
    }
}
impl StateDir {
    #[cfg(unix)]
    pub fn open(path: &Path) -> Result<Self> {
        if !path.is_absolute() {
            return Err(Error::Storage);
        }
        let mut fd = File::from(
            open(
                "/",
                OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|_| Error::Storage)?,
        );
        for part in path.components() {
            if let std::path::Component::Normal(name) = part {
                match mkdirat(&fd, name, Mode::from_bits_truncate(0o700)) {
                    Ok(()) => {}
                    Err(e) if e == rustix::io::Errno::EXIST => {}
                    _ => return Err(Error::Storage),
                }
                fd = File::from(
                    openat(
                        &fd,
                        name,
                        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                        Mode::empty(),
                    )
                    .map_err(|_| Error::Storage)?,
                );
            }
        }
        let value = Self {
            path: path.to_owned(),
            fd,
        };
        value.check()?;
        Ok(value)
    }
    #[cfg(not(unix))]
    pub fn open(_: &Path) -> Result<Self> {
        Err(Error::Unsupported)
    }
    pub fn path(&self) -> &Path {
        &self.path
    }
    pub fn child(&self, id: &str) -> Result<Self> {
        uuid_id(id)?;
        self.check()?;
        Self::open(&self.path.join(id))
    }
    pub fn check(&self) -> Result<()> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let a = self.fd.metadata()?;
            // Re-open every ancestor without following symlinks, not just the
            // leaf. Keep all reads/writes bound to the originally opened inode.
            let mut current = File::from(
                open(
                    "/",
                    OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
                    Mode::empty(),
                )
                .map_err(|_| Error::Storage)?,
            );
            for part in self.path.components() {
                if let std::path::Component::Normal(name) = part {
                    current = File::from(
                        openat(
                            &current,
                            name,
                            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                            Mode::empty(),
                        )
                        .map_err(|_| Error::Storage)?,
                    );
                }
            }
            let b = current.metadata()?;
            if !b.is_dir()
                || a.ino() != b.ino()
                || a.dev() != b.dev()
                || b.uid() != rustix::process::geteuid().as_raw()
                || b.mode() & 0o077 != 0
            {
                return Err(Error::Storage);
            }
        }
        Ok(())
    }
    fn name(name: &str) -> Result<()> {
        if name.is_empty()
            || name.len() > 128
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
            || name == ".."
            || name == "."
        {
            Err(Error::Storage)
        } else {
            Ok(())
        }
    }
    #[cfg(unix)]
    pub fn lock(&self, name: &str) -> Result<Lock> {
        Self::name(name)?;
        self.check()?;
        let fd = File::from(
            openat(
                &self.fd,
                name,
                OFlags::RDWR
                    | OFlags::CREATE
                    | OFlags::NOFOLLOW
                    | OFlags::CLOEXEC
                    | OFlags::NONBLOCK,
                Mode::from_bits_truncate(0o600),
            )
            .map_err(|_| Error::Storage)?,
        );
        if !fd.metadata()?.is_file() {
            return Err(Error::Storage);
        }
        let local = local_lock::Lease::acquire(&fd)?;
        flock(&fd, FlockOperation::NonBlockingLockExclusive).map_err(|error| {
            if error == rustix::io::Errno::WOULDBLOCK {
                Error::Busy
            } else {
                Error::Storage
            }
        })?;
        self.check()?;
        Ok(Lock {
            file: fd,
            _local: local,
        })
    }
    #[cfg(not(unix))]
    pub fn lock(&self, _: &str) -> Result<Lock> {
        Err(Error::Unsupported)
    }
    #[cfg(unix)]
    pub fn read<T: DeserializeOwned>(&self, name: &str) -> Result<Option<T>> {
        Self::name(name)?;
        self.check()?;
        let fd = match openat(
            &self.fd,
            name,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
        ) {
            Ok(f) => File::from(f),
            Err(e) if e == rustix::io::Errno::NOENT => return Ok(None),
            _ => return Err(Error::Storage),
        };
        if !fd.metadata()?.is_file() || fd.metadata()?.len() > 8 * 1024 * 1024 {
            return Err(Error::Storage);
        }
        let mut bytes = Vec::new();
        fd.take(8 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
        self.check()?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err(Error::Storage);
        }
        Ok(Some(serde_json::from_slice(&bytes)?))
    }
    #[cfg(not(unix))]
    pub fn read<T: DeserializeOwned>(&self, _: &str) -> Result<Option<T>> {
        Err(Error::Unsupported)
    }
    pub fn write<T: Serialize>(&self, name: &str, value: &T) -> Result<()> {
        self.write_bytes(name, &serde_json::to_vec(value)?)
    }
    #[cfg(unix)]
    pub fn write_bytes(&self, name: &str, bytes: &[u8]) -> Result<()> {
        Self::name(name)?;
        self.check()?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err(Error::Limit);
        }
        let temp = format!("stage-{}", uuid::Uuid::new_v4());
        let result = (|| {
            let mut f = File::from(
                openat(
                    &self.fd,
                    temp.as_str(),
                    OFlags::WRONLY
                        | OFlags::CREATE
                        | OFlags::EXCL
                        | OFlags::NOFOLLOW
                        | OFlags::CLOEXEC,
                    Mode::from_bits_truncate(0o600),
                )
                .map_err(|_| Error::Storage)?,
            );
            f.write_all(bytes)?;
            f.sync_all()?;
            self.check()?;
            renameat(&self.fd, temp.as_str(), &self.fd, name).map_err(|_| Error::Storage)?;
            self.fd.sync_all()?;
            Ok(())
        })();
        if result.is_err() {
            let _ = unlinkat(&self.fd, temp.as_str(), AtFlags::empty());
        }
        result
    }
    #[cfg(not(unix))]
    pub fn write_bytes(&self, _: &str, _: &[u8]) -> Result<()> {
        Err(Error::Unsupported)
    }
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Workspace {
    pub id: String,
    pub repo: RepoInfo,
    pub account_id: u64,
    pub auth_binding: String,
    pub base_oid: String,
    #[serde(default)]
    pub base_branch: Option<String>,
    pub head_oid: String,
    pub remote_oid: Option<String>,
    pub branch: String,
    pub pr: Option<PullRequest>,
}
impl Workspace {
    /// Native target selection; the renderer names a role, never a remote ref.
    pub fn incoming_branch(&self, target: &str) -> Result<String> {
        match target {
            "feedback" => Ok(self.branch.clone()),
            "default" => Ok(self
                .base_branch
                .clone()
                .unwrap_or_else(|| self.repo.default_branch.clone())),
            _ => Err(Error::InvalidRef),
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PullRequest {
    pub number: u64,
    pub url: String,
    pub state: String,
    pub merged: bool,
    pub draft: bool,
    pub head: String,
    pub base: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Catalog {
    version: u8,
    workspaces: Vec<Workspace>,
}
pub struct Registry {
    pub state: StateDir,
    sources: PathBuf,
    identity_root: Option<PathBuf>,
}
impl Registry {
    pub fn open(state: &Path, sources: &Path) -> Result<Self> {
        Self::open_with_identity_root(state, sources, None)
    }
    pub fn open_with_identity_root(state: &Path, sources: &Path, identity_root: Option<PathBuf>) -> Result<Self> {
        let state = StateDir::open(state)?;
        let sources = StateDir::open(sources)?;
        if state.path().starts_with(sources.path()) || sources.path().starts_with(state.path()) {
            return Err(Error::Storage);
        }
        Ok(Self {
            state,
            sources: sources.path().to_owned(),
            identity_root,
        })
    }
    // Only an explicitly marked fresh, unpublished opening is disposable. Take
    // its existing workspace lock before catalog lock; a live opener is skipped.
    fn cleanup_openings(&self) -> Result<()> {
        self.state.check()?;
        for (count, entry) in fs::read_dir(self.state.path())?.enumerate() {
            if count >= 1024 {
                return Err(crate::transport::budget(
                    "opening recovery",
                    "private entries",
                    count + 1,
                    1024,
                ));
            }
            let entry = entry?;
            let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if uuid_id(&id).is_err() {
                continue;
            }
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let dir = self.directory(&id)?;
            let _workspace = match dir.lock("workspace.lock") {
                Ok(lock) => lock,
                Err(Error::Busy) => continue,
                Err(e) => return Err(e),
            };
            let marker = dir.read::<String>("opening-id-v1.json")?;
            if marker.as_deref() != Some(&id) {
                continue;
            }
            let _catalog = self.state.lock("catalog.lock")?;
            if self.read()?.iter().any(|w| w.id == id) {
                continue;
            }
            self.state.check()?;
            dir.check()?;
            // No preexisting unmarked store, registered checkout or branch-stage
            // directory is eligible. Unknown failures preserve the marker/data.
            for path in [
                self.sources.join(format!("opening-{id}")),
                self.checkout(&id)?,
            ] {
                if path.exists() {
                    if fs::symlink_metadata(&path)?.file_type().is_symlink() {
                        return Err(Error::Storage);
                    }
                    fs::remove_dir_all(path)?;
                }
            }
            fs::File::open(&self.sources)?.sync_all()?;
            fs::remove_dir_all(dir.path())?;
            fs::File::open(self.state.path())?.sync_all()?;
        }
        Ok(())
    }
    pub fn list(&self) -> Result<Vec<Workspace>> {
        let _lock = self.state.lock("catalog.lock")?;
        self.read()
    }
    fn read(&self) -> Result<Vec<Workspace>> {
        let c = self
            .state
            .read::<Catalog>("registry-v1.json")?
            .unwrap_or(Catalog {
                version: 1,
                workspaces: vec![],
            });
        if c.version != 1 || c.workspaces.len() > 128 {
            return Err(Error::Storage);
        }
        let mut ids = std::collections::HashSet::new();
        for w in &c.workspaces {
            uuid_id(&w.id)?;
            uuid_id(&w.auth_binding)?;
            w.repo.validate()?;
            crate::transport::valid_ref(&w.branch)?;
            git2::Oid::from_str(&w.head_oid)?;
            git2::Oid::from_str(&w.base_oid)?;
            if let Some(base) = &w.base_branch {
                crate::transport::valid_ref(base)?;
            }
            if w.account_id == 0 || !ids.insert(w.id.clone()) {
                return Err(Error::Storage);
            }
        }
        Ok(c.workspaces)
    }
    pub fn get(&self, id: &str) -> Result<Workspace> {
        uuid_id(id)?;
        self.list()?
            .into_iter()
            .find(|w| w.id == id)
            .ok_or(Error::Missing)
    }
    pub fn workspace_lock(&self, id: &str) -> Result<WorkspaceLock> {
        Ok(WorkspaceLock {
            id: id.into(),
            registry: self.state.path().to_owned(),
            _lock: self.directory(id)?.lock("workspace.lock")?,
        })
    }
    pub fn save(&self, before: &Workspace, after: &Workspace) -> Result<()> {
        let lock = self.workspace_lock(&before.id)?;
        self.save_locked(&lock, before, after)
    }
    fn publish_new(&self, lock: &WorkspaceLock, w: &Workspace) -> Result<()> {
        self.check_workspace_lock(lock, &w.id)?;
        let _catalog = self.state.lock("catalog.lock")?;
        let mut all = self.read()?;
        if all.iter().any(|old| old.id == w.id) || crate::branches::read_book(self, w)?.is_some() {
            return Err(Error::Changed);
        }
        all.push(w.clone());
        self.state.write(
            "registry-v1.json",
            &Catalog {
                version: 1,
                workspaces: all,
            },
        )
    }
    /// Drop a workspace from the catalog so it is no longer listed or reopened.
    /// Its checkout and private Git data stay on disk; the caller decides
    /// where they go (Studio moves them to the Trash). The GitHub repository
    /// itself is never touched.
    pub fn forget(&self, id: &str) -> Result<Workspace> {
        uuid_id(id)?;
        let lock = self.workspace_lock(id)?;
        self.check_workspace_lock(&lock, id)?;
        let _catalog = self.state.lock("catalog.lock")?;
        let mut all = self.read()?;
        let at = all.iter().position(|w| w.id == id).ok_or(Error::Missing)?;
        let gone = all.remove(at);
        self.state.write(
            "registry-v1.json",
            &Catalog {
                version: 1,
                workspaces: all,
            },
        )?;
        Ok(gone)
    }
    pub fn directory(&self, id: &str) -> Result<StateDir> {
        self.state.child(id)
    }
    pub(crate) fn sources_root(&self) -> &Path {
        &self.sources
    }
    pub fn checkout(&self, id: &str) -> Result<PathBuf> {
        uuid_id(id)?;
        Ok(self.sources.join(id))
    }
    pub fn open_source(&self, id: &str) -> Result<repository_core::Repository> {
        let path = self.checkout(id)?;
        let identity = self.identity_root.as_ref().map(|root| root.join(id));
        repository_core::Repository::open_with_identity(&path, identity.as_deref())
            .map_err(|_| Error::Storage)
    }
    pub fn reopen(&self, id: &str) -> Result<(Workspace, git2::Repository)> {
        let w = self.get(id)?;
        if self.metadata_pending(id)? {
            return Err(Error::Recovery);
        }
        let dir = self.directory(id)?;
        if crate::branches::pending(self, id)?
            || crate::incoming::pending(self, id)?
            || crate::operations::branch_pending(self, id)?
            || crate::journal::receipts(&dir)?
                .iter()
                .any(|r| r.kind == "version" && r.status == "prepared")
        {
            return Err(Error::Recovery);
        }
        let source = self.checkout(id)?;
        if !source.is_dir() || fs::symlink_metadata(&source)?.file_type().is_symlink() {
            return Err(Error::Missing);
        }
        let repo = crate::transport::open(&dir, &source)?;
        if repo.head()?.target().map(|o| o.to_string()).as_deref() != Some(&w.head_oid)
            || repo.head()?.name()? != format!("refs/heads/{}", w.branch)
        {
            return Err(Error::Recovery);
        }
        Ok((w, repo))
    }
    pub fn register(
        &self,
        info: RepoInfo,
        account_id: u64,
        binding: &str,
        fetch: impl FnOnce(&git2::Repository) -> Result<git2::Oid>,
    ) -> Result<Workspace> {
        info.validate()?;
        uuid_id(binding)?;
        self.cleanup_openings()?;
        if account_id == 0 {
            return Err(Error::Account);
        }
        if let Some(w) = self.list()?.into_iter().find(|w| w.repo.id == info.id) {
            if w.account_id != account_id || w.auth_binding != binding {
                return Err(Error::Account);
            }
            if w.repo != info {
                return Err(Error::Changed);
            }
            return Ok(self.reopen(&w.id)?.0);
        }
        let id = uuid::Uuid::new_v4().to_string();
        let private = self.directory(&id)?;
        let lock = self.workspace_lock(&id)?;
        let stage = self.sources.join(format!("opening-{id}"));
        private.write("opening-id-v1.json", &id)?;
        fs::create_dir(&stage)?;
        let result = (|| {
            let repo = crate::transport::initialize(&private, &stage)?;
            let base = fetch(&repo)?;
            let tree = crate::transport::tree_files(&repo, base)?;
            crate::transport::materialize(&repo, &stage, &tree)?;
            let branch = format!("heinlein/story-{id}");
            repo.reference(
                &format!("refs/heads/{branch}"),
                base,
                false,
                "New author workspace",
            )?;
            repo.set_head(&format!("refs/heads/{branch}"))?;
            let source = self.checkout(&id)?;
            fs::rename(&stage, &source)?;
            let repo = crate::transport::open(&private, &source)?;
            drop(repo);
            let w = Workspace {
                id: id.clone(),
                repo: info,
                account_id,
                auth_binding: binding.into(),
                base_oid: base.to_string(),
                base_branch: None,
                head_oid: base.to_string(),
                remote_oid: None,
                branch,
                pr: None,
            };
            self.publish_new(&lock, &w)?;
            Ok(w)
        })();
        if result.is_err() {
            // Only this fresh unpublished UUID is eligible. An uncertain catalog
            // write or a registered workspace must retain all of its data.
            if self.list().is_ok_and(|all| !all.iter().any(|w| w.id == id)) {
                let _ = fs::remove_dir_all(&stage);
                let _ = fs::remove_dir_all(self.checkout(&id)?);
                let _ = fs::remove_dir_all(private.path());
            }
        }
        result
    }
}
