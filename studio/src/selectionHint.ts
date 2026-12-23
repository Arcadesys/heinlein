import {StateEffect} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {toolIcon, type HintIconId} from './annotationTools';

/** Selecting a jump target is navigation, not a request for the editing toolbar. */
export const reviewJump = StateEffect.define<null>();

export interface SelectionHintAction {
  label: string;
  /** Display shortcut, already formatted for this platform, e.g. "⌘J" or "Ctrl+J". */
  keys: string;
  /** One plain line saying what the action does. */
  description: string;
  run(): void;
  icon?: HintIconId;
  /** Show this action only for some highlights (for example, ones holding a note). */
  shows?(selected: string): boolean;
  /** Show this action only while this holds (for example, once an AI account is connected). */
  when?(): boolean;
  /** Optional live description, read each time the box shows (for example, "connect first"). */
  describe?(): string;
}
export interface SelectionHintHooks {
  actions: SelectionHintAction[];
  /** False while the editor can't act on a highlight (read-only, Reading view, busy). */
  available(): boolean;
}

/**
 * A small, high-contrast box beside highlighted text (in the margin when there is room, so it covers no words): an icon and a name for
 * each thing you can do with it. "Explain" adds each shortcut and one plain
 * line of explanation, and is remembered. It edits nothing itself and never
 * takes focus from the editor.
 */
