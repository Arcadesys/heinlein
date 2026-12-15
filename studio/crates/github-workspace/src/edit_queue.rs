//! Read-only source for the persistent edit queue. Lists what each new commit on
//! the target branch changed in manuscript Markdown, one entry per first-parent
//! commit (so one entry per merged pull request). It never writes source, refs or
//! the registry: the renderer turns these into anchored queue items, and the
//! author applies them one by one as ordinary edits.
use crate::{operations, transport, Error, Result};
use git2::{Oid, Repository};
use serde::{Deserialize, Serialize};

/// At most this many commits per check. Older history stays with "Review incoming changes".
pub const MAX_COMMITS: usize = 50;
/// A commit touching more Markdown files than this is structural, not an edit pass.
pub const MAX_FILES_PER_COMMIT: usize = 60;
/// Per-file text limit for queue ingest (same as the editable document limit).
pub const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueFile {
    pub path: String,
    pub before: String,
    pub after: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueCommit {
    pub commit: String,
    pub summary: String,
    pub pull_request: Option<u64>,
    pub files: Vec<QueueFile>,
    /// Changes that cannot become anchored edits (new/deleted files, manuscript.json,
    /// oversized commits). Shown to the author, who uses the full incoming review.
    pub skipped: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cursor {
    pub version: u8,
    pub branch: String,
    /// Last target-branch commit already turned into queue items.
    pub seen: String,
}

pub const CURSOR_FILE: &str = "edit-queue-cursor.json";
pub const QUEUE_FILE: &str = "edit-queue-v1.json";

/// "Merge pull request #52 from …" or a squash subject ending "(#52)".
pub fn pull_request_number(summary: &str) -> Option<u64> {
    if let Some(rest) = summary.strip_prefix("Merge pull request #") {
        return rest
            .split(|c: char| !c.is_ascii_digit())
            .next()?
            .parse()
            .ok();
    }
    let open = summary.trim_end().strip_suffix(')')?.rfind("(#")?;
    summary.trim_end().strip_suffix(')')?[open + 2..]
        .parse()
        .ok()
}

fn text(files: &transport::Files, path: &str) -> Option<String> {
    let bytes = files.get(path)?;
    if bytes.len() > MAX_TEXT_BYTES {
        return None;
    }
    String::from_utf8(bytes.to_vec()).ok()
}

/// Commits after `seen` up to `head`, oldest first. `seen` must be an ancestor of
/// `head`; rewritten history returns `Error::Changed` and the caller resets the
/// cursor only through the full incoming review.
pub fn commits_since(repo: &Repository, seen: Oid, head: Oid) -> Result<Vec<QueueCommit>> {
    if seen == head {
        return Ok(vec![]);
    }
    if !repo.graph_descendant_of(head, seen)? {
        return Err(Error::Changed);
    }
    let mut chain = Vec::new();
    let mut at = repo.find_commit(head)?;
    loop {
        if at.id() == seen {
            break;
        }
        let parent = at.parent(0).map_err(|_| Error::Changed)?;
        chain.push((at.id(), parent.id()));
        if chain.len() > MAX_COMMITS {
            // Too far behind for an edit queue: keep the newest ones only.
            chain.truncate(MAX_COMMITS);
            break;
        }
        if parent.id() != seen && !repo.graph_descendant_of(parent.id(), seen)? {
            // First-parent line passed `seen` on a side branch: stop here.
            break;
        }
        at = parent;
    }
    chain.reverse();
    chain
        .into_iter()
        .map(|(commit, parent)| describe(repo, commit, parent))
        .collect()
}

fn describe(repo: &Repository, commit: Oid, parent: Oid) -> Result<QueueCommit> {
    let c = repo.find_commit(commit)?;
    let message = String::from_utf8_lossy(c.message_bytes()).into_owned();
    let summary = message
        .lines()
        .next()
        .unwrap_or("")
        .chars()
        .take(200)
        .collect::<String>();
    let before = transport::tree_files(repo, parent)?;
    let after = transport::tree_files(repo, commit)?;
    let mut files = Vec::new();
    let mut skipped = Vec::new();
    let changed = operations::changes(&before, &after);
    let markdown = changed
        .iter()
        .filter(|c| operations::author_path(&c.path) && c.path != "ms/manuscript.json")
        .count();
    for change in changed {
        let path = change.path;
        if !operations::author_path(&path) {
            continue;
        }
        if path == "ms/manuscript.json" {
            skipped.push("Chapter order or titles changed (ms/manuscript.json).".into());
            continue;
        }
        if markdown > MAX_FILES_PER_COMMIT {
            continue;
        }
        match (text(&before, &path), text(&after, &path)) {
            (Some(b), Some(a)) => files.push(QueueFile {
                path,
                before: b,
                after: a,
            }),
            (None, Some(_)) if !before.contains_key(&path) => {
                skipped.push(format!("New file: {path}"))
            }
            (Some(_), None) if !after.contains_key(&path) => {
                skipped.push(format!("Deleted file: {path}"))
            }
            _ => skipped.push(format!("Too large or not text: {path}")),
        }
    }
    if markdown > MAX_FILES_PER_COMMIT {
        skipped.push(format!("{markdown} manuscript files changed at once."));
    }
    Ok(QueueCommit {
        commit: commit.to_string(),
        pull_request: pull_request_number(&summary),
        summary,
        files,
        skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn commit(repo: &Repository, files: &[(&str, &str)], parents: &[Oid], message: &str) -> Oid {
        let mut index = git2::Index::new().unwrap();
        for (path, body) in files {
            let blob = repo.blob(body.as_bytes()).unwrap();
            let entry = git2::IndexEntry {
                ctime: git2::IndexTime::new(0, 0),
                mtime: git2::IndexTime::new(0, 0),
                dev: 0,
                ino: 0,
                mode: 0o100644,
                uid: 0,
                gid: 0,
                file_size: body.len() as u32,
                id: blob,
                flags: path.len() as u16,
                flags_extended: 0,
                path: path.as_bytes().to_vec(),
            };
            index.add(&entry).unwrap();
        }
        let tree = repo.find_tree(index.write_tree_to(repo).unwrap()).unwrap();
        let sig = git2::Signature::now("Example", "example@example.com").unwrap();
        let parents = parents
            .iter()
            .map(|p| repo.find_commit(*p).unwrap())
            .collect::<Vec<_>>();
        repo.commit(
            None,
            &sig,
            &sig,
            message,
            &tree,
            &parents.iter().collect::<Vec<_>>(),
        )
        .unwrap()
    }

    #[test]
    fn one_entry_per_merged_pull_request() {
        let dir = tempfile::tempdir().unwrap();
        let repo = Repository::init_bare(dir.path()).unwrap();
        let ch = "ms/book/04-chapter-4/01-chapter-4.md";
        let base = commit(
            &repo,
            &[(ch, "One.\n\nTwo worse.\n"), ("README.md", "Readme\n")],
            &[],
            "start",
        );
        let side = commit(
            &repo,
            &[(ch, "One.\n\nTwo.\n"), ("README.md", "Readme\n")],
            &[base],
            "Bait ch4: swarm edits",
        );
        let merge = commit(
            &repo,
            &[(ch, "One.\n\nTwo.\n"), ("README.md", "Readme\n")],
            &[base, side],
            "Merge pull request #52 from Arcadesys/claude/x",
        );
        let squash = commit(
            &repo,
            &[
                (ch, "One!\n\nTwo.\n"),
                ("README.md", "Readme\n"),
                ("ms/new.md", "New\n"),
            ],
            &[merge],
            "Bait: sync build (#54)",
        );
        let got = commits_since(&repo, base, squash).unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].pull_request, Some(52));
        assert_eq!(
            got[0].files,
            vec![QueueFile {
                path: ch.into(),
                before: "One.\n\nTwo worse.\n".into(),
                after: "One.\n\nTwo.\n".into()
            }]
        );
        assert_eq!(got[1].pull_request, Some(54));
        assert_eq!(got[1].files.len(), 1);
        assert_eq!(got[1].skipped, vec!["New file: ms/new.md".to_string()]);
        assert!(commits_since(&repo, squash, squash).unwrap().is_empty());
    }

    #[test]
    fn rewritten_history_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let repo = Repository::init_bare(dir.path()).unwrap();
        let a = commit(&repo, &[("ms/a.md", "A\n")], &[], "a");
        let b = commit(&repo, &[("ms/a.md", "B\n")], &[], "unrelated");
        assert_eq!(commits_since(&repo, a, b), Err(Error::Changed));
    }

    #[test]
    fn pull_request_numbers() {
        assert_eq!(
            pull_request_number("Merge pull request #166 from Arcadesys/claude/x"),
            Some(166)
        );
        assert_eq!(
            pull_request_number("Bait: sync build and published with ms/ (PRs 52-53) (#54)"),
            Some(54)
        );
        assert_eq!(pull_request_number("Plain commit"), None);
    }
}
