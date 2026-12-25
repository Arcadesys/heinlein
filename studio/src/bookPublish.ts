import './bookPublish.css';
import {createBookPages, EDITIONS, type EditionId, type PageStyle} from './bookPages';
import type {Document, DraftingState, LocalCore} from './localCore';
import {prepareMarkdownExport, type ExportScope, type SceneStart} from './markdownExport';
import {bookOf} from './spine';
import {button, el, setText} from './studioControls';

/** Every kind of file the publisher can make. The edition decides the main one. */
export const BOOK_FORMATS = [
  {id: 'pdf', label: 'PDF for a printer'},
  {id: 'epub', label: 'EPUB for e-readers'},
  {id: 'docx', label: 'Word document'},
  {id: 'html', label: 'Web page'},
  {id: 'text', label: 'Plain text'},
] as const;
export type BookFormat = typeof BOOK_FORMATS[number]['id'];
export interface PublishSpec {title: string; author: string; rights: string; formats: BookFormat[]; folderName: string; brandingApproved: boolean; text: string; edition?: 'paperback' | 'large-print'; style?: PageStyle}
export interface PublishResult {folder: string; files: string[]}
type StyleId = PageStyle | 'own';
interface Remembered {title?: string; author?: string; rights?: string; formats?: BookFormat[]; brandingApproved?: boolean; edition?: EditionId; style?: StyleId; sceneTitles?: boolean}

