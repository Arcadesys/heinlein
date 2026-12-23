// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createEditor} from './editor';
import {createSelectionHint, reviewJump} from './selectionHint';
import {findAuthorComments} from './authorComments';
let editor: ReturnType<typeof createEditor> | undefined;
let hint: ReturnType<typeof createSelectionHint> | undefined;
const ask = vi.fn(); const revise = vi.fn(); const note = vi.fn(); const address = vi.fn(); let available = true; let aiReady = true;
const source = 'Rain fell. {>>colder<<}\n\nShe waited.';
function start() {
  const host = document.createElement('div'); document.body.append(host);
  editor = createEditor(host, source, () => {}, () => {});
  vi.spyOn(editor.view.dom, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, window.innerWidth, window.innerHeight));
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({top: 300, bottom: 320, left: 300, right: 301});
  hint = createSelectionHint(editor.view, {available: () => available, actions: [
    {label: 'Ask Heinlein', keys: '⌘J', description: 'Get advice on this passage. Nothing changes.', run: ask, when: () => aiReady},
    {label: 'Revise', keys: '⌘⇧J', description: 'Heinlein proposes an edit. You accept or reject it.', run: revise, when: () => aiReady},
    {label: 'Add note', keys: '⌘⌥M', description: 'Leave a note for Heinlein. Never exported.', run: note},
    {label: 'Address notes', keys: '⌘⌥⇧M', description: 'Revise only what your notes here ask for.', run: address, shows: text => findAuthorComments(text).length > 0},
  ]});
  editor.view.focus();
}
const buttons = () => [...hint!.element.querySelectorAll('button')];
const visible = () => buttons().filter(b => !b.hidden).map(b => b.querySelector('.selection-hint-label')?.textContent).filter(Boolean);
beforeEach(() => {
  document.body.replaceChildren(); [ask, revise, note, address].forEach(f => f.mockReset()); available = true; aiReady = true;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList; Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {hint?.destroy(); hint = undefined; editor?.destroy(); editor = undefined; vi.restoreAllMocks();});
describe('action box on highlighted text', () => {
  it('shows each action with its shortcut and one plain line, and edits nothing until clicked', async () => {
    start(); editor!.view.dispatch({selection: {anchor: source.indexOf('She'), head: source.length}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    expect(visible()).toEqual(['Ask Heinlein', 'Revise', 'Add note']);
    expect(buttons()[1].textContent).toBe('Revise⌘⇧JHeinlein proposes an edit. You accept or reject it.');
    expect(buttons()[1].getAttribute('aria-keyshortcuts')).toBe('⌘⇧J');
    expect(buttons()[1].getAttribute('aria-label')).toBe('Revise. Heinlein proposes an edit. You accept or reject it.');
    expect(editor!.text()).toBe(source); expect(ask).not.toHaveBeenCalled(); expect(revise).not.toHaveBeenCalled();
    buttons()[0].click(); expect(ask).toHaveBeenCalledOnce(); expect(hint!.element.hidden).toBe(true);
  });
  it('shows names only until Help is pressed, then remembers it', async () => {
    localStorage.clear(); start(); editor!.view.dispatch({selection: {anchor: source.indexOf('She'), head: source.length}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    const help = buttons().at(-1)!; expect(help.textContent).toBe('? Help'); expect(hint!.element.classList.contains('explained')).toBe(false);
    help.click(); expect(hint!.element.classList.contains('explained')).toBe(true); expect(hint!.element.hidden).toBe(false);
    expect(help.getAttribute('aria-pressed')).toBe('true'); expect(localStorage.getItem('heinlein-highlight-explain')).toBe('on');
    help.click(); expect(hint!.element.classList.contains('explained')).toBe(false); localStorage.clear();
  });
  it('offers only the note actions until an AI account is connected', async () => {
    aiReady = false; start(); editor!.view.dispatch({selection: {anchor: source.indexOf('She'), head: source.length}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    expect(visible()).toEqual(['Add note']);
  });
  it('offers Address notes only when the highlight holds a note', async () => {
    start(); editor!.view.dispatch({selection: {anchor: 0, head: source.indexOf('\n')}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    expect(visible()).toContain('Address notes');
    buttons()[3].click(); expect(address).toHaveBeenCalledOnce();
  });
  it('stays hidden with no highlight or when actions are unavailable, and keeps editor focus', async () => {
    start(); available = false; editor!.view.dispatch({selection: {anchor: 0, head: 4}});
    await new Promise(resolve => requestAnimationFrame(() => resolve(null))); expect(hint!.element.hidden).toBe(true);
    available = true; editor!.view.dispatch({selection: {anchor: 0, head: 5}});
    await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
    const pointer = new MouseEvent('pointerdown', {button: 0, bubbles: true, cancelable: true}); buttons()[2].dispatchEvent(pointer);
    expect(pointer.defaultPrevented).toBe(true);
    editor!.view.dispatch({selection: {anchor: 3}});
    await new Promise(resolve => requestAnimationFrame(() => resolve(null))); expect(hint!.element.hidden).toBe(true);
  });
});

it('keeps a review jump clear on scroll and offers actions on the next manual selection', async () => {
  start();
  const view = editor!.view;
  view.dispatch({selection:{anchor:0,head:4}, effects:reviewJump.of(null)});
  window.dispatchEvent(new Event('resize'));
  hint!.refresh();
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(hint!.element.hidden).toBe(true);
  expect(view.state.sliceDoc(0,view.state.selection.main.head)).toBe('Rain');
  view.dispatch({selection:{anchor:0,head:9}});
  await vi.waitFor(() => expect(hint!.element.hidden).toBe(false));
  expect(editor!.text()).toBe(source);
});
