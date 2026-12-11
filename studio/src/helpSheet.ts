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
}

export function openHelpSheet(root: HTMLElement, options: HelpSheetOptions): HTMLDialogElement {
  root.querySelector<HTMLDialogElement>('dialog.help-sheet')?.remove();
  const sheet = document.createElement('dialog'); sheet.className = 'help-sheet'; sheet.setAttribute('aria-labelledby', 'help-sheet-title');
  const title = document.createElement('h2'); title.id = 'help-sheet-title'; title.textContent = 'What do you want help with?';
  const using = document.createElement('p'); using.className = 'help-sheet-using';
  const usingLabel = document.createElement('span'); usingLabel.textContent = 'Using: '; using.append(usingLabel, document.createTextNode(options.using));
  const grid = document.createElement('div'); grid.className = 'help-sheet-choices'; grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Choices');
  let chosen = false;
  const close = () => {if (sheet.open) sheet.close(); sheet.remove();};
  const buttons = options.choices.map(choice => {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'help-sheet-choice'; card.dataset.choice = choice.id;
    const head = document.createElement('span'); head.className = 'help-sheet-choice-head';
    const name = document.createElement('strong'); name.textContent = choice.title; head.append(name);
    if (choice.keys) {const keys = document.createElement('kbd'); keys.textContent = choice.keys; keys.setAttribute('aria-hidden', 'true'); head.append(keys); card.setAttribute('aria-keyshortcuts', choice.keys);}
    const detail = document.createElement('span'); detail.className = 'help-sheet-choice-detail'; detail.textContent = choice.unavailable ?? choice.detail;
    card.append(head, detail); card.disabled = Boolean(choice.unavailable);
    card.addEventListener('click', () => {if (card.disabled) return; chosen = true; close(); choice.run();});
    grid.append(card); return card;
  });
  const foot = document.createElement('p'); foot.className = 'help-sheet-foot'; foot.textContent = 'Arrow keys to choose · Enter to start · Esc to go back to writing. Nothing is sent until you press Send.';
  sheet.append(title, using, grid, foot);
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
