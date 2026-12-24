import {Facet, StateEffect, StateField, type EditorState, type Range, type Text} from '@codemirror/state';
import {Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate} from '@codemirror/view';
import {findMarks, gotoMark, NOTE_CLOSE, NOTE_OPEN, PASSAGE_CLOSE, removalReason, type RedPenMark} from './authorComments';

/**
 * Red-pen notes, drawn like marks on a printed page: the marked words are
 * underlined, each note shrinks to a numbered circle in the text, and its
 * words sit in the right margin beside the line. The source never changes.
 *
 * When there is no room in the margin, or the author asks to see note markup,
 * notes stay inline in red ink instead. Every mark has a shape (underline,
 * numbered circle, margin bar), never color alone. Words marked with X
 * stay clear to read between thick brackets, and their number sits in a square
 * with a cross.
 */

/** Opens a note to edit or clear it. Provided by the host; marks are read-only without one. */
export const redPenOpen = Facet.define<(view: EditorView, mark: RedPenMark, number: number) => void>();
const MARGIN_MIN = 180;
/** Collapsed to the margin, notes are just their numbered circles, so they fit beside narrower pages too. */
const MARGIN_MIN_COLLAPSED = 52;
const PREFERENCE = 'heinlein-margin-notes';
function storedExpanded() { try { return localStorage.getItem(PREFERENCE) !== 'collapsed'; } catch { return true; } }
const MARGIN_GAP = 28;

export const setMarginRoom = StateEffect.define<boolean>();
export const setShowMarkup = StateEffect.define<boolean>();
export const setNotesExpanded = StateEffect.define<boolean>();
interface Mode {room: boolean; markup: boolean; expanded: boolean}
const mode = StateField.define<Mode>({
  create: () => ({room: false, markup: false, expanded: storedExpanded()}),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setMarginRoom) && effect.value !== value.room) value = {...value, room: effect.value};
      if (effect.is(setShowMarkup) && effect.value !== value.markup) value = {...value, markup: effect.value};
      if (effect.is(setNotesExpanded) && effect.value !== value.expanded) value = {...value, expanded: effect.value};
    }
    return value;
  },
});
export function collapsed(state: EditorState) { const m = state.field(mode, false); return Boolean(m && m.room && !m.markup); }
export function showingMarkup(state: EditorState) { return Boolean(state.field(mode, false)?.markup); }
export function notesExpanded(state: EditorState) { return state.field(mode, false)?.expanded ?? true; }
/** Expand the margin notes to their full words, or collapse them to numbered circles. Remembered. */
export function toggleMarginNotes(view: EditorView, expanded = !notesExpanded(view.state)) {
  try { localStorage.setItem(PREFERENCE, expanded ? 'expanded' : 'collapsed'); } catch { /* private mode: this session only */ }
  view.dispatch({effects: setNotesExpanded.of(expanded)});
}

const known = new WeakMap<Text, RedPenMark[]>();
/** The marks in a document. The page, the margin and the bars each ask after every keystroke; only the first one searches. */
function marksOf(doc: Text): RedPenMark[] {
  let marks = known.get(doc);
  if (!marks) known.set(doc, marks = findMarks(doc.toString()));
  return marks;
}

function label(mark: RedPenMark, number: number) {
  const reason = removalReason(mark);
  if (reason !== null) return `X ${number}, removal requested${reason ? `: ${reason}` : ''}`;
  return mark.note ? `Note ${number}: ${mark.note.text.trim()}` : `Mark ${number}, no note`;
}

class Chip extends WidgetType {
  constructor(readonly number: number, readonly mark: RedPenMark) { super(); }
  eq(other: Chip) { return other.number === this.number && other.mark.note?.text === this.mark.note?.text; }
  toDOM(view: EditorView) {
    const chip = document.createElement('span'); chip.className = 'cm-redpen-chip'; chip.textContent = String(this.number);
    if (removalReason(this.mark) !== null) { chip.classList.add('cm-redpen-chip-x'); chip.textContent = `✕ ${this.number}`; }
    chip.setAttribute('role', 'button'); chip.setAttribute('aria-label', `${label(this.mark, this.number)}. Click to edit or clear.`);
    chip.title = this.mark.note?.text.trim() ?? '';
    chip.addEventListener('mousedown', event => event.preventDefault());
    chip.addEventListener('click', event => { event.preventDefault(); open(view, this.number); });
    return chip;
  }
  ignoreEvent() { return true; }
}

/** Marks are found by number: their positions shift with every edit above them, while their drawn circles and cards stay. */
function open(view: EditorView, number: number) {
  const mark = marksOf(view.state.doc)[number - 1];
  if (!mark) return;
  for (const handler of view.state.facet(redPenOpen)) handler(view, mark, number);
}

const passage = Decoration.mark({class: 'cm-redpen-passage'});
const removal = Decoration.mark({class: 'cm-redpen-passage cm-redpen-removal'});
// Brackets hang off the first and last letters as paint, so they add no width and no line breaks.
const bracketOpen = Decoration.mark({class: 'cm-redpen-bracket-open'});
const bracketClose = Decoration.mark({class: 'cm-redpen-bracket-close'});
const ink = Decoration.mark({class: 'cm-author-comment', attributes: {title: 'Note for Heinlein. Not published.'}});
const delimiter = Decoration.mark({class: 'cm-redpen-delimiter'});
const hide = Decoration.replace({});

