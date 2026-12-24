// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {createBinderTree} from './binderTree';
import {inspectDetails} from './documentDetails';
import type {DraftingState} from './localCore';
import {placeBefore, setText} from './studioControls';
import {proseText, wordCount} from './writingFeedback';

/** Work that runs on every keystroke must not grow with the size of the book. */
describe('typing stays quick', () => {
  it('counts words line by line with the same total as counting the whole text', () => {
    const whole = (source: string) => {
      let words = 0;
      for (const segment of new Intl.Segmenter(undefined, {granularity: 'word'}).segment(proseText(source))) if (segment.isWordLike) words++;
      return words;
    };
    for (const text of ['', '\n\n', 'One line', 'don’t stop\r\nit’s 3.5 miles\rnow', 'half-\nway — “there”\n\n{>>a note<<} e\u0301 🦊 fox', '---\ntitle: No\n---\nOnly these words\n', '東京に行く\nประเทศไทย\nyes', 'a\u2028b\u0085c\n'])
      expect(wordCount(text), JSON.stringify(text)).toBe(whole(text));
  });

  it('segments only the line that changed', () => {
    const text = Array.from({length: 400}, (_, n) => `Paragraph ${n} waits for the tide.`).join('\n\n');
    wordCount(text);
    const spy = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    wordCount(text.replace('Paragraph 200 ', 'Paragraph 200 still '));
    expect(spy.mock.calls.length).toBe(1); spy.mockRestore();
  });

  it('leaves the scene list alone until the manuscript or the open scene changes', () => {
    let state: DraftingState = {manifestPath: 'm', revision: 'r', project: 'Novel', untrackedPaths: [], missingPaths: [],
      groups: [{id: 'g', title: 'One'}], scenes: [{id: 'a', title: 'A', path: 'a.md', groupId: 'g'}, {id: 'b', title: 'B', path: 'b.md', groupId: 'g'}]};
    let path = 'a.md';
    const tree = createBinderTree({state: () => state, currentPath: () => path, open: () => {}});
    tree.refresh(); const row = tree.element.querySelector('.binder-scene');
    tree.refresh(); expect(tree.element.querySelector('.binder-scene')).toBe(row);
    path = 'b.md'; tree.refresh(); expect(tree.element.querySelector('[aria-current]')!.textContent).toContain('B');
    state = {...state, scenes: [{...state.scenes[0], title: 'Renamed'}, state.scenes[1]]};
    tree.refresh(); expect(tree.element.textContent).toContain('Renamed');
  });

  it('reads document details again only when their own lines change', () => {
    const header = '---\ntitle: Tide\n---\n';
    const first = inspectDetails(`${header}Words`);
    expect(inspectDetails(`${header}More words`)).toBe(first);
    expect(inspectDetails('---\ntitle: Storm\n---\nWords').entries).toEqual([['title', 'Storm']]);
  });

  it('does not touch the page for text and places that are already right', async () => {
    const bar = document.createElement('div'), a = document.createElement('span'), b = document.createElement('span'); a.textContent = 'Saved'; bar.append(a, b);
    const changes = vi.fn(); const watch = new MutationObserver(changes); watch.observe(bar, {childList: true, subtree: true, characterData: true});
    setText(a, 'Saved'); placeBefore(bar, a, b); await Promise.resolve(); expect(changes).not.toHaveBeenCalled();
    placeBefore(bar, b, a); expect([...bar.children]).toEqual([b, a]); watch.disconnect();
  });

  // One such rule makes the browser restyle every element in the window after each letter.
  it('keeps :has() off the containers that hold the whole window or the whole page', async () => {
    const fs = 'node:fs'; const {readFileSync, readdirSync} = await import(/* @vite-ignore */ fs) as {readFileSync(path: string, encoding: 'utf8'): string; readdirSync(path: string): string[]};
    const wide = /(?:^|[\s,}>])(?:body|:root|\.studio|\.workspace|\.preview)(?:[.:\[](?!has\()[^\s>{,]*)*:has\(/;
    for (const file of readdirSync('src').filter(name => name.endsWith('.css')))
      for (const [index, line] of readFileSync(`src/${file}`, 'utf8').split('\n').entries())
        expect(wide.test(line.split('{')[0]), `src/${file}:${index + 1}`).toBe(false);
  });
});
