import {expect, it} from 'vitest';
import {ICONS, withIcon} from './icons';

it('draws every icon the app can name, and no others', async () => {
  const fs = 'node:fs'; const {readFileSync} = await import(fs) as {readFileSync(path: string, encoding: 'utf8'): string};
  const css = readFileSync('src/icons.css', 'utf8');
  const drawn = [...css.matchAll(/\[data-icon="([a-z-]+)"\]/g)].map(match => match[1]);
  expect([...new Set(drawn)].sort()).toEqual([...ICONS].sort());
});

it('leaves the words of a button alone', () => {
  const node = {dataset: {} as DOMStringMap, textContent: 'Find'} as HTMLElement;
  withIcon(node, 'find');
  expect(node.dataset.icon).toBe('find'); expect(node.textContent).toBe('Find');
});
