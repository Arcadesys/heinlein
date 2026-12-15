# Persistent edit queue

Incoming edits from GitHub pull requests, editor swarms and Claude become a
lasting queue of small changes. The author works through them over time, one at
a time. Typing never invalidates a pending edit unless the exact words that edit
targets are changed.

## Why (December 2026 findings)

How **Review incoming changes** works today
(`crates/github-workspace/src/incoming.rs`, `src-tauri/src/github.rs`
`PreviewIncoming`):

1. The author must press it. Nothing runs in the background, so merged pull
   requests (for example ink-and-paint-trilogy PRs 52 to 55, merged Dec 14 and 15
   into `main`) never reach the Mac copy until someone remembers.
2. It fetches the target branch (`base_branch`, or the default branch) and does a
   three-way merge of the pinned common ancestor, the local branch head and the
   fetched head.
3. It refuses to start if the files on disk differ from the last saved local
   version (`disk_files(...) != ours` gives `Error::Changed`, shown as "The
   project, account, branch or files changed"). Any unsaved or unversioned
   typing blocks the pull.
4. It is all or nothing: `core_plan` needs every conflict resolved, then writes
   every changed file in one transaction and records a merge commit.
5. State lives in the app's private `github-state-v1/<workspace>` folder: the
   registry entry (`head_oid`, `base_oid`, `remote_oid`), receipts, and
   `incoming-transaction.json` for crash recovery.

So main's merges did not appear because the pull is manual, and when it is run
it is blocked by any local edit that is not saved as a local version. If the Mac
copy's pinned base is not an ancestor of `main` (rewritten history), the pull
also stops with the same generic message. Which of these applied on Austen's Mac
needs a look at that workspace's registry entry; the code paths are as above.

## Model

Each queue item (`studio/src/editQueue/model.ts`):

| Field | Meaning |
| --- | --- |
| `file` | Manuscript path, e.g. `ms/bait-and-switch/04-chapter-4/01-chapter-4.md` |
| `chapter` | Chapter title, for filtering |
| `anchor` | `{target, before, after}`: the exact words plus up to 60 characters of context on each side, cut at word edges |
| `replacement` | New text, or `null` for a question with no text fix |
| `source` | `{kind: github, swarm or claude, label, ref}`, e.g. "PR #52", "Pacing" |
| `reason` | Why: PR title, editor's note, Claude's explanation |
| `decision` | `pending`, `accepted` or `rejected` (stored) |
| `appliedText` | What the author actually applied after "Edit, then accept" |
| `skips` | Skipped items go to the back of the line |

**Stale is computed, never stored.** Every time the queue is shown, each pending
item is looked up again in the current text (including unsaved typing):

1. Find every exact copy of `target` (or a copy that differs only in whitespace,
   for rewrapped lines).
2. One copy: found. Several: the copy whose surroundings best match `before`
   and `after` wins (exact characters first, then shared words, so typing right
   next to the edit does not lose it). If no copy clearly wins, the item is
   ambiguous and shown as stale with that reason.
3. No copy, but the replacement already sits in the same context: the edit is
   already applied (merged twice, or accepted another way). Accepting it just
   records the decision.
4. Otherwise the target words changed: **stale**. Stale items stay in the queue,
   after the pending ones, with "Your text changed here". They can be rejected or
   skipped, never applied blindly. If the author undoes the change, the item is
   pending again.

Insertions anchor to the seam between `before` and `after`; either side alone is
enough to find it, so a neighbouring accepted edit does not strand it.

Item ids are a hash of file, anchor and replacement, so ingesting the same PR
twice never makes duplicates. Two editors proposing different fixes for the same
words become two items; accepting one changes the words, so the other turns
stale and is shown for a decision rather than dropped.

## Ingest

* **Pull request or commit** (`ingestDiff.ts`). Paragraphs are compared first,
  then changed paragraphs word by word, merging changes fewer than three words
  apart. A whole-file rewrite becomes a handful of small items. Removed
  paragraphs include their blank-line separator. Tested on PR 52's real Chapter 4
  change: 8 items, and accepting all of them reproduces the merged file exactly.
  `parseUnifiedDiff` accepts GitHub's `.diff` output for PRs that are not merged
  yet.
* **Editor swarm** (`ingestSwarm.ts`). The JSON each editor returns
  (`local-mcp` `FINDING_FORMAT`: `evidence`, `issue`, `original`, `replacement`)
  or a Markdown export. An edit whose `original` is not found exactly once is kept
  as a question, never dropped. Notes without a fix (like the 183 open Bait swarm
  notes) become questions anchored to their quoted `evidence`, or to the chapter
  when there is no quote.
* **Claude** uses the same item shape with `source.kind = 'claude'`.

Markdown export format accepted by `parseSwarmMarkdown`:

```markdown
## Chapter 4

1. Issue: Who are the twins? This is their first mention.
   Evidence: "He had halfway expected to find the twins"
   Editor: Contextual

2. Issue: Cut the telegraphing line.
   Original: "What happened instead was much, much worse."
   Replacement: ""
   Editor: Pacing
```

Labels are case-insensitive. `Quote`/`Passage` mean Evidence, `Note`/`Question`/`Why`
mean Issue, `Before`/`After`/`Fix` mean Original/Replacement. An item with no
labels is a question.

## Background sync (no manual pull)

Native (`crates/github-workspace/src/edit_queue.rs`, `github.rs`):

* `queueCheck` fetches the target branch (objects only; source, refs and the
  registry are untouched, the same as the fetch Review incoming changes already
  does) and lists first-parent commits since the queue cursor, one per merged
  PR, with each changed Markdown file's before and after text. New files,
  deleted files, `ms/manuscript.json` and commits touching more than 60 files are
  listed as `skipped`; they become whole-book notes pointing to Review incoming
  changes, so nothing is silent. At most 50 commits per check.
* `queueLoad` / `queueSave` keep the queue in
  `github-state-v1/<workspace>/edit-queue-v1.json`. `queueSave` moves the cursor
  (`edit-queue-cursor.json`) only after the items are stored. The first cursor is
  the workspace's pinned base, so the first check queues everything merged since
  the copy was last updated.
* Rewritten history stops the check with a clear message. The queue never
  reaches back past it.

Renderer (`studioQueue.ts`): checks five seconds after a GitHub project opens,
then every ten minutes, and on "Check GitHub now". Offline, signed out or a busy
GitHub action just means the next check tries again.

**How this fits with Git.** Accepting an item is ordinary typing in the open
chapter (one undo step), saved like any other change. The local branch is not
moved. When the author later runs Review incoming changes, the three-way merge
sees the same text on both sides for every accepted edit and merges it cleanly;
only rejected or edited items show up there as real differences, which is the
truth. Sending to GitHub is unchanged.

## Review screen (low vision first)

`panel.ts` and `editQueue.css`:

* One edit at a time. Large type (prose at 1.35rem, actions at 1.15rem).
* **Before (your text now)** and **After (if you accept)** are separate
  labelled blocks. Changes use strike-through and underline, and a plain-words
  line under each block ("Removed: …", "Added: …"). Paragraph breaks show as ¶.
  Nothing relies on colour.
* Keys: **A** Accept, **R** Reject, **E** Edit then accept (⌘↵ to accept your
  version, Esc to cancel), **S** Skip, **G** show in chapter, **O** open the
  chapter. Questions: **A** adds a red-pen margin note (`{==passage==}{>>note<<}`),
  **D** mark done, **R** dismiss.
* Counter: items left, how many need a fresh look, accepted, rejected. Filters
  by chapter and by source.
* Edits apply only to the open chapter; other chapters show "Open this chapter".
* The panel is a dialog beside the text; opening it never reflows the
  manuscript.

## Prototype

`studio/tests/browser/edit-queue.html` runs the real Studio editor on one
chapter beside the queue. `edit-queue.pw.ts` checks keyboard decisions, that
typing elsewhere keeps all edits pending, that changing an edit's own words makes
only that edit stale, filters, saving, axe, and no sideways scrolling at 320px.
`window.editQueueFixture.load(before, after)` loads a real chapter change.

## Not in this first version

* Local-folder projects (no GitHub copy) have no native queue store yet; the
  model and panel are storage-agnostic, so this is a small native addition.
* Importing a swarm export from Studio's menus (the parser exists; the file
  picker and an MCP `queue_findings` tool are next).
* Moving the existing whole-scene "Changes to decide" proposals into the queue.
