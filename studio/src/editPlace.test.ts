// @vitest-environment jsdom
import {expect, it} from 'vitest';
import {changedRanges, scenePage} from './editPlace';
import type {Revision} from './revisions';

const shown = (text: string, revision: object) => changedRanges(text, revision as Revision).map(({from, to}) => text.slice(from, to));
const finding = (fromUtf8: number, original: string) => ({before: original, after: 'x', review: {reviewId: 'r', schemaVersion: 2, edit: {fromUtf8}}});

it('marks each changed line of a whole-scene change, and the place of an insertion', () => {
  const text = 'One.\n\nTwo.\n\nThree.\n';
  expect(shown(text, {before: text, after: text.replace('Two', 'Deux')})).toEqual(['Two.']);
  expect(changedRanges(text, {before: text, after: 'One.\n\nNew.\n\nTwo.\n\nThree.\n'} as Revision)[0]).toMatchObject({from: expect.any(Number)});
  expect(shown(text, {before: text, after: 'One.\n\nNew.\n\nTwo.\n\nThree.\n'})).toEqual(['']);
});
it('finds a reviewed passage by its byte offset, past letters of more than one byte', () => {
  const text = 'é 🦊 fox and fox';
  expect(changedRanges(text, finding(new TextEncoder().encode('é 🦊 fox and ').length, 'fox') as Revision)).toEqual([{from: text.lastIndexOf('fox'), to: text.length}]);
});
it('marks nothing when the words moved and could be more than one place, or are gone', () => {
  expect(shown('fox and fox', finding(2, 'fox'))).toEqual([]);
  expect(shown('a fox', finding(0, 'fox'))).toEqual(['fox']);
  expect(shown('other text', {before: 'old text', after: 'new text'})).toEqual([]);
});
it('shows the scene without its file header and never as markup', () => {
  const text = '---\nsynopsis: "x"\n---\n<b>Rain</b> fell.', at = text.indexOf('fell');
  const page = scenePage({title: 'Rain', chapter: '', text}, [{from: at, to: at + 4}], () => {});
  expect(page.querySelector('.edit-page-text')!.textContent).toBe('<b>Rain</b> fell.');
  expect(page.querySelector('mark')!.textContent).toBe('fell');
});
