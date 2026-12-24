import {revealInPanel} from './studioControls';
import type {MoveSource, MoveTarget} from './manuscriptMoves';
import type {DraftingScene, DraftingState} from './localCore';

export interface BinderHooks {
  state(): DraftingState | null;
  currentPath(): string | null;
  open(path: string): void;
  bindMoveSource?(node: HTMLElement, source: MoveSource): void;
  bindMoveTarget?(node: HTMLElement, resolve: (source: MoveSource, event: DragEvent) => MoveTarget | null, label: string): void;
}

const NO_CHAPTER = '';
const basename = (path: string) => path.split('/').pop() || path;
let binderIds = 0;

/** Chapters and scenes share the drafting panel’s local move and undo flow. */
export function createBinderTree(hooks: BinderHooks) {
  const element = document.createElement('nav'); element.className = 'binder-tree'; element.setAttribute('aria-label', 'Chapters and scenes');
  const heading = document.createElement('h3'); heading.className = 'binder-heading'; heading.textContent = 'Chapters and scenes';
  const list = document.createElement('ul'); list.className = 'binder-list'; list.id = `binder-list-${++binderIds}`;
  const toggleAll = document.createElement('button'); toggleAll.type = 'button'; toggleAll.className = 'binder-toggle-all';
  toggleAll.setAttribute('aria-controls', list.id);
  const header = document.createElement('div'); header.className = 'binder-header'; header.append(heading, toggleAll);
  element.append(header, list);
  const expanded = new Set<string>(); let lastCurrentChapter: string | null = null; let seeded = false;
  let sectionIds: string[] = [];
  toggleAll.addEventListener('click', () => {
    if (sectionIds.length && sectionIds.every(id => expanded.has(id))) expanded.clear();
    else for (const id of sectionIds) expanded.add(id);
    redraw();
  });

  interface Section {id: string; title: string; book: boolean; sections: Section[]; scenes: DraftingScene[]}
  /** Books hold chapters, chapters can hold chapters, and scenes sit in the innermost group (library order). */
  function sectionsOf(state: DraftingState): Section[] {
    const groups = new Map(state.groups.map(group => [group.id, group]));
    const scenes = new Map(state.scenes.map(scene => [scene.id, scene]));
    const loose: DraftingScene[] = [];
    let roots: Section[];
    if (state.library && !state.libraryLegacy) {
      const seen = new Set<string>();
      const build = (parent: string | null): {sections: Section[]; scenes: DraftingScene[]} => {
        const out = {sections: [] as Section[], scenes: [] as DraftingScene[]};
        for (const entry of state.library!.filter(item => item.parentId === parent)) {
          if (seen.has(entry.id)) continue; seen.add(entry.id);
          const group = entry.kind === 'group' ? groups.get(entry.id) : undefined;
          if (group) out.sections.push({id: group.id, title: group.title, book: group.kind === 'book', ...build(group.id)});
          else { const scene = scenes.get(entry.id); if (scene) out.scenes.push(scene); }
        }
        return out;
      };
      const top = build(null); roots = top.sections; loose.push(...top.scenes);
    } else {
      roots = state.groups.map(group => ({id: group.id, title: group.title, book: group.kind === 'book', sections: [],
        scenes: state.scenes.filter(scene => scene.groupId === group.id)}));
      loose.push(...state.scenes.filter(scene => !scene.groupId || !groups.has(scene.groupId)));
    }
    if (loose.length) roots.push({id: NO_CHAPTER, title: 'No chapter', book: false, sections: [], scenes: loose});
    return roots;
  }
  const flatten = (sections: Section[]): Section[] => sections.flatMap(section => [section, ...flatten(section.sections)]);
  const chapterCount = (section: Section): number => section.sections.reduce((sum, child) => sum + (child.scenes.length ? 1 : 0) + chapterCount(child), 0);

  let drawn: {state: ReturnType<typeof hooks.state>; current: string | null} | null = null;
  /** Called on every keystroke with the rest of the status, so it does nothing unless the manuscript or the open scene changed. */
  function refresh() {
    const state = hooks.state(); const current = hooks.currentPath();
    if (drawn && drawn.state === state && drawn.current === current) return;
    const moved = drawn?.current !== current;
    redraw(state, current);
    if (moved) revealInPanel(() => list.querySelector<HTMLElement>('[aria-current="true"]'));
  }
  function redraw(state = hooks.state(), current = hooks.currentPath()) {
    drawn = {state, current};
    list.replaceChildren(); element.hidden = !state || (!state.groups.length && !state.scenes.length);
    if (!state) return;
    const roots = sectionsOf(state); const all = flatten(roots);
    const parents = new Map<string, string | null>();
    const link = (sections: Section[], parent: string | null) => { for (const section of sections) { parents.set(section.id, parent); link(section.sections, section.id); } };
    link(roots, null);
    const openWithAncestors = (id: string | null | undefined) => { while (id !== null && id !== undefined) { expanded.add(id); id = parents.get(id); } };
    const holder = (path: string | null) => path === null ? null : all.find(section => section.scenes.some(scene => scene.path === path))?.id ?? null;
    const currentChapter = holder(current);
    // Follow the author into a new chapter once, then respect any manual collapse.
    if (currentChapter !== null && currentChapter !== lastCurrentChapter) openWithAncestors(currentChapter);
    lastCurrentChapter = currentChapter;
    // With nothing open yet, show the first chapter that has scenes so there is always a way in.
    if (!seeded && state.scenes.length) { seeded = true; if (currentChapter === null) openWithAncestors(all.find(section => section.scenes.length)?.id); }
    sectionIds = all.map(section => section.id);
    const allOpen = sectionIds.length > 0 && sectionIds.every(id => expanded.has(id));
    toggleAll.textContent = allOpen ? 'Collapse all' : 'Expand all';
    toggleAll.setAttribute('aria-label', allOpen ? 'Collapse all chapters' : 'Expand all chapters');
    toggleAll.hidden = sectionIds.length < 2;
    const draw = (sections: Section[], into: HTMLElement) => { for (const section of sections) into.append(sectionItem(section)); };
    function sectionItem(section: Section): HTMLElement {
      const {scenes} = section;
      const item = document.createElement('li'); item.className = section.book ? 'binder-chapter binder-book' : 'binder-chapter';
      const isOpen = expanded.has(section.id);
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'binder-chapter-toggle'; toggle.dataset.chapterId = section.id;
      toggle.setAttribute('aria-expanded', String(isOpen));
      const arrow = document.createElement('span'); arrow.className = 'binder-arrow'; arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = isOpen ? '▾' : '▸';
      const title = document.createElement('span'); title.className = 'binder-title'; title.textContent = section.title;
      const count = document.createElement('span'); count.className = 'binder-count';
      const chapters = chapterCount(section);
      count.textContent = section.sections.length && !scenes.length
        ? `${chapters} ${chapters === 1 ? 'chapter' : 'chapters'}` : `${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}`;
      if (section.book) { const label = document.createElement('span'); label.className = 'binder-book-label'; label.textContent = 'Book'; toggle.append(arrow, label, title, count); }
      else toggle.append(arrow, title, count);
      toggle.addEventListener('click', () => { if (expanded.has(section.id)) expanded.delete(section.id); else expanded.add(section.id); redraw(); });
      if (!section.book) hooks.bindMoveTarget?.(toggle, source => source.kind === 'scene'
        ? section.id === NO_CHAPTER ? {kind: 'ungroupedEnd'} : {kind: 'groupEnd', id: section.id}
        : null, `Drop a scene into ${section.title}`);
      item.append(toggle);
      if (isOpen) {
        if (section.sections.length) { const nested = document.createElement('ul'); nested.className = 'binder-list binder-nested'; draw(section.sections, nested); item.append(nested); }
        if (scenes.length || !section.sections.length) {
          const inner = document.createElement('ul'); inner.className = 'binder-scenes';
          if (!scenes.length) { const empty = document.createElement('li'); empty.className = 'binder-empty muted'; empty.textContent = 'No scenes yet.'; inner.append(empty); }
          for (const scene of scenes) {
            const row = document.createElement('li');
            const open = document.createElement('button'); open.type = 'button'; open.className = 'binder-scene';
            const label = document.createElement('span'); label.textContent = scene.title || basename(scene.path); open.append(label);
            if (scene.path === current) {
              open.setAttribute('aria-current', 'true');
              const here = document.createElement('span'); here.className = 'binder-here'; here.textContent = 'You are here'; open.append(here);
            }
            hooks.bindMoveSource?.(open, {kind: 'scene', id: scene.id});
            open.title = 'Drag onto a chapter to move this scene.';
            open.addEventListener('click', () => hooks.open(scene.path));
            row.append(open); inner.append(row);
          }
          item.append(inner);
        }
      }
      return item;
    }
    draw(roots, list);
  }
  return {element, refresh};
}
