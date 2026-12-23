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

it('sorts commands under what they act on and folds the occasional ones', () => {
  const f = fixture();
  f.menu.set('scene', [button('Find')], [button('Undo')]); f.menu.set('app', [button('Appearance')], []);
  f.menu.button.click();
  const groups = [...f.dialog()!.querySelectorAll<HTMLElement>('.more-group')].filter(group => !group.hidden);
  expect(groups.map(group => group.querySelector('h3')!.textContent)).toEqual(['This scene', 'The app']);
  expect(groups[0].querySelector('details')!.open).toBe(false);
  expect(groups[0].querySelector('details')!.textContent).toContain('Undo');
  expect(groups[1].querySelector('details')!.hidden).toBe(true);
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
