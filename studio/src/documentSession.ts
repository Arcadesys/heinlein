import type {LocalCore, Document, RecoveryDraft, RepositorySession} from './localCore';
import type {createEditor} from './editor';
import type {createChapterWriter} from './chapterEditing';
import type {AssembledChapter} from './assembledChapter';
import type {createStandaloneDrafts} from './standaloneDrafts';
import {button, el} from './studioControls';

export interface SessionHost {
  root: HTMLElement;
  status: HTMLElement;
  disposed: boolean;
  selecting: boolean;
  repositoryDetached: boolean;
  structuralBusy: boolean;
  proposalBusy: boolean;
  dirty: boolean;
  edits: number;
  editor: ReturnType<typeof createEditor> | null;
  chapterWriter: ReturnType<typeof createChapterWriter> | null;
  standalone: ReturnType<typeof createStandaloneDrafts> | null;
  repository: RepositorySession | null;
  opened: Document | null;
  currentChapter: AssembledChapter | null;
  updateSaveState(): void;
  setDirty(value: boolean): void;
  cancelSaveNotice(): void;
  queueSaveNotice(path: string, epoch: number): void;
  saved(doc: Document): void;
  refreshSharing(): Promise<void>;
  reportError(error: unknown): void;
  reportDetachedRepository(): void;
}

export const AUTOSAVE_DELAY_MS = 600;
export const AUTOSAVE_MAX_WAIT_MS = 5000;
/** A save that takes longer than this says so, because the scene the author chose has not opened yet. */
export const LEAVE_NOTICE_MS = 400;
const LEAVE_SAVING = 'Saving your words, then moving on…';

