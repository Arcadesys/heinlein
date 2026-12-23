// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createEditor} from './editor';
import {ADDRESS_NOTES_QUESTION, clearMark, deleteMarked, editNote, findAuthorComments, findMarks, gotoMark, insertNote, withoutMarks, noteInsertion, noteProblem, noteScope, noteTarget, notesRemaining, paragraphs, insertRemoval, removalReason} from './authorComments';
import {openNoteDialog} from './noteDialog';

let editor: ReturnType<typeof createEditor> | undefined;
beforeEach(() => {
  document.body.replaceChildren();
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList; Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => { editor?.destroy(); editor = undefined; vi.restoreAllMocks(); });
function start(text: string, changed: (raw: string) => void = () => {}) {
  const host = document.createElement('div'); document.body.append(host);
  editor = createEditor(host, text, changed, () => {}); return editor;
}

describe('author note syntax', () => {
  it('pairs marked words with the note right after them', () => {
    const text = 'Rain. {==She waited.==}{>>colder<<} Bells {>>later<<}. {==orphan==} {==a\n\nb==}';
    expect(findMarks(text).map(m => [m.passage && text.slice(m.passage.from, m.passage.to), m.note?.text ?? null])).toEqual([['She waited.', 'colder'], [null, 'later'], ['orphan', null]]);
    expect(withoutMarks(text)).toBe('Rain. She waited. Bells. orphan {==a\n\nb==}');
  });
  it('finds complete notes, including wrapped lines, but never across a blank line', () => {
    const text = 'The world was new {>>wait, what / something more<<}. Next {>>two\nlines<<} and {>>broken\n\nnote<<} end.';
    expect(findAuthorComments(text).map(({from, to}) => text.slice(from, to))).toEqual(['{>>wait, what / something more<<}', '{>>two\nlines<<}']);
  });
  it('validates and formats note text', () => {
    expect(noteProblem('  ')).toBe('Write a note first.');
    expect(noteProblem('has <<} inside')).toContain("can't contain");
    expect(noteProblem('one\n\ntwo')).toContain('blank line');
    expect(noteProblem('wait, what')).toBeNull();
    expect(noteInsertion('  wait, what\r\nmore ')).toBe(' {>>wait, what\nmore<<}');
  });
});

describe('author notes in the editor', () => {
  it('draws notes as red-pen marks without changing the source', () => {
    const view = start('The world was new {>>wait, what<<}. {==Bells==}{>>colder<<} rang.').view;
    const ink = [...view.contentDOM.querySelectorAll('.cm-author-comment, .cm-redpen-chip')].map(node => node.textContent);
    // jsdom has no layout, so there is no margin room: notes stay inline in red ink.
    expect(ink).toEqual(['{>>wait, what<<}', '{>>colder<<}']);
    expect([...view.contentDOM.querySelectorAll('.cm-redpen-passage')].map(node => node.textContent)).toEqual(['Bells']);
    expect(editor!.text()).toBe('The world was new {>>wait, what<<}. {==Bells==}{>>colder<<} rang.');
  });
  it('with margin room, each note shrinks to a numbered circle and the marked words lose their delimiters', async () => {
    const {setMarginRoom} = await import('./redPen');
    const view = start('Rain. {==She waited.==}{>>colder<<} Bells {>>later<<}.').view;
    view.dispatch({effects: setMarginRoom.of(true)});
    expect([...view.contentDOM.querySelectorAll('.cm-redpen-chip')].map(node => [node.textContent, node.getAttribute('aria-label')]))
      .toEqual([['1', 'Note 1: colder. Click to edit or clear.'], ['2', 'Note 2: later. Click to edit or clear.']]);
    expect(view.contentDOM.textContent).toBe('Rain. She waited.1 Bells 2.');
    expect(editor!.text()).toBe('Rain. {==She waited.==}{>>colder<<} Bells {>>later<<}.');
  });
  it('wraps the highlighted words in a mark, adds the note, and moves the cursor past it', () => {
    let saved = ''; const view = start('The world was new.\r\nNext line.', raw => { saved = raw; }).view;
    view.dispatch({selection: {anchor: 4, head: 17}});
    expect(insertNote(view, noteTarget(view), 'wait, what / something more than this')).toBeNull();
    expect(editor!.text()).toBe('The {==world was new==}{>>wait, what / something more than this<<}.\r\nNext line.');
    expect(saved).toBe(editor!.text());
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.sliceDoc(view.state.selection.main.head)).toBe('.\nNext line.');
  });
  it('falls back to a note after the highlight when it spans paragraphs or touches another mark', () => {
    const view = start('One.\n\nTwo {==x==}{>>n<<} end.').view;
    view.dispatch({selection: {anchor: 0, head: 9}});
    expect(insertNote(view, noteTarget(view), 'span')).toBeNull();
    expect(editor!.text()).toBe('One.\n\nTwo {>>span<<} {==x==}{>>n<<} end.');
  });
  it('edits a note, marks it done (keeping the words), and steps between marks', () => {
    const view = start('A {==b==}{>>one<<} c {>>two<<} d.').view;
    expect(editNote(view, findMarks(editor!.text())[0], 'uno')).toBeNull();
    expect(editor!.text()).toBe('A {==b==}{>>uno<<} c {>>two<<} d.');
    view.dispatch({selection: {anchor: 0}});
    expect(gotoMark(view, 1)).toBe(true); expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('b');
    expect(gotoMark(view, 1)).toBe(true); expect(view.state.selection.main.from).toBe(editor!.text().indexOf('{>>two'));
    expect(gotoMark(view, 1)).toBe(true); expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('b');
    expect(clearMark(view, findMarks(editor!.text())[1])).toBeNull();
    expect(clearMark(view, findMarks(editor!.text())[0])).toBeNull();
    expect(editor!.text()).toBe('A b c d.');
  });
  it('adds a note at the cursor when nothing is highlighted', () => {
    const view = start('Alpha beta.').view; view.dispatch({selection: {anchor: 5}});
    expect(insertNote(view, noteTarget(view), 'more')).toBeNull();
    expect(editor!.text()).toBe('Alpha {>>more<<} beta.');
  });
  it('refuses a stale selection, a changed document, or a read-only editor', () => {
    const view = start('Alpha beta gamma.').view; view.dispatch({selection: {anchor: 0, head: 5}});
    const target = noteTarget(view);
    view.dispatch({selection: {anchor: 6, head: 10}});
    expect(insertNote(view, target, 'note')).toContain('selection changed');
    view.dispatch({selection: {anchor: 0, head: 5}, changes: {from: 17, insert: '!'}});
    expect(insertNote(view, target, 'note')).toContain('changed');
    expect(editor!.text()).toBe('Alpha beta gamma.!');
    editor!.setEditable(false); expect(insertNote(view, noteTarget(view), 'note')).toContain('read-only');
  });
});

