import type {createDocumentSession, SessionHost} from './documentSession';

type Operation = 'proposal' | 'structure' | 'organization';
type Action = () => Promise<void>;

interface OperationHooks {
  dirtySync(): Promise<void>;
  refuseReferenceAction(): boolean;
  lock(kind: Exclude<Operation, 'organization'>, standalone: boolean): () => void;
}

/** One active operation owns the writer until its native change and refresh both finish. */
export function createManuscriptOperations(
  host: SessionHost,
  session: ReturnType<typeof createDocumentSession>,
  hooks: OperationHooks,
) {
  let active: {kind: Operation; revision: number} | null = null;

  function stop(message: string) {
    host.status.textContent = message;
    host.status.classList.add('error');
    return message;
  }

  function verifyStructuralBuffer() {
    if (host.dirty || session.recovery || session.recoveryPending || host.edits !== active?.revision) {
      session.pause('conflict');
      throw new Error(
        'The editor changed during the manuscript change. Newer text is preserved; compare the source before saving',
      );
    }
  }

  function verifyProposalBuffer() {
    if (host.dirty || host.edits !== active?.revision || session.recoveryPending || session.recovery) {
      session.pause('conflict');
      throw new Error(
        'The disk may have changed; newer editor text was preserved. Compare it with the source before saving',
      );
    }
  }

  async function run(kind: Operation, action: Action) {
    const standalone = kind === 'proposal' && !!host.standalone?.active;
    active = {kind, revision: host.edits};
    let unlock: (() => void) | undefined;
    try {
      // Organizing the library leaves a dirty editor mounted and editable.
      if (kind !== 'organization') {
        session.cancelAutosave();
        unlock = hooks.lock(kind, standalone);
      }
      await action();
    } catch (error) {
      if (host.disposed) return;
      if (standalone) host.reportError(error);
      else {
        const label =
          kind === 'proposal' ? 'Proposal review' : kind === 'structure' ? 'Manuscript change' : 'Library change';
        stop(`${label} stopped: ${String(error)}`);
      }
    } finally {
      active = null;
      if (!host.disposed) {
        unlock?.();
        if (kind !== 'organization') host.setDirty(host.dirty);
        if (host.dirty && !session.writePaused) session.scheduleAutosave();
      }
    }
  }

  async function runProposal(action: Action): Promise<string | void> {
    if (hooks.refuseReferenceAction()) return 'Open the scene itself to accept this revision.';
    if (host.standalone?.active) {
      if (host.disposed || active || host.selecting) return 'Finish the current draft operation first.';
      const problem = host.standalone.reviewProblem();
      if (problem) return problem;
      const target = host.standalone.reviewTarget;
      if (!target) return 'Open Heinlein for this draft first.';
      return run('proposal', async () => {
        await hooks.dirtySync();
        if (host.disposed) return;
        if (
          host.dirty ||
          host.edits !== active?.revision ||
          host.standalone?.reviewTarget?.repositoryId !== target.repositoryId
        )
          throw Error('The draft changed while preparing the revision.');
        await action();
      });
    }
    if (host.disposed || !host.repository) return;
    if (active || host.selecting)
      return 'Another Studio operation is still running. Wait for it to finish, then accept again.';
    if (host.repositoryDetached) {
      host.reportDetachedRepository();
      return 'The project folder is not available. Reopen it, then accept again.';
    }
    const saving = session.saving || session.writeInFlight || session.staging;
    if (
      host.dirty ||
      saving ||
      session.recovery ||
      session.recoveryPending ||
      session.guardPending ||
      session.writePaused
    ) {
      const why = host.dirty
        ? 'the scene has unsaved edits'
        : saving
          ? 'a save is in progress'
          : session.writePaused
            ? `saving is paused (${session.writePaused})`
            : 'local recovery needs a decision';
      return stop(
        `Save your scene and resolve local recovery before reviewing a proposal: ${why}. Your current editor and recovery are preserved.`,
      );
    }
    await run('proposal', async () => {
      await hooks.dirtySync();
      await session.stageQueue;
      if (host.disposed) return;
      if (
        host.dirty ||
        session.recovery ||
        session.recoveryPending ||
        session.saving ||
        host.edits !== active?.revision
      )
        throw new Error('The editor changed while preparing review; save it and review again');
      await action();
    });
  }

  async function runStructural(action: Action) {
    if (host.disposed || active || host.selecting || !host.repository) return;
    if (host.repositoryDetached) {
      host.reportDetachedRepository();
      return;
    }
    if (session.recoveryPending || session.guardPending) {
      stop(
        'Resolve the open recovery draft or save dialog before changing manuscript structure. Your recovery has been kept.',
      );
      return;
    }
    await run('structure', async () => {
      await hooks.dirtySync();
      if (session.writeInFlight) await session.writeInFlight;
      await session.stageQueue;
      if (host.disposed) return;
      if ((host.dirty || session.recovery) && !(await session.persistCurrent(true))) return;
      if (host.dirty || session.recovery || session.recoveryPending || session.writePaused === 'conflict') {
        stop(
          'Save and resolve local recovery before changing manuscript structure. The current editor and recovery are preserved.',
        );
        return;
      }
      // The native host must acknowledge a clean editor before it can update files.
      await hooks.dirtySync();
      if (host.disposed) return;
      verifyStructuralBuffer();
      await action();
    });
  }

  async function runLibraryOrganization(action: Action) {
    if (host.disposed) return;
    if (
      active ||
      host.selecting ||
      !host.repository ||
      host.repositoryDetached ||
      session.recoveryPending ||
      session.guardPending
    ) {
      stop('Finish the current local operation or recovery choice before organizing the library.');
      return;
    }
    await run('organization', action);
  }

  return {
    get busy() {
      return active !== null;
    },
    get proposing() {
      return active?.kind === 'proposal';
    },
    runStructural,
    runLibraryOrganization,
    runProposal,
    verifyStructuralBuffer,
    verifyProposalBuffer,
  };
}
