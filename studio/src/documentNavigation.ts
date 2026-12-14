import {assembleChapter, type AssembledChapter} from './assembledChapter';
import type {
  Chapter,
  Document,
  DraftingState,
  LocalCore,
  Manuscript,
  RecoveryDraft,
  RepositorySession,
} from './localCore';
import type {ProjectResume} from './projects';

export interface LoadedDocument {
  doc: Document;
  draft: RecoveryDraft | null;
  assembled: AssembledChapter | null;
  recoveryError: {error: unknown} | null;
}

interface NavigationHost {
  repository(): RepositorySession | null;
  book(): Manuscript | null;
  drafting(): DraftingState | null;
  generation(): number;
  edits(): number;
  selecting(): boolean;
  disposed(): boolean;
  allowLeave(): Promise<boolean>;
  rememberPosition(): void;
  editableText(path: string): boolean;
  mount(loaded: LoadedDocument, resume?: ProjectResume): Promise<boolean>;
  status: HTMLElement;
  reportError(error: unknown): void;
}

/** Read into a candidate. Only the most recent navigation may replace the mounted writer. */
export function createDocumentNavigation(core: LocalCore, host: NavigationHost) {
  let pending: {path: string} | null = null;
  function cancel(path?: string) {
    if (!pending || (path !== undefined && path !== pending.path)) return;
    if (host.status.textContent === `Reading ${pending.path}…`) host.status.textContent = '';
    pending = null;
  }

  async function showDocument(
    path: string,
    structuralRefresh = false,
    navigationCurrent: () => boolean = () => true,
    requestedChapter?: Chapter,
    resume?: ProjectResume,
  ) {
    const session = host.repository();
    if (!session || host.disposed() || (host.selecting() && !structuralRefresh)) return false;
    const generation = host.generation();
    const revision = host.edits();
    const eligible = () =>
      !host.disposed() &&
      host.generation() === generation &&
      host.repository()?.id === session.id &&
      host.edits() === revision &&
      navigationCurrent();
    cancel();
    const request = (pending = {path});
    const current = () => pending === request && eligible();
    try {
      if (!structuralRefresh && !(await host.allowLeave())) return false;
      if (!current()) return false;
      host.rememberPosition();
      host.status.classList.remove('error');
      host.status.textContent = `Reading ${path}…`;
      const chapter =
        requestedChapter ??
        host
          .book()
          ?.volumes.flatMap((volume) => volume.chapters)
          .find((item) => item.source === path && !item.scenes.some((scene) => scene.path === path));
      const loaded = await readCandidate(core, session, path, chapter, host, current);
      if (!loaded || !current()) return false;
      const {doc} = loaded;
      if (
        resume &&
        (doc.contentHash !== resume.sourceHash ||
          doc.path !== resume.path ||
          doc.generatedCompatibility ||
          (resume.sceneId &&
            !host.drafting()?.scenes.some((scene) => scene.id === resume.sceneId && scene.path === doc.path)))
      ) {
        throw Error('The last document changed. Open it from Writing; no saved position was guessed.');
      }
      return await host.mount(loaded, resume);
    } catch (error) {
      if (current()) host.reportError(error);
      return false;
    } finally {
      if (pending === request) cancel();
    }
  }
  return {showDocument, cancel};
}

async function readCandidate(
  core: LocalCore,
  session: RepositorySession,
  path: string,
  chapter: Chapter | undefined,
  host: Pick<NavigationHost, 'drafting' | 'editableText'>,
  current: () => boolean,
): Promise<LoadedDocument | null> {
  let doc: Document | undefined;
  let assembled: AssembledChapter | null = null;
  if (!chapter) {
    doc = await core.readDocument(session.id, path);
    if (!current()) return null;
    if (doc.generatedCompatibility) {
      // File-browser navigation may precede opening the outline.
      for (const manifest of session.manifests) {
        const book = await core.loadManuscript(session.id, manifest);
        if (!current()) return null;
        chapter = book.volumes.flatMap((volume) => volume.chapters).find((item) => item.source === path);
        if (chapter) break;
      }
    }
  }
  if (chapter) {
    const references = new Set(
      host
        .drafting()
        ?.scenes.filter((scene) => scene.reference)
        .map((scene) => scene.path),
    );
    chapter = {...chapter, scenes: chapter.scenes.filter((scene) => !references.has(scene.path))};
    if (!chapter.scenes.length || chapter.scenes.length > 500)
      throw new Error('Open source scenes individually. This chapter has no bounded source mapping.');
    const sources: Document[] = [];
    let totalChars = 0;
    for (const scene of chapter.scenes) {
      const source = await core.readDocument(session.id, scene.path);
      if (!current()) return null;
      totalChars += source.text.length;
      if (totalChars > 8_000_000)
        throw new Error('This chapter is too large for an assembled view. Open a source scene instead.');
      sources.push(source);
    }
    const notices: {path: string; message: string}[] = [];
    for (const source of sources) {
      try {
        if (await core.readRecovery(session.id, source.path))
          notices.push({path: source.path, message: 'A saved recovery draft needs your decision.'});
      } catch {
        notices.push({path: source.path, message: 'Recovery could not be checked.'});
      }
      if (!current()) return null;
    }
    assembled = assembleChapter(chapter, sources);
    assembled.recoveryNotices = notices;
    doc = {
      path,
      text: assembled.text,
      generatedCompatibility: true,
      contentHash: '',
      sizeBytes: new TextEncoder().encode(assembled.text).length,
      frontmatter: null,
    };
  }
  if (!doc) throw new Error('The document could not be read.');
  const candidate: LoadedDocument = {doc, assembled, draft: null, recoveryError: null};
  if (!doc.generatedCompatibility && host.editableText(doc.path)) {
    try {
      candidate.draft = await core.readRecovery(session.id, path);
    } catch (error) {
      candidate.recoveryError = {error};
    }
  }
  return candidate;
}
