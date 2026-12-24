import {withIcon} from './icons';
import type {AnnotationToolId} from './annotationTools';
import {StateEffect, type Extension} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import {createEditor, type EditorChangeOrigin} from './editor';
import {createDocumentDetails} from './documentDetails';
import {chapterEditExtension, createChapterWriter} from './chapterEditing';
import {insertIllustration} from './illustrations';
import {openSceneHistory} from './sceneHistory';
import {button, el} from './studioControls';
import type {Document, LocalCore} from './localCore';
import type {AssembledChapter} from './assembledChapter';

interface WriterHooks {
  save(): void;
  help(): void;
  notice(message: string): void;
  extensions: Extension;
}

interface SourceHooks extends WriterHooks {
  scene: boolean;
  canSplit: boolean;
  showProject(): void;
  sourceAction(action: () => void): void;
  split(): void;
  askSelection(): void;
  composition(active: boolean): void;
  changed(previous: string, raw: string, origin: EditorChangeOrigin): void;
  typed: NonNullable<Parameters<typeof createEditor>[4]>;
  position?: () => void;
  selectionChanged(changed: boolean): void;
}

function saveControls(chapter: boolean, saveCurrent: () => void) {
  const save = button(chapter ? 'Save chapter' : 'Save', saveCurrent, 'primary');
  save.disabled = true;
  const badge = el('span', chapter ? 'Saved on this Mac' : 'Saved locally', 'badge');
  badge.setAttribute('role', 'status');
  return {save, badge};
}

export function createSourceEditor(text: HTMLElement, metadata: HTMLElement, doc: Document, hooks: SourceHooks) {
  const toolbar = el('div', '', 'editor-toolbar');
  const {save, badge} = saveControls(false, hooks.save);
  const ask = withIcon(button('Heinlein', hooks.help, 'heinlein-launch'), 'heinlein');
  ask.setAttribute('aria-live', 'polite');
  ask.setAttribute('aria-controls', 'drafting-questions');
  ask.setAttribute('aria-expanded', 'false');
  ask.title = 'Ask Heinlein (Claude or ChatGPT) while drafting, with only the context you choose';
  const askDrafting = button('Ask Heinlein about selection', hooks.askSelection, 'source-only');
  askDrafting.disabled = true;
  askDrafting.setAttribute('aria-keyshortcuts', 'Control+Alt+Enter Meta+Alt+Enter');
  askDrafting.title =
    'Capture the selected passage into Ask Heinlein (Cmd/Ctrl+Alt+Enter). Nothing is sent automatically.';
  const split = button('Split scene at cursor', hooks.split, 'source-only');
  split.setAttribute('aria-haspopup', 'dialog');
  split.setAttribute('aria-keyshortcuts', 'Control+Shift+B Meta+Shift+B Control+Shift+Enter Meta+Shift+Enter');
  split.title = 'Split scene at cursor (Cmd/Ctrl+Shift+B)';
  split.disabled = !hooks.canSplit || !/\.(md|markdown)$/i.test(doc.path);

  if (hooks.scene) toolbar.append(button('Back to scenes', hooks.showProject, 'back-to-sheets'));
  const command = (label: string, action: () => void) => button(label, () => hooks.sourceAction(action), 'source-only');
  toolbar.append(
    ask,
    split,
    save,
    command('Undo', () => writer.undo()),
    command('Redo', () => writer.redo()),
    command('Find', () => writer.find()),
    badge,
  );
  const host = el('div', '', 'markdown-editor');
  host.addEventListener('compositionstart', () => hooks.composition(true));
  host.addEventListener('compositionend', () => hooks.composition(false));
  host.addEventListener(
    'keydown',
    (event) => {
      if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        hooks.askSelection();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        (event.key === 'Enter' || event.key.toLowerCase() === 'b')
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) hooks.split();
      }
    },
    true,
  );
  const draftingArea = el('div', '', 'drafting-editor-area');
  const editorColumn = el('div', '', 'drafting-editor-column');
  editorColumn.append(toolbar, host);
  draftingArea.append(editorColumn);
  text.replaceWith(draftingArea);

  let previous = doc.text;
  const writer = createEditor(
    host,
    doc.text,
    (raw, origin) => {
      hooks.changed(previous, raw, origin);
      previous = raw;
    },
    hooks.save,
    hooks.typed,
    hooks.notice,
  );
  writer.view.dispatch({
    effects: StateEffect.appendConfig.of([
      hooks.extensions,
      EditorView.updateListener.of((update) => {
        if (update.selectionSet) hooks.position?.();
        if (update.docChanged || update.selectionSet) hooks.selectionChanged(update.docChanged);
      }),
    ]),
  });
  if (hooks.position) writer.view.scrollDOM.addEventListener('scroll', hooks.position);
  createDocumentDetails(metadata, writer);
  return {writer, toolbar, host, askDrafting, save, badge, ask};
}

