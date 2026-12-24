import {Transaction, type Text} from '@codemirror/state';
import {EditorView, type ViewUpdate} from '@codemirror/view';

/** A real writing edit, not navigation, paste/drop, history, recovery or an agent edit. */
export function isWritingInput(transactions: readonly Transaction[]): boolean {
  return transactions.some(transaction => {
    if (!transaction.docChanged) return false;
    if (transaction.isUserEvent('input.type') || transaction.isUserEvent('delete')) return true;
    // Enter may replace several selected lines with one newline, so net line
    // growth cannot distinguish it from a non-typing change.
    if (transaction.annotation(Transaction.userEvent) !== 'input') return false;
    let newline = false;
    transaction.changes.iterChanges((_from, _to, _newFrom, _newTo, insert) => {if (insert.lines > 1) newline = true;});
    return newline;
  });
}

/**
 * While words are being typed, everything but the page is hidden. The controls keep
 * their space, so the text never moves, rewraps or scrolls when they go or return.
 * Escape, Tab, a command shortcut or moving the pointer brings them back.
 */
export function createTypingChrome(options: {
  root: HTMLElement;
  writerPane: HTMLElement;
  controls: HTMLElement[];
  canHide(): boolean;
}) {
  const {root, writerPane} = options;
  const element = document.createElement('div');
  element.className = 'typing-chrome';
  element.append(...options.controls);
  let hidden = false;
  let composing = false;
  let pendingComposition = false;
  let frame = 0;
  let disposed = false;
  let pointer: {x: number; y: number} | null = null;
  let compositionView: EditorView | null = null;
  let compositionStartText: Text | null = null;

  function setHidden(value: boolean) {
    if (disposed || hidden === value) return;
    hidden = value;
    pointer = null;
    // Visibility (in CSS) also takes hidden controls out of the tab order and the accessibility tree.
    // One switch: the bar, the tabs and the scene list hide and return together.
    root.classList.toggle('writing-only', value);
    root.classList.toggle('typing', value);
  }
  const hasDialog = () => !!root.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');
  function hide() {
    if (hidden || !options.canHide() || !element.isConnected || hasDialog() || !writerPane.contains(document.activeElement)) return;
    setHidden(true);
  }
  function reveal() {
    composing = false;pendingComposition = false;compositionView = null;compositionStartText = null;
    if (frame) {cancelAnimationFrame(frame);frame = 0;}
    setHidden(false);
  }
  const extension = EditorView.updateListener.of((update: ViewUpdate) => {
    if (!update.view.hasFocus || update.state.readOnly || !writerPane.contains(update.view.dom) || !isWritingInput(update.transactions)) return;
    if (composing || update.view.composing) pendingComposition = true;
    else hide();
  });
  const compositionStart = (event: Event) => {
    if (!(event.target as Element)?.closest('.cm-content')) return;
    composing = true;
    compositionView = EditorView.findFromDOM(event.target as HTMLElement);
    compositionStartText = compositionView?.state.doc ?? null;
  };
  const compositionEnd = () => {
    composing = false;
    if (frame) cancelAnimationFrame(frame);
    // Let the IME commit and CodeMirror settle before moving its candidate anchor.
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (pendingComposition && writerPane.contains(document.activeElement) && compositionView && compositionStartText && !compositionView.state.doc.eq(compositionStartText)) hide();
      pendingComposition = false;compositionView = null;compositionStartText = null;
    });
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !hidden || event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 || hasDialog()) return;
    if (!event.altKey && !event.ctrlKey && !event.metaKey && writerPane.contains(event.target as Node)) {
      // Bubble after the editor: search/completion/selection get first refusal.
      reveal();
      event.preventDefault(); // Do not also close navigation and move focus.
    }
  };
  const tab = (event: KeyboardEvent) => {
    if (hidden && event.key === 'Tab' && !event.isComposing && !composing && !hasDialog()) reveal();
  };
  const focus = (event: FocusEvent) => {
    if (!writerPane.contains(event.target as Node)) reveal();
  };
  // A resting pointer can still report moves when the page repaints under it, so only a
  // real change of position counts. The caret and selection stay where they are.
  const move = (event: MouseEvent) => {
    if (!hidden) return;
    if (pointer && (pointer.x !== event.screenX || pointer.y !== event.screenY)) {reveal();return;}
    pointer = {x: event.screenX, y: event.screenY};
  };
  writerPane.addEventListener('compositionstart', compositionStart);
  writerPane.addEventListener('compositionend', compositionEnd);
  root.addEventListener('keydown', escape);
  root.addEventListener('keydown', tab, true);
  root.addEventListener('focusin', focus);
  document.addEventListener('mousemove', move);
  return {
    element, extension, reveal,
    get hidden() {return hidden;},
    destroy() {
      reveal();
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      writerPane.removeEventListener('compositionstart', compositionStart);
      writerPane.removeEventListener('compositionend', compositionEnd);
      root.removeEventListener('keydown', escape);
      root.removeEventListener('keydown', tab, true);
      root.removeEventListener('focusin', focus);
      document.removeEventListener('mousemove', move);
    },
  };
}
