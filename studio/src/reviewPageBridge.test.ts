// @vitest-environment jsdom
import {expect, it, vi} from 'vitest';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {createReviewPageBridge} from './reviewPageBridge';
import type {RepositorySession} from './localCore';

function setup(overrides: Partial<{dirty: boolean; selecting: boolean; structuralBusy: boolean; repositoryDetached: boolean; recoveryPending: boolean}> = {}) {
  const view = new EditorView({state: EditorState.create({doc: 'Rain fell.'}), parent: document.body});
  const repository = {id: 'repo', projectKey: 'book', name: 'Book', manifests: []} as unknown as RepositorySession;
  const showDocument = vi.fn(async () => false);
  const host = {dirty: false, selecting: false, structuralBusy: false, standalone: null, repositoryDetached: false, ...overrides};
  const bridge = createReviewPageBridge(host, {recoveryPending: overrides.recoveryPending ?? false}, {
    writer: () => view, markedView: () => view, repository: () => repository, targets: () => [], showDocument, showSource: vi.fn(),
  });
  return {bridge, view, showDocument};
}
const input = (repositoryId: string, projectKey?: string) => ({repositoryId, projectKey}) as never;

it('owns a review only for the open repository and project', () => {
  const {bridge} = setup();
  expect(bridge.owns(input('repo', 'book'))).toBe(true);
  expect(bridge.owns(input('repo'))).toBe(true);
  expect(bridge.owns(input('repo', 'other'))).toBe(false);
  expect(bridge.owns(input('elsewhere', 'book'))).toBe(false);
});

it.each(['dirty', 'selecting', 'structuralBusy', 'repositoryDetached', 'recoveryPending'] as const)(
  'refuses to jump while %s, without opening a document or moving the selection',
  async (flag) => {
    const {bridge, view, showDocument} = setup({[flag]: true});
    const before = view.state.selection.main;
    expect(await bridge.jumpToEdit(input('repo', 'book'), {id: 'e1', path: 'a.md'} as never)).toBe(false);
    expect(showDocument).not.toHaveBeenCalled();
    expect(view.state.selection.main).toEqual(before);
    expect(view.state.doc.toString()).toBe('Rain fell.');
  },
);

it('has no anchor and does not scroll for an unknown highlight', () => {
  const {bridge, view} = setup();
  const dispatch = vi.spyOn(view, 'dispatch');
  expect(bridge.anchorFor('missing')).toBeNull();
  bridge.revealSuggestion('missing');
  expect(dispatch).not.toHaveBeenCalled();
  expect(bridge.suggestionScroller()).toBe(view.scrollDOM);
});
