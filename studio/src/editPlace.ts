import './editPlace.css';
import {linesDiff} from './proposalDiff';
import type {Revision} from './revisions';
import {button, el} from './studioControls';

export interface EditScene {title: string; chapter: string; text: string}
/** What Edit borrows from the window, so deciding looks like a place in the book and not a pop-up. */
export interface EditPlace {
  /** False when no book is open: a draft keeps the plain list. */
  shown(): boolean;
  /** Take the tabs and the strip into this node. */
  enter(node: HTMLElement): void;
  /** Give them back to the page. */
  leave(): void;
  /** The scene as saved, for reading beside the decision. */
  scene(path: string): Promise<EditScene | null>;
  name(path: string): string;
  /** Where a scene stands in the book, so decisions come in reading order. */
  order(path: string): number;
  write(path: string): void;
  /** The scene being decided, and how many decisions wait in each scene. */
  changed(path: string | null, counts: ReadonlyMap<string, number>): void;
}
export interface TextRange {from: number; to: number}

/** Where a change sits in the scene. Empty when the words are not there any more; a caret range marks an insertion. */
export function changedRanges(text: string, revision: Pick<Revision, 'before' | 'after' | 'review'>): TextRange[] {
  const {before, after, review} = revision;
  if (before === undefined || after === undefined) return [];
  if (review) {
    const bytes = new TextEncoder().encode(text), start = new TextDecoder().decode(bytes.slice(0, review.edit.fromUtf8)).length;
    const from = text.startsWith(before, start) ? start : before && text.indexOf(before) === text.lastIndexOf(before) ? text.indexOf(before) : -1;
    return from < 0 ? [] : [{from, to: from + before.length}];
  }
  if (before !== text) return [];
  const ranges: TextRange[] = []; let at = 0, fresh = true;
  for (const line of linesDiff(before, after)) {
    if (line.kind === 'equal') { at += line.text.length; fresh = true; continue; }
    if (fresh) { ranges.push({from: at, to: at}); fresh = false; }
    if (line.kind === 'remove') { at += line.text.length; ranges[ranges.length - 1].to = at; }
  }
  // The end of a line is not a word to highlight.
  return ranges.map(({from, to}) => ({from, to: from + text.slice(from, to).trimEnd().length}));
}

/** The scene, for reading. The words being decided stand out by reversed colours and an underline, never by hue alone. */
export function scenePage(scene: EditScene, ranges: TextRange[], write: () => void): HTMLElement {
  const page = el('article', '', 'edit-page'); page.setAttribute('aria-label', `${scene.title}, for reading`); page.tabIndex = 0;
  const head = el('header', '', 'edit-page-head'), names = el('div');
  if (scene.chapter) names.append(el('p', scene.chapter, 'edit-page-chapter'));
  names.append(el('h2', scene.title)); head.append(names, button('Open in Write', write));
  const body = el('div', '', 'edit-page-text');
  let at = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)+/.exec(scene.text)?.[0].length ?? 0;
  for (const {from, to} of ranges) {
    if (from < at) continue;
    body.append(scene.text.slice(at, from));
    const mark = el('mark', to > from ? scene.text.slice(from, to) : 'New words go here', to > from ? '' : 'edit-page-insert'); body.append(mark);
    at = to;
  }
  body.append(scene.text.slice(at)); page.append(head, body);
  return page;
}

/** Read words aloud with the voices already on this computer. Nothing is sent anywhere. */
export function hearIt(words: () => string): HTMLButtonElement | null {
  const voice = window.speechSynthesis;
  if (!voice || typeof SpeechSynthesisUtterance === 'undefined') return null;
  let speaking: SpeechSynthesisUtterance | null = null;
  const node = button('Hear it', () => {
    const stop = speaking !== null; speaking = null; voice.cancel(); node.textContent = 'Hear it';
    if (stop) return;
    const utterance = speaking = new SpeechSynthesisUtterance(words());
    utterance.onend = utterance.onerror = () => { if (speaking === utterance) { speaking = null; node.textContent = 'Hear it'; } };
    node.textContent = 'Stop'; voice.speak(utterance);
  }, 'edit-hear');
  return node;
}
export const hush = () => window.speechSynthesis?.cancel();
