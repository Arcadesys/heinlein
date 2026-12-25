# Heinlein Studio: local manuscript drafting

An additive native desktop editor with local autosave and explicit recovery decisions. Open a local checkout or
folder, browse its files, and use a scene manifest to navigate the manuscript.
The existing Python publisher and its CLI remain unchanged.

## Illustrations

In a project scene, choose **More → Show all commands → Insert image…**.
Choose a PNG or JPEG and review the filename, dimensions, scene and insertion point.
Type the image description or mark it decorative. **Draft description with AI** sends a
metadata-free, resized copy of the selected image to OpenAI using the connected
account. Review its wording before inserting. Manual insertion works offline.

**Insert image** copies the original into the project's `assets/images/` folder
and inserts a standard relative Markdown image link at the cursor or after selected
writing. Undo removes the insertion. Reading displays local illustrations, and
Studio previews link changes before a cross-folder move. EPUB and print PDF
exports include the images from each source scene. PNG and JPEG files may be up to
16 MiB and 24 megapixels each. GitHub's text-sharing controls do not upload them.

## Scene history

Open a project scene, then choose **More → Show all commands → Scene history…**.
Compare an earlier version with the current scene (including unsaved writing) or with
another saved version. Choose a changed passage to read both texts. **Restore this
passage** restores only the displayed change. **Choose a smaller selection** lets you
select exact words and a destination. Choose **Review selected restore…** to read the current and replacement text, or the insertion position and surrounding text. **Confirm replacement** or **Confirm insertion** applies the selection. **Back to selection** or Escape lets you revise it. Undo reverses a restore in one step.

Studio starts collecting history when it saves changes to a project Markdown file.
Versions stay in private local storage and follow the scene through renames and moves made in Studio. A new scene at the old filename starts its own history.
Each file retains its 20 most recent previous versions plus a daily version for up
to 30 earlier writing days. Standalone drafts use their existing recovery workflow.
## Text-only writing and sound

**Full screen** opens to the manuscript with the application bars and editor panels
hidden. It is under **More → The app**. **Hide controls**, under **More for the app**, also works in a window. Press Command/Ctrl+Shift+H to
hide or restore the controls, move to the top edge to reveal **Show controls**,
or Tab to that button. Escape exits full screen. Save failures and recovery
dialogs bring the controls back; hiding them never changes manuscript text.

Under **Appearance → Editor**, **Show word goal while controls are hidden** keeps
a read-only daily counter visible. It is off by default. Typewriter volume ranges
from 0% to 500%; values above 100% boost playback while the saved volume remains
unchanged until the author adjusts it. Sound choices and volume are remembered.

## One bar, one menu

The bar holds what every page needs and nothing else: the places,
the save state, **Reading**, **Heinlein** and **Find or do**.

- **Home** is the first tab, and what a relaunch opens to. It shows where you stopped,
  today's words, edits to decide and a shelf of your books. **Keep writing** has the
  keyboard, so Enter goes back to the same place on the same page.
- **Places** come first: **Plan** shows every scene as a card, **Write** is the page,
  **Edit** puts one change at a time beside its scene and says how many wait, and
  **Publish** makes the finished book. The place you are in is a filled tab.
- **The strip** along the bottom is the open book in reading order. The open chapter
  shows its scenes and the open scene is underlined. Click a scene or chapter to open
  it. Drag one to move it, or press **Alt+Left** and **Alt+Right**. In a narrow window
  or with large text, the strip shows only the open scene, its number, and a button
  for the scene before and after.
- **Find or do** (**Cmd+K**) is one box for every scene and every command. Type part of a
  name and press **Return**. It and **Heinlein** stand in the same corner in Plan, Edit
  and Publish.
- **The page** opens with its chapter and scene name. They are not part of your text, so
  they are never copied, counted or printed.
- **In Plan**, chapters are numbered, and each card says how long its scene is. Every
  chapter ends with a **New scene** card.
- **In Edit**, press **A** to accept a change or **K** to keep your words, or choose
  **Decide later**. The strip says how many decisions wait in each scene. **Hear it**
  reads the new words aloud with your computer's own voice.
- **Navigation** starts closed, because the strip and Plan hold the scenes. It still has
  files, threads and projects. Open it from Find or do or with **Cmd+\\**. Its button is in
  the bar while it is open.
- **While you type**, the bar and the scene list disappear and only your words are
  left. Move the pointer, press **Escape** or **Tab**, or use a command shortcut to
  bring them back. The bar and the strip keep their space, so the text never moves or rewraps. A
  save problem still shows. To keep the bar in view, turn off **Appearance → Editor
  → Hide everything but the words while typing**.
- **More** opens from the foot of Find or do, as **More actions**. (Without a book open,
  it is in the bar.) It sorts every other command by what it acts on: **This scene**, **This
  book** and **The app**. Each command is an icon and a name. Less
  common commands are one step further, under **Show all commands**. Press **Escape**
  or click beside the menu to close it.
- **Tabs** appear once a second document is open.
- **Edit** counts the changes to decide. Past
  decisions are always under **More → Show all commands**.

## Markdown Reading

Use **Reading** to read formatted Markdown in project documents or standalone
drafts. In a project document the button then says **Source**, which takes you back. Reading includes your current unsaved text; returning to
Source keeps your selection and undo history. Switching views does not save or
change the manuscript. Headings, emphasis, lists, quotes, links and code are
rendered with your writing appearance settings. Link destinations appear as text,
local PNG and JPEG illustrations render with their descriptions, and raw HTML stays literal. Frontmatter remains
available in Source. Resolve any pending recovery in Source first.

Reading is not a line-for-line copy of Source. Source keeps a gutter on its right
edge for passage-ask markers, so Reading's column is wider (about 64px at 100%
text size), and Reading spaces paragraphs more tightly than Source's blank
lines. The same words therefore wrap at different points in the two views. The
text itself is identical, and both views use the same font size and line height.

## Word counts

Choose **More → Word counts**, or search for it in the command palette.
The read-only dialog shows the current scene, the whole manuscript, and a group
picker with scene-by-scene totals. A group includes its nested groups; duplicate
scene titles show their source paths. Closing returns to the prior focus without
changing the editor selection or saving anything.

