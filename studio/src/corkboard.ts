import './corkboard.css';

interface CorkboardHooks {
  root: HTMLElement;
  /** The live scene list. The board borrows it, so cards keep their menus, keys, previews and dragging. */
  panel: HTMLElement;
  /** Where the list lives when the board is closed. */
  home: HTMLElement;
  /** The tabs above the page and the strip below it. The board borrows both, so Plan looks like a place and not a pop-up. */
  chrome: {places: HTMLElement; spine: HTMLElement; restore(): void; changed(): void};
  project(): string;
  /** Brings the cards' word counts up to date, and says how long the whole plan is. */
  tally(): string;
  /** Where the keyboard goes when the board closes without opening a scene. */
  returnFocus(): HTMLElement | null;
}

/** The same cards as the sidebar, spread over the whole window. The page underneath stays exactly where it was. */
export function createCorkboard(hooks: CorkboardHooks) {
  const element = document.createElement('dialog'); element.className = 'corkboard'; element.setAttribute('aria-labelledby', 'corkboard-title');
  const head = document.createElement('header'); head.className = 'corkboard-head';
  const title = document.createElement('h2'); title.id = 'corkboard-title';
  // The usual status line is under the board, so results of a move are shown here too.
  const notice = document.createElement('p'); notice.className = 'corkboard-notice'; notice.setAttribute('role', 'status');
  const body = document.createElement('div'); body.className = 'corkboard-body';
  const total = document.createElement('p'); total.className = 'corkboard-total';
  head.append(title, notice, total); element.append(head, body);
  function count() { if (!element.open) return; const text = hooks.tally(); if (total.textContent !== text) total.textContent = text; }
  const HINT = 'Click a card to open it. Drag a card to move it, or use its ⋯ menu.';
  let opener: HTMLElement | null = null;

  function open() {
    if (element.open) return;
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    title.textContent = `Plan: ${hooks.project()}`; report(HINT);
    body.append(hooks.panel); head.prepend(hooks.chrome.places); element.append(hooks.chrome.spine); hooks.root.append(element);
    if (element.showModal) element.showModal(); else element.setAttribute('open', '');
    hooks.chrome.changed(); count();
    const card = body.querySelector<HTMLElement>('.scene-open[aria-current]') ?? body.querySelector<HTMLElement>('.scene-open');
    if (card) { card.focus({preventScroll: true}); card.closest('.tree-scene')?.scrollIntoView?.({block: 'center'}); } else hooks.chrome.places.querySelector<HTMLElement>('button')?.focus();
  }
  function close(restore = true) {
    if (!element.open) return;
    // Put the list back first: removing it from a closed dialog would drop its place.
    hooks.home.replaceChildren(hooks.panel); hooks.chrome.restore();
    if (element.close) element.close(); else element.removeAttribute('open');
    element.remove(); hooks.chrome.changed();
    if (restore) (opener?.isConnected && !opener.closest('[inert]') && opener !== document.body ? opener : hooks.returnFocus())?.focus({preventScroll: true});
    opener = null;
  }
  function report(message: string, error = false) {
    if (notice.textContent !== message) notice.textContent = message;
    notice.classList.toggle('error', error); notice.classList.toggle('is-hint', message === HINT);
  }
  /** Plain arrows walk from card to card, by where the cards are on screen. */
  function walk(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || !(event.target instanceof HTMLElement)) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || !event.target.matches('.scene-open')) return;
    const cards = [...body.querySelectorAll<HTMLElement>('.scene-open')], from = cards.indexOf(event.target);
    let next: HTMLElement | undefined;
    if (event.key === 'ArrowLeft') next = cards[from - 1];
    else if (event.key === 'ArrowRight') next = cards[from + 1];
    else {
      const here = event.target.getBoundingClientRect(), down = event.key === 'ArrowDown';
      const beyond = cards.map(card => ({card, box: card.getBoundingClientRect()})).filter(({box}) => down ? box.top > here.top + 4 : box.top < here.top - 4);
      const row = down ? Math.min(...beyond.map(({box}) => box.top)) : Math.max(...beyond.map(({box}) => box.top));
      next = beyond.filter(({box}) => Math.abs(box.top - row) < 4).sort((a, b) => Math.abs(a.box.left - here.left) - Math.abs(b.box.left - here.left))[0]?.card;
    }
    event.preventDefault(); if (!next) return;
    next.focus({preventScroll: true}); next.closest('.tree-scene')?.scrollIntoView?.({block: 'nearest'});
  }
  body.addEventListener('keydown', walk);
  element.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); if (!event.repeat) close(); }
  });
  element.addEventListener('cancel', event => { if (event.target !== element) return; event.preventDefault(); close(); });
  return {
    element, open, close, report, count,
    get isOpen() { return element.open; },
    /** Put the scene list wherever it belongs right now: on the board, or in the sidebar. */
    place() { if (element.open) { if (hooks.panel.parentElement !== body) body.replaceChildren(hooks.panel); count(); } else hooks.home.replaceChildren(hooks.panel); },
  };
}
