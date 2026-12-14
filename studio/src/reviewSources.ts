import type {DraftingState, LocalCore, Manuscript} from './localCore';
import type {SessionHost, createDocumentSession} from './documentSession';
import type {ReviewScope} from './reviewPanel';
import type {ReviewMarkTarget} from './reviewMarks';
import {REFERENCE_ACTION_MESSAGE} from './referencePane';
import {questionBytes} from './questionPanel';

interface ReviewContext {
  drafting(): DraftingState | null;
  book(): Manuscript | null;
  fromReference(): boolean;
  proposalsSupported(): boolean;
  chapterMounted(): boolean;
}

/** Capture and validate source text locally. Provider calls and approval belong to the panels. */
export function createReviewSources(
  core: Pick<LocalCore, 'readDocument'>,
  host: SessionHost,
  docSession: ReturnType<typeof createDocumentSession>,
  context: ReviewContext,
) {
  function unsettled() {
    return Boolean(
      host.dirty ||
        docSession.saving ||
        docSession.staging ||
        docSession.writeInFlight ||
        docSession.recovery ||
        docSession.recoveryPending ||
        docSession.guardPending ||
        docSession.writePaused,
    );
  }
  function chapterReviewSources() {
    if (!host.opened) return null;
    const chapter =
      host.currentChapter?.chapter ??
      context
        .book()
        ?.volumes.flatMap((volume) => volume.chapters)
        .find((chapter) => chapter.scenes.some((scene) => scene.path === host.opened!.path));
    if (chapter) return {label: chapter.title, paths: chapter.scenes.map((scene) => scene.path)};
    const state = context.drafting();
    const scene = state?.scenes.find((scene) => scene.path === host.opened!.path);
    const group = state?.groups.find((group) => group.id === scene?.groupId);
    return group
      ? {
          label: group.title,
          paths: state!.scenes.filter((scene) => scene.groupId === group.id).map((scene) => scene.path),
        }
      : null;
  }
  // Marks show only over clean text this exact view can prove it holds. Chapter parts already carry their source mapping.
  function reviewMarkTargets(): ReviewMarkTarget[] | null {
    if (host.standalone?.active) {
      const target = host.standalone.reviewTarget;
      return target && !host.standalone.reviewProblem() && !host.disposed && !host.selecting && !host.structuralBusy
        ? [
            {
              path: target.path,
              source: host.standalone.text,
              contentHash: target.draft.textHash,
              toView: (position) => position,
            },
          ]
        : null;
    }
    if (
      !host.repository ||
      host.repositoryDetached ||
      host.disposed ||
      host.selecting ||
      host.structuralBusy ||
      unsettled()
    )
      return null;
    if (host.currentChapter && context.chapterMounted())
      return host.currentChapter.parts.map((part) => ({
        path: part.document.path,
        source: part.document.text,
        contentHash: part.document.contentHash,
        toView: (position) => {
          const view = part.from + position - part.bodyFrom;
          return position >= part.bodyFrom && view <= part.to ? view : null;
        },
      }));
    if (host.editor && host.opened && !host.opened.generatedCompatibility)
      return [
        {
          path: host.opened.path,
          source: host.editor.text(),
          contentHash: host.opened.contentHash,
          toView: (position) => position,
        },
      ];
    return null;
  }
  function revisionUnavailable(reviewing = false) {
    if (context.fromReference()) return REFERENCE_ACTION_MESSAGE;
    if (host.standalone?.active)
      return (
        host.standalone.reviewProblem() ||
        (!host.standalone.reviewTarget ? 'Open Heinlein for this draft first.' : null) ||
        (!context.proposalsSupported() ? 'Revision review is unavailable in this native host.' : null) ||
        (host.selecting || (host.structuralBusy && !reviewing) ? 'Finish the current draft operation first.' : null)
      );
    if (!context.proposalsSupported()) return 'Revision review is unavailable in this native host.';
    if (
      !host.editor ||
      !host.opened ||
      !host.repository ||
      host.repositoryDetached ||
      host.opened.generatedCompatibility
    )
      return 'Open an attached, editable saved scene before requesting a revision.';
    if (unsettled())
      return 'Save your scene and resolve local recovery before requesting or reviewing a revision. Ask Heinlein never saves automatically.';
    if (host.selecting || (host.structuralBusy && !reviewing))
      return 'Finish the current local operation before requesting a revision.';
    return null;
  }
  const panel = {
    capture: (): ReviewScope | null => {
      const target = host.standalone?.reviewTarget;
      if (host.standalone?.active)
        return target && !host.disposed && !host.selecting && !host.structuralBusy && !host.standalone.readOnly
          ? {
              repositoryId: target.repositoryId,
              scope: 'scene',
              label: 'Standalone draft',
              snapshots: [
                {
                  path: target.path,
                  source: host.standalone.text,
                  sourceHash: target.draft.textHash,
                  sceneId: target.sceneId,
                },
              ],
            }
          : null;
      if (
        context.fromReference() ||
        !host.repository ||
        !host.opened ||
        host.disposed ||
        host.repositoryDetached ||
        host.selecting ||
        host.structuralBusy ||
        docSession.recoveryPending
      )
        return null;
      if (host.currentChapter)
        return {
          repositoryId: host.repository.id,
          scope: 'chapter',
          label: host.currentChapter.chapter.title,
          snapshots: host.currentChapter.parts.map(({document}) => ({
            path: document.path,
            source: document.text,
            sourceHash: document.contentHash,
          })),
        };
      if (!host.editor || host.opened.generatedCompatibility || host.editor.view.state.readOnly) return null;
      return {
        repositoryId: host.repository.id,
        scope: 'scene',
        label: host.opened.path,
        snapshots: [{path: host.opened.path, source: host.editor.text(), sourceHash: host.opened.contentHash}],
      };
    },
    chapterLabel: () => (host.standalone?.active ? null : (chapterReviewSources()?.label ?? null)),
    recapture: async (previous: ReviewScope): Promise<ReviewScope> => {
      if (host.standalone?.active) {
        const target = host.standalone.reviewTarget;
        if (!target || target.repositoryId !== previous.repositoryId || host.standalone.reviewProblem())
          throw Error('Keep this draft and finish the current local operation before capturing review again.');
        return {
          ...previous,
          snapshots: [
            {
              path: target.path,
              source: host.standalone.text,
              sourceHash: target.draft.textHash,
              sceneId: target.sceneId,
            },
          ],
          selectedRange: undefined,
        };
      }
      const session = host.repository,
        epoch = docSession.documentEpoch,
        revision = host.edits;
      const unavailable = () =>
        host.disposed ||
        !session ||
        host.repository !== session ||
        previous.repositoryId !== session.id ||
        docSession.documentEpoch !== epoch ||
        host.edits !== revision ||
        host.repositoryDetached ||
        host.selecting ||
        host.structuralBusy ||
        unsettled();
      if (unavailable())
        throw new Error(
          'Save your writing and finish the current local operation before capturing a new review. Nothing was sent.',
        );
      if (
        !previous.snapshots.length ||
        previous.snapshots.length > 128 ||
        new Set(previous.snapshots.map((s) => s.path)).size !== previous.snapshots.length
      )
        throw new Error('The saved scope has no usable source mapping. Choose the scope again.');
      const snapshots = [];
      let total = 0;
      for (const snapshot of previous.snapshots) {
        const document = await core.readDocument(session!.id, snapshot.path);
        if (unavailable())
          throw new Error('The project or writing changed during capture. Capture the review again. Nothing was sent.');
        if (document.path !== snapshot.path || document.generatedCompatibility)
          throw new Error('A review source is unavailable or is generated output. Choose the scope again.');
        total += questionBytes(document.text);
        if (total > 1024 * 1024)
          throw new Error('This scope exceeds 1 MiB of source text. Nothing was truncated or sent.');
        snapshots.push({...snapshot, source: document.text, sourceHash: document.contentHash});
      }
      return {...previous, snapshots, selectedRange: undefined};
    },
    captureChapter: async (): Promise<ReviewScope> => {
      const session = host.repository,
        epoch = docSession.documentEpoch,
        revision = host.edits,
        active = host.opened,
        source = host.editor?.text();
      const chapter = chapterReviewSources();
      const unavailable = () =>
        host.disposed ||
        host.repository !== session ||
        docSession.documentEpoch !== epoch ||
        host.edits !== revision ||
        host.opened !== active ||
        host.repositoryDetached ||
        host.selecting ||
        host.structuralBusy ||
        docSession.recoveryPending ||
        context.fromReference() ||
        host.editor?.text() !== source ||
        JSON.stringify(chapterReviewSources()) !== JSON.stringify(chapter);
      if (!session || !active || !chapter || unavailable())
        throw new Error('Open a chapter source scene and resolve pending local operations before capturing a chapter.');
      if (!chapter.paths.length || chapter.paths.length > 128 || new Set(chapter.paths).size !== chapter.paths.length)
        throw new Error('This chapter has no usable source mapping or exceeds 128 source scenes. Nothing was sent.');
      const snapshots = [];
      let total = 0;
      for (const path of chapter.paths) {
        const document = await core.readDocument(session.id, path);
        if (unavailable())
          throw new Error(
            'The document or chapter changed during capture. Capture the chapter again. Nothing was sent.',
          );
        if (document.path !== path || document.generatedCompatibility)
          throw new Error('A chapter source is unavailable or is an assembled output. Nothing was sent.');
        if (path === active.path && document.contentHash !== active.contentHash)
          throw new Error('The open source changed on disk. Reopen it before capturing the chapter. Nothing was sent.');
        const part = host.currentChapter?.parts.find((item) => item.document.path === path);
        if (part && document.contentHash !== part.document.contentHash)
          throw Error('A chapter scene changed on disk. Reopen the chapter before capturing it. Nothing was sent.');
        const text = part?.document.text ?? (path === active.path && source !== undefined ? source : document.text);
        total += questionBytes(text);
        if (total > 1024 * 1024)
          throw new Error('This chapter exceeds 1 MiB of source text. Nothing was truncated or sent.');
        snapshots.push({path, source: text, sourceHash: document.contentHash});
      }
      return {repositoryId: session.id, scope: 'chapter', label: chapter.label, snapshots};
    },
    recoveryUnavailable: () => {
      if (host.standalone?.active)
        return (
          host.standalone.reviewProblem() ||
          (host.disposed || host.selecting || host.structuralBusy ? 'Finish the current draft operation first.' : null)
        );
      if (
        host.disposed ||
        !host.repository ||
        host.repositoryDetached ||
        host.selecting ||
        host.structuralBusy ||
        context.drafting()?.recoveryRequired
      )
        return 'Finish the current project operation before resuming saved reviews.';
      if (unsettled()) return 'Save your writing and resolve recovery before resuming saved reviews.';
      return null;
    },
    unavailable: (reviewing?: boolean) => {
      if (host.standalone?.active)
        return (
          host.standalone.reviewProblem() ||
          (!host.standalone.reviewTarget ? 'Open the draft review first.' : null) ||
          (host.disposed || host.selecting || (host.structuralBusy && !reviewing)
            ? 'Finish the current draft operation first.'
            : null)
        );
      if (!host.repository || !host.opened || host.repositoryDetached || host.disposed)
        return 'Open the reviewed repository before accepting an edit.';
      if (!context.proposalsSupported()) return 'Native revision approval is unavailable.';
      if (unsettled())
        return 'Save the matching source file and resolve recovery before accepting an edit. Your working text is preserved.';
      if (host.selecting || (host.structuralBusy && !reviewing)) return 'Finish the current local operation first.';
      return null;
    },
  };
  return {panel, reviewMarkTargets, revisionUnavailable};
}