function build(state: EditorState): {decorations: DecorationSet; atomic: DecorationSet} {
  const marks = marksOf(state.doc);
  if (!marks.length) return {decorations: Decoration.none, atomic: Decoration.none};
  const text = state.doc.toString();
  const fold = collapsed(state);
  const ranges: Range<Decoration>[] = [], atomic: Range<Decoration>[] = [];
  marks.forEach((mark, index) => {
    if (mark.passage) {
      const opening = {from: mark.from, to: mark.passage.from}, close = {from: mark.passage.to, to: mark.passage.to + PASSAGE_CLOSE.length};
      if (fold) { ranges.push(hide.range(opening.from, opening.to), hide.range(close.from, close.to)); atomic.push(hide.range(opening.from, opening.to), hide.range(close.from, close.to)); }
      else ranges.push(delimiter.range(opening.from, opening.to), delimiter.range(close.from, close.to));
      const {from, to} = mark.passage;
      if (to > from) {
        const x = removalReason(mark) !== null;
        ranges.push((x ? removal : passage).range(from, to));
        if (x) {
          const first = [...text.slice(from, from + 2)][0].length, last = [...text.slice(Math.max(from, to - 2), to)].pop()!.length;
          ranges.push(bracketOpen.range(from, from + first), bracketClose.range(to - last, to));
        }
      }
    }
    if (mark.note) {
      if (fold) {
        const chip = Decoration.replace({widget: new Chip(index + 1, mark)});
        ranges.push(chip.range(mark.note.from, mark.note.to)); atomic.push(chip.range(mark.note.from, mark.note.to));
      } else {
        ranges.push(ink.range(mark.note.from, mark.note.to));
        ranges.push(delimiter.range(mark.note.from, mark.note.from + NOTE_OPEN.length), delimiter.range(mark.note.to - NOTE_CLOSE.length, mark.note.to));
      }
    }
  });
  return {decorations: Decoration.set(ranges, true), atomic: Decoration.set(atomic, true)};
}

const marksField = StateField.define<{decorations: DecorationSet; atomic: DecorationSet}>({
  create: state => build(state),
  update: (value, transaction) => transaction.docChanged || transaction.effects.some(e => e.is(setMarginRoom) || e.is(setShowMarkup)) ? build(transaction.state) : value,
  provide: field => [EditorView.decorations.from(field, v => v.decorations), EditorView.atomicRanges.of(view => view.state.field(field).atomic)],
});

