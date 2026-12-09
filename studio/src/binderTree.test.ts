// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {createBinderTree} from './binderTree';
import type {DraftingState} from './localCore';

const state = (): DraftingState => ({manifestPath: 'ms/manuscript.json', revision: 'r', project: 'Novel', untrackedPaths: [], missingPaths: [],
  groups: [{id: 'g1', title: 'Arrivals'}, {id: 'g2', title: 'The Harbor'}],
  scenes: [{id: 's1', title: 'Opening', path: 'ms/a.md', groupId: 'g1'}, {id: 's2', title: 'Tide tables', path: 'ms/b.md', groupId: 'g2'},
    {id: 's3', title: 'Salt Rooms', path: 'ms/c.md', groupId: 'g2'}, {id: 's4', title: '', path: 'ms/loose.md', groupId: null}]});

describe('binder tree', () => {
  function setup(current: string | null, value: DraftingState | null = state()) {
    const open = vi.fn(); let path = current;
    const tree = createBinderTree({state: () => value, currentPath: () => path, open});
    document.body.replaceChildren(tree.element); tree.refresh();
    return {tree, open, move: (next: string | null) => { path = next; tree.refresh(); }};
  }
  const toggles = () => [...document.querySelectorAll<HTMLButtonElement>('.binder-chapter-toggle')];

  it('expands only the current chapter and marks the current scene with text', () => {
    setup('ms/c.md');
    expect(toggles().map(t => t.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false']);
    const here = document.querySelector<HTMLButtonElement>('[aria-current="true"]')!;
    expect(here.textContent).toContain('Salt Rooms'); expect(here.textContent).toContain('You are here');
  });
  it('opens a scene when chosen and lists scenes without a chapter', () => {
    const {open} = setup('ms/loose.md');
    expect(toggles().map(t => t.querySelector('.binder-title')!.textContent)).toEqual(['Arrivals', 'The Harbor', 'No chapter']);
    document.querySelector<HTMLButtonElement>('.binder-scene')!.click();
    expect(open).toHaveBeenCalledWith('ms/loose.md');
  });
  it('lets the author collapse the current chapter and expand another', () => {
    setup('ms/c.md'); toggles()[1].click();
    expect(toggles()[1].getAttribute('aria-expanded')).toBe('false');
    toggles()[0].click(); expect(toggles()[0].getAttribute('aria-expanded')).toBe('true');
    expect(toggles()[0].textContent).toContain('1 scene');
  });
  it('follows the author into another chapter once', () => {
    const {move} = setup('ms/a.md'); expect(toggles()[0].getAttribute('aria-expanded')).toBe('true');
    move('ms/b.md'); expect(toggles()[1].getAttribute('aria-expanded')).toBe('true');
  });
  it('opens the first chapter with scenes when nothing is open', () => {
    setup(null); expect(toggles().map(t => t.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false']);
  });
  it('expands and collapses every chapter at once', () => {
    setup('ms/c.md'); const all = document.querySelector<HTMLButtonElement>('.binder-toggle-all')!;
    expect(all.textContent).toBe('Expand all'); all.click();
    expect(toggles().map(t => t.getAttribute('aria-expanded'))).toEqual(['true', 'true', 'true']);
    expect(all.textContent).toBe('Collapse all'); all.click();
    expect(toggles().map(t => t.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false']);
    expect(all.textContent).toBe('Expand all');
    toggles().forEach(t => t.click()); expect(all.textContent).toBe('Collapse all');
  });
  it('hides itself with no manuscript', () => {
    setup(null, null); expect(document.querySelector<HTMLElement>('.binder-tree')!.hidden).toBe(true);
  });
  it('nests chapters under labeled books for a series', () => {
    const series: DraftingState = {manifestPath: 'ms/manuscript.json', revision: 'r', project: 'Trilogy', untrackedPaths: [], missingPaths: [],
      groups: [{id: 'b1', title: 'Bait and Switch', kind: 'book'}, {id: 'c1', title: 'Chapter 1'}, {id: 'b2', title: 'The Painted Cat', kind: 'book'},
        {id: 'p1', title: 'Summer'}, {id: 'c2', title: '1'}],
      scenes: [{id: 's1', title: 'Fishing boat', path: 'ms/a.md', groupId: 'c1'}, {id: 's2', title: 'Porch', path: 'ms/b.md', groupId: 'c2'}],
      library: [{id: 'b1', kind: 'group', parentId: null}, {id: 'c1', kind: 'group', parentId: 'b1'}, {id: 's1', kind: 'scene', parentId: 'c1'},
        {id: 'b2', kind: 'group', parentId: null}, {id: 'p1', kind: 'group', parentId: 'b2'}, {id: 'c2', kind: 'group', parentId: 'p1'}, {id: 's2', kind: 'scene', parentId: 'c2'}]} as DraftingState;
    setup('ms/b.md', series);
    const books = [...document.querySelectorAll('.binder-book > .binder-chapter-toggle')];
    expect(books.map(t => t.querySelector('.binder-title')!.textContent)).toEqual(['Bait and Switch', 'The Painted Cat']);
    expect(books[0].textContent).toContain('Book'); expect(books[0].textContent).toContain('1 chapter');
    // The current scene opens its book, its part and its chapter, and nothing else.
    expect(books.map(t => t.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    expect(document.querySelector('[aria-current="true"]')!.textContent).toContain('Porch');
    expect(document.querySelector('.binder-list > li')!.textContent).not.toContain('Fishing boat');
  });
});
