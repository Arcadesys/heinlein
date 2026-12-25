import {actionMenu} from './actionMenu';
import {withIcon, type IconName} from './icons';
import {setText} from './studioControls';

export type MoreGroupId = 'scene' | 'book' | 'app';
const GROUPS: readonly {id: MoreGroupId; title: string}[] = [
  {id: 'scene', title: 'This scene'},
  {id: 'book', title: 'This book'},
  {id: 'app', title: 'The app'},
];
/** Commands come from all over the app, so each is matched here by its class or by how its words begin. */
const ICONS: readonly [match: string, icon: IconName][] = [
  ['Find', 'find'], ['Split', 'split'], ['Read beside', 'beside'], ['.review-chapter-action', 'decide'], ['Revise', 'source'],
  ['.back-to-sheets', 'back'], ['Save', 'save'], ['Undo', 'undo'], ['Redo', 'redo'], ['Details', 'details'],
  ['Insert image', 'image'], ['Scene history', 'history'],
  ['.word-count-entry', 'counts'], ['.pill-goal', 'goal'], ['Drafts', 'page'], ['.github-entry', 'branch'], ['New draft', 'add'],
  ['.github-open-entry', 'folder'], ['.publish-entry', 'book'], ['.edit-queue-entry', 'list'], ['.revisions-entry', 'decide'],
  ['.fullscreen-toggle', 'full-screen'], ['.appearance', 'appearance'], ['Shortcuts', 'shortcuts'], ['.update-entry', 'download'],
  ['.first-story-entry', 'guide'], ['AI connections', 'connect'], ['Reviewers', 'heinlein'],
];
function decorate(node: HTMLElement) {
  if (node.tagName !== 'BUTTON') return;
  const found = ICONS.find(([match]) => match[0] === '.' ? node.classList.contains(match.slice(1)) : node.textContent?.startsWith(match));
  if (found) withIcon(node, found[1]);
}

/**
 * One menu for everything that is not needed on every page, sorted by what it acts on:
 * the open scene, the book, or the app. Each group lists its everyday commands; one line
 * at the end shows the rest in place. Command nodes keep their own handlers.
 */
export function createMoreMenu(root: HTMLElement, closed: () => void, instead?: () => HTMLElement | null) {
  const groups = new Map(GROUPS.map(({id, title}) => {
    const section = document.createElement('section'); section.className = 'more-group'; section.dataset.group = id;
    const heading = document.createElement('h3'); heading.textContent = title; heading.id = `more-${id}`;
    section.setAttribute('aria-labelledby', heading.id);
    const everyday = document.createElement('div'); everyday.className = 'more-group-main';
    const rest = document.createElement('div'); rest.className = 'more-group-main more-group-rest'; rest.id = `more-${id}-rest`;
    section.append(heading, everyday, rest);
    return [id, {section, heading, everyday, rest}] as const;
  }));
  let showAll = false;
  const all = document.createElement('button'); all.type = 'button'; all.className = 'more-show-all'; all.setAttribute('data-keeps-menu', '');
  all.setAttribute('aria-controls', GROUPS.map(({id}) => `more-${id}-rest`).join(' '));
  all.addEventListener('click', () => { showAll = !showAll; tidy(); });
  const menu = actionMenu('More actions', [...[...groups.values()].map(group => group.section), all], root, undefined, closed, instead);
  withIcon(menu.button, 'more'); menu.button.textContent = 'More'; menu.button.setAttribute('aria-label', 'More actions'); menu.button.classList.add('more-actions');
  const usable = (host: HTMLElement) => [...host.children].some(node => !(node as HTMLElement).hidden);
  /** An empty group is left out, so the menu never shows a heading over nothing. */
  function tidy() {
    let more = false;
    for (const {section, everyday, rest} of groups.values()) {
      const extra = usable(rest); more ||= extra;
      rest.hidden = !extra || !showAll; section.hidden = rest.hidden && !usable(everyday);
    }
    all.hidden = !more;
    if (all.getAttribute('aria-expanded') !== String(showAll)) all.setAttribute('aria-expanded', String(showAll));
    setText(all, showAll ? 'Show fewer commands' : 'Show all commands');
    withIcon(all, showAll ? 'collapse' : 'expand');
  }
  // Capture, so the groups are current before the menu opens on the same click.
  menu.button.addEventListener('click', () => { showAll = false; tidy(); }, true);
  return {
    ...menu, tidy,
    /** Every command that can be used now, for Find or do. */
    commands: () => [...groups.values()].flatMap(({heading, everyday, rest}) => [...everyday.children, ...rest.children]
      .filter((node): node is HTMLButtonElement => node instanceof HTMLButtonElement && !node.hidden && !node.disabled)
      .map(node => ({node, group: heading.textContent ?? ''}))),
    set(id: MoreGroupId, everyday: HTMLElement[], rest: HTMLElement[], title?: string) {
      const group = groups.get(id)!;
      [...everyday, ...rest].forEach(decorate);
      group.everyday.replaceChildren(...everyday); group.rest.replaceChildren(...rest);
      if (title) group.heading.textContent = title;
      tidy();
    },
    /** Place one command without rebuilding its group: first in the everyday list, or with the rest. */
    first(id: MoreGroupId, node: HTMLElement) { decorate(node); const host = groups.get(id)!.everyday; if (host.firstChild !== node) host.prepend(node); },
    append(id: MoreGroupId, node: HTMLElement) { const host = groups.get(id)!.rest; if (node.parentElement !== host) { decorate(node); host.append(node); } },
  };
}
