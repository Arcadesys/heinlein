import type {Document, LocalCore, RepositorySession} from './localCore';
import type {Project, ProjectResume} from './projects';
import type {createStandaloneDrafts} from './standaloneDrafts';
import type {createDocumentSession} from './documentSession';
import type {createEditor} from './editor';

interface ProjectHost {
  readonly repository: RepositorySession | null;
  readonly opened: Document | null;
  readonly editor: ReturnType<typeof createEditor> | null;
  readonly standalone: ReturnType<typeof createStandaloneDrafts> | null;
  readonly dirty: boolean;
  readonly edits: number;
  readonly disposed: boolean;
  readonly selecting: boolean;
  readonly repositoryDetached: boolean;
  readonly generation: number;
  readonly dirtySync: Promise<void>;
  readonly initialHistory: Promise<void>;
  docSession: ReturnType<typeof createDocumentSession>;
  status: HTMLElement;
  busy(): boolean;
  sceneId(path: string): string | null;
  readerScrollTop(): number;
  writerScrollTop(): number;
  readingActive(): boolean;
  reportError(error: unknown): void;
  reportDetachedRepository(): void;
  detach(): void;
  begin(): () => void;
  load(selected: RepositorySession, generation: number): Promise<boolean>;
  resume(position: ProjectResume, current: () => boolean): Promise<boolean>;
  focus(position: ProjectResume): void;
  recover(selected: RepositorySession): void;
  /** The last project is open again, just as it was left. */
  returned(): void;
}

