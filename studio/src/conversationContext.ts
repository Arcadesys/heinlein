import {rawOffset} from './editor';
import type {SessionHost, createDocumentSession} from './documentSession';
import type {LocalCore, DraftingState} from './localCore';
import {questionBytes, QUESTION_LIMITS, type QuestionScene} from './questionPanel';
import {
  sceneThreadScope,
  groupThreadScope,
  chapterThreadScope,
  type ThreadScope,
  type WriterThread,
} from './threadStore';

interface ConversationHooks {
  drafting(): DraftingState | null;
  reading(): boolean;
  chapterText(): string | undefined;
  fromReference(): boolean;
  asking(): boolean;
  prepareDraft(): Promise<boolean>;
  showDocument(path: string): Promise<boolean>;
  present(thread?: WriterThread): boolean;
  review(id: string): Promise<boolean>;
}
interface Binding {
  scope: ThreadScope;
  snapshot?: string;
}

export function createConversationContext(
  core: Pick<LocalCore, 'readDocument'>,
  host: Pick<
    SessionHost,
    | 'standalone'
    | 'repository'
    | 'opened'
    | 'editor'
    | 'currentChapter'
    | 'disposed'
    | 'selecting'
    | 'structuralBusy'
    | 'repositoryDetached'
    | 'status'
    | 'edits'
  >,
  session: Pick<ReturnType<typeof createDocumentSession>, 'documentEpoch' | 'recoveryPending'>,
  hooks: ConversationHooks,
) {
  let binding: Binding | null = null;
  let request = 0;
  function reset(scope: ThreadScope | null = null) {
    request++;
    binding = scope ? {scope} : null;
  }
  function documentThreadScope(): ThreadScope | null {
    const draft = host.standalone?.reviewTarget;
    if (host.standalone?.active)
      return draft
        ? {
            kind: 'scene',
            id: `draft:${draft.draft.id}`,
            label: 'Standalone draft',
            path: draft.path,
            sceneId: draft.sceneId ?? undefined,
          }
        : null;
    if (!host.repository) return null;
    const state = hooks.drafting();
    if (host.currentChapter) {
      const chapter = host.currentChapter.chapter;
      const match = /^__chapter__\/(.+)\.md$/.exec(chapter.source);
      const id = match ? decodeURIComponent(match[1]) : null;
      return id && state?.groups.some((group) => group.id === id)
        ? groupThreadScope(id, state)
        : chapterThreadScope(chapter);
    }
    return host.opened
      ? sceneThreadScope(host.opened.path, state)
      : {kind: 'project', id: 'project', label: host.repository.name};
  }
  function currentThreadScope() {
    return binding?.scope ?? documentThreadScope();
  }

  function current(): QuestionScene | null {
    const {standalone, repository, opened, editor, currentChapter} = host;
    if (host.disposed) return null;
    const idle = !host.selecting && !host.structuralBusy;
    if (standalone?.active) {
      const target = standalone.reviewTarget,
        view = standalone.editor?.view;
      if (!target || !view) return null;
      const source = standalone.text,
        range = view.state.selection.main,
        single = !standalone.reading && view.state.selection.ranges.length === 1;
      return {
        repositoryId: target.repositoryId,
        projectKey: target.projectKey,
        path: target.path,
        source,
        contextLabel: 'Standalone draft',
        from: single ? rawOffset(source, range.from) : -1,
        to: single ? rawOffset(source, range.to) : -1,
        canCapture: !standalone.readOnly && idle,
      };
    }
    if (!repository || hooks.fromReference()) return null;
    const scope = currentThreadScope();
    const base = {
      repositoryId: repository.id,
      projectKey: repository.projectKey,
      from: 0,
      to: 0,
      canCapture: idle && !host.repositoryDetached && !session.recoveryPending,
    };
    if (binding?.snapshot !== undefined) {
      const {scope, snapshot} = binding;
      return {
        ...base,
        path: scope.path ?? scope.id,
        source: snapshot,
        contextLabel: `${scope.label} · chapter context snapshot`,
      };
    }
    if (currentChapter && scope?.kind === 'scene') {
      const part = currentChapter.parts.find((part) => part.document.path === scope.path);
      if (!part) return null;
      return {
        ...base,
        path: part.document.path,
        source: part.document.text,
        contextLabel: `${scope.label} · source scene in this chapter`,
      };
    }
    const chapterText = hooks.chapterText();
    if (currentChapter && chapterText !== undefined)
      return {
        ...base,
        path: opened?.path ?? currentChapter.chapter.source,
        source: chapterText,
        contextLabel: `${currentChapter.chapter.title} · whole chapter`,
      };
    if (!opened || !editor) {
      const path = opened?.path ?? scope?.id;
      return path ? {...base, path, source: '', canCapture: false} : null;
    }
    const source = editor.text(),
      selection = editor.view.state.selection;
    const single = !hooks.reading() && selection.ranges.length === 1;
    return {
      ...base,
      path: opened.path,
      source,
      from: single ? rawOffset(source, selection.main.from) : -1,
      to: single ? rawOffset(source, selection.main.to) : -1,
      canCapture: base.canCapture && !opened.generatedCompatibility && !editor.view.state.readOnly,
    };
  }

  function unavailable() {
    return (
      host.disposed ||
      host.selecting ||
      host.structuralBusy ||
      (!host.standalone?.active && (!host.repository || host.repositoryDetached))
    );
  }

  async function openWriterThread(thread: WriterThread | undefined, scope: ThreadScope): Promise<boolean> {
    if (unavailable()) return false;
    if (hooks.asking()) {
      host.status.textContent = 'Wait for the current question or cancel it before switching threads.';
      return false;
    }
    const project = host.repository;
    const state = hooks.drafting();
    if (host.standalone?.active) {
      if (!(await hooks.prepareDraft()) || !host.standalone?.active) return false;
    } else {
      if (scope.kind === 'scene' && scope.sceneId) {
        const scene = state?.scenes.find((scene) => scene.id === scope.sceneId);
        if (scene) scope = sceneThreadScope(scene.path, state);
        else if (state?.revision) {
          host.status.textContent = 'This conversation’s scene is no longer in the manuscript.';
          return false;
        }
      }
      if (
        scope.kind === 'scene' &&
        scope.path &&
        host.opened?.path !== scope.path &&
        !host.currentChapter?.parts.some((part) => part.document.path === scope.path)
      ) {
        if (!(await hooks.showDocument(scope.path)) || host.opened?.path !== scope.path || project !== host.repository)
          return false;
      }
    }
    const token = ++request,
      epoch = session.documentEpoch,
      edits = host.edits,
      revision = hooks.drafting()?.revision;
    const live = () =>
      token === request &&
      !unavailable() &&
      host.repository === project &&
      session.documentEpoch === epoch &&
      host.edits === edits &&
      hooks.drafting()?.revision === revision;
    const candidate: Binding = {scope};
    if (
      scope.kind === 'chapter' &&
      project &&
      !host.standalone?.active &&
      (!host.currentChapter || scope.id !== documentThreadScope()?.id)
    ) {
      if (state?.groups.some((group) => group.id === scope.id)) candidate.scope = groupThreadScope(scope.id, state);
      const paths = candidate.scope.scenePaths;
      if (!paths?.length) {
        host.status.textContent = 'This chapter has no source scenes for conversation context.';
        return false;
      }
      const snapshots: string[] = [];
      let total = 0;
      for (const path of paths) {
        const doc = await core.readDocument(project.id, path);
        if (!live()) return false;
        if (doc.path !== path || doc.generatedCompatibility)
          throw Error('A chapter source is unavailable. Nothing was sent.');
        const text =
          host.currentChapter?.parts.find((part) => part.document.path === path)?.document.text ??
          (host.opened?.path === path && host.editor ? host.editor.text() : doc.text);
        total += questionBytes(text) + (snapshots.length ? 2 : 0);
        if (total > QUESTION_LIMITS.scene) {
          host.status.textContent = 'This chapter is too large for conversation context. Choose a smaller scene.';
          return false;
        }
        snapshots.push(text);
      }
      candidate.snapshot = snapshots.join('\n\n');
    }
    if (!live()) return false;
    // The panel reads its proposed context synchronously. Keep the previous
    // binding if the panel refuses the switch or cannot load the saved chat.
    const previous = binding;
    binding = candidate;
    let accepted = false;
    try {
      accepted = hooks.present(thread);
      return accepted;
    } finally {
      if (!accepted && binding === candidate) binding = previous;
    }
  }
  async function openThread(thread: WriterThread): Promise<boolean> {
    if (thread.kind === 'conversation') return openWriterThread(thread, thread.scope);
    if (!thread.reviewId || unavailable()) return false;
    const project = host.repository;
    if (host.standalone?.active) {
      if (!(await hooks.prepareDraft()) || !host.standalone?.active) return false;
    } else {
      const path =
        thread.scope.kind === 'scene' ? thread.scope.path : !host.opened ? thread.scope.scenePaths?.[0] : undefined;
      if (
        path &&
        host.opened?.path !== path &&
        !host.currentChapter?.parts.some((part) => part.document.path === path)
      ) {
        if (!(await hooks.showDocument(path)) || host.opened?.path !== path) return false;
      }
    }
    if (unavailable() || project !== host.repository) return false;
    const token = ++request;
    if (!(await hooks.review(thread.reviewId)) || token !== request || project !== host.repository || unavailable())
      return false;
    reset(thread.scope);
    return true;
  }
  return {current, reset, documentThreadScope, currentThreadScope, openWriterThread, openThread};
}