The manuscript boundary is its indexed source scenes, each counted once.
Reference sheets, untracked files, generated chapter exports and deleted scenes
are excluded. Unsaved text in the open scene or assembled group editor replaces
its saved count, rather than being added twice. Loading and unreadable scenes are
labelled, and **Recount saved scenes** retries reads without saving the editor.
An uninitialized library is not presented as an empty manuscript.

Counts use the existing Unicode word-like segment count of Markdown source.
Complete opening frontmatter is excluded. Punctuation, emoji and formatting marks
alone do not count; words in code and link destinations do. Reading and Source
use the same source text. This feature does not change the separate daily-growth
credit rules or write manuscript data.

## Preferences and daily progress

The daily counter stays directly available in the writing header. Its width is
reserved so growing counts do not move or resize the writer; large counts use a
compact display with exact totals in the accessible label and tooltip.

Native Studio loads preferences before mounting the editor. Appearance, fonts,
zoom, navigation, accepted custom themes, the daily target/progress and sound
choice/volume live in one versioned `preferences-v1.json` in Tauri's app-config
directory (on macOS, `~/Library/Application Support/me.thearcades.heinlein.studio/`).
Using one atomic envelope keeps the initial target and progress migration together.
The stable production bundle identifier must be retained when packaging updates.

The first launch imports only allowlisted settings from the current WebKit
profile; existing native values win. It retains the original payloads for recovery
and leaves WebKit records untouched. Writes use an OS lock, revision checks,
atomic replacement, fsync and a previous-file backup. Unreadable/future native
schemas are preserved and shown as a loading error. Failed writes stay pending,
are visibly reported, and can be retried. Closing waits for settings writes or
requires an explicit choice to close with the last saved settings after writing
has passed its existing save guards. Sound resumes after a user keypress; saved
sound preferences do not imply audio is already playing.

Browser previews continue to use localStorage. Development/RC profiles remain
separate; this migration does not guess between conflicting historical profiles.
Manuscripts, project stores, recovery, credentials, conversations and review agents
retain their existing separate stores. Preferences do not provide cross-device sync.
Native builds require Rust 1.89 or newer for OS-backed file locking.

## 1.10 release packaging

Heinlein Studio is version **1.25.0**. The independent Python
publisher remains at **0.1.0**.

On an Apple Silicon Mac, build the version-pinned app with:

```sh
cd studio
npm ci
OPENSSL_STATIC=1 npm run tauri build -- --config src-tauri/tauri.release.conf.json --bundles app --ci
```

This produces **Heinlein Studio.app**, using the stable identifier
`me.thearcades.heinlein.studio`. Release downloads include an app ZIP and a DMG.
Both contain the same self-contained app; it does not fetch or rebuild moving
main when launched. The older RC1 app uses a separate profile and identifier.

Quit every other copy of Heinlein Studio before opening the downloaded app.
Expand the ZIP, or open the DMG and copy the app to Applications. Existing managed
source-update installations in `~/Applications` should use their own updater
instead of replacing their launcher with the standalone release app. The fixed
release app does not include that source-update launcher.

Standalone apps check published GitHub releases shortly after launch and hourly
while visible. **Update available…** or **Update needs attention…** appears without
changing the manuscript layout or keyboard focus. **Heinlein Studio → Check for
Updates…** also checks explicitly. **Download and build release** explicitly downloads the published tag and builds a
separate app using Python, Git, Node/npm, Rust and Apple build tools. The result
is revealed in Finder; save and quit before copying it to Applications. Failed
builds leave the running app untouched. Release downloads are installed manually
after saving and quitting; unpublished source changes are not release updates. Managed
source installations retain their separate source check and next-launch updater.

### Update channels

**Updates…** has an **Update channel** choice. **Stable** is the default and
offers only published version tags (`vX.Y.Z`). **Canary** offers the newest build
from `main`, or a newer stable release if one overtakes it. The choice is saved with
the other app settings as `heinlein-studio-updates-v1` and is read natively before
every check, including the one shortly after launch. Canary builds are downloaded
from their release page; **Download and build release** stays stable-only.

The **Studio release builds** workflow (`.github/workflows/studio-release.yml`)
publishes both channels on a macOS runner:

- Every push to `main` replaces the rolling `canary` prerelease. Its version is the
  next patch plus the run number, for example `1.11.1-canary.42`, and its DMG is
  named `Heinlein-Studio-1.11.1-canary.42-macos-arm64.dmg`. The app reads the
  version from that name.
- To ship a stable release, bump the version, add `docs/releases/<version>.md`,
  merge, then run the workflow by hand with that version. It builds, creates the
  `v<version>` tag on the built commit and publishes the release with the ZIP, DMG
  and `SHA256SUMS`.

The build is ARM64 for Apple Silicon, ad-hoc signed, and not notarized or signed
with a Developer ID certificate. The declared packaging minimum is macOS 11;
older macOS runtime compatibility is not verified. No Intel, Linux or Windows
installer is included. Verify `SHA256SUMS` before opening a download. macOS may
require **Open Anyway** in **System Settings → Privacy & Security**.

Publisher wheel/source assets are separate from the app. Install the wheel in a
Python 3.11+ virtual environment. Python dependencies, Pandoc, and Chrome (for PDF)
are external prerequisites. Publisher source archives contain code, templates,
and package metadata; they exclude manuscripts, examples, credentials, and app
profiles. Release notes and the release manifest identify source provenance,
checks, and remaining runtime limits.

## New local projects

Open **Projects → New project…**, enter a project name, and choose the parent
folder. Confirm the displayed destination. Heinlein creates a new folder containing
an empty **First scene** and a manuscript index, then switches to that project.
Existing folders and files are never overwritten. Cancel keeps the current writing
and leaves the project name available for another attempt.

Use **Open an existing folder…** for writing that already has a folder. Creating a
project does not send anything to GitHub or copy writing out of the current project.
If an error says creation may have finished, check the displayed location and open
that existing folder before trying to create another copy.

