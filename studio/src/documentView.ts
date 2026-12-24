import {withIcon} from './icons';
import {StateEffect} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {button, el} from './studioControls';
import {createMarkdownReader, type ReaderContent} from './markdownReader';
import {reviewMarksIn} from './reviewMarks';
import type {Document, LocalCore} from './localCore';
import type {ProjectResume} from './projects';
import type {createStandaloneDrafts} from './standaloneDrafts';
import type {DocumentTab, createDocumentTabs} from './documentTabs';

type Position = Pick<ProjectResume, 'anchor' | 'head' | 'scrollTop' | 'readingScrollTop'>;
interface ViewHooks {
  root: HTMLElement;
  status: HTMLElement;
  activeDocumentPane: HTMLElement;
  preview: HTMLElement;
  documentCommandBar: HTMLElement;
  documentTabs: ReturnType<typeof createDocumentTabs>;
  writer(): EditorView | null;
  document(): Document | null;
  repositoryId(): string | undefined;
  mountedTab(): DocumentTab | undefined;
  standalone(): ReturnType<typeof createStandaloneDrafts> | null;
  questionButton(): HTMLElement | null;
  /** Everything about the open document that is not Reading or Heinlein goes in the More menu. */
  setSceneActions(nodes: HTMLElement[]): void;
  openSuggestion(id: string): void;
  resetChrome(): void;
  schedulePosition(): void;
  dirty(): boolean;
  recovering(): boolean;
  epoch(): number;
  disposed(): boolean;
}