/** The margin column: one note per mark, level with its line, never overlapping. */
const margin = ViewPlugin.fromClass(class {
  dom: HTMLElement;
  constructor(readonly view: EditorView) {
    this.dom = document.createElement('div'); this.dom.className = 'cm-redpen-margin'; this.dom.setAttribute('aria-label', 'Notes in the margin');
    this.dom.setAttribute('role', 'list');
    this.bars = document.createElement('div'); this.bars.className = 'cm-redpen-bars'; this.bars.setAttribute('aria-hidden', 'true');
    view.dom.append(this.dom, this.bars);
    this.schedule();
    this.observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.schedule()) : null;
    this.observer?.observe(view.dom);
    window.addEventListener('resize', this.schedule);
  }
  observer: ResizeObserver | null;
  toggle: HTMLElement | null = null;
  head: HTMLElement | null = null;
  bars: HTMLElement;
  update(update: ViewUpdate) {
    if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.some(t => t.effects.some(e => e.is(setMarginRoom) || e.is(setShowMarkup) || e.is(setNotesExpanded)))) this.schedule();
  }
  barSignature = '';
  schedule = () => {
    this.view.requestMeasure({key: this, read: view => this.read(view), write: (measure, view) => this.write(measure, view)});
  };
  read(view: EditorView) {
    const editor = view.dom.getBoundingClientRect();
    const pane = view.dom.closest<HTMLElement>('.active-document-pane, .document-reading-panes');
    // The pane's inner right edge (inside any scrollbar), or the window's.
    const right = pane ? pane.getBoundingClientRect().right - (pane.offsetWidth - pane.clientWidth) : window.innerWidth;
    const room = right - editor.right - MARGIN_GAP;
    const marks = marksOf(view.state.doc);
    const offset = view.documentTop - editor.top;
    const tops = marks.map(mark => view.lineBlockAt(mark.from).top + offset);
    // One bar per marked line in the left margin, the height of one text line.
    const lineHeight = view.defaultLineHeight;
    const bars = [...new Set(marks.map(mark => Math.round(view.lineBlockAt(mark.from).top + offset)))];
    return {room, marks, tops, bars, lineHeight};
  }
  write({room, marks, tops, bars, lineHeight}: {room: number; marks: RedPenMark[]; tops: number[]; bars: number[]; lineHeight: number}, view: EditorView) {
    const barSignature = `${lineHeight}:${bars}`;
    if (barSignature !== this.barSignature) {
      this.barSignature = barSignature;
      this.bars.replaceChildren(...bars.map(top => { const bar = document.createElement('span'); bar.style.top = `${top + lineHeight * 0.18}px`; bar.style.height = `${lineHeight * 0.64}px`; return bar; }));
    }
    // Expanded notes need a wide margin; when it is narrower they fold to numbered circles on their own.
    const wanted = notesExpanded(view.state), cramped = wanted && room < MARGIN_MIN;
    const expanded = wanted && !cramped;
    const fits = room >= MARGIN_MIN_COLLAPSED;
    if (fits !== view.state.field(mode).room) queueMicrotask(() => { if (!this.destroyed) view.dispatch({effects: setMarginRoom.of(fits)}); });
    const show = fits && collapsed(view.state);
    const hidden = !show || !marks.length;
    if (this.dom.hidden !== hidden) this.dom.hidden = hidden;
    if (hidden) { if (this.dom.firstChild) { this.dom.replaceChildren(); delete this.dom.dataset.signature; } return; }
    this.dom.style.width = expanded ? `${Math.min(room - 8, 340)}px` : ''; this.dom.style.left = `calc(100% + ${MARGIN_GAP}px)`;
    this.dom.classList.toggle('collapsed', !expanded);
    const signature = JSON.stringify([expanded, cramped, room < MARGIN_MIN, marks.map(m => [removalReason(m) !== null, m.note?.text ?? null])]);
    if (this.dom.dataset.signature !== signature) {
      this.dom.dataset.signature = signature;
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'cm-redpen-toggle';
      // A word wherever there is room for one; the bare arrow only when the margin is too narrow to open.
      toggle.textContent = expanded ? 'Collapse ›' : room < MARGIN_MIN ? '‹' : '‹ Notes';
      toggle.setAttribute('aria-label', expanded ? 'Collapse notes to the margin' : 'Expand notes in the margin');
      toggle.title = cramped ? 'Not enough room to expand notes here. Widen the window.' : expanded ? 'Collapse notes to numbered circles in the margin' : 'Expand notes to show their words';
      toggle.setAttribute('aria-expanded', String(expanded));
      if (cramped) toggle.setAttribute('aria-disabled', 'true');
      toggle.addEventListener('mousedown', event => event.preventDefault());
      toggle.addEventListener('click', () => { if (!cramped) toggleMarginNotes(view); });
      this.toggle = toggle;
      // Stepping through notes lives with the notes, not in a menu.
      const steps = expanded && marks.length > 1 ? ([[-1, '↑ Previous', 'Previous note'], [1, '↓ Next', 'Next note']] as const).map(([direction, text, name]) => {
        const step = document.createElement('button'); step.type = 'button'; step.className = 'cm-redpen-step'; step.textContent = text; step.setAttribute('aria-label', name); step.title = name;
        step.addEventListener('mousedown', event => event.preventDefault());
        step.addEventListener('click', () => { gotoMark(view, direction); view.focus(); });
        return step;
      }) : [];
      const head = document.createElement('div'); head.className = 'cm-redpen-head'; head.append(toggle, ...steps);
      this.head = head;
      this.dom.replaceChildren(head, ...marks.map((mark, index) => {
        const item = document.createElement('button'); item.type = 'button'; item.className = 'cm-redpen-note'; item.setAttribute('role', 'listitem');
        const number = document.createElement('span'); number.className = 'cm-redpen-number'; number.textContent = String(index + 1); number.setAttribute('aria-hidden', 'true');
        const reason = removalReason(mark);
        const words = document.createElement('span'); words.className = 'cm-redpen-words'; words.textContent = reason !== null ? `X out${reason ? `: ${reason}` : ''}` : mark.note ? mark.note.text.trim() : 'No note';
        if (reason !== null) { item.classList.add('cm-redpen-note-x'); number.textContent = `✕ ${index + 1}`; }
        if (!mark.note) words.classList.add('muted');
        item.append(number); if (expanded) item.append(words); else item.title = words.textContent ?? '';
        item.setAttribute('aria-label', `${label(mark, index + 1)}. Edit or clear.`);
        item.addEventListener('mousedown', event => event.preventDefault());
        item.addEventListener('click', () => open(view, index + 1));
        return item;
      }));
    }
    // Cards start under the Collapse / Expand control at the top of the margin.
    let floor = this.head ? this.head.offsetHeight + 10 : 0;
    // Every height is read before any card moves, so the browser lays the margin out once and not once per card.
    const cards = [...this.dom.querySelectorAll<HTMLElement>('.cm-redpen-note')];
    const heights = cards.map(card => card.offsetHeight);
    cards.forEach((card, index) => {
      const top = Math.max(tops[index], floor), place = `${top}px`;
      if (card.style.top !== place) card.style.top = place;
      floor = top + heights[index] + 8;
    });
  }
  destroyed = false;
  destroy() { this.destroyed = true; this.observer?.disconnect(); window.removeEventListener('resize', this.schedule); this.dom.remove(); this.bars.remove(); }
});

export const redPenMarks = [mode, marksField, margin];
