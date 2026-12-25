import './bookPages.css';
import type {SceneStart} from './markdownExport';
import {renderMarkdown} from './markdownReader';
import {el} from './studioControls';

/** Inches and points, the same numbers the publisher prints from (heinlein/studio_publish.py, templates/print.html.j2). */
export const EDITIONS = {
  paperback: {label: 'Paperback', detail: '5 by 8 inches', width: 5, height: 8, points: 11, leading: 1.6},
  'large-print': {label: 'Large print', detail: '6 by 9 inches, 16 point', width: 6, height: 9, points: 16, leading: 1.65},
  'e-reader': {label: 'E-reader', detail: 'EPUB file', width: 4.5, height: 6.5, points: 12, leading: 1.6},
} as const;
export type EditionId = keyof typeof EDITIONS;
export type PageStyle = 'plain' | 'free-play';
const INCH = 96, SIDE = .7, TOP = .85;
export interface BookText {text: string; starts: readonly SceneStart[]; title: string; author: string; rights: string}

/** The marks a book is printed with. The publisher makes the same changes, so the pages show them too. */
export function printed(text: string, before = ''): string {
  return text.replace(/---/g, '—').replace(/--/g, '–').replace(/\.\.\./g, '…')
    .replace(/(["'])/g, (mark, _q, at: number, all: string) => {
      const last = at ? all[at - 1] : before, opens = !last || /[\s(\[{—–“‘]/.test(last);
      return mark === '"' ? opens ? '“' : '”' : opens ? '‘' : '’';
    });
}
/** The story as the publisher sees it: no source marks, printed punctuation, and the first paragraph of each chapter marked. */
export function bookBody({text, starts}: Pick<BookText, 'text' | 'starts'>): HTMLElement {
  const {content, blocks} = renderMarkdown(text, [{from: 0, to: text.length}], [], undefined, false);
  content.className = 'book-body'; content.lang = 'en-US';
  // The book's name has a page of its own.
  if (content.firstElementChild?.matches('.md-heading-1')) content.firstElementChild.remove();
  content.querySelectorAll('.md-author-comment,.md-redpen-delimiter').forEach(node => node.remove());
  for (const block of content.querySelectorAll('p,h3,h4,h5,h6,li')) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT); let before = '';
    while (walker.nextNode()) { const node = walker.currentNode as Text, raw = node.data; if (!node.parentElement!.closest('code')) node.data = printed(raw, before); before = raw.slice(-1) || before; }
  }
  for (const heading of content.querySelectorAll('.md-heading-2')) if (heading.nextElementSibling?.tagName === 'P') heading.nextElementSibling.classList.add('book-first');
  content.querySelector('.md-heading-2')?.classList.add('book-opening');
  content.querySelector('p')?.classList.add('book-first');
  let next = 0;
  for (const {element, from} of blocks) while (next < starts.length && from >= starts[next].at) { if (element.isConnected || content.contains(element)) element.dataset.scene = `${element.dataset.scene ? `${element.dataset.scene}\n` : ''}${starts[next].path}`; next++; }
  return content;
}

/** Real pages on screen: the browser lays the whole book out at its printed size, then shows the pages two at a time. */
export function createBookPages(turned: (path: string | null) => void) {
  const element = el('section', '', 'book-pages'); element.setAttribute('aria-label', 'Book pages'); element.tabIndex = 0;
  const stage = el('div', '', 'book-stage'), spread = el('div', '', 'book-spread');
  const flowBox = el('div', '', 'book-flow-box'), flow = el('div', '', 'book-flow'); flowBox.append(flow);
  const sheets = [el('div', '', 'book-sheet'), el('div', '', 'book-sheet')];
  spread.append(...sheets, flowBox); stage.append(spread);
  const bar = el('div', '', 'book-turn'), back = el('button', 'Back'), forward = el('button', 'Turn the page'), closer = el('button', 'Look closer'), where = el('p');
  for (const node of [back, forward, closer]) node.type = 'button';
  where.setAttribute('role', 'status'); const closerSays = () => { closer.textContent = close ? 'See two pages' : 'Look closer'; }; bar.append(back, where, forward, closer); element.append(stage, bar);

  // Someone who reads the app at very large text gets one big page to start with.
  let edition: EditionId = 'paperback', style: PageStyle = 'plain', book: BookText | null = null;
  let body = 0, page = 1, close = parseFloat(getComputedStyle(document.documentElement).fontSize) >= 24, single = false, scale = 1, sceneAt: {path: string; page: number}[] = [], asked: string | null = null;
  /** Cover, copyright and title pages come first, as in the finished file. */
  const front = () => edition === 'e-reader' ? 1 : 3;
  const total = () => front() + body + (style === 'free-play' && edition !== 'e-reader' ? 1 : 0);
  /** The left page of an open book is even. Page 1 stands alone on the right. */
  const left = () => single ? page : page - page % 2;

  function frontPage(number: number): HTMLElement | null {
    if (!book) return null;
    const kind = number === 1 ? 'cover' : edition !== 'e-reader' && number === 2 ? 'copyright' : edition !== 'e-reader' && number === 3 ? 'title' : number > front() + body && number <= total() ? 'end' : '';
    if (!kind) return null;
    const node = el('div', '', `book-front book-${kind}`);
    if (kind === 'cover') node.append(el('hr'), el('p', book.title, 'book-name'), el('p', book.author, 'book-author'));
    else if (kind === 'copyright') node.append(el('p', 'Colophon', 'book-eyebrow'), el('p', book.rights || `“${book.title}” © ${book.author}. All rights reserved.`), el('p', 'Set in Lora and Inter.'));
    else if (kind === 'title') node.append(el('p', book.title, 'book-name'), el('p', book.author ? `by ${book.author}` : '', 'book-by'), el('hr'));
    else node.append(el('p', 'FREE PLAY PUBLISHING', 'book-name'), el('p', 'Pay one coin. Get one story.', 'book-by'));
    return node;
  }
  function draw() {
    const {width, height} = EDITIONS[edition], w = width * INCH, h = height * INCH, last = total(), at = left(), shown = single ? [at] : [at, at + 1];
    spread.style.inlineSize = `${w * shown.length}px`; spread.style.blockSize = `${h}px`;
    sheets.forEach((sheet, index) => {
      const number = shown[index], real = number !== undefined && number >= 1 && number <= last;
      sheet.hidden = number === undefined; sheet.classList.toggle('book-none', !real); sheet.style.insetInlineStart = `${index * w}px`; sheet.style.inlineSize = `${w}px`;
      const matter = real ? frontPage(number) : null;
      sheet.replaceChildren(...(matter ? [matter] : real && edition !== 'e-reader' ? [el('span', String(number), 'book-folio')] : []));
    });
    // The story lies over the sheets, cut to the ones that carry story.
    const story = shown.map((number, index) => number > front() && number <= front() + body ? index : -1).filter(index => index >= 0);
    flowBox.hidden = !story.length;
    if (story.length) {
      flowBox.style.insetInlineStart = `${story[0] * w}px`; flowBox.style.inlineSize = `${story.length * w}px`;
      flow.style.transform = `translateX(${-(shown[story[0]] - front() - 1) * w}px)`;
    }
    const seen = shown.filter(number => number >= 1 && number <= last), about = edition === 'e-reader' ? 'Example page' : 'Page';
    const said = seen.length > 1 ? `${about}s ${seen[0]} and ${seen[1]} of about ${last}` : `${about} ${seen[0]} of about ${last}`;
    if (where.textContent !== said) where.textContent = said;
    back.disabled = at <= 1; forward.disabled = at + shown.length - 1 >= last;
    // Two scenes can begin on the same open pages. The one that was asked for is the one you are in.
    const wanted = sceneAt.find(item => item.path === asked && seen.includes(item.page));
    turned(wanted?.path ?? [...sceneAt].reverse().find(item => item.page <= seen[seen.length - 1])?.path ?? null);
  }
  /** Fit the open book to the room there is. Only the size on screen changes, never where a line ends. */
  function fit() {
    const {width, height} = EDITIONS[edition], w = width * INCH, h = height * INCH, wide = stage.clientWidth - 32, tall = stage.clientHeight - 32;
    if (wide <= 0) return;
    single = close || wide < Math.min(2 * w, 1.5 * tall * width / height);
    scale = close ? wide / w : Math.min(wide / (single ? w : 2 * w), Math.max(tall, 320) / h);
    spread.style.transform = `scale(${scale})`; stage.style.setProperty('--book-scale', String(scale)); stage.style.setProperty('--book-w', `${w * (single ? 1 : 2) * scale}px`); stage.style.setProperty('--book-h', `${h * scale}px`);
    stage.classList.toggle('book-close', close); draw();
  }
  function measure() {
    const {width, height, points, leading} = EDITIONS[edition], w = width * INCH, h = height * INCH;
    element.dataset.edition = edition; element.dataset.style = style;
    const set = (name: string, value: string) => element.style.setProperty(name, value);
    set('--page-w', `${w}px`); set('--page-h', `${h}px`); set('--text-w', `${w - 2 * SIDE * INCH}px`); set('--text-h', `${h - 2 * TOP * INCH}px`);
    set('--page-side', `${SIDE * INCH}px`); set('--page-top', `${TOP * INCH}px`); set('--page-type', `${points}pt`); set('--page-leading', String(leading));
    flowBox.hidden = false;
    body = Math.max(1, Math.round((flow.scrollWidth + 2 * SIDE * INCH) / w));
    const origin = flow.getBoundingClientRect(), size = origin.width / (w - 2 * SIDE * INCH) || 1;
    sceneAt = [...flow.querySelectorAll<HTMLElement>('[data-scene]')].flatMap(node => {
      const at = front() + 1 + Math.max(0, Math.floor(((node.getClientRects()[0]?.left ?? origin.left) - origin.left) / size / w + .01));
      return node.dataset.scene!.split('\n').map(path => ({path, page: at}));
    });
  }
  /** Close up, start at the first words and not at the empty paper above them. */
  function toWords() {
    stage.scrollTop = 0; if (!close) return;
    const view = stage.getBoundingClientRect(), box = flowBox.getBoundingClientRect(), blocks = flowBox.hidden ? sheets[0].querySelectorAll('p') : flow.querySelectorAll('p,h3,h4,h5,h6,hr,li');
    let top = Infinity;
    for (const block of blocks) for (const at of block.getClientRects()) if (at.width && (flowBox.hidden || (at.left < box.right && at.right > box.left))) top = Math.min(top, at.top + parseFloat(getComputedStyle(block).paddingTop) * scale);
    if (top < Infinity) stage.scrollTop = Math.max(0, top - view.top - 32);
  }
  function go(to: number) { asked = null; page = Math.max(1, Math.min(total(), to)); draw(); toWords(); }
  function turn(by: 1 | -1) { if (by > 0 ? !forward.disabled : !back.disabled) go(single ? page + by : left() + (by > 0 ? 2 : -1)); }
  back.onclick = () => turn(-1); forward.onclick = () => turn(1);
  closer.onclick = () => { close = !close; page = Math.max(1, left()); closerSays(); fit(); toWords(); };
  element.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const by = event.key === 'ArrowRight' || event.key === 'PageDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'PageUp' ? -1 : 0;
    if (by) { event.preventDefault(); turn(by); }
    else if (close && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); stage.scrollTop += (event.key === 'ArrowDown' ? .4 : -.4) * stage.clientHeight; }
  });
  closerSays();
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (book) fit(); }); resized?.observe(stage);
  /** Lay the book out again and stay with the same scene. */
  function layout() { const here = asked ?? [...sceneAt].reverse().find(item => item.page <= page)?.path; measure(); if (here && page > front()) showScene(here); else page = Math.min(page, total()); fit(); toWords(); }
  function showScene(path: string) { const at = sceneAt.find(item => item.path === path)?.page; if (at) { page = at; asked = path; if (book) { draw(); toWords(); } } }
  return {
    element,
    show(next: BookText) { book = next; flow.replaceChildren(bookBody(next)); layout(); },
    /** Names on the first pages, without laying the story out again. */
    name(title: string, author: string, rights: string) { if (book) { book = {...book, title, author, rights}; draw(); } },
    design(nextEdition: EditionId, nextStyle: PageStyle) { if (edition === nextEdition && style === nextStyle && body) return; edition = nextEdition; style = nextStyle; if (book) layout(); },
    showScene, layout, get pages() { return total(); },
    destroy() { resized?.disconnect(); element.remove(); },
  };
}