/** One active buffer. Every asynchronous write checks its epoch before updating the UI. */
export function createDocumentSession(core: LocalCore, host: SessionHost) {
  const {root, updateSaveState, setDirty, cancelSaveNotice, queueSaveNotice, refreshSharing, reportError, reportDetachedRepository} = host;
  let saving = false;
  let documentEpoch = 0;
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
  let chapterWrite: Promise<boolean> | null = null;
  let guardPending: Promise<boolean> | null = null;
  let leaving: Promise<boolean> | null = null;
  let leavingEdits = 0;
  function cancelAutosave() {
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    if (maxWaitTimer !== null) clearTimeout(maxWaitTimer);
    autosaveTimer = null; maxWaitTimer = null;
  }
  function scheduleAutosave() {
    if (host.disposed || host.structuralBusy || host.selecting || host.repositoryDetached || recoveryPending || guardPending || (!host.editor&&!host.chapterWriter)) { cancelAutosave(); return; }
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    const flush = () => { cancelAutosave(); void persistCurrent(false); };
    autosaveTimer = setTimeout(flush, AUTOSAVE_DELAY_MS);
    // Continuous typing must not postpone the first durable snapshot forever.
    // While a save is pending this timer stages only, without a concurrent save.
    if (maxWaitTimer === null) maxWaitTimer = setTimeout(flush, AUTOSAVE_MAX_WAIT_MS);
  }
  function active(epoch: number) { return !host.disposed && epoch === documentEpoch; }
  // Recovery writes are ordered separately, so typing during a slow manuscript
  // save can still become durable without allowing concurrent manuscript saves.
  function stageCurrent() {
    const snapshot = {epoch: documentEpoch, repositoryId: host.repository!.id, path: host.opened!.path, baseHash: writeBaseHash, text: host.editor!.text()};
    staging++;
    const task = stageQueue.then(async () => {
      if (!active(snapshot.epoch)) return null;
      const draft = await core.stageRecovery(snapshot.repositoryId, snapshot.path, snapshot.baseHash, snapshot.text);
      if (!active(snapshot.epoch)) return null;
      recovery = draft;
      if (draft.text === host.editor?.text()) recoveryErrorMessage = null;
      return {snapshot, draft};
    });
    stageQueue = task.catch(() => {}).finally(() => { staging--; });
    return task;
  }
  function recoveryFailure(error: unknown) {
    writePaused = 'error'; updateSaveState();
    recoveryErrorMessage = `Recovery could not be saved: ${String(error)}. Your edits remain in this window; keep it open and retry Save. The manuscript was not written for this snapshot.`;
    host.status.textContent = recoveryErrorMessage;
    host.status.classList.add('error');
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
      host.status.textContent = `Manuscript saved locally, but recovery cleanup failed: ${String(error)}. The saved file is safe; a recovery copy remains.`;
      host.status.classList.add('error');
      return false;
    }
  }
  function stageChapterEdit() {
    const writer = host.chapterWriter;
    if (!writer || host.disposed) return;
    const epoch = documentEpoch;
    setDirty(true);
    void writer.stage().then(() => {
      if (active(epoch) && host.chapterWriter === writer) setDirty(writer.dirty() || saving);
    }).catch(error => {
      if (!active(epoch) || host.chapterWriter !== writer) return;
      writePaused = 'error';
      cancelAutosave();
      host.status.textContent = `Chapter recovery could not be kept: ${String(error)}. Keep this window open and retry Save.`;
      updateSaveState();
    });
    scheduleAutosave();
  }

  function persistChapter(): Promise<boolean> {
    const task = writeChapter();
    chapterWrite = task;
    void task.finally(() => { if (chapterWrite === task) chapterWrite = null; });
    return task;
  }
  async function writeChapter(): Promise<boolean> {
    const writer = host.chapterWriter;
    const epoch = documentEpoch;
    if (!writer || !host.repository || host.repositoryDetached || host.disposed || saving) return false;
    saving = true;
    updateSaveState();
    try {
      const clean = await writer.save();
      if (!active(epoch) || host.chapterWriter !== writer) return false;
      host.currentChapter = writer.view();
      if (host.opened) host.opened = {...host.opened, text: host.currentChapter.text};
      writePaused = null;
      setDirty(!clean);
      host.status.textContent = clean ? 'Chapter saved to its source scenes on this Mac.'
        : 'Earlier chapter edits saved. Newer edits are still being kept.';
      return clean;
    } catch (error) {
      if (active(epoch)) {
        writePaused = 'error';
        host.status.textContent = `Chapter save paused: ${String(error)}. Your chapter buffer and staged scene drafts are retained.`;
        host.status.classList.add('error');
      }
      return false;
    } finally {
      if (active(epoch)) {
        saving = false;
        updateSaveState();
        if (host.dirty && !writePaused) scheduleAutosave();
      }
    }
  }

  async function persistCurrent(manual: boolean): Promise<boolean> {
    if (host.chapterWriter) {
      if (manual || !writePaused) return persistChapter();
      try { await host.chapterWriter.stage(); } catch (error) { reportError(error); }
      return false;
    }
    if (host.standalone?.active) return host.standalone.flush();
    if (host.repositoryDetached) { reportDetachedRepository(); return false; }
    if (host.disposed || host.proposalBusy || host.selecting || !host.opened || !host.editor || !host.repository || recoveryPending) return false;
    if (writeInFlight) {
      if (manual) {
        const epoch = documentEpoch;
        await writeInFlight;
        if (!active(epoch)) return false;
        return host.dirty ? persistCurrent(true) : true;
      }
      try { await stageCurrent(); } catch (error) { if (!host.disposed) recoveryFailure(error); }
      return false;
    }
    if (!host.dirty && !recovery) return true;
    const epoch = documentEpoch;
    saving = true; updateSaveState();
    let failed = false;
    const task = (async () => {
      let staged: Awaited<ReturnType<typeof stageCurrent>>;
      try { staged = await stageCurrent(); }
      catch (error) { if (active(epoch)) recoveryFailure(error); failed = true; return false; }
      if (!staged || !active(epoch)) return false;
      const {snapshot, draft} = staged;
      if (!host.dirty && snapshot.text === host.opened!.text) {
        await clearRecovery(draft, snapshot.repositoryId, epoch);
        return true;
      }
      if (writePaused && !manual) return false;
      if (manual) writePaused = null;
      cancelSaveNotice();
      host.status.classList.remove('error');
      if (manual) host.status.textContent = `Saving ${snapshot.path}…`;
      let saved: Document;
      try {
        saved = await core.saveDocument(snapshot.repositoryId, snapshot.path, snapshot.baseHash, snapshot.text);
      } catch (error) {
        failed = true;
        if (active(epoch)) {
          writePaused = /conflict|changed/i.test(String(error)) ? 'conflict' : 'error';
          host.status.textContent = `Save failed: ${String(error)}. ${recoveryErrorMessage ?? 'A draft is kept in local recovery.'} Automatic manuscript saves are paused; compare the file on disk before retrying a conflict.`;
          host.status.classList.add('error');
        }
        return false;
      }
      if (!active(epoch)) return false;
      host.opened = saved; writeBaseHash = saved.contentHash; host.saved(saved);
      host.editor!.markSaved(saved.text);
      setDirty(host.editor!.text() !== saved.text);
      const cleaned = await clearRecovery(draft, snapshot.repositoryId, epoch);
      if (!active(epoch)) return false;
      if (host.dirty && recoveryErrorMessage) { host.status.textContent = recoveryErrorMessage; host.status.classList.add('error'); }
      else if (cleaned) {
        if (host.dirty) host.status.textContent = 'Saved the submitted revision. Newer edits are still unsaved.';
        else {
          if (host.status.textContent === `Saving ${snapshot.path}…`) host.status.textContent = '';
          queueSaveNotice(saved.path, epoch);
        }
      }
      return !host.dirty;
    })();
    writeInFlight = task;
    try { return await task; }
    finally {
      if (writeInFlight === task) writeInFlight = null;
      if (active(epoch)) {
        saving = false; updateSaveState();
        if(!host.dirty&&!failed)void refreshSharing();
        if (host.dirty && !failed && !writePaused) scheduleAutosave();
      }
    }
  }
  async function saveCurrent(): Promise<boolean> {
    cancelAutosave();
    return persistCurrent(true);
  }
  async function discardCurrent(): Promise<boolean> {
    cancelAutosave();
    if (host.chapterWriter) {
      writePaused = 'discard';
      try { await host.chapterWriter.discard(); return true; }
      catch (error) { reportError(error); return false; }
    }
    const epoch = documentEpoch;
    const revision = host.edits;
    // If the subsequent read/picker fails, keep the visible buffer and do not
    // unexpectedly autosave text the author just asked to discard.
    writePaused = 'discard';
    await stageQueue;
    if (!active(epoch) || revision !== host.edits) return false;
    try {
      if (recovery && !host.repositoryDetached) await core.discardRecovery(host.repository!.id, host.opened!.path, recovery.id);
      if (!active(epoch) || revision !== host.edits) return false;
      recovery = null;
      return true;
    } catch (error) {
      host.status.textContent = `Recovery could not be discarded: ${String(error)}. Your edits remain here.`;
      host.status.classList.add('error');
      return false;
    }
  }
  /**
   * Moving to another scene in the same project. Quitting, changing project and starting a draft still ask,
   * through allowLeave.
   */
  function allowSwitch(): Promise<boolean> {
    if (host.disposed || host.structuralBusy || host.standalone?.active) return allowLeave();
    if (guardPending) return Promise.resolve(false);
    // Scenes save themselves while the author writes, so moving on only has to finish that save. It asks
    // a question when the words could not be saved: a conflict, a failed write, or an unresolved recovery.
    // A second choice made during the save is the newer intent, with the words as they are now.
    leavingEdits = host.edits;
    leaving ??= settle().finally(() => { leaving = null; });
    return leaving;
  }
  async function settle(): Promise<boolean> {
    const epoch = documentEpoch;
    const slow = setTimeout(() => { if (active(epoch) && !host.status.classList.contains('error')) host.status.textContent = LEAVE_SAVING; }, LEAVE_NOTICE_MS);
    try {
      await (writeInFlight ?? chapterWrite)?.catch(() => false);
      await stageQueue;
      if (!active(epoch)) return false;
      if (host.dirty && !writePaused && !recoveryPending) {
        cancelAutosave();
        await persistCurrent(false);
        if (!active(epoch)) return false;
      }
      // Writing went on during the save, so the author is still here. Those words save as usual.
      // A failed save has already said so, and a question would land in the middle of a sentence.
      if (host.edits !== leavingEdits) {
        if (!writePaused && !recoveryPending) host.status.textContent = 'You kept writing, so this scene stayed open.';
        return false;
      }
    } finally {
      clearTimeout(slow);
      if (active(epoch) && host.status.textContent === LEAVE_SAVING) host.status.textContent = '';
    }
    return allowLeave();
  }
  function allowLeave(): Promise<boolean> {
    if (host.disposed) return Promise.resolve(false);
    if (host.structuralBusy) { host.status.textContent = 'Finish the current manuscript change before leaving.'; return Promise.resolve(false); }
    if(host.standalone?.active) return host.standalone.flush();
    if (saving || staging) { host.status.textContent = 'Wait for the current local save to finish; your editor is still available.'; return Promise.resolve(false); }
    if (!host.dirty && host.chapterWriter) {
      return host.chapterWriter.stage().then(() => true).catch(error => { reportError(error); return false; });
    }
    if (!host.dirty) return recovery && !recoveryPending ? persistCurrent(false) : Promise.resolve(true);
    if (guardPending) return Promise.resolve(false);
    cancelAutosave();
    const prompt = el('dialog', '', 'appearance-dialog');
    prompt.setAttribute('aria-label', 'Unsaved changes');
    prompt.append(el('h2', 'Keep your changes?'), el('p', host.currentChapter?'This chapter has unsaved changes. Save them to their source scenes before leaving, or discard their recovery drafts.':'This scene has unsaved changes. Save them before leaving, or discard them and their recovery copy.'));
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

  function reset(doc?: Document, draft: RecoveryDraft | null = null) {
    cancelAutosave();
    cancelSaveNotice();
    documentEpoch++;
    recoveryErrorMessage = null;
    recovery = draft;
    recoveryPending = Boolean(draft && draft.text !== doc?.text);
    writePaused = null;
    writeBaseHash = doc?.contentHash ?? '';
  }

  return {
    active, allowLeave, allowSwitch, stageChapterEdit, cancelAutosave, scheduleAutosave, clearRecovery, saveCurrent, persistCurrent, reset,
    pause(reason: 'conflict' | 'error') { writePaused = reason; updateSaveState(); },
    resumeAfterEdit() { if (writePaused === 'discard' && !host.repositoryDetached) writePaused = null; },
    requireRecovery() { recoveryPending = true; },
    restore(draft: RecoveryDraft, differs: boolean) {
      recoveryPending = false;
      writeBaseHash = draft.baseHash;
      writePaused = differs ? 'conflict' : null;
    },
    dismissRecovery() { recovery = null; recoveryPending = false; },
    get saving() { return saving; },
    get documentEpoch() { return documentEpoch; },
    get recovery() { return recovery; },
    get recoveryPending() { return recoveryPending; },
    get recoveryErrorMessage() { return recoveryErrorMessage; },
    get writePaused() { return writePaused; },
    get stageQueue() { return stageQueue; },
    get staging() { return staging; },
    get writeInFlight() { return writeInFlight; },
    get guardPending() { return guardPending; },
  };
}
