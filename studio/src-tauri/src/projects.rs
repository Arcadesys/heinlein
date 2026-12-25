//! Project inventory and hints, never manuscript/Git/account authority.
use crate::{id, recents::RecentStore};
use github_workspace::registry::{Registry, StateDir, Workspace};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Mutex},
    time::{Duration, Instant},
};
use tauri::Manager;
type Result<T> = std::result::Result<T, String>;
const RECORD: &str = "library-v1.json";
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RootId {
    device: u64,
    inode: u64,
}
fn root_id(path: &Path) -> Result<RootId> {
    use platform_fs::MetadataExt;
    // `is_dir` is false for a link to a folder, because this never follows one.
    let m = platform_fs::lstat(path).map_err(|_| "Writing folder is missing")?;
    if !m.is_dir() {
        return Err("Writing folder is unavailable".into());
    }
    Ok(RootId {
        device: m.dev(),
        inode: m.ino(),
    })
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Location {
    Local {
        root: PathBuf,
        identity: Option<RootId>,
    },
    Managed {
        #[serde(rename = "workspaceId")]
        workspace_id: String,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Resume {
    pub path: String,
    pub source_hash: String,
    pub scene_id: Option<String>,
    pub anchor: usize,
    pub head: usize,
    pub scroll_top: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reading_scroll_top: Option<u32>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Project {
    pub id: String,
    pub name: String,
    pub revision: u64,
    pub location: Location,
    pub resume: Option<Resume>,
    #[serde(default)]
    pub last_used: u64,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Library {
    schema_version: u32,
    revision: u64,
    legacy_imported: bool,
    #[serde(default)]
    last_opened_project_id: Option<String>,
    projects: Vec<Project>,
}
impl Default for Library {
    fn default() -> Self {
        Self {
            schema_version: 1,
            revision: 0,
            legacy_imported: false,
            last_opened_project_id: None,
            projects: vec![],
        }
    }
}
pub(crate) struct Store {
    dir: StateDir,
}
fn label(name: &str) -> Result<()> {
    if name.trim().is_empty() || name.len() > 240 || name.chars().any(char::is_control) {
        Err("Use a project name of 1–240 bytes without control characters".into())
    } else {
        Ok(())
    }
}
impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        Ok(Self {
            dir: StateDir::open(path).map_err(|_| "Project library unavailable")?,
        })
    }
    fn load(&self) -> Result<Library> {
        let v = self
            .dir
            .read::<Library>(RECORD)
            .map_err(|_| "Project library needs recovery; its original data was preserved")?
            .unwrap_or_default();
        if v.schema_version != 1 || v.projects.len() > 4096 {
            return Err("Unsupported project library; original data preserved".into());
        }
        let mut ids = std::collections::HashSet::new();
        let mut locations = std::collections::HashSet::new();
        for p in &v.projects {
            if !locations
                .insert(serde_json::to_string(&p.location).map_err(|_| "Invalid project location")?)
            {
                return Err("Duplicate project location; original library preserved".into());
            }
            if let Some(h) = &p.resume {
                if github_workspace::transport::safe_path(&h.path).is_err()
                    || h.source_hash.len() != 64
                    || !h.source_hash.bytes().all(|b| b.is_ascii_hexdigit())
                    || h.scene_id
                        .as_ref()
                        .is_some_and(|s| s.len() > 200 || s.chars().any(char::is_control))
                {
                    return Err("Invalid project resume hint; original library preserved".into());
                }
            }
            if uuid::Uuid::parse_str(&p.id).is_err()
                || !ids.insert(&p.id)
                || p.revision == 0
                || label(&p.name).is_err()
            {
                return Err("Invalid project library; original data preserved".into());
            }
        }
        Ok(v)
    }
    fn write(&self, mut v: Library) -> Result<()> {
        v.revision = v
            .revision
            .checked_add(1)
            .ok_or("Project revision exhausted")?;
        if v.projects.len() > 4096 {
            return Err("Project library is full; no project was removed".into());
        }
        self.dir.write(RECORD, &v).map_err(|_| {
            "Project metadata could not be durably saved; refresh before retrying".into()
        })
    }
    pub fn list(&self) -> Result<Vec<Project>> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut projects = self.load()?.projects;
        projects.sort_by_key(|p| std::cmp::Reverse(p.last_used));
        Ok(projects)
    }
    pub fn get(&self, id: &str) -> Result<Project> {
        self.list()?
            .into_iter()
            .find(|p| p.id == id)
            .ok_or("Unknown project".into())
    }
    pub fn last_opened(&self) -> Result<Option<String>> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        Ok(self.load()?.last_opened_project_id)
    }
    pub fn clear_last_opened(&self) -> Result<()> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut library = self.load()?;
        if library.last_opened_project_id.take().is_some() {
            self.write(library)?;
        }
        Ok(())
    }
    pub fn remember_opened(&self, id: &str) -> Result<()> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut library = self.load()?;
        if !library.projects.iter().any(|p| p.id == id) {
            return Err("Unknown project".into());
        }
        library.last_opened_project_id = Some(id.into());
        self.write(library)
    }
    fn add(v: &mut Library, location: Location, name: String) -> Result<Project> {
        if let Some(p) = v.projects.iter().find(|p| p.location == location) {
            return Ok(p.clone());
        }
        label(&name)?;
        let p = Project {
            id: id(),
            name,
            revision: 1,
            location,
            resume: None,
            last_used: v.revision + 1,
        };
        v.projects.push(p.clone());
        Ok(p)
    }
    pub fn register(&self, root: &Path, workspace: Option<&Workspace>) -> Result<Project> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut v = self.load()?;
        let location = if let Some(w) = workspace {
            Location::Managed {
                workspace_id: w.id.clone(),
            }
        } else {
            Location::Local {
                root: root.to_path_buf(),
                identity: Some(root_id(root)?),
            }
        };
        let name = workspace.map(|w| w.repo.name.clone()).unwrap_or_else(|| {
            root.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        });
        if let Some(p) = v.projects.iter_mut().find(|p| p.location == location) {
            p.revision = p
                .revision
                .checked_add(1)
                .ok_or("Project revision exhausted")?;
            p.last_used = v.revision + 1;
            let result = p.clone();
            self.write(v)?;
            return Ok(result);
        }
        let p = Self::add(&mut v, location, name)?;
        self.write(v)?;
        Ok(p)
    }
    pub fn migrate(&self, legacy: &Path, workspaces: &[Workspace], sources: &Path) -> Result<()> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut v = self.load()?;
        let mut changed = false;
        if !v.legacy_imported {
            if legacy
                .try_exists()
                .map_err(|_| "Older folder history unavailable")?
            {
                let m = std::fs::symlink_metadata(legacy)
                    .map_err(|_| "Older folder history unavailable")?;
                if !m.is_file() || m.file_type().is_symlink() || m.len() >= 65536 {
                    return Err("Older folder history needs recovery; originals preserved".into());
                }
                let old: RecentStore = serde_json::from_slice(
                    &std::fs::read(legacy).map_err(|_| "Older folder history unavailable")?,
                )
                .map_err(|_| "Older folder history needs recovery; originals preserved")?;
                if old.schema_version != 1 {
                    return Err(
                        "Older folder history version unsupported; originals preserved".into(),
                    );
                }
                for r in old.folders {
                    if !r.path.is_absolute() {
                        return Err("Older folder location is invalid; originals preserved".into());
                    }
                    let root = platform_fs::canonicalize(&r.path).unwrap_or(r.path);
                    if root.starts_with(sources) {
                        continue;
                    }
                    let identity = root_id(&root).ok();
                    Self::add(&mut v, Location::Local { root, identity }, r.name)?;
                }
            }
            v.legacy_imported = true;
            changed = true;
        }
        for w in workspaces {
            let n = v.projects.len();
            Self::add(
                &mut v,
                Location::Managed {
                    workspace_id: w.id.clone(),
                },
                w.repo.name.clone(),
            )?;
            changed |= n != v.projects.len();
        }
        if changed {
            self.write(v)?
        }
        Ok(())
    }
    pub fn update(
        &self,
        id: &str,
        revision: u64,
        name: Option<String>,
        resume: Option<Resume>,
    ) -> Result<Project> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut v = self.load()?;
        let p = v
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or("Unknown project")?;
        if p.revision != revision {
            return Err("Project settings changed in another window. Refresh and try again".into());
        }
        if let Some(n) = name {
            label(&n)?;
            p.name = n.trim().into()
        }
        if let Some(r) = resume {
            p.resume = Some(r)
        }
        p.revision = p
            .revision
            .checked_add(1)
            .ok_or("Project revision exhausted")?;
        let result = p.clone();
        self.write(v)?;
        Ok(result)
    }
    /// Take a project off the list. Files are handled by the caller.
    pub fn remove(&self, id: &str, revision: u64) -> Result<Project> {
        let _lock = self
            .dir
            .lock("library.lock")
            .map_err(|_| "Project library is busy")?;
        let mut v = self.load()?;
        let at = v
            .projects
            .iter()
            .position(|p| p.id == id)
            .ok_or("Unknown project")?;
        if v.projects[at].revision != revision {
            return Err("Project settings changed in another window. Refresh and try again".into());
        }
        let gone = v.projects.remove(at);
        if v.last_opened_project_id.as_deref() == Some(id) {
            v.last_opened_project_id = None;
        }
        self.write(v)?;
        Ok(gone)
    }
    pub fn local_root(p: &Project) -> Result<PathBuf> {
        match &p.location{Location::Local{root,identity:Some(expected)} if platform_fs::canonicalize(root).ok().as_ref()==Some(root)&&root_id(root).ok().as_ref()==Some(expected)=>Ok(root.clone()),_=>Err("The original writing folder is missing or changed. It has not been recreated or replaced".into())}
    }
}
fn store(app: &tauri::AppHandle) -> Result<Store> {
    Store::open(
        &app.path()
            .app_data_dir()
            .map_err(|_| "Project library unavailable")?
            .join("projects-v1"),
    )
}
pub(crate) fn inventory(app: &tauri::AppHandle) -> Result<(Store, Registry)> {
    let d = app
        .path()
        .app_data_dir()
        .map_err(|_| "Project library unavailable")?;
    let r = super::github::registry(app)?;
    let s = store(app)?;
    s.migrate(
        &d.join("recent-folders-v1.json"),
        &r.list()
            .map_err(|_| "Managed project registry needs recovery")?,
        &super::github::legacy_sources(&d),
    )?;
    Ok((s, r))
}
fn target(p: &Project, r: &Registry) -> Result<PathBuf> {
    match &p.location {
        Location::Local { .. } => Store::local_root(p),
        Location::Managed { workspace_id } => {
            r.reopen(workspace_id).map_err(|_| {
                "Managed writing copy unavailable or needs recovery; it was not re-cloned"
            })?;
            r.checkout(workspace_id)
                .map_err(|_| "Managed writing copy unavailable".into())
        }
    }
}
fn view(p: &Project, r: &Registry) -> serde_json::Value {
    let (kind,wid,github)=match &p.location{Location::Local{..}=>("local",None,None),Location::Managed{workspace_id}=>("managed",Some(workspace_id),r.get(workspace_id).ok().map(|w|serde_json::json!({"owner":w.repo.owner,"repository":w.repo.name,"accountId":w.account_id,"branch":w.branch})))};
    serde_json::json!({"id":p.id,"name":p.name,"revision":p.revision,"kind":kind,"workspaceId":wid,"github":github,"resume":p.resume,"unavailable":target(p,r).err()})
}
pub(crate) fn validate_resume(repo: &repository_core::Repository, h: &Resume) -> Result<()> {
    let d = repo
        .read(&h.path)
        .map_err(|_| "Last document is unavailable; open the project overview")?;
    if d.generated_compatibility || d.content_hash != h.source_hash {
        return Err("Last document changed; open it from Writing instead".into());
    }
    let text = d.text.replace("\r\n", "\n").replace('\r', "\n");
    let mut boundaries = std::collections::HashSet::from([0]);
    let mut n = 0;
    for c in text.chars() {
        n += c.len_utf16();
        boundaries.insert(n);
    }
    if !boundaries.contains(&h.anchor)
        || !boundaries.contains(&h.head)
        || h.scroll_top > 100_000_000
        || h.reading_scroll_top.is_some_and(|top| top > 100_000_000)
    {
        return Err("Last writing position is invalid; open the project overview".into());
    }
    Ok(())
}
struct OpenPlan {
    project: Project,
    root: PathBuf,
    epoch: u64,
    source: Option<String>,
    expires: Instant,
}
#[derive(Default)]
pub(crate) struct Host {
    plans: Mutex<HashMap<String, OpenPlan>>,
}
#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Request {
    List,
    Create {
        name: String,
    },
    LastOpened,
    ClearLastOpened,
    Settings {
        id: String,
    },
    PreviewOpen {
        id: String,
    },
    Activate {
        preview_id: String,
    },
    Cancel {
        preview_id: String,
    },
    Rename {
        id: String,
        revision: u64,
        name: String,
    },
    RemovalCheck {
        id: String,
    },
    Remove {
        id: String,
        revision: u64,
        move_to_trash: bool,
    },
    SaveResume {
        repository_id: String,
        project_id: String,
        revision: u64,
        resume: Resume,
    },
}
#[tauri::command]
pub(crate) async fn project_request(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request: Request,
) -> Result<serde_json::Value> {
    crate::check_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Request::Create { name } = request {
            return crate::project_creation::create(&app, &window, &name);
        }
        dispatch(&app, request)
    })
    .await
    .map_err(|_| "Project operation unavailable")?
}
fn dispatch(app: &tauri::AppHandle, request: Request) -> Result<serde_json::Value> {
    let state = app.state::<crate::BrowserState>();
    if state.quitting.load(Ordering::SeqCst) {
        return Err("Heinlein is quitting".into());
    }
    let (s, r) = inventory(app)?;
    match request {
        Request::Create { .. } => Err("Project creation requires its native window".into()),
        Request::ClearLastOpened => {
            s.clear_last_opened()?;
            Ok(serde_json::Value::Null)
        }
        Request::LastOpened => Ok(s
            .last_opened()?
            .map(|id| serde_json::json!({"id":id}))
            .unwrap_or(serde_json::Value::Null)),
        Request::List => Ok(serde_json::Value::Array(
            s.list()?.iter().map(|p| view(p, &r)).collect(),
        )),
        Request::Settings { id } => {
            let p = s.get(&id)?;
            let mut v = view(&p, &r);
            v["writingLocation"] = serde_json::json!(match &p.location {
                Location::Local { root, .. } => root.clone(),
                Location::Managed { workspace_id } => r
                    .checkout(workspace_id)
                    .map_err(|_| "Managed project unavailable")?,
            }
            .to_string_lossy());
            Ok(v)
        }
        Request::RemovalCheck { id } => {
            let p = s.get(&id)?;
            let mut v = view(&p, &r);
            v["removal"] = removal_check(app, &p, &r)?;
            Ok(v)
        }
        Request::Remove {
            id,
            revision,
            move_to_trash,
        } => {
            let _operation = state
                .github
                .operation
                .try_lock()
                .map_err(|_| "Finish the GitHub operation before removing a project")?;
            let _selection = state
                .selection_gate
                .try_lock()
                .map_err(|_| "A project switch is running. Try again in a moment")?;
            let p = s.get(&id)?;
            if p.revision != revision {
                return Err("Project changed in another window. Refresh and try again".into());
            }
            if is_current(app, &p, &r) {
                return Err(CURRENT.into());
            }
            remove(&s, &r, &p, move_to_trash, &crate::trash::move_to_trash)?;
            if let Ok(sources) = super::github::sources_root(app) {
                super::github::refresh_shortcuts(&r, &sources);
            }
            Ok(
                serde_json::json!({"removed":p.id,"movedToTrash":move_to_trash || matches!(p.location, Location::Managed{..})}),
            )
        }
        Request::Rename { id, revision, name } => {
            Ok(view(&s.update(&id, revision, Some(name), None)?, &r))
        }
        Request::Cancel { preview_id } => {
            state
                .projects
                .plans
                .lock()
                .map_err(|_| "Project switch unavailable")?
                .remove(&preview_id);
            Ok(serde_json::Value::Null)
        }
        Request::PreviewOpen { id } => {
            let _selection = state
                .selection_gate
                .try_lock()
                .map_err(|_| "A project switch is already running")?;
            if state.unsaved_changes.load(Ordering::SeqCst) {
                return Err("Keep your latest writing on this Mac before switching".into());
            }
            let p = s.get(&id)?;
            let path = target(&p, &r)?;
            let repo = repository_core::Repository::open(&path)
                .map_err(|_| "Writing folder unavailable")?;
            let _ = repo.root();
            let token = crate::id();
            let source = state
                .selected
                .lock()
                .map_err(|_| "Project unavailable")?
                .as_ref()
                .map(|s| s.id.clone());
            let plan = OpenPlan {
                project: p,
                root: path,
                epoch: state.mutation_gate.generation(),
                source,
                expires: Instant::now() + Duration::from_secs(300),
            };
            let mut plans = state
                .projects
                .plans
                .lock()
                .map_err(|_| "Project switch unavailable")?;
            plans.clear();
            plans.insert(token.clone(), plan);
            Ok(serde_json::json!({"id":token}))
        }
        Request::Activate { preview_id } => {
            let _selection = state
                .selection_gate
                .try_lock()
                .map_err(|_| "A project switch is already running")?;
            let plan = state
                .projects
                .plans
                .lock()
                .map_err(|_| "Project switch unavailable")?
                .remove(&preview_id)
                .ok_or("Project switch expired")?;
            let _mutation = state
                .mutation_gate
                .author_operation()
                .map_err(|e| e.to_string())?;
            if state.unsaved_changes.load(Ordering::SeqCst)
                || state.mutation_gate.generation() != plan.epoch
                || Instant::now() > plan.expires
                || state
                    .selected
                    .lock()
                    .map_err(|_| "Project unavailable")?
                    .as_ref()
                    .map(|s| s.id.clone())
                    != plan.source
            {
                return Err("Writing changed. Keep it locally and choose the project again".into());
            }
            let current = s.get(&plan.project.id)?;
            if current.revision != plan.project.revision
                || current.location != plan.project.location
                || target(&current, &r)? != plan.root
            {
                return Err("Project changed. Refresh the library".into());
            }
            let session = crate::select(app, plan.root)?;
            serde_json::to_value(session).map_err(|_| "Project session unavailable".into())
        }
        Request::SaveResume {
            repository_id,
            project_id,
            revision,
            resume,
        } => {
            let _selection = state
                .selection_gate
                .try_lock()
                .map_err(|_| "Project switch in progress")?;
            if state.unsaved_changes.load(Ordering::SeqCst) {
                return Err("Keep the document locally before remembering its position".into());
            }
            let p = s.get(&project_id)?;
            let path = target(&p, &r)?;
            crate::with_repository(app, &repository_id, |repo| {
                if repo.root() != path {
                    return Err("Project changed".into());
                }
                validate_resume(repo, &resume)?;
                Ok(())
            })?;
            Ok(view(
                &s.update(&project_id, revision, None, Some(resume))?,
                &r,
            ))
        }
    }
}
const CURRENT: &str = "This project is open now. Open another project or a standalone draft first, then remove this one";
fn is_current(app: &tauri::AppHandle, p: &Project, r: &Registry) -> bool {
    let state = app.state::<crate::BrowserState>();
    let Ok(selected) = state.selected.lock() else {
        return true;
    };
    let Some(selected) = selected.as_ref() else {
        return false;
    };
    let open = selected.repo.root();
    match &p.location {
        Location::Local { root, .. } => open == root.as_path(),
        Location::Managed { workspace_id } => r.checkout(workspace_id).is_ok_and(|c| open == c),
    }
}
/// What would be lost by removing this project, checked on this Mac only.
/// Heinlein does not contact GitHub here; "sent" means "sent as far as this
/// copy last knew".
fn removal_check(app: &tauri::AppHandle, p: &Project, r: &Registry) -> Result<serde_json::Value> {
    let current = is_current(app, p, r);
    let (warnings, folder) = match &p.location {
        Location::Managed { workspace_id } => (
            managed_warnings(r, workspace_id),
            r.checkout(workspace_id).ok(),
        ),
        Location::Local { root, .. } => (local_warnings(root), Some(root.clone())),
    };
    Ok(serde_json::json!({
        "current": current,
        "warnings": warnings,
        "folder": folder.map(|f| f.to_string_lossy().into_owned()),
        "folderExists": matches!(&p.location, Location::Local{root,..} if root.is_dir()) || matches!(&p.location, Location::Managed{workspace_id} if r.checkout(workspace_id).is_ok_and(|c| c.is_dir())),
    }))
}
fn managed_warnings(r: &Registry, workspace_id: &str) -> Vec<String> {
    let checked = (|| -> Result<serde_json::Value> {
        let w = r.get(workspace_id).map_err(|e| e.to_string())?;
        let root = r.open_source(workspace_id).map_err(|e| e.to_string())?;
        super::github::local_project(r, &w, &root)
    })();
    match checked {
        Err(e) => vec![format!("Heinlein could not check this GitHub copy for unsent changes ({e}). Anything not yet sent would be lost from this {}.", platform_fs::COMPUTER)],
        Ok(v) => {
            let mut out = vec![];
            if v["uncommitted"].as_bool() != Some(false) {
                out.push("This copy has changes that have not been sent to GitHub.".into());
            }
            if v["unsentVersion"].as_bool() != Some(false) {
                out.push("This copy has saved versions that have not been sent to GitHub.".into());
            }
            out
        }
    }
}
fn local_warnings(root: &Path) -> Vec<String> {
    if !root.is_dir() {
        return vec![];
    }
    let Ok(repo) = git2::Repository::discover(root) else {
        return vec![format!("This folder is not connected to Git or GitHub. Its writing may exist only on this {}.", platform_fs::COMPUTER)];
    };
    let mut out = vec![];
    let workdir = repo
        .workdir()
        .and_then(|w| platform_fs::canonicalize(w).ok());
    let prefix = workdir
        .as_ref()
        .and_then(|w| root.strip_prefix(w).ok())
        .map(Path::to_path_buf)
        .unwrap_or_default();
    if !prefix.as_os_str().is_empty() {
        let name = workdir
            .as_ref()
            .and_then(|w| w.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        out.push(format!("This folder is inside a larger Git repository ({name}). Moving it to the {} shows up there as deleted files.", platform_fs::TRASH));
    }
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false);
    if !prefix.as_os_str().is_empty() {
        opts.pathspec(prefix.to_string_lossy().replace('\\', "/"));
    }
    match repo.statuses(Some(&mut opts)) {
        Ok(st) if !st.is_empty() => out.push(format!(
            "{} file{} changed and not committed, so not on GitHub.",
            st.len(),
            if st.len() == 1 { " has" } else { "s have" }
        )),
        Ok(_) => {}
        Err(_) => out.push("Heinlein could not check this folder for uncommitted changes.".into()),
    }
    let upstream = repo.head().ok().and_then(|h| {
        let name = h.shorthand().ok()?.to_owned();
        let local = h.target()?;
        let up = repo
            .find_branch(&name, git2::BranchType::Local)
            .ok()?
            .upstream()
            .ok()?;
        Some((local, up.get().target()?))
    });
    match upstream {
        None => out.push("This folder's current branch is not linked to a GitHub branch, so Heinlein cannot confirm it was pushed.".into()),
        Some((local, remote)) => match repo.graph_ahead_behind(local, remote) {
            Ok((0, _)) => {}
            Ok((ahead, _)) => out.push(format!(
                "{ahead} commit{} not been pushed to GitHub.",
                if ahead == 1 { " has" } else { "s have" }
            )),
            Err(_) => out.push("Heinlein could not compare this folder with GitHub.".into()),
        },
    }
    out
}
/// Remove a project from the list and, where asked, move its folder to the
/// Trash. Managed GitHub copies always go to the Trash: they belong to
/// Heinlein, and the GitHub repository itself is never touched.
fn remove(
    s: &Store,
    r: &Registry,
    p: &Project,
    move_to_trash: bool,
    trash: &dyn Fn(&Path) -> Result<()>,
) -> Result<()> {
    match &p.location {
        Location::Local { root, .. } => {
            if move_to_trash && root.exists() {
                Store::local_root(p)?;
                trash(root)?;
            }
            s.remove(&p.id, p.revision)?;
        }
        Location::Managed { workspace_id } => {
            let checkout = r.checkout(workspace_id).map_err(|e| e.to_string())?;
            if checkout.exists() {
                trash(&checkout)?;
            }
            match r.forget(workspace_id) {
                Ok(_) | Err(github_workspace::Error::Missing) => {}
                Err(e) => {
                    return Err(format!(
                        "The writing copy was moved to the {}, but Heinlein could not finish removing the project ({e}). Try Remove again.", platform_fs::TRASH
                    ))
                }
            }
            if let Ok(private) = r.directory(workspace_id) {
                if private.path().exists() {
                    let _ = trash(private.path());
                }
            }
            s.remove(&p.id, p.revision)?;
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    fn setup() -> (TempDir, Store, PathBuf) {
        let t = TempDir::new().unwrap();
        let root = platform_fs::canonicalize(t.path()).unwrap();
        let s = Store::open(&root.join("private-library")).unwrap();
        (t, s, root)
    }
    fn folder(root: &Path, name: &str) -> PathBuf {
        let p = root.join(name);
        std::fs::create_dir(&p).unwrap();
        std::fs::write(p.join("scene.md"), "A — e\u{301} 🦊\r\nB\nC\r\n").unwrap();
        p
    }
    fn workspace(id: &str, account: u64) -> Workspace {
        Workspace {
            id: id.into(),
            repo: github_workspace::RepoInfo {
                id: account + 100,
                owner: format!("writer{account}"),
                name: "Novel".into(),
                private: true,
                default_branch: "main".into(),
                installation_id: account,
            },
            account_id: account,
            auth_binding: format!("synthetic-{account}"),
            branch: format!("story/{account}"),
            base_branch: None,
            base_oid: "a".repeat(40),
            head_oid: "a".repeat(40),
            remote_oid: None,
            pr: None,
        }
    }
    #[test]
    fn two_local_two_managed_rename_and_resume_restart() {
        let (_t, s, root) = setup();
        let a = folder(&root, "A");
        let b = folder(&root, "B");
        let p = s.register(&a, None).unwrap();
        let q = s.register(&b, None).unwrap();
        let w1 = workspace(&id(), 9);
        let w2 = workspace(&id(), 19);
        let g = s.register(&root, Some(&w1)).unwrap();
        let h = s.register(&root, Some(&w2)).unwrap();
        s.remember_opened(&h.id).unwrap();
        assert_ne!(g.id, h.id);
        assert_ne!(p.id, q.id);
        let repo = repository_core::Repository::open(&a).unwrap();
        let d = repo.read("scene.md").unwrap();
        let hint = Resume {
            path: "scene.md".into(),
            source_hash: d.content_hash,
            scene_id: None,
            anchor: 2,
            head: 2,
            scroll_top: 80,
            reading_scroll_top: Some(120),
        };
        validate_resume(&repo, &hint).unwrap();
        let p = s
            .update(
                &p.id,
                p.revision,
                Some("Novel A".into()),
                Some(hint.clone()),
            )
            .unwrap();
        drop(s);
        let s = Store::open(&root.join("private-library")).unwrap();
        assert_eq!(s.last_opened().unwrap(), Some(h.id.clone()));
        let back = s.get(&p.id).unwrap();
        assert_eq!(back.name, "Novel A");
        assert_eq!(back.resume, Some(hint));
        assert_eq!(Store::local_root(&back).unwrap(), a);
        assert_eq!(s.register(&a, None).unwrap().id, p.id);
        s.remember_opened(&p.id).unwrap();
        assert_eq!(
            Store::open(&root.join("private-library"))
                .unwrap()
                .last_opened()
                .unwrap(),
            Some(p.id.clone())
        );
        assert_eq!(s.list().unwrap().len(), 4);
        s.clear_last_opened().unwrap();
        assert_eq!(
            Store::open(&root.join("private-library"))
                .unwrap()
                .last_opened()
                .unwrap(),
            None
        );
        assert!(s.get(&p.id).unwrap().resume.is_some());
        assert_eq!(
            s.get(&g.id).unwrap().location,
            Location::Managed {
                workspace_id: w1.id
            }
        );
    }
    #[test]
    fn older_library_defaults_to_drafts_without_rewriting_history() {
        let (_t, store, root) = setup();
        let p = store.register(&folder(&root, "A"), None).unwrap();
        let path = store.dir.path().join(RECORD);
        let mut legacy: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        legacy
            .as_object_mut()
            .unwrap()
            .remove("lastOpenedProjectId");
        let bytes = serde_json::to_vec(&legacy).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        assert_eq!(store.last_opened().unwrap(), None);
        assert_eq!(store.get(&p.id).unwrap().name, "A");
        assert_eq!(std::fs::read(path).unwrap(), bytes);
        let old_resume = serde_json::json!({"path":"scene.md","sourceHash":"hash","sceneId":null,"anchor":0,"head":0,"scrollTop":42});
        assert_eq!(
            serde_json::from_value::<Resume>(old_resume)
                .unwrap()
                .reading_scroll_top,
            None
        );
    }
    #[test]
    fn migrate_dedup_retains_original_and_does_not_reimport() {
        let (_t, s, root) = setup();
        let a = folder(&root, "A");
        let legacy = root.join("recents.json");
        let bytes=serde_json::to_vec(&serde_json::json!({"schemaVersion":1,"folders":[{"id":"old","name":"A","path":a},{"id":"duplicate","name":"same","path":a},{"id":"missing","name":"Missing","path":root.join("gone")}]})).unwrap();
        std::fs::write(&legacy, &bytes).unwrap();
        s.migrate(&legacy, &[], &root.join("managed")).unwrap();
        assert_eq!(s.last_opened().unwrap(), None);
        assert_eq!(s.list().unwrap().len(), 2);
        assert_eq!(std::fs::read(&legacy).unwrap(), bytes);
        let p = s
            .list()
            .unwrap()
            .into_iter()
            .find(|p| p.name == "A")
            .unwrap();
        s.update(&p.id, p.revision, Some("Renamed".into()), None)
            .unwrap();
        s.migrate(&legacy, &[], &root.join("managed")).unwrap();
        assert_eq!(s.get(&p.id).unwrap().name, "Renamed");
    }
    #[test]
    fn stale_concurrent_cas_and_locked_library_preserve_other_entries() {
        let (_t, s, root) = setup();
        let p = s.register(&folder(&root, "A"), None).unwrap();
        let q = s.register(&folder(&root, "B"), None).unwrap();
        let other = Store::open(&root.join("private-library")).unwrap();
        other
            .update(&q.id, q.revision, Some("B2".into()), None)
            .unwrap();
        s.update(&p.id, p.revision, Some("A2".into()), None)
            .unwrap();
        assert!(other
            .update(&p.id, p.revision, Some("stale".into()), None)
            .is_err());
        assert_eq!(s.get(&q.id).unwrap().name, "B2");
        let lock = s.dir.lock("library.lock").unwrap();
        assert!(other.list().is_err());
        drop(lock);
        assert_eq!(other.list().unwrap().len(), 2);
    }
    #[test]
    fn corrupt_future_library_and_legacy_never_overwritten() {
        let (_t, s, root) = setup();
        let legacy = root.join("recents.json");
        for bytes in [
            b"{".to_vec(),
            br#"{"schemaVersion":8,"revision":0,"legacyImported":false,"projects":[]}"#.to_vec(),
        ] {
            s.dir.write_bytes(RECORD, &bytes).unwrap();
            assert!(s.list().is_err());
            assert_eq!(std::fs::read(s.dir.path().join(RECORD)).unwrap(), bytes);
        }
        std::fs::remove_file(s.dir.path().join(RECORD)).unwrap();
        std::fs::write(&legacy, b"{").unwrap();
        assert!(s.migrate(&legacy, &[], &root.join("managed")).is_err());
        assert!(!s.dir.path().join(RECORD).exists());
        assert_eq!(std::fs::read(legacy).unwrap(), b"{");
    }
    #[test]
    fn missing_replaced_or_symlink_root_never_adopted_or_created() {
        let (_t, s, root) = setup();
        let a = folder(&root, "A");
        let p = s.register(&a, None).unwrap();
        std::fs::rename(&a, root.join("original")).unwrap();
        assert!(Store::local_root(&p).is_err());
        assert!(!a.exists());
        std::fs::create_dir(&a).unwrap();
        assert!(Store::local_root(&p).is_err());
        assert_eq!(s.get(&p.id).unwrap().id, p.id);
        #[cfg(unix)]
        {
            std::fs::remove_dir(&a).unwrap();
            std::os::unix::fs::symlink(root.join("original"), &a).unwrap();
            assert!(Store::local_root(&p).is_err());
        }
    }
    #[test]
    fn resume_hash_unicode_boundary_and_missing_file_refuse_guessing() {
        let (_t, _s, root) = setup();
        let a = folder(&root, "A");
        let repo = repository_core::Repository::open(&a).unwrap();
        let d = repo.read("scene.md").unwrap();
        let mut h = Resume {
            path: "scene.md".into(),
            source_hash: d.content_hash,
            scene_id: None,
            anchor: 0,
            head: 0,
            scroll_top: 1,
            reading_scroll_top: None,
        };
        validate_resume(&repo, &h).unwrap();
        h.anchor = 8;
        assert!(validate_resume(&repo, &h).is_err());
        h.anchor = 0;
        std::fs::write(a.join("scene.md"), "external change").unwrap();
        assert!(validate_resume(&repo, &h).is_err());
        std::fs::remove_file(a.join("scene.md")).unwrap();
        assert!(validate_resume(&repo, &h).is_err());
    }
    #[test]
    fn symlink_or_failed_write_preserves_library() {
        let (_t, s, root) = setup();
        let p = s.register(&folder(&root, "A"), None).unwrap();
        let path = s.dir.path().join(RECORD);
        let before = std::fs::read(&path).unwrap();
        std::fs::rename(&path, root.join("safe.json")).unwrap();
        std::fs::create_dir(&path).unwrap();
        assert!(s
            .update(&p.id, p.revision, Some("Not persisted".into()), None)
            .is_err());
        assert_eq!(std::fs::read(root.join("safe.json")).unwrap(), before);
    }
    #[test]
    #[ignore = "subprocess helper; invoked by process_lock_and_restart"]
    fn process_library_child() {
        let path = std::env::var_os("HEINLEIN_PROJECT_TEST_ROOT").expect("isolated test root");
        let store = Store::open(Path::new(&path)).unwrap();
        if std::env::var_os("HEINLEIN_PROJECT_TEST_LOCKED").is_some() {
            assert!(store.list().err().unwrap().contains("busy"));
        } else {
            let projects = store.list().unwrap();
            assert_eq!(projects.len(), 1);
            assert_eq!(projects[0].name, "Retained after restart");
        }
    }
    #[test]
    fn process_lock_and_restart() {
        let (_t, store, root) = setup();
        let p = store.register(&folder(&root, "A"), None).unwrap();
        store
            .update(
                &p.id,
                p.revision,
                Some("Retained after restart".into()),
                None,
            )
            .unwrap();
        let child = |locked: bool| {
            let mut command = std::process::Command::new(std::env::current_exe().unwrap());
            command
                .args([
                    "--exact",
                    "projects::tests::process_library_child",
                    "--ignored",
                    "--nocapture",
                ])
                .env("HEINLEIN_PROJECT_TEST_ROOT", store.dir.path());
            if locked {
                command.env("HEINLEIN_PROJECT_TEST_LOCKED", "1");
            }
            let output = command.output().unwrap();
            assert!(
                output.status.success(),
                "child failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
        };
        let lock = store.dir.lock("library.lock").unwrap();
        child(true);
        drop(lock);
        child(false);
    }

    fn fake_trash(bin: &Path) -> impl Fn(&Path) -> Result<()> + '_ {
        move |p: &Path| {
            std::fs::create_dir_all(bin).unwrap();
            let name = format!("{}", std::fs::read_dir(bin).unwrap().count());
            std::fs::rename(p, bin.join(name)).map_err(|e| e.to_string())
        }
    }
    fn empty_registry(root: &Path) -> Registry {
        Registry::open(&root.join("gh-private"), &root.join("gh-sources")).unwrap()
    }
    #[test]
    fn remove_local_to_trash_or_list_only() {
        let (_t, s, root) = setup();
        let r = empty_registry(&root);
        let bin = root.join("bin");
        let a = folder(&root, "A");
        let b = folder(&root, "B");
        let p = s.register(&a, None).unwrap();
        let q = s.register(&b, None).unwrap();
        s.remember_opened(&p.id).unwrap();
        let stale = Project {
            revision: p.revision + 5,
            ..p.clone()
        };
        assert!(
            remove(&s, &r, &stale, false, &fake_trash(&bin)).is_err(),
            "stale revision refused"
        );
        remove(&s, &r, &p, true, &fake_trash(&bin)).unwrap();
        assert!(!a.exists());
        assert!(
            bin.join("0").join("scene.md").is_file(),
            "folder kept in Trash"
        );
        assert_eq!(s.last_opened().unwrap(), None);
        let q = s.get(&q.id).unwrap();
        remove(&s, &r, &q, false, &fake_trash(&bin)).unwrap();
        assert!(
            b.join("scene.md").is_file(),
            "list-only removal keeps files"
        );
        assert!(s.list().unwrap().is_empty());
    }
    #[test]
    fn failed_trash_keeps_the_project_listed() {
        let (_t, s, root) = setup();
        let r = empty_registry(&root);
        let a = folder(&root, "A");
        let p = s.register(&a, None).unwrap();
        let refuse = |_: &Path| -> Result<()> { Err("no Trash".into()) };
        assert!(remove(&s, &r, &p, true, &refuse).is_err());
        assert_eq!(s.list().unwrap().len(), 1);
        assert!(a.is_dir());
    }
    #[test]
    fn missing_local_folder_is_just_unlisted() {
        let (_t, s, root) = setup();
        let r = empty_registry(&root);
        let a = folder(&root, "A");
        let p = s.register(&a, None).unwrap();
        std::fs::remove_dir_all(&a).unwrap();
        let refuse = |_: &Path| -> Result<()> { panic!("nothing to trash") };
        remove(&s, &r, &p, true, &refuse).unwrap();
        assert!(s.list().unwrap().is_empty());
        assert!(local_warnings(&a).is_empty());
    }
    #[test]
    fn managed_copy_goes_to_trash_and_github_binding_is_forgotten() {
        let (_t, s, root) = setup();
        let r = empty_registry(&root);
        let w = r
            .register(
                github_workspace::RepoInfo {
                    id: 42,
                    owner: "example".into(),
                    name: "story".into(),
                    private: true,
                    default_branch: "main".into(),
                    installation_id: 7,
                },
                9,
                "00000000-0000-4000-8000-000000000009",
                |repo| {
                    let tree = github_workspace::transport::tree_from_files(
                        repo,
                        &github_workspace::transport::Files::from([(
                            "story.md".into(),
                            b"Story.\n".to_vec(),
                        )]),
                    )
                    .unwrap();
                    let tree = repo.find_tree(tree).unwrap();
                    let sig =
                        git2::Signature::new("A", "a@example.invalid", &git2::Time::new(1, 0))
                            .unwrap();
                    Ok(repo.commit(None, &sig, &sig, "base", &tree, &[]).unwrap())
                },
            )
            .unwrap();
        assert!(
            managed_warnings(&r, &w.id).is_empty(),
            "fresh copy has nothing unsent"
        );
        let checkout = r.checkout(&w.id).unwrap();
        std::fs::write(checkout.join("story.md"), "Edited.\n").unwrap();
        assert_eq!(managed_warnings(&r, &w.id).len(), 1);
        let p = s.register(&checkout, Some(&w)).unwrap();
        let bin = root.join("bin");
        remove(&s, &r, &p, false, &fake_trash(&bin)).unwrap();
        assert!(!checkout.exists());
        assert!(r.list().unwrap().is_empty());
        assert!(s.list().unwrap().is_empty());
        assert_eq!(
            std::fs::read_dir(&bin).unwrap().count(),
            2,
            "checkout and private history both in Trash"
        );
    }
    #[test]
    fn local_warnings_explain_what_is_not_on_github() {
        let (_t, _s, root) = setup();
        let plain = folder(&root, "Plain");
        assert_eq!(local_warnings(&plain).len(), 1);
        let outer = root.join("archive");
        std::fs::create_dir(&outer).unwrap();
        let repo = git2::Repository::init(&outer).unwrap();
        let inner = folder(&outer, "novel");
        let w = local_warnings(&inner);
        assert!(
            w.iter()
                .any(|m| m.contains("larger Git repository (archive)")),
            "{w:?}"
        );
        assert!(w.iter().any(|m| m.contains("1 file has changed")), "{w:?}");
        assert!(w.iter().any(|m| m.contains("not linked")), "{w:?}");
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("novel/scene.md")).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::new("A", "a@example.invalid", &git2::Time::new(1, 0)).unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "c", &tree, &[])
            .unwrap();
        std::fs::write(outer.join("elsewhere.md"), "x").unwrap();
        let w = local_warnings(&inner);
        assert!(
            !w.iter().any(|m| m.contains("changed")),
            "changes outside the project are ignored: {w:?}"
        );
    }
}
