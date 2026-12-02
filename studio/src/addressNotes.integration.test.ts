// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {EditorView} from '@codemirror/view';
import {mountStudio} from './studio';
import type {LocalCore} from './localCore';
const source = '---\ntitle: Rain\n---\nRain fell. {>>colder<<}\n\nShe waited. {>>slower<<}\n';
const session = {id: 'session', projectKey: 'book', name: 'Synthetic', manifests: []};
let app: ReturnType<typeof mountStudio> | undefined;
function bridge() {
  const doc = (path: string, text = source) => ({path, text, contentHash: `hash:${text}`, sizeBytes: new TextEncoder().encode(text).length, frontmatter: null, generatedCompatibility: false});
  return {
    available: () => true, recentRepositories: vi.fn(async () => []), pickRepository: vi.fn(async () => session),
    openRecentRepository: vi.fn(async () => session), listDirectory: vi.fn(async () => []), listSystemFonts: vi.fn(async () => []),
    loadManuscript: vi.fn(async () => {throw new Error('No manuscript');}), readDocument: vi.fn(async (_id: string, path: string) => doc(path)),
    readRecovery: vi.fn(async () => null), stageRecovery: vi.fn(async (_id: string, path: string, baseHash: string, text: string) => ({id: 'draft', path, baseHash, text, updatedAt: 0})),
    discardRecovery: vi.fn(async () => {}), saveDocument: vi.fn(async (_id: string, path: string, _hash: string, text: string) => doc(path, text)),
    setUnsavedChanges: vi.fn(async () => {}), requestClose: vi.fn(async () => {}), onCloseRequested: vi.fn(async () => () => {}),
  } satisfies LocalCore;
}
const view = () => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;
const action = () => document.querySelector<HTMLButtonElement>('.address-notes-action')!;
beforeEach(() => {
  localStorage.clear(); document.body.replaceChildren();
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {app?.destroy(); app = undefined;});
describe('Studio Address notes', () => {
  it('shows a live note count and never changes the text by itself', async () => {
    app = mountStudio(document.body, bridge()); await app.selectRepository(async () => session); await app.showDocument('ms/scene.md');
    expect(action().textContent).toBe('Address 2 notes');
    expect(document.querySelectorAll('.selection-hint')).toHaveLength(1);
    expect([...document.querySelectorAll('.selection-hint .selection-hint-label')].map(n => n.textContent)).toEqual(['Ask Heinlein', 'Suggest revision', 'Add note', 'Address notes']);
    expect(action().getAttribute('aria-label')).toContain('2 notes in this scene');
    view().dispatch({changes: {from: view().state.doc.length, insert: 'Then. {>>more<<}\n'}});
    expect(action().textContent).toBe('Address 3 notes');
    const before = view().state.doc.toString();
    action().click(); await Promise.resolve();
    // Without native revision support it explains why instead of sending anything.
    expect(document.body.textContent).toContain('Revision review is unavailable in this native host.');
    expect(view().state.doc.toString()).toBe(before);
  });
});
