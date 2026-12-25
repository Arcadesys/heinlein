import {withIcon, type IconName} from './icons';
import {setText} from './studioControls';
import {formatKeys} from './shortcuts';

export type PlaceId = 'home' | 'plan' | 'write' | 'edit' | 'publish';
const PLACES: readonly {id: PlaceId; label: string; icon: IconName; title: string}[] = [
  {id: 'home', label: 'Home', icon: 'shelf', title: 'Your books, and where you stopped'},
  {id: 'plan', label: 'Plan', icon: 'corkboard', title: 'Every scene as a card you can move'},
  {id: 'write', label: 'Write', icon: 'source', title: 'Back to the page'},
  {id: 'edit', label: 'Edit', icon: 'decide', title: 'Changes waiting for your decision'},
  {id: 'publish', label: 'Publish', icon: 'book', title: 'See your pages and make the book'},
];

/** Home, and the four places of a book. One live row of tabs: the top bar and the Plan board take turns holding it. */
export function createPlaces(go: (place: PlaceId) => void, tools: {find(): void; heinlein(): void}) {
  const element = document.createElement('nav'); element.className = 'places'; element.setAttribute('aria-label', 'Places'); element.hidden = true;
  const buttons = new Map(PLACES.map(({id, label, icon, title}) => {
    const node = document.createElement('button'); node.type = 'button'; node.className = 'place'; node.dataset.place = id; node.title = title;
    const name = document.createElement('span'); name.textContent = label; node.append(name); withIcon(node, icon);
    node.addEventListener('click', () => go(id));
    element.append(node);
    return [id, node] as const;
  }));
  const count = document.createElement('span'); count.className = 'place-count'; count.hidden = true; buttons.get('edit')!.append(' ', count);
  // The page has these two in its own bar. Everywhere else they stand in the same corner, so they are never out of reach.
  const elsewhere = document.createElement('div'); elsewhere.className = 'place-tools';
  const tool = (label: string, icon: IconName, title: string, run: () => void) => {
    const node = document.createElement('button'); node.type = 'button'; node.className = 'place-tool'; node.title = title; node.textContent = label; withIcon(node, icon);
    node.addEventListener('click', run); elsewhere.append(node); return node;
  };
  tool('Heinlein', 'heinlein', 'Back to the page, to ask or revise', tools.heinlein);
  const keys = document.createElement('kbd'); keys.textContent = formatKeys('⌘K');
  tool('Find or do ', 'find', 'Find a scene, or say what to do (Cmd/Ctrl+K)', tools.find).append(keys);
  return {
    element,
    /** Runs on every keystroke, so nothing is written unless it changed. */
    set(state: {shown: boolean; here: PlaceId; waiting: number; edit: boolean; publish: boolean; home: boolean}) {
      if (element.hidden === state.shown) element.hidden = !state.shown;
      for (const id of buttons.keys()) {
        const node = buttons.get(id)!, current = state.here === id;
        if (node.hasAttribute('aria-current') !== current) { if (current) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); }
      }
      const away = state.here !== 'write'; if ((elsewhere.parentElement === element) !== away) { if (away) element.append(elsewhere); else elsewhere.remove(); }
      const home = buttons.get('home')!, edit = buttons.get('edit')!, publish = buttons.get('publish')!;
      if (home.hidden === state.home) home.hidden = !state.home;
      if (edit.hidden === state.edit) edit.hidden = !state.edit;
      if (publish.hidden === state.publish) publish.hidden = !state.publish;
      const waiting = state.waiting ? String(state.waiting) : '';
      if (count.textContent !== waiting) {
        setText(count, waiting); count.hidden = !waiting;
        if (waiting) edit.setAttribute('aria-label', `Edit ${waiting} to decide`); else edit.removeAttribute('aria-label');
      }
    },
  };
}
