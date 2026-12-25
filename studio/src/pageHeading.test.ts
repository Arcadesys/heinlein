// @vitest-environment jsdom
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {describe, expect, it} from 'vitest';
import type {DraftingState} from './localCore';
import {chapterHeading, pageHeading, sceneHeading, startsWithTitle, updatePageHeading} from './pageHeading';

const state = {
  groups: [{id: 'g1', title: 'The Late Ferry'}, {id: 'g2', title: 'What the Harbor Kept'}],
  scenes: [
    {id: 'a', path: 'ms/a.md', title: 'Arrival', groupId: 'g1'},
    {id: 'b', path: 'ms/b.md', title: 'High tide', groupId: 'g2'},
    {id: 'c', path: 'ms/c.md', title: 'Afterword', groupId: null},
    {id: 'd', path: 'ms/d.md', title: 'Ines', groupId: null, reference: true},
  ],
} as unknown as DraftingState;

describe('the heading at the top of the page', () => {
  it('names the chapter and the scene, and says nothing about files outside the book', () => {
    expect(sceneHeading(state, 'ms/b.md')).toEqual({over: 'Chapter 2: What the Harbor Kept', title: 'High tide'});
    expect(sceneHeading(state, 'ms/c.md')).toEqual({over: '', title: 'Afterword'});
    expect(sceneHeading(state, 'ms/d.md')).toEqual({over: 'Reference sheet', title: 'Ines'});
    expect(sceneHeading(state, 'notes.md')).toBeNull();
    expect(chapterHeading(state, 'What the Harbor Kept', ['ms/b.md'])).toEqual({over: 'Chapter 2', title: 'What the Harbor Kept'});
  });
  it('steps aside when the writing opens with the same name', () => {
    expect(startsWithTitle('# Arrival\n\nThe ferry', 'Arrival')).toBe(true);
    expect(startsWithTitle('---\nsynopsis: "x"\n---\n\n## arrival ##\nThe ferry', 'Arrival')).toBe(true);
    expect(startsWithTitle('The ferry\n\n# Arrival', 'Arrival')).toBe(false);
    expect(startsWithTitle('# Another day', 'Arrival')).toBe(false);
  });
  it('is never part of the words, and stays first when words are typed at the start', () => {
    const view = new EditorView({parent: document.body, state: EditorState.create({doc: 'The ferry', extensions: pageHeading({over: 'Chapter 1: Opening', title: 'Arrival'})})});
    view.dispatch({changes: {from: 0, insert: 'x'}});
    expect(view.state.doc.toString()).toBe('xThe ferry'); expect(view.contentDOM.textContent).toBe('xThe ferry');
    expect(view.contentDOM.querySelector('.page-heading')).toBeNull(); expect(view.scrollDOM.querySelectorAll('.page-heading')).toHaveLength(1);
    updatePageHeading(view, {over: '', title: 'Landing'});
    expect([...view.scrollDOM.querySelectorAll<HTMLElement>('.page-heading [data-text]')].map(node => node.dataset.text)).toEqual(['Landing']);
    updatePageHeading(view, null); expect(view.scrollDOM.querySelector('.page-heading')).toBeNull(); view.destroy();
  });
});
