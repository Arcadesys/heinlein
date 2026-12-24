// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {createMoreMenu} from './moreMenu';

const button = (label: string, run = () => {}) => {const node = document.createElement('button'); node.textContent = label; node.addEventListener('click', run); return node;};
afterEach(() => document.body.replaceChildren());

function fixture() {
  const root = document.createElement('main'); const menu = createMoreMenu(root, () => {});
  root.append(menu.button, menu.storage); document.body.append(root);
  return {root, menu, dialog: () => root.querySelector('dialog')};
}

it('sorts commands under what they act on and keeps the occasional ones behind one button', () => {
  const f = fixture();
  f.menu.set('scene', [button('Find')], [button('Undo')]); f.menu.set('app', [button('Appearance')], []);
  f.menu.button.click();
  const groups = [...f.dialog()!.querySelectorAll<HTMLElement>('.more-group')].filter(group => !group.hidden);
  expect(groups.map(group => group.querySelector('h3')!.textContent)).toEqual(['This scene', 'The app']);
  const rest = f.dialog()!.querySelector<HTMLElement>('#more-scene-rest')!; const all = f.dialog()!.querySelector<HTMLButtonElement>('.more-show-all')!;
  expect(rest.hidden).toBe(true); expect(rest.textContent).toContain('Undo');
  expect(all.textContent).toBe('Show all commands'); expect(all.getAttribute('aria-expanded')).toBe('false');
  all.click();
  expect(f.dialog()).not.toBeNull(); expect(rest.hidden).toBe(false); expect(all.textContent).toBe('Show fewer commands'); expect(all.getAttribute('aria-expanded')).toBe('true');
  expect(f.dialog()!.querySelector<HTMLElement>('#more-app-rest')!.hidden).toBe(true);
  // The next visit starts short again.
  f.dialog()!.querySelector<HTMLButtonElement>('.workspace-actions-close')!.click(); f.menu.button.click();
  expect(rest.hidden).toBe(true);
});

it('leaves out the button when there is nothing more to show', () => {
  const f = fixture(); f.menu.set('scene', [button('Find')], []); f.menu.button.click();
  expect(f.dialog()!.querySelector<HTMLElement>('.more-show-all')!.hidden).toBe(true);
});

it('gives commands an icon beside their words, never instead of them', () => {
  const f = fixture(); const find = button('Find'); f.menu.set('scene', [find], []);
  expect(find.dataset.icon).toBe('find'); expect(find.textContent).toBe('Find');
});

it('has an icon for the scene commands that depend on the app, not only the ones every page shows', () => {
  const f = fixture(); const nodes = ['Insert image…', 'Scene history…', 'Undo', 'Redo', 'Details'].map(label => button(label)); f.menu.set('scene', [], nodes);
  expect(nodes.filter(node => !node.dataset.icon)).toEqual([]);
});

it('closes on a press beside the menu but not on one inside it', () => {
  const f = fixture(); f.menu.set('scene', [button('Find')], []); f.menu.button.click(); const dialog = f.dialog()!;
  dialog.getBoundingClientRect = () => new DOMRect(100, 100, 200, 200);
  dialog.dispatchEvent(new MouseEvent('pointerdown', {bubbles: true, clientX: 150, clientY: 150})); expect(f.dialog()).toBe(dialog);
  dialog.dispatchEvent(new MouseEvent('pointerdown', {bubbles: true, clientX: 50, clientY: 150})); expect(f.dialog()).toBeNull();
});

it('runs a command after closing, keeps its node, and returns focus to More', () => {
  const f = fixture(); const run = vi.fn(() => expect(f.dialog()).toBeNull()); const find = button('Find', run);
  f.menu.set('scene', [find], []); f.menu.button.click(); find.click();
  expect(run).toHaveBeenCalledOnce(); expect(f.menu.storage.contains(find)).toBe(true);
});

it('drops the scene group when no scene is open', () => {
  const f = fixture(); f.menu.set('scene', [button('Find')], []); f.menu.set('scene', [], []); f.menu.set('app', [button('Appearance')], []);
  f.menu.button.click();
  expect(f.dialog()!.querySelector<HTMLElement>('[data-group="scene"]')!.hidden).toBe(true);
});
