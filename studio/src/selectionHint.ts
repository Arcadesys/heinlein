import {StateEffect} from '@codemirror/state';
import {EditorView} from '@codemirror/view';

export interface SelectionHintAction {
  label: string;
  /** Display shortcut, already formatted for this platform, e.g. "⌘J" or "Ctrl+J". */
  keys: string;
  /** One plain line saying what the action does. */
  description: string;
  run(): void;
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
 * A large, high-contrast box beside highlighted text that teaches what you can
 * do with it: each action shows its name, its shortcut and one plain line of
 * explanation. It edits nothing itself and never takes focus from the editor.
 */
export function createSelectionHint(view: EditorView, hooks: SelectionHintHooks) {
  const element = document.createElement('div'); element.className = 'selection-hint'; element.hidden = true;
  element.setAttribute('role', 'toolbar'); element.setAttribute('aria-label', 'Actions for the highlighted text');
  const rows = hooks.actions.map(action => {
    const node = document.createElement('button'); node.type = 'button';
    const head = document.createElement('span'); head.className = 'selection-hint-head';
    const label = document.createElement('span'); label.className = 'selection-hint-label'; label.textContent = action.label;
    const kbd = document.createElement('kbd'); kbd.textContent = action.keys;
    const line = document.createElement('span'); line.className = 'selection-hint-line'; line.textContent = action.description;
    head.append(label, kbd); node.append(head, line);
    node.setAttribute('aria-keyshortcuts', action.keys); node.setAttribute('aria-label', `${action.label}. ${action.description}`);
    node.addEventListener('click', () => { hide(); action.run(); });
    element.append(node); return {node, action};
  });
  // Clicking the box must not move the editor selection or focus.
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
    const selected = view.state.doc.sliceString(range.from, range.to);
    for (const {node, action} of rows) {
      node.hidden = Boolean((action.shows && !action.shows(selected)) || (action.when && !action.when()));
      if (!node.hidden && action.describe) {
        const text = action.describe(); const line = node.querySelector('.selection-hint-line')!;
        if (line.textContent !== text) { line.textContent = text; node.setAttribute('aria-label', `${action.label}. ${text}`); }
      }
    }
    if (rows.every(({node}) => node.hidden)) { hide(); return; }
    element.hidden = false;
    const box = element.getBoundingClientRect(); const margin = 8;
    const width = Math.max(box.width, 200), height = Math.max(box.height, 64);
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