/** Source owns the editable selection. Reading has a separate scroll offset for the same text. */
export function createDocumentView(core: LocalCore, hooks: ViewHooks) {
  const {root, status, activeDocumentPane, preview, documentCommandBar, documentTabs} = hooks;
  function readingKey() {
    const id = hooks.repositoryId(),
      doc = hooks.document();
    return id && doc ? JSON.stringify([id, doc.path]) : null;
  }
  let documentReader: ReturnType<typeof createMarkdownReader> | null = null;
  let documentView: {
    host: HTMLElement;
    toolbar: HTMLElement;
    source: HTMLButtonElement;
    reading: HTMLButtonElement;
    editor: EditorView;
    modeChanged?: (mode: 'source' | 'reading') => void;
  } | null = null;
  let readerSourceScroll = 0;
  const readingDocuments = new Set<string>();
  const readingActive = () =>
    hooks.standalone()?.active
      ? hooks.standalone()!.reading
      : Boolean(documentReader && !documentReader.element.hidden);

  function focusWriterView() {
    if (hooks.standalone()?.active) {
      hooks.standalone()!.focusWriting();
      return;
    }
    if (readingActive()) documentReader!.focus();
    else hooks.writer()?.focus();
  }
  // Source position stays writer authority. Reader scroll is never stored as a CodeMirror position.
  function writerScrollTop() {
    return readingActive() ? readerSourceScroll : (primaryScroller()?.scrollTop ?? 0);
  }
  function showSourceView() {
    if (hooks.standalone()?.active) {
      hooks.standalone()!.showSource();
      return;
    }
    if (readingActive()) setDocumentView('source');
  }
  /** The first line in sight and where it sits on screen. Null at the start of the text, which already lines up. */
  function placeInSource(view: EditorView, scroller: HTMLElement) {
    const top = scroller.getBoundingClientRect().top, start = view.documentTop;
    if (start >= top) return null;
    const {doc} = view.state;
    const first = view.lineBlockAtHeight(top - start);
    let block = first;
    // A paragraph cut by the edge still has its start above it, so prefer the next one that shows whole.
    while (block.to < doc.length && (block.top + start < top || !doc.sliceString(block.from, block.to).trim())) block = view.lineBlockAt(block.to + 1);
    if (block.top + start > scroller.getBoundingClientRect().bottom) block = first;
    return {from: block.from, y: block.top + start};
  }
  function setDocumentView(mode: 'source' | 'reading') {
    hooks.resetChrome();
    if (hooks.standalone()?.active) {
      if (mode === 'source') hooks.standalone()!.showSource();
      return;
    }
    const reader = documentReader,
      view = documentView;
    if (!reader || !view) return;
    if (mode === 'reading' && hooks.recovering()) {
      status.textContent = 'Resolve recovery in Source before using Reading.';
      status.classList.add('error');
      return;
    }
    const key = readingKey();
    if (key) {
      if (mode === 'reading') readingDocuments.add(key);
      else readingDocuments.delete(key);
    }
    if (mode === 'reading' && !readingActive()) {
      const scroller = primaryScroller();
      readerSourceScroll = scroller?.scrollTop ?? 0;
      const place = scroller && placeInSource(view.editor, scroller);
      view.host.hidden = true;
      reader.element.hidden = false;
      reader.update();
      // The toggle keeps focus, so it has to stay in view with the start of the formatted text.
      // Only the real scroller moves: scrollIntoView would also shift the overflow-hidden Studio root.
      if (scroller && scroller.contains(view.toolbar)) {
        const top = Math.max(scroller.getBoundingClientRect().top, documentTabs.element.getBoundingClientRect().bottom);
        scroller.scrollTop += view.source.getBoundingClientRect().top - top - 8;
      } else if (scroller && place) {
        const same = reader.blockAt(place.from);
        if (same) scroller.scrollTop += same.getBoundingClientRect().top - place.y;
      }
    } else if (mode === 'source' && readingActive()) {
      reader.element.hidden = true;
      view.host.hidden = false;
      const scroller = primaryScroller();
      if (scroller) scroller.scrollTop = readerSourceScroll;
      view.editor.requestMeasure();
    }
    view.toolbar.classList.toggle('document-reading', mode === 'reading');
    view.modeChanged?.(mode);
    view.source.setAttribute('aria-pressed', String(mode === 'source'));
    view.reading.setAttribute('aria-pressed', String(mode === 'reading'));
    // One button names where it goes, in the same place, so focus stays on it.
    const [shown, gone] = mode === 'reading' ? [view.source, view.reading] : [view.reading, view.source];
    const focused = document.activeElement === gone;
    shown.hidden = false;
    if (focused) shown.focus({preventScroll: true});
    gone.hidden = true;
    hooks.schedulePosition();
  }
  function mountDocumentView(
    toolbar: HTMLElement,
    host: HTMLElement,
    target: EditorView,
    content: () => Omit<ReaderContent, 'marks'>,
    modeChanged?: (mode: 'source' | 'reading') => void,
  ) {
    const imageSession = hooks.repositoryId();
    const reader = createMarkdownReader({
      label: 'Reading view',
      image:
        core.images && imageSession && !hooks.standalone()?.active
          ? (path, url) => core.images!.read(imageSession, path, url)
          : undefined,
      content: () => ({...content(), marks: reviewMarksIn(target.state)}),
      open: (id) => {
        hooks.openSuggestion(id);
      },
      showSource: () => {
        setDocumentView('source');
        focusWriterView();
      },
    });
    host.after(reader.element);
    const group = el('div', '', 'md-view-toggle');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Document view');
    const source = button('Source', () => {
        setDocumentView('source');
        focusWriterView();
      }),
      reading = button('Reading', () => setDocumentView('reading'));
    source.setAttribute('aria-pressed', 'true');
    reading.setAttribute('aria-pressed', 'false');
    withIcon(source, 'source'); withIcon(reading, 'reading');
    source.title = 'Back to writing';
    source.hidden = true;
    group.append(source, reading);
    toolbar.prepend(group);
    const secondary = [...toolbar.children].filter(
      (node) => node !== group && node !== hooks.questionButton() && !node.classList.contains('heinlein-launch'),
    ) as HTMLElement[];
    const metadata = host.closest('.page')?.querySelector<HTMLElement>('.metadata');
    if (metadata) secondary.push(metadata);
    const badge = host.closest('.page')?.querySelector<HTMLElement>('.page-meta .badge');
    if (badge) secondary.push(badge);
    const role = host.closest('.page')?.querySelector<HTMLElement>('.document-role');
    if (role) secondary.push(role);
    hooks.setSceneActions(secondary);
    documentCommandBar.replaceChildren(toolbar);
    documentReader = reader;
    documentView = {host, toolbar, source, reading, editor: target, modeChanged};
    target.dispatch({
      effects: StateEffect.appendConfig.of(
        EditorView.updateListener.of((update) => {
          if (
            documentReader === reader &&
            readingActive() &&
            (update.docChanged || reviewMarksIn(update.state) !== reviewMarksIn(update.startState))
          )
            reader.update();
        }),
      ),
    });
    const key = readingKey();
    if (key && readingDocuments.has(key) && !hooks.recovering()) setDocumentView('reading');
  }

  function primaryScroller(): HTMLElement | null {
    const writer = hooks.writer();
    if (!writer) return null;
    if (activeDocumentPane.contains(writer.dom) && activeDocumentPane.clientHeight > 0) return activeDocumentPane;
    for (let node: HTMLElement | null = writer.scrollDOM; node && preview.contains(node); node = node.parentElement) {
      if (
        node.clientHeight > 0 &&
        node.scrollHeight > node.clientHeight + 1 &&
        /(auto|scroll)/.test(getComputedStyle(node).overflowY)
      )
        return node;
    }
    return writer.scrollDOM;
  }

  function rememberTabPosition() {
    const tab = hooks.mountedTab();
    const writer = hooks.writer();
    const doc = hooks.document();
    if (
      !tab ||
      tab.kind !== 'source' ||
      !doc ||
      tab.path !== doc.path ||
      !writer ||
      hooks.dirty() ||
      hooks.recovering()
    )
      return;
    const range = writer.state.selection.main;
    tab.position = {
      hash: doc.contentHash,
      anchor: range.anchor,
      head: range.head,
      scrollTop: writerScrollTop(),
      ...(readingActive() ? {readingScrollTop: primaryScroller()?.scrollTop ?? 0} : {}),
    };
  }

  function restorePosition(position: Position) {
    const writer = hooks.writer();
    if (!writer) return;
    writer.dispatch({selection: {anchor: position.anchor, head: position.head}});
    if (readingActive()) readerSourceScroll = position.scrollTop;
    const top = readingActive() ? position.readingScrollTop : position.scrollTop;
    const scroller = primaryScroller();
    if (scroller && top != null) scroller.scrollTop = top;
  }

  function restoreMountedPosition(hash: string, resume?: ProjectResume) {
    const position = resume ?? documentTabs.active()?.position;
    const writer = hooks.writer();
    if (!writer || !position || ('hash' in position && position.hash !== hash)) return;
    const len = writer.state.doc.length;
    if (![position.anchor, position.head].every((value) => Number.isInteger(value) && value >= 0 && value <= len)) {
      if (resume) throw Error('The last position is invalid. Open a document from Writing.');
      return;
    }
    if (resume) setDocumentView(resume.readingScrollTop != null ? 'reading' : 'source');
    restorePosition(position);
  }

  function focusResumedDocument(resume: ProjectResume) {
    const target = hooks.writer();
    if (!target) return;
    focusWriterView();
    // Resuming releases the project switch lock before CodeMirror measures the new page.
    const epoch = hooks.epoch(),
      selection = target.state.selection;
    const reading = readingActive();
    target.requestMeasure({
      read: primaryScroller,
      write: (scroller) => {
        if (
          hooks.disposed() ||
          hooks.epoch() !== epoch ||
          hooks.writer() !== target ||
          !selection.eq(target.state.selection) ||
          reading !== readingActive()
        )
          return;
        if (scroller) scroller.scrollTop = resume.readingScrollTop ?? resume.scrollTop;
      },
    });
  }

  function syncRecovery() {
    const pending = hooks.recovering();
    if (documentView) {
      documentView.reading.disabled = pending;
      documentView.reading.title = pending ? 'Resolve recovery in Source before using Reading.' : '';
    }
    if (pending && readingActive()) setDocumentView('source');
  }
  function clear() {
    hooks.setSceneActions([]);
    documentCommandBar.replaceChildren();
    documentReader = null;
    documentView = null;
    readerSourceScroll = 0;
  }
  return {
    clear,
    syncRecovery,
    mountDocumentView,
    setDocumentView,
    readingActive,
    focusWriterView,
    writerScrollTop,
    showSourceView,
    primaryScroller,
    rememberTabPosition,
    restorePosition,
    restoreMountedPosition,
    focusResumedDocument,
    readingElement: () => (documentReader && !documentReader.element.hidden ? documentReader.element : null),
  };
}