interface ChapterHooks extends WriterHooks {
  open(path: string): void;
  revise(): void;
  review(): void;
  saved(doc: Document): void;
  changed(next: AssembledChapter): void;
}

export function createChapterEditor(
  text: HTMLElement,
  core: LocalCore,
  repositoryId: string,
  assembled: AssembledChapter,
  hooks: ChapterHooks,
) {
  const sourceHint =
    'Edit this chapter as one manuscript. Changes save to the original scenes; --- breaks retain their scene boundaries.';
  const explanation = el('p', sourceHint, 'muted');
  const toolbar = el('div', '', 'editor-toolbar assembled-toolbar');
  const revise = button(
    'Revise',
    () => {
      hooks.revise();
    },
    'primary source-only',
  );
  revise.disabled = true;
  const host = el('div', '', 'markdown-editor assembled-editor');
  const sources = el('details', '', 'chapter-sources');
  sources.open = true;
  sources.append(el('summary', 'Source scenes'));
  for (const [index, part] of assembled.parts.entries())
    sources.append(
      button(`Open source scene ${index + 1} · ${part.document.path.split('/').pop() || part.document.path}`, () => {
        hooks.open(part.document.path);
      }),
    );
  const reviewChapter = button('Review chapter', hooks.review, 'primary review-chapter-action');
  reviewChapter.title =
    'Runs mechanical, story/clarity, and all saved custom agents, then consolidation. Sends this chapter to your selected AI connection (Claude or ChatGPT) and model.';
  toolbar.append(reviewChapter, withIcon(button('Heinlein', hooks.help, 'heinlein-launch'), 'heinlein'), revise);

  text.replaceWith(explanation, toolbar, host, sources);
  const writer = assembled.recoveryNotices?.length
    ? null
    : createChapterWriter(core, repositoryId, assembled, hooks.saved);
  const reader = createEditor(host, assembled.text, () => {}, hooks.save);
  reader.setEditable(Boolean(writer));
  const {save, badge} = saveControls(true, hooks.save);
  toolbar.append(save, badge);
  if (writer) {
    reader.view.dispatch({
      effects: StateEffect.appendConfig.of(
        chapterEditExtension(
          assembled,
          (next) => {
            writer.changed(next);
            hooks.changed(writer.view());
          },
          hooks.notice,
        ),
      ),
    });
  } else {
    for (const issue of assembled.recoveryNotices ?? [])
      explanation.after(button(`${issue.message} Open ${issue.path}`, () => hooks.open(issue.path)));
  }
  reader.view.dispatch({effects: StateEffect.appendConfig.of(hooks.extensions)});
  reader.view.contentDOM.setAttribute('aria-label', 'Chapter manuscript');
  reader.view.contentDOM.setAttribute('aria-readonly', String(!writer));
  reader.view.contentDOM.tabIndex = 0;
  reader.view.dispatch({
    effects: StateEffect.appendConfig.of(
      EditorView.updateListener.of((update) => {
        if (update.selectionSet)
          revise.disabled = update.state.selection.ranges.length !== 1 || update.state.selection.main.empty;
      }),
    ),
  });
  host.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.altKey && event.key === 'Enter') {
      event.preventDefault();
      hooks.revise();
    }
  });

  return {reader, writer, toolbar, host, explanation, revise, save, badge};
}

export function installNoteKeys(
  target: EditorView,
  tools: Record<AnnotationToolId, () => void>,
  address: () => void,
  revise: () => void,
) {
  const command = (key: string, action: () => void) => ({
    key,
    run: () => {
      action();
      return true;
    },
  });
  target.dispatch({
    effects: StateEffect.appendConfig.of(
      keymap.of([
        command('Mod-Alt-m', tools.sticky),
        command('Mod-Alt-x', tools.x),
        command('Mod-Alt-Shift-m', address),
        command('Mod-Shift-j', revise),
      ]),
    ),
  });
}

export function addSourceFileActions(
  toolbar: HTMLElement,
  core: LocalCore,
  root: HTMLElement,
  session: string,
  path: string,
  writer: ReturnType<typeof createEditor>,
  hooks: {editable(): boolean; showSourceView(): void; focusWriterView(): void; notice(message: string): void},
) {
  if (core.images)
    toolbar.append(
      button(
        'Insert image…',
        () => {
          if (!hooks.editable()) return;
          hooks.showSourceView();
          void insertIllustration(root, core, session, path, writer.view, hooks.editable, hooks.notice);
        },
        'source-only',
      ),
    );
  if (core.sceneVersions && core.readSceneVersion)
    toolbar.append(
      button('Scene history…', () => {
        const current = writer.text();
        openSceneHistory({
          root,
          title: path,
          current,
          list: () => core.sceneVersions!(session, path),
          read: (version) => core.readSceneVersion!(session, path, version),
          restore: (from, to, passage) => {
            if (!hooks.editable() || writer.text() !== current) return false;
            hooks.showSourceView();
            writer.restorePassage(from, to, passage);
            return true;
          },
          focus: hooks.focusWriterView,
        });
      }),
    );
}