## GitHub projects

Choose **GitHub projects…** to open an existing github.com repository as a separate
copy on this computer. Connect the Arcadesys **Heinlein Studio** GitHub App, install
it only for chosen repositories, and confirm your GitHub account. The App needs
Contents and Pull requests write access; your account also needs write access.
GitHub connection is separate from your assistant account. Credentials stay in
macOS Keychain or Linux Secret Service; no browser or plaintext fallback is used.

After confirming the account, choose **Load repositories**, then **Preview** beside
the project you want. Review its account, name and visibility before opening the
separate local copy. If none appear, use **Choose repositories for Heinlein on
GitHub**, grant only your chosen repositories, and **Refresh repository list**.
An organization may require approval or SSO. Signing in again is not needed just
to refresh access. **Open by repository URL instead** remains available. Loading,
previewing and opening a copy never sends writing to GitHub.

Continue writing offline. **Save a version on this computer** selects exactly which
saved writing files, author name/email and message to commit locally. **Send local
versions to GitHub** explicitly pushes the separate working branch. **Request
feedback** creates a draft pull request. Each sharing action previews its account,
visibility, branch and files and requires native confirmation. GitHub automation
may run when you send. Saving locally never means sent or published.

**Review incoming changes** previews the whole result. Conflicting passages show
Original / Your writing / GitHub writing; explicitly choose a version or write your
own result. Structure and reading order use scene identities. Save local changes
as a version before applying an incoming batch. Cancel preserves source. Interrupted
operations block reopening until explicit recovery; unknown network results have a
read-only check action and never retry automatically. After closed/merged feedback,
review the original branch before starting a fresh feedback branch.

Only existing nonempty github.com repos, ordinary Markdown and schema-v2 ms
workspaces are supported. Choose/create a working branch, commit exact saved files, send, and create a draft
or ready PR with separate confirmations. Local branches retain unsent commits.
Marking a draft ready is separate from merging. In-app merge remains unavailable
until this connection can prove no rule bypass; Open on GitHub is available.
No SSH, forks, LFS/submodules, force push, repo creation, default-branch writes or
release action. Unsafe or
unsupported source is rejected. Reopen existing managed copies without a network;
missing copies are never recloned over drafts. Technical contracts and evidence
limits are in [GitHub workspaces](../docs/architecture/studio-github-workspaces.md).
The public client ID is configured natively; an empty/invalid
`HEINLEIN_GITHUB_CLIENT_ID` disables connection without fake login. Linux builds
also require `libdbus-1-dev` and a running Secret Service for connected actions.

## Your first story

Choose **First story** for an optional guide from an idea to a publishing copy.
It can help you choose a folder and start a manuscript, or resume work already
underway. Each stage offers one next action, a readiness check and optional help.
Use a light plan or discover the story while writing. Skip stages, return to them,
or close and resume; resetting the guide asks for confirmation and leaves story
files unchanged. Progress and planning answers stay in local app data, outside
the manuscript. No checkbox edits prose or sends it to a provider.

Revision separates the story/structure pass from sentence/voice work. Optional
Heinlein Review remains advisory and runs only when requested. Proof applies to a
saved revision; later source edits clear proof and release checks. Intentional
style has no score or gate to pass.

**Preview publishing copy** prepares a new, text-only snapshot of a drafting
manuscript. Review all included scenes in order, metadata and text treatment.
Scene frontmatter, links, images and include directives require a separately
configured publishing project; the guide reports them rather than dropping them.
Groups stay organizational. Supply your own author/rights information, then set
the **Book design**: style (Plain, with no imprint branding, or FREE PLAY
Publishing), page size, body and heading fonts, large print, cover (typographic,
an image file you pick at preview, or none), copyright and title pages, subtitle
and dedication. FREE PLAY needs an explicit approval of its The Arcades branding
and preset colophon. A chosen cover image (JPEG or PNG, up to 25 MB) is copied
into the new folder; the story folder is never changed. These choices are
written into the copy's `heinlein.yaml`, so `heinlein build` follows them.

Choose an existing parent folder with the native picker. Only an additional
native confirmation creates a **new** folder with `manuscript.md`, `heinlein.yaml`
and a source-hash receipt. Existing folders/files are never replaced. Dirty,
stale, missing or unsafe source and pending recovery stop the copy. Your original
story remains authoritative; copies never synchronize in either direction.

In the new copy folder, use the separately installed existing CLI:

```sh
heinlein build
heinlein serve --host 127.0.0.1 --port 8765
```

Studio does not run these commands, share files, distribute a book or connect a
publishing account. Check the actual HTML and chosen output before sharing. PDF
needs Chrome; the other conversion formats use the existing Pandoc setup.
See [the architecture boundary](../docs/architecture/studio-ms-drafting.md).

## Run

