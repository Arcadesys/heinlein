import {withIcon} from './icons';
import {evidenceTarget, type NoteRequest} from './editorialNote';
import {createConversationContext} from './conversationContext';
import {createReviewSources} from './reviewSources';
import {createReviewPageBridge} from './reviewPageBridge';
import {planManuscriptRefresh, reconcileManuscript, resolveSplitSections, verifyFileSplit} from './manuscriptRefresh';
import {button, el, placeBefore, setText} from './studioControls';
import {createManuscriptOperations} from './manuscriptOperations';
import {createDocumentSession, type SessionHost} from './documentSession';
import {createWriterPage} from './writerPage';
import {createSourceEditor, createChapterEditor, addSourceFileActions, installNoteKeys} from './writerEditors';
import {createWritingChrome} from './writingChrome';
import {createFullScreenControl} from './fullScreenControl';
import {bindPreferenceStatus,flushPreferences} from './preferences';
import {createConversationRail} from './conversationRail';
import type {createChapterWriter} from './chapterEditing';
import {createThreadSidebar} from './threadSidebar';
import {createProjectNavigator, createWorkspaceLayout} from './workspaceLayout';
import {editorialTabs} from './editorialControls';
import {readThreads,putThread,sceneThreadScope,groupThreadScope,scopeForReview} from './threadStore';
import {createMoreMenu} from './moreMenu';
import {isMenuCommand,type MenuCommand} from './menuCommands';
import {createMarkdownExport} from './markdownExport';
import {createBookPublish} from './bookPublish';
import {createWorkspaceTabs} from './workspaceTabs';
import {REFERENCE_ACTION_MESSAGE} from './referencePane';
import {requestGitHub} from './githubRequests';
import type {GitHubLocalEvidence} from './githubTypes';
import {createProjectLifecycle} from './projectLifecycle';
import {createProjectLibrary,type ProjectResume} from './projects';
import {createRepositoryHome, documentOrigin, sharingStatus} from './repositoryHome';
import {wordCount} from './writingFeedback';
import {createWordCountDialog} from './wordCountDialog';
import './wordCounts.css';
import {createStandaloneDrafts} from './standaloneDrafts';
import {createUpdatePanel} from './updatePanel';
import {createGitHubPanel} from './githubPanel';
import {createStudioEditQueue} from './editQueue/studioQueue';
import {createFirstStory} from './firstStory';
import { createReviewPanel } from './reviewPanel';
import { createReviewerManager } from './reviewerEditor';
import {createDocumentView} from './documentView';
import {createDocumentNavigation, type LoadedDocument} from './documentNavigation';
import { createReviewMarkPublisher, reviewMarkExtension, reviewMarksIn, setReviewMarks } from './reviewMarks';
import { sceneBreaks } from './sceneNavigator';
import { rowMenu } from './rowMenu';
import {createCorkboard} from './corkboard';
import {createPlaces} from './places';
import {chapterHeading, headReader, pageHeading, sceneHeading, startsWithTitle, updatePageHeading} from './pageHeading';
import {createHome, lastWords} from './home';
import {bookOf, createSpine, readingScenes} from './spine';
import {withSummary} from './cardSummary';
import {quietDetails} from './documentDetails';
import { createNavigationDrawer } from './navigationDrawer';
import { chapterSelection, frontmatterEnd, type AssembledChapter } from './assembledChapter';
import { createManuscriptSearch, editorOffset, type SearchScope, type SearchMatch } from './manuscriptSearch';
import {Prec, StateEffect} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import { createProposalPanel } from './proposalPanel';
import {createMcpAccessPanel} from './mcpAccess';
import { createWritingPanel, type WritingSummary } from './writingPanel';
import { type createEditor, rawOffset } from './editor';
import { captureSelectionQuestion, createSelectionQuestionPanel, selectionQuestionAvailability, selectionQuestionProblem, type SelectionQuestionState } from './selectionQuestion';
import { createQuestionPanel, questionBytes, QUESTION_LIMITS } from './questionPanel';
import { createSelectionAskAction } from './selectionAsk';
import { aiConnectionReady } from './aiConnection';
import { openNoteDialog } from './noteDialog';
import { ANNOTATION_TOOLS } from './annotationTools';
import { clearMark, deleteMarked, editNote, findAuthorComments, findMarks, gotoMark, insertNote, insertRemoval, noteScope, noteTarget, removalNote, removalPassages, removalReason, type RedPenMark } from './authorComments';
import { notesExpanded, redPenOpen, setShowMarkup, showingMarkup, toggleMarginNotes } from './redPen';
import { createSelectionHint, type SelectionHintAction } from './selectionHint';
import { createDraftingPanel, REPOSITORY_DRAG_TYPE } from './draftingPanel';
import { openLibraryReviewPicker } from './libraryReviewPicker';
import { writingEntries } from './writingEntries';
import type { DraftingFileChange, DraftingState } from './localCore';
import type { LocalCore, RepositorySession, Manuscript, Document, RecoveryDraft, Chapter } from './localCore';
import { BUNDLED_FONTS, FONT_PRESETS, FONT_ROLES, applyChoices, cleanFamily, familyValue, loadChoices, saveChoices, type FontChoices } from './fonts';
import { createThemePanel } from './themePanel';
import { ACCENTS, LEADINGS, THEMES, WIDTHS, accentColor, applyAppearance, loadAppearance, saveAppearance, type Appearance } from './appearance';
import { attachMenu, type MenuItem } from './menu';
import { createBinderTree } from './binderTree';
import { createPalette, type PaletteItem, type PaletteScope } from './palette';
import { formatKeys, shortcutSheet } from './shortcuts';
import { createHelpStart, type HelpSheetOptions } from './helpSheet';
import { ZOOM_STEPS, loadZoom, saveZoom, nextZoom, shortcutAction, type ZoomAction } from './zoom';

const basename = (path: string) => path.split('/').pop() || path;
const parentPath = (path: string) => path.split('/').slice(0, -1).join('/');

// Scan raw lines once: unfinished CRLF metadata must not trigger regex
// backtracking. null means an opening fence without a closing fence.
function splitBodyStart(source: string): number | null {
  let start = source.startsWith('\uFEFF') ? 1 : 0;
  let first = true;
  while (start <= source.length) {
    let end = start;
    while (end < source.length && source[end] !== '\r' && source[end] !== '\n') end++;
    const line = source.slice(start, end).trimEnd();
    const next = end < source.length ? end + (source[end] === '\r' && source[end + 1] === '\n' ? 2 : 1) : end;
    if (first) {
      if (line !== '---') return 0;
      first = false;
    } else if (line === '---' || line === '...') return next;
    if (end === source.length) return null;
    start = next;
  }
  return null;
}

let zoomKeyHandler: ((event: KeyboardEvent) => void) | null = null;
const SAMPLE_TEXT = 'The mist hung heavy, clinging to his skin and muffling the distant hum of late-night traffic. He had been walking along the Seine, the fog hiding the river’s dark waters, his fingers threaded through his short, curly hair.';
const typingTarget = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export {AUTOSAVE_DELAY_MS, AUTOSAVE_MAX_WAIT_MS} from './documentSession';
export const SAVE_NOTICE_IDLE_MS = 5000;