describe('Add note dialog', () => {
  const open = (add = vi.fn((_: string): string | null => null), closed = vi.fn()) => {
    const dialog = openNoteDialog(document.body, {quote: 'world was new', add, closed});
    const input = dialog.element.querySelector('textarea')!;
    const button = (label: string) => [...dialog.element.querySelectorAll('button')].find(b => b.textContent === label)!;
    return {dialog, input, add, closed, button, error: dialog.element.querySelector<HTMLElement>('.note-dialog-error')!};
  };
  it('shows the passage and adds the typed note', () => {
    const {dialog, input, add, closed, button} = open();
    expect(dialog.element.querySelector('.note-dialog-quote')!.textContent).toBe('On “world was new”');
    expect(dialog.element.querySelector('label')!.textContent).toContain('Your note');
    input.value = 'wait, what'; button('Add note').click();
    expect(add).toHaveBeenCalledWith('wait, what'); expect(closed).toHaveBeenCalledOnce(); expect(dialog.element.isConnected).toBe(false);
  });
  it('adds with Return; Shift+Return is a new line', () => {
    const {input, add} = open(); input.value = 'note';
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, bubbles: true, cancelable: true}));
    expect(add).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
    expect(add).toHaveBeenCalledWith('note');
  });
  it('edits an existing note and offers Mark done', () => {
    const done = vi.fn((): string | null => null), add = vi.fn((_: string): string | null => null);
    const dialog = openNoteDialog(document.body, {quote: 'Bells', initial: 'colder', number: 2, add, done});
    expect(dialog.element.querySelector('h2')!.textContent).toBe('Edit note 2');
    expect(dialog.element.querySelector('textarea')!.value).toBe('colder');
    [...dialog.element.querySelectorAll('button')].find(b => b.textContent === 'Mark done')!.click();
    expect(done).toHaveBeenCalledOnce(); expect(add).not.toHaveBeenCalled(); expect(dialog.element.isConnected).toBe(false);
  });
  it('rejects invalid notes and stays open when the insertion is refused', () => {
    const add = vi.fn((_: string): string | null => 'The text or selection changed.');
    const {dialog, input, button, error} = open(add);
    input.value = 'bad {>> note'; button('Add note').click();
    expect(add).not.toHaveBeenCalled(); expect(error.hidden).toBe(false); expect(error.textContent).toContain("can't contain");
    input.value = 'fine'; button('Add note').click();
    expect(error.textContent).toBe('The text or selection changed.'); expect(dialog.element.isConnected).toBe(true);
  });
  it('inserts nothing on Cancel or Escape', () => {
    const first = open(); first.input.value = 'note'; first.button('Cancel').click();
    expect(first.add).not.toHaveBeenCalled(); expect(first.closed).toHaveBeenCalledOnce();
    const second = open(); second.dialog.element.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(second.add).not.toHaveBeenCalled(); expect(second.closed).toHaveBeenCalledOnce();
  });
});

