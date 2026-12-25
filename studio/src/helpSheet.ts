import './helpSheet.css';

/**
 * "What do you want help with?" The first thing in Heinlein's side panel: up to four
 * large choices, each with its shortcut and one plain sentence about what will change.
 * Shortcuts (⌘J, ⌘⇧J, ⌘⌥⇧M) go straight past it for writers who already know.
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
  /** Show or hide past conversations and reviews, listed under the choices. */
  history(open: boolean): void;
}

export interface HelpStart {element: HTMLElement; focus(): void; /** Mark Past conversations as showing or not. */ listed(open: boolean): void}
export function createHelpStart(options: HelpSheetOptions): HelpStart {
  const sheet = document.createElement('section'); sheet.className = 'heinlein-door'; sheet.setAttribute('aria-labelledby', 'heinlein-door-title');
  const title = document.createElement('h3'); title.id = 'heinlein-door-title'; title.textContent = 'What do you want help with?';
  const using = document.createElement('p'); using.className = 'heinlein-door-using';
  const usingLabel = document.createElement('span'); usingLabel.textContent = 'Using: '; using.append(usingLabel, document.createTextNode(options.using));
  const grid = document.createElement('div'); grid.className = 'heinlein-door-choices'; grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Choices');
  const buttons = options.choices.map(choice => {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'heinlein-door-choice'; card.dataset.choice = choice.id;
    const head = document.createElement('span'); head.className = 'heinlein-door-choice-head';
    const name = document.createElement('strong'); name.textContent = choice.title; head.append(name);
    if (choice.keys) {const keys = document.createElement('kbd'); keys.textContent = choice.keys; keys.setAttribute('aria-hidden', 'true'); head.append(keys); card.setAttribute('aria-keyshortcuts', choice.keys);}
    const detail = document.createElement('span'); detail.className = 'heinlein-door-choice-detail'; detail.textContent = choice.unavailable ?? choice.detail;
    card.append(head, detail); card.disabled = Boolean(choice.unavailable);
    card.addEventListener('click', () => choice.run());
    grid.append(card); return card;
  });
  const history = document.createElement('button'); history.type = 'button'; history.className = 'heinlein-door-history'; history.textContent = 'Past conversations';
  const listed = (open: boolean) => history.setAttribute('aria-expanded', String(open)); listed(false);
  history.addEventListener('click', () => options.history(history.getAttribute('aria-expanded') !== 'true'));
  const foot = document.createElement('p'); foot.className = 'heinlein-door-foot'; foot.textContent = 'Nothing is sent until you press Send.';
  sheet.append(title, using, grid, foot, history);
  // Arrow keys move between the choices in reading order.
  grid.addEventListener('keydown', event => {
    const enabled = buttons.filter(b => !b.disabled); const index = enabled.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || !enabled.length) return;
    event.preventDefault(); enabled[(index + step + enabled.length) % enabled.length].focus();
  });
  return {element: sheet, listed, focus: () => buttons.find(b => !b.disabled)?.focus({preventScroll: true})};
}
