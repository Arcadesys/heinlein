import './home.css';
import {frontmatterEnd} from './assembledChapter';
import {withIcon} from './icons';
import {button, el, setText} from './studioControls';

export interface HomeBook {id: string; name: string}
export interface HomeHere {
  id: string | null; title: string; scene: string; words: string;
  today: {done: number; goal: number} | null; waiting: number;
}
interface HomeHooks {
  root: HTMLElement;
  books(): Promise<readonly HomeBook[]>;
  here(): HomeHere;
  write(): void;
  decide(): void;
  open(id: string): Promise<boolean>;
  create(): void;
  all(): void;
}
/** How many covers the shelf holds. The rest are one click away in Projects. */
const SHELF = 5, LONGEST = 200;

/** The words around the place you stopped: the end of what you wrote there, without the source marks. */
export function lastWords(text: string, at: number): string {
  const start = frontmatterEnd(text) ?? 0, line = (from: string) => from.replace(/\{>>[\s\S]*?<<\}/g, '').replace(/\{==|==\}/g, '').replace(/^\s*(?:#+|>|[-*+])\s+/, '').replace(/[*_`]+/g, '').trim();
  const end = Math.max(start, text.indexOf('\n', at) < 0 ? text.length : text.indexOf('\n', at));
  const lines = (part: string) => part.split('\n').map(line).filter(words => /[\p{L}\p{N}]/u.test(words));
  const words = lines(text.slice(start, end)).pop() ?? lines(text.slice(end))[0] ?? '';
  if (words.length <= LONGEST) return words;
  const tail = words.slice(-LONGEST), sentence = /[.!?…]["”’')]*\s+(?=\S)/.exec(tail);
  return sentence && sentence.index < LONGEST / 2 ? tail.slice(sentence.index + sentence[0].length) : `… ${tail.slice(tail.indexOf(' ') + 1)}`;
}
/** The same book always gets the same cover. */
export function coverOf(id: string): number { let sum = 0; for (const letter of id) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0; return sum % 6; }

/** Home: one clear way back into the writing, and the shelf of books beside it. */
export function createHome(hooks: HomeHooks) {
  let dialog: HTMLDialogElement | null = null, view = 0, busy = false;
  function close() { view++; busy = false; dialog?.close?.(); dialog?.remove(); dialog = null; }
  const leave = (then: () => void) => () => { if (busy) return; close(); then(); };

  function open() {
    if (dialog) return;
    const node = el('dialog', '', 'home'), here = hooks.here(), current = ++view; node.setAttribute('aria-labelledby', 'home-title');
    const main = el('section', '', 'home-here'), title = el('h1', here.title || 'Your books'); title.id = 'home-title'; main.append(title);
    const status = el('p', '', 'home-status'); status.setAttribute('role', 'status');
    if (here.words) {
      const place = el('div', '', 'home-stopped'); place.append(el('p', here.scene ? `You stopped here, in “${here.scene}”` : 'You stopped here'), el('blockquote', here.words)); main.append(place);
    }
    const write = here.title ? button('Keep writing', leave(hooks.write), 'primary home-write') : null; if (write) main.append(write);
    if (here.today || here.waiting) {
      const foot = el('div', '', 'home-foot');
      if (here.today) {
        const {done, goal} = here.today, today = el('div', '', 'home-today'), words = el('p'), bar = el('div', '', 'home-bar'), fill = el('span');
        words.append(el('strong', done.toLocaleString()), ` of ${goal.toLocaleString()} words today`); fill.style.inlineSize = `${Math.min(100, Math.max(0, done / goal * 100))}%`; bar.setAttribute('aria-hidden', 'true'); bar.append(fill);
        today.append(words, bar); foot.append(today);
      }
      if (here.waiting) foot.append(button(here.waiting === 1 ? '1 edit to decide' : `${here.waiting} edits to decide`, leave(hooks.decide), 'home-decide'));
      main.append(foot);
    }
    main.append(status);
    const shelf = el('nav', '', 'home-shelf'), row = el('ul'); shelf.setAttribute('aria-label', 'Your books'); shelf.append(row);
    const slot = (child: HTMLElement) => { const item = el('li'); item.append(child); return item; };
    const add = withIcon(button('New book', leave(hooks.create), 'home-new'), 'add'); row.append(slot(add));
    shelf.append(button('All projects', leave(hooks.all), 'home-all'));

    async function go(book: HomeBook) {
      if (busy) return;
      if (book.id === here.id) { leave(hooks.write)(); return; }
      busy = true; node.setAttribute('aria-busy', 'true'); setText(status, `Opening ${book.name}…`);
      let opened = false, reason = '';
      try { opened = await hooks.open(book.id); } catch (error) { reason = ` ${error instanceof Error ? error.message : String(error)}`; }
      if (current !== view) return;
      busy = false; node.removeAttribute('aria-busy');
      if (opened) { close(); hooks.write(); } else setText(status, `“${book.name}” could not be opened.${reason} Your current writing is still here.`);
    }
    const cover = (book: HomeBook) => {
      const mine = book.id === here.id, look = button('', () => { void go(book); }, 'home-book'); look.dataset.cover = String(coverOf(book.id));
      look.setAttribute('aria-label', mine ? `${book.name}, the open book` : `Open ${book.name}`); look.title = book.name; look.append(el('span', book.name));
      if (mine) look.setAttribute('aria-current', 'true'); return slot(look);
    };
    void hooks.books().then(books => {
      if (current !== view) return;
      // The open book stands first and tallest.
      const order = [...books.filter(book => book.id === here.id), ...books.filter(book => book.id !== here.id)].slice(0, SHELF);
      row.prepend(...order.map(cover));
    }, () => { if (current === view) setText(status, 'Your other books cannot be listed right now. All projects may still open them.'); });

    node.append(main, shelf); node.addEventListener('cancel', event => { event.preventDefault(); leave(hooks.write)(); });
    dialog = node; hooks.root.append(node); if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    (write ?? add).focus();
  }
  return {open, close, get isOpen() { return dialog !== null; }, destroy: close};
}