describe('X out: ask for words to be removed', () => {
  const x = (source: string, words: string, reason = '') => {
    const host = document.createElement('div'); document.body.append(host);
    editor = createEditor(host, source, () => {}, () => {});
    const from = source.indexOf(words); editor.view.dispatch({selection: {anchor: from, head: from + words.length}});
    return {view: editor.view, refused: insertRemoval(editor.view, noteTarget(editor.view), reason)};
  };
  it('marks the words with the reason, keeps them in the manuscript, and undoes in one step', () => {
    const source = 'Rain fell. She waited.\n';
    const {view, refused} = x(source, 'She waited.', ' slow ');
    expect(refused).toBeNull();
    expect(editor!.text()).toBe('Rain fell. {==She waited.==}{>>Removal requested: slow<<}\n');
    expect(withoutMarks(editor!.text())).toBe(source);
    const [mark] = findMarks(editor!.text()); expect(removalReason(mark)).toBe('slow');
    expect(clearMark(view, mark)).toBeNull(); expect(editor!.text()).toBe(source);
    editor!.undo(); editor!.undo(); expect(editor!.text()).toBe(source);
  });
  it('needs no reason, and tells an X apart from an ordinary note', () => {
    x('She waited.', 'She waited.');
    expect(editor!.text()).toBe('{==She waited.==}{>>Removal requested<<}');
    expect(removalReason(findMarks(editor!.text())[0])).toBe('');
    expect(removalReason(findMarks('{==She==}{>>Removal requested by Ann?<<}')[0])).toBeNull();
    expect(removalReason(findMarks('She {>>Removal requested: x<<}')[0])).toBeNull();
  });
  it('marks each paragraph of a longer highlight, leaving heading signs and scene breaks alone', () => {
    const source = '# Storm\n\nRain fell.\n\n***\n\nShe waited.\n';
    x(source, source.trimEnd(), 'later');
    expect(editor!.text()).toBe('# {==Storm==}{>>Removal requested: later<<}\n\n{==Rain fell.==}{>>Removal requested: later<<}\n\n***\n\n{==She waited.==}{>>Removal requested: later<<}\n');
    expect(withoutMarks(editor!.text())).toBe(source);
  });
  it('refuses safely, changing nothing', () => {
    for (const [source, words, why] of [
      ['Rain fell.', '', 'Highlight the words'], ['a {==b==}{>>n<<} c', '{==b==}', 'already marked'],
      ['---\ntitle: Rain\n---\nRain fell.', 'title: Rain', 'top of the file'], ['A\n\n***\n\nB', '***', 'only a scene break'],
    ]) { expect(x(source, words).refused).toContain(why); expect(editor!.text()).toBe(source); editor!.destroy(); }
    const {view} = x('Rain fell. She waited.', 'Rain fell.', 'bad <<} reason'); expect(editor!.text()).toBe('Rain fell. She waited.');
    const stale = noteTarget(view); view.dispatch({changes: {from: 0, insert: 'Then. '}});
    expect(insertRemoval(view, stale, '')).toContain('changed'); expect(editor!.text()).toBe('Then. Rain fell. She waited.');
  });
  it('deletes the words, their note and one leftover space as a single undoable edit', () => {
    const start = (source: string) => { const host = document.createElement('div'); document.body.append(host); editor = createEditor(host, source, () => {}, () => {}); return editor.view; };
    const X = (words: string) => `{==${words}==}{>>Removal requested: slow<<}`;
    for (const [source, after] of [
      [`Rain ${X('softly')} fell.`, 'Rain fell.'], [`${X('Then')} rain fell.`, 'rain fell.'], [`Rain fell ${X('again')}.\n`, 'Rain fell.\n'],
      [`One.\n\n${X('Two.')}\n\nThree.`, 'One.\n\nThree.'], [`One.\n\n${X('Two.')}\n\n---\n\nThree.`, 'One.\n\n\n\n---\n\nThree.'],
    ]) {
      const view = start(source); expect(deleteMarked(view, findMarks(source)[0])).toBeNull();
      expect(editor!.text()).toBe(after); editor!.undo(); expect(editor!.text()).toBe(source); editor!.destroy();
    }
    const view = start('She {==waited==}{>>colder<<}.'); const [note] = findMarks(editor!.text());
    expect(deleteMarked(view, note)).toContain('Only words marked with an X');
    view.dispatch({changes: {from: 0, insert: 'So '}}); expect(deleteMarked(view, note)).toContain('text changed');
    expect(editor!.text()).toBe('So She {==waited==}{>>colder<<}.');
  });
  it('offers an optional reason and keeps the words on request', () => {
    const add = vi.fn((_: string): string | null => null);
    const dialog = openNoteDialog(document.body, {quote: 'She waited.', removal: true, add});
    expect(dialog.element.querySelector('h2')!.textContent).toBe('X out these words');
    [...dialog.element.querySelectorAll('button')].find(b => b.textContent === 'X out')!.click();
    expect(add).toHaveBeenCalledWith(''); expect(dialog.element.isConnected).toBe(false);
  });
});

