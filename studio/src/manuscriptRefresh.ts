import type {DraftingFileChange, DraftingState, LocalCore} from './localCore';
import type {createDocumentTabs} from './documentTabs';
import type {createReferencePane} from './referencePane';

type Tabs = ReturnType<typeof createDocumentTabs>;
type Reference = ReturnType<typeof createReferencePane>;
type SplitPair = {source: string; destination: string; sourceId?: string; suffixId?: string};

function isRename(change: DraftingFileChange) {
  return change.kind === 'renameFile' || change.kind === 'Undo renameFile';
}

function splitPair(
  split: DraftingFileChange | undefined,
  previous: DraftingState | null,
  state: DraftingState,
  oldPath?: string,
  focusPath?: string,
): SplitPair | null {
  if (!split?.source || !split.destination || split.destination !== focusPath || split.source === split.destination)
    return null;
  const {source, destination} = split;
  if (split.kind === 'splitFile') {
    const directory = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
    if (
      source !== oldPath ||
      directory(source) !== directory(destination) ||
      ![source, destination].every((path) => /\.(md|markdown)$/i.test(path))
    )
      return null;
    return {source, destination};
  }
  const original = previous?.scenes.find((scene) => scene.path === source);
  if (!original || !state.scenes.some((scene) => scene.id === original.id && scene.path === source)) return null;
  const suffix = state.scenes.find((scene) => scene.path === destination);
  if (!suffix || previous?.scenes.some((scene) => scene.id === suffix.id)) return null;
  return {source, destination, sourceId: original.id, suffixId: suffix.id};
}

/** Resolve stable scene identities before the shell releases the old editor. */
export function planManuscriptRefresh(
  state: DraftingState,
  previous: DraftingState | null,
  changes: DraftingFileChange[],
  oldPath?: string,
  focusPath?: string,
) {
  const oldScene = previous?.scenes.find((scene) => scene.path === oldPath);
  const sameScene = oldScene && state.scenes.find((scene) => scene.id === oldScene.id);
  const split = changes.find((change) => change.kind === 'split' || change.kind === 'splitFile');
  const pair = splitPair(split, previous, state, oldPath, focusPath);
  const moved = changes.find(
    (change) => !['split', 'splitFile'].includes(change.kind) && change.source === oldPath && change.destination,
  )?.destination;
  return {
    pair,
    fileSplit: split?.kind === 'splitFile',
    nextPath: focusPath ?? sameScene?.path ?? moved ?? (oldScene ? null : oldPath),
    renamingActive: changes.some((change) => isRename(change) && change.source === oldPath),
    deletion: changes.some((change) => change.kind === 'deleteSheet' || change.kind === 'Undo deleteSheet'),
    deletedActive: changes.some((change) => change.kind === 'deleteSheet' && change.source === oldPath),
    restored: changes.find((change) => change.kind === 'Undo deleteSheet')?.destination,
  };
}

export function reconcileManuscript(
  state: DraftingState,
  changes: DraftingFileChange[],
  pair: SplitPair | null,
  documentTabs: Tabs,
  reference: Reference,
) {
  documentTabs.reconcile(state.scenes);
  reference.reconcile(state.scenes);
  for (const change of changes) {
    if (change.kind === 'deleteSheet' && change.source) {
      documentTabs.invalidate(change.source, true);
      reference.markUnavailable(change.source);
    }
    if (isRename(change) && change.source && change.destination) {
      documentTabs.renamePath(change.source, change.destination);
      reference.renamePath(change.source, change.destination);
    }
    if (change.source) {
      reference.markChanged(change.source);
      documentTabs.invalidate(change.source);
    }
    if (change.destination) {
      reference.markChanged(change.destination);
      documentTabs.invalidate(change.destination);
    }
    if (change.source && (change.kind === 'Undo splitFile' || (change.kind === 'rollback' && !change.destination))) {
      documentTabs.invalidate(change.source, true);
      reference.markUnavailable(change.source);
    }
  }
  if (pair) {
    documentTabs.register({
      path: pair.source,
      sceneId: pair.sourceId,
      title: state.scenes.find((scene) => scene.id === pair.sourceId)?.title,
      kind: 'source',
    });
    documentTabs.register({
      path: pair.destination,
      sceneId: pair.suffixId,
      title: state.scenes.find((scene) => scene.id === pair.suffixId)?.title,
      kind: 'source',
    });
  }
}

export function resolveSplitSections(pair: SplitPair, state: DraftingState | null) {
  const locate = (id: string | undefined, path: string) =>
    id ? state?.scenes.find(scene => scene.id === id)?.path : path;
  const first = locate(pair.sourceId, pair.source);
  const second = locate(pair.suffixId, pair.destination);
  if (!first || !second) return null;
  return {first: {path: first, sceneId: pair.sourceId}, second};
}

/** Native managed workspaces grant one read lease at a time. */
export async function verifyFileSplit(
  core: LocalCore,
  session: string,
  pair: SplitPair,
  oldText: string | undefined,
  current: () => boolean,
  unavailable: (path: string) => void,
) {
  async function read(path: string) {
    try {
      const doc = await core.readDocument(session, path);
      if (!current()) throw Error('The project changed while refreshing the split');
      if (doc.path !== path || doc.generatedCompatibility)
        throw Error('The split source is no longer an editable file');
      return doc;
    } catch (error) {
      if (current()) unavailable(path);
      throw error;
    }
  }
  const prefix = await read(pair.source);
  const suffix = await read(pair.destination);
  if (oldText !== undefined && prefix.text + suffix.text !== oldText) {
    unavailable(pair.source);
    unavailable(pair.destination);
    throw Error('The saved split changed before it could be refreshed. Reopen both source files to inspect them.');
  }
}
