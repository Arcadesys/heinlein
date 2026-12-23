import {type Text} from '@codemirror/state';
import {type EditorView} from '@codemirror/view';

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

/**
 * A red-pen mark: the words it is about, wrapped in CriticMarkup highlight
 * delimiters, followed directly by the note: `{==passage==}{>>note<<}`.
 * Older notes have no marked passage; a highlight whose note was removed is
 * still a mark, so the author can clear it.
 */
export const PASSAGE_OPEN = '{==';
export const PASSAGE_CLOSE = '==}';
const PASSAGE_PATTERN = /\{==(?:(?!==\}|\{==|\{>>|<<\}|\n[ \t]*\n|\r\n[ \t]*\r\n)[\s\S])*?==\}/g;
export interface RedPenMark {
  /** The whole mark, delimiters included. */
  from: number; to: number;
  /** The marked words, without `{==` and `==}`. */
  passage: {from: number; to: number} | null;
  /** The note, delimiters included, and its words. */
  note: {from: number; to: number; text: string} | null;
}
export function findMarks(text: string): RedPenMark[] {
  const notes = findAuthorComments(text);
  const inNote = (at: number) => notes.some(n => at >= n.from && at < n.to);
  const passages = [...text.matchAll(PASSAGE_PATTERN)].map(m => ({from: m.index!, to: m.index! + m[0].length})).filter(p => !inNote(p.from));
  const marks: RedPenMark[] = [];
  const paired = new Set<number>();
  for (const p of passages) {
    const note = notes.find(n => n.from === p.to);
    if (note) paired.add(note.from);
    marks.push({from: p.from, to: note ? note.to : p.to, passage: {from: p.from + PASSAGE_OPEN.length, to: p.to - PASSAGE_CLOSE.length},
      note: note ? {...note, text: text.slice(note.from + NOTE_OPEN.length, note.to - NOTE_CLOSE.length)} : null});
  }
  for (const n of notes) if (!paired.has(n.from)) marks.push({from: n.from, to: n.to, passage: null, note: {...n, text: text.slice(n.from + NOTE_OPEN.length, n.to - NOTE_CLOSE.length)}});
  return marks.sort((a, b) => a.from - b.from);
}

/**
 * X: a mark that asks for its words to be removed. It is an ordinary note with a
 * fixed opening, `{==words==}{>>Removal requested: reason<<}`, so the words stay
 * in the manuscript and in every export until the author revises them.
 */
const REMOVAL = 'Removal requested';
export function removalNote(reason: string): string { const why = reason.trim(); return why ? `${REMOVAL}: ${why}` : REMOVAL; }
/** The reason on an X mark ('' when none was given), or null for any other mark. */
export function removalReason(mark: RedPenMark): string | null {
  if (!mark.passage || !mark.note) return null;
  const match = /^Removal requested(?:$|:([\s\S]*)$)/.exec(mark.note.text.trim());
  return match ? (match[1] ?? '').trim() : null;
}

/** Manuscript text with every mark removed: notes go, marked words stay. */
export function withoutMarks(text: string): string {
  let out = '', cursor = 0;
  for (const mark of findMarks(text)) {
    if (mark.passage) out += text.slice(cursor, mark.from) + text.slice(mark.passage.from, mark.passage.to);
    else out += text.slice(cursor, mark.from).replace(/ $/, '');
    cursor = mark.to;
  }
  return out + text.slice(cursor);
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
  const doc = view.state.doc.toString();
  const wrap = markablePassage(doc, target.from, target.to);
  if (wrap) {
    const body = note.trim().replace(/\r\n?/g, '\n');
    view.dispatch({changes: [{from: wrap.from, insert: PASSAGE_OPEN}, {from: wrap.to, insert: `${PASSAGE_CLOSE}${NOTE_OPEN}${body}${NOTE_CLOSE}`}],
      // The pen moves on: the cursor lands after the mark, ready to keep writing.
      selection: {anchor: wrap.to + PASSAGE_OPEN.length + PASSAGE_CLOSE.length + NOTE_OPEN.length + body.length + NOTE_CLOSE.length}, userEvent: 'input.note', scrollIntoView: true});
    return null;
  }
  // A cursor, or a highlight that can't be marked: the note goes after it (or after the mark it sits in).
  const inside = findMarks(doc).find(m => target.to > m.from && target.to < m.to);
  const at = inside ? inside.to : target.to;
  view.dispatch({changes: {from: at, insert: noteInsertion(note)}, selection: {anchor: target.from, head: target.to}, userEvent: 'input.note', scrollIntoView: true});
  return null;
}

