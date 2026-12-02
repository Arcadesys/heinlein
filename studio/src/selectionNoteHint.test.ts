// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createEditor} from './editor';
import {createSelectionNoteHint} from './selectionNoteHint';
let editor: ReturnType<typeof createEditor> | undefined;
let hint: ReturnType<typeof createSelectionNoteHint> | undefined;
const note = vi.fn(); const address = vi.fn(); let available = true;
const source = 'Rain fell. {>>colder<<}\n\nShe waited.';
function start() {
  const host = document.createElement('div'); document.body.append(host);
  editor = createEditor(host, source, () => {}, () => {});
  vi.spyOn(editor.view.dom, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, window.innerWidth, window.innerHeight));
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({top: 200, bottom: 220, left: 300, right: 301});
  hint = createSelectionNoteHint(editor.view, {note, address, available: () => available, noteKeys: '⌘⌥M', addressKeys: '⌘⌥⇧M'});
  editor.view.focus();
}
const buttons = () => [...hint!.element.querySelectorAll('button')];
beforeEach(() => {
  document.body.replaceChildren(); note.mockReset(); address.mockReset(); available = true;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList; Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {hint?.destroy(); hint = undefined; editor?.destroy(); editor = undefined; vi.restoreAllMocks();});
describe('note tooltip on highlighted text', () => {
  it('teaches Add note with its shortcut, and edits nothing until clicked', async () => {
    start(); editor!.view.dispatch({selection: {anchor: source.indexOf('She'), head: source.length}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    expect(buttons()[0].textContent).toBe('Add note⌘⌥M');
    expect(buttons()[0].getAttribute('aria-keyshortcuts')).toBe('⌘⌥M');
    expect(buttons()[1].hidden).toBe(true);
    expect(editor!.text()).toBe(source); expect(note).not.toHaveBeenCalled();
    buttons()[0].click(); expect(note).toHaveBeenCalledOnce(); expect(hint!.element.hidden).toBe(true);
  });
  it('offers Address notes when the highlight holds a note', async () => {
    start(); editor!.view.dispatch({selection: {anchor: 0, head: source.indexOf('\n')}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    expect(buttons()[1].hidden).toBe(false); expect(buttons()[1].textContent).toBe('Address notes⌘⌥⇧M');
    buttons()[1].click(); expect(address).toHaveBeenCalledOnce();
  });
  it('stays hidden with no highlight or when notes are unavailable, and keeps editor focus', async () => {
    start(); available = false; editor!.view.dispatch({selection: {anchor: 0, head: 4}});
    await new Promise(resolve => requestAnimationFrame(() => resolve(null))); expect(hint!.element.hidden).toBe(true);
    available = true; editor!.view.dispatch({selection: {anchor: 0, head: 5}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    const pointer = new MouseEvent('pointerdown', {button: 0, bubbles: true, cancelable: true}); buttons()[0].dispatchEvent(pointer);
    expect(pointer.defaultPrevented).toBe(true);
    editor!.view.dispatch({selection: {anchor: 3}});
    await new Promise(resolve => requestAnimationFrame(() => resolve(null))); expect(hint!.element.hidden).toBe(true);
  });
});
