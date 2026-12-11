import {StateEffect, StateField, type EditorState} from '@codemirror/state';
import {Decoration, EditorView, WidgetType, type DecorationSet} from '@codemirror/view';
import './inlineRevision.css';

/**
 * Decide on the page: a Revise result shows inside the writing, where the words
 * live. The old words are struck through and labelled "Old", the proposed words
 * follow, labelled "New", and a card below the paragraph offers Accept and Keep
 * mine. Labels and line styles carry the meaning, never colour alone.
 *
 * Nothing here changes the manuscript. Accept runs the same guarded proposal
 * review as the panel; this only shows the change and routes the decision.
 */
export interface InlineRevision {
  /** Editor (LF) offsets of the words the revision replaces. */
  from: number;
  to: number;
  /** The exact words shown as Old; if the page no longer holds them, the card goes away. */
  before: string;
  replacement: string;
  /** "Heinlein’s revision", or "Heinlein’s revision · fixes 2 notes". */
  title: string;
  accept(): void;
  keep(): void;
  details(): void;
}

const setRevision = StateEffect.define<InlineRevision | null>();

class Label extends WidgetType {
  constructor(readonly text: string, readonly kind: 'old' | 'new') {super();}
  eq(other: Label) {return other.text === this.text && other.kind === this.kind;}
  toDOM() {const node = document.createElement('span'); node.className = `cm-inline-revision-tag cm-inline-revision-tag-${this.kind}`; node.textContent = this.text; return node;}
  ignoreEvent() {return true;}
}
class Replacement extends WidgetType {
  constructor(readonly text: string) {super();}
  eq(other: Replacement) {return other.text === this.text;}
  toDOM() {
    const node = document.createElement('span'); node.className = 'cm-inline-revision-new';
    const tag = document.createElement('span'); tag.className = 'cm-inline-revision-tag cm-inline-revision-tag-new'; tag.textContent = 'New';
    const words = document.createElement('ins'); words.textContent = this.text || '(remove these words)';
    node.append(' ', tag, words); return node;
  }
  ignoreEvent() {return true;}
}
class Card extends WidgetType {
  constructor(readonly revision: InlineRevision) {super();}
  eq(other: Card) {return other.revision === this.revision;}
  toDOM() {
    const card = document.createElement('section'); card.className = 'cm-inline-revision-card'; card.setAttribute('aria-label', this.revision.title);
    const title = document.createElement('h3'); title.textContent = this.revision.title;
    const note = document.createElement('p'); note.textContent = 'Old words are struck through; new words are underlined. Nothing changes until you accept.';
    const row = document.createElement('div'); row.className = 'cm-inline-revision-actions';
    const action = (label: string, run: () => void, primary = false) => {
      const control = document.createElement('button'); control.type = 'button'; control.textContent = label; if (primary) control.className = 'primary';
      control.addEventListener('mousedown', event => event.preventDefault());
      control.addEventListener('click', event => {event.preventDefault(); event.stopPropagation(); run();});
      row.append(control); return control;
    };
    action('✓ Accept', () => this.revision.accept(), true);
    action('Keep mine', () => this.revision.keep());
    action('Details in Heinlein', () => this.revision.details());
    card.append(title, note, row); return card;
  }
  ignoreEvent() {return true;}
}

function decorations(state: EditorState, revision: InlineRevision | null): DecorationSet {
  if (!revision || revision.from < 0 || revision.to > state.doc.length || revision.to < revision.from) return Decoration.none;
  if (state.doc.sliceString(revision.from, revision.to) !== revision.before) return Decoration.none;
  const lineEnd = state.doc.lineAt(revision.to).to;
  const ranges = [Decoration.widget({widget: new Label('Old', 'old'), side: -1}).range(revision.from)];
  if (revision.to > revision.from) ranges.push(Decoration.mark({class: 'cm-inline-revision-old'}).range(revision.from, revision.to));
  ranges.push(Decoration.widget({widget: new Replacement(revision.replacement), side: 1}).range(revision.to));
  ranges.push(Decoration.widget({widget: new Card(revision), side: 2, block: true}).range(lineEnd));
  return Decoration.set(ranges, true);
}

export const inlineRevisionField = StateField.define<{revision: InlineRevision | null; decorations: DecorationSet}>({
  create: () => ({revision: null, decorations: Decoration.none}),
  update(value, transaction) {
    let revision = value.revision;
    for (const effect of transaction.effects) if (effect.is(setRevision)) revision = effect.value;
    if (revision && transaction.docChanged && revision === value.revision) {
      revision = {...revision, from: transaction.changes.mapPos(revision.from, 1), to: transaction.changes.mapPos(revision.to, -1)};
      // The words changed under the card (an accept, an undo, or typing): the decision no longer applies here.
      if (transaction.state.doc.sliceString(revision.from, revision.to) !== revision.before) revision = null;
    }
    if (revision === value.revision && !transaction.docChanged) return value;
    return {revision, decorations: decorations(transaction.state, revision)};
  },
  provide: field => EditorView.decorations.from(field, value => value.decorations),
});

export function showInlineRevision(view: EditorView, revision: InlineRevision | null) {
  if (!view.state.field(inlineRevisionField, false)) return false;
  view.dispatch({effects: setRevision.of(revision)});
  return Boolean(view.state.field(inlineRevisionField).revision);
}