export function createProjectLifecycle(core: LocalCore, host: ProjectHost) {
  const {docSession, status, sceneId, readerScrollTop, writerScrollTop, readingActive, reportError} = host;
  const {saveCurrent, allowLeave} = docSession;
  let projectResumeQueue: Promise<void> = Promise.resolve();
  let projectPositionTimer: ReturnType<typeof setTimeout> | null = null;
  let initialSessionStarted = false,
    projectSelectionIntent = 0,
    preparing = false;
  function cancelPosition() {
    if (projectPositionTimer !== null) clearTimeout(projectPositionTimer);
    projectPositionTimer = null;
  }
  async function rememberProjectPosition(): Promise<void> {
    if (
      !core.projectRequest ||
      host.standalone?.active ||
      !host.repository?.projectId ||
      !host.opened ||
      !host.editor ||
      host.opened.generatedCompatibility
    )
      return;
    if (
      host.dirty ||
      docSession.saving ||
      docSession.recoveryPending ||
      docSession.recoveryErrorMessage ||
      host.repositoryDetached
    )
      throw Error('Keep the current writing locally and resolve recovery before switching projects.');
    const session = host.repository,
      epoch = docSession.documentEpoch,
      revision = host.edits,
      doc = host.opened,
      range = host.editor.view.state.selection.main;
    const hint: ProjectResume = {
      path: doc.path,
      sourceHash: doc.contentHash,
      sceneId: sceneId(doc.path),
      anchor: range.anchor,
      head: range.head,
      scrollTop: Math.max(0, Math.round(writerScrollTop())),
      ...(readingActive() ? {readingScrollTop: Math.max(0, Math.round(readerScrollTop()))} : {}),
    };
    const task = projectResumeQueue.then(async () => {
      if (
        host.disposed ||
        host.repository?.id !== session.id ||
        docSession.documentEpoch !== epoch ||
        host.edits !== revision ||
        host.dirty
      )
        throw Error('Writing changed while remembering its position. Keep it locally and try again.');
      const p = (await core.projectRequest!({
        action: 'saveResume',
        repositoryId: session.id,
        projectId: session.projectId!,
        revision: session.projectRevision!,
        resume: hint,
      })) as Project;
      if (!host.disposed && host.repository === session) {
        session.projectRevision = p.revision;
        session.name = p.name;
      }
    });
    projectResumeQueue = task.catch(() => {});
    await task;
  }
  // A detached buffer blocks quitting and project switches, but not reselecting a repository: that is how it is reattached.
  function projectWritingBlocksLeave(detachedBlocks = true): boolean {
    return (
      !!host.editor &&
      !host.standalone?.active &&
      !host.opened?.generatedCompatibility &&
      !!(
        docSession.saving ||
        docSession.staging ||
        docSession.recoveryPending ||
        docSession.recoveryErrorMessage ||
        (detachedBlocks && host.repositoryDetached)
      )
    );
  }
  async function rememberProjectPositionAfterLeave(detachedBlocks = true): Promise<boolean> {
    const revision = host.edits,
      wasDirty = host.dirty,
      session = host.repository?.id,
      epoch = docSession.documentEpoch,
      draftText = host.standalone?.active ? host.standalone.text : null;
    try {
      if (!(host.dirty && docSession.writePaused === 'discard')) await rememberProjectPosition();
    } catch (error) {
      // A position hint is not a writing save. Clean external changes may make
      // it unavailable; native activation validates any retained hint afresh.
      if (host.dirty || projectWritingBlocksLeave(detachedBlocks)) {
        reportError(error);
        return false;
      }
    }
    return (
      !host.disposed &&
      !projectWritingBlocksLeave(detachedBlocks) &&
      docSession.documentEpoch === epoch &&
      host.edits === revision &&
      host.repository?.id === session &&
      host.dirty === wasDirty &&
      (draftText === null || host.standalone?.text === draftText)
    );
  }
  function scheduleProjectPosition() {
    cancelPosition();
    projectPositionTimer = setTimeout(() => {
      projectPositionTimer = null;
      if (!preparing && !host.disposed && !host.dirty && !docSession.saving && !host.selecting && !host.standalone?.active)
        void rememberProjectPosition().catch(() => {});
    }, 600);
  }
  async function startInitialSession() {
    if (initialSessionStarted) return;
    initialSessionStarted = true;
    if (projectSelectionIntent) return;
    const epoch = docSession.documentEpoch,
      current = host.generation,
      revision = host.edits,
      intent = projectSelectionIntent;
    const unchanged = () =>
      !host.disposed &&
      !host.repository &&
      !host.selecting &&
      !host.standalone?.active &&
      epoch === docSession.documentEpoch &&
      current === host.generation &&
      revision === host.edits &&
      intent === projectSelectionIntent;
    let failure: unknown = null;
    // Both requests use the native project inventory lock; serialize startup
    // discovery so a history refresh cannot make restoration report "busy".
    await host.initialHistory;
    if (!unchanged()) return;
    if (core.available() && core.projectRequest) {
      try {
        const last = (await core.projectRequest({action: 'lastOpened'})) as {id: string} | null;
        if (!unchanged()) return;
        if (last) {
          if (await switchProject(last.id)) {
            if (!host.disposed && projectSelectionIntent === intent + 1) host.returned();
          } else if (
            !host.disposed &&
            !host.repository &&
            !host.standalone?.active &&
            !host.selecting &&
            projectSelectionIntent === intent + 1
          ) {
            const message = status.textContent;
            if (host.standalone?.supported) await host.standalone.start();
            if (!host.disposed) {
              status.textContent = `Could not reopen the last project. ${message ?? ''} Choose Projects to open another.`;
              status.classList.add('error');
            }
          }
          return;
        }
      } catch (error) {
        failure = error;
      }
    }
    if (!unchanged()) return;
    if (host.standalone?.supported) await host.standalone.start();
    if (failure && !host.disposed) reportError(failure);
  }
  async function switchProject(id: string): Promise<boolean> {
    if (!core.projectRequest) return false;
    let activatedId: string | undefined;
    await transition(async () => {
      const source = host.repository?.id,
        revision = host.edits,
        epoch = docSession.documentEpoch,
        draftText = host.standalone?.active ? host.standalone.text : null;
      const plan = (await core.projectRequest!({action: 'previewOpen', id})) as {id: string};
      await host.dirtySync;
      if (
        host.disposed ||
        source !== host.repository?.id ||
        revision !== host.edits ||
        epoch !== docSession.documentEpoch ||
        host.dirty ||
        (draftText !== null && host.standalone?.text !== draftText)
      ) {
        await core.projectRequest!({action: 'cancel', previewId: plan.id});
        return null;
      }
      const activated = (await core.projectRequest!({action: 'activate', previewId: plan.id})) as RepositorySession;
      activatedId = activated.id;
      return activated;
    }, true);
    return activatedId !== undefined && host.repository?.id === activatedId && !host.repositoryDetached;
  }

  async function prepareSwitch() {
    const source = host.repository;
    await host.dirtySync;
    if (docSession.writeInFlight) await docSession.writeInFlight;
    await docSession.stageQueue;
    if (host.disposed || source !== host.repository || host.selecting || host.busy()) return false;
    return !host.dirty || (await saveCurrent());
  }

  async function openLocal(name?: string) {
    const before = host.repository?.id;
    let creationError: unknown;
    await transition(async () => {
      if (name === undefined) return core.pickRepository();
      try {
        return core.createLocalProject
          ? await core.createLocalProject(name)
          : ((await core.projectRequest!({action: 'create', name})) as RepositorySession | null);
      } catch (error) {
        creationError = error;
        throw error;
      }
    }, true);
    if (creationError) throw creationError;
    return !!host.repository && host.repository.id !== before && !host.repositoryDetached;
  }

  async function transition(select: () => Promise<RepositorySession | null>, saveBeforeSwitch: boolean) {
    if (host.disposed || host.selecting || preparing || host.busy()) return;
    projectSelectionIntent++;
    // Reserve the transition before either guard yields. A second picker could
    // otherwise change the native root while the first still owns the editor.
    preparing = true;
    cancelPosition();
    try {
      if (saveBeforeSwitch && !(await prepareSwitch())) return;
      if (!(await allowLeave()) || !(await rememberProjectPositionAfterLeave(false)) || host.busy()) return;
    } finally {
      preparing = false;
    }
    const revision = host.edits;
    const unlock = host.begin();
    const generation = host.generation;
    const current = () => !host.disposed && generation === host.generation;
    let resumed: ProjectResume | null = null;
    let recovery: RepositorySession | null = null;
    try {
      const selected = await select();
      if (!current()) return;
      if (!selected) {
        if (host.repositoryDetached) host.reportDetachedRepository();
        else status.textContent = host.repository ? `${host.repository.name} · Local drafting` : 'Opening canceled.';
        return;
      }
      // Native activation may already have changed roots. Never save a late
      // editor event into the newly selected project.
      if (revision !== host.edits) {
        host.detach();
        return;
      }
      const loaded = await host.load(selected, generation);
      if (!current()) return;
      if (selected.resume && (await host.resume(selected.resume, current))) resumed = selected.resume;
      if (loaded) recovery = selected;
    } catch (error) {
      if (current()) {
        if (host.repositoryDetached) host.reportDetachedRepository();
        else reportError(error);
      }
    } finally {
      if (current()) {
        unlock();
        if (resumed) host.focus(resumed);
        if (recovery && host.repository === recovery && !host.repositoryDetached) host.recover(recovery);
      }
    }
  }
  return {
    switchProject,
    selectRepository: (select: () => Promise<RepositorySession | null>) => transition(select, false),
    openLocal,
    startInitialSession,
    projectWritingBlocksLeave,
    rememberProjectPositionAfterLeave,
    scheduleProjectPosition,
    cancelPosition,
  };
}