const KEY = 'heinlein.publish.v1:';
function recall(project: string): Remembered {
  try {const raw = localStorage.getItem(KEY + project); return raw ? JSON.parse(raw) as Remembered : {};} catch {return {};}
}
function remember(project: string, value: Remembered) {
  try {localStorage.setItem(KEY + project, JSON.stringify(value));} catch {/* per-viewer convenience only */}
}
const pad = (n: number) => String(n).padStart(2, '0');
/** A new, dated folder name each time, so a publish never replaces an earlier book. */
export function bookFolderName(title: string, now = new Date()): string {
  const safe = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'Book';
  return `${safe} — published ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** What Publish borrows from the window, so making the book looks like a place in it and not a pop-up. */
export interface PublishPlace {
  /** Take the tabs and the strip into this node. */
  enter(node: HTMLElement): void;
  /** Give them back to the page. */
  leave(restore: boolean): void;
  /** The scene open for writing, where the pages open too. */
  current(): string | null;
  /** The scene on the page being shown, or null on the first pages. */
  turned(path: string | null): void;
  /** Edits still waiting for a decision. */
  waiting(): number;
  decide(): void;
  write(path: string): void;
}
interface Choice<T extends string> {id: T; label: string; detail?: string}

/** One answer out of a few. The chosen one is filled in and ticked, so it never depends on colour. */
function choices<T extends string>(title: string, options: readonly Choice<T>[], value: T, pick: (id: T) => void) {
  const element = el('fieldset', '', 'publish-choices'); element.append(el('legend', title));
  for (const {id, label, detail} of options) {
    const row = el('label', '', 'publish-choice'), input = el('input'), words = el('span');
    input.type = 'radio'; input.name = `publish-${title}`; input.value = id; input.checked = id === value;
    input.addEventListener('change', () => { if (input.checked) pick(id); });
    words.append(el('strong', label)); if (detail) words.append(' ', el('span', detail));
    row.append(input, words); element.append(row);
  }
  return element;
}

/**
 * Publish: the book as it will print, with the few choices that change it beside the pages.
 * Reads current editor text in Library order (reference sheets excluded) and hands it to the
 * native host, which runs the Heinlein publisher and writes a NEW folder. No source file is written.
 */
export function createBookPublish(core: LocalCore, hooks: {
  root: HTMLElement;
  snapshot(): {repositoryId: string; state: DraftingState | null; buffers: Map<string, Document>} | null;
  report(message: string, error?: boolean): void;
  place: PublishPlace;
}) {
  const supported = Boolean(core.publishBook);
  let shown: {node: HTMLDialogElement; pages: ReturnType<typeof createBookPages>; ready(): void; say(message: string, error?: boolean): void} | null = null;
  let version = 0, making = false;

  /** Leaving never stops a book that is being made. The result is told wherever the writer is by then. */
  function close(restore = true) {
    if (!shown) return;
    const {node, pages} = shown; version++; shown = null;
    hooks.place.leave(restore); pages.destroy(); node.close?.(); node.remove();
  }
  function open(project: string) {
    if (shown || !core.publishBook) return;
    const snapshot = hooks.snapshot();
    if (!snapshot) { hooks.report('Resolve the open recovery or file operation before publishing.', true); return; }
    const current = ++version, start = hooks.place.current(), book = snapshot.state ? bookOf(snapshot.state, start) : null;
    const scope: ExportScope = book ? {kind: 'group', id: book.id} : {kind: 'project'}, key = book ? `${project}/${book.id}` : project;
    const saved = recall(key);
    // A writer who has published before keeps the design and the scene names that book had.
    const before = Boolean(saved.formats && !saved.edition);
    let edition: EditionId = saved.edition && saved.edition in EDITIONS ? saved.edition : 'paperback';
    let style: StyleId = saved.style ?? (saved.brandingApproved ? 'free-play' : 'plain'), sceneTitles = saved.sceneTitles ?? before, ownDesign = false;
    let starts: readonly SceneStart[] = [], text = '', asked = 0;
    const main = (): BookFormat => edition === 'e-reader' ? 'epub' : 'pdf';
    const extra = new Set<BookFormat>(saved.formats ?? []); if (!before) extra.delete(main());

    const node = el('dialog', '', 'book-publish'); node.setAttribute('aria-label', 'Publish');
    const pages = createBookPages(path => hooks.place.turned(path));
    const area = el('div', '', 'publish-main'), side = el('section', '', 'publish-side'), scroll = el('div', '', 'publish-scroll'); side.setAttribute('aria-label', 'Your book');
    const cover = el('p', 'Setting your pages…', 'publish-setting'); cover.setAttribute('role', 'status'); pages.element.prepend(cover);

    const editionBox = el('div'), styleBox = el('div'), styleNote = el('p', 'These pages show the plain style. The finished file uses your own design.', 'publish-note');
    const names = el('details', '', 'publish-fold'), more = el('details', '', 'publish-fold');
    const field = (label: string, value: string, max: number) => {
      const wrap = el('label', label), input = el('input'); input.type = 'text'; input.value = value; input.maxLength = max; wrap.append(input);
      input.addEventListener('input', () => { pages.name(title.input.value.trim(), author.input.value.trim(), rights.input.value.trim()); refreshChecks(); }); return {wrap, input};
    };
    const title = field('Book title', saved.title || book?.title || project, 200), author = field('Author', saved.author ?? '', 200), rights = field('Rights statement (optional)', saved.rights ?? '', 2000);
    names.append(el('summary', 'Title and author'), title.wrap, author.wrap, rights.wrap);
    const also = el('fieldset', '', 'publish-choices');
    function drawAlso() {
      also.replaceChildren(el('legend', 'Also make'));
      for (const format of BOOK_FORMATS) {
        if (format.id === main()) continue;
        const row = el('label', '', 'publish-choice'), box = el('input'); box.type = 'checkbox'; box.checked = extra.has(format.id);
        box.addEventListener('change', () => { if (box.checked) extra.add(format.id); else extra.delete(format.id); });
        row.append(box, el('span', format.label)); also.append(row);
      }
    }
    const between = choices('Between scenes', [{id: 'mark', label: 'A break mark'}, {id: 'titles', label: 'The scene’s title'}], sceneTitles ? 'titles' : 'mark', id => { sceneTitles = id === 'titles'; void prepare(); });
    more.append(el('summary', 'More choices'), between, also);

    const checks = el('section', '', 'publish-checks'), list = el('ul'); checks.append(el('h2', 'Before you print'), list);
    const status = el('p', '', 'publish-status'); status.setAttribute('role', 'status');
    const make = button('Make the book', () => { void build(); }, 'primary publish-make');
    const say = (message: string, error = false) => { setText(status, message); status.classList.toggle('error', error); };
    const ready = () => { make.disabled = making; setText(make, making ? 'Making your book…' : 'Make the book'); node.setAttribute('aria-busy', String(making)); };

    function design() { pages.design(edition, style === 'free-play' ? 'free-play' : 'plain'); styleNote.hidden = style !== 'own'; }
    function drawChoices() {
      editionBox.replaceChildren(choices('Edition', (Object.keys(EDITIONS) as EditionId[]).map(id => ({id, label: EDITIONS[id].label, detail: id === 'paperback' && style === 'own' ? 'the size in your design' : EDITIONS[id].detail})), edition, id => { edition = id; design(); drawAlso(); }));
      styleBox.replaceChildren(choices<StyleId>('Style', [{id: 'plain', label: 'Plain'}, {id: 'free-play', label: 'Free Play', detail: 'with its imprint page'}, ...(ownDesign ? [{id: 'own' as const, label: 'This project’s own design'}] : [])], style, id => { style = id; design(); drawChoices(); styleBox.querySelector<HTMLElement>('input:checked')?.focus(); }), styleNote);
    }
    function refreshChecks() {
      const rows: HTMLElement[] = [], waiting = hooks.place.waiting(), unwritten = starts.filter(scene => scene.empty);
      const row = (label: string, action: string, run: () => void) => { const item = el('li'), node = button('', run, 'publish-check'); node.append(el('span', label), ' ', el('strong', action)); item.append(node); rows.push(item); };
      if (waiting) row(waiting === 1 ? '1 edit to decide' : `${waiting} edits to decide`, 'Decide', () => { close(false); hooks.place.decide(); });
      for (const scene of unwritten.slice(0, 3)) row(`“${scene.title}” is not written yet`, 'Write', () => { close(false); hooks.place.write(scene.path); });
      if (unwritten.length > 3) rows.push(el('li', `${unwritten.length - 3} more scenes are not written yet.`));
      if (!author.input.value.trim()) row('No author name yet', 'Add', () => { names.open = true; author.input.focus(); });
      if (!rows.length) rows.push(el('li', 'Nothing is waiting. Your book is ready to make.'));
      // Typing a name must not rebuild the list under the pointer when nothing in it changed.
      if (rows.map(item => item.textContent).join('\n') !== [...list.children].map(item => item.textContent).join('\n')) list.replaceChildren(...rows);
    }
    const contents = () => prepareMarkdownExport(core, snapshot!.repositoryId, title.input.value.trim() || project, scope, snapshot!.state, snapshot!.buffers, {sceneBreaks: !sceneTitles});
    async function prepare() {
      const ask = ++asked;
      try {
        // The lines break where the printed ones do only once the book's own letters are here.
        const [prepared] = await Promise.all([contents(), document.fonts && Promise.all(['400 16px Lora', 'italic 400 16px Lora', '700 16px Lora', '300 16px Inter', '400 16px Inter'].map(font => document.fonts.load(font))).catch(() => [])]);
        if (current !== version || ask !== asked) return;
        starts = prepared.starts ?? []; const first = !text; text = prepared.text; cover.hidden = true;
        design(); pages.show({text, starts, title: title.input.value.trim(), author: author.input.value.trim(), rights: rights.input.value.trim()});
        if (first && start) pages.showScene(start);
        refreshChecks();
      } catch (error) {
        if (current !== version || ask !== asked) return;
        cover.hidden = false; setText(cover, `The pages cannot be shown yet. ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    async function build() {
      const bookTitle = title.input.value.trim();
      if (making) return;
      if (!bookTitle) { names.open = true; say('Add a book title first.', true); title.input.focus(); return; }
      const formats = [main(), ...BOOK_FORMATS.map(format => format.id).filter(id => id !== main() && extra.has(id))];
      const byline = author.input.value.trim(), rightsLine = rights.input.value.trim();
      remember(key, {title: bookTitle, author: byline, rights: rightsLine, formats, edition, style, sceneTitles, brandingApproved: style !== 'plain'});
      const spec: PublishSpec = {title: bookTitle, author: byline, rights: rightsLine, formats, folderName: bookFolderName(bookTitle), brandingApproved: style !== 'plain', text: '',
        ...(style === 'own' ? edition === 'large-print' ? {edition} : {} : {edition: edition === 'large-print' ? 'large-print' as const : 'paperback' as const, style})};
      const tell = (message: string, error = false) => { if (shown) shown.say(message, error); else hooks.report(message, error); };
      making = true; ready(); say('This can take up to a minute. You choose where the new folder goes.');
      try {
        spec.text = (await contents()).text;
        const result = await core.publishBook!(snapshot!.repositoryId, spec);
        tell(result ? `Your book is ready. ${result.files.length} ${result.files.length === 1 ? 'file is' : 'files are'} in “${result.folder}”.` : 'Canceled. Nothing was written.');
      } catch (error) { tell(`The book was not made. ${error instanceof Error ? error.message : String(error)}`, true); }
      finally { making = false; shown?.ready(); }
    }

    scroll.append(editionBox, styleBox, checks, names, more);
    side.append(scroll, status, make); area.append(pages.element, side); node.append(area);
    node.addEventListener('cancel', event => { if (event.target !== node) return; event.preventDefault(); close(); });
    shown = {node, pages, ready, say};
    drawChoices(); drawAlso(); refreshChecks(); design(); ready();
    hooks.place.enter(node); hooks.root.append(node); if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    hooks.place.turned(start); pages.element.focus({preventScroll: true});
    void prepare();
    void core.hasBookDesign?.(snapshot.repositoryId).then(own => {
      if (!own || current !== version) return;
      ownDesign = true; if (before && saved.brandingApproved) style = 'own';
      drawChoices(); design();
    }, () => {/* Without an answer the two usual styles are offered. */});
  }
  return {open, close, supported, get isOpen() { return shown !== null; }, showScene(path: string) { shown?.pages.showScene(path); }, destroy: () => close(false)};
}
