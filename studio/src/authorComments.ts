import {RangeSetBuilder, type Text} from '@codemirror/state';
import {Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate} from '@codemirror/view';

/**
 * Author notes use CriticMarkup comments: `{>>note<<}`. They are private
 * instructions for Heinlein about the adjacent prose and never part of the
 * published text. A note may wrap lines but never crosses a blank line.
 */
export const NOTE_OPEN = '{>>';
export const NOTE_CLOSE = '<<}';
const NOTE_PATTERN = /\{>>(?:(?!<<\}|\n[ \t]*\n|\r\n[ \t]*\r\n)[\s\S])*?<<\}/g;

export function findAuthorComments(text: string): {from: number; to: number}[] {
  return [...text.matchAll(NOTE_PATTERN)].map(match => ({from: match.index!, to: match.index! + match[0].length}));
}

/** Why a note can't be inserted as written, or null when it can. */
export function noteProblem(note: string): string | null {
  const text = note.trim();
  if (!text) return 'Write a note first.';
  if (text.includes(NOTE_OPEN) || text.includes(NOTE_CLOSE)) return `A note can't contain ${NOTE_OPEN} or ${NOTE_CLOSE}.`;
  if (/\n[ \t]*\n/.test(text.replace(/\r\n?/g, '\n'))) return "A note can't contain a blank line.";
  return null;
}

/** The exact text inserted after the noted passage. */
export function noteInsertion(note: string): string {
  return ` ${NOTE_OPEN}${note.trim().replace(/\r\n?/g, '\n')}${NOTE_CLOSE}`;
}

// Colour and background only: a note must never change line metrics or reflow text.
const mark = Decoration.mark({class: 'cm-author-comment', attributes: {title: 'Note for Heinlein. Not published.'}});
function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const {from, to} of findAuthorComments(view.state.doc.toString())) builder.add(from, to, mark);
  return builder.finish();
}
export const authorCommentMarks = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = build(view); }
  update(update: ViewUpdate) { if (update.docChanged) this.decorations = build(update.view); }
}, {decorations: plugin => plugin.decorations});

export interface NoteTarget { doc: Text; from: number; to: number }
/** Capture where a note will go: after the highlighted passage, or at the cursor. */
export function noteTarget(view: EditorView): NoteTarget {
  const range = view.state.selection.main; return {doc: view.state.doc, from: range.from, to: range.to};
}
/**
 * Insert the note after the captured passage as one author edit, leaving the
 * passage itself untouched and still selected. Returns a refusal message, or null.
 */
export function insertNote(view: EditorView, target: NoteTarget, note: string): string | null {
  const problem = noteProblem(note); if (problem) return problem;
  if (view.state.readOnly) return 'This document is read-only.';
  const now = view.state.selection.main;
  if (view.state.doc !== target.doc || now.from !== target.from || now.to !== target.to) return 'The text or selection changed. Cancel, highlight the passage again, and add the note.';
  view.dispatch({changes: {from: target.to, insert: noteInsertion(note)}, selection: {anchor: target.from, head: target.to}, userEvent: 'input.note', scrollIntoView: true});
  return null;
}

/**
 * The fixed request for "Have Heinlein address notes". Sent with `notesOnly`,
 * so the native host also rejects any edit outside the annotated paragraphs.
 */
export const ADDRESS_NOTES_QUESTION = 'Address my notes in this passage. Change only what each note asks for, and nothing else. Delete each note you address; leave any note you cannot address.';

/** Offset after a leading `---` frontmatter block (0 when none, -1 when unclosed). */
function bodyStart(text: string): number {
  let offset = text.startsWith('\uFEFF') ? 1 : 0; let first = true;
  while (offset < text.length) {
    const line = /^[^\r\n]*(\r\n|\r|\n|$)/.exec(text.slice(offset))![0];
    const content = line.replace(/\r?\n$|\r$/, '');
    offset += line.length;
    if (first) { if (content !== '---') return 0; first = false; continue; }
    if (content === '---') return offset;
    if (!line.length) break;
  }
  return first ? 0 : -1;
}

/** Paragraphs as [from, to) offsets: runs of non-blank lines. */
export function paragraphs(text: string, from = 0, to = text.length): {from: number; to: number}[] {
  const out: {from: number; to: number}[] = [];
  let start = -1, end = from, offset = from;
  for (const line of text.slice(from, to).split(/(?<=\n)/)) {
    const content = line.replace(/\r?\n$/, '');
    if (!content.trim()) { if (start >= 0) out.push({from: start, to: end}); start = -1; }
    else { if (start < 0) start = offset; end = offset + content.length; }
    offset += line.length;
  }
  if (start >= 0) out.push({from: start, to: end});
  return out;
}

export interface NoteScope { from: number; to: number; notes: number; whole: boolean }
/**
 * The passage Heinlein revises to address notes: the highlighted text when it
 * holds a note, otherwise every paragraph from the first note to the last. A
 * note that is a paragraph of its own speaks to the whole scene body.
 * Returns a plain-language refusal when there is nothing to address.
 */
export function noteScope(text: string, selection?: {from: number; to: number}): NoteScope | string {
  const start = bodyStart(text);
  if (start < 0) return 'Close this scene’s frontmatter (---) before asking Heinlein to address notes.';
  const inSelection = selection && selection.to > selection.from
    ? findAuthorComments(text).filter(n => n.from >= Math.max(selection.from, start) && n.to <= selection.to) : [];
  const from0 = inSelection.length ? Math.max(selection!.from, start) : start;
  const to0 = inSelection.length ? selection!.to : text.length;
  const notes = findAuthorComments(text).filter(n => n.from >= from0 && n.to <= to0);
  if (!notes.length) return 'There are no notes to address here. Highlight a passage and add a note first (Cmd/Ctrl+Option+M).';
  const blocks = paragraphs(text, from0, to0);
  const noted = blocks.filter(block => notes.some(n => n.from >= block.from && n.to <= block.to));
  const whole = noted.some(block => {
    let rest = text.slice(block.from, block.to);
    for (const n of [...notes].reverse()) if (n.from >= block.from && n.to <= block.to) rest = rest.slice(0, n.from - block.from) + rest.slice(n.to - block.from);
    return !rest.trim();
  });
  if (inSelection.length) return {from: from0, to: to0, notes: notes.length, whole};
  const first = whole ? blocks[0] : noted[0], last = whole ? blocks[blocks.length - 1] : noted[noted.length - 1];
  return {from: first.from, to: last.to, notes: notes.length, whole};
}

/** How many notes a revision kept, for "addressed N of M" feedback. */
export function notesRemaining(before: string, after: string) {
  return {before: findAuthorComments(before).length, after: findAuthorComments(after).length};
}
