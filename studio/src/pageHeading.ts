import './pageHeading.css';
import {StateEffect, StateField, type Extension} from '@codemirror/state';
import {ViewPlugin, type EditorView, type ViewUpdate} from '@codemirror/view';
import type {DraftingState} from './localCore';
import {frontmatterEnd} from './assembledChapter';
import {spineBook} from './spine';

export interface PageHeading {over: string; title: string}

/** What stands at the top of a scene: its chapter, then its own name. Files outside the book have no heading. */
export function sceneHeading(state: DraftingState | null, path: string): PageHeading | null {
  const scene = state?.scenes.find(item => item.path === path); if (!state || !scene?.title) return null;
  if (scene.reference || state.referenceSheets?.some(sheet => sheet.path === path)) return {over: 'Reference sheet', title: scene.title};
  const chapter = spineBook(state, path).chapters.find(item => item.id !== null && item.scenes.some(other => other.path === path));
  return {over: chapter ? `Chapter ${chapter.number}: ${chapter.title}` : '', title: scene.title};
}
/** A chapter opened as one page. */
export function chapterHeading(state: DraftingState | null, title: string, paths: readonly string[]): PageHeading | null {
  if (!title) return null;
  const chapter = state && paths.length ? spineBook(state, paths[0]).chapters.find(item => item.id !== null && item.scenes.some(scene => scene.path === paths[0])) : undefined;
  return {over: chapter?.title === title ? `Chapter ${chapter.number}` : '', title};
}
/** Whether the writing already opens with this name, so the page would only say it twice. */
export function startsWithTitle(source: string, title: string): boolean {
  const first = /^\s*#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(source.slice(frontmatterEnd(source) ?? 0).trimStart().split('\n', 1)[0]);
  return !!first && first[1].trim().toLowerCase() === title.trim().toLowerCase();
}

/**
 * The words are drawn by the stylesheet from these attributes, so they are never part of the manuscript:
 * they cannot be selected, copied or edited. The page's own heading tells assistive technology the same.
 */
function headingElement({over, title}: PageHeading) {
  const node = document.createElement('div'); node.className = 'page-heading'; node.setAttribute('aria-hidden', 'true');
  for (const [name, value] of [['over', over], ['title', title]] as const) {
    if (!value) continue;
    const line = document.createElement('span'); line.className = `page-heading-${name}`; line.dataset.text = value; node.append(line);
  }
  return node;
}
const setHeading = StateEffect.define<PageHeading | null>();
const headingField = StateField.define<PageHeading | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setHeading)) return effect.value;
    return value;
  },
});
/**
 * The heading lies beside the editable words, never among them, in room kept free above the first line.
 * Anything uneditable at the start of the words themselves can swallow the first letters typed there.
 */
const headingLayer = ViewPlugin.fromClass(class {
  node: HTMLElement | null = null;
  sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.room());
  constructor(readonly view: EditorView) { this.draw(); }
  update(update: ViewUpdate) { if (update.startState.field(headingField) !== update.state.field(headingField)) this.draw(); }
  draw() {
    if (this.node) { this.sizes?.unobserve(this.node); this.node.remove(); this.node = null; }
    const heading = this.view.state.field(headingField);
    if (heading) { this.node = headingElement(heading); this.view.scrollDOM.append(this.node); this.sizes?.observe(this.node); }
    this.room();
  }
  room() {
    const next = `${this.node?.offsetHeight ?? 0}px`, style = this.view.scrollDOM.style;
    if (style.getPropertyValue('--page-heading-room') === next) return;
    style.setProperty('--page-heading-room', next); this.view.requestMeasure();
  }
  destroy() { this.sizes?.disconnect(); this.node?.remove(); this.view.scrollDOM.style.removeProperty('--page-heading-room'); }
});
export const pageHeading = (heading: PageHeading | null): Extension => [headingField.init(() => heading), headingLayer];

/** After a rename or a move. Nothing is redrawn when the heading still says the same. */
export function updatePageHeading(view: EditorView, heading: PageHeading | null) {
  const now = view.state.field(headingField, false); if (now === undefined) return;
  if (now?.over === heading?.over && now?.title === heading?.title) return;
  view.dispatch({effects: setHeading.of(heading)});
}
/** The same heading over the Reading view, so the words stay on the same lines in both. */
export function headReader(reader: HTMLElement, heading: PageHeading | null) {
  reader.querySelector(':scope > .page-heading')?.remove();
  if (heading) reader.prepend(headingElement(heading));
}
