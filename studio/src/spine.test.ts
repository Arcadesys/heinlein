import {describe, expect, it} from 'vitest';
import type {DraftingState} from './localCore';
import {spineBook} from './spine';

const scene = (id: string, groupId: string | null = null) => ({id, title: id.toUpperCase(), path: `ms/${id}.md`, groupId});
const state = (value: Partial<DraftingState>): DraftingState => ({manifestPath: 'm', revision: 'r', project: 'P', groups: [], scenes: [], untrackedPaths: [], missingPaths: [], ...value} as DraftingState);
const shape = (book: ReturnType<typeof spineBook>) => book.chapters.map(({number, title, scenes}) => `${number ?? '-'} ${title}: ${scenes.map(item => item.id).join(' ')}`);

describe('the chapter strip', () => {
  it('numbers chapters in reading order and stands loose scenes where they are read', () => {
    const book = state({groups: [{id: 'g2', title: 'Two'}, {id: 'g1', title: 'One'}], scenes: [scene('a'), scene('b', 'g1'), scene('c', 'g1'), scene('d', 'g2'), scene('e'), scene('f')]});
    expect(shape(spineBook(book, null))).toEqual(['- A: a', '1 One: b c', '2 Two: d', '- E and 1 more: e f']);
  });
  it('follows the library order over the file order, and leaves reference sheets out', () => {
    const sheet = scene('ref');
    const book = state({groups: [{id: 'g', title: 'One'}], scenes: [scene('a', 'g'), scene('b', 'g'), sheet], referenceSheets: [sheet],
      library: [{id: 'g', kind: 'group', parentId: null}, {id: 'b', kind: 'scene', parentId: 'g'}, {id: 'a', kind: 'scene', parentId: 'g'}, {id: 'ref', kind: 'scene', parentId: null}]});
    expect(shape(spineBook(book, null))).toEqual(['1 One: b a']);
  });
  it('shows only the book the open scene is in', () => {
    const group = (id: string, parentId: string | null) => ({id, kind: 'group' as const, parentId}), leaf = (id: string, parentId: string) => ({id, kind: 'scene' as const, parentId});
    const trilogy = state({groups: ['b1', 'b2', 'c1', 'c2', 'c3'].map(id => ({id, title: id})), scenes: ['p', 'x', 'y', 'z'].map(id => scene(id)),
      library: [group('b1', null), leaf('p', 'b1'), group('c1', 'b1'), leaf('x', 'c1'), group('c2', 'b1'), leaf('y', 'c2'), group('b2', null), group('c3', 'b2'), leaf('z', 'c3')]});
    expect(shape(spineBook(trilogy, 'ms/y.md'))).toEqual(['- P: p', '1 c1: x', '2 c2: y']);
    expect(shape(spineBook(trilogy, 'ms/z.md'))).toEqual(['1 c3: z']);
  });
});
