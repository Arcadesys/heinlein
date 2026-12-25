// The keyboard cheat sheet (⌘/ or ?). Keys are written Mac-style and shown as Ctrl/Alt/Shift elsewhere.
// Every shortcut the app shows anywhere must be listed here: shortcuts.test.ts checks studio.ts against it.
export const SHORTCUT_GROUPS: {name: string; items: {label: string; keys: string}[]}[] = [
  {name: 'Navigate', items: [
    {label: 'Find or do: any scene or command', keys: '⌘K'}, {label: 'Plan: every scene as a card', keys: '⌘⇧K'}, {label: 'Files', keys: '⌘P'}, {label: 'Commands', keys: '⌘⇧P'}, {label: 'Open folder', keys: '⌘O'},
    {label: 'Show or hide navigation', keys: '⌘\\'}, {label: 'Show or hide writing controls', keys: '⌘⇧H'}, {label: 'Move scene up or down in a list', keys: '⌥↑ ⌥↓'}, {label: 'Step back / close', keys: 'esc'},
  ]},
  {name: 'Write', items: [
    {label: 'New standalone draft', keys: '⌘N'}, {label: 'Save now', keys: '⌘S'}, {label: 'Split scene at cursor', keys: '⌘⇧B'}, {label: 'Undo / redo', keys: '⌘Z  ⌘⇧Z'}, {label: 'Find in scene', keys: '⌘F'}, {label: 'Find in manuscript', keys: '⌘⇧F'},
  ]},
  {name: 'Review', items: [
    {label: 'Next / previous marked suggestion', keys: '⌘⌥] ⌘⌥['}, {label: 'Open marked suggestion at cursor', keys: '⌘⌥O'},
  ]},
  {name: 'Ask', items: [
    {label: 'Ask Heinlein about selection', keys: '⌘J'}, {label: 'Revise selection', keys: '⌘⇧J'}, {label: 'Capture selection into Ask Heinlein', keys: '⌘⌥↵'}, {label: 'Close Ask Heinlein', keys: 'esc'},
  ]},
  {name: 'Marks and notes', items: [
    {label: 'Sticky: add a note', keys: '⌘⌥M'}, {label: 'X out: ask to remove words', keys: '⌘⌥X'}, {label: 'Next note', keys: '⌘⌥↓'}, {label: 'Previous note', keys: '⌘⌥↑'}, {label: 'Fix my notes', keys: '⌘⌥⇧M'},
  ]},
  {name: 'View', items: [
    {label: 'Appearance', keys: '⌘,'}, {label: 'Larger / smaller text', keys: '⌘=  ⌘−'}, {label: 'Reset text size', keys: '⌘0'}, {label: 'Full screen', keys: 'F11'}, {label: 'This sheet', keys: '⌘/  ?'},
  ]},
];

/** Every chord on the sheet, for checking that nothing shown elsewhere is missing here. */
export function listedChords(): Set<string> {
  return new Set(SHORTCUT_GROUPS.flatMap(group => group.items.flatMap(item => item.keys.split(/\s+/).filter(Boolean))));
}

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** "⌘⇧P" → "Ctrl+Shift+P" off macOS. Glyph-only keys (↵, ↑, esc) stay as written. */
export function formatKeys(keys: string, mac = isMac()): string {
  if (mac) return keys;
  return keys.split(/(\s+)/).map(chord => /^\s+$/.test(chord) ? chord : chord
    .replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+')).join('');
}

export function shortcutSheet(): HTMLElement {
  const wrap = document.createElement('div'); wrap.className = 'shortcut-sheet';
  const search = document.createElement('input'); search.type = 'search'; search.className = 'shortcut-search';
  search.placeholder = 'Find a shortcut'; search.setAttribute('aria-label', 'Find a shortcut');
  const none = document.createElement('p'); none.className = 'muted shortcut-none'; none.textContent = 'No shortcut matches. Try the command palette (⌘⇧P).'.replace('⌘⇧P', formatKeys('⌘⇧P')); none.hidden = true;
  const grid = document.createElement('div'); grid.className = 'shortcut-grid';
  for (const group of SHORTCUT_GROUPS) {
    const column = document.createElement('section'); column.className = 'shortcut-group'; column.setAttribute('aria-label', group.name);
    const heading = document.createElement('p'); heading.className = 'overline accent'; heading.textContent = group.name;
    const list = document.createElement('dl');
    for (const item of group.items) {
      const row = document.createElement('div'); row.className = 'shortcut-row'; row.dataset.search = `${group.name} ${item.label}`.toLowerCase();
      const term = document.createElement('dt'); term.textContent = item.label;
      const keys = document.createElement('dd'); const kbd = document.createElement('kbd'); kbd.textContent = formatKeys(item.keys); keys.append(kbd);
      row.append(term, keys); list.append(row);
    }
    column.append(heading, list); grid.append(column);
  }
  search.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean); let shown = 0;
    grid.querySelectorAll<HTMLElement>('.shortcut-group').forEach(column => {
      let visible = 0;
      column.querySelectorAll<HTMLElement>('.shortcut-row').forEach(row => { const match = words.every(word => row.dataset.search!.includes(word)); row.hidden = !match; if (match) visible++; });
      column.hidden = !visible; shown += visible;
    });
    none.hidden = shown > 0;
  });
  wrap.append(search, none, grid);
  return wrap;
}
