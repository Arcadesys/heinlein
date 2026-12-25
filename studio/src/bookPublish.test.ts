// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {bookFolderName, createBookPublish, type PublishSpec} from './bookPublish';
import type {Document, DraftingState, LocalCore} from './localCore';

const doc = (path: string, text = `Saved text of ${path} — 🐺\n`): Document => ({path, text, contentHash: 'hash', sizeBytes: text.length, frontmatter: null, generatedCompatibility: false});
const state: DraftingState = {manifestPath: 'ms/manuscript.json', project: 'Book', revision: 'r',
  groups: [{id: 'g', title: 'Act one'}],
  scenes: [{id: 'a', title: 'First', path: 'ms/a.md', groupId: 'g'}, {id: 'b', title: 'Second', path: 'ms/b.md', groupId: 'g'}],
  referenceSheets: [{id: 'ref', title: 'Reference notes', path: 'ms/ref.md', groupId: 'g', reference: true}],
  library: [{id: 'g', kind: 'group', parentId: null}, {id: 'a', kind: 'scene', parentId: 'g'}, {id: 'b', kind: 'scene', parentId: 'g'}], untrackedPaths: [], missingPaths: []};

const place = () => ({enter: vi.fn(), leave: vi.fn(), current: () => 'ms/b.md', turned: vi.fn(), waiting: () => 2, decide: vi.fn(), write: vi.fn()});
function setup(publishBook: ReturnType<typeof vi.fn> = vi.fn(async () => ({folder: 'Book — published', files: ['book.pdf']})), extra: Partial<LocalCore> = {}, shape = state) {
  const core = {readDocument: vi.fn(async (_id: string, path: string) => doc(path)), saveDocument: vi.fn(), stageRecovery: vi.fn(), publishBook, ...extra} as unknown as LocalCore;
  const report = vi.fn(), borrowed = place();
  // The open editor buffer has unsaved text; Publish must use it.
  const buffers = new Map([['ms/a.md', doc('ms/a.md', 'Live unsaved words. {>>private<<}\n')]]);
  const publish = createBookPublish(core, {root: document.body, snapshot: () => ({repositoryId: 'repo', state: structuredClone(shape), buffers}), report, place: borrowed});
  return {core, report, publish, publishBook, place: borrowed};
}
const q = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const make = () => q<HTMLButtonElement>('.publish-make');
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
const row = (label: string) => [...document.querySelectorAll<HTMLElement>('.publish-choice')].find(node => node.textContent!.startsWith(label))!;
const pick = (label: string) => { const input = row(label).querySelector('input')!; input.click(); };
const field = (label: string) => [...document.querySelectorAll<HTMLElement>('.publish-fold > label')].find(node => node.textContent === label)!.querySelector('input')!;
const type = (label: string, value: string) => { const input = field(label); input.value = value; input.dispatchEvent(new Event('input')); };
const sent = (publishBook: ReturnType<typeof vi.fn>, call = 0) => publishBook.mock.calls[call][1] as PublishSpec;

beforeEach(() => {
  document.body.replaceChildren(); localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {this.setAttribute('open', '');};
  HTMLDialogElement.prototype.close = function () {this.removeAttribute('open');};
});
afterEach(() => {vi.restoreAllMocks();});

