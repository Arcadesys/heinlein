import {withIcon, type IconName} from './icons';
import {setText} from './studioControls';

export type PlaceId = 'plan' | 'write' | 'edit' | 'publish';
const PLACES: readonly {id: PlaceId; label: string; icon: IconName; title: string; dialog?: boolean}[] = [
  {id: 'plan', label: 'Plan', icon: 'corkboard', title: 'Every scene as a card you can move'},
  {id: 'write', label: 'Write', icon: 'source', title: 'Back to the page'},
  {id: 'edit', label: 'Edit', icon: 'decide', title: 'Changes waiting for your decision'},
  {id: 'publish', label: 'Publish', icon: 'book', title: 'Make your book', dialog: true},
];

/** The four places of a book. One live row of tabs: the top bar and the Plan board take turns holding it. */
export function createPlaces(go: (place: PlaceId) => void) {
  const element = document.createElement('nav'); element.className = 'places'; element.setAttribute('aria-label', 'Places'); element.hidden = true;
  const buttons = new Map(PLACES.map(({id, label, icon, title, dialog}) => {
    const node = document.createElement('button'); node.type = 'button'; node.className = 'place'; node.dataset.place = id; node.title = title;
    const name = document.createElement('span'); name.textContent = label; node.append(name); withIcon(node, icon);
    if (dialog) node.setAttribute('aria-haspopup', 'dialog');
    node.addEventListener('click', () => go(id));
    element.append(node);
    return [id, node] as const;
  }));
  const count = document.createElement('span'); count.className = 'place-count'; count.hidden = true; buttons.get('edit')!.append(' ', count);
  return {
    element,
    /** Runs on every keystroke, so nothing is written unless it changed. */
    set(state: {shown: boolean; here: 'plan' | 'write' | 'edit'; waiting: number; edit: boolean; publish: boolean}) {
      if (element.hidden === state.shown) element.hidden = !state.shown;
      for (const id of ['plan', 'write', 'edit'] as const) {
        const node = buttons.get(id)!, current = state.here === id;
        if (node.hasAttribute('aria-current') !== current) { if (current) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); }
      }
      const edit = buttons.get('edit')!, publish = buttons.get('publish')!;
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