describe('noteScope for Have Heinlein address notes', () => {
  const scene = '---\ntitle: Rain\n---\nOpening line.\n\nRain fell. {>>colder<<}\n\nShe waited.\n\nThe door opened. {>>slower<<}\n\nClosing line.\n';
  it('covers the paragraphs from the first note to the last, never frontmatter', () => {
    const scope = noteScope(scene);
    if (typeof scope === 'string') throw Error(scope);
    expect(scene.slice(scope.from, scope.to)).toBe('Rain fell. {>>colder<<}\n\nShe waited.\n\nThe door opened. {>>slower<<}');
    expect(scope).toMatchObject({notes: 2, whole: false});
  });
  it('uses the highlighted passage when it holds a note', () => {
    const from = scene.indexOf('The door'); const to = scene.indexOf('Closing');
    const scope = noteScope(scene, {from, to});
    expect(scope).toEqual({from, to, notes: 1, whole: false});
  });
  it('falls back to the whole scene when the highlight has no note', () => {
    const from = scene.indexOf('She'); const scope = noteScope(scene, {from, to: from + 3});
    expect(typeof scope !== 'string' && scope.notes).toBe(2);
  });
  it('treats a note on its own paragraph as about the whole scene', () => {
    const text = '---\nid: x\n---\n{>>make it tenser<<}\n\nShe waited.\r\n\r\nThe end.';
    const scope = noteScope(text);
    if (typeof scope === 'string') throw Error(scope);
    expect(text.slice(scope.from, scope.to)).toBe('{>>make it tenser<<}\n\nShe waited.\r\n\r\nThe end.');
    expect(scope.whole).toBe(true);
  });
  it('explains when there is nothing to address', () => {
    expect(noteScope('Plain prose.')).toMatch(/no notes to address/);
    expect(noteScope('---\nopen frontmatter {>>x<<}\n')).toMatch(/frontmatter/);
    expect(paragraphs('a\n \nb\n')).toEqual([{from: 0, to: 1}, {from: 4, to: 5}]);
  });
  it('counts notes kept after a revision', () => {
    expect(notesRemaining('a {>>x<<} b {>>y<<}', 'A b {>>y<<}')).toEqual({before: 2, after: 1});
  });
  it('keeps the fixed request within the question limit', () => {
    expect(ADDRESS_NOTES_QUESTION.length).toBeLessThan(4000);
  });
});