describe('Publish', () => {
  it('makes a plain paperback from live text in Library order, with a break between scenes and nothing saved', async () => {
    const {core, publish, publishBook} = setup();
    publish.open('Book'); await settle(); type('Author', 'Example Author'); make().click(); await settle();
    const spec = sent(publishBook);
    expect(publishBook.mock.calls[0][0]).toBe('repo');
    expect(spec).toMatchObject({formats: ['pdf'], title: 'Book', author: 'Example Author', brandingApproved: false, edition: 'paperback', style: 'plain'});
    expect(spec.text).toBe('# Book\n\n## Act one\n\nLive unsaved words.\n\n\n***\n\nSaved text of ms/b.md — 🐺\n\n\n');
    expect(spec.folderName).toMatch(/^Book — published \d{4}-\d\d-\d\d \d{4}$/);
    expect(core.readDocument).not.toHaveBeenCalledWith('repo', 'ms/a.md');
    expect(core.saveDocument).not.toHaveBeenCalled(); expect(core.stageRecovery).not.toHaveBeenCalled();
    expect(q('.publish-status').textContent).toBe('Your book is ready. 1 file is in “Book — published”.');
    expect(publish.isOpen).toBe(true);
  });
  it('sends the chosen edition, style and other files, and remembers them', async () => {
    const {publish, publishBook} = setup();
    publish.open('Book'); await settle();
    pick('Large print'); pick('Free Play'); pick('Word document'); pick('The scene’s title'); make().click(); await settle();
    expect(sent(publishBook)).toMatchObject({formats: ['pdf', 'docx'], edition: 'large-print', style: 'free-play', brandingApproved: true});
    expect(sent(publishBook).text).toContain('### Second');
    publish.close(); expect(publish.isOpen).toBe(false);
    publish.open('Book'); await settle(); make().click(); await settle();
    expect(sent(publishBook, 1)).toMatchObject({formats: ['pdf', 'docx'], edition: 'large-print', style: 'free-play'});
    pick('E-reader'); expect(row('EPUB for e-readers')).toBeUndefined(); make().click(); await settle();
    expect(sent(publishBook, 2).formats).toEqual(['epub', 'docx']);
  });
  it('keeps the design of a book published before editions existed', async () => {
    localStorage.setItem('heinlein.publish.v1:Book', JSON.stringify({title: 'Kept', author: 'A', formats: ['pdf', 'epub'], brandingApproved: true}));
    const {publish, publishBook} = setup(undefined, {hasBookDesign: async () => true});
    publish.open('Book'); await settle(); make().click(); await settle();
    const spec = sent(publishBook);
    expect(spec).toMatchObject({title: 'Kept', formats: ['pdf', 'epub'], brandingApproved: true}); expect(spec.text).toContain('### First');
    expect('style' in spec).toBe(false); expect('edition' in spec).toBe(false);
  });
  it('lists what is still waiting, and goes there', async () => {
    const {publish, place} = setup(undefined, {readDocument: async (_id, path) => doc(path, '\n')});
    publish.open('Book'); await settle();
    const rows = () => [...document.querySelectorAll<HTMLElement>('.publish-checks li')].map(node => node.textContent);
    expect(rows()).toEqual(['2 edits to decide Decide', '“Second” is not written yet Write', 'No author name yet Add']);
    type('Author', 'A'); expect(rows()).toHaveLength(2);
    q<HTMLButtonElement>('.publish-check').click(); expect(place.decide).toHaveBeenCalled(); expect(publish.isOpen).toBe(false); expect(place.leave).toHaveBeenCalledWith(false);
    publish.open('Book'); await settle(); document.querySelectorAll<HTMLButtonElement>('.publish-check')[1].click(); expect(place.write).toHaveBeenCalledWith('ms/b.md');
  });
  it('publishes only the open book of a project that holds several', async () => {
    const series: DraftingState = {...state, groups: [...state.groups, {id: 'one', title: 'Book One'}, {id: 'two', title: 'Book Two'}, {id: 'h', title: 'Other act'}],
      scenes: [...state.scenes, {id: 'c', title: 'Third', path: 'ms/c.md', groupId: 'h'}], referenceSheets: [],
      library: [{id: 'one', kind: 'group', parentId: null}, {id: 'g', kind: 'group', parentId: 'one'}, {id: 'a', kind: 'scene', parentId: 'g'}, {id: 'b', kind: 'scene', parentId: 'g'},
        {id: 'two', kind: 'group', parentId: null}, {id: 'h', kind: 'group', parentId: 'two'}, {id: 'c', kind: 'scene', parentId: 'h'}]};
    const {publish, publishBook} = setup(undefined, {}, series);
    publish.open('Series'); await settle(); make().click(); await settle();
    expect(sent(publishBook).title).toBe('Book One'); expect(sent(publishBook).text).toContain('## Act one'); expect(sent(publishBook).text).not.toContain('ms/c.md');
  });
  it('says plainly when the folder picker is canceled or the build fails', async () => {
    const {publish} = setup(vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce('PDF conversion failed. Check Chrome.'));
    publish.open('Book'); await settle(); make().click(); await settle();
    expect(q('.publish-status').textContent).toBe('Canceled. Nothing was written.');
    make().click(); await settle(); expect(q('.publish-status').textContent).toContain('PDF conversion failed'); expect(make().disabled).toBe(false);
  });
  it('goes on making the book when the writer leaves, and tells them where they are', async () => {
    let done!: (value: unknown) => void; const {publish, report} = setup(vi.fn(() => new Promise(resolve => { done = resolve; })));
    publish.open('Book'); await settle(); make().click(); await settle(); expect(make().disabled).toBe(true); expect(make().textContent).toBe('Making your book…');
    publish.close(); done({folder: 'Book — published', files: ['a.pdf', 'b.epub']}); await settle();
    expect(report).toHaveBeenCalledWith('Your book is ready. 2 files are in “Book — published”.', false);
  });
  it('shows why the pages cannot be drawn', async () => {
    const {publish} = setup(undefined, {readDocument: async (_id, path) => doc(path, 'Oops {>>unclosed')});
    publish.open('Book'); await settle(); expect(q('.publish-setting').textContent).toContain('unfinished comment');
  });
  it('makes a safe, dated folder name', () => {
    expect(bookFolderName('A/B: "Draft"?', new Date(2026, 10, 21, 9, 5))).toBe('A-B- -Draft-- — published 2026-11-21 0905');
    expect(bookFolderName('...', new Date(2026, 0, 2, 3, 4))).toBe('Book — published 2026-01-02 0304');
  });
});
