// @vitest-environment jsdom
import {beforeEach, expect, it, vi} from 'vitest';
import {coverOf, createHome, lastWords, type HomeHere} from './home';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => {
  document.body.replaceChildren();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
function setup(here: Partial<HomeHere> = {}, open = vi.fn(async () => true)) {
  const hooks = {root: document.body, books: async () => [{id: 'b', name: 'Second'}, {id: 'a', name: 'First'}], write: vi.fn(), decide: vi.fn(), open, create: vi.fn(), all: vi.fn(),
    here: (): HomeHere => ({id: 'a', title: 'First', scene: 'The storeroom', words: 'She said so.', today: {done: 412, goal: 1000}, waiting: 4, ...here})};
  const home = createHome(hooks); home.open(); return {home, hooks};
}
const button = (label: string) => [...document.querySelectorAll('button')].find(node => (node.getAttribute('aria-label') ?? node.textContent) === label)!;

it('says where you stopped, and Enter goes straight back', async () => {
  const {hooks} = setup(); await tick();
  expect(document.querySelector('.home-stopped')!.textContent).toBe('You stopped here, in “The storeroom”She said so.');
  expect(document.querySelector('.home-today')!.textContent).toBe('412 of 1,000 words today');
  expect([...document.querySelectorAll('.home-shelf li')].map(node => node.textContent)).toEqual(['First', 'Second', 'New book']);
  expect(document.activeElement).toBe(button('Keep writing')); button('Keep writing').click();
  expect(hooks.write).toHaveBeenCalledOnce(); expect(document.querySelector('.home')).toBeNull();
});
it('opens another book from the shelf, and says so when it cannot', async () => {
  const open = vi.fn<(id: string) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true), {home, hooks} = setup({}, open as never); await tick();
  button('Open Second').click(); await tick(); expect(document.querySelector('.home-status')!.textContent).toBe('“Second” could not be opened. Your current writing is still here.');
  button('Open Second').click(); await tick(); expect(open).toHaveBeenCalledWith('b'); expect(home.isOpen).toBe(false); expect(hooks.write).toHaveBeenCalledOnce();
});
it('leaves out what there is nothing to say about', () => {
  setup({title: '', words: '', today: null, waiting: 0}); expect(document.querySelector('h1')!.textContent).toBe('Your books');
  expect(document.querySelector('.home-stopped,.home-foot,.home-write')).toBeNull();
});
it('quotes the line you stopped on, as a reader would see it', () => {
  const text = '---\ntitle: x\n---\nFirst line.\n\nThe *second* line{>>a note<<} stops.\n\n\nThird.';
  expect(lastWords(text, text.indexOf('second'))).toBe('The second line stops.');
  expect(lastWords(text, text.indexOf('Third') - 1)).toBe('The second line stops.');
  expect(lastWords(text, 0)).toBe('First line.'); expect(lastWords('', 0)).toBe('');
  const long = lastWords(`${'A long sentence that goes on. '.repeat(20)}The end.`, 5); expect(long.length).toBeLessThan(202); expect(long).toMatch(/^A long sentence.*The end\.$/);
});
it('keeps a cover the same', () => { expect(coverOf('novel')).toBe(coverOf('novel')); expect(coverOf('novel')).toBeLessThan(6); });