/**
 * The words a new mark wraps: the highlight without surrounding spaces, when it
 * stays within one paragraph and touches no other mark. Null when it can't be wrapped.
 */
export function markablePassage(doc: string, from: number, to: number): {from: number; to: number} | null {
  const raw = doc.slice(from, to);
  const start = from + (raw.length - raw.trimStart().length), end = to - (raw.length - raw.trimEnd().length);
  if (end <= start) return null;
  const words = doc.slice(start, end);
  if (/\n[ \t]*\n|\r\n[ \t]*\r\n/.test(words) || /\{==|==\}|\{>>|<<\}/.test(words)) return null;
  if (findMarks(doc).some(m => start < m.to && end > m.from)) return null;
  return {from: start, to: end};
}

/**
 * The words an X covers: one range per paragraph of the highlight, because a
 * mark never crosses a blank line. Heading, quote and list signs and scene
 * breaks stay outside the marks. A string is a plain-language refusal.
 */
export function removalPassages(doc: string, from: number, to: number): {from: number; to: number}[] | string {
  if (!doc.slice(from, to).trim()) return 'Highlight the words you want to X out first.';
  const start = bodyStart(doc);
  if (start < 0 || from < start) return 'X works on the manuscript text, not on the details at the top of the file.';
  if (findMarks(doc).some(m => from < m.to && to > m.from)) return 'Some of these words are already marked. Mark that note done first, or highlight other words.';
  const out: {from: number; to: number}[] = [];
  for (const block of paragraphs(doc, start)) {
    let a = Math.max(from, block.from); const b = Math.min(to, block.to);
    if (a >= b) continue;
    if (a === block.from) a += /^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)?/.exec(doc.slice(a, b))![0].length;
    const words = doc.slice(a, b);
    if (!words.trim() || /^\s*(?:(?:[-*_][ \t]*){3,}|:{3,}[^\n]*|#)\s*$/.test(doc.slice(block.from, block.to))) continue;
    const range = markablePassage(doc, a, b);
    if (!range) return 'These words hold unfinished note marks. Fix those first, or highlight other words.';
    out.push(range);
  }
  return out.length ? out : 'There are no words to X out here, only a scene break.';
}

/** Ask for the captured words to be removed. The words themselves never change. Returns a refusal, or null. */
export function insertRemoval(view: EditorView, target: NoteTarget, reason: string): string | null {
  const note = removalNote(reason).replace(/\r\n?/g, '\n');
  const problem = noteProblem(note); if (problem) return problem;
  if (view.state.readOnly) return 'This document is read-only.';
  const now = view.state.selection.main;
  if (view.state.doc !== target.doc || now.from !== target.from || now.to !== target.to) return 'The text or selection changed. Cancel, highlight the words again, and choose X out.';
  const ranges = removalPassages(view.state.doc.toString(), target.from, target.to);
  if (typeof ranges === 'string') return ranges;
  const changes = view.state.changes(ranges.flatMap(r => [{from: r.from, insert: PASSAGE_OPEN}, {from: r.to, insert: `${PASSAGE_CLOSE}${NOTE_OPEN}${note}${NOTE_CLOSE}`}]));
  view.dispatch({changes, selection: {anchor: changes.mapPos(ranges[ranges.length - 1].to, 1)}, userEvent: 'input.note', scrollIntoView: true});
  // An assembled chapter can refuse an edit at a protected scene boundary.
  return view.state.doc === target.doc ? 'These words could not be marked here. Nothing changed.' : null;
}

/** Change a mark's note words. Returns a refusal, or null. */
export function editNote(view: EditorView, mark: RedPenMark, note: string): string | null {
  const problem = noteProblem(note); if (problem) return problem;
  if (view.state.readOnly) return 'This document is read-only.';
  const current = findMarks(view.state.doc.toString()).find(m => m.from === mark.from && m.to === mark.to);
  if (!current) return 'The text changed. Cancel and open the note again.';
  const body = note.trim().replace(/\r\n?/g, '\n');
  if (current.note) view.dispatch({changes: {from: current.note.from + NOTE_OPEN.length, to: current.note.to - NOTE_CLOSE.length, insert: body}, userEvent: 'input.note'});
  else view.dispatch({changes: {from: current.to, insert: `${NOTE_OPEN}${body}${NOTE_CLOSE}`}, userEvent: 'input.note'});
  return null;
}

/** "Done": remove the note and its marks, keeping the marked words exactly. */
export function clearMark(view: EditorView, mark: RedPenMark): string | null {
  if (view.state.readOnly) return 'This document is read-only.';
  const doc = view.state.doc.toString();
  const current = findMarks(doc).find(m => m.from === mark.from && m.to === mark.to);
  if (!current) return 'The text changed. Cancel and open the note again.';
  const changes = current.passage
    ? [{from: current.from, to: current.passage.from}, {from: current.passage.to, to: current.to}]
    : [{from: current.from > 0 && doc[current.from - 1] === ' ' ? current.from - 1 : current.from, to: current.to}];
  view.dispatch({changes, userEvent: 'delete.note'});
  return null;
}

/**
 * Finish an X: delete its words, its note and its marks as one undoable edit.
 * Only the author's own button calls this. One leftover space goes too, and a
 * paragraph that is now empty takes its blank line with it.
 */
export function deleteMarked(view: EditorView, mark: RedPenMark): string | null {
  if (view.state.readOnly) return 'This document is read-only.';
  const before = view.state.doc, doc = before.toString();
  const current = findMarks(doc).find(m => m.from === mark.from && m.to === mark.to);
  if (!current) return 'The text changed. Cancel and open the X again.';
  if (removalReason(current) === null) return 'Only words marked with an X can be deleted here.';
  let {from, to} = current;
  const left = doc.slice(0, from), right = doc.slice(to);
  if (/(?:^|\n)$/.test(left) && /^\n\n(?![ \t]*(?:[-*_]|\n|$))/.test(right)) to += 2;
  else if (/(?:^|\n)$/.test(left) && right.startsWith(' ')) to += 1;
  else if (left.endsWith(' ') && /^(?:[ \n.,;:!?]|$)/.test(right)) from -= 1;
  view.dispatch({changes: {from, to}, selection: {anchor: from}, userEvent: 'delete.note', scrollIntoView: true});
  // An assembled chapter can refuse an edit at a protected scene boundary.
  return view.state.doc === before ? 'These words could not be deleted here. Nothing changed.' : null;
}

/** Move to the next (1) or previous (-1) mark, wrapping around. False when there are none. */
export function gotoMark(view: EditorView, direction: 1 | -1): boolean {
  const marks = findMarks(view.state.doc.toString()); if (!marks.length) return false;
  const head = view.state.selection.main.from;
  const next = direction > 0 ? marks.find(m => m.from > head) ?? marks[0] : [...marks].reverse().find(m => m.from < head) ?? marks[marks.length - 1];
  const range = next.passage ?? {from: next.from, to: next.from};
  view.dispatch({selection: {anchor: range.from, head: range.to}, scrollIntoView: true, userEvent: 'select.mark'});
  return true;
}

/**
 * The fixed request for "Have Heinlein address notes". Sent with `notesOnly`,
 * so the native host also rejects any edit outside the annotated paragraphs.
 */
export const ADDRESS_NOTES_QUESTION = 'Address my notes in this passage. Change only what each note asks for, and nothing else. Delete each note you address, together with the {== and ==} marks around the words it is about; leave any note you cannot address. A note that begins "Removal requested" asks you to delete the marked words themselves, along with the note and its marks.';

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
  if (start < 0) return 'Close this scene’s frontmatter (---) before asking Heinlein to fix your notes.';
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
