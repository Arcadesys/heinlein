import './helpSheet.css';

/**
 * "What do you want help with?" One door into Heinlein: four large choices,
 * each with its shortcut and one plain sentence about what will change.
 * Shortcuts (⌘J, ⌘⇧J, ⌘⌥⇧M) skip this sheet for writers who already know.
 */
export interface HelpChoice {
  id: 'ask' | 'revise' | 'notes' | 'review';
  title: string;
  detail: string;
  keys?: string;
  /** Why the choice can't be used right now, shown in place of its detail. */
  unavailable?: string | null;
  run(): void;
}
export interface HelpSheetOptions {
  /** "Highlighted words · “Marlo counted…” · 5 words" or "This scene · Arrival · 16 words". */
  using: string;
  choices: HelpChoice[];
  /** Called after the sheet closes without a choice, to put the writer back in the text. */
  cancel(): void;
  /** Open past conversations and reviews instead of starting something new. */
  history?(): void;
}

export function openHelpSheet(root: HTMLElement, options: HelpSheetOptions): HTMLDialogElement {
  root.querySelector<HTMLDialogElement>('dialog.heinlein-door')?.remove();
  const sheet = document.createElement('dialog'); sheet.className = 'heinlein-door'; sheet.setAttribute('aria-labelledby', 'heinlein-door-title');
  const title = document.createElement('h2'); title.id = 'heinlein-door-title'; title.textContent = 'What do you want help with?';
  const using = document.createElement('p'); using.className = 'heinlein-door-using';
  const usingLabel = document.createElement('span'); usingLabel.textContent = 'Using: '; using.append(usingLabel, document.createTextNode(options.using));
  const grid = document.createElement('div'); grid.className = 'heinlein-door-choices'; grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Choices');
  let chosen = false;
  const close = () => {if (sheet.open && typeof sheet.close === 'function') sheet.close(); sheet.removeAttribute('open'); sheet.remove();};
  const buttons = options.choices.map(choice => {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'heinlein-door-choice'; card.dataset.choice = choice.id;
    const head = document.createElement('span'); head.className = 'heinlein-door-choice-head';
    const name = document.createElement('strong'); name.textContent = choice.title; head.append(name);
    if (choice.keys) {const keys = document.createElement('kbd'); keys.textContent = choice.keys; keys.setAttribute('aria-hidden', 'true'); head.append(keys); card.setAttribute('aria-keyshortcuts', choice.keys);}
    const detail = document.createElement('span'); detail.className = 'heinlein-door-choice-detail'; detail.textContent = choice.unavailable ?? choice.detail;
    card.append(head, detail); card.disabled = Boolean(choice.unavailable);
    card.addEventListener('click', () => {if (card.disabled) return; chosen = true; close(); choice.run();});
    grid.append(card); return card;
  });
  const history = document.createElement('button'); history.type = 'button'; history.className = 'heinlein-door-history'; history.textContent = 'Past conversations';
  history.hidden = !options.history;
  history.addEventListener('click', () => {chosen = true; close(); options.history?.();});
  const foot = document.createElement('p'); foot.className = 'heinlein-door-foot'; foot.textContent = 'Arrow keys to choose · Enter to start · Esc to go back to writing. Nothing is sent until you press Send.';
  sheet.append(title, using, grid, history, foot);
  // Arrow keys move between the choices in reading order.
  sheet.addEventListener('keydown', event => {
    const enabled = buttons.filter(b => !b.disabled); const index = enabled.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || !enabled.length) return;
    event.preventDefault(); enabled[(index + step + enabled.length) % enabled.length].focus();
  });
  sheet.addEventListener('close', () => {sheet.remove(); if (!chosen) options.cancel();});
  sheet.addEventListener('click', event => {if (event.target === sheet) close();});
  root.append(sheet);
  if (sheet.showModal) sheet.showModal(); else sheet.setAttribute('open', '');
  buttons.find(b => !b.disabled)?.focus();
  return sheet;
}
