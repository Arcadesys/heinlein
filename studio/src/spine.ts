import './spine.css';
import type {DraftingScene, DraftingState, LibraryEntry} from './localCore';
import {libraryPointerDrag, type LibraryDragSource, type LibraryDropTarget} from './libraryPointerDrag';
import {withIcon} from './icons';

export interface SpineChapter {id: string | null; title: string; number: number | null; scenes: DraftingScene[]}
const named = (scene: DraftingScene) => scene.title || scene.path.split('/').pop() || scene.path;

/** The scenes that are read, in order. Reference sheets are kept beside the book, not in it. */
export function readingScenes(state: DraftingState): DraftingScene[] {
  const scenes = state.scenes.filter(scene => !state.referenceSheets?.some(sheet => sheet.path === scene.path));
  if (!state.library || state.libraryLegacy) return scenes;
  const byId = new Map(scenes.map(scene => [scene.id, scene])), under = (parent: string | null): DraftingScene[] =>
    state.library!.filter(entry => entry.parentId === parent).flatMap(entry => entry.kind === 'group' ? under(entry.id) : byId.get(entry.id) ?? []);
  return under(null);
}
/** The book a scene is in, when the project holds several. */
export function bookOf(state: DraftingState, path: string | null): {id: string; title: string} | null {
  const entries = new Map((state.library && !state.libraryLegacy ? state.library : []).map(entry => [entry.id, entry]));
  const open = readingScenes(state).find(scene => scene.path === path); let top: string | null = null;
  for (let id = open ? entries.get(open.id)?.parentId ?? null : null; id; id = entries.get(id)?.parentId ?? null) top = id;
  if (!top || ![...entries.values()].some(entry => entry.kind === 'group' && entry.parentId === top)) return null;
  return {id: top, title: state.groups.find(group => group.id === top)?.title ?? ''};
}
/** The strip shows one book. In a project of several, that is the book the open scene is in. */
export function spineBook(state: DraftingState, path: string | null): {scenes: DraftingScene[]; chapters: SpineChapter[]} {
  let scenes = readingScenes(state);
  const entries = new Map((state.library && !state.libraryLegacy ? state.library : []).map(entry => [entry.id, entry]));
  const parentOf = (scene: DraftingScene) => entries.size ? entries.get(scene.id)?.parentId ?? null : scene.groupId;
  const topOf = (scene: DraftingScene) => { let top: string | null = null; for (let id = parentOf(scene); id; id = entries.get(id)?.parentId ?? null) top = id; return top; };
  const book = bookOf(state, path)?.id ?? null;
  if (book) scenes = scenes.filter(scene => topOf(scene) === book);
  const chapters: SpineChapter[] = []; let number = 0;
  for (const scene of scenes) {
    const id = parentOf(scene), group = id === book ? undefined : state.groups.find(item => item.id === id);
    const last = chapters[chapters.length - 1];
    const own = group ? chapters.find(chapter => chapter.id === group.id) : last?.id === null ? last : undefined;
    if (own) own.scenes.push(scene);
    else chapters.push({id: group?.id ?? null, title: group?.title ?? named(scene), number: group ? ++number : null, scenes: [scene]});
  }
  // Scenes outside any chapter stand where they are read.
  for (const chapter of chapters) if (chapter.id === null && chapter.scenes.length > 1) chapter.title = `${named(chapter.scenes[0])} and ${chapter.scenes.length - 1} more`;
  return {scenes, chapters};
}

interface Guard {revision: string; repositoryId: string}
interface SpineHooks {
  open(path: string): void;
  report(message: string): void;
  entries(): LibraryEntry[];
  beginMove(): Guard | null;
  move(source: LibraryDragSource, target: LibraryDropTarget, guard: Guard): Promise<void>;
  step(sceneId: string, delta: -1 | 1): Promise<void>;
}

/**
 * The book along the bottom of the window: every chapter in order, with the scenes of the chapter
 * you are in laid out beside its name. Scenes open with a click and move by dragging or Option and an arrow.
 */