export function mountStudio(root: HTMLElement, core: LocalCore) {
  // The status pill mirrors the writing panel; it is built further down, so render only once it exists.
  let wordCounts: ReturnType<typeof createWordCountDialog> | undefined;
  let chromeReady = false; let draftingStarted = false; let writingSummary: WritingSummary | null = null;
  const writing = createWritingPanel(summary => { writingSummary = summary; if (chromeReady) renderPill(); });
  let generation = 0;
  let searchScopeRevision = 0;
  let opened: Document | null = null;
  let standalone: ReturnType<typeof createStandaloneDrafts>|null=null;
  let newDraftButton: HTMLButtonElement|null=null;
  let newScenePending = false;
  let editor: ReturnType<typeof createEditor> | null = null;
  let chapterEditor: ReturnType<typeof createEditor> | null = null;
  let chapterWriter:ReturnType<typeof createChapterWriter>|null=null;
  let questions: ReturnType<typeof createSelectionQuestionPanel> | null = null;
  let draftingQuestions: ReturnType<typeof createQuestionPanel> | null = null;
  let reviewPanel: ReturnType<typeof createReviewPanel> | null = null;
  let reviewApplying = false;
  let currentChapter: AssembledChapter | null = null;
  let questionButton: HTMLButtonElement | null = null;
  let waitingSuggestion: (() => void) | null = null;
  let inlineRevisionKey = '';
  let selectionAsk: ReturnType<typeof createSelectionAskAction> | null = null;
  let noteHint: ReturnType<typeof createSelectionHint> | null = null;
  let selectionCaptureVersion = 0; let selectionCapturePending = false;
  let dirty = false;
  let edits = 0;
  let disposed = false;
  let repositoryDetached = false;
  let initialHistory:Promise<void>=Promise.resolve();
  let placedText: {repositoryId:string;path:string}|null=null;
  let structuralFocusPath:string|null=null;
  let dropUnlisten: (() => void) | null = null;
  let dropErrorUnlisten: (() => void) | null = null;
  let saveButton: HTMLButtonElement | null = null;
  let dirtyBadge: HTMLElement | null = null;
  let quitRefusedUnlisten:(()=>void)|null=null;
  let checkUpdatesUnlisten:(()=>void)|null=null;
  let menuCommandUnlisten:(()=>void)|null=null;
  let quitInProgress=false;
  let closeUnlisten: (() => void) | null = null;
  let dirtySync = Promise.resolve();
  let sharingEvidence:GitHubLocalEvidence|null=null;
  let sharingGeneration=0;
  let saveNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  let lastEditAt = -Infinity;
  let composing = false;
  let pendingSaveNotice: (() => void) | null = null;
  let visibleSaveNotice: string | null = null;
  function cancelSaveNotice() {
    if (saveNoticeTimer !== null) clearTimeout(saveNoticeTimer);
    saveNoticeTimer = null; pendingSaveNotice = null;
  }
  function noteEditing() {
    lastEditAt = Date.now(); cancelSaveNotice();
    // A resumed writing session also dismisses its own previous success notice.
    // Never dismiss errors or unrelated status messages.
    if (visibleSaveNotice && status.textContent === visibleSaveNotice) status.textContent = '';
    visibleSaveNotice = null;
  }
  function scheduleSaveNotice() {
    if (!pendingSaveNotice) return;
    if (saveNoticeTimer !== null) clearTimeout(saveNoticeTimer);
    saveNoticeTimer = setTimeout(() => {
      saveNoticeTimer = null;
      if (composing || editor?.view.compositionStarted) {
        composing = true;
        // CodeMirror can end a Safari dead-key composition without a DOM
        // compositionend event. Recheck its state instead of suppressing notices
        // forever; allow a full idle interval after observing the fallback end.
        if (!editor?.view.compositionStarted) { composing = false; lastEditAt = Date.now(); }
        scheduleSaveNotice(); return;
      }
      const show = pendingSaveNotice; pendingSaveNotice = null; show?.();
    }, composing ? 100 : Math.max(0, SAVE_NOTICE_IDLE_MS - (Date.now() - lastEditAt)));
  }
  function queueSaveNotice(path: string, epoch: number) {
    cancelSaveNotice();
    // Keep the inline save badge current; only the floating success notice waits.
    const previousStatus = status.textContent;
    pendingSaveNotice = () => {
      if (!active(epoch) || selecting || repositoryDetached || dirty || composing || status.classList.contains('error') || status.textContent !== previousStatus) return;
      visibleSaveNotice = `Saved ${path} locally`;
      status.textContent = visibleSaveNotice;
    };
    scheduleSaveNotice();
  }

  function updateSaveState() {
    const label = docSession.recoveryPending ? 'Recovery available' : docSession.saving ? 'Saving on this Mac…' : dirty ? (docSession.writePaused ? 'Unsaved · autosave paused' : 'Unsaved changes') : 'Saved on this Mac';
    if (dirtyBadge) setText(dirtyBadge, label);
    if (chromeReady) {
      const fullState=standalone?.active ? (dirty?'Keeping on this Mac…':'Kept on this Mac') : dirtyBadge ? label : opened?.generatedCompatibility ? 'Assembled chapter' : opened ? 'Read-only' : 'Nothing open';
      setText(pillSaveLabel,standalone?.active?(dirty?'Keeping':'Kept'):dirtyBadge?(docSession.recoveryPending?'Recovery':docSession.writePaused?'Paused':docSession.saving?'Saving':dirty?'Unsaved':'Saved'):opened?.generatedCompatibility?'Assembled':opened?'Read-only':'Nothing open');pillSave.setAttribute('aria-label',fullState);
      pillSave.dataset.state = !dirtyBadge ? 'idle' : docSession.recoveryPending || docSession.writePaused ? 'error' : docSession.saving ? 'saving' : dirty ? 'dirty' : 'saved';
    }
    if (saveButton) saveButton.disabled = docSession.saving || docSession.recoveryPending || !dirty;
    if (chromeReady) renderOrigin();
    draftingQuestions?.stateChanged();
    reviewPanel?.stateChanged();
    documentViews.syncRecovery();
    const marked = activeWriter()?.view;
    if (reviewPanel && marked && reviewMarksIn(marked.state).length && !reviewMarkTargets()) {setReviewMarks(marked, []); reviewPanel.marksInvalidated();}
  }
  function setDirty(value: boolean) {
    dirty = value;
    if(value){sharingEvidence=null;sharingGeneration++;}
    if (value && !standalone?.active) { firstStory?.sourceChanged(); github?.sourceChanged(); }
    updateSaveState();
    if(chromeReady)renderPill();
    dirtySync = dirtySync.then(() => { if (!disposed) return core.setUnsavedChanges(value); }).catch(error => {
      if (disposed) return;
      status.textContent = `Close protection unavailable: ${String(error)}. Keep this window open until you save.`;
      status.classList.add('error');
    });
  }
  const sessionHost: SessionHost = {
    root, updateSaveState, setDirty, cancelSaveNotice, queueSaveNotice, refreshSharing, reportError, reportDetachedRepository,
    saved(doc) {
      reference.markChanged(doc.path);
      writing.saved(repository?.projectKey ?? '', doc.path, doc.text);
    },
    get disposed() { return disposed; },
    get selecting() { return selecting; },
    get repositoryDetached() { return repositoryDetached; },
    get structuralBusy() { return operations.busy; },
    get proposalBusy() { return operations.proposing; },
    get editor() { return editor; },
    get chapterWriter() { return chapterWriter; },
    get standalone() { return standalone; },
    get repository() { return repository; },
    get opened() { return opened; },
    get currentChapter() { return currentChapter; },
    get status() { return status; },
    get edits() { return edits; },
    get dirty() { return dirty; },
    set opened(doc) { opened = doc; },
    set currentChapter(chapter) { currentChapter = chapter; },
  };
  const docSession = createDocumentSession(core, sessionHost);
  const operations = createManuscriptOperations(sessionHost, docSession, {
    dirtySync: () => dirtySync, refuseReferenceAction, lock: lockManuscript,
  });
  const {runStructural, runLibraryOrganization, runProposal, verifyStructuralBuffer} = operations;
  const {active, allowLeave, cancelAutosave, scheduleAutosave, clearRecovery, saveCurrent} = docSession;
  const unload = (event: BeforeUnloadEvent) => { if (dirty || docSession.saving || docSession.staging || operations.busy) { event.preventDefault(); event.returnValue = ''; } };
  window.addEventListener('beforeunload', unload);
  let selecting = false;
  let repository: RepositorySession | null = null;
  let fileFirstRepository = false;
  let directoryRequest = 0;
  let manuscriptRequest = 0;
  root.classList.add('studio');
  const glow = el('div', '', 'stage-glow'); glow.setAttribute('aria-hidden', 'true');
  const open = button('Open local folder…', () => { void selectRepository(() => core.pickRepository()); }, 'primary');
  open.setAttribute('aria-keyshortcuts', 'Control+O Meta+O');
  const zoomLevel = button('100%', () => setZoom('reset'), 'zoom-level');
  zoomLevel.title = 'Reset text size (Cmd/Ctrl+0)';
  const zoomGroup = el('div', '', 'zoom');
  zoomGroup.setAttribute('role', 'group');
  zoomGroup.setAttribute('aria-label', 'Text size');
  const smaller = button('A−', () => setZoom('out'), 'zoom-step');
  smaller.title = 'Smaller text (Cmd/Ctrl+−)';
  smaller.setAttribute('aria-label', 'Smaller text');
  const larger = button('A+', () => setZoom('in'), 'zoom-step');
  larger.title = 'Larger text (Cmd/Ctrl++)';
  larger.setAttribute('aria-label', 'Larger text');
  zoomGroup.append(smaller, zoomLevel, larger);
  const appearance = button('Appearance', () => { void openAppearance(); }, 'appearance');
  appearance.append(el('kbd', formatKeys('⌘,')));
  appearance.title = 'Theme, fonts, text size and spacing (Cmd/Ctrl+,)';
  appearance.setAttribute('aria-haspopup', 'dialog');
  const proposalsEntry = button('Changes to decide', () => { void openRevisions(); }, 'revisions-entry');
  withIcon(proposalsEntry, 'decide'); proposalsEntry.setAttribute('aria-haspopup', 'dialog');
  proposalsEntry.title = 'All revisions · external proposals and in-app suggestions';
  proposalsEntry.hidden = true;

  // Floating status pill: where you are, what you've written, and the way into everything else.
  let writingChrome:ReturnType<typeof createWritingChrome>|undefined;
  let fullScreenControl:ReturnType<typeof createFullScreenControl>|undefined;
  let moreMenu:ReturnType<typeof createMoreMenu>|undefined;
  const pill = el('header', '', 'status-pill chrome');
  pill.setAttribute('aria-label', 'Writing status');
  const pillProject = core.projectRequest?button('Projects…',()=>void projectLibrary.open(),'pill-project project-switcher'):el('span','Heinlein Studio','pill-muted pill-project');
  if(core.projectRequest)pillProject.setAttribute('aria-haspopup','dialog');
  const pillChapter = button('', () => {}, 'pill-chapter pill-menu'); pillChapter.hidden = true;
  const pillChapterSep = el('span', '/', 'pill-muted'); pillChapterSep.hidden = true;
  const pillScene = button('No scene open', () => {}, 'pill-scene pill-menu'); pillScene.disabled = true;
  pillChapter.setAttribute('aria-label', 'Chapters');
  // The open scene's name, plain text in the middle of the bar. Choosing another scene is in Navigation and More.
  const pillTitle = el('span', '', 'pill-title'); pillTitle.hidden = true;
  const pillWords = el('span', '', 'pill-mono pill-words');
  const countButton = button('Word counts', () => wordCounts?.open(), 'word-count-entry');
  countButton.setAttribute('aria-haspopup', 'dialog');
  // Mouse activation preserves the editor as the return target, including its caret.
  countButton.addEventListener('pointerdown', event => {if (event.button === 0) event.preventDefault();});
  wordCounts = createWordCountDialog(() => standalone?.active ? {index:null, counts:new Map(), pending:new Set(), current:{path:'', title:'Standalone draft', words:wordCount(standalone.text), included:false}, activeGroupId:null} : writing.counts(), () => writing.refreshCounts());
  const pillSave = el('span', '', 'pill-save'); const pillSaveLabel = el('span', 'Nothing open');
  const pillDot = el('span', '', 'pill-dot'); pillDot.setAttribute('aria-hidden', 'true');
  pillSave.append(pillDot, pillSaveLabel);
  const goalFill = el('span', '', 'pill-bar-fill'); const goalBar = el('span', '', 'pill-bar'); goalBar.setAttribute('aria-hidden', 'true'); goalBar.append(goalFill);
  const goalText = el('span', '', 'pill-mono');
  const goalButton = el('button', '', 'pill-goal'); goalButton.type = 'button'; goalButton.append(goalBar, goalText);
  goalButton.setAttribute('aria-haspopup', 'dialog'); goalButton.setAttribute('aria-expanded', 'false');
  goalButton.addEventListener('click', () => toggleGoal());
  const paletteButton = withIcon(button('Find or do ', () => openPalette('all'), 'pill-key'), 'find');
  paletteButton.append(el('kbd', formatKeys('⌘K')));
  paletteButton.title = 'Find a scene, or say what to do (Cmd/Ctrl+K)';
  // Breadcrumb menus read live manuscript state when opened, so they never go stale.
  const currentScenePath = () => opened?.path ?? null;
  // The manifest's scene array is the reading order; chapters are labels on it.
  const sceneOrder = () => drafting.state?.scenes ?? [];
  function stepScene(direction: 1 | -1) {
    const order = sceneOrder(); const index = order.findIndex(scene => scene.path === currentScenePath());
    const target = order[index + direction];
    if (index < 0 || !target) { status.textContent = direction > 0 ? 'This is the last scene.' : 'This is the first scene.'; return; }
    void showDocument(target.path);
  }
  const pillMenus = [attachMenu(pillChapter, 'Chapters', (): MenuItem[] => {
    const state = drafting.state; if (!state) return [];
    const here = state.scenes.find(scene => scene.path === currentScenePath())?.groupId ?? null;
    const chapters = [...state.groups.map(group => ({id: group.id as string | null, title: group.title})), ...(state.scenes.some(scene => !scene.groupId) ? [{id: null, title: 'No chapter'}] : [])];
    return [{label: `Chapters in ${state.project || 'this project'}`, heading: true}, ...chapters.map(chapter => {
      const scenes = state.scenes.filter(scene => (scene.groupId ?? null) === chapter.id);
      return {label: chapter.title, detail: `${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}`, current: chapter.id === here, disabled: !scenes.length,
        run: () => { void showDocument(scenes[0].path); }};
    })];
  }),
  attachMenu(pillScene, 'Scenes', (): MenuItem[] => {
    const state = drafting.state; if (!state) return [];
    const path = currentScenePath(); const scene = state.scenes.find(item => item.path === path);
    const group = scene?.groupId ?? null; const siblings = state.scenes.filter(item => (item.groupId ?? null) === group);
    const chapter = state.groups.find(item => item.id === group)?.title ?? 'No chapter';
    const order = sceneOrder(); const index = order.findIndex(item => item.path === path);
    const items: MenuItem[] = [{label: `Scenes in ${chapter}`, heading: true},
      ...siblings.map(item => ({label: item.title || basename(item.path), current: item.path === path, run: () => { void showDocument(item.path); }})),
      {label: 'Move', heading: true},
      {label: 'Previous scene', disabled: index <= 0, run: () => stepScene(-1)},
      {label: 'Next scene', disabled: index < 0 || index >= order.length - 1, run: () => stepScene(1)}];
    const view = editor?.view ?? chapterEditor?.view ?? null;
    const breaks = view ? sceneBreaks(view.state.doc.toString()) : [];
    if (breaks.length) {
      items.push({label: 'Breaks in this scene', heading: true});
      breaks.slice(0, 12).forEach((entry, number) => items.push({label: entry.label, detail: `Passage ${number + 1}`, run: () => {
        showSourceView();
        view!.dispatch({selection: {anchor: entry.from, head: entry.to}, scrollIntoView: true}); view!.focus();
      }}));
    }
    return items;
  })];
  pill.append(pillProject, el('span', '/', 'pill-muted'), pillChapter, pillChapterSep, pillScene, el('span', '', 'pill-rule'), pillWords, pillSave, goalButton, proposalsEntry, paletteButton);
  const status = el('p', 'Open from GitHub, open a local folder, or start a draft.', 'status');
  const noticeSlot=el('div','','notice-slot');pillSave.setAttribute('role','status');noticeSlot.append(pillSave,status);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  // Messages like "Opening your writing…" mean work is under way; show a spinner until the text changes.
  const busyObserver = new MutationObserver(() => status.setAttribute('aria-busy', String(/^(Opening|Reading|Saving|Loading|Checking)\b.*…$/.test(status.textContent ?? ''))));
  busyObserver.observe(status, {childList: true, characterData: true, subtree: true});
  const recent = el('section', '', 'recent');
  recent.setAttribute('aria-label', 'Recent local folders');

  // Daily goal: the full writing panel, opened from the pill's progress bar.
  const goalCard = el('section', '', 'floating-card goal-card');
  goalCard.setAttribute('role', 'dialog'); goalCard.setAttribute('aria-label', 'Daily goal'); goalCard.hidden = true;
  const goalHead = el('div', '', 'card-head');
  const goalClose = button('esc', () => toggleGoal(false), 'card-close'); goalClose.setAttribute('aria-label', 'Close daily goal');
  goalHead.append(el('h2', 'Daily goal'), goalClose);
  goalCard.append(goalHead, writing.element);
  goalCard.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); toggleGoal(false); } });
  function toggleGoal(show = goalCard.hidden) {
    goalCard.hidden = !show; goalButton.setAttribute('aria-expanded', String(show));
    if (show) writing.focusGoal(); else if (goalCard.contains(document.activeElement) || document.activeElement === document.body) focusEditor();
  }

  const corner = el('div', '', 'corner-actions chrome');
  const helpButton = button('Shortcuts', () => toggleHelp(), 'ghost');
  helpButton.append(el('kbd', formatKeys('⌘/'))); helpButton.setAttribute('aria-haspopup', 'dialog');
  corner.append(appearance, helpButton);

  const layout = el('main', '', 'workspace');
  const files = el('section', '', 'files nav-view');
  files.setAttribute('aria-label', 'Repository files');
  const repoName = el('h2', 'Open a repository');
  const directoryPath = el('p', '', 'path');
  const originStatus=el('p','','repository-origin-status');originStatus.setAttribute('role','status');
  const originSend=button('Send to GitHub…',()=>{void github.openSend();},'repository-send');originSend.hidden=true;originSend.setAttribute('aria-haspopup','dialog');
  const projectLifecycle: ReturnType<typeof createProjectLifecycle> = createProjectLifecycle(core, {
    docSession, status, reportError, reportDetachedRepository,
    get repository(){return repository;}, get opened(){return opened;}, get editor(){return editor;},
    get standalone(){return standalone;}, get dirty(){return dirty;}, get edits(){return edits;},
    get disposed(){return disposed;}, get selecting(){return selecting;}, get generation(){return generation;},
    get repositoryDetached(){return repositoryDetached;}, get initialHistory(){return initialHistory;},
    get dirtySync(){return dirtySync;}, busy:()=>operations.busy,
    sceneId:path=>drafting.state?.scenes.find(scene=>scene.path===path)?.id??null,
    readerScrollTop:()=>primaryScroller()?.scrollTop??0, writerScrollTop:()=>writerScrollTop(), readingActive:()=>readingActive(),
    begin:beginProjectSelection, load:loadSelectedProject,
    // Unsaved writing to recover comes before any welcome.
    returned:()=>{if(chromeReady&&editor&&!docSession.recoveryPending&&!root.querySelector('dialog[open]'))openHome();},
    detach:()=>{repositoryDetached=true;docSession.pause('error');reportDetachedRepository();},
    resume:(position,current)=>showDocument(position.path,true,current,undefined,position),
    focus:position=>focusResumedDocument(position),
    recover:session=>{void reviewPanel?.recoverOutstanding(session.id,session.projectKey??session.id);},
  });
  const {switchProject,selectRepository,startInitialSession,projectWritingBlocksLeave,
    rememberProjectPositionAfterLeave,scheduleProjectPosition}=projectLifecycle;
  const projectLibrary=createProjectLibrary(core,{
    current:()=>standalone?.active?null:repository,
    switchProject,
    openLocal:()=>projectLifecycle.openLocal(),
    createLocal:name=>projectLifecycle.openLocal(name),
    openGitHub:()=>{void github.open(true);},
    newDraft:async()=>{await standalone?.newDraft();},drafts:async()=>{await standalone?.list();},
    metadata:p=>{if(repository?.projectId===p.id&&p.revision>=(repository.projectRevision??0)){repository.name=p.name;repository.projectRevision=p.revision;renderOrigin();if(chromeReady)renderPill();}},
    focusWriting:()=>{showSourceView();editor?.view.focus();},
  });
  const projectSettings=button('Project settings',()=>{if(repository?.projectId)void projectLibrary.settings(repository.projectId);});projectSettings.hidden=true;
  const repositoryHome=createRepositoryHome(core,{openGitHub:()=>{void github.open(true);},select:run=>selectRepository(run)});
  const localFolders=el('details');localFolders.className='local-folders';localFolders.open=true;localFolders.append(el('summary','Local folders'),open,recent);
  const listing = el('div', '', 'file-list');
  const showAllFiles = el('input'); showAllFiles.type = 'checkbox';
  const showAllLabel = el('label', '', 'files-details-toggle'); showAllLabel.append(showAllFiles, document.createTextNode(' Show support files and paths')); showAllLabel.hidden = true;
  showAllFiles.addEventListener('change', () => { if (repository) void showDirectory(directoryPath.textContent === '/' ? '' : directoryPath.textContent || ''); });
  const undoFileRename=button('Undo last rename',()=>drafting.undoLastChange());undoFileRename.hidden=true;
  const sourceFileGuide = el('p', 'Browse writing files to edit or review. No manuscript setup is required.', 'source-file-guide');
  sourceFileGuide.hidden = true;
  const projectInfo = el('details', '', 'source-project-info');
  projectInfo.hidden = true;
  projectInfo.append(el('summary', 'Project & GitHub'), projectSettings, originStatus, originSend, sourceFileGuide);
  const filesBody = el('div', '', 'panel-body');
  filesBody.append(projectInfo,repositoryHome.element,localFolders,showAllLabel,directoryPath,undoFileRename,listing);
  if(projectLibrary.supported){repositoryHome.element.hidden=true;localFolders.hidden=true;root.classList.add('project-first');}
  const backToProject = button('← Project', () => showNavView('project', true), 'nav-back');
  files.append(backToProject, repoName, filesBody);
  const manuscriptPane = el('section', '', 'manuscript nav-view');
  manuscriptPane.setAttribute('aria-label', 'Library');
  const manifests = el('div', '', 'manifest-picker');
  const firstStoryEntry = button('First story', () => {void firstStory.open();}, 'first-story-entry');
  firstStoryEntry.setAttribute('aria-haspopup', 'dialog');
  const firstStory = createFirstStory(core, {session: () => repository,
    problem: () => dirty || docSession.saving || docSession.recoveryPending || docSession.recoveryErrorMessage || operations.busy || selecting || repositoryDetached ? 'Save your story and resolve recovery drafts before proofing or preparing a publishing copy.' : null,
    settle: async () => {await dirtySync;},
    openFolder: async () => {await selectRepository(() => core.pickRepository());},
    draft: async () => {showProject(); await openDrafting();},
    review: () => {if(refuseReferenceAction())return;if (reviewPanel) {openHeinlein('scene');} else {status.textContent = 'Open a scene, then choose Heinlein Review when you want advisory suggestions.';}},
  });
  async function quitSafely() {
    if (quitInProgress) return;
    quitInProgress = true;
    let requested = false;
    try {
      if (disposed || selecting || operations.busy || docSession.saving || docSession.staging) return;
      const revision = edits,epoch=docSession.documentEpoch,session=repository?.id;
      if (!await allowLeave() || disposed || revision !== edits || docSession.saving || operations.busy || selecting || docSession.staging) return;
      if(!await rememberProjectPositionAfterLeave())return;
      root.inert=true;
      // Closing from standalone writing should return to drafts next time,
      // while retaining each project's individual resume position.
      if(standalone?.active&&core.projectRequest)await core.projectRequest({action:'clearLastOpened'}).catch(()=>{});
      await dirtySync;
      try{await flushPreferences();}catch{
        root.inert=false;
        const discard=await new Promise<boolean>(resolve=>{
          const prompt=el('dialog','','appearance-dialog');prompt.setAttribute('aria-label','Unsaved settings');
          const finish=(leave:boolean)=>{prompt.close?.();prompt.remove();resolve(leave);};
          prompt.append(el('h2','Settings have not been saved'),el('p','Your writing has passed its save checks. Keep the app open to retry saving settings, or close with the last saved settings.'),button('Keep app open',()=>finish(false)),button('Close with last saved settings',()=>finish(true)));
          prompt.addEventListener('cancel',event=>{event.preventDefault();finish(false);});root.append(prompt);prompt.showModal();
        });
        if(!discard)return;
      }
      if (!disposed && revision === edits && epoch === docSession.documentEpoch && session === repository?.id && !projectWritingBlocksLeave() && !docSession.saving && !operations.busy && !selecting && !docSession.staging) {
        root.inert=true;
        await core.requestClose(true);
        requested = true;
      }
    } finally {
      if (!requested) {
        quitInProgress = false;
        root.inert = false;
        await core.finishQuitRequest?.();
      }
    }
  }
  const updates=createUpdatePanel(core,{quit:quitSafely});
  const updateEntry=button('Updates…',()=>{void updates.open();},'update-entry');updateEntry.setAttribute('aria-haspopup','dialog');
  const openGitHubEntry = button('Open GitHub project…', () => {void github.open(true);}, 'github-open-entry');
  const mcpAccess=createMcpAccessPanel(core,{current:()=>({session:standalone?.active?null:repository,problem:operations.busy||selecting||repositoryDetached?'Finish the current project change before allowing access.':null})});
  if(mcpAccess.supported){const entry=button('AI connections…',()=>{void mcpAccess.open();});entry.setAttribute('aria-haspopup','dialog');corner.append(entry);const projectEntry=button('AI connections…',()=>{void mcpAccess.open();},'project-connection-entry');projectEntry.setAttribute('aria-haspopup','dialog');files.insertBefore(projectEntry,filesBody);}
  const reviewerManager=createReviewerManager(core,root);
  if(core.listCustomReviewers&&core.saveCustomReviewer){const entry=button('Reviewers…',()=>{void reviewerManager.open();});entry.setAttribute('aria-haspopup','dialog');corner.append(entry);}
  openGitHubEntry.setAttribute('aria-haspopup', 'dialog');
  const githubEntry = button('GitHub actions…', () => {void github.open();}, 'github-entry');
  githubEntry.setAttribute('aria-haspopup', 'dialog');
  const github = createGitHubPanel(core, {
    session: () => standalone?.active ? null : repository,
    saveForSend: async () => {await dirtySync; if(docSession.writeInFlight)await docSession.writeInFlight; await docSession.stageQueue; return dirty ? saveCurrent() : !docSession.recoveryPending && !docSession.recoveryErrorMessage && !docSession.writePaused;},
    problem: () => dirty || docSession.saving || docSession.recoveryPending || docSession.recoveryErrorMessage || operations.busy || selecting || repositoryDetached ? 'Save your writing and resolve recovery before preparing a GitHub action.' : null,
    settle: async () => {await dirtySync; if (docSession.writeInFlight) await docSession.writeInFlight; await docSession.stageQueue;},
    select: selectRepository,
    authorAction: async action => {let executed = false; await runStructural(async () => {await action(); executed = true;}); if (!executed) throw new Error('GitHub action stopped. Check the local save or recovery status before trying again.');},
    changed:()=>{void refreshSharing();void repositoryHome.refresh();},
    incomingChanged: async () => {
      verifyStructuralBuffer(); firstStory.sourceChanged(); reviewPanel?.clear(); proposals.clear(); manuscriptSearch.invalidate();
      const previous = drafting.state; const next = await drafting.load();
      if (next) await draftingChanged(next, previous, []);
      else {resetPreview(); await showDirectory('');}
    },
  });
  // Persistent edit queue: merged PRs and swarm/Claude edits, one at a time, anchored by content.
  const editQueue = createStudioEditQueue(core, {
    root,
    session: () => standalone?.active ? null : repository,
    openPath: () => editor && opened ? opened.path : null,
    liveText: () => editor?.text() ?? null,
    respond: async (request, path, from, to) => {
      if (!editor || !repository || opened?.path !== path || chapterEditor || sessionHost.dirty)
        throw new Error('Open and save the source scene before responding.');
      if (from < to) {
        setDocumentView('source');
        editor.selectPassage(from, to);
      }
      await respondToNote(request, path, repository.id, editor.text().slice(from, to), opened.contentHash);
    },
    apply: change => editor?.restorePassage(change.from, change.to, change.insert),
    readSaved: async path => repository ? (await core.readDocument(repository.id, path)).text : null,
    chapterOf: path => { const st = drafting.state; const scene = st?.scenes.find(x => x.path === path); const group = scene && st?.groups.find(g => g.id === scene.groupId); return group?.title ?? scene?.title ?? basename(path); },
    showDocument: async path => { await showDocument(path); },
    reveal: (from, to) => editor?.selectPassage(from, to),
    report: message => { status.textContent = message; status.classList.remove('error'); },
    availability: available => { editQueueEntry.hidden = !available; },
  });
  const editQueueEntry = button('Edit queue', () => { void editQueue.open(); }, 'edit-queue-entry');
  editQueueEntry.setAttribute('aria-haspopup', 'dialog'); editQueueEntry.hidden = true;
  const publishEntry = button('Publish book…', () => {if (drafting.state) bookPublish.open(drafting.state.project);}, 'publish-entry');
  publishEntry.setAttribute('aria-haspopup', 'dialog'); publishEntry.hidden = true;
  corner.prepend(openGitHubEntry, firstStoryEntry, publishEntry, githubEntry, editQueueEntry, updateEntry);
  const draftingEntry = button('Open library', () => { void openDrafting(); }, 'drafting-entry');
  draftingEntry.hidden = true;
  const outline = el('div');
  outline.append(el('p', 'Open a folder with a scene-manifest.json to browse manuscript order.', 'empty'));
  const manuscriptBody = el('div', '', 'panel-body');
  const projectEntries = el('div', '', 'recent');
  const searchManuscript = button('Find in manuscript', openManuscriptSearch);
  searchManuscript.setAttribute('aria-keyshortcuts', 'Control+Shift+F Meta+Shift+F');
  const binderTree = createBinderTree({state: () => (standalone?.active ? null : drafting.state), currentPath: () => opened?.path ?? null, open: path => { void showDocument(path); }, bindMoveSource: (node, source) => drafting.bindMoveSource(node, source), bindMoveTarget: (node, resolve, label) => drafting.bindMoveTarget(node, resolve, label)});
  // Project › Group › Scene is the drawer; everything else lives in this menu, the source-files view or the palette.
  const projectTitle = el('h2', 'Open a repository');
  const projectMenu = rowMenu('Project actions', () => {
    const items: HTMLElement[] = [];
    if(canPublish())items.push(button('Publish book…',()=>{bookPublish.open(drafting.state!.project);}));
    if(repository&&(core.exportManuscript||core.saveMarkdownExport)&&drafting.state?.revision)items.push(button('Export manuscript…',()=>{void markdownExport.open(drafting.state!.project,{kind:'project'});}));
    items.push(projectLibrary.supported ? button('Projects…', () => { void projectLibrary.open(); }) : button('Open project…', () => { void selectRepository(() => core.pickRepository()); }));
    if (core.createLocalProject) items.push(button('New project…',()=>{void projectLibrary.create();}));
    if (repository?.projectId) items.push(button('Project settings', () => { void projectLibrary.settings(repository!.projectId!); }));
    if(repository&&mcpAccess.supported){const connect=button('AI connections…',()=>{projectMenu.querySelector<HTMLElement>('summary')?.focus();void mcpAccess.open();});connect.setAttribute('aria-haspopup','dialog');items.push(connect);}
    if (repository) items.push(searchManuscript, button('Source files', () => showNavView('files', true)));
    if (repository&&!standalone?.active&&core.revealRepository) items.push(button('Open source folder in Finder', () => { void revealSourceFolder(); }));
    if(projectEntries.childElementCount)items.push(el('hr'),el('p','Switch project','menu-label'),projectEntries);
    const libraryItems = drafting.menuItems(); if (libraryItems.length) items.push(el('hr'), ...libraryItems);
    return items;
  }, 'project-menu');
  const projectExport=button('Export manuscript…',()=>{if(drafting.state)void markdownExport.open(drafting.state.project,{kind:'project'});},'project-export');projectExport.hidden=true;
  const projectPublish=button('Publish book…',()=>{if(drafting.state)bookPublish.open(drafting.state.project);},'project-publish primary');projectPublish.hidden=true;projectPublish.setAttribute('aria-haspopup','dialog');
  const projectHead = el('div', '', 'tree-project'); projectHead.append(projectTitle, projectPublish, projectExport, projectMenu);
  const corkboardEntry=withIcon(button('Corkboard',()=>openCorkboard(),'corkboard-open'),'corkboard');corkboardEntry.hidden=true;corkboardEntry.setAttribute('aria-haspopup','dialog');
  corkboardEntry.title=`Spread every scene out as cards (${formatKeys('⌘⇧K')})`;corkboardEntry.setAttribute('aria-keyshortcuts','Meta+Shift+K Control+Shift+K');
  manuscriptBody.append(projectHead, draftingEntry, manifests, corkboardEntry, outline);
  manuscriptPane.append(manuscriptBody);
  async function openChapterGroup(id:string) {
    const state=drafting.state;if(!state||!repository)return;
    const scope=groupThreadScope(id,state);
    if(!scope.scenePaths?.length){status.textContent='This chapter has no scenes yet.';corkboard.report(status.textContent);return;}
    corkboard.close(false);
    const chapter:Chapter={number:state.groups.findIndex(g=>g.id===id)+1,title:scope.label,path:'',source:`__chapter__/${encodeURIComponent(id)}.md`,scenes:scope.scenePaths.map(path=>({path}))};
    if(await showDocument(chapter.source,false,()=>drafting.state?.revision===state.revision,chapter)){
      conversations.reset(scope);void threadSidebar.refresh();chatRail.refresh();
    }
  }
  async function revealSourceFolder() {
    if (!repository || !core.revealRepository) return;
    try { await core.revealRepository(repository.id); status.classList.remove('error'); status.textContent = `Opened ${repository.name} in Finder.`; }
    catch (error) { status.textContent = error instanceof Error ? error.message : String(error); status.classList.add('error'); }
  }
  function activeWriter(){return standalone?.active?standalone.editor:chapterEditor??editor;}
  function reviewRepository():RepositorySession|null {
    if(!standalone?.active)return repository;
    const target=standalone.reviewTarget;
    return target?{id:target.repositoryId,projectKey:target.projectKey,name:'Standalone draft',manifests:[]}:null;
  }
  async function prepareWritingReview(){
    if(!standalone?.active)return !disposed;
    try{if(disposed||selecting||operations.busy||!await standalone.prepareReview())return false;void threadSidebar.refresh();return true;}
    catch(error){reportError(error);return false;}
  }
  async function openRevisions(){if(await prepareWritingReview())await proposals.open(opened?.path??null);refreshWaiting();}
  const conversations: ReturnType<typeof createConversationContext> = createConversationContext(core, sessionHost, docSession, {
    drafting: () => drafting.state, reading: () => readingActive(), chapterText: () => chapterEditor?.text(),
    fromReference: () => reference.fromReference(), asking: () => draftingQuestions?.activity() === 'Asking…',
    prepareDraft: prepareWritingReview, showDocument: path => showDocument(path),
    present(thread) {
      if (!draftingQuestions?.openConversation(thread)) return false;
      reviewPanel?.hide();
      syncHeinleinLayout();
      return true;
    },
    async review(id) {
      draftingQuestions?.collapse();
      const opened = await reviewPanel?.openSaved(id);
      syncHeinleinLayout();
      return !!opened;
    },
  });
  const {documentThreadScope, currentThreadScope, openWriterThread, openThread} = conversations;
  const threadSidebar=createThreadSidebar(core,{
    project:()=>{const session=reviewRepository();return session&&(!repositoryDetached||standalone?.active)?{id:session.projectKey??session.id,repositoryId:session.id}:null;},
    scope:documentThreadScope,
    reviewScope:result=>standalone?.active?documentThreadScope()??scopeForReview(result,null,null):scopeForReview(result,drafting.state,currentBook),
    open:async thread=>{await openThread(thread);},
    rendered:()=>refreshNavSwitch(),
    create:scope=>{void openWriterThread(undefined,scope).catch(reportError);}
  });
  const chatRail=createConversationRail(threadSidebar.element,()=>standalone?.active?standalone.writingElement:documentViews.readingElement()??(chapterEditor??editor)?.view.contentDOM??null,returnFromQuestions,modal=>navigation.suspend(modal),()=>activeWriter()||readingActive()?createHelpStart(helpOptions()):null);
  // The sidebar does double duty: Manuscript (the binder) or Threads (Heinlein chats and reviews, opened as tabs).
  const {navPanel, navTop, showNavView, refreshNavSwitch, showProject} = createProjectNavigator({
    manuscriptPane, files, backToProject, projectMenu, standalone: () => Boolean(standalone?.active),
    refreshThreads: () => { void threadSidebar.refresh(); },
    select: focus => navigation.select(focus),
    threads: {
      project:()=>{const session=reviewRepository();return session&&!repositoryDetached&&!standalone?.active?{id:session.projectKey??session.id}:null;},
      open:thread=>openThreadTab(thread),
      create:()=>{void newChatTab().catch(reportError);},
      canCreate:()=>!repository||standalone?.active?'Open a project to start a chat.':!opened&&!currentChapter?'Open a scene first. A new chat starts about the scene you have open.':null,
      openTabs:()=>documentTabs.threadIds(),
      changed:()=>threadSidebar.render(),
    },
  });
  showNavView(projectLibrary.supported ? 'project' : 'files');
  const {preview, showInPreview, activeDocumentPane, documentWorkspace, documentCommandBar, splitReadingOffer,
    reference, documentTabs, typingChrome, chatTabPane} = createWorkspaceLayout(core, {
    root, scrolled: scheduleProjectPosition,
    reference: {
      binding: () => !disposed && !selecting && !repositoryDetached && repository ? {session:repository.id, generation} : null,
      edit: path => { void showDocument(path); },
      focusWriter: () => { focusWriterView(); if (!editor && !chapterEditor) activeDocumentPane.focus(); },
    },
    tabs: {open: tab=>workspaceTabs.openDocumentTab(tab), close: tab=>workspaceTabs.closeDocumentTab(tab),
      menu: () => moreMenu && {root, button: moreMenu.button.hidden ? paletteButton : moreMenu.button}, focusWriting: () => focusWriterView()},
    canHide: () => loadAppearance().fade && !disposed && !operations.busy && !selecting && !repositoryDetached && !docSession.recoveryPending && !root.inert && !readingActive(),
  });
  const documentViews = createDocumentView(core, {
    root, status, activeDocumentPane, preview, documentCommandBar, documentTabs,
    writer: () => (chapterEditor ?? editor)?.view ?? null, document: () => opened,
    repositoryId: () => repository?.id, standalone: () => standalone,
    mountedTab: () => workspaceTabs.mountedTab(),
    questionButton: () => questionButton, setSceneActions, openSuggestion: id => { reviewPanel?.openSuggestion(id); },
    resetChrome: () => typingChrome.reveal(), schedulePosition: scheduleProjectPosition,
    dirty: () => dirty, recovering: () => docSession.recoveryPending,
    epoch: () => docSession.documentEpoch, disposed: () => disposed,
  });
  const {mountDocumentView, setDocumentView, readingActive, focusWriterView, writerScrollTop,
    showSourceView, primaryScroller, rememberTabPosition, restorePosition, focusResumedDocument} = documentViews;
  const documentNavigation = createDocumentNavigation(core, {
    repository: () => repository, book: () => currentBook, drafting: () => drafting.state,
    generation: () => generation, edits: () => edits, selecting: () => selecting, disposed: () => disposed,
    allowLeave: docSession.allowSwitch, rememberPosition: rememberTabPosition, editableText, mount: mountLoadedDocument, status, reportError,
  });
  const {showDocument} = documentNavigation;
  const workspaceTabs:ReturnType<typeof createWorkspaceTabs> = createWorkspaceTabs({
    root,preview,showInPreview,documentWorkspace,chatTabPane,layout,status,documentTabs,chatRail,documentNavigation,
    get draftingQuestions(){return draftingQuestions;},get reviewPanel(){return reviewPanel;},get questionButton(){return questionButton;},
    blocked:()=>Boolean(disposed||selecting||operations.busy||repositoryDetached||standalone?.active),
    writerVersion:()=>`${generation}:${docSession.documentEpoch}:${edits}`,allowLeave:docSession.allowSwitch,
    currentThreadScope,reviewRepository,openThread,openWriterThread,reportError,refreshNavSwitch,focusWriterView,resetPreview,
  });
  const {openThreadTab,newChatTab,leaveChatTab,syncChatTab,syncHeinleinLayout}=workspaceTabs;
  function mountActive(page:HTMLElement){leaveChatTab();typingChrome.reveal();if(window.matchMedia?.('(max-width:760px)').matches)navigation.close();activeDocumentPane.replaceChildren(page);showInPreview(documentWorkspace);refreshHeaderLayout();}
  function refuseReferenceAction(){if(!reference.fromReference())return false;status.textContent=REFERENCE_ACTION_MESSAGE;status.classList.add('error');return true;}
  function writerAction(run:()=>void){if(!refuseReferenceAction())run();}
  // Reading has no editing selection: nothing may act on the hidden editor's caret or selection from there.
  function refuseReadingAction(){if(!readingActive())return false;status.textContent='Switch to Source to use this. Reading view has no editing selection.';status.classList.add('error');return true;}
  function sourceAction(run:()=>void){if(!refuseReferenceAction()&&!refuseReadingAction())run();}
  standalone=createStandaloneDrafts(core,{root,parent:preview,dirty:value=>{if(value)edits++;setDirty(value);},
    stateChanged:updateSaveState,ask:()=>openHelp(),review:()=>{void openHeinlein('scene');},
    editorReady:view=>{view.view.dispatch({effects:StateEffect.appendConfig.of(reviewMarks())});},sync:()=>dirtySync,leave:allowLeave,modeChanged:active=>{sharingEvidence=null;sharingGeneration++;root.classList.toggle('standalone-writing',active);if(chromeReady){proposalsEntry.hidden=!Boolean(core.listProposals);if(active)threadSidebar.render();renderPill();renderOrigin();refreshWaiting();if(active&&navigation.visible())void openDrafting();}},beforeMount:()=>{
    workspaceTabs.reset();reference.clear();conversations.reset();
    proposals.clear();threadSidebar.render();
    questions?.clear(); draftingQuestions?.clear(); reviewPanel?.clear(); selectionAsk?.destroy(); selectionAsk=null; noteHint?.destroy(); noteHint=null;
    documentViews.clear();chapterEditor?.destroy();chapterEditor=null;chapterWriter=null;editor?.destroy();editor=null;opened=null;currentChapter=null;
    docSession.reset();saveButton=null;dirtyBadge=null;writing.clearScene();
  },openCopy:async(session,path)=>{placedText={repositoryId:session.id,path};await selectRepository(()=>Promise.resolve(session));if(repository?.id===session.id)await showDocument(path);}});
  if(standalone.supported){
    status.textContent='Start writing. Drafts are kept on this Mac; choosing a folder is optional.';
    newDraftButton=button('New draft',()=>{
      if (!newDraftButton || newDraftButton.disabled) return;
      newDraftButton.disabled=true;
      void standalone!.newDraft().catch(reportError).finally(()=>{ if (newDraftButton) newDraftButton.disabled=false; });
    });
    newDraftButton.setAttribute('aria-keyshortcuts','Meta+N Control+N');
    corner.prepend(button('Drafts',()=>void standalone!.list()),newDraftButton);
  }

  const navigation = createNavigationDrawer(navPanel, open => {layout.classList.toggle('navigation-open', open);chatRail.refresh();if(draftingStarted)refreshPlaces();},()=>focusWriterView());
  layout.append(navigation.element, preview);
  // Navigation lies over the empty left margin when the text column leaves room for it, so opening or closing it never
  // moves the words. When it would cover them (a tight window, large text) it takes its own column, as before.
  const fitNavigation = () => {
    const page = activeDocumentPane.querySelector<HTMLElement>('.page');
    const measure = page ? parseFloat(getComputedStyle(page).maxWidth) : NaN;
    if (!Number.isFinite(measure)) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const drawer = Math.min(Math.max(190, innerWidth * .32), 19 * rem);
    const over = (layout.clientWidth - measure) / 2 >= drawer + 8;
    if (layout.classList.contains('navigation-over') === over) return;
    // Changing how the list is placed rebuilds its box, which would drop the author's place in a long list.
    const top = navPanel.scrollTop, left = navPanel.scrollLeft;
    layout.classList.toggle('navigation-over', over);
    navPanel.scrollTop = top; navPanel.scrollLeft = left;
  };
  let fittedPage:Element|null=null;
  /** Measuring forces the browser to lay everything out, so it happens only for a page that has not been measured yet. */
  function fitNewPage(){
    const page=activeDocumentPane.querySelector('.page');
    if(page===fittedPage)return;
    fittedPage=page;fitNavigation();
  }
  window.addEventListener('resize', fitNavigation);
  const navigationFit = typeof MutationObserver === 'undefined' ? null : new MutationObserver(fitNavigation);
  navigationFit?.observe(document.documentElement, {attributes: true, attributeFilter: ['style', 'data-zoom']});
  chromeReady = true;
  resetPreview();
  if(core.fullscreen)fullScreenControl=createFullScreenControl(core.fullscreen,{entered:()=>writingChrome?.hide(),exited:()=>writingChrome?.show(),focusWriting:focusWriterView,report:error=>{status.textContent=`Could not change full screen: ${String(error)}`;status.classList.add('error');}});
  moreMenu=createMoreMenu(root,refreshHeaderLayout,()=>paletteButton);
  const cornerActions=[...corner.children] as HTMLElement[];
  const pickCorner=(...names:string[])=>names.map(name=>cornerActions.find(node=>node.textContent===name||node.classList.contains(name))).filter((node):node is HTMLElement=>!!node);
  const appMain=[...(fullScreenControl?[fullScreenControl.button]:[]),appearance,helpButton,updateEntry];
  const bookMain=[countButton,goalButton,...pickCorner('Drafts'),githubEntry];
  const bookRest=[...pickCorner('New draft'),openGitHubEntry,publishEntry,editQueueEntry];
  moreMenu.set('book',bookMain,bookRest);
  moreMenu.set('app',appMain,[firstStoryEntry,...cornerActions.filter(node=>![...appMain,...bookMain,...bookRest,firstStoryEntry].includes(node))]);
  // Controls that still work from shortcuts, the palette and the scene list, but no longer take a line in More.
  const parked=el('div','','parked-controls');parked.hidden=true;parked.append(pillChapter,pillScene);
  // Moving between scenes and projects belongs with the scene list.
  navTop.append(pillProject,paletteButton);
  // The four places of a book, and the book itself along the bottom of the window.
  const places=createPlaces(place=>{
    if(place==='home'){openHome();return;}
    if(place==='publish'){if(!canPublish()||bookPublish.isOpen)return;proposals.close();corkboard.close(false);bookPublish.open(drafting.state!.project);return;}
    bookPublish.close(false);
    if(place==='edit'){corkboard.close(false);void openRevisions();return;}
    proposals.close();
    if(place==='plan'){openCorkboard();return;}
    corkboard.close(false);
    focusWriterView();
  },{find:()=>openPalette('all'),heinlein:()=>{leavePlace();queueMicrotask(()=>openHelp());}});
  /** The place that covers the page right now, if any. */
  function openPlace():HTMLElement|null{return document.querySelector<HTMLElement>('dialog.corkboard[open],dialog.edit-place[open],dialog.book-publish[open],dialog.home[open]');}
  function leavePlace(){home.close();proposals.close();corkboard.close(false);bookPublish.close(false);}
  const spine=createSpine({
    open:path=>{if(bookPublish.isOpen){bookPublish.showScene(path);return;}if(proposals.editing){proposals.show(path);return;}corkboard.close(false);if(opened?.path===path)focusWriterView();else void showDocument(path);},
    report:message=>{status.textContent=message;status.classList.remove('error');corkboard.report(message);},
    entries:()=>drafting.entries(),beginMove:()=>drafting.beginMove(),
    move:(source,target,guard)=>drafting.dropItem(source,target,guard),step:(id,delta)=>drafting.reorderScene(id,delta),
  });
  let stripShown=false;
  /** While Edit is open: the scene being decided, and what waits in each scene. */
  let deciding:{path:string|null;counts:ReadonlyMap<string,number>}|null=null;
  /** While Publish is open: the scene on the page being shown. */
  let printing:string|null=null;
  /** Runs on every keystroke, like the bar it belongs to. Each part writes only what changed. */
  function refreshPlaces(){
    if(!draftingStarted)return;
    const book=canCorkboard();
    places.set({shown:book,here:corkboard.isOpen?'plan':deciding?'edit':bookPublish.isOpen?'publish':'write',waiting:changesWaiting,edit:proposals.supported,publish:canPublish(),home:projectLibrary.supported});
    spine.set(book?drafting.state:null,deciding?deciding.path:bookPublish.isOpen?printing??opened?.path??null:opened?.path??null,deciding?.counts);
    if(root.classList.contains('has-spine')===spine.element.hidden)root.classList.toggle('has-spine',!spine.element.hidden);
    // Navigation is a command in Find or do. While it is open its button stands in the bar, to close it again.
    const closed=book&&!navigation.visible();if(navigationToggle.hidden!==closed)navigationToggle.hidden=closed;
    if(book&&!stripShown&&root.classList.contains('document-open')){stripShown=true;if(navigation.stepAside())queueMicrotask(()=>focusWriterView());}
    if(!book)stripShown=false;
  }
  const navigationToggle=navigation.element.querySelector<HTMLButtonElement>('.navigation-toggle')!;
  pill.replaceChildren(places.element,navigationToggle,pillProject,pillTitle,pillSave,proposalsEntry,documentCommandBar,moreMenu.button,moreMenu.storage);corner.hidden=true;
  /** The open document's own commands: everyday ones in the order a writer reaches for them, the rest folded. */
  function setSceneActions(nodes:HTMLElement[]){
    if(!moreMenu)return;
    if(!nodes.length){moreMenu.set('scene',[],[]);return;}
    // Notes are stepped through in their margin and fixed from Heinlein or the highlight box.
    const elsewhere=nodes.filter(node=>node.classList.contains('note-step')||node.classList.contains('address-notes-action'));
    parked.append(...elsewhere);
    const everyday=['Find','Split scene at cursor','review-chapter-action','Revise'];
    const main=everyday.map(name=>nodes.find(node=>node.textContent===name||node.classList.contains(name))).filter((node):node is HTMLElement=>!!node);
    moreMenu.set('scene',[...main,documentTabs.actions.read],[...nodes.filter(node=>!main.includes(node)&&!elsewhere.includes(node)),documentTabs.actions.details,pillWords],currentChapter?'This chapter':'This scene');
  }
  let changesWaiting=0;
  /** Runs on every keystroke. Moving a node, even to where it already is, restyles the whole bar, so each step checks first. */
  function refreshHeaderLayout(){
    fitNewPage();
    if(!moreMenu||moreMenu.isOpen())return;
    const writing=preview.contains(documentWorkspace)&&!standalone?.active;
    // With a scene open, switching projects is an occasional command. Before that, it is the way in.
    if(writing){if(pillProject.parentElement!==navTop)navTop.prepend(pillProject);}else placeBefore(pill,pillProject,pillTitle);
    pillTitle.hidden=!writing;
    placeBefore(pill,pillSave,changesWaiting>0&&proposalsEntry.parentElement===pill?proposalsEntry:documentCommandBar);
    refreshPlaces();
    // With a book open, Find or do is in the bar and holds every command, so More steps out of it. Before that, More is in the bar and Find or do waits in Navigation.
    if(moreMenu.button.hidden===places.element.hidden)moreMenu.button.hidden=!places.element.hidden;
    if(places.element.hidden){if(paletteButton.parentElement!==navTop)navTop.append(paletteButton);}else if(moreMenu.button.previousSibling!==paletteButton)moreMenu.button.before(paletteButton);
    // Decisions wait behind Edit. Without a book there is no Edit, so they take a place in the bar themselves.
    if(changesWaiting>0&&places.element.hidden)placeBefore(pill,proposalsEntry,documentCommandBar);else moreMenu.append('book',proposalsEntry);
    moreMenu.tidy();
  }
  let waitingCheck=0;
  function setWaiting(count:number){
    if(count===changesWaiting)return;
    changesWaiting=count;
    proposalsEntry.setAttribute('aria-description',count?`${count} waiting for you`:'Nothing is waiting. Shows past decisions.');
    refreshHeaderLayout();
  }
  function refreshWaiting(){
    // Drafts can open while the workspace is still being put together.
    if(!draftingStarted||disposed||document.hidden||!proposals.supported)return;
    const check=++waitingCheck;
    void proposals.waiting().then(count=>{
      if(!disposed&&check===waitingCheck&&count!==null){setWaiting(count);corkboard.count();}
    });
  }
  // Another app can add a change at any time (Claude over MCP, a merged pull request).
  const waitingTimer=setInterval(refreshWaiting,20000);window.addEventListener('focus',refreshWaiting);
  root.replaceChildren(glow, ...(projectLibrary.supported ? [pill, layout, spine.element] : [layout, spine.element, pill]), noticeSlot, goalCard, wordCounts.element, corner, firstStory.element, github.element, updates.element, updates.notice, projectLibrary.element,mcpAccess.element,chatRail.element);

  writingChrome=createWritingChrome(root,{focusWriting:()=>{if(standalone?.active){(root.querySelector<HTMLElement>('.standalone-page .markdown-reader:not([hidden])')??root.querySelector<HTMLElement>('.standalone-page .cm-content'))?.focus();}else focusWriterView();},changed:hidden=>{navigation.focus(hidden);chatRail.focus(hidden);},canHide:()=>!root.inert&&!docSession.recoveryPending&&!repositoryDetached});
  writingChrome.setGoalVisible(!!loadAppearance().focusGoal);parked.append(writingChrome.hideButton);root.append(writingChrome.element,parked);
  const drafting = createDraftingPanel(core, {
    root, repository: () => standalone?.active?null:repository, run: runStructural, runOrganization: runLibraryOrganization, verify: verifyStructuralBuffer, selectedPath:()=>opened?.path??null,currentGroup:()=>{const match=currentChapter?/^__chapter__\/(.+)\.md$/.exec(currentChapter.chapter.source):null;return match?decodeURIComponent(match[1]):null;},
    show: () => { renderPill(); refreshPageHeading(); draftingEntry.hidden = Boolean(drafting.state?.revision); corkboard.place(); if (drafting.state) void writing.setManuscript(core, repository!, drafting.state); },
    selectGroup:id=>{void openChapterGroup(id);}, saveSummary: saveCardSummary, counted: () => corkboard.count(),
    open: path => { corkboard.close(false); void showDocument(path); }, changed: draftingChanged,
    exportGroup: (core.exportManuscript||core.saveMarkdownExport) ? (id, title) => {void markdownExport.open(title, {kind:'group', id});} : undefined,
    report: (message, error = false) => { status.textContent = message; status.classList.toggle('error', error); corkboard.report(message, error); },
  });
  /** The chapter and scene at the top of the page. A file that opens with its own name as a heading is left alone. */
  function currentHeading() {
    if (standalone?.active || !opened) return null;
    if (currentChapter) { const heading = chapterHeading(drafting.state, currentChapter.chapter.title, currentChapter.parts.map(part => part.document.path)); return startsWithTitle(currentChapter.text, currentChapter.chapter.title) ? null : heading; }
    const heading = sceneHeading(drafting.state, opened.path);
    return heading && !startsWithTitle(editor?.view.state.doc.toString() ?? opened.text, heading.title) ? heading : null;
  }
  function refreshPageHeading(mount = false) {
    if (!draftingStarted) return;
    const view = (chapterEditor ?? editor)?.view; if (!view) return;
    const heading = currentHeading();
    if (mount) view.dispatch({effects: StateEffect.appendConfig.of(pageHeading(heading))}); else updatePageHeading(view, heading);
    const reader = view.dom.closest('.page')?.querySelector<HTMLElement>('.markdown-reader'); if (reader) headReader(reader, heading);
  }
  /** Plan, Edit and Publish borrow the tabs and the strip. This puts them back around the page. */
  function restoreChrome() { pill.prepend(places.element); layout.after(spine.element); }
  const corkboard = createCorkboard({root, panel: drafting.element, home: outline,
    chrome: {places: places.element, spine: spine.element, restore: restoreChrome, changed: () => { refreshPlaces(); spine.center(); }},
    tally: () => drafting.tally(proposals.byScene), project: () => repository?.name ?? 'Manuscript', returnFocus: () => activeWriter()?.view.contentDOM ?? null});
  /** Write a scene's summary into its own file: through the open editor when it is open, otherwise straight to disk. */
  async function saveCardSummary(path: string, summary: string): Promise<string | null> {
    const session = repository, busy = 'Heinlein is finishing something else. Your summary is still in this box. Try again in a moment.';
    if (!session || standalone?.active || repositoryDetached || docSession.recoveryPending || selecting || operations.busy || docSession.guardPending) return busy;
    if (opened?.path === path && editor) {
      const view = editor.view, source = view.state.doc.toString(), next = withSummary(source, summary);
      if (view.state.readOnly) return busy;
      let from = 0, tail = 0;
      while (from < source.length && source[from] === next[from]) from++;
      while (tail < Math.min(source.length, next.length) - from && source[source.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
      if (source !== next) {
        const changes = view.state.changes({from, to: source.length - tail, insert: next.slice(from, next.length - tail)}), {anchor, head} = view.state.selection.main;
        const end = frontmatterEnd(next) ?? 0, keep = (at: number) => Math.max(end, changes.mapPos(at, 1));
        view.dispatch({changes, selection: {anchor: keep(anchor), head: keep(head)}, annotations: quietDetails.of(true)});
      }
      return await saveCurrent() ? null : 'The summary is in your open scene, but the scene could not be saved yet. Close this box and check the message on the page.';
    }
    if (currentChapter?.parts.some(part => part.document.path === path)) return 'This scene is open inside its chapter. Open the scene by itself, then write its summary.';
    if (await core.readRecovery(session.id, path)) return 'This scene has unsaved writing to recover. Open the scene and decide about it first.';
    const doc = await core.readDocument(session.id, path), next = withSummary(doc.text, summary);
    if (repository !== session || opened?.path === path) return busy;
    if (next !== doc.text) await core.saveDocument(session.id, path, doc.contentHash, next);
    if (repository !== session) return null;
    documentTabs.invalidate(path); reference.markChanged(path); searchScopeRevision++; manuscriptSearch.invalidate(); github.sourceChanged(); firstStory.sourceChanged();
    return null;
  }
  function canCorkboard() { return Boolean(repository && !standalone?.active && drafting.state?.revision && !drafting.state.recoveryRequired && drafting.state.scenes.length); }
  function openCorkboard() {
    if (canCorkboard()) corkboard.open();
    else { status.textContent = 'Open a project with scenes first to see its corkboard.'; status.classList.remove('error'); }
  }
  function markdownExportSnapshot() {
    if (!repository || standalone?.active || repositoryDetached || docSession.recoveryPending || selecting || operations.busy || docSession.guardPending) return null;
    const buffers = new Map<string, Document>();
    if (opened && editor && !opened.generatedCompatibility) buffers.set(opened.path, {...opened, text: editor.text()});
    return {repositoryId: repository.id, state: drafting.state ? structuredClone(drafting.state) : null, buffers};
  }
  const markdownExport = createMarkdownExport(core, {
    root,
    snapshot: markdownExportSnapshot,
    report: (message, error = false) => {status.textContent = message; status.classList.toggle('error', error);},
  });
  // Publish shares Export's guarded snapshot: current editor text, no saves.
  const bookPublish = createBookPublish(core, {root, snapshot: markdownExportSnapshot, report: (message, error = false) => {status.textContent = message; status.classList.toggle('error', error);}, place: {
    enter: node => { node.prepend(places.element); node.append(spine.element); },
    leave: restore => { printing = null; restoreChrome(); refreshPlaces(); spine.center(); if (restore) queueMicrotask(() => { if (!root.querySelector('dialog[open]')) focusWriterView(); }); },
    current: () => opened?.path ?? null, waiting: () => changesWaiting, decide: () => { void openRevisions(); },
    turned: path => { printing = path; refreshPlaces(); spine.center(); },
    write: path => { if (opened?.path === path) focusWriterView(); else void showDocument(path); },
  }});
  /** Home: where you stopped, and the shelf of books. The page stays open and unmoved underneath. */
  const home = createHome({root,
    books: () => projectLibrary.books(),
    here: () => {
      const draft = standalone?.active, state = drafting.state, book = !draft && state ? bookOf(state, opened?.path ?? null) : null, view = editor?.view;
      return {id: draft ? null : repository?.projectId ?? null, title: draft ? 'Your draft' : book?.title || repository?.name || '',
        scene: draft ? '' : opened ? sceneName(opened.path) : '', words: draft ? lastWords(standalone!.text, standalone!.text.length) : view ? lastWords(view.state.doc.toString(), view.state.selection.main.head) : '',
        today: writingSummary && writingSummary.goal > 0 ? {done: writingSummary.credited, goal: writingSummary.goal} : null, waiting: draft ? 0 : changesWaiting};
    },
    write: () => focusWriterView(), decide: () => { void openRevisions(); },
    open: id => projectLifecycle.switchProject(id), create: () => { void projectLibrary.create(); }, all: () => { void projectLibrary.open(); },
  });
  function openHome() { if (!projectLibrary.supported) return; proposals.close(); corkboard.close(false); bookPublish.close(false); home.open(); }
  const sceneName = (path: string) => drafting.state?.scenes.find(scene => scene.path === path)?.title || path.split('/').pop() || path;
  function canPublish() {return Boolean(repository&&!standalone?.active&&drafting.state?.revision&&core.publishBook);}
  draftingStarted = true;
  const proposals = createProposalPanel(core, {
    root, repository: reviewRepository, run: runProposal,
    changed: proposalChanged,
    openReview: async (reviewId, path) => {
      if(standalone?.active){if(!await prepareWritingReview())return;draftingQuestions?.collapse();await reviewPanel?.openSaved(reviewId);syncHeinleinLayout();return;}
      if (opened?.path !== path) { await showDocument(path); if (opened?.path !== path) return; }
      draftingQuestions?.collapse(); await reviewPanel?.openSaved(reviewId); syncHeinleinLayout();
    },
    place: {
      shown: canCorkboard,
      enter: node => { node.prepend(places.element); node.append(spine.element); },
      leave: () => { deciding = null; restoreChrome(); refreshPlaces(); spine.center(); queueMicrotask(() => { if (!proposals.editing && !corkboard.isOpen && !root.querySelector('dialog[open]')) focusWriterView(); }); },
      scene: async path => {
        const session = repository, state = drafting.state; if (!session || !state) return null;
        const {text} = await core.readDocument(session.id, path), scene = state.scenes.find(item => item.path === path);
        return {title: sceneName(path), chapter: sceneHeading(state, path)?.over ?? state.groups.find(group => group.id === scene?.groupId)?.title ?? '', text};
      },
      name: path => sceneName(path),
      order: path => { const at = drafting.state ? readingScenes(drafting.state).findIndex(scene => scene.path === path) : -1; return at < 0 ? Number.MAX_SAFE_INTEGER : at; },
      write: path => { if (opened?.path === path) focusWriterView(); else void showDocument(path); },
      changed: (path, counts) => {
        deciding = {path, counts};
        // A check already under way would bring back the number from before this decision.
        waitingCheck++; setWaiting([...counts.values()].reduce((sum, count) => sum + count, 0)); refreshPlaces(); spine.center();
      },
    },
    applied: receiptId => {status.classList.remove('quiet');status.append(' ',button('Undo change',()=>{void proposals.revert(receiptId);},'status-undo'));},
    report: (message, error = false) => { status.textContent = message; status.classList.toggle('error', error); },
  });
  async function proposalChanged(path:string) {
      refreshWaiting();
      if(standalone?.active){await standalone.refreshReview();return;}
      operations.verifyProposalBuffer();
      reference.markChanged(path);resetPreview();
      if (!await showDocument(path, true)) throw new Error('The operation was recorded, but the scene could not be safely reopened. Reload it before editing');
      if (drafting.state) await writing.setManuscript(core, repository!, drafting.state);
  }
  function selectionQuestionState() {
    if(reference.fromReference()||readingActive())return null;
    if(standalone?.active){const target=standalone.reviewTarget,view=standalone.editor;if(disposed||!target||!view||view.view.state.selection.ranges.length!==1)return null;const range=view.view.state.selection.main,source=standalone.text;return {repositoryId:target.repositoryId,path:target.path,sceneId:target.sceneId??null,documentEpoch: docSession.documentEpoch,revision:standalone.revision,source,sourceHash:target.draft.textHash,from:rawOffset(source,range.from),to:rawOffset(source,range.to),readOnly:view.view.state.readOnly,recoveryPending:standalone.readOnly,detached:false,busy:selecting||operations.busy||Boolean(docSession.guardPending)};}
    if (disposed || !editor || !opened || !repository || editor.view.state.selection.ranges.length !== 1) return null;
    const range = editor.view.state.selection.main;
    const source = editor.text();
    return {
      repositoryId: repository.id, path: opened.path,
      sceneId: drafting.state?.scenes.find(scene => scene.path === opened!.path)?.id ?? null,
      documentEpoch: docSession.documentEpoch, revision: edits, source, sourceHash: opened.contentHash,
      from: rawOffset(source, range.from), to: rawOffset(source, range.to),
      readOnly: editor.view.state.readOnly || opened.generatedCompatibility,
      recoveryPending: docSession.recoveryPending, detached: repositoryDetached,
      busy: selecting || operations.busy || docSession.saving || docSession.staging > 0 || Boolean(docSession.guardPending) || Boolean(docSession.writePaused),
    };
  }
  questions = createSelectionQuestionPanel({
    root, current: selectionQuestionState,
    apply: review => {
      const target=activeWriter();
      if (!target || selectionQuestionProblem(review.snapshot, selectionQuestionState())) return false;
      target.replaceText(review.nextSource, 'programmatic');
      target.view.focus();
      return true;
    },
    report: (message, error = false) => { status.textContent = message; status.classList.toggle('error', error); },
  });
  function returnFromQuestions() {
    focusWriterView();
    const view = (editor ?? chapterEditor)?.view;
    if (!view || readingActive()) return;
    requestAnimationFrame(() => {
      if (disposed || (editor ?? chapterEditor)?.view !== view || draftingQuestions?.visible() || reviewPanel?.visible()) return;
      // Only the owning pane should scroll; CodeMirror's ancestor scrolling can pan the hidden workspace.
      layout.scrollTop = 0; layout.scrollLeft = 0; preview.scrollTop = 0; preview.scrollLeft = 0;
      const scroller = primaryScroller(); if (!scroller) return;
      const range = view.state.selection.main, from = view.coordsAtPos(range.from), to = view.coordsAtPos(range.to), bounds = scroller.getBoundingClientRect();
      if (from && to && bounds.height > 0) {
        const top = Math.max(bounds.top, documentCommandBar.getBoundingClientRect().bottom), bottom = Math.min(bounds.bottom, window.innerHeight);
        if (from.top < top || to.bottom > bottom) scroller.scrollTop += (from.top + to.bottom - top - bottom) / 2;
      }
      view.requestMeasure();
    });
  }
  let questionMarkerSignature = '';
  let heinleinView: 'passage' | 'scene' = 'passage';
  const libraryReviewEntry = button('Review library scenes…', () => reviewLibrary(), 'heinlein-library');
  async function openHeinlein(view=heinleinView, verb?: 'ask' | 'revision') {
    if (refuseReferenceAction() || (standalone?.active&&!await prepareWritingReview())) return;
    heinleinView=view;
    if(view==='scene') {draftingQuestions?.collapse();reviewPanel?.show();}
    else {reviewPanel?.hide();const selected=activeWriter()?draftingSelectionState():null;if(selected&&!selectionQuestionAvailability(selected)&&!draftingQuestions?.visible()){draftingQuestions?.open();void askDraftingSelection().then(()=>{if(verb)draftingQuestions?.setMode(verb);});}else {draftingQuestions?.open();if(verb)draftingQuestions?.setMode(verb);}}
    syncHeinleinLayout();
  }
  const reviewSources = createReviewSources(core, sessionHost, docSession, {
    drafting: () => drafting.state, book: () => currentBook, fromReference: reference.fromReference,
    proposalsSupported: () => proposals.supported, chapterMounted: () => !!chapterEditor,
  });
  const {reviewMarkTargets, revisionUnavailable} = reviewSources;
  draftingQuestions = createQuestionPanel(core, {
    rail:true,closePane:()=>{chatRail.hide();focusWriterView();},
    threadScope:currentThreadScope,
    respondToAdvice: async (request, path, quote) => {
      const scene = draftingSelectionState();
      if (!scene || scene.path !== path || sessionHost.dirty || chapterEditor)
        throw new Error('Open and save the source scene before responding.');
      if (quote) {
        const from = scene.source.indexOf(quote);
        if (from < 0 || from !== scene.source.lastIndexOf(quote))
          throw new Error('The quoted passage is missing or ambiguous. Ask for a fresh reading.');
        activeWriter()?.selectPassage(from, from + quote.length);
      }
      await respondToNote(request, path, scene.repositoryId, quote, scene.sourceHash);
    },
    threadsChanged:()=>{syncChatTab();threadSidebar.render();},
    headerTabs: editorialTabs('ask', openHeinlein),
    copyPrompt: () => {void questions?.open();},
    addressNotes: () => {void addressNotes();},
    // Decide on the page: the newest Revise result shows in the open scene, where its words live.
    inlineRevision: revision => {
      const writer = editor;
      if (!revision) {writer?.setInlineRevision(null); inlineRevisionKey = ''; return false;}
      if (!writer || opened?.path !== revision.path || readingActive() || standalone?.active) return false;
      // Details brings Heinlein back beside the page, even after it stepped aside below.
      const showing = writer.setInlineRevision({...revision, details: () => {void openHeinlein('passage').then(() => revision.details());}});
      // When Heinlein covers the page, step aside so the change can be read and decided where it sits.
      // Only a newly arrived change steps aside; reopening Heinlein to read the details keeps it open.
      const key = `${revision.path}\0${revision.from}\0${revision.to}\0${revision.replacement}`; const fresh = key !== inlineRevisionKey; inlineRevisionKey = key;
      if (showing && fresh && root.querySelector('.conversation-rail-dialog[open]')) queueMicrotask(() => {
        chatRail.hide(); writer.view.dispatch({selection: {anchor: writer.view.state.selection.main.head}});
        requestAnimationFrame(() => writer.view.dom.querySelector('.cm-inline-revision-card')?.scrollIntoView?.({block: 'nearest'}));
        status.textContent = 'Heinlein’s revision is on the page. Accept it, or keep your words.'; status.classList.remove('error');
      });
      return showing;
    },
    passages: {
      select: (from, to) => {if (readingActive()) setDocumentView('source'); activeWriter()?.selectPassage(from, to);},
      changed: items => {
        const target=activeWriter();
        if (!target || !draftingQuestions || disposed) return;
        const available = items.filter(item => !item.stale);
        const markers = available.map(item => ({...item, open: () => draftingQuestions?.activatePassage(item.id)}));
        const signature = JSON.stringify(markers.map(({id, from, to, label, active}) => [id, from, to, label, active]));
        if (signature !== questionMarkerSignature) {questionMarkerSignature = signature; target.setPassages(markers);}
        const asking = draftingQuestions.activity() === 'Asking…'; const suggestions = items.filter(item => /suggestion/.test(item.label)).length;
        // The number counts changes waiting for a decision, and nothing else, so pressing it can lead to one.
        const activity = draftingQuestions.activity(); const count = suggestions;
        const first = available.find(item => /suggestion/.test(item.label));
        waitingSuggestion = first ? () => draftingQuestions?.activatePassage(first.id) : null;
        // The state replaces the name in a box of fixed width, so an answer arriving never re-wraps the bar or moves the page.
        if (questionButton) {
          questionButton.textContent = asking ? activity : count ? `Heinlein · ${count}` : activity || 'Heinlein';
          questionButton.setAttribute('aria-label', asking || (!count && activity) ? `Heinlein: ${activity}` : count ? `Heinlein. ${count} change${count === 1 ? '' : 's'} waiting. Shows the next one.` : 'Heinlein');
        }
      },
    },
    current: conversations.current,
    focusEditor: returnFromQuestions,
    selectionState: reviewing => {
      const current = selectionQuestionState();
      return reviewing && current && operations.proposing ? {...current, readOnly: Boolean(opened?.generatedCompatibility), busy: false} : current;
    },
    revisionUnavailable: reviewing => revisionUnavailable(Boolean(reviewing)),
    prepareRevision: async snapshot => {
      await dirtySync;
      const problem = revisionUnavailable(false) ?? selectionQuestionProblem(snapshot, selectionQuestionState());
      if (problem) throw new Error(problem);
    },
    reviewRevision: async (id, _snapshot, guard, presenter) => {try {await proposals.reviewProposal(id, guard, presenter);} finally {if (!draftingQuestions?.visible()) returnFromQuestions();}},
    visibilityChanged: visible => {
      if(visible){heinleinView='passage';reviewPanel?.hide();}
      else {selectionCaptureVersion++;selectionCapturePending=false;}
      syncHeinleinLayout();
    },
  });
  draftingQuestions.element.id = 'drafting-questions'; document.body.classList.add('questions-integrated');
  const reviewPage = createReviewPageBridge(sessionHost, docSession, {
    writer: () => activeWriter()?.view ?? null, markedView: () => (chapterEditor ?? editor)?.view ?? null,
    repository: reviewRepository, targets: reviewMarkTargets, showDocument: path => showDocument(path), showSource: () => setDocumentView('source'),
  });
  async function respondToNote(request: NoteRequest, path: string, repositoryId: string, expected?: string, baseline?: string) {
      const state = draftingSelectionState();
      if (!draftingQuestions || !state || state.repositoryId !== repositoryId || state.path !== path ||
          selectionQuestionAvailability(state) || (!expected && (!baseline || state.sourceHash !== baseline)) ||
          (expected && state.source.slice(state.from,state.to) !== expected))
        throw new Error('Highlight the relevant passage in the saved source, then choose the action again.');
      if (questionBytes(state.source.slice(state.from,state.to)) > QUESTION_LIMITS.context)
        throw new Error('Choose a shorter passage. Nothing was sent.');
      conversations.reset(standalone?.active ? documentThreadScope() : sceneThreadScope(state.path, drafting.state));
      await draftingQuestions.respondToNote(request, state);
  }
  reviewPanel = createReviewPanel(core, {
    rail:true,closePane:()=>{chatRail.hide();focusWriterView();},
    reviewChanged:(result,_captured)=>{
      const session=reviewRepository();if(!session)return;const project=session.projectKey??session.id;
      try{const id=`review:${result.reviewId}`;if(!readThreads(project).some(t=>t.id===id)){const scope=standalone?.active?documentThreadScope()!:scopeForReview(result,drafting.state,currentBook);putThread(project,{id,kind:'review',title:`${scope.label} · Review`,scope,status:'open',updatedAt:Date.now(),reviewId:result.reviewId,model:result.model});}threadSidebar.render();}catch(error){reportError(error);}
    },
    headerTabs: editorialTabs('review', openHeinlein),
    visibilityChanged: visible => {if(visible){heinleinView='scene';draftingQuestions?.collapse();}syncHeinleinLayout();},
    ...reviewSources.panel,
    reviewProposal: async (id, guard) => {reviewApplying = true; try {await proposals.reviewProposal(id, guard);} finally {reviewApplying = false;}},
    approveReview: async (run,guard)=>{reviewApplying=true;let outcome:import('./localCore').ProposalOutcome|null=null;try{await runProposal(async()=>{const problem=guard();if(problem)throw new Error(problem);outcome=await run();if(outcome&&outcome.receipt.status!=='failed')await proposalChanged(outcome.receipt.path);});return outcome;}finally{reviewApplying=false;}},
    openConnection: () => {if(draftingQuestions){chatRail.body.append(draftingQuestions.element);openHeinlein('passage');}},
    announce: text => {status.classList.remove('error'); status.textContent = text;},
    jumpToEdit: reviewPage.jumpToEdit,
    respondToNote,
    packetProject: () => reviewRepository()?.id,
    respondToPacket: async (note, request, session) => {
      const repo = reviewRepository();
      if (!repo || repo.id !== session || !draftingQuestions || standalone?.active ||
          (note.path !== opened?.path && !drafting.state?.scenes.some(s => s.path === note.path)))
        throw new Error('Open the matching manuscript in this project first.');
      const doc = await core.readDocument(session, note.path);
      const edit = evidenceTarget([{path:note.path,source:doc.text,sourceHash:doc.contentHash}],note.path,note.passage,note.note);
      if (doc.contentHash !== note.sourceHash || !edit || repo.id !== reviewRepository()?.id ||
          !await reviewPage.jumpToEdit({repositoryId:session,projectKey:repo.projectKey??null,
            edits:[edit],baselineHash:()=>note.sourceHash},edit))
        throw new Error('The saved passage does not match these notes. Refresh the review before continuing.');
      await respondToNote(request,note.path,session,note.passage,note.sourceHash);
    },
    marksChanged: (input, report) => reviewMarkPublisher.publish(input, report),
    anchorFor: reviewPage.anchorFor,
    revealSuggestion: reviewPage.revealSuggestion,
    suggestionScroller: reviewPage.suggestionScroller,
    focusEditor: () => focusWriterView(),
  });
  libraryReviewEntry.hidden=!reviewPanel.librarySupported;reviewPanel.adoptLibraryEntry(libraryReviewEntry);
  chatRail.body.append(reviewPanel.element);root.append(reviewPanel.activityElement);

  const reviewMarkPublisher = createReviewMarkPublisher({view: () => activeWriter()?.view ?? null, targets: reviewMarkTargets,
    owns: reviewPage.owns});
  const reviewMarks = () => reviewMarkExtension({open: id => {reviewPanel?.openSuggestion(id);}, invalidated: () => reviewPanel?.marksInvalidated(), keys: {next: formatKeys('⌘⌥]'), previous: formatKeys('⌘⌥['), open: formatKeys('⌘⌥O')}});
  function reviewLibrary() {
    if (!repository || !opened || !editor || !drafting.state?.revision || !reviewPanel?.librarySupported || docSession.recoveryPending || repositoryDetached || operations.busy) return;
    const initial = drafting.state; const session = repository.id; const path = opened.path;
    const scene = initial.scenes.find(item => item.path === path); if (!scene) return;
    const range = editor.view.state.selection.main; const source = editor.text();
    const from = rawOffset(source, range.from), to = rawOffset(source, range.to);
    const selectedRange = !range.empty ? {path, fromUtf8: new TextEncoder().encode(source.slice(0, from)).length, toUtf8: new TextEncoder().encode(source.slice(0, to)).length} : undefined;
    openLibraryReviewPicker({root, state: initial, activeId: scene.id,
      active: () => repository?.id === session && opened?.path === path && editor ? {id: scene.id, document: {...opened, text: editor.text()}} : null,
      read: async sourcePath => { if (repository?.id !== session || repositoryDetached) throw new Error('The project changed. Prepare the review again.'); return core.readDocument(session, sourcePath); },
      ready: (capture, recapture, useDefaultTarget) => {
        if (repository?.id !== session || repositoryDetached) return;
        if (useDefaultTarget && selectedRange && capture.ordered.find(item => item.sceneId === scene.id)?.source !== source) { status.textContent = 'The selected passage changed. Select it again and prepare the review.'; status.classList.add('error'); return; }
        draftingQuestions?.close();
        reviewPanel?.openLibrary({repositoryId: session, scope: 'chapter', label: 'Selected library scenes', snapshots: capture.ordered, targetPaths: capture.targets.map(item => item.path), contextPaths: capture.context.map(item => item.path), selectedRange: useDefaultTarget ? selectedRange : undefined}, recapture);
      },
    });
  }

  /** The writer a mark goes in. From Reading, which has no highlight, it returns to Source and asks for one. */
  function markingWriter() {
    const writer = editor ?? chapterEditor; if (!writer || document.querySelector('dialog.note-dialog[open]')) return null;
    if (!readingActive()) return writer;
    showSourceView(); writer.view.focus();
    status.textContent = 'Back in Source. Highlight the words, then choose the tool again.';
    return null;
  }
  /** X: ask for the highlighted words to be removed. They stay in the text, between brackets. */
  function xOut() {
    const writer = markingWriter(); if (!writer) return;
    const view = writer.view;
    if (view.state.readOnly) { status.textContent = 'This document is read-only. Words can be marked once it is editable.'; return; }
    const target = noteTarget(view); const ranges = removalPassages(target.doc.toString(), target.from, target.to);
    if (typeof ranges === 'string') { status.textContent = ranges; view.focus(); return; }
    openNoteDialog(root, {
      removal: true,
      quote: target.doc.sliceString(target.from, target.to),
      anchor: anchorFor(view, target.from, target.to),
      add: reason => {
        if (disposed || (editor ?? chapterEditor) !== writer) return 'This document is no longer open. Cancel and try again.';
        const refused = insertRemoval(view, target, reason); if (refused) return refused;
        status.textContent = 'Marked for removal. The words stay in your text and exports until you delete them.';
        return null;
      },
      closed: () => { if ((editor ?? chapterEditor) === writer) view.focus(); },
    });
  }
  const annotate = {sticky: addNote, x: xOut};
  /** Sticky: insert an author note on the selection (or at the cursor) once the author writes it. */
  function addNote() {
    const writer = markingWriter(); if (!writer) return;
    const view = writer.view;
    if (view.state.readOnly) { status.textContent = 'This document is read-only. Notes can be added once it is editable.'; return; }
    const target = noteTarget(view);
    openNoteDialog(root, {
      quote: target.doc.sliceString(target.from, target.to),
      anchor: anchorFor(view, target.from, target.to),
      add: note => {
        if (disposed || (editor ?? chapterEditor) !== writer) return 'This document is no longer open. Cancel and try again.';
        const refused = insertNote(view, target, note); if (refused) return refused;
        status.textContent = 'Note added. Heinlein reads it when you ask for edits; exports leave it out.';
        return null;
      },
      closed: () => { if ((editor ?? chapterEditor) === writer) view.focus(); },
    });
  }
  /** Where the quick red-pen box opens: just under the marked words, in viewport pixels. */
  function anchorFor(view: EditorView, from: number, to: number) {
    const start = view.coordsAtPos(from), end = view.coordsAtPos(to, -1) ?? start;
    if (!start || !end) return null;
    return {left: start.left, top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom)};
  }
  /** Open a red-pen note from its circle or margin card: edit its words, or mark it done. */
  function openMark(view: EditorView, mark: RedPenMark, number: number) {
    const writer = editor ?? chapterEditor;
    if (!writer || writer.view !== view || document.querySelector('dialog.note-dialog[open]')) return;
    const doc = view.state.doc;
    const words = mark.passage ? doc.sliceString(mark.passage.from, mark.passage.to) : '';
    const live = () => !disposed && (editor ?? chapterEditor) === writer && view.state.doc === doc ? null : 'The text changed. Cancel and open the note again.';
    if (view.state.readOnly) { status.textContent = `Note ${number}: ${mark.note?.text.trim() ?? 'no note'}`; return; }
    const reason = removalReason(mark), removal = reason !== null, name = removal ? 'X' : 'Note';
    openNoteDialog(root, {
      quote: words, initial: reason ?? mark.note?.text ?? '', number, removal,
      anchor: anchorFor(view, mark.from, mark.to),
      add: note => live() ?? editNote(view, mark, removal ? removalNote(note) : note) ?? (status.textContent = `${name} ${number} saved.`, null),
      done: () => live() ?? clearMark(view, mark) ?? (status.textContent = `${name} ${number} ${removal ? 'removed' : 'marked done'}. Your words are unchanged.`, null),
      ...(removal ? {remove: () => live() ?? deleteMarked(view, mark) ?? (status.textContent = `Words deleted. Undo (${formatKeys('⌘Z')}) brings them back.`, null)} : {}),
      closed: () => { if ((editor ?? chapterEditor) === writer) view.focus(); },
    });
  }
  /** Next / previous red-pen mark in the open document. */
  function stepMark(direction: 1 | -1) {
    const writer = editor ?? chapterEditor; if (!writer) return;
    showSourceView();
    if (!gotoMark(writer.view, direction)) { status.textContent = 'No notes here yet. Highlight words, then choose Sticky or X out.'; return; }
    const marks = findMarks(writer.view.state.doc.toString()); const head = writer.view.state.selection.main.from;
    const index = marks.findIndex(m => (m.passage?.from ?? m.from) === head);
    const mark = marks[index];
    if (mark) status.textContent = `Note ${index + 1} of ${marks.length}: ${mark.note?.text.trim() ?? 'no note'}`;
    writer.view.focus();
  }
  function toggleMarkup() {
    const writer = editor ?? chapterEditor; if (!writer) return;
    const next = !showingMarkup(writer.view.state);
    writer.view.dispatch({effects: setShowMarkup.of(next)});
    status.textContent = next ? 'Showing note markup inline.' : 'Notes are back in the margin.';
  }
  /** Red-pen keys and the margin's edit handler for a writing view. */
  function redPenKeys(view: EditorView) {
    view.dispatch({effects: StateEffect.appendConfig.of([redPenOpen.of(openMark), Prec.high(keymap.of([
      {key: 'Mod-Alt-ArrowDown', run: () => { stepMark(1); return true; }},
      {key: 'Mod-Alt-ArrowUp', run: () => { stepMark(-1); return true; }},
    ]))])});
  }
  function markStepButtons() {
    const previous = button('↑ Previous note', () => stepMark(-1), 'source-only note-step'); previous.title = `Previous note (${formatKeys('⌘⌥↑')})`;
    const next = button('↓ Next note', () => stepMark(1), 'source-only note-step'); next.title = `Next note (${formatKeys('⌘⌥↓')})`;
    return [previous, next];
  }
  /** "Address notes" with a live note count; text only, so the manuscript never reflows. */
  function addressNotesButton(view: EditorView) {
    const action = button('Fix my notes', () => { void addressNotes(); }, 'source-only address-notes-action');
    action.title = 'Fix my notes: Heinlein revises only what your notes ask for. Nothing is sent until you send it, and you review the change before it replaces your text.';
    const refresh = () => { const count = findAuthorComments(view.state.doc.toString()).length; action.textContent = count ? `Fix ${count} note${count === 1 ? '' : 's'}` : 'Fix my notes'; action.setAttribute('aria-label', `Fix my notes with Heinlein. ${count} note${count === 1 ? '' : 's'} in this ${view === chapterEditor?.view ? 'chapter' : 'scene'}.`); };
    view.dispatch({effects: StateEffect.appendConfig.of(EditorView.updateListener.of(update => { if (update.docChanged) refresh(); }))});
    refresh(); return action;
  }
  /**
   * The box beside highlighted text: Sticky, X out, then Ask, Revise and
   * (when the highlight holds a note) Fix my notes, each with its shortcut and one line.
   */
  // AI help (Ask, Revise) appears once an AI account is connected. Rechecked at most every 15 seconds.
  let aiReadyState: boolean | null = null; let aiCheckedAt = 0;
  function aiConnected(): boolean {
    if (!core.questionStatus) return true;
    if (Date.now() - aiCheckedAt > 15000) {
      aiCheckedAt = Date.now();
      void core.questionStatus().then(status => {
        const next = aiConnectionReady(status);
        if (next !== aiReadyState) { aiReadyState = next; selectionAsk?.refresh(); noteHint?.refresh(); }
      }).catch(() => { /* unknown: keep the last answer */ });
    }
    return aiReadyState ?? false;
  }
  function mountNoteHint(view: EditorView, options: {ask?: () => void; revise?: () => void; canAddress: boolean}) {
    noteHint?.destroy();
    // The two marks come first and never wait for an AI connection.
    const actions: SelectionHintAction[] = ANNOTATION_TOOLS.map(tool => ({label: tool.label, keys: formatKeys(tool.keys), description: tool.description, icon: tool.id, run: () => annotate[tool.id]()}));
    // Revise appears once an AI account is connected; Ask and notes always show.
    // Ask Heinlein is always offered, so it can't vanish when a connection lapses; without
    // one it opens Heinlein on the Claude or ChatGPT setup. Revise still waits for a connection.
    if (options.ask) actions.push({label: 'Ask Heinlein', icon: 'ask', keys: formatKeys('⌘J'), description: 'Get advice on this passage. Nothing changes.', run: options.ask,
      describe: () => aiConnected() ? 'Get advice on this passage. Nothing changes.' : 'Connect Claude or ChatGPT, then get advice. Nothing is sent yet.'});
    if (options.revise) actions.push({label: 'Revise', icon: 'revise', keys: formatKeys('⌘⇧J'), description: 'Heinlein proposes an edit. You accept or reject it.', run: options.revise, when: aiConnected});
    if (options.canAddress) actions.push({label: 'Fix my notes', icon: 'fix', keys: formatKeys('⌘⌥⇧M'), description: 'Heinlein changes only what your notes here ask for.', run: () => { void addressNotes(); }, shows: selected => findAuthorComments(selected).length > 0});
    noteHint = createSelectionHint(view, {actions,
      available: () => !disposed && !readingActive() && !selecting && !operations.busy && !document.querySelector('dialog[open]')});
  }
  /** Revise for the highlighted passage of the open scene (⌘⇧J). */
  function suggestRevisionForSelection() {
    if (refuseReferenceAction() || refuseReadingAction()) return;
    const selected = draftingSelectionState();
    if (!selected || selected.from === selected.to) { status.textContent = 'Highlight a passage first.'; return; }
    void askDraftingSelection().then(() => draftingQuestions?.setMode('revision'));
  }
  /** Set by an open assembled chapter: address notes in one of its source scenes. */
  let chapterAddressNotes: (() => Promise<void>) | null = null;
  /**
   * "Have Heinlein address notes": select the annotated paragraphs of the open
   * scene and prepare a notes-only revision. Nothing is sent until the author
   * sends it, and the proposal is applied only when they accept it.
   */
  async function addressNotes() {
    if (refuseReferenceAction() || refuseReadingAction()) return;
    if (chapterEditor && !editor) { await chapterAddressNotes?.(); return; }
    const writer = editor;
    if (!writer || standalone?.active) { status.textContent = 'Open a project scene with notes to have Heinlein address them.'; return; }
    const unavailable = revisionUnavailable();
    if (unavailable) { status.textContent = unavailable; status.classList.add('error'); return; }
    const text = writer.view.state.doc.toString(); const range = writer.view.state.selection.main;
    const scope = noteScope(text, {from: range.from, to: range.to});
    if (typeof scope === 'string') { status.textContent = scope; status.classList.add('error'); return; }
    if (questionBytes(text.slice(scope.from, scope.to)) > QUESTION_LIMITS.context) {
      status.textContent = `These notes span more than ${QUESTION_LIMITS.context.toLocaleString()} bytes of text. Highlight a shorter passage that holds the notes you want addressed, then try again. Nothing was sent.`;
      status.classList.add('error'); return;
    }
    showSourceView();
    writer.view.dispatch({selection: {anchor: scope.from, head: scope.to}, scrollIntoView: true});
    await askDraftingSelection();
    if (disposed || editor !== writer || !draftingQuestions?.presetAddressNotes()) return;
    status.textContent = `${scope.notes} note${scope.notes === 1 ? '' : 's'} ready for Heinlein${scope.whole ? ' (a scene-wide note covers the whole scene)' : ''}. Send when ready; you review every change before it replaces your text.`;
  }
  function draftingSelectionState(): SelectionQuestionState | null {
    const current = selectionQuestionState();
    // Asking is read-only; an in-flight local save does not block capture.
    return current ? {...current, busy: selecting || operations.busy || Boolean(docSession.guardPending)} : null;
  }
  async function askDraftingSelection(expected?: SelectionQuestionState) {
    if(refuseReferenceAction()||refuseReadingAction())return;
    if (selectionCapturePending) return;
    if(standalone?.active&&!standalone.reviewTarget&&!await prepareWritingReview())return;
    const initial = expected ?? draftingSelectionState(); const unavailable = selectionQuestionAvailability(initial);
    if (!initial || unavailable) {status.textContent = unavailable ?? 'Highlight a passage first.'; return;}
    if (questionBytes(initial.source.slice(initial.from, initial.to)) > QUESTION_LIMITS.context) {
      status.textContent = `This selection exceeds ${QUESTION_LIMITS.context.toLocaleString()} UTF-8 bytes. Highlight a shorter passage before asking. Nothing was sent.`; status.classList.add('error'); return;
    }
    conversations.reset(standalone?.active?documentThreadScope():sceneThreadScope(initial.path,drafting.state));
    const request = ++selectionCaptureVersion; selectionCapturePending = true;
    const contextVersion = draftingQuestions?.selectionVersion();
    try {
      const snapshot = await captureSelectionQuestion(initial);
      if (disposed || selectionCaptureVersion !== request) return;
      const problem = selectionQuestionProblem(snapshot, draftingSelectionState()); if (problem) throw new Error(problem);
      draftingQuestions?.openSelection({repositoryId: snapshot.repositoryId, path: snapshot.path, source: snapshot.source, from: snapshot.from, to: snapshot.to, canCapture: true}, contextVersion);
    } catch (error) {
      if (!disposed && selectionCaptureVersion === request) {status.textContent = error instanceof Error ? error.message : 'The selection could not be captured. Highlight the passage again.'; status.classList.add('error');}
    } finally {if (selectionCaptureVersion === request) selectionCapturePending = false;}
  }
  // Both operations must exclude navigation, cancel pending reads and release the same controls.
  function lockManuscript(kind: 'proposal' | 'structure', draft: boolean) {
    const previous = editor;
    const readOnly = previous?.view.state.readOnly ?? false;
    const wasInert = layout.inert;
    const controls = draft ? [proposalsEntry] : [open, ...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')];
    if (kind === 'proposal' && !draft) controls.push(proposalsEntry);
    const disabled = controls.map(control => control.disabled);
    if (kind === 'structure') structuralFocusPath = null;
    if (draft) standalone?.setReviewBusy(true);
    else {
      documentNavigation.cancel(); manuscriptRequest++; directoryRequest++;
      previous?.setEditable(false);
    }
    layout.inert = true;
    controls.forEach(control => { control.disabled = true; });
    return () => {
      layout.inert = wasInert;
      controls.forEach((control, index) => { control.disabled = disabled[index]; });
      if (draft) standalone?.setReviewBusy(false);
      else editor?.setEditable(!docSession.recoveryPending && (editor !== previous || !readOnly));
      if (kind === 'structure') {
        if (structuralFocusPath && opened?.path === structuralFocusPath) focusWriterView();
        structuralFocusPath = null;
      }
    };
  }
  function splitAtCursor() {
    if(refuseReferenceAction()||refuseReadingAction())return;
    if (!editor || !opened || !repository || operations.busy || selecting || repositoryDetached || docSession.recoveryPending || docSession.guardPending || editor.view.state.readOnly) return;
    const scene = drafting.state?.scenes.find(item => item.path === opened!.path);
    if(!drafting.supported||!drafting.state||drafting.state.recoveryRequired||(scene&&!drafting.state.revision)||!(/\.(md|markdown)$/i.test(opened.path))){
      status.textContent='Open editable Markdown and resolve manuscript loading or recovery before splitting.';return;
    }
    const ranges = editor.view.state.selection.ranges; const range = editor.view.state.selection.main;
    const source = editor.text(); const offset = rawOffset(source, range.from);
    // Raw offsets are UTF-16. Refuse a surrogate midpoint before encoding UTF-8.
    const midpoint = offset > 0 && /[\uD800-\uDBFF]/.test(source[offset - 1]) && /[\uDC00-\uDFFF]/.test(source[offset] ?? '');
    const bodyStart = splitBodyStart(source);
    const invalidUnicode = new TextDecoder('utf-8', {ignoreBOM: true}).decode(new TextEncoder().encode(source)) !== source;
    if (bodyStart === null || invalidUnicode || (offset>0&&source[offset-1]==='\r'&&source[offset]==='\n') || ranges.length !== 1 || !range.empty || offset <= (bodyStart ?? 0) || offset >= source.length || midpoint) {
      status.textContent = 'Place one cursor inside the scene body, with text on both sides; clear any selection first.'; status.classList.add('error'); return;
    }
    const epoch = docSession.documentEpoch; const revision = edits; const repositoryId = repository.id; const path = opened.path;
    const byteOffset = new TextEncoder().encode(source.slice(0, offset)).length;
    const prepare=() => {
      if (!editor || !opened || repository?.id !== repositoryId || docSession.documentEpoch !== epoch || edits !== revision || opened.path !== path || editor.text() !== source || (scene?drafting.state?.scenes.find(item=>item.id===scene.id)?.path!==path:drafting.state?.scenes.some(item=>item.path===path)) || editor.view.state.selection.ranges.length !== 1 || !editor.view.state.selection.main.empty || rawOffset(source, editor.view.state.selection.main.from) !== offset) {
        throw new Error('The scene or cursor changed. Place the cursor again and start a new split');
      }
      return {expectedHash: opened.contentHash, byteOffset};
    };
    if(scene)drafting.splitScene(scene.id,prepare);else drafting.splitFile(path,prepare);
  }
  async function draftingChanged(state: DraftingState, previous: DraftingState | null, changes: DraftingFileChange[], focusPath?: string, organizationOnly = false) {
    if (!organizationOnly) verifyStructuralBuffer(); github.sourceChanged(); firstStory.sourceChanged();
    showAllLabel.hidden = !state.revision;
    currentBook = null; searchScopeRevision++; manuscriptSearch.invalidate();threadSidebar.render();
    if (organizationOnly) {
      const sheet = state.scenes.find(scene => scene.path === opened?.path);
      const eyebrow = activeDocumentPane.querySelector<HTMLElement>('.page > .eyebrow');
      if (sheet && eyebrow) {
        const regular = state.scenes.filter(scene => !scene.reference);
        eyebrow.textContent = sheet.reference ? 'Reference sheet' : `Scene ${regular.indexOf(sheet) + 1} of ${regular.length}`;
      }
      await writing.setManuscript(core, repository!, state); return;
    }
    const oldText = opened?.text;
    const plan = planManuscriptRefresh(state, previous, changes, opened?.path, focusPath);
    const {pair, nextPath} = plan;
    const selection = plan.renamingActive && editor?.view.state.selection.main;
    const renamePosition = selection ? {anchor:selection.anchor, head:selection.head, scrollTop:writerScrollTop()} : null;
    rememberTabPosition();
    reconcileManuscript(state, changes, pair, documentTabs, reference);
    splitReadingOffer.replaceChildren();splitReadingOffer.hidden=true;
    if(plan.deletion){
      if(plan.deletedActive)resetPreview();
      await showDirectory(directoryPath.textContent==='/'?'':directoryPath.textContent||'');
      await writing.setManuscript(core,repository!,state);
      const restored=plan.restored;
      if(!opened&&restored&&await showDocument(restored,true))structuralFocusPath=restored;
      return;
    }
    // The operation has already committed. Never leave its old whole-file writer
    // alive while reloading either part or reporting a failed refresh.
    if(opened)resetPreview();
    if(plan.fileSplit&&!pair)throw Error('The split is saved, but its returned paths do not match this document. Reopen the files before editing.');
    await showDirectory(directoryPath.textContent==='/'?'':directoryPath.textContent||'');
    await writing.setManuscript(core,repository!,state);
    if (pair && plan.fileSplit) {
      const session = repository!.id, current = generation;
      await verifyFileSplit(core, session, pair, oldText,
        () => !disposed && generation === current && repository?.id === session,
        path => { documentTabs.invalidate(path, true); reference.markUnavailable(path); });
    }
    if(nextPath&&!await showDocument(nextPath,true))throw Error(`The change is saved. ${status.textContent??'The scene could not be reopened.'} Resolve recovery or use the file browser to retry.`);
    if(renamePosition&&editor&&opened&&opened.text===oldText&&!docSession.recoveryPending){showSourceView();restorePosition(renamePosition);structuralFocusPath=opened.path;}
    if(pair){
      // A split is an editing action. Reused paths may retain an old Reading
      // preference; reveal Source before returning focus to the new section.
      showSourceView();
      const session = repository;
      const actions = el('details');
      actions.open = true;
      const summary = el('summary', 'Split saved · actions');
      const readSections = async () => {
        // A cancelled picker invalidates pending reads, but the same project
        // still owns this action. Capture the generation when the read starts.
        const current = generation;
        const available = () => !disposed && !selecting && !repositoryDetached &&
          repository === session && current === generation && actions.isConnected;
        if (!available()) return;
        const sections = resolveSplitSections(pair, drafting.state);
        if (!sections) return;
        if (opened?.path !== sections.second && !await showDocument(sections.second)) return;
        if (!available() || opened?.path !== sections.second) return;
        if (await reference.read(sections.first) && available()) {
          actions.open = false;
          summary.focus();
        }
      };
      actions.append(summary, el('p', 'Read both sections replaces the current reference.'),
        button('Read both sections', () => { void readSections().catch(reportError); }));
      if (drafting.canUndo) actions.append(button('Undo last split', () => drafting.undoLastChange()));
      splitReadingOffer.append(actions);
      splitReadingOffer.hidden=false;
    }
    if(focusPath)structuralFocusPath=focusPath;
  }
  async function openDrafting() {
    if (operations.busy || selecting) return;
    if(!repository||standalone?.active){drafting.clear();const message=el('p',standalone?.active?'This is a standalone draft. Choose a project manuscript, or place a copy later, to add chapters and scenes.':'Open a project and create or open its manuscript to add chapters and scenes.');message.id='manuscript-origin-reason';const actions=el('div','','drafting-actions');for(const label of ['Add scene','Add chapter']){const b=button(label,()=>{});b.disabled=true;b.setAttribute('aria-describedby',message.id);actions.append(b);}outline.replaceChildren(actions,message);return;}
    try {
      const state = await drafting.load();
      if (state) { draftingEntry.hidden = Boolean(state.revision); currentBook = null; searchScopeRevision++; manuscriptSearch.invalidate(); corkboard.place(); void writing.setManuscript(core, repository, state); }
      return state;
    } catch (error) { reportError(error); }
  }

  let zoom = loadZoom();
  async function newStandaloneWriting() {
    if (disposed || root.inert || selecting || operations.busy || docSession.guardPending || dialog.open || helpLayer || palette.isOpen()) return;
    navigation.close();
    newDraftButton?.click();
  }
  async function newWriting() {
    if (root.querySelector('.navigation-modal[open]')) navigation.close();
    if (disposed || newScenePending || root.inert || selecting || operations.busy || docSession.guardPending ||
        dialog.open || helpLayer || palette.isOpen() || document.querySelector('dialog[open]')) return;
    if (!repository || standalone?.active) { newDraftButton?.click(); return; }
    if (repositoryDetached) { reportDetachedRepository(); return; }
    if (docSession.recoveryPending) {
      status.textContent = 'Resolve the open recovery draft before adding a scene. Your writing is unchanged.';
      status.classList.add('error'); return;
    }
    if (!drafting.supported) { status.textContent = 'Scene creation is unavailable in this project. Your writing is unchanged.'; return; }
    const repositoryId = repository.id; const epoch = docSession.documentEpoch;
    newScenePending = true;
    try {
      // Reload through the existing manuscript gate; never initialize or write here.
      const state = await openDrafting();
      if (!state || disposed || repository?.id !== repositoryId || docSession.documentEpoch !== epoch || standalone?.active ||
          selecting || operations.busy || docSession.guardPending || docSession.recoveryPending || repositoryDetached || root.inert ||
          dialog.open || helpLayer || palette.isOpen() || document.querySelector('dialog[open]')) return;
      if (state.revision && !state.recoveryRequired) drafting.newScene();
      else showProject(); // Existing explicit setup/rollback affordance.
    } catch (error) { reportError(error); }
    finally { newScenePending = false; }
  }
  function applyZoom(announce: boolean) {
    document.documentElement.dataset.zoom = String(zoom);
    zoomLevel.textContent = `${zoom}%`;
    smaller.disabled = zoom === ZOOM_STEPS[0];
    larger.disabled = zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1];
    if (announce) { zoomAnnounce.textContent = `Text size ${zoom}%`; }
  }
  function setZoom(action: ZoomAction) {
    zoom = nextZoom(zoom, action);
    saveZoom(zoom);
    applyZoom(true);
  }
  const zoomAnnounce = el('p', '', 'sr-only');
  zoomAnnounce.setAttribute('aria-live', 'polite');
  root.append(zoomAnnounce);

  // Appearance: a settings window with a live preview. Theme, accent, fonts, size, measure and
  // writing modes all apply instantly and are saved on this device.
  let look: Appearance = loadAppearance();
  applyAppearance(look);
  let fontChoices: FontChoices = loadChoices();
  applyChoices(fontChoices);
  let installedFonts: string[] | null = null;
  const lookControls: (() => void)[] = [];
  function setLook(patch: Partial<Appearance>) { if ((patch.theme || patch.accent) && !themeBuilder.usePreset()) {showCategory('vibecode'); themeBuilder.focusStatus(); return;} look = {...look, ...patch}; saveAppearance(look); applyAppearance(look); writingChrome?.setGoalVisible(!!look.focusGoal);themeBuilder.refresh(); lookControls.forEach(sync => sync()); }
  function pressed(node: HTMLElement, on: boolean) { node.setAttribute('aria-pressed', String(on)); }
  const dialog = el('dialog', '', 'appearance-dialog settings-window');
  dialog.setAttribute('aria-labelledby', 'appearance-title');
  const sidebar = el('div', '', 'settings-sidebar');
  const dialogTitle = el('h2', 'Appearance');
  dialogTitle.id = 'appearance-title';
  sidebar.append(dialogTitle);
  const settingsMain = el('div', '', 'settings-main');
  const sample = el('p', SAMPLE_TEXT, 'settings-sample');
  const samplePane = el('div', '', 'settings-preview'); samplePane.append(el('p', 'Preview', 'overline'), sample);
  const settingsBody = el('div', '', 'settings-body');
  settingsMain.append(samplePane, settingsBody);
  dialog.append(sidebar, settingsMain);
  const sections = new Map<string, HTMLElement>(); const categoryButtons = new Map<string, HTMLButtonElement>();
  let category = 'theme';
  function showCategory(key: string) {
    category = key;
    if (key === 'vibecode') void themeBuilder.check();
    sections.forEach((section, name) => { section.hidden = name !== key; });
    categoryButtons.forEach((node, name) => node.setAttribute('aria-current', String(name === key)));
  }
  for (const [key, label] of [['theme', 'Theme'], ['vibecode', 'Vibecode theme'], ['type', 'Typography'], ['editor', 'Editor'], ['keys', 'Shortcuts']]) {
    const node = button(label, () => showCategory(key), 'settings-category'); categoryButtons.set(key, node); sidebar.append(node);
    const section = el('section', '', 'settings-section'); section.setAttribute('aria-label', label); sections.set(key, section); settingsBody.append(section);
  }
  const settingsNote=el('p','Saved on this device · esc to close','settings-note');
  sidebar.append(el('span', '', 'settings-spacer'), settingsNote);
  function group(section: string, title: string) {
    const node = el('div', '', 'settings-group'); node.append(el('p', title, 'overline')); sections.get(section)!.append(node); return node;
  }
  function segmented<T extends {id: string; label: string}>(label: string, items: readonly T[], current: () => string, choose: (id: T['id']) => void) {
    const row = el('div', '', 'segmented'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    const nodes = items.map(item => { const node = button(item.label, () => choose(item.id)); row.append(node); return [item.id, node] as const; });
    lookControls.push(() => nodes.forEach(([id, node]) => pressed(node, id === current())));
    return row;
  }
  function settingRow(label: string, control: HTMLElement) { const row = el('div', '', 'setting-row'); row.append(el('span', label), control); return row; }

  const themeBuilder = createThemePanel(core, () => look);
  sections.get('vibecode')!.append(themeBuilder.element);
  let appearanceSession = 0;
  let appearanceClose: (() => void)|null = null;
  function ownAppearanceClose() {
    const session = ++appearanceSession, epoch = docSession.documentEpoch;
    if (appearanceClose) dialog.removeEventListener('close', appearanceClose);
    appearanceClose = () => {
      // A queued close belongs to a closed session, never a reopened dialog.
      if (disposed || dialog.open || session !== appearanceSession) return;
      themeBuilder.close();
      const focused = document.activeElement;
      // Native modal restoration may already have handed focus to the next
      // document/control. Only provide a fallback while this session owns it.
      if (epoch === docSession.documentEpoch && (focused === document.body || focused === appearance || (focused instanceof Node && dialog.contains(focused)))) appearance.focus();
    };
    dialog.addEventListener('close', appearanceClose);
  }

  // Theme: four base themes and four accents.
  const themeGrid = el('div', '', 'theme-grid');
  for (const theme of THEMES) {
    const card = el('button', '', 'theme-card'); card.type = 'button';
    for (const [name, value] of [['--card-bg', theme.bg], ['--card-fg', theme.fg], ['--card-muted', theme.muted], ['--card-border', theme.border]]) card.style.setProperty(name, value);
    const swatch = el('span', '', 'theme-swatch'); swatch.setAttribute('aria-hidden', 'true'); swatch.append(el('span'), el('span'), el('span'));
    card.append(swatch, el('span', theme.name, 'theme-name'));
    card.addEventListener('click', () => setLook({theme: theme.id}));
    lookControls.push(() => { pressed(card, look.theme === theme.id); card.style.setProperty('--card-accent', accentColor({theme: theme.id, accent: look.accent})); });
    themeGrid.append(card);
  }
  group('theme', 'Base theme').append(themeGrid);
  const accentRow = el('div', '', 'accent-row'); accentRow.setAttribute('role', 'group'); accentRow.setAttribute('aria-label', 'Accent colour');
  for (const accent of ACCENTS) {
    const swatch = el('button', '', 'accent-swatch'); swatch.type = 'button'; swatch.setAttribute('aria-label', accent.name); swatch.title = accent.name;
    swatch.addEventListener('click', () => setLook({accent: accent.id}));
    lookControls.push(() => { pressed(swatch, look.accent === accent.id); swatch.style.setProperty('--swatch', accentColor({theme: look.theme, accent: accent.id})); });
    accentRow.append(swatch);
  }
  group('theme', 'Accent').append(accentRow);

  // Typography: the three font roles (with one-click presets), text size and line spacing.
  const fontList = el('datalist');
  fontList.id = 'installed-fonts';
  dialog.append(fontList);
  const fontGroup = group('type', 'Fonts');
  const presetNames = [...new Set(Object.values(FONT_PRESETS).flat())];
  function listFonts() {
    fontList.replaceChildren(...[...new Set([...presetNames, ...(installedFonts ?? [])])].map(name => { const option = el('option'); option.value = name; return option; }));
  }
  listFonts();
  for (const role of FONT_ROLES) {
    const row = el('div', '', 'font-row');
    const id = `font-${role.key}`;
    const label = el('label', role.label);
    label.htmlFor = id;
    const field = el('input');
    field.id = id;
    field.type = 'text';
    field.setAttribute('list', fontList.id);
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('spellcheck', 'false');
    field.placeholder = 'Default';
    field.value = fontChoices[role.key] ?? '';
    const note = el('p', role.hint, 'muted');
    note.id = `${id}-note`;
    field.setAttribute('aria-describedby', note.id);
    const presets = el('div', '', 'font-presets'); presets.setAttribute('role', 'group'); presets.setAttribute('aria-label', `${role.label} presets`);
    const chips = FONT_PRESETS[role.key].map(name => {
      const chip = button(name, () => { field.value = name; commit(); }, 'font-chip');
      chip.style.fontFamily = familyValue(name, 'inherit'); presets.append(chip); return chip;
    });
    const commit = () => {
      const name = cleanFamily(field.value);
      if (name) fontChoices = { ...fontChoices, [role.key]: name };
      else { const { [role.key]: _gone, ...rest } = fontChoices; fontChoices = rest; }
      field.value = name ?? '';
      saveChoices(fontChoices);
      applyChoices(fontChoices);
      const known = (font: string) => font.toLowerCase() === name?.toLowerCase();
      const missing = name && installedFonts && !installedFonts.some(known) && !BUNDLED_FONTS.some(known);
      note.textContent = missing ? `“${name}” isn't installed on this computer, so the default is used.` : role.hint;
      note.classList.toggle('warn', Boolean(missing));
      chips.forEach(chip => pressed(chip, chip.textContent === (name ?? '')));
    };
    chips.forEach(chip => pressed(chip, chip.textContent === (fontChoices[role.key] ?? '')));
    field.addEventListener('change', commit);
    const reset = button('Default', () => { field.value = ''; commit(); field.focus(); }, 'font-reset');
    reset.setAttribute('aria-label', `Reset ${role.label.toLowerCase()} to default`);
    row.append(label, field, reset, presets, note);
    fontGroup.append(row);
  }
  const sizeGroup = group('type', 'Text size');
  sizeGroup.append(zoomGroup, el('p', `${formatKeys('⌘=')} larger · ${formatKeys('⌘−')} smaller · ${formatKeys('⌘0')} reset. Scales the whole window.`, 'settings-hint'));
  group('type', 'Line spacing').append(segmented('Line spacing', LEADINGS, () => look.leading, leading => setLook({leading})));

  // Editor: line width and the two writing modes.
  sections.get('editor')!.append(settingRow('Line width', segmented('Line width', WIDTHS, () => look.width, width => setLook({width}))));
  const modes = group('editor', 'While writing');
  for (const [key, label] of [['fade', 'Hide everything but the words while typing'], ['focus', 'Dim all but the current paragraph'],['focusGoal','Show word goal while controls are hidden']] as const) {
    const row = el('div', '', 'toggle-row'); const toggle = el('button', '', 'switch'); toggle.type = 'button';
    toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-label', label);
    toggle.addEventListener('click', () => setLook({[key]: !look[key]}));
    lookControls.push(() => toggle.setAttribute('aria-checked', String(!!look[key])));
    row.append(el('span', label), toggle); modes.append(row);
  }
  group('editor', 'Typewriter sounds').append(writing.soundSettings());
  sections.get('keys')!.append(shortcutSheet());

  sidebar.append(button('Done', () => { themeBuilder.close(); if (dialog.close) dialog.close(); else { dialog.removeAttribute('open'); appearance.focus(); } }, 'primary'));
  root.append(dialog);
  lookControls.forEach(sync => sync());
  showCategory(category);
  async function openAppearance(section?: string) {
    if (section) showCategory(section);
    else if (category === 'vibecode') void themeBuilder.check();
    const passage = editor?.text().slice(splitBodyStart(editor.text()) ?? 0).split(/\r?\n\s*\r?\n/).map(part => part.replace(/^#+\s.*$/m, '').trim()).find(part => part.length > 40);
    sample.textContent = passage ? (passage.length > 320 ? `${passage.slice(0, 320)}…` : passage) : SAMPLE_TEXT;
    if (!dialog.open) { ownAppearanceClose(); if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
    categoryButtons.get(category)?.focus();
    if (installedFonts) return;
    try {
      installedFonts = await core.listSystemFonts();
      listFonts();
    } catch { /* typing a family name still works without the list */ }
  }

  // The macOS menu bar runs the same actions as the in-window buttons and shortcuts.
  function menuNotice(message:string){status.textContent=message;status.classList.remove('error');}
  function otherModal(allowNavigation: boolean) {
    return [...document.querySelectorAll('dialog[open]')].some(node => node !== dialog &&
      !node.classList.contains('conversation-rail-dialog') && !(allowNavigation && node.classList.contains('navigation-modal')));
  }
  function dedicatedQuestions() {
    return draftingQuestions?.visible() && (draftingQuestions.element.getAttribute('aria-modal') === 'true'||Boolean(document.querySelector('.conversation-rail-dialog[open]')));
  }
  function runMenuCommand(id:MenuCommand){
    if(root.inert)return;
    if (otherModal(id === 'new-draft' || id === 'toggle-sidebar') ||
        (dialog.open && id !== 'appearance') || (helpLayer && id !== 'keyboard-shortcuts') ||
        (dedicatedQuestions() && id !== 'ask-heinlein')) {
      menuNotice('Close the open window first, then choose the menu item again.');
      return;
    }
    writingChrome?.show();
    const needsProject=(action:()=>void,message='Open a project first.')=>{if(repository&&!standalone?.active)action();else menuNotice(message);};
    const actions:Record<MenuCommand,()=>void>={
      'appearance':()=>{if(dialog.open)dialog.close();else void openAppearance();},
      'new-draft':()=>{if(newDraftButton)void newStandaloneWriting();else menuNotice('New drafts are not available here.');},
      'projects':()=>{if(projectLibrary.supported)void projectLibrary.open();else void selectRepository(()=>core.pickRepository());},
      'open-project':()=>{if(!open.disabled)open.click();},
      'new-project':()=>{if(core.createLocalProject)void projectLibrary.create();else menuNotice('New projects are not available here.');},
      'project-settings':()=>{if(repository?.projectId&&!standalone?.active)void projectLibrary.settings(repository.projectId);else menuNotice('Open a project first to change its settings.');},
      'open-github':()=>{void github.open(true);},
      'github-actions':()=>needsProject(()=>{void github.open();},'Open a project first to use GitHub actions.'),
      'export-manuscript':()=>{if(repository&&!standalone?.active&&(core.exportManuscript||core.saveMarkdownExport)&&drafting.state?.revision)void markdownExport.open(drafting.state.project,{kind:'project'});else menuNotice('Open a manuscript first to export it.');},
      'publish-book':()=>{if(canPublish())bookPublish.open(drafting.state!.project);else menuNotice('Open a manuscript first to publish it.');},
      'reveal-source':()=>{if(repository&&!standalone?.active&&core.revealRepository)void revealSourceFolder();else menuNotice('Open a project first to show its folder.');},
      'find-in-manuscript':openManuscriptSearch,
      'toggle-sidebar':()=>{if(palette.isOpen())palette.close();navigation.toggle();},
      'go-to-scene':()=>openPalette('all'),
      'go-to-file':()=>openPalette('files'),
      'all-commands':()=>openPalette('commands'),
      'source-files':()=>needsProject(()=>showNavView('files',true),'Open a project first to see its source files.'),
      'ask-heinlein':askShortcut,
      'ai-connections':()=>{if(mcpAccess.supported)void mcpAccess.open();else menuNotice('AI connections are not available here.');},
      'reviewers':()=>{if(core.listCustomReviewers&&core.saveCustomReviewer)void reviewerManager.open();else menuNotice('Reviewers are not available here.');},
      'keyboard-shortcuts':()=>toggleHelp(),
      'first-story':()=>{void firstStory.open();},
    };
    actions[id]();
  }

  // Keyboard cheat sheet (Cmd/Ctrl+/ or ?).
  let helpLayer: HTMLElement | null = null; let helpReturn: HTMLElement | null = null;
  function toggleHelp(show = !helpLayer) {
    if (!show) {
      helpLayer?.remove(); helpLayer = null;
      if (helpReturn?.isConnected) helpReturn.focus({preventScroll: true}); else focusEditor();
      return;
    }
    if (helpLayer) return;
    helpReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    helpLayer = el('div', '', 'overlay-layer');
    const backdrop = el('div', '', 'overlay-backdrop'); backdrop.addEventListener('mousedown', () => toggleHelp(false));
    const sheet = el('div', '', 'help-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', 'shortcuts-title');
    const head = el('div', '', 'card-head'); const heading = el('h2', 'Keyboard shortcuts'); heading.id = 'shortcuts-title';
    const close = button('Close', () => toggleHelp(false), 'card-close'); close.setAttribute('aria-label', 'Close keyboard shortcuts');
    head.append(heading, close);
    sheet.append(head, shortcutSheet(), el('p', 'Local drafting · Autosaves locally · Nothing goes to an AI provider until you choose Send in Ask Heinlein.', 'help-foot'));
    sheet.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); toggleHelp(false); } });
    helpLayer.append(backdrop, sheet); root.append(helpLayer);
    close.focus();
  }

  // Command palette: scenes, files and commands in one fuzzy finder.
  let directoryEntries: {path: string; name: string; kind: 'file' | 'directory'}[] = [];
  let currentBook: Manuscript | null = null;
  const palette = createPalette(root, {
    items: paletteItems,
    reorder: async (key, direction) => {
      const order = () => drafting.state ? JSON.stringify(drafting.state.library ?? drafting.state.scenes.map(scene => scene.id)) : '';
      const before = order();
      if (!before) return false;
      await drafting.reorderScene(key, direction);
      return order() !== before;
    },
    browse: () => moreMenu?.button.click(),
    closed: () => focusEditor(), over: openPlace, leave: leavePlace,
  });
  let searchNavigation = 0;
  const manuscriptSearch = createManuscriptSearch(root, {
    scope: searchScope,
    openResult: (match, source, key) => { void openSearchResult(match, source, key); },
    closed: () => focusEditor(),
  });
  function searchScope(): SearchScope | null {
    if (!repository || disposed || selecting || repositoryDetached || operations.busy) return null;
    const scenes = currentBook
      ? currentBook.volumes.flatMap(volume => volume.chapters.flatMap(chapter => chapter.scenes.map(scene => ({path: scene.path, title: `${chapter.title} · ${basename(scene.path)}`}))))
      : drafting.state?.revision ? drafting.state.scenes.map(scene => ({path: scene.path, title: scene.title || basename(scene.path)})) : null;
    if (!scenes) return null;
    const repositoryId = repository.id;
    return {
      key: JSON.stringify([generation, searchScopeRevision, repositoryId, currentBook?.path ?? drafting.state?.manifestPath, drafting.state?.revision, scenes]),
      title: currentBook?.project ?? drafting.state?.project ?? repository.name, scenes,
      buffer: opened && editor ? {path: opened.path, text: editor.text()} : undefined,
      read: async path => (await core.readDocument(repositoryId, path)).text,
    };
  }
  function openManuscriptSearch() {
    if (!searchScope()) { status.textContent = 'Open a manuscript to search its scenes.'; return; }
    palette.close(); toggleGoal(false); if (helpLayer) toggleHelp(false);
    manuscriptSearch.open();
  }
  async function openSearchResult(match: SearchMatch, source: string, key: string) {
    const navigation = ++searchNavigation;
    const navigationCurrent = () => navigation === searchNavigation && searchScope()?.key === key;
    const stale = () => { status.textContent = 'This search result changed. Search the manuscript again to locate the current passage.'; status.classList.add('error'); };
    if (!navigationCurrent()) { stale(); return; }
    // Reusing the current editor preserves dirty text, undo history, and recovery.
    // Other scenes pass through the same save/discard/cancel guard as ordinary navigation.
    if (opened?.path !== match.path && !await showDocument(match.path, false, navigationCurrent)) return;
    if (disposed || !navigationCurrent() || opened?.path !== match.path) return;
    if (!editor || docSession.recoveryPending || editor.text() !== source) { stale(); return; }
    showSourceView();
    editor.view.dispatch({selection: {anchor: editorOffset(source, match.from), head: editorOffset(source, match.to)}, scrollIntoView: true});
    editor.view.focus();
    status.textContent = `Found passage in ${match.path} · line ${match.line}`;
    status.classList.remove('error');
  }
  function focusEditor() { if (editor && !document.querySelector('dialog[open]')) focusWriterView(); }
  function openPalette(scope: PaletteScope, query = '') {
    if (!core.available()) return;
    manuscriptSearch.close(); toggleGoal(false); if (helpLayer) toggleHelp(false);
    palette.open(scope, query);
  }
  function paletteItems(scope: PaletteScope): PaletteItem[] {
    if (scope === 'all') return [...[...sceneItems(), ...breakItems()].map(item => ({...item, group: 'Go to'})), ...otherPaletteItems('commands').map(item => ({...item, group: 'Do'}))];
    return otherPaletteItems(scope);
  }
  /** --- breaks inside the open document, so passages stay one ⌘K away. */
  function breakItems(): PaletteItem[] {
    const view = editor?.view ?? chapterEditor?.view; if (!view) return [];
    const snapshot = view.state.doc;
    return sceneBreaks(snapshot.toString()).map((entry, index) => ({
      key: `break:${index}`, num: '§', label: entry.label, sub: `Passage ${index + 1} in ${opened ? basename(opened.path) : 'this document'}`,
      run: () => { if (view.state.doc !== snapshot) { status.textContent = 'The document changed. Choose the passage again.'; return; } showSourceView(); view.dispatch({selection: {anchor: entry.from, head: entry.to}, scrollIntoView: true}); view.focus(); },
    }));
  }
  function sceneItems(): PaletteItem[] {
    if (drafting.state?.revision) return drafting.state.scenes.map((scene, index) => ({
      key: scene.id, num: String(index + 1).padStart(2, '0'), label: scene.title || basename(scene.path), sub: scene.path,
      right: opened?.path === scene.path ? 'open' : drafting.state!.groups.find(item => item.id === scene.groupId)?.title ?? '',
      run: () => { void showDocument(scene.path); },
    }));
    if (currentBook) {
      let index = 0;
      return currentBook.volumes.flatMap(volume => volume.chapters.flatMap(chapter => chapter.scenes.map(scene => ({
        key: scene.path, num: String(++index).padStart(2, '0'), label: basename(scene.path), sub: `${chapter.number}. ${chapter.title} · ${scene.path}`,
        right: opened?.path === scene.path ? 'open' : '', run: () => { void showDocument(scene.path); },
      }))));
    }
    return [];
  }
  function otherPaletteItems(scope: PaletteScope): PaletteItem[] {
    if (scope === 'files') {
      const here = directoryPath.textContent === '/' ? '' : directoryPath.textContent ?? '';
      const items: PaletteItem[] = here ? [{key: '..', label: '↑ Parent folder', sub: parentPath(here) || '/', run: () => { void showDirectory(parentPath(here)).then(() => openPalette('files')); }}] : [];
      return items.concat(directoryEntries.map(entry => ({
        key: entry.path, label: entry.kind === 'directory' ? `${entry.name}/` : entry.name, sub: entry.path,
        right: entry.kind === 'directory' ? 'folder' : opened?.path === entry.path ? 'open' : /\.(md|markdown)$/i.test(entry.path) ? 'md' : 'read-only',
        run: () => { if (entry.kind === 'directory') void showDirectory(entry.path).then(() => openPalette('files')); else void showDocument(entry.path); },
      })));
    }
    const commands: (PaletteItem | false)[] = [
      Boolean(writingChrome) && {key:'hide-controls',label:writingChrome?.hidden?'Show writing controls':'Hide writing controls',right:formatKeys('⌘⇧H'),run:()=>writingChrome?.toggle()},
      Boolean(fullScreenControl) && {key:'fullscreen',label:fullScreenControl?.active?'Exit full screen':'Full screen focus mode',run:()=>{void fullScreenControl?.toggle();}},
      Boolean(moreMenu) && {key: 'more-actions', label: 'More actions', sub: 'Every command, sorted by scene, book and app', run: () => moreMenu?.button.click()},
      Boolean(newDraftButton) && {key: 'new-draft', label: 'New Markdown draft', right: formatKeys('⌘N'), run: () => newDraftButton?.click()},
      {key:'navigation',label:navigation.visible()?'Close navigation':'Navigation',sub:'The list of scenes, threads and source files, beside the page',right:formatKeys('⌘\\'),run:()=>navigation.toggle()},
      projectLibrary.supported&&{key:'home',label:'Home',sub:'Your books, and where you stopped',run:()=>openHome()},
      canPublish()&&{key:'publish-book',label:'Publish book…',sub:'Designed PDF, EPUB and DOCX from your current text',run:()=>{bookPublish.open(drafting.state!.project);}},
      Boolean(repository&&!standalone?.active&&drafting.state?.revision&&(core.exportManuscript||core.saveMarkdownExport))&&{key:'export-manuscript',label:'Export manuscript…',sub:'PDF, EPUB, Markdown, HTML or DOCX',run:()=>{void markdownExport.open(drafting.state!.project,{kind:'project'});}},
      Boolean(repository&&!standalone?.active&&core.revealRepository) && {key: 'reveal-source-folder', label: 'Open source folder in Finder', sub: 'Show this project\'s Markdown files on your Mac', run: () => { void revealSourceFolder(); }},
      Boolean(searchScope()) && {key: 'find-manuscript', label: 'Find in manuscript', sub: 'Search scene text locally, including the open buffer', right: formatKeys('⌘⇧F'), run: openManuscriptSearch},
      Boolean(activeWriter()) && {key: 'ask', label: 'Ask Heinlein about selection', sub: 'Opens Ask Heinlein with the highlighted passage', right: formatKeys('⌘J'), run: () => askShortcut()},
      Boolean(editor || chapterEditor) && {key: 'add-note', label: 'Sticky: add a note', sub: 'A note about the highlighted words, left out of exports', right: formatKeys('⌘⌥M'), run: () => addNote()},
      Boolean(editor || chapterEditor) && {key: 'x-out', label: 'X out: ask to remove words', sub: 'Strikes the highlighted words through. Nothing is deleted', right: formatKeys('⌘⌥X'), run: () => xOut()},
      Boolean(editor || chapterEditor) && {key: 'next-note', label: 'Next note', sub: 'Jump to the next red-pen note', right: formatKeys('⌘⌥↓'), run: () => stepMark(1)},
      Boolean(editor || chapterEditor) && {key: 'previous-note', label: 'Previous note', sub: 'Jump to the previous red-pen note', right: formatKeys('⌘⌥↑'), run: () => stepMark(-1)},
      Boolean(editor || chapterEditor) && {key: 'margin-notes', label: (editor ?? chapterEditor) && !notesExpanded((editor ?? chapterEditor)!.view.state) ? 'Expand notes in the margin' : 'Collapse notes to the margin', sub: 'Show each note’s words, or just its numbered circle', run: () => { const writer = editor ?? chapterEditor; if (writer) toggleMarginNotes(writer.view); }},
      Boolean(editor || chapterEditor) && {key: 'note-markup', label: (editor ?? chapterEditor) && showingMarkup((editor ?? chapterEditor)!.view.state) ? 'Put notes back in the margin' : 'Show note markup inline', sub: 'See the {== ==} and {>> <<} marks in your text', run: toggleMarkup},
      Boolean(editor || chapterEditor) && !standalone?.active && {key: 'address-notes', label: 'Fix my notes', sub: 'Heinlein changes only what your notes ask for. You decide on each change', right: formatKeys('⌘⌥⇧M'), run: () => { void addressNotes(); }},
      Boolean(editor) && {key: 'split', label: 'Split scene at cursor', sub: 'Previews before anything moves', right: formatKeys('⌘⇧B'), run: splitAtCursor},
      Boolean(repository && !standalone?.active) && {key: 'new-scene', label: 'New scene', sub: 'Opens Add scene or manuscript setup', run: () => { void newWriting(); }},
      editQueue.supported() && {key: 'edit-queue', label: 'Edit queue', sub: 'Merged pull requests and editor notes, one edit at a time', run: () => { void editQueue.open(); }},
      proposals.supported && Boolean(repository||standalone?.active) && {key: 'proposals', label: 'Changes to decide', sub: 'All external and in-app revisions with before/after diffs', run: () => { void openRevisions(); }},
      {key: 'appearance', label: 'Appearance', sub: 'Theme, accent, fonts, size, spacing', right: formatKeys('⌘,'), run: () => { void openAppearance(); }},
      {key: 'larger', label: 'Larger text', right: formatKeys('⌘='), run: () => setZoom('in')},
      {key: 'smaller', label: 'Smaller text', right: formatKeys('⌘−'), run: () => setZoom('out')},
      {key: 'reset-size', label: 'Reset text size', right: formatKeys('⌘0'), run: () => setZoom('reset')},
      Boolean(editor) && {key: 'save', label: 'Save now', sub: 'Autosave runs after a short pause', right: formatKeys('⌘S'), run: () => { void saveCurrent(); }},
      Boolean(editor) && {key: 'find', label: 'Find in scene', right: formatKeys('⌘F'), run: () => sourceAction(() => editor?.find())},
      {key: 'open', label: 'Open folder…', sub: 'Native folder picker', right: formatKeys('⌘O'), run: () => { if (!open.disabled) open.click(); }},
      Boolean(drafting.state?.revision) && {key: 'import', label: 'Import files…', sub: 'Copy Markdown files into ms/', run: () => { void drafting.importExternal(); }},
      Boolean(drafting.state?.revision) && {key: 'import-repo', label: 'Import repository files…', sub: 'Move Markdown files into ms/', run: () => drafting.importRepository('move')},
      Boolean(drafting.state?.revision) && {key: 'legacy', label: 'Copy legacy scenes…', sub: 'Independent copies; the old manuscript is unchanged', run: () => drafting.importRepository('copy')},
      drafting.canUndo && {key: 'undo-structure', label: 'Undo last manuscript change', run: () => drafting.undoLastChange()},
      !draftingEntry.hidden && {key: 'drafting', label: 'Show library', run: () => { showProject(); void openDrafting(); }},
      {key: 'word-counts', label: 'Word counts…', sub: 'Scene, chapter and whole manuscript, including unsaved text', run: () => wordCounts?.open()},
      {key: 'goal', label: 'Set daily goal…', sub: writingSummary ? `Currently ${writingSummary.goal.toLocaleString()} words` : '', run: () => toggleGoal(true)},
      {key: 'navigation', label: 'Toggle navigation drawer', right: formatKeys('⌘\\'), run: () => navigation.toggle()},
      Boolean(repository) && {key: 'files', label: 'Show source files', run: () => { showNavView('files'); navigation.select(); }},
      canCorkboard() && {key: 'corkboard', label: 'Plan: corkboard', sub: 'Every scene as a card you can move', right: formatKeys('⌘⇧K'), run: () => openCorkboard()},
      {key: 'outline', label: 'Show project navigator', run: () => showProject()},
      Boolean(drafting.state?.scenes.length) && {key: 'prev-scene', label: 'Previous scene', run: () => stepScene(-1)},
      Boolean(drafting.state?.scenes.length) && {key: 'next-scene', label: 'Next scene', run: () => stepScene(1)},
      {key: 'shortcuts', label: 'Keyboard shortcuts', right: formatKeys('⌘/'), run: () => toggleHelp(true)},
    ];
    const listed = commands.filter((item): item is PaletteItem => Boolean(item));
    // Everything in More is here too, under the same name, unless the list above already has it.
    const plain = (label: string) => label.replace(/[….]+$/, '').trim().toLowerCase(), known = new Set(listed.map(item => plain(item.label)));
    // The same commands under a shorter name.
    for (const name of ['find', 'shortcuts', 'new draft', 'fix my notes']) known.add(name);
    const rest = (moreMenu?.commands() ?? []).flatMap(({node, group}): PaletteItem[] => {
      const label = [...node.childNodes].filter(child => !(child instanceof HTMLElement && child.tagName === 'KBD')).map(child => child.textContent).join('').trim();
      if (!label || node === goalButton || known.has(plain(label))) return [];
      known.add(plain(label));
      return [{key: `more:${plain(label)}`, label, sub: node.getAttribute('aria-description') || node.title || group, run: () => node.click()}];
    });
    return listed.concat(rest);
  }
  // Cmd/Ctrl+J: capture a highlighted passage, otherwise open or close Questions.
  /** The one door: what do you want help with? Shortcuts skip it. */
  function openHelp() {
    if (refuseReferenceAction()) return;
    // A number on the button means a change is waiting: go to it. Pressing again, from there, asks for something new.
    const card = activeWriter()?.view.dom.querySelector<HTMLElement>('.cm-inline-revision-card');
    const again = card && card.dataset.shown === 'true'; if (card) card.dataset.shown = again ? '' : 'true';
    if (card && !again) {
      card.scrollIntoView?.({block: 'center'}); card.querySelector<HTMLElement>('button')?.focus({preventScroll: true});
      status.textContent = 'Heinlein’s change is here. Accept it, or keep your words. Press Heinlein again to ask for something else.'; status.classList.remove('error');
      return;
    }
    if (!card && waitingSuggestion && !root.querySelector('.conversation-rail-dialog[open]')) { waitingSuggestion(); return; }
    if (chatRail.startShowing()) {chatRail.hide(); return;}
    chatRail.showStart();
  }
  /** What Heinlein can do with the highlighted words, or with the whole scene. */
  function helpOptions(): HelpSheetOptions {
    // Reading view has no editing selection, so there the choices are about the whole scene.
    const writer = activeWriter(); const text = writer?.view.state.doc.toString() ?? '';
    const range = writer?.view.state.selection.main; const picked = !readingActive() && range && !range.empty && writer?.view.state.selection.ranges.length === 1 ? text.slice(range.from, range.to) : '';
    const count = (value: string) => {const n = value.trim() ? value.trim().split(/\s+/).length : 0; return `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;};
    const quote = picked.replace(/\s+/g, ' ').trim(); const short = quote.length > 60 ? `${quote.slice(0, 57)}…` : quote;
    const notes = editor && !standalone?.active ? findAuthorComments(text).length : 0;
    const ai = aiConnected();
    return {
      using: picked ? `Highlighted words · “${short}” · ${count(picked)}` : `This scene · ${count(text)}`,
      choices: [
        {id: 'ask', title: 'Ask a question', keys: formatKeys('⌘J'), detail: `Get advice about ${picked ? 'these words' : 'this scene'}. Nothing in your writing changes.`, run: () => {void openHeinlein('passage', 'ask');}},
        {id: 'revise', title: 'Revise these words', keys: formatKeys('⌘⇧J'), detail: 'Heinlein proposes a rewrite. You see old and new on the page, then accept or keep yours.',
          unavailable: !picked ? 'Highlight the words you want revised first.' : !ai ? 'Connect Claude or ChatGPT first. Choose Ask to set it up.' : null, run: suggestRevisionForSelection},
        ...(notes ? [{id: 'notes' as const, title: `Fix my notes (${notes})`, keys: formatKeys('⌘⌥⇧M'), detail: 'Heinlein changes only what your notes ask for. The notes you accept are removed.',
          unavailable: !ai ? 'Connect Claude or ChatGPT first. Choose Ask to set it up.' : null, run: () => {void addressNotes();}}] : []),
        {id: 'review', title: 'Review the scene or chapter', detail: 'Reviewers read the whole thing and give you a list of fixes to decide on.', run: () => {void openHeinlein('scene');}},
      ],
      history: open => chatRail.toggleList(open),
    };
  }
  function askShortcut() {
    if(refuseReferenceAction()||refuseReadingAction())return;
    if(chapterEditor&&!editor&&draftingQuestions){if(draftingQuestions.visible())draftingQuestions.collapse();else openHeinlein('passage');return;}
    const target=activeWriter();
    if (!target || !draftingQuestions) { status.textContent = 'Open a Markdown scene or standalone draft to ask about it.'; return; }
    const selection = target.view.state.selection;
    if (selection.ranges.length === 1 && !selection.main.empty) { void askDraftingSelection(); return; }
    if (draftingQuestions.visible()) draftingQuestions.collapse(); else if(reviewPanel?.visible()){reviewPanel.hide();returnFromQuestions();}else openHeinlein();
  }
  async function refreshSharing() {
    const session=repository,revision=edits,view=docSession.documentEpoch,ticket=++sharingGeneration;
    sharingEvidence=null;
    if(!session?.githubWorkspaceId||standalone?.active||dirty||!core.githubRequest)return;
    await dirtySync;
    try {
      const value=await requestGitHub(core,{action:'localProject',repositoryId:session.id}) as GitHubLocalEvidence;
      if(!disposed&&ticket===sharingGeneration&&repository?.id===session.id&&edits===revision&&docSession.documentEpoch===view&&!dirty&&!standalone?.active&&value?.workspaceId===session.githubWorkspaceId){sharingEvidence=value;renderOrigin();}
    }catch{if(!disposed&&ticket===sharingGeneration){sharingEvidence=null;renderOrigin();}}
  }
  function renderOrigin() {
    const standaloneActive=Boolean(standalone?.active);
    projectInfo.hidden=standaloneActive||!repository;
    sourceFileGuide.hidden=standaloneActive||!fileFirstRepository;
    projectSettings.hidden=standaloneActive||!repository?.projectId;
    for(const heading of [repoName,projectTitle])setText(heading,standaloneActive?'Standalone draft':repository?.name??'Open a repository');
    setText(originStatus,(!standaloneActive&&repository?.githubWorkspaceId&&sharingEvidence?`Working branch: ${sharingEvidence.branch}. `:'')+sharingStatus(repository,standaloneActive,dirty,sharingEvidence));
    originSend.hidden=standaloneActive||!repository?.githubWorkspaceId;
    directoryPath.hidden=standaloneActive||!repository;
    listing.hidden=standaloneActive;
  }
  function renderPill() {
    projectExport.hidden=!(repository&&!standalone?.active&&drafting.state?.revision&&(core.exportManuscript||core.saveMarkdownExport));
    projectPublish.hidden=!canPublish();publishEntry.hidden=!canPublish();corkboardEntry.hidden=!canCorkboard();
    if (newDraftButton) {
      newDraftButton.setAttribute('aria-keyshortcuts', 'Meta+N Control+N');
    }
    refreshHeaderLayout();
    wordCounts?.update();
    setText(pillProject, projectLibrary.supported?(standalone?.active?'Standalone draft · Projects…':repository?.name??'Projects…'):documentOrigin(repository,Boolean(standalone?.active)));
    if(projectLibrary.supported)pillProject.setAttribute('aria-label',`Projects. ${standalone?.active?'Standalone draft':repository?.name??'No project selected'}`);
    const scene = opened && drafting.state?.scenes.find(item => item.path === opened!.path);
    const chapterTitle = !standalone?.active && scene ? drafting.state?.groups.find(group => group.id === scene.groupId)?.title : undefined;
    setText(pillChapter, chapterTitle ?? ''); pillChapter.hidden = pillChapterSep.hidden = !chapterTitle;
    pillScene.disabled = !(scene && !standalone?.active); pillChapter.setAttribute('aria-label', `Chapter: ${chapterTitle ?? ''}. Choose another chapter`);
    if (draftingStarted) binderTree.refresh();
    setText(pillTitle, currentChapter?.chapter.title || (opened ? scene?.title || basename(opened.path) : ''));
    setText(pillScene, standalone?.active ? 'Untitled draft' : opened ? (scene && scene.title) || basename(opened.path) : 'No scene open');
    pillScene.setAttribute('aria-label', fileFirstRepository && opened && !scene && !standalone?.active ? `Source file: ${pillScene.textContent}` : `Scene: ${pillScene.textContent}. Choose another scene`);
    const words = standalone?.active ? wordCount(standalone.text) : writingSummary?.sceneWords;
    setText(pillWords, words == null ? '— words' : `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`);
    if (writingSummary) {
      const count=(value:number)=>value<10000?value.toLocaleString():new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value);
      setText(goalText, `${count(writingSummary.credited)} / ${count(writingSummary.goal)}`);
      goalFill.style.width = `${Math.min(100, (writingSummary.credited / Math.max(1, writingSummary.goal)) * 100)}%`;
      const label=`Daily goal: ${writingSummary.credited.toLocaleString()} / ${writingSummary.goal.toLocaleString()} words credited today`;
      goalButton.setAttribute('aria-label',label);goalButton.title=label;writingChrome?.setGoal(`${goalText.textContent} words`,label);
    }
  }
  renderPill();

  // One live handler per document, so remounting never stacks listeners. Capture phase, so
  // app shortcuts win over editor defaults (Cmd/Ctrl+/ would otherwise toggle a comment).
  if (zoomKeyHandler) document.removeEventListener('keydown', zoomKeyHandler, true);
  zoomKeyHandler = (event: KeyboardEvent) => {
    if (disposed || event.isComposing) return;
    if(fullScreenControl&&(event.key==='F11'||(event.key==='Escape'&&fullScreenControl.active)||(event.ctrlKey&&event.metaKey&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='f'))&&!root.inert&&!document.querySelector('dialog[open]')){event.preventDefault();event.stopPropagation();if(!event.repeat)void fullScreenControl.toggle();return;}
    if(writingChrome?.hidden&&((event.metaKey||event.ctrlKey)&&['k','p','o',',','/','\\','j'].includes(event.key.toLowerCase())))writingChrome.show();
    const action = shortcutAction(event);
    if (action) { event.preventDefault(); setZoom(action); return; }
    const newShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n' && !event.shiftKey && !event.altKey;
    const covering = openPlace();
    if (covering && !root.inert && (event.metaKey || event.ctrlKey) && !event.altKey && [...document.querySelectorAll('dialog[open]')].every(node => node === covering)) {
      const key = event.key.toLowerCase(), scope = key === 'k' && !event.shiftKey ? 'all' : key === 'p' ? event.shiftKey ? 'commands' : 'files' : null;
      if (scope) { event.preventDefault(); event.stopPropagation(); openPalette(scope); return; }
    }
    if (root.inert || otherModal(newShortcut)) { if (newShortcut) event.preventDefault(); return; }
    if (dedicatedQuestions()) {
      const mod = event.metaKey || event.ctrlKey; const key = event.key.toLowerCase();
      if (mod && key === 'j' && !event.shiftKey && !event.altKey) { event.preventDefault(); event.stopPropagation(); askShortcut(); }
      else if (mod && ['k', 'p', 'o', '\\', ',', '/', 'f', 's'].includes(key)) { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) {
      if (event.key === '?' && !event.altKey && !typingTarget(event.target) && !dialog.open && !palette.isOpen()) { event.preventDefault(); toggleHelp(true); }
      return;
    }
    if (event.altKey) return;
    const key = event.key.toLowerCase();
    const run = (task: () => void) => { event.preventDefault(); event.stopPropagation(); task(); };
    if (key === ',') { run(() => { if (dialog.open) dialog.close(); else void openAppearance(); }); return; }
    if (dialog.open) { if (newShortcut) event.preventDefault(); return; }
    if (key === 'n' && !event.shiftKey && newDraftButton) run(() => { if (!event.repeat) { void newStandaloneWriting(); } });
    else if (key === 'f' && event.shiftKey) run(openManuscriptSearch);
    else if (key === 'k' && event.shiftKey) run(() => { if (!event.repeat) openCorkboard(); });
    else if (key === 'k') run(() => openPalette('all'));
    else if (key === 'p') run(() => openPalette(event.shiftKey ? 'commands' : 'files'));
    else if (key === '\\') run(() => { if (palette.isOpen()) palette.close(); navigation.toggle(); });
    else if (key === '/' || (key === '?' && event.shiftKey)) run(() => toggleHelp());
    else if (key === 'j' && !event.shiftKey) run(askShortcut);
    else if (key === 'o' && !event.shiftKey) run(() => { if (!open.disabled) open.click(); });
  };
  document.addEventListener('keydown', zoomKeyHandler, true);
  // Keyboard writers get the menus back with Escape, Tab or a command shortcut. Editing chords
  // (save, undo, redo, clipboard, select all, word/line movement) keep the page clear.
  const writingChords = new Set(['s', 'z', 'y', 'a', 'c', 'v', 'x', 'backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'meta', 'control', 'shift', 'alt']);
  const wakeFromKeys = (event: KeyboardEvent) => {
    const command = (event.metaKey || event.ctrlKey) && !writingChords.has(event.key.toLowerCase());
    if (command) typingChrome.reveal();
  };
  document.addEventListener('keydown', wakeFromKeys, true);
  // Routine status messages fade after a few seconds (text stays for assistive tech); errors stay put.
  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  // Watches text only (never the class it toggles), so it cannot retrigger itself.
  // Source notices use a fixed, scrollable slot. Their appearance/fade must not
  // change the writing surface's padding while the author is reading or typing.
  status.tabIndex = 0;
  function reserveNoticeSpace(){root.style.setProperty('--notice-space','4rem');root.style.setProperty('--manuscript-footer-space',`${corner.offsetHeight}px`);}
  const noticeResize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(reserveNoticeSpace);
  noticeResize?.observe(status);
  noticeResize?.observe(corner);
  const statusQuiet = new MutationObserver(() => {
    queueMicrotask(reserveNoticeSpace);
    if (status.classList.contains('quiet')) status.classList.remove('quiet');
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusTimer = null; if (!status.classList.contains('error')) status.classList.add('quiet');reserveNoticeSpace(); }, 4000);
  });
  statusQuiet.observe(status, {childList: true, characterData: true, subtree: true});
  applyZoom(false);

  function releaseWriter() {
    typingChrome.reveal();
    projectLifecycle.cancelPosition();
    standalone?.detach();
    questions?.clear();
    selectionAsk?.destroy(); selectionAsk = null;
    noteHint?.destroy(); noteHint = null;
    questionButton = null;
    currentChapter = null;
    writing.clearScene();
    docSession.reset(); composing = false;
    documentViews.clear();
    chapterEditor?.destroy(); chapterEditor = null; chapterWriter = null;
    editor?.destroy(); editor = null; opened = null;
    activeDocumentPane.replaceChildren();
    activeDocumentPane.removeAttribute('aria-labelledby');
    threadSidebar.render(); saveButton = null; dirtyBadge = null; setDirty(false);
  }
  function resetPreview() {
    conversations.reset();
    draftingQuestions?.clear();
    if (!reviewApplying) reviewPanel?.documentChanged();
    releaseWriter();
    documentTabs.unmount();
    if(!repository&&standalone?.supported){queueMicrotask(()=>{if(!repository&&!disposed)void startInitialSession();});return;}
    const welcome = el('div', '', 'welcome');
    welcome.append(el('p', repository ? repository.name : 'Heinlein Studio', 'eyebrow'), el('h2', repository ? 'A quiet place to write' : 'A quiet place to write'),
      el('p', repository ? 'Pick a scene from the list to start writing, or add a new scene. Your words are saved as plain text files you can open in any app.' : 'Open a folder on this Mac to keep your writing in, or start a new draft. GitHub is optional, for sharing and backup.', 'empty'));
    if(repository)welcome.append(button('New scene',()=>{void newWriting();}));
    if(!repository&&projectLibrary.supported)welcome.append(button('Open Projects',()=>void projectLibrary.open()));
    if (!repository && core.available()&&!projectLibrary.supported) welcome.append(button('Choose a GitHub repository…', () => {void github.open(true);}, 'primary github-welcome-entry'),button('Open a local folder…',()=>{void selectRepository(()=>core.pickRepository());}));
    const keys = el('dl', '', 'welcome-keys');
    for (const [shortcut, label] of [['⌘K', 'Find or do'], ['⌘P', 'Browse files'], ['⌘⇧P', 'Every command'], ['⌘,', 'Theme, fonts and size'], ['⌘/', 'All shortcuts']]) {
      const term = el('dt'); term.append(el('kbd', formatKeys(shortcut))); keys.append(term, el('dd', label));
    }
    welcome.append(keys);
    const page = el('div', '', 'page'); page.append(welcome);
    if(documentTabs.items().length||reference.hasSnapshot())mountActive(page);else showInPreview(page);
    if (chromeReady) { renderPill(); updateSaveState(); }
  }
  function reportError(error: unknown) {
    status.textContent = `Unable to open: ${typeof error === 'string' ? error : error instanceof Error ? error.message : 'The local host rejected this request.'}`;
    status.classList.add('error');
  }
  function reportDetachedRepository() {
    documentTabs.setBlocked(true);reference.setDetached(true);
    status.textContent = 'The editor changed while the folder was opening. Your text is preserved here, but the previous folder session is no longer active. Copy these edits before reopening the original folder. Saving and autosave are paused.';
    status.classList.add('error');
  }
  async function refreshRecent() {
    void repositoryHome.refresh();
    try {
      const items = await core.recentRepositories();
      recent.replaceChildren(el('span', 'Recent local folders', 'muted'));
      projectEntries.replaceChildren();
      if (!items.length) recent.append(el('span', 'None yet', 'muted'));
      for (const item of items) {
        const entry = button(item.name, () => { void selectRepository(() => core.openRecentRepository(item.id)); });
        const project = button(item.name, () => { void selectRepository(() => core.openRecentRepository(item.id)); });
        entry.disabled = selecting;
        project.disabled = selecting; recent.append(entry); projectEntries.append(project);
      }
    } catch (error) { reportError(error); }
  }
  function beginProjectSelection() {
    selecting = true;
    generation++;
    documentNavigation.cancel();
    const previousEditor = editor;
    const wasReadOnly = editor?.view.state.readOnly ?? false;
    const controls = () => [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')];
    open.disabled = true;
    controls().forEach(node => { node.disabled = true; });
    layout.inert = true;
    cancelAutosave(); cancelSaveNotice(); editor?.setEditable(false);
    status.classList.remove('error');
    status.textContent = 'Opening your writing…';
    return () => {
      selecting = false; open.disabled = !core.available(); layout.inert = false;
      editor?.setEditable(!docSession.recoveryPending && (editor !== previousEditor || !wasReadOnly));
      controls().forEach(node => { node.disabled = false; });
      if (dirty && !docSession.writePaused) scheduleAutosave();
    };
  }

  async function loadSelectedProject(selected: RepositorySession, current: number) {
    reviewPanel?.clear(); manuscriptSearch.close(); questions?.clear(); draftingQuestions?.clear();
    firstStory.clear(); github.clear();
    workspaceTabs.reset();reference.clear();splitReadingOffer.replaceChildren();splitReadingOffer.hidden=true;
    repository = selected;conversations.reset();void threadSidebar.refresh();
    fileFirstRepository = false;
    showAllFiles.checked = false;
    showAllLabel.hidden = true;
    repositoryDetached = false;
    writing.clearManuscript();
    corkboard.close(false); drafting.clear(); proposals.clear(); changesWaiting = 0;
    proposalsEntry.hidden = !proposals.supported;
    draftingEntry.hidden = !drafting.supported;
    resetPreview();
    listing.replaceChildren();undoFileRename.hidden=true;
    outline.replaceChildren();
    manifests.replaceChildren();
    renderOrigin(); currentBook = null; directoryEntries = []; renderPill();
    directoryPath.textContent = '/';
    for (const path of selected.manifests) {
      manifests.append(button(path, () => { void showManuscript(path); }, 'manifest-button'));
    }
    if (!selected.manifests.length) outline.append(el('p', selected.warning ? 'Manuscript discovery incomplete. You can still browse and read repository files.' : 'No scene manifest found. You can still browse and read repository files.', 'empty'));
    let draftState: DraftingState | null = null;
    let draftingLoadFailed = false;
    if (drafting.supported) {
      try { draftState = await drafting.load(); } catch (error) { draftingLoadFailed = true; reportError(error); }
    }
    if (disposed || current !== generation) return false;
    renderPill();
    fileFirstRepository = !selected.manifests.length && !selected.warning && !draftingLoadFailed && !draftState?.revision && !draftState?.recoveryRequired;
    renderOrigin();
    if (fileFirstRepository) {
      outline.replaceChildren(el('p', sourceFileGuide.textContent!, 'empty'));
      await showDirectory('');
      // Open the existing file browser before resuming a document, so saved
      // Binder/closed preferences cannot hide it or steal resumed focus.
      if (disposed || current !== generation) return false;
      showNavView('files'); navigation.select(false);
    } else if (draftState?.revision || draftState?.recoveryRequired || (draftState && !selected.manifests.length)) {
      showAllLabel.hidden = !draftState.revision;
      draftingEntry.hidden = Boolean(draftState.revision);
      corkboard.place(); void writing.setManuscript(core, selected, draftState);
      await showDirectory('');
      if (draftState.revision && !disposed && current === generation) showNavView('project');
    } else await Promise.all([showDirectory(''), selected.manifests[0] ? showManuscript(selected.manifests[0]) : Promise.resolve()]);
    if (!disposed && current === generation && !status.classList.contains('error')) status.textContent = `${selected.name} · Local drafting${selected.warning ? ` · ${selected.warning}` : ''}`;
    if (disposed || current !== generation) return false;
    await refreshRecent();
    if (disposed || current !== generation) return false;
    void refreshSharing();
    return !draftingLoadFailed;
  }

  async function showDirectory(path: string) {
    const current = generation;
    const request = ++directoryRequest;
    try {
      const repositoryId = repository!.id;
      const raw = await core.listDirectory(repositoryId, path);
      const filtered = Boolean(drafting.state?.revision && !showAllFiles.checked);
      const scan = filtered ? await writingEntries(raw, child => core.listDirectory(repositoryId, child), child => core.readDocument(repositoryId, child)) : null;
      const entries = scan?.entries ?? raw;
      if (disposed || current !== generation || request !== directoryRequest) return;
      directoryPath.textContent = path || '/';
      directoryPath.hidden = filtered;
      directoryEntries = entries.map(({path, name, kind}) => ({path, name, kind}));
      if (palette.scope() === 'files') palette.refresh();
      listing.replaceChildren();undoFileRename.hidden=!drafting.canUndoRename;
      if (scan?.incomplete) listing.append(el('p', 'Some entries could not be checked; uncertain files and folders remain visible.', 'muted'));
      if (!path && !entries.length && fileFirstRepository && drafting.supported) {
        listing.append(button('Start writing…',()=>{void(async()=>{
          const id=repository?.id;const state=await openDrafting();
          if(repository?.id===id&&state&&!state.revision&&!state.recoveryRequired)drafting.initialize();
        })();},'primary'));
      }
      if (path) listing.append(button('↑ Parent folder', () => { void showDirectory(parentPath(path)); }, 'file-entry parent'));
      if (core.exportManuscript||core.saveMarkdownExport) listing.append(button('Export folder…', () => {void markdownExport.open(basename(path) || repository!.name, {kind:'folder', path});}));
      for (const entry of entries) {
        const folder = entry.kind === 'directory';
        const name = filtered && !folder ? entry.name.replace(/\.(?:md|markdown)$/i, '') : entry.name;
        const item = button(`${folder ? '▸' : '·'} ${name}`, () => { void (folder ? showDirectory(entry.path) : showDocument(entry.path)); }, 'file-entry');
        item.setAttribute('aria-label', `${folder ? 'Open folder' : 'Open file'} ${name}`);
        if (!folder && /\.(md|markdown)$/i.test(entry.path) && drafting.supported) {
          item.draggable = true; item.title = 'Drag into the manuscript to move this file, or use Import repository files…';
          item.addEventListener('dragstart', event => { if (!event.dataTransfer) return; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(REPOSITORY_DRAG_TYPE, JSON.stringify({repositoryId: repository!.id, path: entry.path})); });
        }
        if(!folder&&/\.(md|markdown)$/i.test(entry.path)&&drafting.supported){
          const row=el('div','','file-entry-row');
          const rename=button('Rename…',()=>drafting.renameFile(entry.path),'file-rename');rename.setAttribute('aria-label',`Rename ${entry.name}`);rename.setAttribute('aria-haspopup','dialog');
          item.addEventListener('keydown',event=>{if(event.key==='F2'){event.preventDefault();drafting.renameFile(entry.path);}});item.title+=' · F2 to rename';
          row.append(item,rename);listing.append(row);
        } else if (folder && (core.exportManuscript||core.saveMarkdownExport)) {
          const row = el('div', '', 'file-entry-row');
          row.append(item, rowMenu(`Actions for folder ${entry.name}`, [button('Export folder…', () => {void markdownExport.open(entry.name, {kind:'folder', path:entry.path});})])); listing.append(row);
        }else listing.append(item);
      }
      if (!entries.length) listing.append(el('p', 'This folder is empty.', 'empty'));
    } catch (error) { if (!disposed && current === generation && request === directoryRequest) reportError(error); }
  }
  function editableText(path: string) {
    return /\.(md|markdown)$/i.test(path) || (/\.txt$/i.test(path) && placedText?.repositoryId === repository?.id && placedText?.path === path);
  }
  async function mountLoadedDocument({doc, draft, assembled, recoveryError}: LoadedDocument, resume?: ProjectResume) {
    const repositoryId = repository!.id;
    renderDocument(doc, draft, assembled);
    if (!recoveryError && !docSession.recoveryPending) {
      try { documentViews.restoreMountedPosition(doc.contentHash, resume); }
      catch (error) { resetPreview(); throw error; }
      scheduleProjectPosition();
      status.textContent = assembled ? `${assembled.chapter.title} · ${assembled.parts.length} source scenes` : '';
      if (draft) await clearRecovery(draft, repositoryId, docSession.documentEpoch);
      void refreshSharing();
    } else if (recoveryError) showRecoveryReadFailure(doc, recoveryError.error);
    return !recoveryError && !docSession.recoveryPending;
  }
  function renderDocument(doc: Document, draft: RecoveryDraft | null = null, assembled: AssembledChapter | null = null) {
    standalone?.detach();
    documentViews.clear();
    chapterEditor?.destroy(); chapterEditor = null;chapterWriter=null;
    questions?.clear();
    selectionAsk?.destroy(); selectionAsk = null; noteHint?.destroy(); noteHint = null;
    draftingQuestions?.clear(); questionButton = null;
    if (!reviewApplying) reviewPanel?.documentChanged(); currentChapter = null;
    if (doc.generatedCompatibility || assembled) writing.clearScene();
    else writing.openScene(repository?.projectKey ?? '', doc.path, doc.text, drafting.state?.scenes.find(scene => scene.path === doc.path)?.id);
    docSession.reset(doc, draft); composing = false;
    editor?.destroy(); editor = null; opened = doc; saveButton = null; dirtyBadge = null; setDirty(false);
    if (!assembled) drafting.updateBuffer(doc.path, doc.text);
    const sceneInfo = drafting.state?.scenes.find(scene => scene.path === doc.path);
    const {page, title, text, metadata, documentRole} = createWriterPage(doc, assembled, drafting.state, currentBook, editableText(doc.path));
    const mountedTab=documentTabs.mount({path:doc.path,title:assembled?.chapter.title || sceneInfo?.title,kind:doc.generatedCompatibility?'assembled':'source',sceneId:sceneInfo?.id,chapter:assembled?structuredClone(assembled.chapter):undefined});
    if(mountedTab)activeDocumentPane.setAttribute('aria-labelledby',mountedTab.id);
    reference.activateWriter();mountActive(page);
    currentChapter = assembled;drafting.refreshSelection();conversations.reset();void threadSidebar.refresh();
    if (assembled) renderAssembledChapter(assembled, text);
    else if (doc.generatedCompatibility) text.before(el('p', 'This assembled file has no chapter mapping in the available manifests. Open its source scenes from the file browser to edit.', 'muted'));
    if (!doc.generatedCompatibility && editableText(doc.path)) {
      libraryReviewEntry.disabled = !reviewPanel?.librarySupported || !sceneInfo;
      questionMarkerSignature = '';
      const {writer, host, toolbar, askDrafting, save, badge, ask} = createSourceEditor(text, metadata, doc, {
        scene: !!sceneInfo, canSplit: !!drafting.supported && !!drafting.state && !drafting.state.recoveryRequired,
        extensions: [reviewMarks(), typingChrome.extension],
        save: saveCurrent, showProject, sourceAction, help: () => writerAction(openHelp),
        split: splitAtCursor, askSelection: () => { void askDraftingSelection(); },
        composition(active) {
          composing = active;
          if (active) noteEditing();
          else { lastEditAt = Date.now(); scheduleSaveNotice(); }
        },
        changed(previous, raw, origin) {
          drafting.updateBuffer(doc.path, raw);
          noteEditing();
          writing.changed(previous, raw, origin);
          edits++;
          docSession.resumeAfterEdit();
          setDirty(raw !== opened?.text);
          scheduleAutosave();
        },
        typed: kind => writing.typed(kind), notice: message => { status.textContent = message; },
        position: core.projectRequest ? scheduleProjectPosition : undefined,
        selectionChanged(changed) {
          if (changed) questionMarkerSignature = '';
          draftingQuestions?.stateChanged();
        },
      });
      editor = writer; saveButton = save; dirtyBadge = badge; questionButton = ask;
      if (draftingQuestions) chatRail.body.append(draftingQuestions.element);
      selectionAsk = createSelectionAskAction(editor.view, {current: draftingSelectionState, fallback: askDrafting, keys: formatKeys('⌘J'), aiReady: aiConnected,
        revise: snapshot => { void askDraftingSelection(snapshot).then(() => draftingQuestions?.setMode('revision')); },
        ask: snapshot => {void askDraftingSelection(snapshot);}, stale: () => {status.textContent = 'The selection changed. Highlight the passage again before asking.';}});
      if (docSession.recoveryPending && draft) showRecoveryChoice(doc, draft, host);
      if (/\.(md|markdown)$/i.test(doc.path)) {
        const target = editor.view;
        toolbar.append(...markStepButtons());
        redPenKeys(target);
        const addressable = Boolean(repository && !standalone?.active && !doc.generatedCompatibility);
        if (addressable) toolbar.append(addressNotesButton(target));
        mountNoteHint(target, {canAddress: addressable, ask: () => askShortcut(), revise: suggestRevisionForSelection});
        installNoteKeys(target, annotate, addressNotes, suggestRevisionForSelection);
        if (addressable && repository) {
          const session = repository.id;
          addSourceFileActions(toolbar, core, root, session, doc.path, writer, {
            editable: () => !disposed && editor === writer && repository?.id === session && !repositoryDetached &&
              !docSession.recoveryPending && !selecting && !docSession.guardPending && !operations.busy &&
              !docSession.writePaused && !writer.view.state.readOnly,
            showSourceView, focusWriterView, notice: message => { status.textContent = message; },
          });
        }
        const roleInSource = documentRole.textContent;
        mountDocumentView(toolbar, host, target, () => {
          const value = target.state.doc.toString();
          const body = frontmatterEnd(value) ?? 0;
          return {text: value, ranges: [{from: body, to: value.length, path:doc.path}], note: body ? 'Frontmatter is not shown in Reading. See Document details or Source.' : undefined};
        }, mode => { documentRole.textContent = mode === 'reading' ? 'Reading' : roleInSource; });
      }
    }
    refreshPageHeading(true);
    renderPill(); updateSaveState(); refreshWaiting();
    title.focus({ preventScroll: true });chatRail.refresh();
  }
  function renderAssembledChapter(assembled: AssembledChapter, text: HTMLElement) {
    const key = repository?.projectKey ?? '';
    writing.openChapter(key, assembled.chapter.source, assembled.parts.map(part => part.document));
    const {reader, writer, toolbar, host, explanation, revise, save, badge} = createChapterEditor(
      text, core, repository!.id, assembled, {
        save: saveCurrent, saved: doc => writing.saved(key, doc.path, doc.text),
        open: path => { void showDocument(path); }, help: () => writerAction(openHelp),
        review: () => writerAction(() => { void reviewPanel?.reviewChapter(); }), revise: reviseSelection,
        extensions: [reviewMarks(), typingChrome.extension], notice: message => { status.textContent = message; },
        changed(next) {
          currentChapter = next;
          writing.changedChapter(next.parts.map(part => part.document));
          edits++; noteEditing();
          docSession.stageChapterEdit();
          draftingQuestions?.stateChanged();
        },
      });
    chapterEditor = reader; chapterWriter = writer; saveButton = save; dirtyBadge = badge;
    if (writer) {
      revise.after(...markStepButtons(), addressNotesButton(reader.view));
      redPenKeys(reader.view);
      mountNoteHint(reader.view, {canAddress: true, ask: () => askShortcut(), revise: () => { void reviseSelection(); }});
      installNoteKeys(reader.view, annotate, addressNotes, reviseSelection);
    }
    chapterAddressNotes = async () => {
      if (chapterEditor !== reader || disposed || selecting || repositoryDetached || operations.busy) return;
      if (dirty) { status.textContent = 'Save the chapter before asking Heinlein to address its notes.'; return; }
      const chapter = currentChapter ?? assembled; const head = reader.view.state.selection.main.head;
      const noted = chapter.parts.filter(part => findAuthorComments(chapter.text.slice(part.from, part.to)).length);
      if (!noted.length) { status.textContent = 'This chapter has no notes to address. Highlight a passage and add one first (Cmd/Ctrl+Option+M).'; status.classList.add('error'); return; }
      const part = noted.find(item => head >= item.from && head <= item.to) ?? noted[0];
      const later = noted.length - 1;
      if (!await showDocument(part.document.path, false, () => chapterEditor === reader && !disposed)) return;
      if (!editor || opened?.path !== part.document.path) return;
      await addressNotes();
      if (later && editor && opened?.path === part.document.path) status.textContent += ` ${later} more scene${later === 1 ? '' : 's'} in this chapter ${later === 1 ? 'has' : 'have'} notes. Return to the chapter and choose Address notes again for ${later === 1 ? 'it' : 'them'}.`;
    };
    const sourceHint = explanation.textContent;
    mountDocumentView(toolbar, host, reader.view, () => ({text: reader.text(), ranges: (currentChapter??assembled).parts.map((part,index,parts) => ({from:index?parts[index-1].to:part.from,to:part.to,path:part.document.path}))}), mode => { explanation.textContent = mode === 'reading' ? 'Reading the current chapter. Switch to Source to edit its scenes together.' : sourceHint; });
    async function reviseSelection() {
      if (refuseReferenceAction() || refuseReadingAction() || chapterEditor !== reader || disposed || selecting || repositoryDetached || operations.busy) return;
      if(dirty){status.textContent='Save the chapter before requesting a source-passage revision.';return;}
      const range = reader.view.state.selection.main;
      const current = () => !disposed && chapterEditor === reader && reader.view.state.selection.ranges.length === 1 && reader.view.state.selection.main.from === range.from && reader.view.state.selection.main.to === range.to;
      try {
        if (!current()) return;
        const target = chapterSelection(currentChapter??assembled, range.from, range.to);
        if (!await showDocument(target.document.path, false, current)) return;
        // Never replace intervening edits, or guess at repeated passages.
        if (!editor || opened?.path !== target.document.path || opened.contentHash !== target.document.contentHash || editor.text() !== target.document.text || docSession.recoveryPending) {
          status.textContent = 'The source scene changed or needs recovery. It is open for inspection; select the passage again before proposing a revision.';
          return;
        }
        showSourceView();
        editor.view.dispatch({selection: {anchor: target.from, head: target.to}, scrollIntoView: true});
        await askDraftingSelection();
        draftingQuestions?.setMode('revision');
        status.textContent = 'Source passage selected for a proposed revision. Describe the change, then explicitly send it. You can also edit this source scene directly.';
      } catch (error) { if (current()) {status.textContent = error instanceof Error ? error.message : String(error); status.classList.add('error');} }
    }
  }
  function showRecoveryReadFailure(doc: Document, error: unknown) {
    docSession.requireRecovery();
    editor!.setEditable(false); updateSaveState();
    const notice = el('section', '', 'recovery-notice');
    notice.setAttribute('aria-label', 'Recovery unavailable');
    notice.append(el('h3', 'Recovery could not be checked'), el('p', 'The current file is shown read-only. Editing and autosave are paused so an unknown recovery draft cannot be replaced.'), button('Retry recovery', () => { void showDocument(doc.path); }));
    preview.querySelector('.markdown-editor')!.before(notice);
    status.textContent = `Recovery could not be read: ${String(error)}. The file on disk has not been changed.`;
    status.classList.add('error');
  }
  function showRecoveryChoice(doc: Document, draft: RecoveryDraft, host: HTMLElement) {
    const epoch = docSession.documentEpoch;
    const differs = draft.baseHash !== doc.contentHash;
    editor!.setEditable(false);
    const notice = el('section', '', 'recovery-notice');
    notice.setAttribute('aria-label', 'Recover local draft');
    notice.append(el('h3', 'A local recovery draft is available'), el('p', differs
      ? 'The file on disk changed after this draft began. Restoring opens your recovered text for comparison; manuscript autosave will stay paused to protect the disk version.'
      : 'Restore your recovered text to the editor, or discard it and keep the file on disk. Restored text will autosave locally.'));
    for (const [label, text] of [['Recovery draft', draft.text], ['Current file on disk', doc.text]]) {
      const detail = el('details'); detail.append(el('summary', label), el('pre', text, 'source-text')); notice.append(detail);
    }
    notice.append(button('Restore draft', () => {
      if (!active(epoch)) return;
      docSession.restore(draft, differs);
      editor!.setEditable(true); notice.remove();
      editor!.replaceText(draft.text, 'recovery');
      status.textContent = differs ? 'Recovered text restored. The disk version changed; manuscript autosave is paused. Both versions remain available until you resolve the conflict.' : 'Recovered text restored to the editor.';
      status.classList.toggle('error', differs);
      editor!.view.focus();
    }, 'primary'), button('Discard recovery', () => {
      notice.querySelectorAll('button').forEach(control => { control.disabled = true; });
      void core.discardRecovery(repository!.id, doc.path, draft.id).then(() => {
        if (!active(epoch)) return;
        docSession.dismissRecovery(); editor!.setEditable(true); notice.remove(); updateSaveState();
        status.classList.remove('error'); status.textContent = 'Recovery discarded. The file on disk is unchanged.';
      }).catch(error => {
        if (!active(epoch)) return;
        notice.querySelectorAll('button').forEach(control => { control.disabled = false; });
        status.textContent = `Recovery could not be discarded: ${String(error)}. The recovery draft is still available.`; status.classList.add('error');
      });
    }));
    host.before(notice);
    status.textContent = 'Choose whether to restore or discard the local recovery draft before editing.';
  }
  async function showManuscript(path: string) {
    if (operations.busy) return;
    const current = generation;
    const request = ++manuscriptRequest;
    try {
      const book = await core.loadManuscript(repository!.id, path);
      if (disposed || current !== generation || request !== manuscriptRequest) return;
      renderManuscript(book);
      void writing.setManuscript(core, repository!, book);
    } catch (error) { if (!disposed && current === generation && request === manuscriptRequest) { outline.replaceChildren(el('p', 'Manuscript could not be loaded. Browse files or choose another manifest.', 'empty')); reportError(error); } }
  }
  function renderManuscript(book: Manuscript) {
    searchScopeRevision++; manuscriptSearch.invalidate();
    currentBook = book;conversations.reset();void threadSidebar.refresh();
    outline.replaceChildren(el('h3', book.project), el('p', `Manifest order · Schema ${book.schemaVersion}`, 'muted'));
    for (const volume of book.volumes) {
      const group = el('details', '', 'volume');
      group.open = true;
      group.append(el('summary', `Volume ${volume.number} · ${volume.title}`));
      for (const chapter of volume.chapters) {
        const section = el('details', '', 'chapter');
        const chapterSummary=el('summary', `${chapter.number}. ${chapter.title}`);chapterSummary.addEventListener('click',()=>{void showDocument(chapter.source,false,()=>true,chapter);});section.append(chapterSummary);
        const scenes = el('ol', '', 'scene-list');
        for (const [index, scene] of chapter.scenes.entries()) {
          const item = el('li');
          const sceneButton = button(`Scene ${index + 1} · ${basename(scene.path)}`, () => { void showDocument(scene.path); });
          sceneButton.title = scene.path;
          item.append(sceneButton);
          scenes.append(item);
        }
        section.append(scenes, button('Read assembled chapter', () => { void showDocument(chapter.source, false, () => true, chapter); }, 'compatibility'));
        group.append(section);
      }
      outline.append(group);
    }
  }
  if (core.available()) {
    updates.startChecking();
    initialHistory=refreshRecent();
    // Hosts without standalone drafts still restore project sessions.
    queueMicrotask(()=>{if(!repository&&!disposed)void startInitialSession();});
    if (core.onDraftingFilesDropped) void core.onDraftingFilesDropped(selection => {
      if (disposed || operations.busy || selecting || !repository) return;
      void drafting.importExternal(selection);
    }).then(unlisten => { if (disposed) unlisten(); else dropUnlisten = unlisten; }).catch(reportError);
    if (core.onDraftingImportError) void core.onDraftingImportError(message => { if (!disposed) { status.textContent = `Native import failed: ${message}`; status.classList.add('error'); } }).then(unlisten => { if (disposed) unlisten(); else dropErrorUnlisten = unlisten; }).catch(reportError);
    if(core.onQuitRefused)void core.onQuitRefused(message=>{root.inert=false;quitInProgress=false;status.textContent=message;}).then(unlisten=>{if(disposed)unlisten();else quitRefusedUnlisten=unlisten;}).catch(reportError);
    if(core.onCheckForUpdates)void core.onCheckForUpdates(()=>{if(!disposed)void updates.checkNow().catch(reportError);}).then(unlisten=>{if(disposed)unlisten();else checkUpdatesUnlisten=unlisten;}).catch(reportError);
    if(core.onMenuCommand)void core.onMenuCommand(id=>{if(!disposed&&isMenuCommand(id))runMenuCommand(id);}).then(unlisten=>{if(disposed)unlisten();else menuCommandUnlisten=unlisten;}).catch(reportError);
    void core.onCloseRequested(() => {
      void quitSafely().catch(reportError);
    }).then(unlisten => { if (disposed) unlisten(); else closeUnlisten = unlisten; }).catch(reportError);
  }
  else {
    open.disabled = true;
    status.textContent = 'Open Heinlein Studio in its native desktop app to choose local folders. Browser preview has no filesystem access.';
  }
  const unbindPreferences=bindPreferenceStatus(root,settingsNote);
  return { showDirectory, showDocument, showManuscript, selectRepository, saveCurrent,
    destroy: () => { spine.destroy();document.body.classList.remove('questions-integrated');window.removeEventListener('resize',fitNavigation);navigationFit?.disconnect();wordCounts?.destroy();typingChrome.destroy();unbindPreferences();clearInterval(waitingTimer);window.removeEventListener('focus',refreshWaiting);moreMenu?.destroy();fullScreenControl?.destroy();writingChrome?.destroy();documentViews.clear();navigation.destroy();markdownExport.destroy();bookPublish.destroy();home.destroy();reference.clear();documentTabs.destroy();projectLifecycle.cancelPosition();projectLibrary.destroy();chatRail.destroy();threadSidebar.destroy();mcpAccess.destroy();pillMenus.forEach(menu => menu.destroy());busyObserver.disconnect();repositoryHome.destroy(); standalone?.destroy(); updates.destroy(); github.destroy(); firstStory.destroy(); themeBuilder.destroy(); reviewPanel?.destroy(); chapterEditor?.destroy(); manuscriptSearch.close(); questions?.destroy(); selectionAsk?.destroy(); noteHint?.destroy(); draftingQuestions?.destroy(); proposals.destroy(); drafting.destroy(); dropUnlisten?.(); dropErrorUnlisten?.(); writing.destroy(); disposed = true; docSession.reset(); composing = false; editor?.destroy(); closeUnlisten?.(); quitRefusedUnlisten?.(); checkUpdatesUnlisten?.();menuCommandUnlisten?.(); root.inert=false; window.removeEventListener('beforeunload', unload); if (zoomKeyHandler) document.removeEventListener('keydown', zoomKeyHandler, true);  document.removeEventListener('keydown', wakeFromKeys, true); statusQuiet.disconnect(); noticeResize?.disconnect(); if (statusTimer) clearTimeout(statusTimer); palette.close(); helpLayer?.remove(); root.classList.remove('studio', 'typing'); }
  };
}
