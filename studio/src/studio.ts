import {insertIllustration} from './illustrations';
import {openSceneHistory} from './sceneHistory';
import {createWritingChrome} from './writingChrome';
import {createFullScreenControl} from './fullScreenControl';
import {bindPreferenceStatus,flushPreferences} from './preferences';
import {createConversationRail} from './conversationRail';
import {createChapterWriter,chapterEditExtension} from './chapterEditing';
import {createThreadSidebar} from './threadSidebar';
import {createNavSwitch,createThreadsNav,type NavMode} from './threadsNav';
import {readThreads,putThread,sceneThreadScope,groupThreadScope,chapterThreadScope,scopeForReview,type ThreadScope,type WriterThread} from './threadStore';
import {actionMenu} from './actionMenu';
import {createMarkdownExport} from './markdownExport';
import {createBookPublish} from './bookPublish';
import {createDocumentTabs,type DocumentTab} from './documentTabs';
import {createTypingChrome} from './typingChrome';
import {createReferencePane,REFERENCE_ACTION_MESSAGE} from './referencePane';
import {requestGitHub} from './githubRequests';
import type {GitHubLocalEvidence} from './githubTypes';
import {createProjectLibrary,type Project,type ProjectResume} from './projects';
import {createRepositoryHome, documentOrigin, sharingStatus} from './repositoryHome';
import {wordCount} from './writingFeedback';
import {createWordCountDialog} from './wordCountDialog';
import './wordCounts.css';
import {createStandaloneDrafts} from './standaloneDrafts';
import {createUpdatePanel} from './updatePanel';
import {createGitHubPanel} from './githubPanel';
import {createFirstStory} from './firstStory';
import { createReviewPanel } from './reviewPanel';
import { createReviewerManager } from './reviewerEditor';
import { createMarkdownReader, type ReaderContent } from './markdownReader';
import { computeReviewMarks, createReviewMarkPublisher, reviewMarkExtension, reviewMarksIn, setReviewMarks, type ReviewMarkTarget } from './reviewMarks';
import { createDocumentDetails } from './documentDetails';
import { sceneBreaks } from './sceneNavigator';
import { rowMenu } from './rowMenu';
import { createNavigationDrawer } from './navigationDrawer';
import { assembleChapter, chapterSelection, frontmatterEnd, type AssembledChapter } from './assembledChapter';
import { createManuscriptSearch, editorOffset, type SearchScope, type SearchMatch } from './manuscriptSearch';
import {Prec, StateEffect} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import { createProposalPanel } from './proposalPanel';
import {createMcpAccessPanel} from './mcpAccess';
import { createWritingPanel, type WritingSummary } from './writingPanel';
import { createEditor, rawOffset } from './editor';
import { captureSelectionQuestion, createSelectionQuestionPanel, selectionQuestionAvailability, selectionQuestionProblem, type SelectionQuestionState } from './selectionQuestion';
import { createQuestionPanel, questionBytes, QUESTION_LIMITS } from './questionPanel';
import { createSelectionAskAction } from './selectionAsk';
import { aiConnectionReady } from './aiConnection';
import { openNoteDialog } from './noteDialog';
import { clearMark, editNote, findAuthorComments, findMarks, gotoMark, insertNote, noteScope, noteTarget, type RedPenMark } from './authorComments';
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
import { openHelpSheet } from './helpSheet';
import { ZOOM_STEPS, loadZoom, saveZoom, nextZoom, shortcutAction, type ZoomAction } from './zoom';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function button(label: string, action: () => void, className = '') {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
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

export const AUTOSAVE_DELAY_MS = 600;
export const AUTOSAVE_MAX_WAIT_MS = 5000;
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
  let documentReader: ReturnType<typeof createMarkdownReader> | null = null;
  let documentView: {host: HTMLElement; toolbar: HTMLElement; source: HTMLButtonElement; reading: HTMLButtonElement; editor: EditorView; modeChanged?: (mode: 'source' | 'reading') => void} | null = null;
  let readerSourceScroll = 0;
  let editorCommands:ReturnType<typeof actionMenu>|null=null;
  const readingDocuments = new Set<string>();
  let currentChapter: AssembledChapter | null = null;
  let questionButton: HTMLButtonElement | null = null;
  let inlineRevisionKey = '';
  let selectionAsk: ReturnType<typeof createSelectionAskAction> | null = null;
  let noteHint: ReturnType<typeof createSelectionHint> | null = null;
  let selectionCaptureVersion = 0; let selectionCapturePending = false;
  let dirty = false;
  let saving = false;
  let edits = 0;
  let documentEpoch = 0;
  let disposed = false;
  let repositoryDetached = false;
  let projectResumeQueue:Promise<void>=Promise.resolve();
  let projectPositionTimer:ReturnType<typeof setTimeout>|null=null;
  let initialSessionStarted = false;
  let initialHistory:Promise<void>=Promise.resolve();
  let projectSelectionIntent=0;
  let placedText: {repositoryId:string;path:string}|null=null;
  let structuralBusy = false;
  let structuralFocusPath:string|null=null;
  let structuralEditRevision = 0;
  let proposalBusy = false;
  let proposalEditRevision = 0;
  let dropUnlisten: (() => void) | null = null;
  let dropErrorUnlisten: (() => void) | null = null;
  let recovery: RecoveryDraft | null = null;
  let recoveryPending = false;
  let writeBaseHash = '';
  let recoveryErrorMessage: string | null = null;
  let writePaused: 'conflict' | 'error' | 'discard' | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let stageQueue: Promise<unknown> = Promise.resolve();
  let staging = 0;
  let writeInFlight: Promise<boolean> | null = null;
  let saveButton: HTMLButtonElement | null = null;
  let dirtyBadge: HTMLElement | null = null;
  let guardPending: Promise<boolean> | null = null;
  let quitRefusedUnlisten:(()=>void)|null=null;
  let checkUpdatesUnlisten:(()=>void)|null=null;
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
    const label = recoveryPending ? 'Recovery available' : saving ? 'Saving on this Mac…' : dirty ? (writePaused ? 'Unsaved · autosave paused' : 'Unsaved changes') : 'Saved on this Mac';
    if (dirtyBadge) dirtyBadge.textContent = label;
    if (chromeReady) {
      const fullState=standalone?.active ? (dirty?'Keeping on this Mac…':'Kept on this Mac') : dirtyBadge ? label : opened?.generatedCompatibility ? 'Assembled chapter' : opened ? 'Read-only' : 'Nothing open';
      pillSaveLabel.textContent=standalone?.active?(dirty?'Keeping':'Kept'):dirtyBadge?(recoveryPending?'Recovery':writePaused?'Paused':saving?'Saving':dirty?'Unsaved':'Saved'):opened?.generatedCompatibility?'Assembled':opened?'Read-only':'Nothing open';pillSave.setAttribute('aria-label',fullState);
      pillSave.dataset.state = !dirtyBadge ? 'idle' : recoveryPending || writePaused ? 'error' : saving ? 'saving' : dirty ? 'dirty' : 'saved';
    }
    if (saveButton) saveButton.disabled = saving || recoveryPending || !dirty;
    if (chromeReady) renderOrigin();
    draftingQuestions?.stateChanged();
    reviewPanel?.stateChanged();
    if (documentView) {documentView.reading.disabled = recoveryPending; documentView.reading.title = recoveryPending ? 'Resolve recovery in Source before using Reading.' : '';}
    if (recoveryPending && readingActive()) setDocumentView('source');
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
  function cancelAutosave() {
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    if (maxWaitTimer !== null) clearTimeout(maxWaitTimer);
    autosaveTimer = null; maxWaitTimer = null;
  }
  function scheduleAutosave() {
    if (disposed || structuralBusy || selecting || repositoryDetached || recoveryPending || guardPending || (!editor&&!chapterWriter)) { cancelAutosave(); return; }
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    const flush = () => { cancelAutosave(); void persistCurrent(false); };
    autosaveTimer = setTimeout(flush, AUTOSAVE_DELAY_MS);
    // Continuous typing must not postpone the first durable snapshot forever.
    // While a save is pending this timer stages only, without a concurrent save.
    if (maxWaitTimer === null) maxWaitTimer = setTimeout(flush, AUTOSAVE_MAX_WAIT_MS);
  }
  function active(epoch: number) { return !disposed && epoch === documentEpoch; }
  // Recovery writes are ordered separately, so typing during a slow manuscript
  // save can still become durable without allowing concurrent manuscript saves.
  function stageCurrent() {
    const snapshot = {epoch: documentEpoch, repositoryId: repository!.id, path: opened!.path, baseHash: writeBaseHash, text: editor!.text()};
    staging++;
    const task = stageQueue.then(async () => {
      if (!active(snapshot.epoch)) return null;
      const draft = await core.stageRecovery(snapshot.repositoryId, snapshot.path, snapshot.baseHash, snapshot.text);
      if (!active(snapshot.epoch)) return null;
      recovery = draft;
      if (draft.text === editor?.text()) recoveryErrorMessage = null;
      return {snapshot, draft};
    });
    stageQueue = task.catch(() => {}).finally(() => { staging--; });
    return task;
  }
  function recoveryFailure(error: unknown) {
    writePaused = 'error'; updateSaveState();
    recoveryErrorMessage = `Recovery could not be saved: ${String(error)}. Your edits remain in this window; keep it open and retry Save. The manuscript was not written for this snapshot.`;
    status.textContent = recoveryErrorMessage;
    status.classList.add('error');
  }
  async function clearRecovery(draft: RecoveryDraft, repositoryId: string, epoch: number) {
    // A newer staged draft is not ours to remove. The native CAS also protects
    // against a stage finishing between this check and the delete.
    if (!active(epoch) || recovery?.id !== draft.id) return true;
    try {
      await core.discardRecovery(repositoryId, draft.path, draft.id);
      if (active(epoch) && recovery?.id === draft.id) recovery = null;
      return true;
    } catch (error) {
      if (!active(epoch) || recovery?.id !== draft.id) return true;
      status.textContent = `Manuscript saved locally, but recovery cleanup failed: ${String(error)}. The saved file is safe; a recovery copy remains.`;
      status.classList.add('error');
      return false;
    }
  }
  async function persistChapter():Promise<boolean> {
    const writer=chapterWriter,epoch=documentEpoch;if(!writer||!repository||repositoryDetached||disposed)return false;
    if(saving)return false;saving=true;updateSaveState();
    try{const clean=await writer.save();if(!active(epoch)||chapterWriter!==writer)return false;
      currentChapter=writer.view();if(opened)opened={...opened,text:currentChapter.text};writePaused=null;setDirty(!clean);status.textContent=clean?'Chapter saved to its source scenes on this Mac.':'Earlier chapter edits saved; newer edits are still being kept.';return clean;
    }catch(error){if(active(epoch)){writePaused='error';status.textContent=`Chapter save paused: ${String(error)}. Your chapter buffer and staged scene drafts are retained.`;status.classList.add('error');}return false;}
    finally{if(active(epoch)){saving=false;updateSaveState();if(dirty&&!writePaused)scheduleAutosave();}}
  }
  async function persistCurrent(manual: boolean): Promise<boolean> {
    if(chapterWriter){if(!manual&&writePaused){try{await chapterWriter.stage();}catch(error){reportError(error);}return false;}return persistChapter();}
    if(standalone?.active)return standalone.flush();
    if (repositoryDetached) { reportDetachedRepository(); return false; }
    if (disposed || proposalBusy || selecting || !opened || !editor || !repository || recoveryPending) return false;
    if (writeInFlight) {
      if (manual) {
        const epoch = documentEpoch;
        await writeInFlight;
        if (!active(epoch)) return false;
        return dirty ? persistCurrent(true) : true;
      }
      try { await stageCurrent(); } catch (error) { if (!disposed) recoveryFailure(error); }
      return false;
    }
    if (!dirty && !recovery) return true;
    const epoch = documentEpoch;
    saving = true; updateSaveState();
    let failed = false;
    const task = (async () => {
      let staged: Awaited<ReturnType<typeof stageCurrent>>;
      try { staged = await stageCurrent(); }
      catch (error) { if (active(epoch)) recoveryFailure(error); failed = true; return false; }
      if (!staged || !active(epoch)) return false;
      const {snapshot, draft} = staged;
      if (!dirty && snapshot.text === opened!.text) {
        await clearRecovery(draft, snapshot.repositoryId, epoch);
        return true;
      }
      if (writePaused && !manual) return false;
      if (manual) writePaused = null;
      cancelSaveNotice();
      status.classList.remove('error');
      if (manual) status.textContent = `Saving ${snapshot.path}…`;
      let saved: Document;
      try {
        saved = await core.saveDocument(snapshot.repositoryId, snapshot.path, snapshot.baseHash, snapshot.text);
      } catch (error) {
        failed = true;
        if (active(epoch)) {
          writePaused = /conflict|changed/i.test(String(error)) ? 'conflict' : 'error';
          status.textContent = `Save failed: ${String(error)}. ${recoveryErrorMessage ?? 'A draft is kept in local recovery.'} Automatic manuscript saves are paused; compare the file on disk before retrying a conflict.`;
          status.classList.add('error');
        }
        return false;
      }
      if (!active(epoch)) return false;
      opened = saved; writeBaseHash = saved.contentHash; reference.markChanged(saved.path);
      writing.saved(repository?.projectKey ?? '', snapshot.path, saved.text);
      editor!.markSaved(saved.text);
      setDirty(editor!.text() !== saved.text);
      const cleaned = await clearRecovery(draft, snapshot.repositoryId, epoch);
      if (!active(epoch)) return false;
      if (dirty && recoveryErrorMessage) { status.textContent = recoveryErrorMessage; status.classList.add('error'); }
      else if (cleaned) {
        if (dirty) status.textContent = 'Saved the submitted revision. Newer edits are still unsaved.';
        else {
          if (status.textContent === `Saving ${snapshot.path}…`) status.textContent = '';
          queueSaveNotice(saved.path, epoch);
        }
      }
      return !dirty;
    })();
    writeInFlight = task;
    try { return await task; }
    finally {
      if (writeInFlight === task) writeInFlight = null;
      if (active(epoch)) {
        saving = false; updateSaveState();
        if(!dirty&&!failed)void refreshSharing();
        if (dirty && !failed && !writePaused) scheduleAutosave();
      }
    }
  }
  async function saveCurrent(): Promise<boolean> {
    cancelAutosave();
    return persistCurrent(true);
  }
  async function discardCurrent(): Promise<boolean> {
    if(chapterWriter){cancelAutosave();writePaused='discard';try{await chapterWriter.discard();return true;}catch(error){reportError(error);return false;}}
    cancelAutosave();
    const epoch = documentEpoch;
    const revision = edits;
    // If the subsequent read/picker fails, keep the visible buffer and do not
    // unexpectedly autosave text the author just asked to discard.
    writePaused = 'discard';
    await stageQueue;
    if (!active(epoch) || revision !== edits) return false;
    try {
      if (recovery && !repositoryDetached) await core.discardRecovery(repository!.id, opened!.path, recovery.id);
      if (!active(epoch) || revision !== edits) return false;
      recovery = null;
      return true;
    } catch (error) {
      status.textContent = `Recovery could not be discarded: ${String(error)}. Your edits remain here.`;
      status.classList.add('error');
      return false;
    }
  }
  function allowLeave(): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    if (structuralBusy) { status.textContent = 'Finish the current manuscript change before leaving.'; return Promise.resolve(false); }
    if(standalone?.active) return standalone.flush();
    if (saving || staging) { status.textContent = 'Wait for the current local save to finish; your editor is still available.'; return Promise.resolve(false); }
    if(!dirty&&chapterWriter)return chapterWriter.stage().then(()=>true).catch(error=>{reportError(error);return false;});
    if (!dirty) return recovery && !recoveryPending ? persistCurrent(false) : Promise.resolve(true);
    if (guardPending) return Promise.resolve(false);
    cancelAutosave();
    const prompt = el('dialog', '', 'appearance-dialog');
    prompt.setAttribute('aria-label', 'Unsaved changes');
    prompt.append(el('h2', 'Keep your changes?'), el('p', currentChapter?'This chapter has unsaved changes. Save them to their source scenes before leaving, or discard their recovery drafts.':'This scene has unsaved changes. Save them before leaving, or discard them and their recovery copy.'));
    guardPending = new Promise(resolve => {
      let settled = false;
      let committing = false;
      const finish = (allowed: boolean) => {
        if (settled || committing) return;
        settled = true; prompt.remove(); guardPending = null;
        if (!allowed && !writePaused) scheduleAutosave();
        resolve(allowed);
      };
      const commit = (action: () => Promise<boolean>) => {
        if (committing || settled) return;
        committing = true; prompt.querySelectorAll('button').forEach(control => { control.disabled = true; });
        void action().then(ok => { committing = false; finish(ok); });
      };
      prompt.append(button('Keep editing', () => finish(false)), button('Discard changes', () => commit(discardCurrent)), button('Save and continue', () => commit(saveCurrent), 'primary'));
      prompt.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
      root.append(prompt);
      if (prompt.showModal) prompt.showModal(); else prompt.setAttribute('open', '');
      prompt.querySelector('button')?.focus();
    });
    return guardPending;
  }
  const unload = (event: BeforeUnloadEvent) => { if (dirty || saving || staging || structuralBusy) { event.preventDefault(); event.returnValue = ''; } };
  window.addEventListener('beforeunload', unload);
  let selecting = false;
  let repository: RepositorySession | null = null;
  let fileFirstRepository = false;
  let directoryRequest = 0;
  let documentRequest = 0;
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
  proposalsEntry.setAttribute('aria-haspopup', 'dialog');
  proposalsEntry.title = 'All revisions · external proposals and in-app suggestions';
  proposalsEntry.hidden = true;

  // Floating status pill: where you are, what you've written, and the way into everything else.
  let writingChrome:ReturnType<typeof createWritingChrome>|undefined;
  let fullScreenControl:ReturnType<typeof createFullScreenControl>|undefined;
  let appCommands:ReturnType<typeof actionMenu>|undefined;
  let headerMedia:MediaQueryList|undefined;
  const pill = el('header', '', 'status-pill chrome');
  pill.setAttribute('aria-label', 'Writing status');
  const pillProject = core.projectRequest?button('Projects…',()=>void projectLibrary.open(),'pill-project project-switcher'):el('span','Heinlein Studio','pill-muted pill-project');
  if(core.projectRequest)pillProject.setAttribute('aria-haspopup','dialog');
  const pillChapter = button('', () => {}, 'pill-chapter pill-menu'); pillChapter.hidden = true;
  const pillChapterSep = el('span', '/', 'pill-muted'); pillChapterSep.hidden = true;
  const pillScene = button('No scene open', () => {}, 'pill-scene pill-menu'); pillScene.disabled = true;
  pillChapter.setAttribute('aria-label', 'Chapters');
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
  const paletteButton = button(formatKeys('⌘K'), () => openPalette('scenes'), 'pill-key');
  paletteButton.setAttribute('aria-label', 'Open command palette'); paletteButton.title = 'Jump to a scene, file or command (Cmd/Ctrl+K)';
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
  const helpButton = button('shortcuts', () => toggleHelp(), 'ghost');
  helpButton.prepend(el('kbd', formatKeys('⌘/')), ' '); helpButton.setAttribute('aria-haspopup', 'dialog');
  corner.append(appearance, helpButton);

  const layout = el('main', '', 'workspace');
  const files = el('section', '', 'files nav-view');
  files.setAttribute('aria-label', 'Repository files');
  const repoName = el('h2', 'Open a repository');
  const directoryPath = el('p', '', 'path');
  const originStatus=el('p','','repository-origin-status');originStatus.setAttribute('role','status');
  const originSend=button('Send to GitHub…',()=>{void github.openSend();},'repository-send');originSend.hidden=true;originSend.setAttribute('aria-haspopup','dialog');
  const projectLibrary=createProjectLibrary(core,{
    current:()=>standalone?.active?null:repository,
    switchProject,
    openLocal:async()=>{const before=repository?.id;await dirtySync;if(writeInFlight)await writeInFlight;await stageQueue;if(dirty&&!await saveCurrent())return false;await selectRepository(()=>core.pickRepository());return !!repository&&repository.id!==before&&!repositoryDetached;},
    createLocal:async name=>{
      const before=repository?.id;
      await dirtySync;if(writeInFlight)await writeInFlight;await stageQueue;
      if(dirty&&!await saveCurrent())return false;
      let creationError:unknown;
      await selectRepository(async()=>{try{return core.createLocalProject?await core.createLocalProject(name):await core.projectRequest!({action:'create',name}) as RepositorySession|null;}catch(error){creationError=error;throw error;}});
      if(creationError)throw creationError;
      return !!repository&&repository.id!==before&&!repositoryDetached;
    },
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
    problem: () => dirty || saving || recoveryPending || recoveryErrorMessage || structuralBusy || selecting || repositoryDetached ? 'Save your story and resolve recovery drafts before proofing or preparing a publishing copy.' : null,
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
      if (disposed || selecting || structuralBusy || saving || staging) return;
      const revision = edits,epoch=documentEpoch,session=repository?.id;
      if (!await allowLeave() || disposed || revision !== edits || saving || structuralBusy || selecting || staging) return;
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
      if (!disposed && revision === edits && epoch === documentEpoch && session === repository?.id && !projectWritingBlocksLeave() && !saving && !structuralBusy && !selecting && !staging) {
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
  const mcpAccess=createMcpAccessPanel(core,{current:()=>({session:standalone?.active?null:repository,problem:structuralBusy||selecting||repositoryDetached?'Finish the current project change before allowing access.':null})});
  if(mcpAccess.supported){const entry=button('AI connections…',()=>{void mcpAccess.open();});entry.setAttribute('aria-haspopup','dialog');corner.append(entry);const projectEntry=button('AI connections…',()=>{void mcpAccess.open();},'project-connection-entry');projectEntry.setAttribute('aria-haspopup','dialog');files.insertBefore(projectEntry,filesBody);}
  const reviewerManager=createReviewerManager(core,root);
  if(core.listCustomReviewers&&core.saveCustomReviewer){const entry=button('Reviewers…',()=>{void reviewerManager.open();});entry.setAttribute('aria-haspopup','dialog');corner.append(entry);}
  openGitHubEntry.setAttribute('aria-haspopup', 'dialog');
  const githubEntry = button('GitHub actions…', () => {void github.open();}, 'github-entry');
  githubEntry.setAttribute('aria-haspopup', 'dialog');
  const github = createGitHubPanel(core, {
    session: () => standalone?.active ? null : repository,
    saveForSend: async () => {await dirtySync; if(writeInFlight)await writeInFlight; await stageQueue; return dirty ? saveCurrent() : !recoveryPending && !recoveryErrorMessage && !writePaused;},
    problem: () => dirty || saving || recoveryPending || recoveryErrorMessage || structuralBusy || selecting || repositoryDetached ? 'Save your writing and resolve recovery before preparing a GitHub action.' : null,
    settle: async () => {await dirtySync; if (writeInFlight) await writeInFlight; await stageQueue;},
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
  const publishEntry = button('Publish book…', () => {if (drafting.state) bookPublish.open(drafting.state.project);}, 'publish-entry');
  publishEntry.setAttribute('aria-haspopup', 'dialog'); publishEntry.hidden = true;
  corner.prepend(openGitHubEntry, firstStoryEntry, publishEntry, githubEntry, updateEntry);
  const draftingEntry = button('Open library', () => { void openDrafting(); }, 'drafting-entry');
  draftingEntry.hidden = true;
  const outline = el('div');
  outline.append(el('p', 'Open a folder with a scene-manifest.json to browse manuscript order.', 'empty'));
  let threadScopeOverride:ThreadScope|null=null;
  let threadContext:{scopeId:string;source:string;label:string}|null=null;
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
  manuscriptBody.append(projectHead, draftingEntry, manifests, outline);
  manuscriptPane.append(manuscriptBody);
  async function openChapterGroup(id:string) {
    const state=drafting.state;if(!state||!repository)return;
    const scope=groupThreadScope(id,state);
    if(!scope.scenePaths?.length){status.textContent='This chapter has no scenes yet.';return;}
    const chapter:Chapter={number:state.groups.findIndex(g=>g.id===id)+1,title:scope.label,path:'',source:`__chapter__/${encodeURIComponent(id)}.md`,scenes:scope.scenePaths.map(path=>({path}))};
    if(await showDocument(chapter.source,false,()=>drafting.state?.revision===state.revision,chapter)){
      threadScopeOverride=scope;void threadSidebar.refresh();chatRail.refresh();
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
    try{if(disposed||selecting||structuralBusy||!await standalone.prepareReview())return false;void threadSidebar.refresh();return true;}
    catch(error){reportError(error);return false;}
  }
  async function openRevisions(){if(await prepareWritingReview())await proposals.open();}
  function documentThreadScope():ThreadScope|null {
    const draft=standalone?.reviewTarget;
    if(standalone?.active)return draft?{kind:'scene',id:`draft:${draft.draft.id}`,label:'Standalone draft',path:draft.path,sceneId:draft.sceneId??undefined}:null;
    if(!repository)return null;
    if(currentChapter){const match=/^__chapter__\/(.+)\.md$/.exec(currentChapter.chapter.source);const id=match?decodeURIComponent(match[1]):null;
      return id&&drafting.state?.groups.some(g=>g.id===id)?groupThreadScope(id,drafting.state):chapterThreadScope(currentChapter.chapter);}
    return opened?sceneThreadScope(opened.path,drafting.state):{kind:'project',id:'project',label:repository.name};
  }
  function currentThreadScope():ThreadScope|null {return threadScopeOverride??documentThreadScope();}
  async function openWriterThread(thread:WriterThread|undefined,scope:ThreadScope) {
    if(standalone?.active){if(disposed||selecting||!await prepareWritingReview())return;threadScopeOverride=scope;threadContext=null;reviewPanel?.hide();draftingQuestions?.openConversation(thread);syncHeinleinLayout();return;}
    if(!repository||disposed||selecting||repositoryDetached)return;
    if(scope.kind==='scene'&&scope.sceneId){const scene=drafting.state?.scenes.find(s=>s.id===scope.sceneId);if(scene)scope=sceneThreadScope(scene.path,drafting.state);}
    if(draftingQuestions?.activity()==='Asking…'){status.textContent='Wait for the current question or cancel it before switching threads.';return;}
    if(scope.kind==='scene'&&scope.path&&opened?.path!==scope.path&&!currentChapter?.parts.some(p=>p.document.path===scope.path)){await showDocument(scope.path);if(opened?.path!==scope.path)return;}
    threadScopeOverride=scope;threadContext=null;const threadEpoch=documentEpoch,threadRevision=drafting.state?.revision;
    if(scope.kind==='chapter'&&scope.scenePaths?.length&&!currentChapter){
      const session=repository.id;const snapshots:string[]=[];let total=0;
      for(const path of currentThreadScope()?.scenePaths??[]){
        const document=await core.readDocument(session,path);if(repository?.id!==session||disposed||documentEpoch!==threadEpoch||drafting.state?.revision!==threadRevision)return;
        const text=opened?.path===path&&editor?editor.text():document.text;total+=questionBytes(text)+(snapshots.length?2:0);
        if(total>QUESTION_LIMITS.scene){status.textContent='This chapter is too large for conversation context. Choose a smaller scene.';return;}
        snapshots.push(text);
      }
      threadContext={scopeId:scope.id,source:snapshots.join('\n\n'),label:`${scope.label} · chapter context snapshot`};
    }
    reviewPanel?.hide();if(draftingQuestions)chatRail.body.append(draftingQuestions.element);draftingQuestions?.openConversation(thread);syncHeinleinLayout();
  }
  const threadSidebar=createThreadSidebar(core,{
    project:()=>{const session=reviewRepository();return session&&(!repositoryDetached||standalone?.active)?{id:session.projectKey??session.id,repositoryId:session.id}:null;},
    scope:documentThreadScope,
    reviewScope:result=>standalone?.active?documentThreadScope()??scopeForReview(result,null,null):scopeForReview(result,drafting.state,currentBook),
    open:thread=>openThread(thread),
    rendered:()=>refreshNavSwitch(),
    create:scope=>{void openWriterThread(undefined,scope).catch(reportError);}
  });
  /** Open a saved thread in the Heinlein panel, wherever that panel is showing. */
  async function openThread(thread:WriterThread){
      if(thread.kind==='review'){
        if(!thread.reviewId)return;
        if(standalone?.active){if(!await prepareWritingReview())return;draftingQuestions?.collapse();await reviewPanel?.openSaved(thread.reviewId);syncHeinleinLayout();return;}
        if(!opened&&thread.scope.scenePaths?.[0])await showDocument(thread.scope.scenePaths[0]);
        if(thread.scope.kind==='scene'&&thread.scope.path&&opened?.path!==thread.scope.path&&!currentChapter?.parts.some(p=>p.document.path===thread.scope.path)){await showDocument(thread.scope.path);if(opened?.path!==thread.scope.path)return;}
        threadScopeOverride=thread.scope;draftingQuestions?.collapse();await reviewPanel?.openSaved(thread.reviewId);syncHeinleinLayout();
      }else await openWriterThread(thread,thread.scope);
  }
  const chatRail=createConversationRail(threadSidebar.element,()=>standalone?.active?standalone.writingElement:documentReader&&!documentReader.element.hidden?documentReader.element:(chapterEditor??editor)?.view.contentDOM??null,returnFromQuestions,modal=>navigation.suspend(modal));
  // The sidebar does double duty: Manuscript (the binder) or Threads (Heinlein chats and reviews, opened as tabs).
  let navMode:NavMode='manuscript',navView:'project'|'files'='project';
  const navSwitch=createNavSwitch(mode=>setNavMode(mode,true));
  const threadsNav=createThreadsNav({
    project:()=>{const session=reviewRepository();return session&&!repositoryDetached&&!standalone?.active?{id:session.projectKey??session.id}:null;},
    open:thread=>openThreadTab(thread),
    create:()=>{void newChatTab().catch(reportError);},
    canCreate:()=>!repository||standalone?.active?'Open a project to start a chat.':!opened&&!currentChapter?'Open a scene first. A new chat starts about the scene you have open.':null,
    openTabs:()=>documentTabs.threadIds(),
    changed:()=>threadSidebar.render(),
  });
  const navPanel = el('section', '', 'panel nav-panel'); navPanel.setAttribute('aria-label', 'Project navigator');
  navPanel.append(navSwitch.element, manuscriptPane, threadsNav.element, files);
  /** The drawer shows the project tree (or Threads, by the switch), or the source files view reached from the project menu. */
  function showNavView(view: 'project' | 'files', focus = false) {
    navView=view;const threads=view==='project'&&navMode==='threads';
    manuscriptPane.hidden = view !== 'project' || threads; files.hidden = view !== 'files'; threadsNav.element.hidden=!threads;
    navSwitch.element.hidden = view !== 'project' || Boolean(standalone?.active);
    refreshNavSwitch();
    if (focus) (view === 'files' ? backToProject : threads ? null : projectMenu.querySelector('summary'))?.focus();
  }
  function refreshNavSwitch(){navSwitch.set(navMode,threadsNav.render());}
  function setNavMode(mode:NavMode,fromSwitch=false){
    navMode=mode;showNavView('project');
    if(mode==='threads')void threadSidebar.refresh();
    if(fromSwitch)navSwitch.element.querySelector<HTMLElement>(`[data-mode="${mode}"]`)?.focus({preventScroll:true});
  }
  function showProject(focus = true) { navMode='manuscript'; showNavView('project'); navigation.select(focus); }
  showNavView(projectLibrary.supported ? 'project' : 'files');
  const preview = el('section', '', 'panel preview');
  preview.setAttribute('aria-label', 'Document preview');
  preview.tabIndex = 0;
  const activeDocumentPane=el('section','','active-document-pane');activeDocumentPane.id='active-document-pane';activeDocumentPane.setAttribute('role','tabpanel');
  const readingPanes=el('div','','document-reading-panes');
  const documentWorkspace=el('div','','document-workspace');
  const documentCommandBar=el('div','','document-command-bar');
  const splitReadingOffer=el('div','','split-reading-offer');splitReadingOffer.hidden=true;
  const reference=createReferencePane(core,{binding:()=>!disposed&&!selecting&&!repositoryDetached&&repository?{session:repository.id,generation}:null,
    edit:path=>{void showDocument(path);},focusWriter:()=>{focusWriterView();if(!editor&&!chapterEditor)activeDocumentPane.focus();}});
  const documentTabs=createDocumentTabs({open:openDocumentTab,close:closeDocumentTab,read:tab=>{if(!repositoryDetached&&!selecting)void reference.read({path:tab.path,sceneId:tab.sceneId});}});
  for(const host of [activeDocumentPane,documentCommandBar])for(const event of ['focusin','pointerdown'])host.addEventListener(event,e=>{if((e.target as Element)?.closest('.markdown-editor,.source-text,.markdown-reader,.md-view-toggle'))reference.activateWriter();});activeDocumentPane.tabIndex=-1;
  activeDocumentPane.addEventListener('scroll',scheduleProjectPosition);
  const typingChrome=createTypingChrome({root,writerPane:activeDocumentPane,controls:[documentTabs.element,documentCommandBar,splitReadingOffer],canHide:()=>!disposed&&!structuralBusy&&!selecting&&!repositoryDetached&&!recoveryPending&&!root.inert&&!readingActive()});
  readingPanes.append(activeDocumentPane,reference.element);documentWorkspace.append(typingChrome.element,readingPanes);
  // A Heinlein thread can fill the writing area as its own tab. The scene underneath stays loaded.
  const chatTabPane=el('section','','chat-tab-pane');chatTabPane.id='chat-tab-pane';chatTabPane.setAttribute('role','tabpanel');chatTabPane.hidden=true;documentWorkspace.append(chatTabPane);
  let chatTab:DocumentTab|null=null,underTab:DocumentTab|null=null,switchingThread=false,newChats=0;
  function heinleinDetail(){return draftingQuestions?.visible()?draftingQuestions.element:reviewPanel?.visible()?reviewPanel.element:null;}
  function enterChatTab(tab:DocumentTab,prior:DocumentTab|undefined){
    if(prior&&prior.kind!=='thread')underTab=prior;
    chatTab=tab;root.classList.add('chat-tab-active');documentWorkspace.classList.add('chat-tab-showing');chatTabPane.hidden=false;chatTabPane.setAttribute('aria-labelledby',tab.id);
    if(!preview.contains(documentWorkspace))preview.replaceChildren(documentWorkspace);
    syncHeinleinLayout();refreshNavSwitch();
  }
  function leaveChatTab(){
    if(!chatTab)return;chatTab=null;root.classList.remove('chat-tab-active');documentWorkspace.classList.remove('chat-tab-showing');chatTabPane.hidden=true;chatTabPane.removeAttribute('aria-labelledby');
    // The conversation is saved; tuck it away so the page is just the page again.
    switchingThread=true;try{if(draftingQuestions?.visible())draftingQuestions.collapse();if(reviewPanel?.visible())reviewPanel.hide();}finally{switchingThread=false;}
    for(const child of [...chatTabPane.children])chatRail.body.append(child);
    syncHeinleinLayout();refreshNavSwitch();
  }
  async function openThreadTab(thread:WriterThread){
    if(disposed||selecting||repositoryDetached||standalone?.active)return;
    switchingThread=true;
    try{
      const live=thread.kind==='conversation'&&draftingQuestions?.currentThread()?.id===thread.id&&draftingQuestions.visible();
      if(!live)await openThread(thread);
      if(!heinleinDetail())return;
      const prior=documentTabs.active();
      const tab=documentTabs.showThread({kind:'thread',path:`thread:${thread.id}`,title:thread.title,threadId:thread.id,threadKind:thread.kind});
      enterChatTab(tab,prior);
    }finally{switchingThread=false;}
    chatTabPane.querySelector<HTMLElement>('textarea,h2,h3')?.focus({preventScroll:true});
  }
  async function newChatTab(){
    const scope=currentThreadScope();if(!scope||standalone?.active)return;
    switchingThread=true;
    try{
      await openWriterThread(undefined,scope);if(!draftingQuestions?.visible())return;
      const prior=documentTabs.active(),id=`new-${++newChats}`;
      const tab=documentTabs.showThread({kind:'thread',path:`thread:${id}`,title:'New chat',threadId:id,threadKind:'conversation'});
      enterChatTab(tab,prior);
    }finally{switchingThread=false;}
    chatTabPane.querySelector<HTMLElement>('textarea')?.focus({preventScroll:true});
  }
  /** A new chat tab takes its saved thread's id and title once its first message is kept. */
  function syncChatTab(){
    const thread=draftingQuestions?.currentThread();
    if(chatTab?.threadKind==='conversation'&&thread&&(chatTab.threadId===thread.id||chatTab.threadId?.startsWith('new-')))documentTabs.updateThread(chatTab,thread.id,thread.title);
  }
  async function openThreadTabFromTab(tab:DocumentTab){
    if(tab===chatTab){chatTabPane.querySelector<HTMLElement>('textarea')?.focus({preventScroll:true});return true;}
    const project=threadsNav&&reviewRepository();let thread:WriterThread|undefined;
    try{thread=project?readThreads(project.projectKey??project.id).find(t=>t.id===tab.threadId):undefined;}catch(error){reportError(error);return false;}
    if(thread){await openThreadTab(thread);return chatTab===tab;}
    documentTabs.remove(tab);refreshNavSwitch();status.textContent='That chat had no messages yet, so its tab was closed.';return false;
  }
  function mountActive(page:HTMLElement){leaveChatTab();typingChrome.reset();if(window.matchMedia?.('(max-width:760px)').matches)navigation.close();activeDocumentPane.replaceChildren(page);if(!preview.contains(documentWorkspace))preview.replaceChildren(documentWorkspace);refreshHeaderLayout();}
  function refuseReferenceAction(){if(!reference.fromReference())return false;status.textContent=REFERENCE_ACTION_MESSAGE;status.classList.add('error');return true;}
  function writerAction(run:()=>void){if(!refuseReferenceAction())run();}
  // Reading has no editing selection: nothing may act on the hidden editor's caret or selection from there.
  function refuseReadingAction(){if(!readingActive())return false;status.textContent='Switch to Source to use this. Reading view has no editing selection.';status.classList.add('error');return true;}
  function sourceAction(run:()=>void){if(!refuseReferenceAction()&&!refuseReadingAction())run();}
  const readingActive=()=>standalone?.active?standalone.reading:Boolean(documentReader&&!documentReader.element.hidden);
  const readingKey=()=>repository&&opened?`${repository.id}\0${opened.path}`:null;
  function focusWriterView(){if(standalone?.active){standalone.focusWriting();return;}if(readingActive())documentReader!.focus();else (editor??chapterEditor)?.view.focus();}
  // Source position stays writer authority. Reader scroll is never stored as a CodeMirror position.
  function writerScrollTop(){return readingActive()?readerSourceScroll:primaryScroller()?.scrollTop??0;}
  function showSourceView(){if(standalone?.active){standalone.showSource();return;}if(readingActive())setDocumentView('source');}
  function setDocumentView(mode:'source'|'reading'){
    typingChrome.reset();
    if(standalone?.active){if(mode==='source')standalone.showSource();return;}
    const reader=documentReader,view=documentView;
    if(!reader||!view)return;
    if(mode==='reading'&&recoveryPending){status.textContent='Resolve recovery in Source before using Reading.';status.classList.add('error');return;}
    const key=readingKey();
    if(key){if(mode==='reading')readingDocuments.add(key);else readingDocuments.delete(key);}
    if(mode==='reading'&&!readingActive()){
      readerSourceScroll=primaryScroller()?.scrollTop??0;
      view.host.hidden=true;reader.element.hidden=false;reader.update();
      // The toggle keeps focus, so it has to stay in view with the start of the formatted text.
      // Only the real scroller moves: scrollIntoView would also shift the overflow-hidden Studio root.
      const scroller=primaryScroller();
      if(scroller&&scroller.contains(view.toolbar)){const top=Math.max(scroller.getBoundingClientRect().top,documentTabs.element.getBoundingClientRect().bottom);scroller.scrollTop+=view.source.getBoundingClientRect().top-top-8;}
    }else if(mode==='source'&&readingActive()){
      reader.element.hidden=true;view.host.hidden=false;
      const scroller=primaryScroller();if(scroller)scroller.scrollTop=readerSourceScroll;
      view.editor.requestMeasure();
    }
    view.toolbar.classList.toggle('document-reading',mode==='reading');
    view.modeChanged?.(mode);
    view.source.setAttribute('aria-pressed',String(mode==='source'));view.reading.setAttribute('aria-pressed',String(mode==='reading'));
    scheduleProjectPosition();
  }
  function mountDocumentView(toolbar:HTMLElement,host:HTMLElement,target:EditorView,content:()=>Omit<ReaderContent,'marks'>,modeChanged?:(mode:'source'|'reading')=>void){
    const imageSession=repository?.id;
    const reader=createMarkdownReader({label:'Reading view',image: core.images && imageSession && !standalone?.active ? (path,url)=>core.images!.read(imageSession,path,url) : undefined,content:()=>({...content(),marks:reviewMarksIn(target.state)}),open:id=>{reviewPanel?.openSuggestion(id);},showSource:()=>{setDocumentView('source');focusWriterView();}});
    host.after(reader.element);
    const group=el('div','','md-view-toggle');group.setAttribute('role','group');group.setAttribute('aria-label','Document view');
    const source=button('Source',()=>{setDocumentView('source');focusWriterView();}),reading=button('Reading',()=>setDocumentView('reading'));
    source.setAttribute('aria-pressed','true');reading.setAttribute('aria-pressed','false');
    group.append(source,reading);toolbar.prepend(group);
    const secondary=[...toolbar.children].filter(node=>node!==group && node!==questionButton && !node.classList.contains('review-chapter-action')) as HTMLElement[];const metadata=host.closest('.page')?.querySelector<HTMLElement>('.metadata');if(metadata)secondary.push(metadata);const badge=host.closest('.page')?.querySelector<HTMLElement>('.page-meta .badge');if(badge)secondary.push(badge);
    editorCommands?.destroy();const commands=actionMenu('Editor actions',secondary,root);editorCommands=commands;const role=host.closest('.page')?.querySelector<HTMLElement>('.document-role');if(role){commands.button.replaceChildren(role,document.createTextNode(' actions'));commands.button.setAttribute('aria-description','Editor actions for this document');}if(documentTabs.items().length){commands.button.dataset.tabFocus='editor-actions';documentTabs.setEditorActions(commands.button);toolbar.append(commands.storage);}else toolbar.append(commands.button,commands.storage);documentCommandBar.replaceChildren(toolbar);
    documentReader=reader;documentView={host,toolbar,source,reading,editor:target,modeChanged};
    target.dispatch({effects:StateEffect.appendConfig.of(EditorView.updateListener.of(update=>{if(documentReader===reader&&readingActive()&&(update.docChanged||reviewMarksIn(update.state)!==reviewMarksIn(update.startState)))reader.update();}))});
    const key=readingKey();if(key&&readingDocuments.has(key)&&!recoveryPending)setDocumentView('reading');
  }
  function primaryScroller():HTMLElement|null {
    if(!editor)return null;
    if(activeDocumentPane.contains(editor.view.dom)&&activeDocumentPane.clientHeight>0)return activeDocumentPane;
    for(let node:HTMLElement|null=editor.view.scrollDOM;node&&preview.contains(node);node=node.parentElement){
      if(node.clientHeight>0&&node.scrollHeight>node.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(node).overflowY))return node;
    }
    return editor.view.scrollDOM;
  }
  function rememberTabPosition(){
    const tab=documentTabs.active();if(!tab||!opened||!editor||dirty||recoveryPending)return;
    const range=editor.view.state.selection.main;tab.position={hash:opened.contentHash,anchor:range.anchor,head:range.head,scrollTop:writerScrollTop()};
  }
  function restorePosition(position:{anchor:number;head:number;scrollTop:number}){
    if(!editor)return;editor.view.dispatch({selection:{anchor:position.anchor,head:position.head}});if(readingActive()){readerSourceScroll=position.scrollTop;return;}const scroller=primaryScroller();if(scroller)scroller.scrollTop=position.scrollTop;
  }
  function focusResumedDocument(resume:ProjectResume){
    if(!editor)return;
    focusWriterView();
    // Selection focus and CodeMirror's first layout must finish before scroll
    // restoration. The project-opening gate has released DOM inert by now.
    restoreScrollAfterLayout(editor.view,resume.readingScrollTop??resume.scrollTop);
  }
  function restoreScrollAfterLayout(target:EditorView,top:number){
    const epoch=documentEpoch,selection=target.state.selection;
    target.requestMeasure({read:()=>primaryScroller(),write:scroller=>{if(disposed||documentEpoch!==epoch||!selection.eq(target.state.selection)||(editor?.view!==target&&chapterEditor?.view!==target))return;if(scroller)scroller.scrollTop=top;}});
  }
  function openDocumentTab(tab:DocumentTab){
    if(tab.kind==='thread')return openThreadTabFromTab(tab);
    // Back from a chat to the scene still loaded underneath it: no reload, no reflow.
    if(chatTab&&tab===underTab&&!tab.unavailable){leaveChatTab();documentTabs.mount(tab);focusWriterView();return Promise.resolve(true);}
    return !tab.unavailable&&!repositoryDetached&&!structuralBusy?showDocument(tab.path,false,()=>true,tab.chapter):Promise.resolve(false);
  }
  async function closeDocumentTab(tab:DocumentTab){
    if(disposed||selecting||structuralBusy||repositoryDetached)return;
    if(tab.kind==='thread'){
      if(chatTab!==tab){documentTabs.remove(tab);documentTabs.focus();refreshNavSwitch();return;}
      const under=underTab&&documentTabs.items().includes(underTab)?underTab:null;
      leaveChatTab();documentTabs.remove(tab);refreshNavSwitch();
      if(under){documentTabs.mount(under);documentTabs.focus();return;}
      const next=documentTabs.items().find(item=>!item.unavailable);
      if(next){await openDocumentTab(next);documentTabs.focus();}
      else if(!opened&&!currentChapter){resetPreview();preview.focus({preventScroll:true});}
      return;
    }
    if(tab===underTab)underTab=null;
    if(chatTab&&documentTabs.active()===chatTab){documentTabs.remove(tab);documentTabs.focus();return;}
    if(documentTabs.active()!==tab){documentTabs.remove(tab);documentTabs.focus();return;}
    const entries=documentTabs.items();const index=entries.indexOf(tab);const next=entries.slice(index+1).find(item=>!item.unavailable)??entries.slice(0,index).reverse().find(item=>!item.unavailable);
    if(next){await openDocumentTab(next);if(documentTabs.active()===next){documentTabs.remove(tab);documentTabs.focus();}return;}
    const epoch=documentEpoch,revision=edits,current=generation;
    if(!await allowLeave()||disposed||epoch!==documentEpoch||revision!==edits||current!==generation)return;
    documentRequest++;documentTabs.remove(tab);resetPreview();const heading=preview.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}else preview.focus({preventScroll:true});
  }

  standalone=createStandaloneDrafts(core,{root,parent:preview,dirty:value=>{if(value)edits++;setDirty(value);},
    stateChanged:updateSaveState,ask:()=>openHelp(),review:()=>{void openHeinlein('scene');},
    editorReady:view=>{view.view.dispatch({effects:StateEffect.appendConfig.of(reviewMarks())});},sync:()=>dirtySync,leave:allowLeave,modeChanged:active=>{sharingEvidence=null;sharingGeneration++;root.classList.toggle('standalone-writing',active);if(chromeReady){proposalsEntry.hidden=!Boolean(core.listProposals);if(active)threadSidebar.render();renderPill();renderOrigin();if(active&&navigation.visible())void openDrafting();}},beforeMount:()=>{
    documentTabs.clear();reference.clear();threadScopeOverride=null;threadContext=null;
    proposals.clear();threadSidebar.render();
    questions?.clear(); draftingQuestions?.clear(); reviewPanel?.clear(); selectionAsk?.destroy(); selectionAsk=null; noteHint?.destroy(); noteHint=null;
    editorCommands?.destroy();editorCommands=null;documentCommandBar.replaceChildren();documentReader=null;documentView=null;chapterEditor?.destroy();chapterEditor=null;chapterWriter=null;editor?.destroy();editor=null;opened=null;currentChapter=null;
    cancelAutosave();cancelSaveNotice();documentEpoch++;recovery=null;recoveryPending=false;writePaused=null;saveButton=null;dirtyBadge=null;writing.clearScene();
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

  const navigation = createNavigationDrawer(navPanel, open => {layout.classList.toggle('navigation-open', open);chatRail.refresh();});
  layout.append(navigation.element, preview);
  chromeReady = true;
  resetPreview();
  if(core.fullscreen)fullScreenControl=createFullScreenControl(core.fullscreen,{entered:()=>writingChrome?.hide(),exited:()=>writingChrome?.show(),focusWriting:focusWriterView,report:error=>{status.textContent=`Could not change full screen: ${String(error)}`;status.classList.add('error');}});
  appCommands=actionMenu('More actions',[...corner.children,...pill.children].filter(node=>node!==pillProject&&node!==pillSave&&node!==goalButton&&node!==proposalsEntry) as HTMLElement[],root,()=>repository?.name??'Heinlein Studio',refreshHeaderLayout);
  pill.replaceChildren(pillProject,...(fullScreenControl?[fullScreenControl.button]:[]),proposalsEntry,appCommands.button,countButton,goalButton,appCommands.storage);pill.prepend(navigation.element.querySelector('.navigation-toggle')!);corner.hidden=true;
  headerMedia=window.matchMedia?.('(max-width:760px)');headerMedia?.addEventListener?.('change',refreshHeaderLayout);
  function refreshHeaderLayout(){
    if(!appCommands)return;
    pill.insertBefore(pillSave,appCommands.button);
    // Project switching stays a direct action at every window size.
    if(!appCommands.isOpen())pill.insertBefore(pillProject,proposalsEntry);
    const compact=!!headerMedia?.matches&&preview.contains(documentWorkspace)&&!standalone?.active;
    if(writingChrome&&!appCommands.isOpen()){if(compact)appCommands.storage.append(countButton,writingChrome.hideButton);else{pill.insertBefore(writingChrome.hideButton,appCommands.button);pill.insertBefore(countButton,goalButton);}}
    appCommands.button.textContent=compact?'More':'More actions';
    appCommands.button.setAttribute('aria-label','More actions');
  }
  root.replaceChildren(glow, ...(projectLibrary.supported ? [pill, layout] : [layout, pill]), noticeSlot, goalCard, wordCounts.element, corner, firstStory.element, github.element, updates.element, updates.notice, projectLibrary.element,mcpAccess.element,chatRail.element);

  writingChrome=createWritingChrome(root,{focusWriting:()=>{if(standalone?.active){(root.querySelector<HTMLElement>('.standalone-page .markdown-reader:not([hidden])')??root.querySelector<HTMLElement>('.standalone-page .cm-content'))?.focus();}else focusWriterView();},changed:hidden=>{navigation.focus(hidden);chatRail.focus(hidden);},canHide:()=>!root.inert&&!recoveryPending&&!repositoryDetached});
  writingChrome.setGoalVisible(!!loadAppearance().focusGoal);pill.insertBefore(writingChrome.hideButton,appCommands.button);root.append(writingChrome.element);
  const drafting = createDraftingPanel(core, {
    root, repository: () => standalone?.active?null:repository, run: runStructural, runOrganization: runLibraryOrganization, verify: verifyStructuralBuffer, selectedPath:()=>opened?.path??null,currentGroup:()=>{const match=currentChapter?/^__chapter__\/(.+)\.md$/.exec(currentChapter.chapter.source):null;return match?decodeURIComponent(match[1]):null;},
    show: () => { renderPill(); draftingEntry.hidden = Boolean(drafting.state?.revision); outline.replaceChildren(drafting.element); if (drafting.state) void writing.setManuscript(core, repository!, drafting.state); },
    selectGroup:id=>{void openChapterGroup(id);},
    open: path => { void showDocument(path); }, changed: draftingChanged,
    exportGroup: (core.exportManuscript||core.saveMarkdownExport) ? (id, title) => {void markdownExport.open(title, {kind:'group', id});} : undefined,
    report: (message, error = false) => { status.textContent = message; status.classList.toggle('error', error); },
  });
  function markdownExportSnapshot() {
    if (!repository || standalone?.active || repositoryDetached || recoveryPending || selecting || structuralBusy || proposalBusy || guardPending) return null;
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
  const bookPublish = createBookPublish(core, {root, snapshot: markdownExportSnapshot, report: (message, error = false) => {status.textContent = message; status.classList.toggle('error', error);}});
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
    applied: receiptId => {status.classList.remove('quiet');status.append(' ',button('Undo change',()=>{void proposals.revert(receiptId);},'status-undo'));},
    report: (message, error = false) => { status.textContent = message; status.classList.toggle('error', error); },
  });
  async function proposalChanged(path:string) {
      if(standalone?.active){await standalone.refreshReview();return;}
      // A late editor event must never be discarded by an applied proposal refresh.
      if (dirty || edits !== proposalEditRevision || recoveryPending || recovery) {
        writePaused = 'conflict'; updateSaveState();
        throw new Error('The disk may have changed; newer editor text was preserved. Compare it with the source before saving');
      }
      reference.markChanged(path);resetPreview();
      if (!await showDocument(path, true)) throw new Error('The operation was recorded, but the scene could not be safely reopened. Reload it before editing');
      if (drafting.state) await writing.setManuscript(core, repository!, drafting.state);
  }
  function selectionQuestionState() {
    if(reference.fromReference()||readingActive())return null;
    if(standalone?.active){const target=standalone.reviewTarget,view=standalone.editor;if(disposed||!target||!view||view.view.state.selection.ranges.length!==1)return null;const range=view.view.state.selection.main,source=standalone.text;return {repositoryId:target.repositoryId,path:target.path,sceneId:target.sceneId??null,documentEpoch,revision:standalone.revision,source,sourceHash:target.draft.textHash,from:rawOffset(source,range.from),to:rawOffset(source,range.to),readOnly:view.view.state.readOnly,recoveryPending:standalone.readOnly,detached:false,busy:selecting||structuralBusy||proposalBusy||Boolean(guardPending)};}
    if (disposed || !editor || !opened || !repository || editor.view.state.selection.ranges.length !== 1) return null;
    const range = editor.view.state.selection.main;
    const source = editor.text();
    return {
      repositoryId: repository.id, path: opened.path,
      sceneId: drafting.state?.scenes.find(scene => scene.path === opened!.path)?.id ?? null,
      documentEpoch, revision: edits, source, sourceHash: opened.contentHash,
      from: rawOffset(source, range.from), to: rawOffset(source, range.to),
      readOnly: editor.view.state.readOnly || opened.generatedCompatibility,
      recoveryPending, detached: repositoryDetached,
      busy: selecting || structuralBusy || proposalBusy || saving || staging > 0 || Boolean(guardPending) || Boolean(writePaused),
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
  const questionBackground = new Map<HTMLElement, boolean>();
  let heinleinView: 'passage' | 'scene' = 'passage';
  const libraryReviewEntry = button('Review library scenes…', () => reviewLibrary(), 'heinlein-library');
  /** What should Heinlein do? Ask and Revise work on highlighted words or the scene; Review runs reviewers. */
  function heinleinTabs(active: 'ask' | 'review') {
    const tabs=el('div','','heinlein-tabs heinlein-verbs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','What should Heinlein do?');
    for (const [verb,label,detail] of [['ask','Ask','Advice only. Nothing changes.'],['revise','Revise','Proposes an edit. You decide.'],['review','Review','Reviewers read it and list fixes.']] as const) {
      const tab=button('',()=>{void (verb==='review'?openHeinlein('scene'):openHeinlein('passage',verb==='revise'?'revision':'ask'));},'heinlein-verb');
      // The visible words are the name ("Ask Advice only. Nothing changes."), so speech and sight agree.
      tab.dataset.verb=verb;tab.append(el('span',label,'heinlein-verb-name'),' ',el('span',detail,'heinlein-verb-detail'));
      tab.setAttribute('aria-pressed',String(verb===active));tabs.append(tab);
    }
    return tabs;
  }
  function syncHeinleinLayout() {
    const detail=draftingQuestions?.visible()?draftingQuestions.element:reviewPanel?.visible()?reviewPanel.element:null;
    for(const [child,inert] of questionBackground)child.inert=inert;questionBackground.clear();
    if(chatTab||switchingThread){
      if(detail){if(detail.parentElement!==chatTabPane)chatTabPane.replaceChildren(detail);chatRail.dismiss();}
      // Heinlein's own Close inside a thread tab closes the tab.
      else if(chatTab&&!switchingThread)queueMicrotask(()=>{if(chatTab&&!switchingThread&&!heinleinDetail())void closeDocumentTab(chatTab);});
      layout.classList.remove('questions-open');questionButton?.setAttribute('aria-expanded',String(Boolean(detail)));return;
    }
    if(detail)chatRail.showDetail(detail);else chatRail.showList();
    layout.classList.toggle('questions-open',Boolean(detail));questionButton?.setAttribute('aria-expanded',String(Boolean(detail)));
  }
  async function openHeinlein(view=heinleinView, verb?: 'ask' | 'revision') {
    if (refuseReferenceAction() || (standalone?.active&&!await prepareWritingReview())) return;
    heinleinView=view;
    if(view==='scene') {draftingQuestions?.collapse();reviewPanel?.show();}
    else {reviewPanel?.hide();const selected=activeWriter()?draftingSelectionState():null;if(selected&&!selectionQuestionAvailability(selected)&&!draftingQuestions?.visible()){draftingQuestions?.open();void askDraftingSelection().then(()=>{if(verb)draftingQuestions?.setMode(verb);});}else {draftingQuestions?.open();if(verb)draftingQuestions?.setMode(verb);}}
    syncHeinleinLayout();
  }
  draftingQuestions = createQuestionPanel(core, {
    rail:true,closePane:()=>{chatRail.hide();focusWriterView();},
    threadScope:currentThreadScope,
    threadsChanged:()=>{syncChatTab();threadSidebar.render();},
    headerTabs: heinleinTabs('ask'),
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
        requestAnimationFrame(() => writer.view.dom.querySelector('.cm-inline-revision-card')?.scrollIntoView({block: 'nearest'}));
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
        const selected = draftingSelectionState();
        const fresh = selected && !selectionQuestionAvailability(selected) && !available.some(item => item.from === selected.from && item.to === selected.to);
        const markers = available.map(item => ({...item, open: () => draftingQuestions?.activatePassage(item.id)}));
        if (fresh && selected) markers.push({id: 'new-selection', from: selected.from, to: selected.to, label: 'Get help from Heinlein', active: false, stale: false, open: () => openHelp()});
        const signature = JSON.stringify(markers.map(({id, from, to, label, active}) => [id, from, to, label, active]));
        if (signature !== questionMarkerSignature) {questionMarkerSignature = signature; target.setPassages(markers);}
        const asking = draftingQuestions.activity() === 'Asking…'; const suggestions = items.filter(item => /suggestion/.test(item.label)).length;
        if (questionButton) questionButton.textContent = `Heinlein${asking ? ' · Asking…' : suggestions ? ` · ${suggestions}` : items.length ? ` · ${items.length}` : draftingQuestions.activity() ? ` · ${draftingQuestions.activity()}` : ''}`;
      },
    },
    current: () => {
      if(standalone?.active){const target=standalone.reviewTarget,view=standalone.editor;if(disposed||!target||!view)return null;const source=standalone.text,range=view.view.state.selection.main,single=!standalone.reading&&view.view.state.selection.ranges.length===1;return {repositoryId:target.repositoryId,projectKey:target.projectKey,path:target.path,source,contextLabel:'Standalone draft',from:single?rawOffset(source,range.from):-1,to:single?rawOffset(source,range.to):-1,canCapture:!standalone.readOnly&&!selecting&&!structuralBusy&&!proposalBusy};}
      if (reference.fromReference() || disposed || !repository) return null;
      const threadScope=currentThreadScope();
      const threadPart=threadScope?.kind==='scene'?currentChapter?.parts.find(p=>p.document.path===threadScope.path):null;
      if(threadPart)return {repositoryId:repository.id,projectKey:repository.projectKey,path:threadPart.document.path,source:threadPart.document.text,contextLabel:`${threadScope!.label} · source scene in this chapter`,from:0,to:0,canCapture:!repositoryDetached&&!recoveryPending&&!selecting&&!structuralBusy};
      if(currentChapter&&chapterEditor)return {repositoryId:repository.id,projectKey:repository.projectKey,path:opened?.path??currentChapter.chapter.source,source:chapterEditor.text(),contextLabel:`${currentChapter.chapter.title} · whole chapter`,from:0,to:0,canCapture:!repositoryDetached&&!recoveryPending&&!selecting&&!structuralBusy};
      if(threadContext&&threadScope?.id===threadContext.scopeId)return {repositoryId:repository.id,projectKey:repository.projectKey,path:threadScope.path??threadScope.id,source:threadContext.source,contextLabel:threadContext.label,from:0,to:0,canCapture:!repositoryDetached&&!recoveryPending&&!selecting&&!structuralBusy&&!proposalBusy};
      if(!opened)return threadScope?{repositoryId:repository.id,projectKey:repository.projectKey,path:threadScope.id,source:'',from:0,to:0,canCapture:false}:null;
      if (!editor) return {repositoryId: repository.id, projectKey: repository.projectKey, path: opened.path, source: '', from: 0, to: 0, canCapture: false};
      if (readingActive()) return {repositoryId: repository.id, projectKey: repository.projectKey, path: opened.path, source: editor.text(), from: -1, to: -1, canCapture: !opened.generatedCompatibility && !recoveryPending && !repositoryDetached && !selecting && !structuralBusy && !proposalBusy};
      const source = editor.text(); const range = editor.view.state.selection.main;
      const single = editor.view.state.selection.ranges.length === 1;
      return {repositoryId: repository.id, projectKey: repository.projectKey, path: opened.path, source,
        from: single ? rawOffset(source, range.from) : -1, to: single ? rawOffset(source, range.to) : -1,
        canCapture: !editor.view.state.readOnly && !opened.generatedCompatibility && !recoveryPending && !repositoryDetached && !selecting && !structuralBusy && !proposalBusy};
    },
    focusEditor: returnFromQuestions,
    selectionState: reviewing => {
      const current = selectionQuestionState();
      return reviewing && current && proposalBusy ? {...current, readOnly: Boolean(opened?.generatedCompatibility), busy: false} : current;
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
  draftingQuestions.element.id = 'drafting-questions';
  function chapterReviewSources() {
    if (!opened) return null;
    const chapter = currentChapter?.chapter ?? currentBook?.volumes.flatMap(volume => volume.chapters).find(chapter => chapter.scenes.some(scene => scene.path === opened!.path));
    if (chapter) return {label: chapter.title, paths: chapter.scenes.map(scene => scene.path)};
    const state = drafting.state;
    const scene = state?.scenes.find(scene => scene.path === opened!.path);
    const group = state?.groups.find(group => group.id === scene?.groupId);
    return group ? {label: group.title, paths: state!.scenes.filter(scene => scene.groupId === group.id).map(scene => scene.path)} : null;
  }
  reviewPanel = createReviewPanel(core, {
    rail:true,closePane:()=>{chatRail.hide();focusWriterView();},
    reviewChanged:(result,_captured)=>{
      const session=reviewRepository();if(!session)return;const project=session.projectKey??session.id;
      try{const id=`review:${result.reviewId}`;if(!readThreads(project).some(t=>t.id===id)){const scope=standalone?.active?documentThreadScope()!:scopeForReview(result,drafting.state,currentBook);putThread(project,{id,kind:'review',title:`${scope.label} · Review`,scope,status:'open',updatedAt:Date.now(),reviewId:result.reviewId,model:result.model});}threadSidebar.render();}catch(error){reportError(error);}
    },
    headerTabs: heinleinTabs('review'),
    visibilityChanged: visible => {if(visible){heinleinView='scene';draftingQuestions?.collapse();}syncHeinleinLayout();},
    capture: () => {
      const target=standalone?.reviewTarget;
      if(standalone?.active)return target&&!disposed&&!selecting&&!structuralBusy&&!standalone.readOnly?{repositoryId:target.repositoryId,scope:'scene',label:'Standalone draft',snapshots:[{path:target.path,source:standalone.text,sourceHash:target.draft.textHash,sceneId:target.sceneId}]}:null;
      if (reference.fromReference() || !repository || !opened || disposed || repositoryDetached || selecting || structuralBusy || recoveryPending) return null;
      if (currentChapter) return {repositoryId: repository.id, scope: 'chapter', label: currentChapter.chapter.title,
        snapshots: currentChapter.parts.map(({document}) => ({path: document.path, source: document.text, sourceHash: document.contentHash}))};
      if (!editor || opened.generatedCompatibility || editor.view.state.readOnly) return null;
      return {repositoryId: repository.id, scope: 'scene', label: opened.path,
        snapshots: [{path: opened.path, source: editor.text(), sourceHash: opened.contentHash}]};
    },
    chapterLabel: () => standalone?.active?null:chapterReviewSources()?.label ?? null,
    recapture: async previous => {
      if(standalone?.active){const target=standalone.reviewTarget;if(!target||target.repositoryId!==previous.repositoryId||standalone.reviewProblem())throw Error('Keep this draft and finish the current local operation before capturing review again.');return {...previous,snapshots:[{path:target.path,source:standalone.text,sourceHash:target.draft.textHash,sceneId:target.sceneId}],selectedRange:undefined};}
      const session = repository, epoch = documentEpoch;
      const unavailable = () => disposed || !session || repository !== session || previous.repositoryId !== session.id || documentEpoch !== epoch || repositoryDetached || selecting || structuralBusy || proposalBusy || recoveryPending || recovery || dirty || saving || staging || writeInFlight || guardPending || writePaused;
      if (unavailable()) throw new Error('Save your writing and finish the current local operation before capturing a new review. Nothing was sent.');
      if (!previous.snapshots.length || previous.snapshots.length > 128 || new Set(previous.snapshots.map(s => s.path)).size !== previous.snapshots.length)
        throw new Error('The saved scope has no usable source mapping. Choose the scope again.');
      const snapshots = [];
      let total = 0;
      for (const snapshot of previous.snapshots) {
        const document = await core.readDocument(session!.id, snapshot.path);
        if (unavailable()) throw new Error('The project or writing changed during capture. Capture the review again. Nothing was sent.');
        if (document.path !== snapshot.path || document.generatedCompatibility) throw new Error('A review source is unavailable or is generated output. Choose the scope again.');
        total += questionBytes(document.text);
        if (total > 1024 * 1024) throw new Error('This scope exceeds 1 MiB of source text. Nothing was truncated or sent.');
        snapshots.push({...snapshot, source: document.text, sourceHash: document.contentHash});
      }
      return {...previous, snapshots, selectedRange: undefined};
    },
    captureChapter: async () => {
      const session = repository, epoch = documentEpoch, active = opened, source = editor?.text();
      const chapter = chapterReviewSources();
      const unavailable = () => disposed || repository !== session || documentEpoch !== epoch || opened !== active || repositoryDetached || selecting || structuralBusy || proposalBusy || recoveryPending || reference.fromReference() || editor?.text() !== source || JSON.stringify(chapterReviewSources()) !== JSON.stringify(chapter);
      if (!session || !active || !chapter || unavailable()) throw new Error('Open a chapter source scene and resolve pending local operations before capturing a chapter.');
      if (!chapter.paths.length || chapter.paths.length > 128 || new Set(chapter.paths).size !== chapter.paths.length) throw new Error('This chapter has no usable source mapping or exceeds 128 source scenes. Nothing was sent.');
      const snapshots = [];
      let total = 0;
      for (const path of chapter.paths) {
        const document = await core.readDocument(session.id, path);
        if (unavailable()) throw new Error('The document or chapter changed during capture. Capture the chapter again. Nothing was sent.');
        if (document.path !== path || document.generatedCompatibility) throw new Error('A chapter source is unavailable or is an assembled output. Nothing was sent.');
        if (path === active.path && document.contentHash !== active.contentHash) throw new Error('The open source changed on disk. Reopen it before capturing the chapter. Nothing was sent.');
        const text = path === active.path && source !== undefined ? source : document.text;
        total += questionBytes(text);
        if (total > 1024 * 1024) throw new Error('This chapter exceeds 1 MiB of source text. Nothing was truncated or sent.');
        snapshots.push({path, source: text, sourceHash: document.contentHash});
      }
      return {repositoryId: session.id, scope: 'chapter', label: chapter.label, snapshots};
    },
    recoveryUnavailable: () => {
      if(standalone?.active)return standalone.reviewProblem()||(disposed||selecting||structuralBusy||proposalBusy?'Finish the current draft operation first.':null);
      if (disposed || !repository || repositoryDetached || selecting || structuralBusy || proposalBusy || drafting.state?.recoveryRequired) return 'Finish the current project operation before resuming saved reviews.';
      if (dirty || saving || staging || writeInFlight || recovery || recoveryPending || guardPending || writePaused) return 'Save your writing and resolve recovery before resuming saved reviews.';
      return null;
    },
    unavailable: reviewing => {
      if(standalone?.active)return standalone.reviewProblem()||(!standalone.reviewTarget?'Open the draft review first.':null)||(disposed||selecting||((structuralBusy||proposalBusy)&&!reviewing)?'Finish the current draft operation first.':null);
      if (!repository || !opened || repositoryDetached || disposed) return 'Open the reviewed repository before accepting an edit.';
      if (!proposals.supported) return 'Native revision approval is unavailable.';
      if (dirty || saving || staging || writeInFlight || recovery || recoveryPending || guardPending || writePaused) return 'Save the matching source file and resolve recovery before accepting an edit. Your working text is preserved.';
      if (selecting || ((structuralBusy || proposalBusy) && !reviewing)) return 'Finish the current local operation first.';
      return null;
    },
    reviewProposal: async (id, guard) => {reviewApplying = true; try {await proposals.reviewProposal(id, guard);} finally {reviewApplying = false;}},
    approveReview: async (run,guard)=>{reviewApplying=true;let outcome:import('./localCore').ProposalOutcome|null=null;try{await runProposal(async()=>{const problem=guard();if(problem)throw new Error(problem);outcome=await run();if(outcome&&outcome.receipt.status!=='failed')await proposalChanged(outcome.receipt.path);});return outcome;}finally{reviewApplying=false;}},
    openConnection: () => {if(draftingQuestions){chatRail.body.append(draftingQuestions.element);openHeinlein('passage');}},
    announce: text => {status.classList.remove('error'); status.textContent = text;},
    jumpToEdit: async (input, edit) => {
      const owns = () => {const session=reviewRepository();return input.repositoryId === session?.id && (!input.projectKey || !session.projectKey || input.projectKey === session.projectKey);};
      if (!owns() || dirty || selecting || structuralBusy || recoveryPending || (!standalone?.active&&repositoryDetached)) return false;
      if (!reviewMarkTargets()?.some(target => target.path === edit.path) && !await showDocument(edit.path)) return false;
      const target = activeWriter()?.view;
      const targets = reviewMarkTargets();
      if (!target || !targets || !owns()) return false;
      const doc = target.state.doc;
      const mark = (await computeReviewMarks(input, targets)).find(mark => mark.id === edit.id);
      if (!mark || target !== activeWriter()?.view || target.state.doc !== doc || !owns()) return false;
      setDocumentView('source');
      target.dispatch({selection: {anchor: mark.from, head: mark.to}, scrollIntoView: true});
      return true;
    },
    marksChanged: (input, report) => reviewMarkPublisher.publish(input, report),
    // Geometry only: reads where a highlight is drawn, never moves the selection or the text.
    anchorFor: id => {
      const view = (chapterEditor ?? editor)?.view; const mark = view && reviewMarksIn(view.state).find(mark => mark.id === id);
      if (!view || !mark) return null;
      const start = view.coordsAtPos(mark.from, 1), end = view.coordsAtPos(mark.to, -1) ?? start;
      if (!start || !end) return null;
      // A highlight wrapping lines points at its first line, where the reader's eye starts.
      const sameLine = Math.abs(end.top - start.top) < 2;
      return {left: start.left, right: sameLine ? Math.max(end.right, start.left + 2) : start.left + 2, top: start.top, bottom: sameLine ? end.bottom : start.bottom};
    },
    revealSuggestion: id => {
      const view = (chapterEditor ?? editor)?.view; const mark = view && reviewMarksIn(view.state).find(mark => mark.id === id);
      if (view && mark) view.dispatch({effects: EditorView.scrollIntoView(mark.from, {y: 'center'})});
    },
    suggestionScroller: () => (chapterEditor ?? editor)?.view.scrollDOM ?? null,
    focusEditor: () => focusWriterView(),
  });
  libraryReviewEntry.hidden=!reviewPanel.librarySupported;reviewPanel.adoptLibraryEntry(libraryReviewEntry);
  chatRail.body.append(reviewPanel.element);root.append(reviewPanel.activityElement);

  // Marks show only over clean text this exact view can prove it holds. Chapter parts already carry their source mapping.
  function reviewMarkTargets(): ReviewMarkTarget[] | null {
    if(standalone?.active){const target=standalone.reviewTarget;return target&&!standalone.reviewProblem()&&!disposed&&!selecting&&!structuralBusy?[{path:target.path,source:standalone.text,contentHash:target.draft.textHash,toView:position=>position}]:null;}
    if (!repository || repositoryDetached || disposed || selecting || structuralBusy || dirty || saving || staging || writeInFlight || recovery || recoveryPending || guardPending || writePaused) return null;
    if (currentChapter && chapterEditor) return currentChapter.parts.map(part => ({path: part.document.path, source: part.document.text, contentHash: part.document.contentHash,
      toView: position => {const view = part.from + position - part.bodyFrom; return position >= part.bodyFrom && view <= part.to ? view : null;}}));
    if (editor && opened && !opened.generatedCompatibility) return [{path: opened.path, source: editor.text(), contentHash: opened.contentHash, toView: position => position}];
    return null;
  }
  const reviewMarkPublisher = createReviewMarkPublisher({view: () => activeWriter()?.view ?? null, targets: reviewMarkTargets,
    owns: input => {const session=reviewRepository();return input.repositoryId===session?.id&&(!input.projectKey||!session.projectKey||input.projectKey===session.projectKey);}});
  const reviewMarks = () => reviewMarkExtension({open: id => {reviewPanel?.openSuggestion(id);}, invalidated: () => reviewPanel?.marksInvalidated(), keys: {next: formatKeys('⌘⌥]'), previous: formatKeys('⌘⌥['), open: formatKeys('⌘⌥O')}});
  function reviewLibrary() {
    if (!repository || !opened || !editor || !drafting.state?.revision || !reviewPanel?.librarySupported || recoveryPending || repositoryDetached || structuralBusy) return;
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

  function revisionUnavailable(reviewing = false) {
    if(reference.fromReference())return REFERENCE_ACTION_MESSAGE;
    if(standalone?.active)return standalone.reviewProblem()||(!standalone.reviewTarget?'Open Heinlein for this draft first.':null)||(!proposals.supported?'Revision review is unavailable in this native host.':null)||(selecting||((structuralBusy||proposalBusy)&&!reviewing)?'Finish the current draft operation first.':null);
    if (!proposals.supported) return 'Revision review is unavailable in this native host.';
    if (!editor || !opened || !repository || repositoryDetached || opened.generatedCompatibility) return 'Open an attached, editable saved scene before requesting a revision.';
    if (dirty || saving || staging || writeInFlight || recovery || recoveryPending || guardPending || writePaused) return 'Save your scene and resolve local recovery before requesting or reviewing a revision. Ask Heinlein never saves automatically.';
    if (selecting || ((structuralBusy || proposalBusy) && !reviewing)) return 'Finish the current local operation before requesting a revision.';
    return null;
  }
  /** Insert an author note after the selection (or at the cursor) once the author writes it. */
  function addNote() {
    const writer = editor ?? chapterEditor; if (!writer || document.querySelector('dialog.note-dialog[open]')) return;
    const view = writer.view;
    if (view.state.readOnly) { status.textContent = 'This document is read-only. Notes can be added once it is editable.'; return; }
    showSourceView();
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
    openNoteDialog(root, {
      quote: words, initial: mark.note?.text ?? '', number,
      anchor: anchorFor(view, mark.from, mark.to),
      add: note => live() ?? editNote(view, mark, note) ?? (status.textContent = `Note ${number} saved.`, null),
      done: () => live() ?? clearMark(view, mark) ?? (status.textContent = `Note ${number} marked done. Your words are unchanged.`, null),
      closed: () => { if ((editor ?? chapterEditor) === writer) view.focus(); },
    });
  }
  /** Next / previous red-pen mark in the open document. */
  function stepMark(direction: 1 | -1) {
    const writer = editor ?? chapterEditor; if (!writer) return;
    showSourceView();
    if (!gotoMark(writer.view, direction)) { status.textContent = 'No notes here yet. Highlight words and press Cmd/Ctrl+Option+M to mark them.'; return; }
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
   * The box beside highlighted text: Ask, Revise, Add note and (when the
   * highlight holds a note) Address notes, each with its shortcut and one line.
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
    const actions: SelectionHintAction[] = [];
    // Revise appears once an AI account is connected; Ask and notes always show.
    // Ask Heinlein is always offered, so it can't vanish when a connection lapses; without
    // one it opens Heinlein on the Claude or ChatGPT setup. Revise still waits for a connection.
    if (options.ask) actions.push({label: 'Ask Heinlein', keys: formatKeys('⌘J'), description: 'Get advice on this passage. Nothing changes.', run: options.ask,
      describe: () => aiConnected() ? 'Get advice on this passage. Nothing changes.' : 'Connect Claude or ChatGPT, then get advice. Nothing is sent yet.'});
    if (options.revise) actions.push({label: 'Revise', keys: formatKeys('⌘⇧J'), description: 'Heinlein proposes an edit. You accept or reject it.', run: options.revise, when: aiConnected});
    actions.push({label: 'Add note', keys: formatKeys('⌘⌥M'), description: 'Leave a note for Heinlein. Never exported.', run: () => addNote()});
    if (options.canAddress) actions.push({label: 'Fix my notes', keys: formatKeys('⌘⌥⇧M'), description: 'Heinlein changes only what your notes here ask for.', run: () => { void addressNotes(); }, shows: selected => findAuthorComments(selected).length > 0});
    noteHint = createSelectionHint(view, {actions,
      available: () => !disposed && !readingActive() && !selecting && !structuralBusy && !proposalBusy && !document.querySelector('dialog[open]')});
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
    return current ? {...current, busy: selecting || structuralBusy || proposalBusy || Boolean(guardPending)} : null;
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
    threadScopeOverride=standalone?.active?documentThreadScope():sceneThreadScope(initial.path,drafting.state);threadContext=null;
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
  async function runProposal(action: () => Promise<void>): Promise<string | void> {
    if(refuseReferenceAction())return 'Open the scene itself to accept this revision.';
    if(standalone?.active){
      if(disposed||structuralBusy||selecting)return 'Finish the current draft operation first.';
      const problem=standalone.reviewProblem();if(problem)return problem;
      const target=standalone.reviewTarget;if(!target)return 'Open Heinlein for this draft first.';
      proposalBusy=true;structuralBusy=true;proposalEditRevision=edits;standalone.setReviewBusy(true);layout.inert=true;proposalsEntry.disabled=true;
      try{await dirtySync;if(dirty||standalone.reviewTarget?.repositoryId!==target.repositoryId)throw Error('The draft changed while preparing the revision.');await action();}
      catch(error){reportError(error);}
      finally{proposalBusy=false;structuralBusy=false;layout.inert=false;proposalsEntry.disabled=false;standalone.setReviewBusy(false);setDirty(dirty);}
      return;
    }
    if (disposed || !repository) return;
    if (structuralBusy || selecting) return 'Another Studio operation is still running. Wait for it to finish, then accept again.';
    if (repositoryDetached) { reportDetachedRepository(); return 'The project folder is not available. Reopen it, then accept again.'; }
    if (dirty || saving || staging || writeInFlight || recovery || recoveryPending || guardPending || writePaused) {
      const why = dirty ? 'the scene has unsaved edits' : saving || writeInFlight || staging ? 'a save is in progress' : writePaused ? `saving is paused (${writePaused})` : 'local recovery needs a decision';
      const message = `Save your scene and resolve local recovery before reviewing a proposal: ${why}. Your current editor and recovery are preserved.`;
      status.textContent = message; status.classList.add('error'); return message;
    }
    proposalBusy = true; structuralBusy = true; proposalEditRevision = edits;
    documentRequest++; manuscriptRequest++; directoryRequest++;
    cancelAutosave(); editor?.setEditable(false); layout.inert = true; open.disabled = true; proposalsEntry.disabled = true;
    [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = true; });
    try {
      await dirtySync; await stageQueue;
      if (dirty || recovery || recoveryPending || saving || edits !== proposalEditRevision) throw new Error('The editor changed while preparing review; save it and review again');
      await action();
    } catch (error) { status.textContent = `Proposal review stopped: ${String(error)}`; status.classList.add('error'); }
    finally {
      proposalBusy = false; structuralBusy = false;
      if (!disposed) {
        layout.inert = false; open.disabled = !core.available(); proposalsEntry.disabled = false;
        editor?.setEditable(!recoveryPending); [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = false; });
        setDirty(dirty); if (dirty && !writePaused) scheduleAutosave();
      }
    }
  }
  function verifyStructuralBuffer() {
    if (dirty || recovery || recoveryPending || edits !== structuralEditRevision) {
      writePaused = 'conflict'; updateSaveState();
      throw new Error('The editor changed during the manuscript change. Newer text is preserved; compare the source before saving');
    }
  }
  function splitAtCursor() {
    if(refuseReferenceAction()||refuseReadingAction())return;
    if (!editor || !opened || !repository || structuralBusy || selecting || repositoryDetached || recoveryPending || guardPending || editor.view.state.readOnly) return;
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
    const epoch = documentEpoch; const revision = edits; const repositoryId = repository.id; const path = opened.path;
    const byteOffset = new TextEncoder().encode(source.slice(0, offset)).length;
    const prepare=() => {
      if (!editor || !opened || repository?.id !== repositoryId || documentEpoch !== epoch || edits !== revision || opened.path !== path || editor.text() !== source || (scene?drafting.state?.scenes.find(item=>item.id===scene.id)?.path!==path:drafting.state?.scenes.some(item=>item.path===path)) || editor.view.state.selection.ranges.length !== 1 || !editor.view.state.selection.main.empty || rawOffset(source, editor.view.state.selection.main.from) !== offset) {
        throw new Error('The scene or cursor changed. Place the cursor again and start a new split');
      }
      return {expectedHash: opened.contentHash, byteOffset};
    };
    if(scene)drafting.splitScene(scene.id,prepare);else drafting.splitFile(path,prepare);
  }
  async function runStructural(action: () => Promise<void>) {
    if (disposed || structuralBusy || selecting || !repository) return;
    if (repositoryDetached) { reportDetachedRepository(); return; }
    if (recoveryPending || guardPending) {
      status.textContent = 'Resolve the open recovery draft or save dialog before changing manuscript structure. Your recovery has been kept.'; status.classList.add('error'); return;
    }
    structuralBusy = true; structuralFocusPath=null; structuralEditRevision = edits;
    // Invalidate reads begun before a move so their old paths cannot become active.
    documentRequest++; manuscriptRequest++; directoryRequest++;
    cancelAutosave(); editor?.setEditable(false); layout.inert = true; open.disabled = true;
    [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = true; });
    try {
      await dirtySync;
      if (writeInFlight) await writeInFlight;
      await stageQueue;
      if ((dirty || recovery) && !await persistCurrent(true)) return;
      if (dirty || recovery || recoveryPending || writePaused === 'conflict') {
        status.textContent = 'Save and resolve local recovery before changing manuscript structure. The current editor and recovery are preserved.'; status.classList.add('error'); return;
      }
      // Native drafting routes require the actual editor dirty flag to be clear.
      // OS closes always pass through allowLeave, which independently checks structuralBusy.
      await dirtySync;
      verifyStructuralBuffer();
      await action();
    } catch (error) { status.textContent = `Manuscript change stopped: ${String(error)}`; status.classList.add('error'); }
    finally {
      structuralBusy = false;
      if (!disposed) {
        layout.inert = false; open.disabled = !core.available(); editor?.setEditable(!recoveryPending);
        [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = false; });
        setDirty(dirty); if (dirty && !writePaused) scheduleAutosave();
        if(structuralFocusPath&&opened?.path===structuralFocusPath)focusWriterView();
        structuralFocusPath=null;
      }
    }
  }
  async function runLibraryOrganization(action: () => Promise<void>) {
    if (disposed || structuralBusy || selecting || !repository || repositoryDetached || recoveryPending || guardPending || proposalBusy) {
      if (!disposed) { status.textContent = 'Finish the current local operation or recovery choice before organizing the library.'; status.classList.add('error'); }
      return;
    }
    structuralBusy = true;
    try { await action(); }
    catch (error) { status.textContent = `Library change stopped: ${String(error)}`; status.classList.add('error'); }
    finally { structuralBusy = false; if (dirty && !writePaused) scheduleAutosave(); }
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
    const oldPath=opened?.path,oldText=opened?.text;
    const renamingActive=changes.some(change=>(change.kind==='renameFile'||change.kind==='Undo renameFile')&&change.source===oldPath);
    const renamePosition=renamingActive&&editor?{anchor:editor.view.state.selection.main.anchor,head:editor.view.state.selection.main.head,scrollTop:writerScrollTop()}:null;
    rememberTabPosition();
    const oldScene=previous?.scenes.find(scene=>scene.path===oldPath);
    const sameScene=oldScene?state.scenes.find(scene=>scene.id===oldScene.id):undefined;
    documentTabs.reconcile(state.scenes);reference.reconcile(state.scenes);
    for(const change of changes){
      if(change.kind==='deleteSheet'&&change.source){documentTabs.invalidate(change.source,true);reference.markUnavailable(change.source);}
      if((change.kind==='renameFile'||change.kind==='Undo renameFile')&&change.source&&change.destination){documentTabs.renamePath(change.source,change.destination);reference.renamePath(change.source,change.destination);}
      if(change.source){reference.markChanged(change.source);documentTabs.invalidate(change.source);}
      if(change.destination){reference.markChanged(change.destination);documentTabs.invalidate(change.destination);}
      if(change.source&&(change.kind==='Undo splitFile'||(change.kind==='rollback'&&!change.destination))){documentTabs.invalidate(change.source,true);reference.markUnavailable(change.source);}
    }
    splitReadingOffer.replaceChildren();splitReadingOffer.hidden=true;
    if(changes.some(change=>change.kind==='deleteSheet'||change.kind==='Undo deleteSheet')){
      if(changes.some(change=>change.kind==='deleteSheet'&&change.source===opened?.path))resetPreview();
      await showDirectory(directoryPath.textContent==='/'?'':directoryPath.textContent||'');
      await writing.setManuscript(core,repository!,state);
      const restored=changes.find(change=>change.kind==='Undo deleteSheet')?.destination;
      if(!opened&&restored&&await showDocument(restored,true))structuralFocusPath=restored;
      return;
    }
    const split=changes.find(change=>['split','splitFile'].includes(change.kind)&&change.source&&change.destination);
    const original=split&&previous?.scenes.find(scene=>scene.path===split.source);
    const retained=original&&state.scenes.find(scene=>scene.id===original.id&&scene.path===split?.source);
    const suffix=split&&state.scenes.find(scene=>scene.path===split.destination&&scene.id!==original?.id&&!previous?.scenes.some(old=>old.id===scene.id));
    let pair:{source:string;destination:string;sourceId?:string;suffixId?:string}|null=null;
    if(split&&focusPath===split.destination){
      if(split.kind==='split'&&retained&&suffix)pair={source:retained.path,destination:suffix.path,sourceId:retained.id,suffixId:suffix.id};
      else if(split.kind==='splitFile'&&split.source===oldPath&&split.destination&&split.source!==split.destination&&split.source!.slice(0,split.source!.lastIndexOf('/')+1)===split.destination.slice(0,split.destination.lastIndexOf('/')+1)&&[split.source!,split.destination].every(path=>/\.(md|markdown)$/i.test(path)))pair={source:split.source!,destination:split.destination};
    }
    if(pair){documentTabs.register({path:pair.source,sceneId:pair.sourceId,title:state.scenes.find(scene=>scene.id===pair.sourceId)?.title,kind:'source'});documentTabs.register({path:pair.destination,sceneId:pair.suffixId,title:state.scenes.find(scene=>scene.id===pair.suffixId)?.title,kind:'source'});}
    const moved=changes.find(change=>!['split','splitFile'].includes(change.kind)&&change.source===oldPath&&change.destination)?.destination;
    const nextPath=focusPath??sameScene?.path??moved??(oldScene?null:oldPath);
    // The operation has already committed. Never leave its old whole-file writer
    // alive while reloading either part or reporting a failed refresh.
    if(opened)resetPreview();
    if(split?.kind==='splitFile'&&!pair)throw Error('The split is saved, but its returned paths do not match this document. Reopen the files before editing.');
    await showDirectory(directoryPath.textContent==='/'?'':directoryPath.textContent||'');
    await writing.setManuscript(core,repository!,state);
    if(pair&&split?.kind==='splitFile'){
      const session=repository!.id,current=generation;
      const read=async(path:string)=>{try{const doc=await core.readDocument(session,path);if(disposed||generation!==current||repository?.id!==session)throw Error('The project changed while refreshing the split');if(doc.path!==path||doc.generatedCompatibility)throw Error('The split source is no longer an editable file');return doc;}catch(error){if(!disposed&&generation===current&&repository?.id===session){documentTabs.invalidate(path,true);reference.markUnavailable(path);}throw error;}};
      // Managed-workspace reads hold an exclusive native lease. Parallel reads
      // here compete with this app itself after the split has already committed.
      const prefix=await read(pair.source);
      const suffix=await read(pair.destination);
      if(oldText!==undefined&&prefix.text+suffix.text!==oldText){documentTabs.invalidate(pair.source,true);documentTabs.invalidate(pair.destination,true);throw Error('The saved split changed before it could be refreshed. Reopen both source files to inspect them.');}
    }
    if(nextPath&&!await showDocument(nextPath,true))throw Error(`The change is saved. ${status.textContent??'The scene could not be reopened.'} Resolve recovery or use the file browser to retry.`);
    if(renamePosition&&editor&&opened&&opened.text===oldText&&!recoveryPending){showSourceView();restorePosition(renamePosition);structuralFocusPath=opened.path;}
    if(pair){
      // A split is an editing action. Reused paths may retain an old Reading
      // preference; reveal Source before returning focus to the new section.
      showSourceView();
      const savedPair=pair,session=repository?.id,current=generation;
      const splitActions=el('details');splitActions.open=true;const splitSummary=el('summary','Split saved · actions');splitActions.append(splitSummary);
      const readBoth=button('Read both sections',()=>{void(async()=>{
        if(repository?.id!==session||generation!==current||repositoryDetached)return;
        const first=savedPair.sourceId?drafting.state?.scenes.find(scene=>scene.id===savedPair.sourceId):{path:savedPair.source};
        const second=savedPair.suffixId?drafting.state?.scenes.find(scene=>scene.id===savedPair.suffixId):{path:savedPair.destination};
        if(!first||!second)return;
        if(opened?.path!==second.path)await showDocument(second.path);
        if(opened?.path===second.path&&repository?.id===session&&generation===current&&await reference.read({path:first.path,sceneId:savedPair.sourceId})){splitActions.open=false;splitSummary.focus();}
      })();});
      splitActions.append(el('p','Read both sections replaces the current reference.'),readBoth);
      if(drafting.canUndo)splitActions.append(button('Undo last split',()=>drafting.undoLastChange()));splitReadingOffer.append(splitActions);
      splitReadingOffer.hidden=false;
    }
    if(focusPath)structuralFocusPath=focusPath;
  }
  async function openDrafting() {
    if (structuralBusy || selecting) return;
    if(!repository||standalone?.active){drafting.clear();const message=el('p',standalone?.active?'This is a standalone draft. Choose a project manuscript, or place a copy later, to add chapters and scenes.':'Open a project and create or open its manuscript to add chapters and scenes.');message.id='manuscript-origin-reason';const actions=el('div','','drafting-actions');for(const label of ['Add scene','Add chapter']){const b=button(label,()=>{});b.disabled=true;b.setAttribute('aria-describedby',message.id);actions.append(b);}outline.replaceChildren(actions,message);return;}
    try {
      const state = await drafting.load();
      if (state) { draftingEntry.hidden = Boolean(state.revision); currentBook = null; searchScopeRevision++; manuscriptSearch.invalidate(); outline.replaceChildren(drafting.element); void writing.setManuscript(core, repository, state); }
      return state;
    } catch (error) { reportError(error); }
  }

  let zoom = loadZoom();
  async function newStandaloneWriting() {
    if (disposed || root.inert || selecting || structuralBusy || guardPending || dialog.open || helpLayer || palette.isOpen()) return;
    navigation.close();
    newDraftButton?.click();
  }
  async function newWriting() {
    if (root.querySelector('.navigation-modal[open]')) navigation.close();
    if (disposed || newScenePending || root.inert || selecting || structuralBusy || guardPending ||
        dialog.open || helpLayer || palette.isOpen() || document.querySelector('dialog[open]')) return;
    if (!repository || standalone?.active) { newDraftButton?.click(); return; }
    if (repositoryDetached) { reportDetachedRepository(); return; }
    if (recoveryPending) {
      status.textContent = 'Resolve the open recovery draft before adding a scene. Your writing is unchanged.';
      status.classList.add('error'); return;
    }
    if (!drafting.supported) { status.textContent = 'Scene creation is unavailable in this project. Your writing is unchanged.'; return; }
    const repositoryId = repository.id; const epoch = documentEpoch;
    newScenePending = true;
    try {
      // Reload through the existing manuscript gate; never initialize or write here.
      const state = await openDrafting();
      if (!state || disposed || repository?.id !== repositoryId || documentEpoch !== epoch || standalone?.active ||
          selecting || structuralBusy || guardPending || recoveryPending || repositoryDetached || root.inert ||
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
    const session = ++appearanceSession, epoch = documentEpoch;
    if (appearanceClose) dialog.removeEventListener('close', appearanceClose);
    appearanceClose = () => {
      // A queued close belongs to a closed session, never a reopened dialog.
      if (disposed || dialog.open || session !== appearanceSession) return;
      themeBuilder.close();
      const focused = document.activeElement;
      // Native modal restoration may already have handed focus to the next
      // document/control. Only provide a fallback while this session owns it.
      if (epoch === documentEpoch && (focused === document.body || focused === appearance || (focused instanceof Node && dialog.contains(focused)))) appearance.focus();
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
  for (const [key, label] of [['fade', 'Slide menus away while typing'], ['focus', 'Dim all but the current paragraph'],['focusGoal','Show word goal while controls are hidden']] as const) {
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
    closed: () => focusEditor(),
  });
  let searchNavigation = 0;
  const manuscriptSearch = createManuscriptSearch(root, {
    scope: searchScope,
    openResult: (match, source, key) => { void openSearchResult(match, source, key); },
    closed: () => focusEditor(),
  });
  function searchScope(): SearchScope | null {
    if (!repository || disposed || selecting || repositoryDetached || structuralBusy) return null;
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
    if (!editor || recoveryPending || editor.text() !== source) { stale(); return; }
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
    if (scope === 'scenes') return [...sceneItems(), ...breakItems()];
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
      Boolean(newDraftButton) && {key: 'new-draft', label: 'New Markdown draft', right: formatKeys('⌘N'), run: () => newDraftButton?.click()},
      canPublish()&&{key:'publish-book',label:'Publish book…',sub:'Designed PDF, EPUB and DOCX from your current text',run:()=>{bookPublish.open(drafting.state!.project);}},
      Boolean(repository&&!standalone?.active&&drafting.state?.revision&&(core.exportManuscript||core.saveMarkdownExport))&&{key:'export-manuscript',label:'Export manuscript…',sub:'PDF, EPUB, Markdown, HTML or DOCX',run:()=>{void markdownExport.open(drafting.state!.project,{kind:'project'});}},
      Boolean(repository&&!standalone?.active&&core.revealRepository) && {key: 'reveal-source-folder', label: 'Open source folder in Finder', sub: 'Show this project\'s Markdown files on your Mac', run: () => { void revealSourceFolder(); }},
      Boolean(searchScope()) && {key: 'find-manuscript', label: 'Find in manuscript', sub: 'Search scene text locally, including the open buffer', right: formatKeys('⌘⇧F'), run: openManuscriptSearch},
      Boolean(activeWriter()) && {key: 'ask', label: 'Ask Heinlein about selection', sub: 'Opens Ask Heinlein with the highlighted passage', right: formatKeys('⌘J'), run: () => askShortcut()},
      Boolean(editor || chapterEditor) && {key: 'add-note', label: 'Add note…', sub: 'A note for Heinlein about the highlighted passage, left out of exports', right: formatKeys('⌘⌥M'), run: () => addNote()},
      Boolean(editor || chapterEditor) && {key: 'next-note', label: 'Next note', sub: 'Jump to the next red-pen note', right: formatKeys('⌘⌥↓'), run: () => stepMark(1)},
      Boolean(editor || chapterEditor) && {key: 'previous-note', label: 'Previous note', sub: 'Jump to the previous red-pen note', right: formatKeys('⌘⌥↑'), run: () => stepMark(-1)},
      Boolean(editor || chapterEditor) && {key: 'margin-notes', label: (editor ?? chapterEditor) && !notesExpanded((editor ?? chapterEditor)!.view.state) ? 'Expand notes in the margin' : 'Collapse notes to the margin', sub: 'Show each note’s words, or just its numbered circle', run: () => { const writer = editor ?? chapterEditor; if (writer) toggleMarginNotes(writer.view); }},
      Boolean(editor || chapterEditor) && {key: 'note-markup', label: (editor ?? chapterEditor) && showingMarkup((editor ?? chapterEditor)!.view.state) ? 'Put notes back in the margin' : 'Show note markup inline', sub: 'See the {== ==} and {>> <<} marks in your text', run: toggleMarkup},
      Boolean(editor || chapterEditor) && !standalone?.active && {key: 'address-notes', label: 'Fix my notes', sub: 'Heinlein changes only what your notes ask for. You decide on each change', right: formatKeys('⌘⌥⇧M'), run: () => { void addressNotes(); }},
      Boolean(editor) && {key: 'split', label: 'Split scene at cursor', sub: 'Previews before anything moves', right: formatKeys('⌘⇧B'), run: splitAtCursor},
      Boolean(repository && !standalone?.active) && {key: 'new-scene', label: 'New scene', sub: 'Opens Add scene or manuscript setup', run: () => { void newWriting(); }},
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
      {key: 'outline', label: 'Show project navigator', run: () => showProject()},
      Boolean(drafting.state?.scenes.length) && {key: 'prev-scene', label: 'Previous scene', run: () => stepScene(-1)},
      Boolean(drafting.state?.scenes.length) && {key: 'next-scene', label: 'Next scene', run: () => stepScene(1)},
      {key: 'shortcuts', label: 'Keyboard shortcuts', right: formatKeys('⌘/'), run: () => toggleHelp(true)},
    ];
    return commands.filter((item): item is PaletteItem => Boolean(item));
  }
  // Cmd/Ctrl+J: capture a highlighted passage, otherwise open or close Questions.
  /** The one door: what do you want help with? Shortcuts skip it. */
  function openHelp() {
    if (refuseReferenceAction()) return;
    // Reading view has no editing selection, so there the choices are about the whole scene.
    const writer = activeWriter(); const text = writer?.view.state.doc.toString() ?? '';
    const range = writer?.view.state.selection.main; const picked = !readingActive() && range && !range.empty && writer?.view.state.selection.ranges.length === 1 ? text.slice(range.from, range.to) : '';
    const count = (value: string) => {const n = value.trim() ? value.trim().split(/\s+/).length : 0; return `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;};
    const quote = picked.replace(/\s+/g, ' ').trim(); const short = quote.length > 60 ? `${quote.slice(0, 57)}…` : quote;
    const notes = editor && !standalone?.active ? findAuthorComments(text).length : 0;
    const ai = aiConnected();
    openHelpSheet(root, {
      using: picked ? `Highlighted words · “${short}” · ${count(picked)}` : `This scene · ${count(text)}`,
      cancel: () => focusWriterView(),
      choices: [
        {id: 'ask', title: 'Ask a question', keys: formatKeys('⌘J'), detail: `Get advice about ${picked ? 'these words' : 'this scene'}. Nothing in your writing changes.`, run: () => {void openHeinlein('passage', 'ask');}},
        {id: 'revise', title: 'Revise these words', keys: formatKeys('⌘⇧J'), detail: 'Heinlein proposes a rewrite. You see old and new on the page, then accept or keep yours.',
          unavailable: !picked ? 'Highlight the words you want revised first.' : !ai ? 'Connect Claude or ChatGPT first. Choose Ask to set it up.' : null, run: suggestRevisionForSelection},
        ...(notes ? [{id: 'notes' as const, title: `Fix my notes (${notes})`, keys: formatKeys('⌘⌥⇧M'), detail: 'Heinlein changes only what your notes ask for. The notes you accept are removed.',
          unavailable: !ai ? 'Connect Claude or ChatGPT first. Choose Ask to set it up.' : null, run: () => {void addressNotes();}}] : []),
        {id: 'review', title: 'Review the scene or chapter', detail: 'Reviewers read the whole thing and give you a list of fixes to decide on.', run: () => {void openHeinlein('scene');}},
      ],
    });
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
    const session=repository,revision=edits,view=documentEpoch,ticket=++sharingGeneration;
    sharingEvidence=null;
    if(!session?.githubWorkspaceId||standalone?.active||dirty||!core.githubRequest)return;
    await dirtySync;
    try {
      const value=await requestGitHub(core,{action:'localProject',repositoryId:session.id}) as GitHubLocalEvidence;
      if(!disposed&&ticket===sharingGeneration&&repository?.id===session.id&&edits===revision&&documentEpoch===view&&!dirty&&!standalone?.active&&value?.workspaceId===session.githubWorkspaceId){sharingEvidence=value;renderOrigin();}
    }catch{if(!disposed&&ticket===sharingGeneration){sharingEvidence=null;renderOrigin();}}
  }
  function renderOrigin() {
    const standaloneActive=Boolean(standalone?.active);
    projectInfo.hidden=standaloneActive||!repository;
    sourceFileGuide.hidden=standaloneActive||!fileFirstRepository;
    projectSettings.hidden=standaloneActive||!repository?.projectId;
    repoName.textContent=projectTitle.textContent=standaloneActive?'Standalone draft':repository?.name??'Open a repository';
    originStatus.textContent=(!standaloneActive&&repository?.githubWorkspaceId&&sharingEvidence?`Working branch: ${sharingEvidence.branch}. `:'')+sharingStatus(repository,standaloneActive,dirty,sharingEvidence);
    originSend.hidden=standaloneActive||!repository?.githubWorkspaceId;
    directoryPath.hidden=standaloneActive||!repository;
    listing.hidden=standaloneActive;
  }
  function renderPill() {
    projectExport.hidden=!(repository&&!standalone?.active&&drafting.state?.revision&&(core.exportManuscript||core.saveMarkdownExport));
    projectPublish.hidden=!canPublish();publishEntry.hidden=!canPublish();
    if (newDraftButton) {
      newDraftButton.setAttribute('aria-keyshortcuts', 'Meta+N Control+N');
    }
    refreshHeaderLayout();
    wordCounts?.update();
    pillProject.textContent = projectLibrary.supported?(standalone?.active?'Standalone draft · Projects…':repository?.name??'Projects…'):documentOrigin(repository,Boolean(standalone?.active));
    if(projectLibrary.supported)pillProject.setAttribute('aria-label',`Projects. ${standalone?.active?'Standalone draft':repository?.name??'No project selected'}`);
    const scene = opened && drafting.state?.scenes.find(item => item.path === opened!.path);
    const chapterTitle = !standalone?.active && scene ? drafting.state?.groups.find(group => group.id === scene.groupId)?.title : undefined;
    pillChapter.textContent = chapterTitle ?? ''; pillChapter.hidden = pillChapterSep.hidden = !chapterTitle;
    pillScene.disabled = !(scene && !standalone?.active); pillChapter.setAttribute('aria-label', `Chapter: ${chapterTitle ?? ''}. Choose another chapter`);
    if (draftingStarted) binderTree.refresh();
    pillScene.textContent = standalone?.active ? 'Untitled draft' : opened ? (scene && scene.title) || basename(opened.path) : 'No scene open';
    pillScene.setAttribute('aria-label', fileFirstRepository && opened && !scene && !standalone?.active ? `Source file: ${pillScene.textContent}` : `Scene: ${pillScene.textContent}. Choose another scene`);
    const words = standalone?.active ? wordCount(standalone.text) : writingSummary?.sceneWords;
    pillWords.textContent = words == null ? '— words' : `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
    if (writingSummary) {
      const count=(value:number)=>value<10000?value.toLocaleString():new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value);
      goalText.textContent = `${count(writingSummary.credited)} / ${count(writingSummary.goal)}`;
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
    const otherModal = [...document.querySelectorAll('dialog[open]')].some(node => node !== dialog && !node.classList.contains('conversation-rail-dialog') && !(newShortcut && node.classList.contains('navigation-modal')));
    if (root.inert || otherModal) { if (newShortcut) event.preventDefault(); return; }
    const dedicatedQuestions = draftingQuestions?.visible() && (draftingQuestions.element.getAttribute('aria-modal') === 'true'||Boolean(document.querySelector('.conversation-rail-dialog[open]')));
    if (dedicatedQuestions) {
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
    else if (key === 'k') run(() => openPalette('scenes'));
    else if (key === 'p') run(() => openPalette(event.shiftKey ? 'commands' : 'files'));
    else if (key === '\\') run(() => { if (palette.isOpen()) palette.close(); navigation.toggle(); });
    else if (key === '/' || (key === '?' && event.shiftKey)) run(() => toggleHelp());
    else if (key === 'j' && !event.shiftKey) run(askShortcut);
    else if (key === 'o' && !event.shiftKey) run(() => { if (!open.disabled) open.click(); });
  };
  document.addEventListener('keydown', zoomKeyHandler, true);
  // Chrome fades while typing and returns as soon as the pointer moves.
  const wake = () => { if (root.classList.contains('typing')) root.classList.remove('typing'); };
  document.addEventListener('mousemove', wake);
  // Keyboard writers get the menus back with Escape, Tab or a command shortcut. Editing chords
  // (save, undo, redo, clipboard, select all, word/line movement) keep the page clear.
  const writingChords = new Set(['s', 'z', 'y', 'a', 'c', 'v', 'x', 'backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'meta', 'control', 'shift', 'alt']);
  const wakeFromKeys = (event: KeyboardEvent) => { if (event.key === 'Escape' || event.key === 'Tab' || ((event.metaKey || event.ctrlKey) && !writingChords.has(event.key.toLowerCase()))) wake(); };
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

  function resetPreview() {
    typingChrome.reset();
    threadScopeOverride=null;threadContext=null;threadSidebar.render();
    if(projectPositionTimer){clearTimeout(projectPositionTimer);projectPositionTimer=null;}
    standalone?.detach();
    questions?.clear();
    selectionAsk?.destroy(); selectionAsk = null; noteHint?.destroy(); noteHint = null;
    draftingQuestions?.clear(); questionButton = null;
    if (!reviewApplying) reviewPanel?.documentChanged(); currentChapter = null;
    writing.clearScene();
    cancelAutosave(); cancelSaveNotice(); composing = false; documentEpoch++; recoveryErrorMessage = null; recovery = null; recoveryPending = false; writePaused = null;
    editorCommands?.destroy();editorCommands=null;documentCommandBar.replaceChildren();documentReader = null; documentView = null;documentTabs.setEditorActions(null);
    chapterEditor?.destroy(); chapterEditor = null;chapterWriter=null;
    editor?.destroy(); editor = null; opened = null; threadSidebar.render(); saveButton = null; dirtyBadge = null; setDirty(false); documentTabs.unmount();activeDocumentPane.removeAttribute('aria-labelledby');
    if(!repository&&standalone?.supported){queueMicrotask(()=>{if(!repository&&!disposed)void startInitialSession();});return;}
    const welcome = el('div', '', 'welcome');
    welcome.append(el('p', repository ? repository.name : 'Heinlein Studio', 'eyebrow'), el('h2', repository ? 'A quiet place to write' : 'A quiet place to write'),
      el('p', repository ? 'Pick a scene from the list to start writing, or add a new scene. Your words are saved as plain text files you can open in any app.' : 'Open a folder on this Mac to keep your writing in, or start a new draft. GitHub is optional, for sharing and backup.', 'empty'));
    if(repository)welcome.append(button('New scene',()=>{void newWriting();}));
    if(!repository&&projectLibrary.supported)welcome.append(button('Open Projects',()=>void projectLibrary.open()));
    if (!repository && core.available()&&!projectLibrary.supported) welcome.append(button('Choose a GitHub repository…', () => {void github.open(true);}, 'primary github-welcome-entry'),button('Open a local folder…',()=>{void selectRepository(()=>core.pickRepository());}));
    const keys = el('dl', '', 'welcome-keys');
    for (const [shortcut, label] of [['⌘K', 'Jump to a scene'], ['⌘P', 'Browse files'], ['⌘⇧P', 'Every command'], ['⌘,', 'Theme, fonts and size'], ['⌘/', 'All shortcuts']]) {
      const term = el('dt'); term.append(el('kbd', formatKeys(shortcut))); keys.append(term, el('dd', label));
    }
    welcome.append(keys);
    const page = el('div', '', 'page'); page.append(welcome);
    if(documentTabs.items().length||reference.hasSnapshot())mountActive(page);else preview.replaceChildren(page);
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
  async function rememberProjectPosition():Promise<void> {
    if(!core.projectRequest||standalone?.active||!repository?.projectId||!opened||!editor||opened.generatedCompatibility)return;
    if(dirty||saving||recoveryPending||recoveryErrorMessage||repositoryDetached)throw Error('Keep the current writing locally and resolve recovery before switching projects.');
    const session=repository,epoch=documentEpoch,revision=edits,doc=opened,range=editor.view.state.selection.main;
    const hint:ProjectResume={path:doc.path,sourceHash:doc.contentHash,sceneId:drafting.state?.scenes.find(s=>s.path===doc.path)?.id??null,anchor:range.anchor,head:range.head,scrollTop:Math.max(0,Math.round(writerScrollTop())),...(readingActive()?{readingScrollTop:Math.max(0,Math.round(primaryScroller()?.scrollTop??0))}:{})};
    const task=projectResumeQueue.then(async()=>{
      if(disposed||repository?.id!==session.id||documentEpoch!==epoch||edits!==revision||dirty)throw Error('Writing changed while remembering its position. Keep it locally and try again.');
      const p=await core.projectRequest!({action:'saveResume',repositoryId:session.id,projectId:session.projectId!,revision:session.projectRevision!,resume:hint}) as Project;
      if(repository?.id===session.id){repository.projectRevision=p.revision;repository.name=p.name;}
    });projectResumeQueue=task.catch(()=>{});await task;
  }
  // A detached buffer blocks quitting and project switches, but not reselecting a repository: that is how it is reattached.
  function projectWritingBlocksLeave(detachedBlocks=true):boolean {
    return !!editor&&!standalone?.active&&!opened?.generatedCompatibility&&!!(saving||staging||recoveryPending||recoveryErrorMessage||(detachedBlocks&&repositoryDetached));
  }
  async function rememberProjectPositionAfterLeave(detachedBlocks=true):Promise<boolean> {
    const revision=edits,wasDirty=dirty,session=repository?.id,epoch=documentEpoch,draftText=standalone?.active?standalone.text:null;
    try{if(!(dirty&&writePaused==='discard'))await rememberProjectPosition();}catch(error){
      // A position hint is not a writing save. Clean external changes may make
      // it unavailable; native activation validates any retained hint afresh.
      if(dirty||projectWritingBlocksLeave(detachedBlocks)){reportError(error);return false;}
    }
    return !disposed&&!projectWritingBlocksLeave(detachedBlocks)&&documentEpoch===epoch&&edits===revision&&repository?.id===session&&dirty===wasDirty&&(draftText===null||standalone?.text===draftText);
  }
  function scheduleProjectPosition(){if(projectPositionTimer)clearTimeout(projectPositionTimer);projectPositionTimer=setTimeout(()=>{projectPositionTimer=null;if(!dirty&&!saving&&!selecting&&!standalone?.active)void rememberProjectPosition().catch(()=>{});},600);}
  async function startInitialSession(){
    if(initialSessionStarted)return;
    initialSessionStarted=true;
    if(projectSelectionIntent)return;
    const epoch=documentEpoch,current=generation,revision=edits,intent=projectSelectionIntent;
    const unchanged=()=>!disposed&&!repository&&!selecting&&!standalone?.active&&epoch===documentEpoch&&current===generation&&revision===edits&&intent===projectSelectionIntent;
    let failure:unknown=null;
    // Both requests use the native project inventory lock; serialize startup
    // discovery so a history refresh cannot make restoration report "busy".
    await initialHistory;
    if(!unchanged())return;
    if(core.available()&&core.projectRequest){
      try{
        const last=await core.projectRequest({action:'lastOpened'}) as {id:string}|null;
        if(!unchanged())return;
        if(last){
          if(!await switchProject(last.id)&&!disposed&&!repository&&!standalone?.active){
            const message=status.textContent;
            if(standalone?.supported)await standalone.start();
            if(!disposed){status.textContent=`Could not reopen the last project. ${message??''} Choose Projects to open another.`;status.classList.add('error');}
          }
          return;
        }
      }catch(error){failure=error;}
    }
    if(!unchanged())return;
    if(standalone?.supported)await standalone.start();
    if(failure&&!disposed)reportError(failure);
  }
  async function switchProject(id:string):Promise<boolean>{
    if(!core.projectRequest||selecting||structuralBusy||proposalBusy)return false;
    await dirtySync;if(writeInFlight)await writeInFlight;await stageQueue;
    if(dirty&&!await saveCurrent())return false;
    let activated:RepositorySession|null=null;
    await selectRepository(async()=>{
      const source=repository?.id,revision=edits,epoch=documentEpoch,draftText=standalone?.active?standalone.text:null;
      const plan=await core.projectRequest!({action:'previewOpen',id}) as {id:string};
      await dirtySync;
      if(disposed||source!==repository?.id||revision!==edits||epoch!==documentEpoch||dirty||(draftText!==null&&standalone?.text!==draftText)){
        await core.projectRequest!({action:'cancel',previewId:plan.id});return null;
      }
      activated=await core.projectRequest!({action:'activate',previewId:plan.id}) as RepositorySession;
      return activated;
    });return !!activated&&repository?.id===(activated as RepositorySession).id&&!repositoryDetached;
  }

  async function selectRepository(select: () => Promise<RepositorySession | null>) {
    projectSelectionIntent++;
    if (selecting || !await allowLeave() || selecting) return;
    if(!await rememberProjectPositionAfterLeave(false))return;
    selecting = true;
    reviewPanel?.clear();
    manuscriptSearch.close();
    questions?.clear();
    draftingQuestions?.clear();
    const editRevision = edits;
    const previousEditor = editor;
    const wasReadOnly = editor?.view.state.readOnly ?? false;
    const current = ++generation;
    open.disabled = true;
    [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = true; });
    // Block navigation while the host may be switching its selected root.
    layout.inert = true; cancelAutosave(); cancelSaveNotice(); editor?.setEditable(false);
    status.classList.remove('error');
    status.textContent = 'Opening your writing…';
    let resumed:ProjectResume|null=null;
    let reviewRecoveryRepository: RepositorySession | null = null;
    try {
      const selected = await select();
      if (disposed || current !== generation) return;
      if (!selected) { if (repositoryDetached) reportDetachedRepository(); else status.textContent = repository ? `${repository.name} · Local drafting` : 'Opening canceled.'; return; }
      if (editRevision !== edits) {
        // A programmatic/late editor event can bypass DOM inert/readOnly. The
        // native host may already have selected a different repository, so do
        // not replace this buffer or try saving it into the new session.
        repositoryDetached = true; writePaused = 'error'; updateSaveState();
        reportDetachedRepository();
        return;
      }
      firstStory.clear(); github.clear();
      documentTabs.clear();reference.clear();splitReadingOffer.replaceChildren();splitReadingOffer.hidden=true;
      repository = selected;threadScopeOverride=null;threadContext=null;void threadSidebar.refresh();
      fileFirstRepository = false;
      showAllFiles.checked = false;
      showAllLabel.hidden = true;
      repositoryDetached = false;
      writing.clearManuscript();
      drafting.clear(); proposals.clear();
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
      if (disposed || current !== generation) return;
      renderPill();
      fileFirstRepository = !selected.manifests.length && !selected.warning && !draftingLoadFailed && !draftState?.revision && !draftState?.recoveryRequired;
      renderOrigin();
      if (fileFirstRepository) {
        outline.replaceChildren(el('p', sourceFileGuide.textContent!, 'empty'));
        await showDirectory('');
        // Open the existing file browser before resuming a document, so saved
        // Binder/closed preferences cannot hide it or steal resumed focus.
        showNavView('files'); navigation.select(false);
      } else if (draftState?.revision || draftState?.recoveryRequired || (draftState && !selected.manifests.length)) {
        showAllLabel.hidden = !draftState.revision;
        draftingEntry.hidden = Boolean(draftState.revision);
        outline.replaceChildren(drafting.element); void writing.setManuscript(core, selected, draftState);
        await showDirectory('');
        if (draftState.revision && !disposed && current === generation) showNavView('project');
      } else await Promise.all([showDirectory(''), selected.manifests[0] ? showManuscript(selected.manifests[0]) : Promise.resolve()]);
      if (!disposed && current === generation && !status.classList.contains('error')) status.textContent = `${selected.name} · Local drafting${selected.warning ? ` · ${selected.warning}` : ''}`;
      await refreshRecent();
      void refreshSharing();
      if(selected.resume&&await showDocument(selected.resume.path,true,()=>!disposed&&generation===current,undefined,selected.resume))resumed=selected.resume;
      if (!draftingLoadFailed) reviewRecoveryRepository = selected;
    } catch (error) { if (!disposed && current === generation) { if (repositoryDetached) reportDetachedRepository(); else reportError(error); } }
    finally { if (!disposed && current === generation) { selecting = false; open.disabled = false; layout.inert = false; editor?.setEditable(!recoveryPending && (editor !== previousEditor || !wasReadOnly)); [...recent.querySelectorAll('button'), ...projectEntries.querySelectorAll('button')].forEach(node => { node.disabled = false; }); if (dirty && !writePaused) scheduleAutosave(); if(resumed)focusResumedDocument(resumed); if (reviewRecoveryRepository && repository === reviewRecoveryRepository && !repositoryDetached) void reviewPanel?.recoverOutstanding(repository.id, repository.projectKey ?? repository.id); } }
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
  async function showDocument(path: string, structuralRefresh = false, navigationCurrent: () => boolean = () => true, requestedChapter?: Chapter, resume?:ProjectResume) {
    if (selecting && !structuralRefresh) return false;
    if (!structuralRefresh && !await allowLeave()) return false;
    if (!navigationCurrent()) return false;
    rememberTabPosition();
    const editRevision = edits;
    const current = generation;
    const request = ++documentRequest;
    status.classList.remove('error');
    status.textContent = `Reading ${path}…`;
    // Keep the current buffer visible until a successful replacement read.
    try {
      const repositoryId = repository!.id;
      let chapter = requestedChapter ?? currentBook?.volumes.flatMap(volume => volume.chapters).find(chapter => chapter.source === path && !chapter.scenes.some(scene => scene.path === path));
      let doc: Document | undefined;
      let assembled: AssembledChapter | null = null;
      if (!chapter) {
        doc = await core.readDocument(repositoryId, path);
        if (doc.generatedCompatibility) {
          // File-browser navigation may precede opening the outline.
          for (const manifest of repository!.manifests) {
            const book = await core.loadManuscript(repositoryId, manifest);
            chapter = book.volumes.flatMap(volume => volume.chapters).find(chapter => chapter.source === path);
            if (chapter) break;
          }
        }
      }
      if (chapter) {
        const references = new Set(drafting.state?.scenes.filter(scene => scene.reference).map(scene => scene.path));
        chapter = {...chapter, scenes: chapter.scenes.filter(scene => !references.has(scene.path))};
        if (!chapter.scenes.length || chapter.scenes.length > 500) throw new Error('Open source scenes individually; this chapter has no bounded source mapping.');
        const sources: Document[] = [];
        let totalChars = 0;
        for (const scene of chapter.scenes) {
          const source = await core.readDocument(repositoryId, scene.path);
          totalChars += source.text.length;
          if (totalChars > 8_000_000) throw new Error('This chapter is too large for an assembled view. Open a source scene instead.');
          sources.push(source);
        }
        const recoveryNotices:{path:string;message:string}[]=[];
        for(const source of sources){try{if(await core.readRecovery(repositoryId,source.path))recoveryNotices.push({path:source.path,message:'A saved recovery draft needs your decision.'});}catch{recoveryNotices.push({path:source.path,message:'Recovery could not be checked.'});}}
        assembled = assembleChapter(chapter, sources);assembled.recoveryNotices=recoveryNotices;
        doc = {path, text: assembled.text, generatedCompatibility: true, contentHash: '', sizeBytes: new TextEncoder().encode(assembled.text).length, frontmatter: null};
      }
      if (!doc) throw new Error('The document could not be read.');
      if (disposed || current !== generation || request !== documentRequest || editRevision !== edits || !navigationCurrent()) return;
      let draft: RecoveryDraft | null = null;
      let recoveryError: {error: unknown} | null = null;
      if (!doc.generatedCompatibility && (/\.(md|markdown)$/i.test(doc.path)||(/\.txt$/i.test(doc.path)&&placedText?.repositoryId===repository?.id&&placedText?.path===doc.path))) {
        try { draft = await core.readRecovery(repositoryId, path); }
        catch (error) { recoveryError = {error}; }
      }
      if (disposed || current !== generation || request !== documentRequest || editRevision !== edits || !navigationCurrent()) return;
      if(resume&&(doc.contentHash!==resume.sourceHash||doc.path!==resume.path||doc.generatedCompatibility||(resume.sceneId&&!drafting.state?.scenes.some(s=>s.id===resume.sceneId&&s.path===doc!.path))))throw Error('The last document changed. Open it from Writing; no saved position was guessed.');
      renderDocument(doc, draft, assembled);
      const position=documentTabs.active()?.position;
      if(!resume&&position&&editor&&!recoveryPending&&!recoveryError&&position.hash===doc.contentHash&&position.anchor>=0&&position.head>=0&&position.anchor<=editor.view.state.doc.length&&position.head<=editor.view.state.doc.length)restorePosition(position);
      if(resume&&editor&&!recoveryPending&&!recoveryError){
        const len=editor.view.state.doc.length;
        if(!Number.isInteger(resume.anchor)||!Number.isInteger(resume.head)||resume.anchor<0||resume.head<0||resume.anchor>len||resume.head>len){resetPreview();throw Error('The last position is invalid. Open a document from Writing.');}
        setDocumentView(resume.readingScrollTop!=null?'reading':'source');
        restorePosition(resume);
      }
      if(!recoveryError&&!recoveryPending)scheduleProjectPosition();
      if (recoveryError) showRecoveryReadFailure(doc, recoveryError.error);
      else if (!recoveryPending) {
        // The path and size are in Document details; a writer does not need them announced on every open.
        status.textContent = assembled?`${assembled.chapter.title} · ${assembled.parts.length} source scenes`:'';
        if (draft) await clearRecovery(draft, repositoryId, documentEpoch);
      }
      if(!recoveryError&&!recoveryPending)void refreshSharing();
      return !recoveryError && !recoveryPending;
    } catch (error) { if (!disposed && current === generation && request === documentRequest && navigationCurrent()) reportError(error); return false; }
  }
  function renderDocument(doc: Document, draft: RecoveryDraft | null = null, assembled: AssembledChapter | null = null) {
    standalone?.detach();
    editorCommands?.destroy();editorCommands=null;documentCommandBar.replaceChildren();documentReader = null; documentView = null;
    chapterEditor?.destroy(); chapterEditor = null;chapterWriter=null;
    questions?.clear();
    selectionAsk?.destroy(); selectionAsk = null; noteHint?.destroy(); noteHint = null;
    draftingQuestions?.clear(); questionButton = null;
    if (!reviewApplying) reviewPanel?.documentChanged(); currentChapter = null;
    if (doc.generatedCompatibility || assembled) writing.clearScene();
    else writing.openScene(repository?.projectKey ?? '', doc.path, doc.text, drafting.state?.scenes.find(scene => scene.path === doc.path)?.id);
    cancelAutosave(); cancelSaveNotice(); composing = false; documentEpoch++; recoveryErrorMessage = null; recovery = draft; recoveryPending = Boolean(draft && draft.text !== doc.text); writePaused = null; writeBaseHash = doc.contentHash;
    editor?.destroy(); editor = null; opened = doc; saveButton = null; dirtyBadge = null; setDirty(false);
    if (!assembled) drafting.updateBuffer(doc.path, doc.text);
    const sceneInfo = drafting.state?.scenes.find(scene => scene.path === doc.path);
    const regularScenes = drafting.state?.scenes.filter(scene => !scene.reference) ?? [];
    const sceneIndex = sceneInfo ? regularScenes.indexOf(sceneInfo) : -1;
    const sourceKind = sceneInfo || currentBook?.volumes.some(volume => volume.chapters.some(chapter => chapter.scenes.some(scene => scene.path === doc.path))) ? 'Source scene' : 'Source file';
    const title = el('h2', assembled?.chapter.title || sceneInfo?.title || basename(doc.path).replace(/\.(?:md|markdown)$/i, ''), 'page-title');
    title.tabIndex = -1;
    const source = el('p', assembled?`${assembled.chapter.title} · ${assembled.parts.length} scenes`:doc.path, 'path');
    const documentRole=el('span',assembled?'Editing chapter':doc.generatedCompatibility?'Reading assembled source':/\.(md|markdown)$/i.test(doc.path)||(/\.txt$/i.test(doc.path)&&placedText?.repositoryId===repository?.id&&placedText?.path===doc.path)?'Editing':'Reading source','document-role');
    const badge = el('p', assembled?'Chapter manuscript · Editable source scenes':doc.generatedCompatibility ? 'Assembled chapter · Revise its source scenes' : 'Source file · Read-only', 'badge');
    const metadata = el('details', '', 'metadata');
    metadata.append(el('summary', 'Document details'), source, el('p', `${doc.sizeBytes.toLocaleString()} bytes · Raw UTF-8 source`), el('pre', doc.frontmatter ?? 'No frontmatter', 'frontmatter'));
    const text = el('pre', doc.text, 'source-text');
    text.tabIndex = 0;
    text.setAttribute('aria-label', 'Read-only raw source');
    // Never interpret manuscript HTML, scripts, links, or embedded instructions.
    const meta = el('div', '', 'page-meta'); meta.append(documentRole, source, badge);
    const page = el('div', '', 'page');
    page.append(el('p', assembled ? 'Assembled chapter' : sceneInfo?.reference ? 'Reference sheet' : sceneIndex >= 0 ? `Scene ${sceneIndex + 1} of ${regularScenes.length}` : sourceKind, 'eyebrow'), title, meta, metadata, text);
    const mountedTab=documentTabs.mount({path:doc.path,title:assembled?.chapter.title || sceneInfo?.title,kind:doc.generatedCompatibility?'assembled':'source',sceneId:sceneInfo?.id,chapter:assembled?structuredClone(assembled.chapter):undefined});
    if(mountedTab)activeDocumentPane.setAttribute('aria-labelledby',mountedTab.id);
    reference.activateWriter();mountActive(page);
    currentChapter = assembled;drafting.refreshSelection();threadScopeOverride=null;threadContext=null;void threadSidebar.refresh();
    if (assembled) renderAssembledChapter(assembled, text);
    else if (doc.generatedCompatibility) text.before(el('p', 'This assembled file has no chapter mapping in the available manifests. Open its source scenes from the file browser to edit.', 'muted'));
    if (!doc.generatedCompatibility && (/\.(md|markdown)$/i.test(doc.path)||(/\.txt$/i.test(doc.path)&&placedText?.repositoryId===repository?.id&&placedText?.path===doc.path))) {
      badge.textContent = /\.txt$/i.test(doc.path)?'Source file · Editable text':`${sourceKind} · Editable Markdown`;
      const toolbar = el('div', '', 'editor-toolbar');
      saveButton = button('Save', () => { void saveCurrent(); }, 'primary'); saveButton.disabled = true;
      dirtyBadge = el('span', 'Saved locally', 'badge'); dirtyBadge.setAttribute('role', 'status');
      const askSelection = button('Ask about selection', () => sourceAction(()=>{ void questions?.open(); }), 'source-only');
      askSelection.setAttribute('aria-haspopup', 'dialog');
      askSelection.title = 'Prepare a question for manual copy/paste into Claude, ChatGPT or another assistant';
      questionButton = button('Heinlein', () => writerAction(()=>openHelp()), 'heinlein-launch');
      questionButton.setAttribute('aria-live', 'polite'); questionButton.setAttribute('aria-controls', 'drafting-questions'); questionButton.setAttribute('aria-expanded', 'false');
      questionButton.title = 'Ask Heinlein (Claude or ChatGPT) while drafting, with only the context you choose';
      const askDrafting = button('Ask Heinlein about selection', () => {void askDraftingSelection();}, 'source-only'); askDrafting.disabled = true;
      askDrafting.setAttribute('aria-keyshortcuts', 'Control+Alt+Enter Meta+Alt+Enter');
      askDrafting.title = 'Capture the selected passage into Ask Heinlein (Cmd/Ctrl+Alt+Enter). Nothing is sent automatically.';
      const split = button('Split scene at cursor', splitAtCursor, 'source-only');
      split.setAttribute('aria-haspopup', 'dialog'); split.setAttribute('aria-keyshortcuts', 'Control+Shift+B Meta+Shift+B Control+Shift+Enter Meta+Shift+Enter');
      split.title = 'Split scene at cursor (Cmd/Ctrl+Shift+B)';
      split.disabled = !drafting.supported||!drafting.state||!!drafting.state.recoveryRequired||!(/\.(md|markdown)$/i.test(doc.path));
      const backToSheets = button('Back to scenes', () => showProject(), 'back-to-sheets');
      const libraryReview = button('Review library scenes…', () => writerAction(reviewLibrary)); libraryReview.disabled = !reviewPanel?.librarySupported || !sceneInfo;
      if (sceneInfo) toolbar.append(backToSheets);
      libraryReviewEntry.disabled=libraryReview.disabled;
      toolbar.append(questionButton, split, saveButton, button('Undo', () => sourceAction(()=>editor?.undo()), 'source-only'), button('Redo', () => sourceAction(()=>editor?.redo()), 'source-only'), button('Find', () => sourceAction(()=>editor?.find()), 'source-only'), dirtyBadge);
      const host = el('div', '', 'markdown-editor');
      host.addEventListener('compositionstart', () => { composing = true; noteEditing(); });
      host.addEventListener('compositionend', () => { composing = false; lastEditAt = Date.now(); scheduleSaveNotice(); });
      host.addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.key === 'Enter') {event.preventDefault(); event.stopPropagation(); void askDraftingSelection(); return;}
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && (event.key === 'Enter' || event.key.toLowerCase() === 'b')) { event.preventDefault(); event.stopPropagation(); if (!event.repeat) splitAtCursor(); }
      }, true);
      const draftingArea = el('div', '', 'drafting-editor-area');
      const editorColumn = el('div', '', 'drafting-editor-column'); editorColumn.append(toolbar, host);
      draftingArea.append(editorColumn); if (draftingQuestions) chatRail.body.append(draftingQuestions.element);
      text.replaceWith(draftingArea);
      let previousText = doc.text;
      questionMarkerSignature = '';
      editor = createEditor(host, doc.text, (raw, origin) => {
        drafting.updateBuffer(doc.path, raw);
        noteEditing();
        writing.changed(previousText, raw, origin); previousText = raw;
        if (origin === 'user' && !root.classList.contains('typing')) root.classList.add('typing');
        edits++;
        if (writePaused === 'discard' && !repositoryDetached) writePaused = null;
        setDirty(raw !== opened?.text);
        scheduleAutosave();
      }, () => { void saveCurrent(); }, kind => writing.typed(kind), message => { status.textContent=message; });
      editor.view.dispatch({effects: StateEffect.appendConfig.of([reviewMarks(),typingChrome.extension])});
      if(core.projectRequest){editor.view.dispatch({effects:StateEffect.appendConfig.of(EditorView.updateListener.of(update=>{if(update.selectionSet)scheduleProjectPosition();}))});editor.view.scrollDOM.addEventListener('scroll',scheduleProjectPosition);}
      createDocumentDetails(metadata, editor);
      editor.view.dispatch({effects: StateEffect.appendConfig.of(EditorView.updateListener.of(update => {if (update.docChanged) questionMarkerSignature = ''; if (update.docChanged || update.selectionSet) draftingQuestions?.stateChanged();}))});
      selectionAsk = createSelectionAskAction(editor.view, {current: draftingSelectionState, fallback: askDrafting, keys: formatKeys('⌘J'), aiReady: aiConnected,
        revise: snapshot => { void askDraftingSelection(snapshot).then(() => draftingQuestions?.setMode('revision')); },
        ask: snapshot => {void askDraftingSelection(snapshot);}, stale: () => {status.textContent = 'The selection changed. Highlight the passage again before asking.';}});
      if (recoveryPending && draft) showRecoveryChoice(doc, draft, host);
      if (/\.(md|markdown)$/i.test(doc.path)) {
        const target = editor.view;
        toolbar.append(button('Add note…', () => addNote(), 'source-only'), ...markStepButtons());
        redPenKeys(target);
        const addressable = Boolean(repository && !standalone?.active && !doc.generatedCompatibility);
        if (addressable) toolbar.append(addressNotesButton(target));
        mountNoteHint(target, {canAddress: addressable, ask: () => askShortcut(), revise: suggestRevisionForSelection});
        target.dispatch({effects: StateEffect.appendConfig.of(keymap.of([{key: 'Mod-Alt-m', run: () => { addNote(); return true; }}, {key: 'Mod-Alt-Shift-m', run: () => { void addressNotes(); return true; }}, {key: 'Mod-Shift-j', run: () => { suggestRevisionForSelection(); return true; }}]))});
        if (core.images && repository && !standalone?.active && !doc.generatedCompatibility) {
          const session=repository.id, writer=editor;
          toolbar.append(button('Insert image…', () => {
            showSourceView();
            const editable=()=>!disposed && editor===writer && repository?.id===session && !repositoryDetached &&
              !recoveryPending && !selecting && !guardPending && !structuralBusy && !proposalBusy && !writePaused && !writer.view.state.readOnly;
            void insertIllustration(root,core,session,doc.path,writer.view,editable,message=>{status.textContent=message;});
          },'source-only'));
        }
        if (core.sceneVersions && core.readSceneVersion && repository && !standalone?.active && !doc.generatedCompatibility) {
          const session = repository.id, writer = editor;
          toolbar.append(button('Scene history…', () => {
            const current = writer.text();
            openSceneHistory({
              root, title: doc.path, current,
              list: () => core.sceneVersions!(session, doc.path),
              read: version => core.readSceneVersion!(session, doc.path, version),
              restore: (from, to, passage) => {
                if (disposed || editor !== writer || repository?.id !== session || repositoryDetached || recoveryPending ||
                    selecting || guardPending || structuralBusy || proposalBusy || writePaused || writer.view.state.readOnly || writer.text() !== current) return false;
                showSourceView();
                writer.restorePassage(from, to, passage);
                return true;
              },
              focus: focusWriterView,
            });
          }));
        }
        const roleInSource = documentRole.textContent;
        mountDocumentView(toolbar, host, target, () => {
          const value = target.state.doc.toString();
          const body = frontmatterEnd(value) ?? 0;
          return {text: value, ranges: [{from: body, to: value.length, path:doc.path}], note: body ? 'Frontmatter is not shown in Reading. See Document details or Source.' : undefined};
        }, mode => { documentRole.textContent = mode === 'reading' ? 'Reading' : roleInSource; });
      }
      updateSaveState();
    }
    renderPill(); updateSaveState();
    title.focus({ preventScroll: true });chatRail.refresh();
  }
  function renderAssembledChapter(assembled: AssembledChapter, text: HTMLElement) {
    const sourceHint = 'Edit this chapter as one manuscript. Changes save to the original scenes; --- breaks retain their scene boundaries.';
    const explanation = el('p', sourceHint, 'muted');
    const toolbar = el('div', '', 'editor-toolbar assembled-toolbar');
    const revise = button('Revise', () => { void reviseSelection(); }, 'primary source-only');
    revise.disabled = true;
    const host = el('div', '', 'markdown-editor assembled-editor');
    const sources = el('details', '', 'chapter-sources'); sources.open = true;
    sources.append(el('summary', 'Source scenes'));
    for (const [index, part] of assembled.parts.entries()) sources.append(button(`Open source scene ${index + 1} · ${basename(part.document.path)}`, () => { void showDocument(part.document.path); }));
    const reviewChapter = button('Review chapter', () => writerAction(() => { void reviewPanel?.reviewChapter(); }), 'primary review-chapter-action');
    reviewChapter.title = 'Runs mechanical, story/clarity, and all saved custom agents, then consolidation. Sends this chapter to your selected AI connection (Claude or ChatGPT) and model.';
    toolbar.append(reviewChapter, button('Heinlein', () => writerAction(()=>openHelp()), 'heinlein-launch'), revise);
    const chapterNote = button('Add note…', () => addNote(), 'source-only');
    text.replaceWith(explanation, toolbar, host, sources);
    writing.openChapter(repository?.projectKey ?? '', assembled.chapter.source, assembled.parts.map(part => part.document));
    const countProjectKey = repository?.projectKey ?? '';
    const writer=assembled.recoveryNotices?.length?null:createChapterWriter(core,repository!.id,assembled, doc => writing.saved(countProjectKey, doc.path, doc.text));
    chapterWriter=writer;
    const reader = createEditor(host, assembled.text, () => {}, () => {void saveCurrent();});
    chapterEditor = reader; reader.setEditable(Boolean(writer));
    if (writer) {
      revise.after(chapterNote, ...markStepButtons(), addressNotesButton(reader.view));
      redPenKeys(reader.view);
      mountNoteHint(reader.view, {canAddress: true, ask: () => askShortcut(), revise: () => { void reviseSelection(); }});
      reader.view.dispatch({effects: StateEffect.appendConfig.of(keymap.of([{key: 'Mod-Alt-m', run: () => { addNote(); return true; }}, {key: 'Mod-Alt-Shift-m', run: () => { void addressNotes(); return true; }}, {key: 'Mod-Shift-j', run: () => { void reviseSelection(); return true; }}]))});
    }
    chapterAddressNotes = async () => {
      if (chapterEditor !== reader || disposed || selecting || repositoryDetached || structuralBusy || proposalBusy) return;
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
    saveButton=button('Save chapter',()=>{void saveCurrent();},'primary');dirtyBadge=el('span','Saved on this Mac','badge');dirtyBadge.setAttribute('role','status');toolbar.append(saveButton,dirtyBadge);
    if(writer)reader.view.dispatch({effects:StateEffect.appendConfig.of(chapterEditExtension(assembled,next=>{
      writer.changed(next);currentChapter=writer.view();writing.changedChapter(currentChapter.parts.map(part => part.document));edits++;noteEditing();setDirty(true);
      const epoch=documentEpoch;void writer.stage().then(()=>{if(active(epoch)&&chapterWriter===writer)setDirty(writer.dirty()||saving);}).catch(error=>{if(active(epoch)){writePaused='error';status.textContent=`Chapter recovery could not be kept: ${String(error)}. Keep this window open and retry Save.`;}});
      draftingQuestions?.stateChanged();scheduleAutosave();
    },message=>{status.textContent=message;}))});
    else for(const issue of assembled.recoveryNotices??[])explanation.after(button(`${issue.message} Open ${issue.path}`,()=>{void showDocument(issue.path);}));
    reader.view.dispatch({effects: StateEffect.appendConfig.of([reviewMarks(),typingChrome.extension])});
    mountDocumentView(toolbar, host, reader.view, () => ({text: reader.text(), ranges: (currentChapter??assembled).parts.map((part,index,parts) => ({from:index?parts[index-1].to:part.from,to:part.to,path:part.document.path}))}), mode => { explanation.textContent = mode === 'reading' ? 'Reading the current chapter. Switch to Source to edit its scenes together.' : sourceHint; });
    reader.view.contentDOM.setAttribute('aria-label', 'Chapter manuscript');
    reader.view.contentDOM.setAttribute('aria-readonly', String(!writer));
    reader.view.contentDOM.tabIndex = 0;
    reader.view.dispatch({effects: StateEffect.appendConfig.of(EditorView.updateListener.of(update => {
      if (update.selectionSet) revise.disabled = update.state.selection.ranges.length !== 1 || update.state.selection.main.empty;
    }))});
    host.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.altKey && event.key === 'Enter') {event.preventDefault(); void reviseSelection();}
    });
    async function reviseSelection() {
      if (refuseReferenceAction() || refuseReadingAction() || chapterEditor !== reader || disposed || selecting || repositoryDetached || structuralBusy || proposalBusy) return;
      if(dirty){status.textContent='Save the chapter before requesting a source-passage revision.';return;}
      const range = reader.view.state.selection.main;
      const current = () => !disposed && chapterEditor === reader && reader.view.state.selection.ranges.length === 1 && reader.view.state.selection.main.from === range.from && reader.view.state.selection.main.to === range.to;
      try {
        if (!current()) return;
        const target = chapterSelection(currentChapter??assembled, range.from, range.to);
        if (!await showDocument(target.document.path, false, current)) return;
        // Never replace intervening edits, or guess at repeated passages.
        if (!editor || opened?.path !== target.document.path || opened.contentHash !== target.document.contentHash || editor.text() !== target.document.text || recoveryPending) {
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
    recoveryPending = true;
    editor!.setEditable(false); updateSaveState();
    const notice = el('section', '', 'recovery-notice');
    notice.setAttribute('aria-label', 'Recovery unavailable');
    notice.append(el('h3', 'Recovery could not be checked'), el('p', 'The current file is shown read-only. Editing and autosave are paused so an unknown recovery draft cannot be replaced.'), button('Retry recovery', () => { void showDocument(doc.path); }));
    preview.querySelector('.markdown-editor')!.before(notice);
    status.textContent = `Recovery could not be read: ${String(error)}. The file on disk has not been changed.`;
    status.classList.add('error');
  }
  function showRecoveryChoice(doc: Document, draft: RecoveryDraft, host: HTMLElement) {
    const epoch = documentEpoch;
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
      recoveryPending = false; writeBaseHash = draft.baseHash;
      writePaused = differs ? 'conflict' : null;
      editor!.setEditable(true); notice.remove();
      editor!.replaceText(draft.text, 'recovery');
      status.textContent = differs ? 'Recovered text restored. The disk version changed; manuscript autosave is paused. Both versions remain available until you resolve the conflict.' : 'Recovered text restored to the editor.';
      status.classList.toggle('error', differs);
      editor!.view.focus();
    }, 'primary'), button('Discard recovery', () => {
      notice.querySelectorAll('button').forEach(control => { control.disabled = true; });
      void core.discardRecovery(repository!.id, doc.path, draft.id).then(() => {
        if (!active(epoch)) return;
        recovery = null; recoveryPending = false; editor!.setEditable(true); notice.remove(); updateSaveState();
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
    if (structuralBusy) return;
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
    currentBook = book;threadScopeOverride=null;void threadSidebar.refresh();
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
      if (disposed || structuralBusy || selecting || !repository) return;
      void drafting.importExternal(selection);
    }).then(unlisten => { if (disposed) unlisten(); else dropUnlisten = unlisten; }).catch(reportError);
    if (core.onDraftingImportError) void core.onDraftingImportError(message => { if (!disposed) { status.textContent = `Native import failed: ${message}`; status.classList.add('error'); } }).then(unlisten => { if (disposed) unlisten(); else dropErrorUnlisten = unlisten; }).catch(reportError);
    if(core.onQuitRefused)void core.onQuitRefused(message=>{root.inert=false;quitInProgress=false;status.textContent=message;}).then(unlisten=>{if(disposed)unlisten();else quitRefusedUnlisten=unlisten;}).catch(reportError);
    if(core.onCheckForUpdates)void core.onCheckForUpdates(()=>{if(!disposed)void updates.checkNow().catch(reportError);}).then(unlisten=>{if(disposed)unlisten();else checkUpdatesUnlisten=unlisten;}).catch(reportError);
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
    destroy: () => { wordCounts?.destroy();typingChrome.destroy();unbindPreferences();headerMedia?.removeEventListener?.('change',refreshHeaderLayout);appCommands?.destroy();fullScreenControl?.destroy();writingChrome?.destroy();editorCommands?.destroy();navigation.destroy();markdownExport.destroy();bookPublish.destroy();reference.clear();documentTabs.destroy();if(projectPositionTimer)clearTimeout(projectPositionTimer);projectLibrary.destroy();chatRail.destroy();threadSidebar.destroy();mcpAccess.destroy();pillMenus.forEach(menu => menu.destroy());busyObserver.disconnect();repositoryHome.destroy(); standalone?.destroy(); updates.destroy(); github.destroy(); firstStory.destroy(); themeBuilder.destroy(); reviewPanel?.destroy(); chapterEditor?.destroy(); manuscriptSearch.close(); questions?.destroy(); selectionAsk?.destroy(); noteHint?.destroy(); draftingQuestions?.destroy(); proposals.destroy(); drafting.destroy(); dropUnlisten?.(); dropErrorUnlisten?.(); writing.destroy(); disposed = true; cancelAutosave(); cancelSaveNotice(); composing = false; documentEpoch++; editor?.destroy(); closeUnlisten?.(); quitRefusedUnlisten?.(); checkUpdatesUnlisten?.(); root.inert=false; window.removeEventListener('beforeunload', unload); if (zoomKeyHandler) document.removeEventListener('keydown', zoomKeyHandler, true); document.removeEventListener('mousemove', wake); document.removeEventListener('keydown', wakeFromKeys, true); statusQuiet.disconnect(); noticeResize?.disconnect(); if (statusTimer) clearTimeout(statusTimer); palette.close(); helpLayer?.remove(); root.classList.remove('studio', 'typing'); }
  };
}
