import {actionMenu} from './actionMenu';

export type MoreGroupId = 'scene' | 'book' | 'app';
const GROUPS: readonly {id: MoreGroupId; title: string; more: string}[] = [
  {id: 'scene', title: 'This scene', more: 'More for this scene'},
  {id: 'book', title: 'This book', more: 'More for this book'},
  {id: 'app', title: 'The app', more: 'More for the app'},
];

/**
 * One menu for everything that is not needed on every page, sorted by what it acts on:
 * the open scene, the book, or the app. Each group lists its everyday commands and
 * folds the rest under one labelled line. Command nodes keep their own handlers.
 */
export function createMoreMenu(root: HTMLElement, closed: () => void) {
  const groups = new Map(GROUPS.map(({id, title, more}) => {
    const section = document.createElement('section'); section.className = 'more-group'; section.dataset.group = id;
    const heading = document.createElement('h3'); heading.textContent = title; heading.id = `more-${id}`;
    section.setAttribute('aria-labelledby', heading.id);
    const everyday = document.createElement('div'); everyday.className = 'more-group-main';
    const fold = document.createElement('details'); fold.className = 'more-group-rest';
    const summary = document.createElement('summary'); summary.textContent = more;
    const rest = document.createElement('div'); rest.className = 'more-group-main';
    fold.append(summary, rest); section.append(heading, everyday, fold);
    return [id, {section, heading, everyday, fold, rest}] as const;
  }));
  const menu = actionMenu('More actions', [...groups.values()].map(group => group.section), root, undefined, closed);
  menu.button.textContent = 'More'; menu.button.setAttribute('aria-label', 'More actions'); menu.button.classList.add('more-actions');
  const usable = (host: HTMLElement) => [...host.children].some(node => !(node as HTMLElement).hidden);
  /** An empty group or fold is left out, so the menu never shows a heading over nothing. */
  function tidy() {
    for (const {section, everyday, fold, rest} of groups.values()) {
      fold.hidden = !usable(rest); section.hidden = fold.hidden && !usable(everyday);
    }
  }
  // Capture, so the groups are current before the menu opens on the same click.
  menu.button.addEventListener('click', () => { for (const {fold} of groups.values()) fold.open = false; tidy(); }, true);
  return {
    ...menu, tidy,
    set(id: MoreGroupId, everyday: HTMLElement[], rest: HTMLElement[], title?: string) {
      const group = groups.get(id)!;
      group.everyday.replaceChildren(...everyday); group.rest.replaceChildren(...rest);
      if (title) group.heading.textContent = title;
      tidy();
    },
    /** Place one command without rebuilding its group: first in the everyday list, or in the fold. */
    first(id: MoreGroupId, node: HTMLElement) { const host = groups.get(id)!.everyday; if (host.firstChild !== node) host.prepend(node); },
    append(id: MoreGroupId, node: HTMLElement) { const host = groups.get(id)!.rest; if (node.parentElement !== host) host.append(node); },
  };
}