export function createSpine(hooks: SpineHooks) {
  const element = document.createElement('nav'); element.className = 'spine'; element.setAttribute('aria-label', 'Chapters and scenes'); element.hidden = true;
  const track = document.createElement('div'); track.className = 'spine-track';
  const steps = document.createElement('div'); steps.className = 'spine-steps';
  element.append(track, steps);
  let state: DraftingState | null = null, path: string | null = null, counts: ReadonlyMap<string, number> | null = null, drawn = false;

  const make = (className: string, label: string, run: () => void) => {
    const node = document.createElement('button'); node.type = 'button'; node.className = className; node.setAttribute('aria-label', label); node.addEventListener('click', run); return node;
  };
  const text = (className: string, value: string) => { const node = document.createElement('span'); node.className = className; node.textContent = value; return node; };

  /** In Edit, each scene says how many decisions wait in it. */
  function label(node: HTMLElement, name: string, title: string, scenes: DraftingScene[]) {
    const waiting = scenes.reduce((sum, scene) => sum + (counts?.get(scene.path) ?? 0), 0), words = text('spine-words', '');
    words.append(text('spine-title', title)); node.append(words);
    if (!waiting) return;
    words.append(' ', text('spine-count', `${waiting} to decide`)); node.setAttribute('aria-label', node.getAttribute('aria-label')!.replace(name, () => `${name} ${waiting} to decide`));
  }
  function chapterButton(chapter: SpineChapter) {
    const node = make('spine-chapter', `${chapter.number ? `${chapter.number} ` : ''}${chapter.title}: ${chapter.number ? 'open this chapter' : 'open the scene'}`, () => hooks.open(chapter.scenes[0].path));
    node.title = chapter.title;
    if (chapter.id) node.dataset.chapterId = chapter.id;
    if (chapter.number) node.append(text('spine-number', String(chapter.number)), ' ');
    label(node, `${chapter.number ? `${chapter.number} ` : ''}${chapter.title}`, chapter.title, chapter.scenes);
    return node;
  }
  function sceneButton(scene: DraftingScene, here: boolean) {
    const slot = document.createElement('div'); slot.className = 'spine-slot';
    const node = make('spine-scene', here ? `${named(scene)}, the open scene` : `Go to ${named(scene)}`, () => hooks.open(scene.path));
    node.dataset.sceneId = scene.id; node.title = named(scene); label(node, named(scene), named(scene), [scene]);
    if (here) node.setAttribute('aria-current', 'true');
    node.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
    drag.bind(node, {id: scene.id, kind: 'scene'});
    slot.append(node); return slot;
  }
  function draw() {
    track.replaceChildren(); steps.replaceChildren(); drawn = true;
    if (!state) return;
    const {scenes, chapters} = spineBook(state, path), index = scenes.findIndex(scene => scene.path === path), current = scenes[index];
    for (const chapter of chapters) {
      if (!current || !chapter.scenes.includes(current)) { track.append(chapterButton(chapter)); continue; }
      const open = document.createElement('div'); open.className = 'spine-open'; open.setAttribute('role', 'group');
      open.setAttribute('aria-label', chapter.id ? `Chapter ${chapter.number}: ${chapter.title}` : 'Scenes outside a chapter');
      if (chapter.id) {
        const name = document.createElement('div'); name.className = 'spine-name'; name.title = chapter.title; name.dataset.chapterId = chapter.id;
        name.append(text('spine-number', String(chapter.number)), text('spine-title', chapter.title)); open.append(name);
      }
      open.append(...chapter.scenes.map(scene => sceneButton(scene, scene === current)));
      track.append(open);
    }
    // Large text or a small window: one line with where you are and the way to either side.
    const before = scenes[index - 1], after = index < 0 ? scenes[0] : scenes[index + 1];
    const back = make('spine-step', before ? `Previous scene: ${named(before)}` : 'This is the first scene', () => { if (before) hooks.open(before.path); });
    const next = make('spine-step spine-next', after ? `Next scene: ${named(after)}` : 'This is the last scene', () => { if (after) hooks.open(after.path); });
    withIcon(back, 'back'); withIcon(next, 'back'); back.disabled = !before; next.disabled = !after;
    const here = document.createElement('p'); here.className = 'spine-here';
    here.append(text('spine-title', current ? named(current) : 'No scene open'), text('spine-place', current ? `${index + 1} of ${scenes.length}` : ''));
    steps.append(back, here, next);
  }
  /** Bring the open scene into view in a long book, without moving anything else on the page. */
  function center() {
    const here = track.querySelector<HTMLElement>('[aria-current]'); if (!here || track.scrollWidth <= track.clientWidth) return;
    const a = here.getBoundingClientRect(), b = track.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) track.scrollLeft += a.left + a.width / 2 - b.left - b.width / 2;
  }
  const sceneNode = (id: string) => [...track.querySelectorAll<HTMLElement>('.spine-scene')].find(node => node.dataset.sceneId === id);
  function landed(id: string) {
    const node = sceneNode(id); if (!node) return;
    node.classList.add('sheet-landed'); setTimeout(() => node.classList.remove('sheet-landed'), 1200);
  }
  const title = (id: string) => { const scene = state?.scenes.find(item => item.id === id); return scene ? named(scene) : 'scene'; };
  function resolve(source: LibraryDragSource, x: number, y: number): LibraryDropTarget | null {
    const hit = document.elementFromPoint(x, y); if (!hit || !track.contains(hit)) return null;
    const name = title(source.id), slot = hit.closest<HTMLElement>('.spine-slot'), node = slot?.querySelector<HTMLElement>('.spine-scene');
    if (node) {
      const id = node.dataset.sceneId!; if (id === source.id) return null;
      const entries = hooks.entries(), entry = entries.find(item => item.id === id); if (!entry) return null;
      const siblings = entries.filter(item => item.parentId === entry.parentId), at = siblings.findIndex(item => item.id === id), from = siblings.findIndex(item => item.id === source.id);
      const box = node.getBoundingClientRect(), before = x <= box.left + box.width / 2, beforeId = before ? id : siblings[at + 1]?.id ?? null;
      const stays = from >= 0 && (beforeId === source.id || beforeId === (siblings[from + 1]?.id ?? null));
      const place = `${before ? 'before' : 'after'} “${title(id)}”`;
      return {parentId: entry.parentId, beforeId, marker: node, upright: true, side: before ? 'before' : 'after', label: `Move “${name}” ${place}`, place: stays ? 'Stays where it is' : place[0].toUpperCase() + place.slice(1)};
    }
    const chapter = hit.closest<HTMLElement>('[data-chapter-id]'); if (!chapter) return null;
    const label = state?.groups.find(group => group.id === chapter.dataset.chapterId)?.title;
    return {parentId: chapter.dataset.chapterId!, beforeId: null, marker: chapter, side: 'inside', label: `Move “${name}” to the end of “${label}”`, place: `End of “${label}”`};
  }
  const drag = libraryPointerDrag<Guard>(track, {
    begin: () => hooks.beginMove(),
    describe: source => ({title: title(source.id), detail: '', row: sceneNode(source.id) ?? null}),
    resolve, announce: message => hooks.report(message),
    drop: (source, target, guard) => { void hooks.move(source, target, guard).then(() => landed(source.id)); },
  });
  track.addEventListener('keydown', event => {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const id = (event.target as HTMLElement).closest<HTMLElement>('.spine-scene')?.dataset.sceneId; if (!id) return;
    event.preventDefault(); event.stopPropagation(); if (event.repeat) return;
    void hooks.step(id, event.key === 'ArrowLeft' ? -1 : 1).then(() => { landed(id); sceneNode(id)?.focus({preventScroll: true}); });
  });
  return {
    element, center,
    /** Runs on every keystroke. Redraws only when the book or the open scene is a different one. */
    set(next: DraftingState | null, open: string | null, waiting: ReadonlyMap<string, number> | null = null) {
      if (drawn && next === state && open === path && waiting === counts) return;
      const focused = element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.sceneId : undefined;
      drag.cancel(); state = next; path = open; counts = waiting; draw();
      const empty = !next || !readingScenes(next).length; if (element.hidden !== empty) element.hidden = empty;
      if (focused) sceneNode(focused)?.focus({preventScroll: true});
      center();
    },
    destroy() { drag.destroy(); },
  };
}