macOS is the current validation target. Install Node.js 22+, stable Rust
(1.90+), and the official [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
including Xcode command-line tools. Linux code paths remain, but Ubuntu
compilation and runtime behavior are no longer validated.

```sh
cd studio
npm ci
npm run tauri dev
```

For an unsigned local executable: `npm run tauri build -- --no-bundle`.
The tracked [managed macOS updater](macos/README.md) provides local main-source
updates for protocol-v1 installs, with full app staging/rollback and an inherited
native lifetime lease. The legacy installation requires a separate supervised
bootstrap; automatic installation refuses it. Ad-hoc signing may require macOS
permission for existing Keychain items. This work does not change RC1 distribution.
`npm run dev` alone serves the renderer for development; a normal browser has
no repository access and displays a native-app requirement.

## Use

On relaunch, Studio reopens the last project and its last editable source document,
with the saved cursor/selection, scroll position, and Source or Reading view, and
shows **Home** over it. Unsaved writing to recover comes first, without Home.
Position metadata stays in the local project library and is flushed on native
close. Folder identity, source hash, scene identity, and recovery checks still
apply: changed or missing writing opens the project overview with a message;
an unavailable project leaves drafts and Projects usable. Earlier libraries
without a recorded last project keep the existing drafts startup. Closing from
standalone writing returns to drafts, retaining project positions for later.

Choose **Open folder** using the operating system's native folder picker. Select
your existing `writing-archive` checkout (or the Singularity Log project folder).
The File tree preserves normal directory navigation. The Manuscript view lists
supported `scene-manifest.json` files and uses manifest array order, including
volumes, chapters and scenes. Version 1 of the writing-archive scene manifest is
supported. Unsupported or invalid manifests produce an error, never a migration.

Click a document to preview its UTF-8 source. In editable Markdown, opening YAML frontmatter is tucked into a closed **Document details** disclosure with readable labels and values. **Edit source fields** reveals the original fields in the same editor; Save, Undo, recovery, and conflict handling still apply to the complete source. Comments, unknown fields, and newline bytes are preserved, never regenerated from the friendly view. Search or a selection inside hidden fields reveals them at their original positions. Backspace at the start of prose reveals hidden fields before allowing their deletion. Malformed or unterminated frontmatter remains visible. Generated/read-only files retain their raw-source preview.
Markdown scenes open in a plain-source editor with Undo, Redo, Find and explicit Save (Cmd/Ctrl+S). Generated compatibility sources remain read-only. Edits schedule local autosave after a short idle interval; Save (Cmd/Ctrl+S) flushes it immediately. Each manuscript save first stages a durable recovery snapshot. Unsaved changes prompt before navigation and close. Conflicts and write errors retain your buffer. Reopening an interrupted scene offers Restore or Discard, with both the recovery draft and current disk text available for comparison. A crash before a snapshot completes can still lose the newest keystrokes.
Large type, visible keyboard focus, semantic controls, and a high-contrast palette
are provided. Local editing and saving send nothing to an AI provider. Optional
drafting questions send only the explicitly previewed payload when you choose Send.

The writing bar shows scene and background manuscript word counts, excluding opening frontmatter. The adjustable daily goal starts at 1,000 words. Daily growth credit counts words above each scene’s earlier peak, using this computer’s local date; deleting text preserves credit, while undo/redo, recovery, and retyping to the same peak earn none. Rewrites below an earlier peak, complex replacements, and multi-cursor edits may be undercounted. Progress stays on this device. Optional synthesized typewriter sounds start off each launch.

Recent folders persist locally in the OS application-data directory, in
`recent-folders-v1.json`. Only folders previously picked in this native host may
be reopened through an opaque recent ID. Missing folders give an error; use Open
folder to locate their new location. The renderer cannot submit an arbitrary root.
No Git commit, pull, checkout or push is performed.

## Layout and keyboard

**Cmd/Ctrl+N** always starts a standalone draft, even while a project is open.
The current writing must pass its existing save/recovery checks before switching.
Use the Library’s **New scene** action to add writing to a project instead.

Standalone drafts have **Heinlein**, **Review draft**, and **Review changes**. Opening
these keeps the draft locally and prepares its own review identity, without
creating a project or sending text. Choose **Ask**, **Revise**, or
**Run review** to send the displayed text through your connected account.
Accepted revisions update only that draft, with source and writer-lease checks;
its independent copies are unchanged. Saved review history stays with the draft.

The page fills the window. Everything else floats: a status pill at the top
(scene and save state), the file browser,
manuscript outline, and scene passages in one tabbed navigation drawer on the left (Cmd/Ctrl+\
opens or closes it; Left/Right and Home/End switch tabs, Escape closes the drawer),
and Ask Heinlein as a card docked right while the page stays full width behind it.
Hover over the Manuscript tab while dragging a repository file to reveal its
existing import targets; imports still require their usual preview and confirmation.
While you type in a project document, everything but the page is hidden, and
returns when the pointer moves. Editor search, completion and IME cancellation keep
their existing Escape behavior. Typing in Ask Heinlein or settings does not hide
the controls; Reading and document changes restore them. The manuscript keeps its
position, width and line wrapping. Reduced motion uses an immediate transition.

- **Cmd/Ctrl+K** jumps to a scene, **Cmd/Ctrl+P** browses files and
  **Cmd/Ctrl+Shift+P** lists every command. Type `/` or `>` to switch scope, Tab
  cycles scopes, and Alt+↑/↓ reorders the highlighted ms/ scene through the usual
  previewed change.
- **Cmd/Ctrl+Shift+F** opens Find in manuscript, also available in the outline
  and command palette. Search literal text across the selected manuscript, with
  optional case matching. Results include the current unsaved buffer and saved
  text in other scenes. Click a result to select its exact passage; changed
  snapshots require a new search. Search is local, cancelable and bounded, with
  skipped scenes and partial results reported. **Cmd/Ctrl+F** still finds within
  the current scene. See [the search contract](../docs/architecture/studio-manuscript-search.md).
- **Cmd/Ctrl+J** captures the highlighted passage into Ask Heinlein, or opens and
  closes Ask Heinlein when nothing is highlighted. Highlighting text also shows a
  small toolbar: Ask Heinlein, Revise, and the selection's word count.
  Nothing is sent until you press Send.
- **Cmd/Ctrl+,** opens Appearance: four themes (Arcades, Midnight, Paper, High
  contrast), four accents, interface/text/monospace fonts with one-click presets
  (including Courier New), text size, line width, line spacing, fading chrome, and
  dimming all but the current paragraph. Changes apply instantly and are saved on
  this device. Lora, Inter, JetBrains Mono, Atkinson Hyperlegible (and its newer Next cut, which
  menus and buttons use unless you choose another) and OpenDyslexic
  ship with Studio, so they work offline.
- **Cmd/Ctrl+/** or **?** shows every shortcut.

## Local MCP proposals

**More → More for the app → AI connections…** connects Codex, Claude Code or Claude
Desktop to Heinlein, then lets you explicitly allow the current project for that
reusable local MCP connection. Each assistant is set up once; project access is
shared by all of them (see `crates/local-mcp/README.md`). Review the full file list in
the native confirmation. Add files individually; allowing a source from another
project replaces the selection. **Disconnect all project access** stops reads
and proposals. Project opening alone grants nothing, and unsaved buffers remain
private. Configure each assistant once with the server's `--studio-selection` launch mode;
the same running server follows confirmed project changes and invalidates old
snapshots. See the launch instructions below for the one-time setup.

The **Review changes** button lists external proposals, saved in-app suggestions,
and decision history for the selected repository. Save and resolve recovery
first. Inspect the displayed diff, then choose **Accept** once to apply it.
**Details** opens optional scene context. Changed comparisons must be refreshed
and accepted again; guarded revert retains its separate native confirmation. MCP itself can only read explicitly selected persisted
scenes and propose changes; it cannot write or approve a draft. No client is
installed or configured automatically.

Completed applies have a source-hash-guarded **Review revert** in the current Studio
session. Reverts retain the original receipt. Interrupted or uncertain operations
stop for inspection rather than replaying, and receipt JSON cannot recreate revert
authority after restart. Client/session labels remain explicitly unverified;
these records are not a complete authenticated revision ledger or release approval.

See [the local proposal contract and verification limits](../docs/architecture/studio-local-proposals.md)
and [explicit MCP server launch instructions](crates/local-mcp/README.md).

## Drafting in ms/

Choose **ms drafting**, then **Create ms manuscript** to start an explicit local
manuscript. **New scene** creates Markdown under `ms/` and opens it for writing.
The ordered pane uses stable scene IDs in `ms/manuscript.json`; reorder with drag
or the keyboard-accessible move controls without renaming files. Optional groups
and nested scene folders are supported.

**Import files…** copies individually selected Markdown files from the native
picker; native file drops use the same host-authorized copy flow. **Import
repository files…** or repository dragging moves eligible Markdown files into ms.
Every structural change has a preview and guarded Undo. Save/recovery must settle
first. External file changes invalidate stale previews and undo operations.

To draft an existing legacy piece, use **Copy legacy scenes…**. These are explicit
independent copies: the old manuscript is unchanged and the two do not synchronize.
Moving files referenced by a legacy manifest is blocked. Opening a folder never
migrates or rearranges your archive.

Directory-tree imports and asset migration are deferred. Recognized relative
asset references block directory-changing operations so their bytes are not
silently rewritten or their references knowingly broken. Incoming links elsewhere
still need author review after path changes. Publication is deferred.

**Export manuscript…** is a visible button in the Library header, the first
project action, and a command-palette entry. It opens one dialog for PDF, EPUB,
Markdown, HTML and DOCX. Group/folder actions use the same dialog with an explicit
scope label. Reference sheets are excluded by default and can be included with a
checkbox. Native legacy reading order is preserved even when the host supplies a
synthesized Library tree. Indexed folder sheets follow that same order.

The dialog captures current editor text, adds headings and omits per-sheet YAML.
Its optional author field supplies the export byline. It writes a new file outside
the source project; existing files are never replaced. No source edits or automatic
uploads occur. Conversion failures and canceled location pickers leave a retryable
dialog. Local image attachments are not bundled in this version.

**Publish** is a place, like Plan and Edit. It shows the book as printed pages,
laid out from current editor text at the real page size, and opens at the scene
you were writing. The strip turns to a scene. **Turn the page**, **Back** and the
arrow keys turn pages, and **Look closer** fills the width with one page. The page
count is close, not promised: the finished file comes from the publisher.

- **Edition:** Paperback (5 by 8 inches), Large print (6 by 9 inches, 16 point) or
  E-reader (EPUB).
- **Style:** Plain, Free Play (with its imprint page), or the project's own design
  when it has a `heinlein.yaml`. The pages show the plain style for an own design.
- **Before you print** lists edits to decide, scenes not written yet and a missing
  author name, each with a button that goes there.
- **More choices:** a break mark or the scene's title between scenes, and other
  files to make as well.

In a project of several books, Publish makes the book the open scene is in.
**Make the book** runs the same `heinlein.build` pipeline as `heinlein build` and
writes a NEW dated folder outside the project. Reference sheets and private notes
stay out, nothing is replaced and no source file is written. Choices are remembered
per book. Needs the Heinlein Python publisher and Pandoc; PDF needs Chrome.

Markdown requires no converter. Other formats use the bundled Heinlein publishing
adapter plus a locally installed Python runtime with Heinlein's dependencies and
Pandoc; PDF also requires Chrome/Chromium. The adapter reuses the existing Pandoc
and EPUB/DOCX writers and the Chrome PDF renderer, using plain manuscript styling
without publication branding or colophon pages. Chrome runs with a disposable
profile; conversions are staged privately and bounded to three minutes. Missing
converters produce an actionable error before a destination file is created.

For an isolated review build (separate application identity and user-data profile):

```sh
OPENSSL_STATIC=1 CARGO_NET_OFFLINE=true npm run tauri build -- --config src-tauri/tauri.export-preview.conf.json --bundles app --ci
```

This builds **Heinlein Studio Export Preview.app** without replacing the installed
app or importing its project/account lists. Production release configuration also
bundles the publishing adapter but retains the stable production identifier.

## Tests

```sh
npm test
npm run build
cargo test -p repository-core -p github-workspace
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
```

The core tests run without GTK/WebKit. The full workspace/native host requires
platform desktop dependencies. Validation now focuses on macOS; the automatic
security-boundary job and manual hosted fallback builds target macOS only.
A passing mocked renderer test does **not** establish native picker behavior,
macOS accessibility, or physical keyboard/screen-reader behavior.

## Boundaries

See [pass 3](../docs/architecture/studio-pass-3.md), [pass 2](../docs/architecture/studio-pass-2.md) and [the pass-1 decision](../docs/architecture/studio-pass-1.md). There is no
agent draft-write grant, publication command, or release machinery in this milestone.
The separate local MCP server supports bounded read/proposal operations only. Local editing does not implement the
future authenticated author-command protocol. Windows fails closed pending a
handle-based filesystem implementation and equivalent tests.

## Ask about a selection

Highlight one passage in an editable scene and choose **Ask about selection**.
This separate dialog prepares a question for manual copy/paste into ChatGPT and
sends nothing automatically. For connected, read-only Q&A, use the Ask Heinlein panel below. Optional nearby context
starts off and is previewed before copying. You can paste a proposed replacement,
review it, and explicitly apply it to the working draft. Changed text, selection,
scene, recovery or session state prevents stale application. The regular local
save/recovery path handles an accepted edit.

See [the selection-question contract](../docs/architecture/studio-selection-question.md)
for exact anchors, clipboard considerations and integration limits.

## Drafting questions with ChatGPT or Claude

Highlight a passage and choose the contextual **Ask Heinlein** button to open the
**Ask Heinlein** side panel with that exact selection captured. This prepares your
question; it does not send it. The panel also opens from the toolbar without
sharing any manuscript context. Choose
**Continue with ChatGPT**, review the plan-use permission in your system browser,
and choose a model available to that account. Model availability and plan eligibility
are determined by OpenAI; Heinlein does not silently switch to API-key billing.

Context starts empty. Capture a selection or the current scene only when you want
to include it, inspect the exact context/history preview, then choose **Send to
OpenAI**. You can keep writing and saving while the answer is pending. Ask returns
advice. Choose **Revise** explicitly for a proposed edit to a clean saved
selection. Review the exact pending proposal, then choose Accept
or reject it. Changed source or dirty/recovery conflicts block application. Accepted
changes keep attributed receipts and the existing guarded, same-session revert.

Sign-in and model transport live in the native host. No credential belongs in the
renderer, repository, chat transcript or browser storage. Development tests are
mocked; complete sign-in and a real question locally to verify your account.
Protected account storage currently supports macOS and Linux; other platforms
reject connection until an equivalent secure storage implementation is available.
See [drafting question boundaries](../docs/architecture/studio-drafting-questions.md).

### Using Claude instead of ChatGPT

Ask, Revise and Review can be answered by **Claude** instead. Open the
connection settings (**Account & model**), choose **Claude** under **Answer with**,
paste an Anthropic API key and choose **Save key**.

- **Keys:** create one at console.anthropic.com. Heinlein checks the key with
  Anthropic before saving it. A rejected key changes nothing.
- **Storage:** the key is kept only in this Mac's Keychain, never in your project,
  chat history or browser storage. The panel shows only its last four characters.
- **Billing:** Claude requests are billed per use to your Anthropic account. The
  ChatGPT plan allowance is not used, and Heinlein never switches billing routes
  on its own.
- **Model:** Claude Opus 5.5 is selected by default when your key offers it.
  Choose another under **Claude model**. Claude reasons before it answers, which
  uses more tokens than the visible answer.
- **Refusals:** if Anthropic's safety checks decline a passage, the request
  continues on a fallback model inside the same call. If the whole chain declines,
  you see "Claude declined to answer this request" and nothing changes.
- **Switching:** choose **ChatGPT** to switch back. **Remove key** deletes the key
  from the Keychain and returns to ChatGPT. Saved chats stay on this Mac,
  separately for each provider and model.

The same rules apply to both providers. Answers are advisory, suggestions are
unapproved until you accept them, and nothing is sent until you choose Send.
Saved reviews resume only with the provider, key and model they started with.

## Vibecode your theme

Open **Appearance → Vibecode theme**. Describe the aesthetic, review the exact
outgoing prompt, and choose **Generate theme candidate**. Generation uses the
account/model explicitly selected in Ask Heinlein and its plan allowance. Nothing
from the manuscript, selection, or conversation is included. There are no
automatic retries, model/account changes, or billing fallbacks. Connection and
empty-answer failures remain visible; issue [#22](https://github.com/Arcadesys/heinlein/issues/22)
has separate live/native acceptance requirements.

The agent returns nine opaque colour tokens and a bounded corner radius, rather
than executable CSS. Each text/status/accent colour must reach 4.5:1 against all
three backgrounds; borders must reach 3:1. The accent is the focus ring. Studio
chooses black or white primary-button text for contrast. It derives a neutral
selection fill with 3:1 contrast against the backgrounds and 4.5:1 for selected
text; palettes without room for both are rejected. Fonts, type size,
spacing, selectors, layout, logic and content cannot be changed by these tokens.
URLs, imports, arbitrary CSS, alpha colours, and additional fields are rejected.
The sample shows controls, disabled/hover/selection states, secondary text and
status colours. Review its scoped CSS and the accepted-to-candidate token diff.

**Apply theme** saves the accepted theme and its previous value together on this
device. Candidates stay in memory and are discarded on close. **Discard candidate**
keeps the accepted theme. **Revert accepted theme** swaps the saved current and
previous theme; **Reset to baseline** restores the selected built-in preset,
without changing fonts, zoom or manuscript text. Choosing a built-in theme/accent
also leaves the custom theme. A storage error leaves the accepted theme unchanged
and keeps the candidate reviewable; stale writes or preset selections from another window are visibly rejected.
Corrupt saved themes fall back to the built-in preset with a repair message.
Aesthetic descriptions and provider responses are not stored with accepted themes.

You can also give another coding agent the exact prompt, then paste its JSON
under **Use another coding agent**. Pasted output goes through the same validation
and explicit preview/apply flow. No raw agent CSS is executed.

### Repeatable browser checks

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:browser:smoke
# Core-flow regression (runs on every Studio pull request, Linux, about a minute):
npm run test:browser:regression
# Full acceptance before merging a pull request (also available on demand):
npm run test:browser:full
```

The core regression suite (`tests/browser/regression.pw.ts`, tagged `@regression`)
guards the flows writers depend on most: chapters and scenes in reading order,
typing and saving (including reopening the app and a failed save), new chapters
and scenes, the highlight box, author notes and "Have Heinlein address notes",
Ask, Revise with Accept and Keep mine, the shortcut sheet and tooltips.
Its project lives in `sessionStorage` and the AI provider is a recording mock, so
it never touches real files, accounts or models, and any request beyond the local
dev server fails the test. If your Chromium build differs from Playwright's,
set `HEINLEIN_CHROMIUM_PATH` to it.

Local validation is the default for renderer tests, builds, native lint, and
publishing. From the repository root, run `python3 tools/validate.py quick` for
renderer/build/smoke or `python3 tools/validate.py studio` for full local Studio
validation. See [the local validation runbook](../docs/testing/local-validation.md)
for prerequisites, suites, publishing goldens, and platform limits.

Full browser acceptance runs locally before pushing. The macOS hosted browser
job is an explicit manual fallback for platform comparisons. An automatic
macOS boundary-regression job preserves auth/updater/MCP/native question/proposal/
review checks. The complete macOS native build job and publishing workflow
are also manual hosted fallbacks; pushes to `main` do not repeat them. New PR
pushes cancel obsolete boundary runs. `test:theme:browser` remains an alias for
the full suite. GitHub no longer enforces browser results before merge; record
local acceptance evidence with the pull request.

The full suite includes theme checks in real Chromium at 1280px and 320px: keyboard focus,
axe contrast/semantics, sample/control states, candidate isolation, apply/revert/
reset, reload persistence, provider failure and storage failure. It also opens the
normal renderer. Generation checks use an explicitly labeled synthetic provider
in `tests/browser/fixture.html`, with the real Studio/theme implementation and
synthetic prose. That fixture has no credentials, native filesystem or paid calls
and is not part of the production build. It is not evidence of live agent answers,
native WebKit persistence, screen-reader acceptance or resolution of issue #22.

## Notes and "Have Heinlein address notes"

**Highlight to see what you can do.** In a scene or an assembled chapter,
highlighting a passage shows a small box beside it, with an icon and a name for
each action. **? Help** adds each shortcut and one line on what it does, and is
remembered. The two marks come first, and AI help follows: **Ask Heinlein ⌘J** (advice, nothing changes), **Revise ⌘⇧J**
(a proposed edit you accept or reject), and **Fix my notes ⌘⌥⇧M** when the
highlight holds a note. Escape hides the box.

**Sticky, X out.** These two marks need words to mark, so they appear beside a
highlight and nowhere else. They work in scenes and assembled chapters, and need no
AI account. To change words yourself, type over them.

- **Sticky ⌘⌥M** leaves a note on the highlighted words, or at the cursor.
- **X out ⌘⌥X** asks for the highlighted words to be removed. They stay clear
  to read, between thick red brackets: Studio stores
  `{==words==}{>>Removal requested: reason<<}`, and exports keep the words. The
  reason is optional. Open the X and choose **Keep these words** to clear it, or
  **Delete these words** to finish it. One Undo brings deleted words back.
  A highlight across paragraphs gets one X per paragraph.

**Annotate fast.** Highlight a passage and press **Cmd/Ctrl+Option+M** (or
click **Sticky**). Type the note and press **Return**. Studio marks the passage
and stores the note after it, as `{==passage==}{>>note<<}`. With nothing highlighted, the note goes at
the cursor. A note on a line of its own, as its own paragraph, speaks to the
whole scene. Notes stay in your source and are left out of every export.

**Notes in Reading.** Reading shows the same numbered tags as Source. Press a
tag to read its note. **Hide marks** at the top gives a clean page, without
notes, X marks or suggestions, and is remembered.

**One Heinlein button.** It is in the top bar of every scene and chapter, and in every draft.
It opens one panel at the side: choose what you want help with, and the answer comes in
the same place. **Back** returns to the choices. **Past conversations** lists earlier chats
and reviews. Press **Escape** or click the page to put the panel away.

**Have Heinlein address notes.** Save the scene, then choose **More → Fix my notes**
(the button shows how many notes the scene has), the command palette entry, or
**Cmd/Ctrl+Option+Shift+M**. Studio selects the annotated paragraphs (or your
highlighted passage, if it holds a note) and fills in a fixed request in
Revise mode. Nothing is sent until you send it.

The revision is notes-only. Heinlein is told to change only what each note asks
for and to fix nothing else. Studio also checks the answer: if any change touches
a paragraph without a note, the whole answer is refused and nothing is recorded.
Each note Heinlein addresses is deleted inside the same change, so accepting the
change resolves it; a note it could not address stays in place. You review the
diff in the usual proposal flow and choose **Accept** or **Reject**. The status
line says how many notes were addressed. In an assembled chapter, **Address
notes** opens the source scene under the cursor (or the first scene with notes)
and tells you how many other scenes still have notes.

## Changes to decide

Use **Changes to decide** to review one passage at a time. **Previous**, **Next**
and the numbered options let you compare suggestions without selecting or applying
them. Competing alternatives for the same passage count as one decision. **Accept**
requests the displayed change. **Decline option** dismisses just that alternative.
**Keep mine** dismisses the remaining suggestion and leaves your text intact.

**History** includes individual receipts, declined options and outdated changes.
Check any failed or uncertain result against the saved scene before retrying.
If a source fails to load, use **Try again** to refresh the incomplete list.

## Heinlein Review

### Respond to a note

Open a source scene and choose **Review**. Built-in reviewers, custom reviewers
and consolidated feedback share the same actions. You can also respond to
structured findings and suggested wording in **Ask**, or open the matching
chapter for a swarm or Claude note in the **Edit queue**. Merged GitHub changes
keep their existing review controls.

**Accept note** asks your selected writing model for a proposed
revision. **Give direction** lets you type your own solution before choosing
**Generate with my direction**. **Chat about it** opens a separate conversation
with an editable draft containing the note and passage. Send it when ready.
Review the proposed wording separately before applying it. The original review
decision stays open. If a note has no matching quote or linked change, highlight
the passage in the saved source first.

**Open review notes** reads a local JSON companion to a review PDF. Choose an
item from the list to see the question or proposed wording. Opening the file
does not send it to a provider. Each action checks the source and passage.
Reopen the notes file after restarting Studio. If a chapter changes, regenerate
its notes before requesting another fix from that file.

The file uses format `heinlein-review-1`, a book `title` and a `notes` array.
Each item contains `kind` (Question or Edit), `chapter`, project-relative Markdown
`path`, `sourceHash` (lowercase SHA-256 of the saved file), a unique verbatim
`passage`, `note`, and optionally `proposal`. Use a file smaller than 3 MB
with at most 500 notes. Studio reads these as suggestions, never as approvals.

### Run a review

Choose **Heinlein Review** in a source scene or mapped assembled chapter. Choose
editable sources versus read-only context, one to three reviewer instances and
optional author notes, then **Preview reviewer batch**. **Run Heinlein Review**
uses only your selected ChatGPT account/model, at most eight serial calls per
explicit batch. **Review chapter** continues remaining batches automatically;
manual batch reviews offer Continue. Partial results stay available. Combined
selected context is bounded to 1 MiB and 128 windows, with no silent truncation.

The consolidated versioned JSON contains exact prepared patches, comments,
locations, immutable reviewer snapshots, coverage and decisions. **Approve this change…**
applies an exact patch only after the existing native final confirmation. Choose
conflicting alternatives explicitly; unrelated suggestions remain usable after
approved byte shifts. **Reject this change** persists before dismissal, including across
reopen/restart/regenerated duplicates. Opening a saved review is read-only;
reopening its project also checks for unfinished review jobs as described below.
See [the review contract](../docs/architecture/studio-heinlein-review.md) for
limits, lineage, source safety and synthetic versus native/live evidence.

Markdown files and assembled chapters have an explicit **Reading** button that becomes **Source**,
defaulting to Source for the session. Reading formats the current text from the one
writer, using the Markdown parser the editor already ships. Raw HTML stays literal,
code never runs, images are not loaded, links do not navigate and unsafe link schemes
are labelled. Waiting review suggestions stay clickable where their exact source text is
visible; suggestions that change only markup get a **Formatting suggestion** button.
Reading has no editing selection, so Ask, Split, Undo, Redo and Find need Source. It is
bounded to 2 MiB, shows entities literally, and is not a full CommonMark renderer. Saved
references have the same control, with no suggestions or writing authority. Reading is
separate from AI answer rendering, whose links are active: manuscript text is the
author's, so Reading keeps exact source positions and never navigates.

### Open a GitHub repository

Use **Open from GitHub…** in Repository navigation (or **Choose a GitHub repository…** on the welcome page). Heinlein manages the working files on this Mac. Recent GitHub repositories reopen by their native registry identity, including offline; no local folder picker or clone path is required. **Local folders** and standalone **Drafts** remain separate.

**Saved on this Mac** acknowledges local preservation only. Save a version, review the exact files, and explicitly choose **Send** to share changes. Send history is labelled as history, never a fresh server or whole-folder synchronization check. Pending/recovery/unknown states do not imply sharing succeeded. Branch, PR and native confirmation guards remain in effect; in-app Merge remains unavailable without the existing policy proof.

Send to GitHub is a separate, explicit action beside the active repository status. It can save an exact-file local version internally, then asks for native confirmation before uploading all unsent versions. Earlier unsent files are included in the preview even when not selected for the new version. Local autosave never sends; failed or uncertain uploads retain local work and require explicit recovery/reconciliation.

AI answers and review comments render Markdown headings, emphasis, lists, quotations, code, tables, and links. Raw HTML remains visible text; embedded images show their description without fetching an image. Only HTTP, HTTPS, and email links are active. Questions, manuscript editors, context snapshots, and proposed replacement comparisons retain their exact source text.

ChatGPT connection persistence: native OAuth access/refresh/ID tokens and the
refresh replay guard are stored in macOS Keychain (Linux: Secret Service) under
`me.thearcades.heinlein.studio.chatgpt`, scoped to a hash of the stable native
auth-directory path. Non-secret registrations, account/model choices and host
identity remain in private app-data `chatgpt-auth/auth.json`. A locked one-time
migration verifies the vault write before sanitizing the old JSON. Vault failure
leaves the legacy file intact and fails closed; no plaintext fallback is used.
Migrated metadata uses schema 2 so older clients refuse it rather than overwriting
the vault-backed profile on downgrade. Back up private app-data before downgrading;
older app versions cannot use these securely stored sessions.
An interrupted cleanup uses the newer vault state, never the old refresh token.
Keep the bundle identifier, app-data path and signing identity stable across
updates. Keychain prompts/access continuity require validation with the signed
release app; synthetic tests do not exercise the user's actual Keychain.

Opening ChatGPT questions or Review restores an existing authorized connection
and verifies the saved model catalog once per process. This does not sign in,
choose a replacement model, clear usage limits or send manuscript text. Offline
or unavailable models keep Send disabled; explicit Recheck can recover.

Review workflow chunks retry transport interruptions/timeouts and transient
server failures up to three attempts with cancellation-aware backoff. Successful
chunks are persisted once and not resent. Quota/auth/invalid-output failures do
not automatically retry. After exhaustion, **Retry failed chunks** continues the
same saved review, preserving completed results. Interrupted or cancelled chunks
can resume explicitly after reopening. Recoverable invalid responses also offer
manual retry, without an automatic invalid-output retry loop. A changed capture
requires **Start a new review**, which reads current text and requires a fresh
preview/send. Opening results refreshes saved decisions without restoring highlights
invalidated by typing; use **Refresh review** explicitly to recheck those marks.

When Studio reopens the last project, or you open another project, it attempts to
finish that project's saved unfinished reviews in the background. It continues the
same review IDs with their original reviewer definitions, account and model,
keeping completed chunks, feedback and decisions. Queued or interrupted calls and
retryable temporary failures receive one recovery attempt per app session; healthy
remaining batches continue to completion. Cancelled reviews and invalid output
wait for an explicit action. Auth, quota, identity, and invalid saved-context errors
remain blocked. A failed batch or one making no progress stops
recovery rather than retrying indefinitely. A notification reports completion or
reviews needing attention, without opening Editors, changing focus or reflowing text.

Recovery does not switch accounts/models or sign in. It pauses when the connection
is unavailable, writing/recovery needs attention, or the captured source/context or
scene mapping changed. Any continuation requires unchanged captured source/context,
so finish remaining batches before applying suggestions. Ambiguous transport
failures and retries may incur additional plan usage. Nothing is automatically
applied to manuscript files.