const EXPLAIN_PREFERENCE = 'heinlein-highlight-explain';
function storedExplain() { try { return localStorage.getItem(EXPLAIN_PREFERENCE) === 'on'; } catch { return false; } }
export function createSelectionHint(view: EditorView, hooks: SelectionHintHooks) {
  const element = document.createElement('div'); element.className = 'selection-hint'; element.hidden = true;
  element.setAttribute('role', 'toolbar'); element.setAttribute('aria-label', 'Actions for the highlighted text');
  const rows = hooks.actions.map(action => {
    const node = document.createElement('button'); node.type = 'button';
    const head = document.createElement('span'); head.className = 'selection-hint-head';
    const label = document.createElement('span'); label.className = 'selection-hint-label'; label.textContent = action.label;
    const kbd = document.createElement('kbd'); kbd.textContent = action.keys;
    const line = document.createElement('span'); line.className = 'selection-hint-line'; line.textContent = action.description;
    if (action.icon) { node.dataset.tool = action.icon; label.prepend(toolIcon(action.icon)); }
    node.title = `${action.description} (${action.keys})`;
    head.append(label, kbd); node.append(head, line);
    node.setAttribute('aria-keyshortcuts', action.keys); node.setAttribute('aria-label', `${action.label}. ${action.description}`);
    node.addEventListener('click', () => { hide(); action.run(); });
    element.append(node); return {node, action};
  });
  const explain = document.createElement('button'); explain.type = 'button'; explain.className = 'selection-hint-explain';
  function setExplain(on: boolean) {
    element.classList.toggle('explained', on); explain.setAttribute('aria-pressed', String(on));
    explain.textContent = on ? 'Hide help' : '? Help'; explain.title = on ? 'Show only the names' : 'Show what each one does, and its shortcut';
  }
  setExplain(storedExplain());
  explain.addEventListener('click', () => {
    const on = !element.classList.contains('explained'); setExplain(on);
    try { localStorage.setItem(EXPLAIN_PREFERENCE, on ? 'on' : 'off'); } catch { /* private mode: this session only */ }
    refresh();
  });
  element.append(explain);
  // Clicking the box must not move the editor selection or focus.
  for (const type of ['pointerdown', 'mousedown'] as const) element.addEventListener(type, event => { if ((event as MouseEvent).button === 0) event.preventDefault(); });
  document.body.append(element);

  let disposed = false; let frame: number | null = null;
  let navigating = false, dismissed = false;
  function hide() { element.hidden = true; }
  function refresh() {
    frame = null; if (disposed) return;
    const range = view.state.selection.main;
    if (navigating || dismissed || range.empty || view.state.selection.ranges.length !== 1 || view.state.readOnly || !hooks.available() ||
      (!view.hasFocus && !element.contains(document.activeElement))) { hide(); return; }
    const anchor = view.coordsAtPos(range.head) ?? view.coordsAtPos(range.anchor);
    const bounds = view.dom.getBoundingClientRect();
    if (!anchor || anchor.bottom < bounds.top || anchor.top > bounds.bottom) { hide(); return; }
    const selected = view.state.doc.sliceString(range.from, range.to);
    for (const {node, action} of rows) {
      node.hidden = Boolean((action.shows && !action.shows(selected)) || (action.when && !action.when()));
      if (!node.hidden && action.describe) {
        const text = action.describe(); const line = node.querySelector('.selection-hint-line')!;
        if (line.textContent !== text) { line.textContent = text; node.title = `${text} (${action.keys})`; node.setAttribute('aria-label', `${action.label}. ${text}`); }
      }
    }
    if (rows.every(({node}) => node.hidden)) { hide(); return; }
    element.hidden = false;
    // Leave the document controls and the highlighted lines available at high zoom.
    // Scroll the menu itself when neither side fits all actions.
    const margin = 8;
    const pane = view.dom.closest('.active-document-pane')?.getBoundingClientRect();
    const top = Math.max(0, pane?.top ?? 0) + margin;
    const bottom = Math.min(window.innerHeight, pane?.bottom ?? window.innerHeight) - margin;
    if (anchor.bottom < top - margin || anchor.top > bottom + margin) { hide(); return; }
    const other = view.coordsAtPos(range.anchor) ?? anchor;
    let start = Math.min(anchor.top, other.top);
    let end = Math.max(anchor.bottom, other.bottom);
    if (Math.max(start - top, bottom - end) < 64 + margin) {
      // A multi-page selection can occupy the entire viewport. Protect its active end.
      start = anchor.top;
      end = anchor.bottom;
    }
    const above = start - top - margin;
    const below = bottom - end - margin;
    // First choice: the empty margin beside the highlight, where a note will land. Nothing is covered there.
    element.classList.add('in-margin'); element.style.maxHeight = '';
    const column = element.getBoundingClientRect();
    const text = view.contentDOM.getBoundingClientRect();
    const edge = Math.min(window.innerWidth, pane?.right ?? window.innerWidth);
    if (edge - text.right - 2 * margin >= column.width && bottom - top >= column.height) {
      element.style.left = `${text.right + margin}px`;
      element.style.top = `${Math.max(top, Math.min(start, bottom - column.height))}px`;
      return;
    }
    element.classList.remove('in-margin');
    if (Math.max(above, below) < 64) { hide(); return; }
    element.style.maxHeight = `${Math.max(above, below)}px`;
    const box = element.getBoundingClientRect();
    const x = Math.max(margin, Math.min(anchor.left, window.innerWidth - box.width - margin));
    const y = box.height <= above ? start - box.height - margin : end + margin;
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
  }
  function schedule() { if (!disposed && frame === null) frame = requestAnimationFrame(refresh); }
  view.dispatch({effects: StateEffect.appendConfig.of(EditorView.updateListener.of(update => {
    if (disposed) return;
    if (update.selectionSet || update.docChanged) {
      dismissed = false;
      navigating = update.transactions.some(transaction => transaction.effects.some(effect => effect.is(reviewJump)));
    }
    if (update.selectionSet || update.docChanged || update.focusChanged) { hide(); schedule(); }
  }))});
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !element.hidden) hide(); };
  document.addEventListener('scroll', schedule, {capture: true, passive: true});
  document.addEventListener('focusin', schedule);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', schedule);
  return {element, refresh: schedule,
  /** Put the box away until the highlight changes. */
  dismiss() { dismissed = true; hide(); }, destroy() {
    disposed = true; if (frame !== null) cancelAnimationFrame(frame); frame = null; element.remove();
    document.removeEventListener('scroll', schedule, true); document.removeEventListener('focusin', schedule);
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', schedule);
  }};
}
