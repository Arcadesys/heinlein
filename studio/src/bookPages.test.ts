// @vitest-environment jsdom
import {expect, it} from 'vitest';
import {bookBody, printed} from './bookPages';

it('prints quotes, dashes and dots the way the publisher does', () => {
  expect(printed(`"Go," she said--"it's late..." 'Now' ---`)).toBe('“Go,” she said–“it’s late…” ‘Now’ —');
  expect(printed('"', 'x')).toBe('”');
});
it('shows the story without its source marks, and knows where each scene begins', () => {
  const text = '# Book\n\n## One\n\nThe *first* "words".\n\n***\n\nNext scene.\n\n## Two\n\nLast.\n';
  const at = (words: string) => text.indexOf(words);
  const body = bookBody({text, starts: [{path: 'a', title: 'A', at: at('## One'), empty: false}, {path: 'b', title: 'B', at: at('***'), empty: false}, {path: 'c', title: 'C', at: at('## Two'), empty: false}]});
  expect(body.textContent).not.toMatch(/[#*]|Book/); expect(body.textContent).toContain('The first “words”.');
  expect([...body.querySelectorAll<HTMLElement>('[data-scene]')].map(node => node.dataset.scene)).toEqual(['a', 'b', 'c']);
  expect([...body.querySelectorAll('.book-first')].map(node => node.textContent)).toEqual(['The first “words”.', 'Last.']);
  expect(body.querySelector('hr')).not.toBeNull();
});
