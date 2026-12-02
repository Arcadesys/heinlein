import {StateEffect} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {findAuthorComments} from './authorComments';

export interface SelectionNoteHintHooks {
  /** Open Add note for the current selection. */
  note(): void;
  /** Have Heinlein address the notes inside the current selection. */
  address?(): void;
  /** False while the editor can't take a note (read-only, Reading view, busy). */
  available(): boolean;
  /** Display shortcuts, e.g. "⌘⌥M" and "⌘⌥⇧M" (or Ctrl+Alt+M). */
  noteKeys: string;
  addressKeys?: string;
}

/**
 * A small tooltip beside highlighted text that teaches the note shortcuts:
 * "Add note ⌘⌥M", plus "Address notes ⌘⌥⇧M" when the highlight holds a note.
 * It edits nothing itself and never takes focus from the editor.
 */
export function createSelectionNoteHint(view: EditorView, hooks: SelectionNoteHintHooks) {
  const element = document.createElement('div'); element.className = 'selection-note-hint'; element.hidden = true;
  element.setAttribute('role', 'toolbar'); element.setAttribute('aria-label', 'Notes for the highlighted text');
  const action = (label: string, keys: string, run: () => void) => {
    const node = document.createElement('button'); node.type = 'button';
    const text = document.createElement('span'); text.textContent = label;
    const kbd = document.createElement('kbd'); kbd.textContent = keys;
    node.append(text, kbd); node.setAttribute('aria-keyshortcuts', keys);
    node.addEventListener('click', () => { hide(); run(); });
    return node;
  };
  const note = action('Add note', hooks.noteKeys, () => hooks.note());
  note.title = 'Write a note for Heinlein about this passage. Notes stay in your source and are left out of exports.';
  const address = hooks.address ? action('Address notes', hooks.addressKeys ?? '', () => hooks.address!()) : null;
  if (address) address.title = 'Have Heinlein revise only what the notes in this highlight ask for. You review the change before it replaces your text.';
  element.append(note, ...(address ? [address] : []));
  // Clicking the hint must not move the editor selection or focus.
  for (const type of ['pointerdown', 'mousedown'] as const) element.addEventListener(type, event => { if ((event as MouseEvent).button === 0) event.preventDefault(); });
  document.body.append(element);

  let disposed = false; let frame: number | null = null;
  function hide() { element.hidden = true; }
  function refresh() {
    frame = null; if (disposed) return;
    const range = view.state.selection.main;
    if (range.empty || view.state.selection.ranges.length !== 1 || view.state.readOnly || !hooks.available() ||
      (!view.hasFocus && !element.contains(document.activeElement))) { hide(); return; }
    const anchor = view.coordsAtPos(range.head) ?? view.coordsAtPos(range.anchor);
    const bounds = view.dom.getBoundingClientRect();
    if (!anchor || anchor.bottom < bounds.top || anchor.top > bounds.bottom) { hide(); return; }
    if (address) {
      const text = view.state.doc.sliceString(range.from, range.to);
      address.hidden = !findAuthorComments(text).length;
    }
    element.hidden = false;
    const box = element.getBoundingClientRect(); const margin = 8;
    const width = Math.max(box.width, 160), height = Math.max(box.height, 48);
    const x = Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin));
    const above = anchor.top - height - margin;
    const y = Math.max(margin, Math.min(above >= margin ? above : anchor.bottom + margin, window.innerHeight - height - margin));
    element.style.left = `${x}px`; element.style.top = `${y}px`;
  }
  function schedule() { if (!disposed && frame === null) frame = requestAnimationFrame(refresh); }
  view.dispatch({effects: StateEffect.appendConfig.of(EditorView.updateListener.of(update => {
    if (disposed) return;
    if (update.selectionSet || update.docChanged || update.focusChanged) { hide(); schedule(); }
  }))});
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !element.hidden) hide(); };
  document.addEventListener('scroll', schedule, {capture: true, passive: true});
  document.addEventListener('focusin', schedule);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', schedule);
  return {element, refresh: schedule, destroy() {
    disposed = true; if (frame !== null) cancelAnimationFrame(frame); frame = null; element.remove();
    document.removeEventListener('scroll', schedule, true); document.removeEventListener('focusin', schedule);
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', schedule);
  }};
}
