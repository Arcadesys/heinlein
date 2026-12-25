import {withIcon} from './icons';
import {revealInPanel} from './studioControls';
import {GROUP_DRAG_TYPE as LEGACY_GROUP_DRAG_TYPE,moveIntent,moveTargetLabel,type MoveSource,type MoveTarget} from './manuscriptMoves';
import type { DraftingChange, DraftingFileChange, DraftingGroup, DraftingPreview, DraftingScene, DraftingSelection, DraftingState, LibraryEntry, LocalCore, RepositorySession } from './localCore';
import { closeOpenMenus, rowMenu } from './rowMenu';
import {withReferenceSheets} from './sheetManagement';
import './referenceSheets.css';
import {sheetPreview} from './sheetPreview';
import {readSummary} from './cardSummary';
import {readingScenes, spineBook} from './spine';
import {wordCount} from './writingFeedback';
import {libraryPointerDrag, type LibraryDragSource, type LibraryDropTarget} from './libraryPointerDrag';

export const REPOSITORY_DRAG_TYPE = 'application/x-heinlein-repository-entry';
export const SCENE_DRAG_TYPE = 'application/x-heinlein-scene';
export const GROUP_DRAG_TYPE = 'application/x-heinlein-group';
const basename = (path: string) => path.split('/').pop() || path;
const parentPath = (path: string) => path.split('/').slice(0, -1).join('/');
const friendlySummary = (summary: string) => /Create the manuscript index for ms\//.test(summary) ? 'Set up the library' : /(?:repository scenes|Markdown files) into ms\//i.test(summary) ? 'Import selected scenes' : summary;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
}
function button(label: string, action: () => void, className = '') {
  const node = el('button', label, className); node.type = 'button'; node.addEventListener('click', action); return node;
}
interface DraftingHooks {
  root: HTMLElement;
  repository(): RepositorySession | null;
  verify?(): void;
  selectedPath?(): string | null;
  currentGroup?():string|null;
  run(action: () => Promise<void>): Promise<void>;
  runOrganization?(action: () => Promise<void>): Promise<void>;
  show(): void;
  open(path: string): void;
  selectGroup?(id:string):void;
  /** Every scene has been read, so the plan can say how long the book is. */
  counted?(): void;
  /** Save the writer's own summary of a scene. Resolves to a message when it could not be saved. */
  saveSummary?(path: string, summary: string): Promise<string | null>;
  exportGroup?(id: string, title: string): void;
  changed(state: DraftingState, previous: DraftingState | null, changes: DraftingFileChange[], focusPath?: string, organizationOnly?: boolean): Promise<void>;
  report(message: string, error?: boolean): void;
}
export function createDraftingPanel(core: LocalCore, hooks: DraftingHooks) {
  const element = el('div', '', 'drafting-panel');
  const supported = Boolean(core.loadDrafting && core.previewDraftingChange && core.applyDraftingChange && core.undoDraftingChange);
  let state: DraftingState | null = null;
  let version = 0;
  let loadRequest = 0;
  let disposed = false;
  let picking = false;
  let selectedGroup: string | null = null;
  const collapsedGroups = new Set<string>();
  let canUndo = false, canRedo = false;
  let activeBuffer: {path: string; text: string} | null = null;
  let undo: {id: string; changes: DraftingFileChange[]; summary: string} | null = null;
  const moveLive=el('p','','manuscript-move-status');moveLive.setAttribute('role','status');
  let movementBusy=false,drag:{token:string;source:MoveSource;repositoryId:string;revision:string}|null=null;
  const dialogs = new Map<HTMLDialogElement, () => void>();
  function closeDialogs() { for (const cancel of [...dialogs.values()]) cancel(); }
  function clear() { version++; resetExcerpts(); pointerMoves.cancel(); clearDrag(); activeBuffer = null; selectedGroup = null; collapsedGroups.clear(); canUndo = false; canRedo = false; closeDialogs(); state = null; undo = null; element.replaceChildren(); }
  const excerpts = new Map<string, string>();
  /** Summaries the writer wrote. A card shows one in place of the scene's opening lines. */
  const summaries = new Map<string, string>();
  /** Words in each scene, for the cards on the board. The open scene is counted when the board needs it, never while typing. */
  const lengths = new Map<string, number>();
  let waiting: ReadonlyMap<string, number> = new Map();
  let excerptGeneration = 0;
  let excerptLoading = false;
  function resetExcerpts() { excerptGeneration++; excerpts.clear(); summaries.clear(); lengths.clear(); excerptLoading = false; }
  const plenty = (count: number, thing: string) => `${count.toLocaleString()} ${thing}${count === 1 ? '' : 's'}`;
  function paintLength(node: HTMLElement) {
    const path = node.dataset.path ?? '', words = lengths.get(path), decide = waiting.get(path) ?? 0;
    // Each part breaks between lines as a whole.
    const text = [words === undefined ? '' : words ? plenty(words, 'word') : 'Not written yet', decide ? `${decide} to decide` : ''].filter(Boolean).map(part => part.replaceAll(' ', '\u00a0')).join(' · ');
    if (node.textContent !== text) node.textContent = text;
  }
  /** The board opens, or a decision was made: bring every card up to date. Resolves to the line over the whole plan. */
  function tally(decisions: ReadonlyMap<string, number>): string {
    waiting = decisions;
    if (activeBuffer) lengths.set(activeBuffer.path, wordCount(activeBuffer.text));
    for (const node of element.querySelectorAll<HTMLElement>('.scene-length')) paintLength(node);
    const scenes = state ? readingScenes(state) : [], known = scenes.filter(scene => lengths.has(scene.path)), empty = known.filter(scene => !lengths.get(scene.path)).length;
    return [plenty(scenes.length, 'scene'), known.length === scenes.length ? plenty(known.reduce((sum, scene) => sum + lengths.get(scene.path)!, 0), 'word') : '', empty ? `${empty} not written yet` : ''].filter(Boolean).join(' · ');
  }
  const paintExcerpt = (node: HTMLElement, text: string) => {
    const summary = summaries.get(node.dataset.path ?? '');
    if (summary) node.replaceChildren(el('strong', 'Summary: '), document.createTextNode(summary)); else node.textContent = text || 'No text yet';
    node.classList.toggle('is-empty', !text && !summary); node.classList.toggle('is-summary', Boolean(summary)); node.classList.remove('is-pending');
    const edit = node.parentElement?.querySelector<HTMLButtonElement>('.card-summary-edit');
    if (edit) { edit.textContent = summary ? 'Edit summary' : 'Write summary'; edit.setAttribute('aria-label', `${edit.textContent} for ${edit.dataset.title}`); }
  };
  /** Fill previews after render; rows reserve their height first so nothing shifts when text arrives. */
  async function hydrateExcerpts() {
    const current = excerptGeneration, repositoryId = hooks.repository()?.id;
    if (!repositoryId || excerptLoading) return;
    excerptLoading = true;
    // Warm collapsed groups too, without opening a sheet in the editor.
    const queue = [...new Set(state?.scenes.map(scene => scene.path))].filter(path => !excerpts.has(path));
    const isCurrent = () => !disposed && current === excerptGeneration && repositoryId === hooks.repository()?.id;
    const worker = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        if (!isCurrent()) return;
        let text: string, summary = '';
        try {
          const source = (await core.readDocument(repositoryId, path)).text;
          text = sheetPreview(source); summary = readSummary(source); if (isCurrent() && activeBuffer?.path !== path) lengths.set(path, wordCount(source));
        } catch { text = 'Preview unavailable'; }
        if (!isCurrent()) return;
        // A live editor update takes precedence over an earlier disk read.
        if (!excerpts.has(path)) keepExcerpt(path, text, summary);
        for (const node of element.querySelectorAll<HTMLElement>('.scene-excerpt')) {
          if (node.dataset.path === path) paintExcerpt(node, excerpts.get(path)!);
        }
        for (const node of element.querySelectorAll<HTMLElement>('.scene-length')) if (node.dataset.path === path) paintLength(node);
      }
    };
    // Managed projects use an exclusive workspace lock, including for reads.
    try { await worker(); }
    finally {
      if (current === excerptGeneration) {
        excerptLoading = false;
        if (isCurrent() && state?.scenes.some(scene => !excerpts.has(scene.path))) await hydrateExcerpts();
        else if (isCurrent()) hooks.counted?.();
      }
    }
  }
  function keepExcerpt(path: string, text: string, summary: string) {
    excerpts.set(path, text); if (summary) summaries.set(path, summary); else summaries.delete(path);
  }
  function updateBuffer(path: string, text: string) {
    const previous = activeBuffer?.path;
    if (activeBuffer && previous !== path) lengths.set(activeBuffer.path, wordCount(activeBuffer.text));
    activeBuffer = {path, text};
    const scene = state?.scenes.find(item => item.path === path);
    if (scene) {
      const excerpt = sheetPreview(text), summary = readSummary(text);
      // Most keystrokes leave the first lines alone, and then the library cards need no change.
      if (path === previous && excerpts.get(path) === excerpt && (summaries.get(path) ?? '') === summary) return;
      keepExcerpt(path, excerpt, summary);
      for (const node of element.querySelectorAll<HTMLElement>('.scene-excerpt')) if (node.dataset.path === path) paintExcerpt(node, excerpt);
    }
    for (const control of element.querySelectorAll<HTMLButtonElement>('.scene-open')) {
      if (control.dataset.path === path) control.setAttribute('aria-current', 'true'); else control.removeAttribute('aria-current');
    }
  }
  async function load() {
    if (!supported || !hooks.repository()) return null;
    const current = version;
    const request = ++loadRequest;
    const repositoryId = hooks.repository()!.id;
    const loaded = await core.loadDrafting!(repositoryId);
    if (disposed || current !== version || request !== loadRequest || repositoryId !== hooks.repository()?.id) return null;
    resetExcerpts(); state = withReferenceSheets(loaded);
    if (activeBuffer && state.scenes.some(scene => scene.path === activeBuffer!.path)) keepExcerpt(activeBuffer.path, sheetPreview(activeBuffer.text), readSummary(activeBuffer.text));
    render(); await hydrateExcerpts();
    if (disposed || current !== version || request !== loadRequest || repositoryId !== hooks.repository()?.id) return null;
    return state;
  }
  function dialog(title: string) {
    const node = el('dialog', '', 'appearance-dialog drafting-dialog');
    node.setAttribute('aria-label', title); node.append(el('h2', title));
    return node;
  }
  function display(node: HTMLDialogElement, cancel: () => void) {
    dialogs.set(node, cancel); hooks.root.append(node);
    node.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
    if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    node.querySelector<HTMLElement>('input, select, button')?.focus();
  }
  function remove(node: HTMLDialogElement) {
    // Finish split modal focus restoration before detaching it. Removing an open
    // scrolled dialog can otherwise collapse the captured editor cursor.
    if(node.classList.contains('drafting-split-dialog')&&node.open&&typeof node.close==='function')node.close();
    dialogs.delete(node); node.remove();
  }
  function field(node: HTMLElement, label: string, value: string, hint?: string) {
    const row = el('label', '', 'drafting-field'); row.append(el('span', label));
    const input = el('input'); input.type = 'text'; input.value = value; input.required = true; row.append(input);
    if (hint) row.append(el('span', hint, 'muted'));
    node.append(row); return input;
  }
  function groupField(node: HTMLElement, selected: string | null = null) {
    const row = el('label', '', 'drafting-field'); row.append(el('span', 'Chapter (optional)'));
    const select = el('select'); const loose = el('option', 'Library root'); loose.value = ''; select.append(loose);
    for (const group of state?.groups ?? []) { const option = el('option', group.title); option.value = group.id; select.append(option); }
    select.value = selected ?? ''; row.append(select); node.append(row); return select;
  }
  function beforeField(node: HTMLElement, sceneId?: string, selected: string | null = null) {
    const row = el('label', '', 'drafting-field'); row.append(el('span', 'Manuscript position'));
    const select = el('select'); const end = el('option', 'At the end'); end.value = ''; select.append(end);
    for (const scene of state?.scenes ?? []) {
      if (scene.id === sceneId) continue;
      const option = el('option', `Before ${scene.title || basename(scene.path)}`); option.value = scene.id; select.append(option);
    }
    select.value = selected ?? ''; row.append(select); node.append(row); return select;
  }
  function form(title: string, build: (body: HTMLFormElement, submit: (change: DraftingChange, focusPath?: string) => void) => void) {
    if (dialogs.size || !state) return;
    const opener=document.activeElement as HTMLElement|null;
    const restore=()=>{if(opener?.isConnected)opener.focus();else [...element.querySelectorAll('button')].find(b=>b.textContent===opener?.textContent)?.focus();};
    const node = dialog(title); const body = el('form');
    const cancel = () => {remove(node);restore();};
    build(body, (change, focusPath) => { cancel(); void changeManuscript(change, focusPath).then(applied=>{if(!applied||!focusPath)restore();}); });
    body.append(button('Cancel', cancel)); node.append(body); display(node, cancel);
  }
  function submitButton(body: HTMLFormElement, label: string, submit: () => void) {
    const submitControl = el('button', label, 'primary'); submitControl.type = 'submit'; body.append(submitControl);
    body.addEventListener('submit', event => { event.preventDefault(); if (body.reportValidity()) submit(); });
  }
  function confirmPreview(preview: DraftingPreview): Promise<boolean> {
    return new Promise(resolve => {
      const deletion = preview.changes.find(change => change.kind === 'deleteSheet' || change.kind === 'deleteGroup');
      const groupDeletion = deletion?.kind === 'deleteGroup';
      const deleteLabel = groupDeletion ? 'Delete chapter' : 'Delete scene';
      const node = dialog(deletion ? `${deleteLabel}?` : 'Review manuscript change');
      if (deletion) node.classList.add('drafting-delete-dialog');
      if(preview.changes.some(change=>change.kind==='split'||change.kind==='splitFile'))node.classList.add('drafting-split-dialog');
      node.append(el('p', friendlySummary(preview.summary)));
      if (deletion?.source) node.append(el('p', deletion.source, 'path'));
      const imported = preview.changes.filter(change => change.kind === 'index' && change.destination && change.destination !== state?.manifestPath);
      if (imported.length) {
        node.append(el('p', `${imported.length} existing ${imported.length === 1 ? 'scene will' : 'scenes will'} be added to the library.`));
        const titles = el('ul'); imported.forEach(change => titles.append(el('li', basename(change.destination!).replace(/\.(?:md|markdown)$/i, '')))); node.append(titles);
      }
      const list = el('ul', '', 'change-preview');
      for (const change of preview.changes) {
        const description = change.source && change.destination && change.source !== change.destination
          ? `${change.kind}: ${change.source} → ${change.destination}`
          : `${change.kind}: ${change.destination ?? change.source ?? 'manuscript order'}`;
        list.append(el('li', description));
      }
      const details = el('details'); details.append(el('summary', 'Document details'), list); node.append(details);
      for (const warning of preview.warnings) node.append(el('p', warning, 'drafting-warning'));
      node.append(el('p', groupDeletion ? 'The library is checked again before the chapter is deleted.' : deletion ? 'The file and library are checked again before deletion.' : 'File collisions are blocked. Affected files are checked again before this change is applied.', 'muted'));
      let done = false;
      const finish = (confirmed: boolean) => { if (done) return; done = true; remove(node); resolve(confirmed); };
      node.append(button('Cancel', () => finish(false)), button(deletion ? deleteLabel : 'Apply change', () => finish(true), 'primary'));
      display(node, () => finish(false));
    });
  }
  async function changeManuscript(change: DraftingChange, focusPath?: string, prepare?: () => DraftingChange, immediate = false, announcement?: string, focusItem?: LibraryEntry) {
    const before = state; const repositoryId = hooks.repository()?.id;
    if (!before || !repositoryId) return false;
    let didApply=false;
    loadRequest++;
    const organizationOnly = change.kind === 'organizeLibrary' || change.kind === 'setSheetReference' || change.kind === 'deleteGroup';
    await (organizationOnly ? hooks.runOrganization ?? hooks.run : hooks.run)(async () => {
      let applied = false;
      try {
        if (prepare) change = prepare();
        if (!organizationOnly) hooks.verify?.();
        const preview = await core.previewDraftingChange!(repositoryId, before.revision, change);
        if (disposed || repositoryId !== hooks.repository()?.id) return;
        if(!preview.changes.length && !organizationOnly && !immediate){hooks.report(preview.summary);return;}
        if (!immediate && (!organizationOnly || change.kind === 'deleteGroup') && !await confirmPreview(preview)) { hooks.report('Change canceled.'); return; }
        if (disposed || repositoryId !== hooks.repository()?.id) return;
        if (!organizationOnly) hooks.verify?.();
        if (prepare) prepare();
        const result = await core.applyDraftingChange!(repositoryId, preview.id);
        if (disposed || repositoryId !== hooks.repository()?.id) return;
        applied = true; didApply = true; state = withReferenceSheets(result.state); undo = result.undoId ? {id: result.undoId, changes: preview.changes, summary: preview.summary} : null; canUndo = Boolean(result.undoId); canRedo = false; render(); await hydrateExcerpts(); hooks.show();
        await hooks.changed(state, before, preview.changes, focusPath, organizationOnly);
        if (focusItem) {
          const control = focusItem.kind === 'group'
            ? [...element.querySelectorAll<HTMLButtonElement>('[data-group-id]')].find(node => node.dataset.groupId === focusItem.id)
            : [...element.querySelectorAll<HTMLElement>('[data-scene-id]')].find(node => node.dataset.sceneId === focusItem.id)?.querySelector<HTMLButtonElement>('.scene-open');
          (control ?? element.querySelector<HTMLElement>('.tree-add'))?.focus();
        }
        // A scene made on the corkboard opens underneath; the writer stays on the board, at the new card.
        const made = focusPath && onBoard() ? state.scenes.find(scene => scene.path === focusPath) : null;
        if (made) { landed({kind: 'scene', id: made.id}); rowFor({kind: 'scene', id: made.id})?.querySelector<HTMLElement>('.scene-open')?.focus({preventScroll: true}); }
        hooks.report(`${announcement ?? friendlySummary(preview.summary)} · Saved locally.${undo ? ' Undo is available during this session.' : ''}`);
      } catch (error) {
        const alternative = change.kind === 'importRepository' && change.mode === 'move' && /legacy|referenced/i.test(String(error)) ? ' Use Copy legacy scenes… to make an independent copy; the old manuscript stays unchanged and is not synchronized.' : '';
        hooks.report(`${applied ? 'Change saved locally, but the view could not refresh' : 'Manuscript change could not be completed'}: ${String(error)}${alternative}`, true);
      }
    });
    return didApply;
  }
  function initialize() {
    form('Set up library', (body, submit) => {
      body.append(el('p', 'Set up a library and review any existing Markdown scenes found in the writing folder before importing them. Existing legacy manifests are left intact.', 'muted'));
      const title = field(body, 'Manuscript title', hooks.repository()?.name ?? 'Untitled manuscript');
      submitButton(body, 'Preview setup and import', () => submit({kind: 'initialize', project: title.value.trim()}));
    });
  }
  function newScene() {
    newSheet();
  }
  function newSheet(adjacent?: {sceneId: string; after: boolean}) {
    const anchor=adjacent?state?.scenes.find(scene=>scene.id===adjacent.sceneId):null;
    if(adjacent&&!anchor){hooks.report('The scene changed. Open its menu again.',true);return;}
    const repositoryId=hooks.repository()?.id, revision=state?.revision;
    const opener=document.activeElement as HTMLElement|null;
    const node = dialog('New scene'); const body = el('form'); const cancel = () => {
      remove(node);
      const target=adjacent?[...element.querySelectorAll<HTMLElement>('[data-scene-id]')].find(row=>row.dataset.sceneId===adjacent.sceneId)?.querySelector<HTMLButtonElement>('.scene-open'):opener;
      if(target?.isConnected)target.focus();
    };
    if(anchor)body.append(el('p',`Add a scene ${adjacent!.after?'below':'above'} ${anchor.title||basename(anchor.path)}.`));
    const name = field(body, 'Scene title', 'Untitled scene');
    submitButton(body, 'Create scene', () => {
      if(hooks.repository()?.id!==repositoryId||state?.revision!==revision){cancel();hooks.report('The library changed. Start adding the scene again.',true);return;}
      const path = `ms/sheet-${crypto.randomUUID()}.md`;
      const title = name.value.trim(); cancel();
      const change:DraftingChange=adjacent?{kind:'createSceneAdjacent',title,path,...adjacent}:{kind:'createScene',title,path,groupId:selectedGroup,beforeId:null};
      void changeManuscript(change, path, undefined, true);
    });
    body.append(button('Cancel', cancel)); node.append(body); display(node, cancel);
  }
  function splitScene(sceneId: string, prepare: () => {expectedHash: string; byteOffset: number}) {
    const scene=state?.scenes.find(item=>item.id===sceneId);if(!scene||!state?.revision)return;
    splitSource(scene.path,prepare,scene);
  }
  function deleteSheet(scene: DraftingScene) {
    if (dialogs.size || !state || state.recoveryRequired) return;
    const remaining = state.scenes.filter(item => item.id !== scene.id);
    const next = remaining.find(item => item.path === hooks.selectedPath?.())
      ?? remaining[Math.min(state.scenes.indexOf(scene), remaining.length - 1)];
    const focusItem: LibraryEntry = next ? {id: next.id, kind: 'scene', parentId: next.groupId}
      : {id: scene.groupId ?? '', kind: 'group', parentId: null};
    void changeManuscript({kind: 'deleteSheet', path: scene.path})
      .then(applied => {
        if (disposed) return;
        // Structural operations keep the editor layout inert until run finishes.
        // Restore keyboard focus only after those controls are interactive again.
        const target = applied
          ? focusItem.kind === 'scene'
            ? [...element.querySelectorAll<HTMLElement>('[data-scene-id]')].find(node => node.dataset.sceneId === focusItem.id)?.querySelector<HTMLButtonElement>('.scene-open')
            : [...element.querySelectorAll<HTMLButtonElement>('[data-group-id]')].find(node => node.dataset.groupId === focusItem.id)
          : [...element.querySelectorAll<HTMLButtonElement>('.scene-open')].find(node => node.dataset.path === scene.path);
        (target ?? element.querySelector<HTMLButtonElement>('.tree-add'))?.focus();
      });
  }
  function deleteGroup(groupId: string) {
    if (dialogs.size || !state || state.recoveryRequired) return;
    const entries = libraryEntries();
    const group = entries.find(entry => entry.id === groupId && entry.kind === 'group');
    if (!group) return;
    const active = state.scenes.find(scene => scene.path === hooks.selectedPath?.());
    const next = active ? entries.find(entry => entry.id === active.id)
      : entries.find(entry => entry.parentId === groupId) ?? entries.find(entry => entry.id === group.parentId);
    void changeManuscript({kind: 'deleteGroup', groupId}).then(applied => {
      if (disposed) return;
      if (applied) {
        collapsedGroups.delete(groupId);
        if (selectedGroup === groupId) selectedGroup = group.parentId;
      }
      const id = applied ? next?.id : groupId;
      const target = id ? [...element.querySelectorAll<HTMLButtonElement>('[data-group-id], .scene-open')]
        .find(node => node.dataset.groupId === id || node.closest<HTMLElement>('[data-scene-id]')?.dataset.sceneId === id) : undefined;
      (target ?? element.querySelector<HTMLButtonElement>('.tree-add'))?.focus();
    });
  }
  function renameFile(sourcePath:string) {
    if(dialogs.size||!state||state.recoveryRequired)return;
    const revision=state.revision,opener=document.activeElement as HTMLElement|null;
    const node=dialog('Rename Markdown file'),body=el('form');
    body.append(el('p',sourcePath,'path'),el('p','Rename this file in its current folder. Its text stays exact. Unsaved writing is saved before preview.','muted'));
    const path=field(body,'New filename',basename(sourcePath),'Keep the .md or .markdown extension. If omitted, the current extension is kept.');
    path.addEventListener('input',()=>path.setCustomValidity(''));
    const cancel=()=>{remove(node);if(opener?.isConnected)opener.focus({preventScroll:true});};
    submitButton(body,'Preview rename',()=>{
      let name=path.value.trim();
      if(/[\/\\]/.test(name)||name==='.'||name==='..'){path.setCustomValidity('Use a filename without folders.');path.reportValidity();return;}
      if(!name.includes('.'))name+=sourcePath.match(/\.(md|markdown)$/i)?.[0]??'.md';
      if(!/\.(md|markdown)$/i.test(name)){path.setCustomValidity('Keep a Markdown extension: .md or .markdown.');path.reportValidity();return;}
      const destination=sourcePath.slice(0,sourcePath.lastIndexOf('/')+1)+name;
      cancel();void changeManuscript({kind:'renameFile',sourcePath,path:destination},hooks.selectedPath?.()===sourcePath?destination:undefined,()=>{
        if(state?.revision!==revision)throw Error('The manuscript changed. Start the rename again.');
        return {kind:'renameFile',sourcePath,path:destination};
      }).then(applied=>{if(!applied&&opener?.isConnected&&!document.querySelector('dialog[open]'))opener.focus({preventScroll:true});});
    });
    body.append(button('Cancel',cancel));node.append(body);display(node,cancel);
    path.setSelectionRange(0,path.value.lastIndexOf('.'));
  }
  function splitFile(sourcePath:string,prepare:()=>{expectedHash:string;byteOffset:number}) {splitSource(sourcePath,prepare);}
  function splitSource(sourcePath:string,prepare:()=>{expectedHash:string;byteOffset:number},scene?:DraftingScene) {
    if(dialogs.size||!state||state.recoveryRequired)return;
    const revision=state.revision,opener=document.activeElement as HTMLElement|null;
    const node=dialog(scene?'Split scene at cursor':'Split Markdown file at cursor'),body=el('form');node.classList.add('drafting-split-dialog');
    const cancel=()=>{remove(node);if(opener?.isConnected)opener.focus({preventScroll:true});};
    body.append(el('p',scene?'The prefix keeps this scene’s identity. The exact suffix becomes the next scene in the same chapter. Existing text earns no new growth credit.':'Keep the exact prefix here. Move the suffix to a new sibling Markdown file. No manuscript setup or metadata change.','muted'));
    body.append(el('p','Unsaved writing is saved before preview. Cancel does not undo that save. Frontmatter stays here. Text and line endings stay exact.','drafting-warning'));
    const title=scene?field(body,'New scene title',`${scene.title||'Scene'} continued`):null;
    const suggested=sourcePath.replace(/\.(md|markdown)$/i,'-continued$&');
    const path=scene?null:field(body,'New file name',basename(suggested),'Use a new sibling Markdown filename. We add .md if you omit the extension. Existing files are never replaced.');
    path?.addEventListener('input',()=>path.setCustomValidity(''));
    submitButton(body,'Preview split',()=>{
      let name=path?.value.trim() ?? `sheet-${crypto.randomUUID()}.md`;
      if(path&&(/[\/\\]/.test(name)||name==='.'||name==='..')){path.setCustomValidity('Use a sibling filename without folders.');path.reportValidity();return;}
      const filename=basename(name);
      if(filename&&!filename.includes('.'))name+='.md';
      if(!/\.(md|markdown)$/i.test(name)){path?.setCustomValidity('Use a Markdown filename ending in .md or .markdown.');path?.reportValidity();return;}
      const destination=sourcePath.slice(0,sourcePath.lastIndexOf('/')+1)+name;
      const change:DraftingChange=scene?{kind:'splitScene',sceneId:scene.id,title:title!.value.trim(),path:destination,expectedHash:'',byteOffset:0}:{kind:'splitFile',sourcePath,path:destination,expectedHash:'',byteOffset:0};
      cancel();void changeManuscript(change,destination,()=>{if(state?.revision!==revision)throw Error('The manuscript changed. Start a new split');return {...change,...prepare()};}).then(applied=>{if(!applied&&opener?.isConnected&&!document.querySelector('dialog[open]'))opener.focus({preventScroll:true});});
    });
    body.append(button('Cancel',cancel));node.append(body);display(node,cancel);
  }
  function moveScene(scene: DraftingScene) {
    form(`Move ${scene.title || basename(scene.path)}`, (body, submit) => {
      body.append(el('p', 'Change its folder, optional chapter, or manuscript position. Scene identity and text are preserved.', 'muted'));
      const path = field(body, 'Scene file', scene.path, 'Leave this path unchanged to only regroup or reorder.');
      const group = groupField(body, scene.groupId);
      const index = state!.scenes.findIndex(item => item.id === scene.id);
      const before = beforeField(body, scene.id, state!.scenes[index + 1]?.id ?? null);
      submitButton(body, 'Preview move', () => submit(path.value.trim() === scene.path
        ? {kind: 'reorderScene', sceneId: scene.id, groupId: group.value || null, beforeId: before.value || null}
        : {kind: 'moveScene', sceneId: scene.id, path: path.value.trim(), groupId: group.value || null, beforeId: before.value || null}));
    });
  }
  /** The writer's own words on a card. Saving an empty box brings the scene's opening lines back. */
  function editSummary(scene: DraftingScene) {
    if (!hooks.saveSummary || dialogs.size || !state?.revision || state.recoveryRequired) return;
    const repositoryId = hooks.repository()?.id, old = summaries.get(scene.path) ?? '';
    const node = dialog(`Summary of “${scene.title || 'Untitled scene'}”`), body = el('form'); node.classList.add('card-summary-dialog');
    const row = el('label', '', 'drafting-field'), input = el('textarea'); row.append(el('span', 'What happens in this scene?'), input);
    input.rows = 5; input.value = old; input.maxLength = 2000;
    const help = el('p', 'This shows on the card in place of the opening lines. It is saved with the scene and never printed in your book. Clear it to see the opening lines again.', 'muted');
    const problem = el('p', '', 'drafting-warning'); problem.setAttribute('role', 'alert'); problem.hidden = true;
    // The card may have been redrawn while the box was open, so look it up again.
    const cancel = () => { remove(node); (rowFor({kind: 'scene', id: scene.id})?.querySelector<HTMLElement>(onBoard() ? '.card-summary-edit' : '.scene-open'))?.focus({preventScroll: true}); };
    body.append(row, help, problem);
    submitButton(body, 'Save summary', () => { void (async () => {
      const text = input.value.trim(); if (text === old) { cancel(); return; }
      const save = body.querySelector<HTMLButtonElement>('button[type="submit"]')!; if (save.disabled) return; save.disabled = true;
      let refused: string | null;
      try { refused = hooks.repository()?.id !== repositoryId ? 'The project changed. Your summary was not saved.' : await hooks.saveSummary!(scene.path, text); }
      catch (error) { refused = error instanceof Error ? error.message : String(error); }
      save.disabled = false;
      // Keep the writer's words in the box until they are safely on disk.
      if (refused) { problem.textContent = refused; problem.hidden = false; return; }
      if (text) summaries.set(scene.path, text); else summaries.delete(scene.path);
      for (const card of element.querySelectorAll<HTMLElement>('.scene-excerpt')) if (card.dataset.path === scene.path) paintExcerpt(card, excerpts.get(scene.path) ?? '');
      cancel(); hooks.report(text ? `Summary of “${scene.title}” saved.` : `Summary of “${scene.title}” removed. The card shows its opening lines again.`);
    })(); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); body.requestSubmit(); } });
    body.append(button('Cancel', cancel)); node.append(body); display(node, cancel); input.focus();
  }
  function libraryEntries(): LibraryEntry[] {
    return state?.library?.map(entry => ({...entry})) ?? [
      ...(state?.groups ?? []).map(group => ({id: group.id, kind: 'group' as const, parentId: null})),
      ...(state?.scenes ?? []).map(scene => ({id: scene.id, kind: 'scene' as const, parentId: scene.groupId})),
    ];
  }
  /** Without a stored tree, show groups where their first scene falls so the tree reads in manuscript order. */
  function manuscriptOrderEntries(): LibraryEntry[] {
    const entries: LibraryEntry[] = []; const placed = new Set<string>();
    for (const scene of state?.scenes ?? []) {
      if (scene.groupId && !placed.has(scene.groupId) && state!.groups.some(group => group.id === scene.groupId)) { placed.add(scene.groupId); entries.push({id: scene.groupId, kind: 'group', parentId: null}); }
      entries.push({id: scene.id, kind: 'scene', parentId: scene.groupId && placed.has(scene.groupId) ? scene.groupId : null});
    }
    for (const group of state?.groups ?? []) if (!placed.has(group.id)) entries.push({id: group.id, kind: 'group', parentId: null});
    return entries;
  }
  function orderedSheets(parent: string | null, entries = libraryEntries()): DraftingScene[] {
    return entries.filter(entry => entry.parentId === parent).flatMap(entry => entry.kind === 'group'
      ? orderedSheets(entry.id, entries)
      : state?.scenes.filter(scene => scene.id === entry.id) ?? []);
  }
  function organization(entries: LibraryEntry[], groups = state!.groups, scenes = state!.scenes): DraftingChange {
    return {kind: 'organizeLibrary', groups, sceneTitles: scenes.map(({id, title}) => ({id, title})), entries};
  }
  function createLibraryGroup(book = false) {
    form(book ? 'New book' : 'New chapter', (body, submit) => {
      const name = field(body, book ? 'Book title' : 'Chapter name', book ? 'Untitled book' : 'Untitled chapter');
      submitButton(body, book ? 'Create book' : 'Create chapter', () => {
        const id = crypto.randomUUID();
        // Books always sit at the top of the Library.
        submit(organization([...libraryEntries(), {id, kind: 'group', parentId: book ? null : selectedGroup}],
          [...state!.groups, book ? {id, title: name.value.trim(), kind: 'book'} : {id, title: name.value.trim()}]));
      });
    });
  }
  /** Turn a top-level chapter into a book, or a book back into a chapter. Only the label changes; no text moves. */
  function setBook(id: string, book: boolean) {
    const group = state?.groups.find(item => item.id === id); if (!group) return;
    const groups = state!.groups.map(item => {
      if (item.id !== id) return item;
      const {kind: _kind, ...rest} = item;
      return book ? {...rest, kind: 'book' as const} : rest;
    });
    void changeManuscript(organization(libraryEntries(), groups), undefined, undefined, true,
      book ? `${group.title} is now a book` : `${group.title} is now a chapter`, {id, kind: 'group', parentId: null});
  }
  function renameLibraryItem(id: string, kind: 'group' | 'scene') {
    const old = kind === 'group' ? state!.groups.find(item => item.id === id) : state!.scenes.find(item => item.id === id);
    if (!old) return;
    const book = kind === 'group' && (old as DraftingGroup).kind === 'book';
    form(book ? 'Rename book' : kind === 'group' ? 'Rename chapter' : 'Rename scene', (body, submit) => {
      const name = field(body, book ? 'Book title' : kind === 'group' ? 'Chapter name' : 'Scene title', old.title);
      submitButton(body, 'Rename', () => submit(organization(libraryEntries(),
        state!.groups.map(group => group.id === id && kind === 'group' ? {...group, title: name.value.trim()} : group),
        state!.scenes.map(scene => scene.id === id && kind === 'scene' ? {...scene, title: name.value.trim()} : scene))));
    });
  }
  function moveLibraryItems(ids: string[], parentId: string | null, beforeId: string | null = null): Promise<void> {
    const entries = libraryEntries(); const idSet = new Set(ids);
    if (beforeId && idSet.has(beforeId)) return Promise.resolve();
    if (parentId && state?.groups.some(group => idSet.has(group.id) && group.kind === 'book')) {
      hooks.report('A book stays at the top level. It can move earlier or later, but not inside another book or chapter.', true);
      return Promise.resolve();
    }
    const ordered = (state?.libraryLegacy ? state.scenes : orderedSheets(null, entries)).map(scene => scene.id);
    const moving = entries.filter(entry => idSet.has(entry.id)).sort((a, b) => {
      const ai = ordered.indexOf(a.id), bi = ordered.indexOf(b.id);
      return ai < 0 || bi < 0 ? 0 : ai - bi;
    }).map(entry => ({...entry, parentId}));
    const rest = entries.filter(entry => !idSet.has(entry.id));
    const at = beforeId ? rest.findIndex(entry => entry.id === beforeId && entry.parentId === parentId) : -1;
    rest.splice(at < 0 ? rest.length : at, 0, ...moving);
    const names = moving.map(entry => entry.kind === 'group' ? state!.groups.find(group => group.id === entry.id)?.title : state!.scenes.find(scene => scene.id === entry.id)?.title).filter(Boolean);
    const destination = parentId ? state!.groups.find(group => group.id === parentId)?.title ?? 'group' : 'library root';
    return changeManuscript(organization(rest), undefined, undefined, false, `Moved ${names.join(', ')} to ${destination}${beforeId ? ' in the chosen position' : ' at the end'}`, moving[0]).then(() => {});
  }
  function moveSheets(ids: string[], current: string | null = selectedGroup) {
    if (!ids.length) return;
    const node = dialog(ids.length === 1 ? 'Move scene' : 'Move scenes'); const body = el('form');
    const cancel = () => remove(node);
    const group = groupField(body, current);
    submitButton(body, ids.length === 1 ? 'Move scene' : 'Move scenes', () => { cancel(); moveLibraryItems(ids, group.value || null); });
    body.append(button('Cancel', cancel)); node.append(body); display(node, cancel);
  }
  function moveGroup(id: string) {
    const node = dialog('Move chapter'); const body = el('form'); const cancel = () => remove(node);
    const group = groupField(body, libraryEntries().find(entry => entry.id === id)?.parentId ?? null);
    const self = [...group.options].find(option => option.value === id); if (self) self.disabled = true;
    submitButton(body, 'Move chapter', () => { cancel(); moveLibraryItems([id], group.value || null); });
    body.append(button('Cancel', cancel)); node.append(body); display(node, cancel);
  }
  function reorderLibraryItem(id: string, delta: -1 | 1): Promise<void> {
    const entries = libraryEntries(); const item = entries.find(entry => entry.id === id); if (!item) return Promise.resolve();
    const siblings = entries.filter(entry => entry.parentId === item.parentId); const at = siblings.findIndex(entry => entry.id === id);
    const target = at + delta; if (target < 0 || target >= siblings.length) return Promise.resolve();
    return moveLibraryItems([id], item.parentId, delta < 0 ? siblings[target].id : siblings[target + 1]?.id ?? null);
  }
  async function history(direction: 'undo' | 'redo') {
    const before = state; const repositoryId = hooks.repository()?.id;
    if (!before || !repositoryId || !core.historyDraftingChange) return;
    let needsFileGuard = false;
    async function perform(metadataOnly: boolean) {
      try {
        if (!metadataOnly) hooks.verify?.();
        const result = await core.historyDraftingChange!(repositoryId!, direction, metadataOnly);
        if (disposed || hooks.repository()?.id !== repositoryId) return;
        state = withReferenceSheets(result.state); canUndo = result.canUndo; canRedo = result.canRedo; undo = null; render(); await hydrateExcerpts(); hooks.show();
        await hooks.changed(state, before, [], undefined, result.metadataOnly); hooks.report(`${direction === 'undo' ? 'Undid' : 'Redid'} library change locally.`);
      } catch (error) {
        if (metadataOnly && String(error).includes('HISTORY_REQUIRES_SAVED_EDITOR')) { needsFileGuard = true; return; }
        hooks.report(`Could not ${direction}: ${String(error)}. Current files and recovery remain available.`, true);
      }
    }
    if (hooks.runOrganization) { await hooks.runOrganization(() => perform(true)); if (needsFileGuard) await hooks.run(() => perform(false)); }
    else await hooks.run(() => perform(false));
  }
  function importSettings(paths: string[] | DraftingSelection, beforeId: string | null = null, mode: 'move' | 'copy' = 'move') {
    const external = !Array.isArray(paths);
    form(external ? 'Copy files into manuscript' : mode === 'copy' ? 'Copy legacy scenes independently' : 'Move repository files into manuscript', (body, submit) => {
      const names = (external ? paths.files.map(file => file.name) : paths.map(basename)).map(name => name.replace(/\.(?:md|markdown)$/i, ''));
      body.append(el('p', external ? 'Selected scenes will be copied into the library. Their originals stay where they are.' : mode === 'copy' ? 'Create independent copies in the library. The old manuscript stays unchanged; these copies are not synchronized with it.' : 'These scenes will be moved into the library. Scenes referenced by a legacy manuscript cannot be moved; use Copy legacy scenes… for independent copies.', 'muted'));
      const list = el('ul', '', 'change-preview'); names.forEach(name => list.append(el('li', name))); body.append(list);
      const group = groupField(body); const before = beforeField(body, undefined, beforeId);
      submitButton(body, 'Preview import', () => submit(external
        ? {kind: 'importExternal', selectionId: paths.id, destination: 'ms', groupId: group.value || null, beforeId: before.value || null}
        : {kind: 'importRepository', paths, destination: 'ms', mode, groupId: group.value || null, beforeId: before.value || null}));
    });
  }
  async function importExternal(selection?: DraftingSelection) {
    if (picking) return;
    if (!state?.revision || state.recoveryRequired || dialogs.size) { hooks.report('Set up the library and finish any open dialog or interrupted change before importing.', true); return; }
    if (!selection && !core.pickDraftingImport) return;
    const repositoryId = hooks.repository()!.id;
    picking = true;
    try {
      const picked = selection ?? await core.pickDraftingImport!(repositoryId);
      if (!disposed && repositoryId === hooks.repository()?.id && picked) { hooks.show(); importSettings(picked); }
    } catch (error) { hooks.report(`File selection failed: ${String(error)}`, true); }
    finally { picking = false; }
  }
  async function importRepository(mode: 'move' | 'copy' = 'move') {
    if (!state?.revision || dialogs.size) return;
    const node = dialog('Choose repository files');
    node.append(el('p', mode === 'copy' ? 'Choose legacy scenes to copy into the library. The originals remain unchanged; the new manuscript is independent and not synchronized.' : 'Choose scenes to move into the library. Files used by legacy manifests must be copied instead. You can also drag an eligible file from the repository pane.', 'muted'));
    const pathLabel = el('p', 'Project', 'muted'); const list = el('div', '', 'repository-picker'); const selected = new Set<string>();
    const count = el('p', '0 files selected', 'muted');
    const cancel = () => remove(node); let request = 0;
    const repositoryId = hooks.repository()!.id;
    async function browse(path: string) {
      const current = ++request;
      try {
        const entries = await core.listDirectory(repositoryId, path);
        if (disposed || current !== request || !dialogs.has(node)) return;
        pathLabel.textContent = path ? `Folder: ${basename(path)}` : 'Project'; list.replaceChildren();
        if (path) list.append(button('↑ Parent folder', () => { void browse(parentPath(path)); }));
        for (const entry of entries) {
          if (entry.kind === 'directory') { list.append(button(`Open ${entry.name}/`, () => { void browse(entry.path); })); continue; }
          if (!/\.(md|markdown)$/i.test(entry.path)) continue;
          const row = el('label', '', 'repository-choice'); const check = el('input'); check.type = 'checkbox'; check.checked = selected.has(entry.path);
          check.addEventListener('change', () => { if (check.checked) selected.add(entry.path); else selected.delete(entry.path); count.textContent = `${selected.size} files selected`; next.disabled = !selected.size; });
          row.append(check, el('span', entry.name.replace(/\.(?:md|markdown)$/i, ''))); list.append(row);
        }
        if (!list.children.length) list.append(el('p', 'No Markdown files in this folder.', 'empty'));
      } catch (error) { if (dialogs.has(node)) { list.replaceChildren(el('p', String(error), 'drafting-warning')); } }
    }
    const next = button('Choose destination', () => { cancel(); importSettings([...selected], null, mode); }, 'primary'); next.disabled = true;
    node.append(pathLabel, list, count, button('Cancel', cancel), next); display(node, cancel); await browse('');
  }
  function reorder(scene: DraftingScene, delta: -1 | 1) {
    const index = state!.scenes.findIndex(item => item.id === scene.id);
    const target = index + delta;
    if (target < 0 || target >= state!.scenes.length) return Promise.resolve();
    const beforeId = delta < 0 ? state!.scenes[target].id : state!.scenes[target + 1]?.id ?? null;
    return changeManuscript({kind: 'reorderScene', sceneId: scene.id, beforeId, groupId: scene.groupId});
  }
  async function undoLastChange() {
    const entry = undo; const before = state; const repositoryId = hooks.repository()?.id;
    if (!entry || !before || !repositoryId) return;
    loadRequest++;
    const organizationOnly = entry.changes.every(change => change.kind === 'deleteGroup');
    await (organizationOnly ? hooks.runOrganization ?? hooks.run : hooks.run)(async () => {
      const preview: DraftingPreview = {id: '', summary: `Undo: ${entry.summary}`, warnings: ['Undo is refused if any affected file has changed. Your current edits are saved before this check.'], changes: entry.changes.map(change => ({kind: `Undo ${change.kind}`, source: change.destination, destination: change.source}))};
      if (!await confirmPreview(preview)) { hooks.report('Undo canceled.'); return; }
      if (disposed || repositoryId !== hooks.repository()?.id) return;
      let applied = false;
      try {
        if (!organizationOnly) hooks.verify?.();
        const restored = await core.undoDraftingChange!(repositoryId, entry.id);
        if (disposed || repositoryId !== hooks.repository()?.id) return;
        applied = true; state = withReferenceSheets(restored); undo = null; render(); await hydrateExcerpts(); hooks.show();
        await hooks.changed(restored, before, preview.changes, undefined, organizationOnly);
        hooks.report('Last manuscript change undone locally.');
      } catch (error) { hooks.report(`${applied ? 'Undo saved locally, but the view could not refresh' : 'Undo could not be completed'}: ${String(error)}. Current files and recovery remain available.`, true); }
    });
  }
  function sourceName(source:MoveSource){return source.kind==='group'?state?.groups.find(g=>g.id===source.id)?.title??'group':state?.scenes.find(s=>s.id===source.id)?.title??'scene';}
  function focusMove(source:MoveSource){element.querySelector<HTMLButtonElement>(`[data-move-kind="${source.kind}"][data-move-id="${source.id}"]`)?.focus();}
  function clearDrag(){drag=null;delete element.dataset.dragKind;hooks.root.querySelectorAll('.move-drop-active').forEach(n=>{n.classList.remove('move-drop-active');delete (n as HTMLElement).dataset.dropSide;});hooks.root.querySelectorAll<HTMLElement>('[data-drop-label]').forEach(n=>n.textContent=n.dataset.dropLabel!);}
  async function performMove(source:MoveSource,target:MoveTarget,revision:string,repositoryId:string){
    if(movementBusy||!state?.revision||dialogs.size||state.recoveryRequired)return;
    if(state.revision!==revision||hooks.repository()?.id!==repositoryId){hooks.report('The manuscript changed during the move. Nothing was submitted; start again.',true);clearDrag();return;}
    try{const change=moveIntent(state,source,target);if(!change){moveLive.textContent='Already in that position. Nothing changed.';focusMove(source);return;}
      const name=sourceName(source),position=moveTargetLabel(state,target);movementBusy=true;
      moveLive.textContent=`Previewing move of “${name}” ${position}. No change until you confirm.`;
      const applied=await changeManuscript(change);moveLive.textContent=applied?`Moved “${name}” ${position}. Saved on this Mac.`:'Move canceled or blocked. Check the result message; no automatic retry.';
    }catch(error){hooks.report(`Move could not be prepared: ${String(error)}`,true);}finally{movementBusy=false;focusMove(source);}
  }
  function moveForm(source:MoveSource){
    if(!state?.revision||dialogs.size||movementBusy||state.recoveryRequired)return;
    const revision=state.revision,repositoryId=hooks.repository()?.id;if(!repositoryId)return;
    const node=dialog(`Move ${sourceName(source)}`),body=el('form'),label=el('label','','drafting-field'),select=el('select');
    node.classList.add('manuscript-move-dialog');
    label.append(el('span','New position'),select);select.setAttribute('aria-label','New position');
    const add=(target:MoveTarget)=>{const option=el('option',moveTargetLabel(state!,target));option.value=JSON.stringify(target);select.append(option);};
    const choose=el('option','Choose a position');choose.value='';select.append(choose);select.required=true;
    if(source.kind==='group'){
      if(state.groupMoveIssue){hooks.report(state.groupMoveIssue,true);return;}
      for(const group of state.groups){if(group.id===source.id)continue;add({kind:'group',id:group.id,side:'before'});add({kind:'group',id:group.id,side:'after'});}add({kind:'groupEndSlot'});
    }else{
      for(const scene of state.scenes){if(scene.id===source.id)continue;add({kind:'scene',id:scene.id,side:'before'});add({kind:'scene',id:scene.id,side:'after'});}
      for(const group of state.groups){if(state.groupMoveIssue&&!state.scenes.some(s=>s.groupId===group.id))continue;add({kind:'groupEnd',id:group.id});}add({kind:'ungroupedEnd'});
    }
    const selected=el('p','No position selected.','manuscript-move-position');selected.setAttribute('role','status');
    select.addEventListener('change',()=>{selected.textContent=select.value?`Destination: ${select.selectedOptions[0].textContent}`:'No position selected.';});
    const cancel=()=>{remove(node);focusMove(source);};body.append(label,selected,el('p','Preview the exact reading order before applying. Text, scene IDs and filenames are unchanged.','muted'));
    submitButton(body,'Preview move',()=>{try{const target=JSON.parse(select.value) as MoveTarget;cancel();void performMove(source,target,revision,repositoryId);}catch{hooks.report('Choose a valid position. Nothing changed.',true);}});body.append(button('Cancel',cancel));node.append(body);display(node,cancel);
  }
  function moveGrip(source:MoveSource){const grip=button(`Drag ${source.kind==='group'?'group':'scene'}: ${sourceName(source)}`,()=>{moveForm(source);},'manuscript-move-grip');grip.dataset.moveKind=source.kind;grip.dataset.moveId=source.id;grip.draggable=true;grip.title='Drag to a labelled position, or activate to choose a position with the keyboard.';
    if(source.kind==='group'&&state?.groupMoveIssue){grip.disabled=true;grip.setAttribute('aria-describedby','manuscript-group-move-issue');}
    bindMoveSource(grip,source);return grip;
  }
  function bindMoveSource(grip:HTMLElement,source:MoveSource){
    grip.draggable=true;
    grip.addEventListener('dragstart',event=>{if(!event.dataTransfer||!state?.revision||movementBusy||dialogs.size||state.recoveryRequired||!hooks.repository()){event.preventDefault();return;}clearDrag();drag={token:crypto.randomUUID(),source,repositoryId:hooks.repository()!.id,revision:state.revision};event.dataTransfer.clearData();event.dataTransfer.effectAllowed='move';event.dataTransfer.setData(source.kind==='group'?LEGACY_GROUP_DRAG_TYPE:SCENE_DRAG_TYPE,drag.token);element.dataset.dragKind=source.kind;moveLive.textContent=`Moving “${sourceName(source)}”. Drop on a labelled position to preview; Escape cancels.`;});
    grip.addEventListener('dragend',clearDrag);
  }
  function moveDrop(node:HTMLElement,resolve:(source:MoveSource,event:DragEvent)=>MoveTarget|null,label:string){
    const caption=el('span',label,'manuscript-drop-label');caption.dataset.dropLabel=label;node.append(caption);
    const targetFor=(event:DragEvent)=>{if(!drag||!event.dataTransfer||movementBusy||dialogs.size||drag.repositoryId!==hooks.repository()?.id||drag.revision!==state?.revision)return null;const mime=drag.source.kind==='group'?LEGACY_GROUP_DRAG_TYPE:SCENE_DRAG_TYPE;if(!event.dataTransfer.types.includes(mime))return null;return resolve(drag.source,event);};
    node.addEventListener('dragover',event=>{const target=targetFor(event);if(!target)return;event.preventDefault();event.stopPropagation();event.dataTransfer!.dropEffect='move';node.classList.add('move-drop-active');node.dataset.dropSide='side'in target?target.side:'inside';caption.textContent=`Move “${sourceName(drag!.source)}” ${moveTargetLabel(state!,target)}. Release to preview.`;if(moveLive.textContent!==caption.textContent)moveLive.textContent=caption.textContent;});
    node.addEventListener('dragleave',event=>{if(event.relatedTarget instanceof Node&&node.contains(event.relatedTarget))return;node.classList.remove('move-drop-active');caption.textContent=label;});
    node.addEventListener('drop',event=>{const target=targetFor(event),active=drag;if(!target||!active)return;event.preventDefault();event.stopImmediatePropagation();const raw=event.dataTransfer!.getData(active.source.kind==='group'?LEGACY_GROUP_DRAG_TYPE:SCENE_DRAG_TYPE);clearDrag();if(raw!==active.token){hooks.report('This move did not come from the current manuscript. Nothing changed.',true);return;}void performMove(active.source,target,active.revision,active.repositoryId);});
  }
  function acceptDrop(event: DragEvent, beforeId: string | null = null, parentId?: string | null) {
    if (!event.dataTransfer || !state?.revision || state.recoveryRequired) return;
    event.preventDefault(); event.stopPropagation();
    try {
      const rawScene = event.dataTransfer.getData(SCENE_DRAG_TYPE);
      if (rawScene) {
        const source = JSON.parse(rawScene) as {repositoryId?: string; sceneId?: string};
        if (source.repositoryId !== hooks.repository()?.id || !state.scenes.some(scene => scene.id === source.sceneId)) return;
        if (source.sceneId === beforeId) return;
        const scene = state.scenes.find(scene => scene.id === source.sceneId)!;
        if (parentId !== undefined) {
          // Dropping a scene where it already sits changes nothing, so it must not write.
          const entries = libraryEntries(); const current = entries.find(entry => entry.id === scene.id);
          const siblings = entries.filter(entry => entry.parentId === current?.parentId);
          if (current?.parentId === parentId && (siblings[siblings.findIndex(entry => entry.id === scene.id) + 1]?.id ?? null) === beforeId) return;
        }
        if (state.library) {
          const destination = parentId !== undefined ? parentId : beforeId ? state.library.find(entry => entry.id === beforeId)?.parentId : null;
          moveLibraryItems([scene.id], destination ?? null, beforeId); return;
        }
        void changeManuscript({kind: 'reorderScene', sceneId: scene.id, beforeId, groupId: scene.groupId}); return;
      }
      const rawPath = event.dataTransfer.getData(REPOSITORY_DRAG_TYPE);
      if (rawPath) {
        const source = JSON.parse(rawPath) as {repositoryId?: string; path?: string};
        if (source.repositoryId !== hooks.repository()?.id || typeof source.path !== 'string') return;
        importSettings([source.path], beforeId); return;
      }
      if (event.dataTransfer.files.length) hooks.report('Use Import files… to authorize these files with the native picker. Browser-provided file paths are not used.', true);
    } catch { hooks.report('This drag could not be read. Use Move… or Import repository files… instead.', true); }
  }
  // Previews make rows taller; a drop on a title still uses that title's midpoint.
  function sceneDropBounds(line: HTMLElement, target: Element | null): DOMRect {
    const title = target?.closest<HTMLElement>('.scene-open');
    return (title && line.contains(title) ? title : line).getBoundingClientRect();
  }
  /** The corkboard borrows this whole panel and lays the same sheets out side by side. */
  const onBoard = () => Boolean(element.closest('.corkboard'));
  function pointerDestination(source: LibraryDragSource, x: number, y: number): LibraryDropTarget | null {
    if (!state) return null;
    const hit = document.elementFromPoint(x, y); if (!hit || !element.contains(hit)) return null;
    const entries = libraryEntries();
    const name = source.kind === 'scene' ? state.scenes.find(s => s.id === source.id)?.title : state.groups.find(g => g.id === source.id)?.title;
    const sceneRow = hit.closest<HTMLElement>('.tree-scene');
    if (source.kind === 'scene' && sceneRow) {
      const id = sceneRow.dataset.sceneId!; if (id === source.id) return null;
      const entry = entries.find(e => e.id === id); if (!entry) return null;
      const line = sceneRow.querySelector<HTMLElement>(':scope > .tree-row')!;
      const siblings = entries.filter(e => e.parentId === entry.parentId), at = siblings.findIndex(e => e.id === id);
      // One line per sheet decides above or below, so the mark crosses once and never flickers back.
      // Coming down, it is the middle of the title; coming up, the lower part of the sheet.
      const b = line.getBoundingClientRect(), title = line.querySelector('.scene-open')!.getBoundingClientRect();
      const from = siblings.findIndex(e => e.id === source.id), upright = onBoard();
      const before = upright ? x <= b.left + b.width / 2 : y <= (from > at ? Math.max(title.bottom, b.bottom - b.height / 4) : title.top + title.height / 2);
      const neighbour = state.scenes.find(s => s.id === id)?.title, beforeId = before ? id : siblings[at + 1]?.id ?? null;
      const stays = from >= 0 && (beforeId === source.id || beforeId === (siblings[from + 1]?.id ?? null));
      return {parentId: entry.parentId, beforeId, marker: line, upright, side: before ? 'before' : 'after', label: `Move “${name}” ${before ? 'before' : 'after'} “${neighbour}”`,
        place: stays ? 'Stays where it is' : `${before ? 'Before' : 'After'} “${neighbour}”`};
    }
    const line = hit.closest<HTMLElement>('.tree-row'), group = line?.querySelector<HTMLElement>(':scope > .tree-toggle');
    if (line && group) {
      const id = group.dataset.groupId!; if (id === source.id) return null;
      const entry = entries.find(e => e.id === id); if (!entry) return null;
      const b = line.getBoundingClientRect(), before = source.kind === 'group' && y < b.top + b.height / 3;
      if (source.kind === 'group') { let parent: string | null = before ? entry.parentId : id; while (parent) { if (parent === source.id) return null; parent = entries.find(e => e.id === parent)?.parentId ?? null; } }
      return {parentId: before ? entry.parentId : id, beforeId: before ? id : null, marker: line, side: before ? 'before' : 'inside', label: `Move “${name}” ${before ? 'before' : 'into'} “${state.groups.find(g => g.id === id)?.title}”`,
        place: `${before ? 'Before' : 'Into'} “${state.groups.find(g => g.id === id)?.title}”`};
    }
    // On the corkboard, the empty space after a chapter's last card means the end of that chapter.
    const chapter = source.kind === 'scene' && onBoard() ? hit.closest<HTMLElement>('.tree-group') : null;
    const heading = chapter?.querySelector<HTMLElement>(':scope > .tree-row');
    if (heading) {
      const id = heading.querySelector<HTMLElement>('.tree-toggle')!.dataset.groupId!, title = state.groups.find(g => g.id === id)?.title;
      return {parentId: id, beforeId: null, marker: heading, side: 'inside', label: `Move “${name}” to the end of “${title}”`, place: `End of “${title}”`};
    }
    const footer = hit.closest<HTMLElement>('.tree-footer');
    // The footer is pinned over the list. Until the list has scrolled to its end, a pointer there is still travelling.
    for (let node = footer?.parentElement; node; node = node.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) {
        if (element.querySelector('.library-tree')!.getBoundingClientRect().bottom > footer!.getBoundingClientRect().top + 1) return null;
        break;
      }
    }
    return footer ? {parentId: null, beforeId: null, marker: footer, side: 'inside', label: `Move “${name}” to the end of the project`, place: 'End of the project'} : null;
  }
  function rowFor(source: LibraryDragSource): HTMLElement | null {
    return source.kind === 'scene' ? [...element.querySelectorAll<HTMLElement>('.tree-scene')].find(node => node.dataset.sceneId === source.id) ?? null
      : [...element.querySelectorAll<HTMLElement>('.tree-toggle')].find(node => node.dataset.groupId === source.id)?.closest<HTMLElement>('.tree-group') ?? null;
  }
  /** Show where a moved sheet came to rest. */
  function landed(source: LibraryDragSource) {
    const row = rowFor(source)?.querySelector<HTMLElement>('.tree-row'); if (!row) return;
    row.scrollIntoView?.({block: 'nearest'}); row.classList.add('sheet-landed');
    setTimeout(() => row.classList.remove('sheet-landed'), 1200);
  }
  /** ⌥↑ and ⌥↓ move the sheet or chapter that has focus one place. No dragging needed. */
  function moveByKey(event: KeyboardEvent, source: LibraryDragSource) {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || !(onBoard() ? ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']).includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (event.repeat || !state?.revision || movementBusy || dialogs.size) return;
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
    if (!state.library && source.kind === 'scene') { const scene = state.scenes.find(item => item.id === source.id); if (scene) reorder(scene, delta); return; }
    const entries = libraryEntries(), parent = entries.find(entry => entry.id === source.id)?.parentId, siblings = entries.filter(entry => entry.parentId === parent);
    if (!siblings[siblings.findIndex(entry => entry.id === source.id) + delta]) {
      hooks.report(`“${sourceName(source)}” is already ${delta < 0 ? 'first' : 'last'} here. To put it somewhere else, choose Move to… in its ⋯ menu.`); return;
    }
    movementBusy = true;
    void reorderLibraryItem(source.id, delta).then(() => landed(source)).finally(() => { movementBusy = false; });
  }
  const pointerMoves = libraryPointerDrag(element, {
    begin: () => beginMove(),
    describe: source => {
      if (source.kind === 'group') {
        const inside = libraryEntries().filter(entry => entry.parentId === source.id && entry.kind === 'scene').length;
        return {title: sourceName(source), detail: `${inside} ${inside === 1 ? 'scene' : 'scenes'}`, row: rowFor(source)};
      }
      const row = rowFor(source); return {title: sourceName(source), detail: row?.querySelector('.scene-excerpt')?.textContent ?? '', row};
    },
    resolve: pointerDestination,
    foot: () => element.querySelector('.tree-footer')?.getBoundingClientRect().top,
    announce: message => hooks.report(message),
    drop: (source, target, guard) => { void dropItem(source, target, guard).then(() => landed(source)); },
  });
  const DROP_MARKS = ['drop-before', 'drop-after', 'drop-into', 'dragging'];
  const clearDropMarks = () => element.querySelectorAll(DROP_MARKS.map(mark => `.${mark}`).join(',')).forEach(node => node.classList.remove(...DROP_MARKS));
  /** A scene row accepts a drop above or below its midline; the marker is a shadow so rows never shift. */
  function sceneDropTarget(row: HTMLElement, line: HTMLElement, scene: DraftingScene, entries: LibraryEntry[]) {
    const accepts = (event: DragEvent) => !!event.dataTransfer?.types.some(type => type === REPOSITORY_DRAG_TYPE || type === SCENE_DRAG_TYPE);
    const half = (event: DragEvent): 'before' | 'after' => { const bounds = sceneDropBounds(line, event.target instanceof Element ? event.target : null); return event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before'; };
    row.addEventListener('dragover', event => {
      if (!accepts(event)) return;
      event.preventDefault(); event.dataTransfer!.dropEffect = 'move';
      const side = half(event); row.classList.toggle('drop-before', side === 'before'); row.classList.toggle('drop-after', side === 'after');
    });
    row.addEventListener('dragleave', event => { if (!(event.relatedTarget instanceof Node && row.contains(event.relatedTarget))) row.classList.remove('drop-before', 'drop-after'); });
    row.addEventListener('drop', event => {
      const side = half(event); row.classList.remove('drop-before', 'drop-after');
      const parentId = entries.find(entry => entry.id === scene.id)?.parentId ?? scene.groupId ?? null;
      const siblings = entries.filter(entry => entry.parentId === parentId); const at = siblings.findIndex(entry => entry.id === scene.id);
      acceptDrop(event, side === 'before' ? scene.id : siblings[at + 1]?.id ?? null, parentId);
    });
  }
  let rendered: DraftingState | null = null;
  /** Opening a scene only moves the “you are here” mark. Rebuilding every row for it took longer than opening the scene. */
  function refreshSelection() {
    activeBuffer = null;
    revealInPanel(() => element.querySelector<HTMLElement>('.scene-open[aria-current]') ?? element.querySelector<HTMLElement>('.tree-toggle[aria-current]'));
    if (!state || rendered !== state || !element.querySelector('.library-tree')) { render(); return; }
    pointerMoves.cancel(); clearDrag(); closeOpenMenus();
    const path = hooks.selectedPath?.() ?? null, group = hooks.currentGroup?.() ?? null;
    const mark = (node: HTMLElement, here: boolean) => { if (here) node.setAttribute('aria-current', 'true'); else node.removeAttribute('aria-current'); };
    for (const node of element.querySelectorAll<HTMLElement>('.scene-open[aria-current], .tree-toggle[aria-current]')) mark(node, false);
    for (const node of element.querySelectorAll<HTMLElement>('.scene-open')) if (node.dataset.path === path) mark(node, true);
    for (const node of element.querySelectorAll<HTMLElement>('.tree-toggle')) if (group !== null && node.dataset.groupId === group) mark(node, true);
  }
  function render() {
    rendered = state;
    pointerMoves.cancel(); element.replaceChildren(); if (!state) return;
    clearDrag(); element.append(moveLive);
    if (state.recoveryRequired) {
      element.append(el('p', 'An interrupted manuscript change needs attention. Review its guarded rollback before making more structural changes.', 'drafting-warning'), button('Preview rollback of interrupted change', () => { void changeManuscript({kind: 'recoverInterrupted'}); }));
      return;
    }
    if (!state.revision) {
      element.append(el('p', 'Your scenes will be listed here, in reading order. Set up the library to start. Markdown files already in this folder stay where they are.', 'empty'), button('Set up library', initialize, 'primary')); return;
    }
    const entries = state.library ? libraryEntries() : manuscriptOrderEntries();
    const current = activeBuffer?.path ?? hooks.selectedPath?.();
    const tree = el('ul', '', 'library-tree'); tree.setAttribute('aria-label', 'Chapters and scenes');
    // A group drop in its top third lands before it; lower down it nests inside.
    const side = (row: HTMLElement, event: DragEvent): 'before' | 'after' => { const bounds = row.getBoundingClientRect(); return event.clientY < bounds.top + bounds.height / 3 ? 'before' : 'after'; };
    const groupRow = (entry: LibraryEntry, depth: number) => {
      const group = state!.groups.find(item => item.id === entry.id); if (!group) return null;
      const expanded = !collapsedGroups.has(group.id);
      const isBook = group.kind === 'book'; const noun = isBook ? 'book' : 'chapter';
      const row = el('li', '', isBook ? 'tree-group tree-book' : 'tree-group'); const line = el('div', '', 'tree-row'); line.style.setProperty('--depth', String(depth));
      const expand=button(expanded?'▾':'▸',()=>{if(expanded)collapsedGroups.add(group.id);else collapsedGroups.delete(group.id);render();[...element.querySelectorAll<HTMLButtonElement>('[data-expand-group]')].find(node=>node.dataset.expandGroup===group.id)?.focus();},'tree-group-expand');
      expand.dataset.expandGroup=group.id;expand.setAttribute('aria-label',`${expanded?'Collapse':'Expand'} ${group.title}`);expand.setAttribute('aria-expanded',String(expanded));
      const toggle = button(group.title, () => {selectedGroup=group.id;hooks.selectGroup?.(group.id);}, 'tree-toggle');
      if(hooks.currentGroup?.()===group.id)toggle.setAttribute('aria-current','true');
      toggle.addEventListener('keydown', event => moveByKey(event, {kind: 'group', id: group.id})); toggle.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
      toggle.dataset.groupId = group.id; pointerMoves.bind(toggle, {kind: 'group', id: group.id});
      toggle.addEventListener('dragstart', event => { if (!event.dataTransfer) return; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(GROUP_DRAG_TYPE, JSON.stringify({repositoryId: hooks.repository()?.id, groupId: group.id})); });
      toggle.addEventListener('dragover', event => {
        if (!event.dataTransfer?.types.some(type => type === SCENE_DRAG_TYPE || type === GROUP_DRAG_TYPE)) return;
        event.preventDefault(); line.classList.add('drop-into');
      });
      toggle.addEventListener('dragleave', () => line.classList.remove('drop-into'));
      toggle.addEventListener('drop', event => {
        event.preventDefault(); event.stopPropagation(); line.classList.remove('drop-into');
        try {
          const rawGroup = event.dataTransfer?.getData(GROUP_DRAG_TYPE);
          if (rawGroup) {
            const source = JSON.parse(rawGroup) as {repositoryId?: string; groupId?: string};
            if (source.repositoryId !== hooks.repository()?.id || !source.groupId || source.groupId === group.id || !state!.groups.some(item => item.id === source.groupId)) return;
            const before = side(toggle, event) === 'before';
            moveLibraryItems([source.groupId], before ? entry.parentId : group.id, before ? group.id : null); return;
          }
          const source = JSON.parse(event.dataTransfer?.getData(SCENE_DRAG_TYPE) ?? '{}') as {repositoryId?: string; sceneId?: string};
          if (source.repositoryId === hooks.repository()?.id && source.sceneId && state!.scenes.some(scene => scene.id === source.sceneId)) moveLibraryItems([source.sceneId], group.id);
        } catch { hooks.report('Could not read this drag. Use the ⋯ menu to move it instead.', true); }
      });
      const count = entries.filter(item => item.parentId === group.id && item.kind === 'scene').length;
      const badge = el('span', String(count), 'tree-count'); badge.setAttribute('aria-hidden', 'true');
      const siblings = entries.filter(item => item.parentId === entry.parentId); const at = siblings.findIndex(item => item.id === group.id);
      const earlier = button('Move earlier', () => reorderLibraryItem(group.id, -1)); earlier.disabled = at <= 0;
      const later = button('Move later', () => reorderLibraryItem(group.id, 1)); later.disabled = at === siblings.length - 1;
      if (isBook) {
        const label = el('span', 'Book', 'tree-book-label'); label.setAttribute('aria-hidden', 'true');
        toggle.replaceChildren(label, el('span', group.title, 'tree-book-title')); toggle.setAttribute('aria-label', `Book: ${group.title}`);
      }
      // The same number as on the strip. The sidebar has no room for it, so only the board shows it.
      const number = numbers.get(group.id), place = el('span', number ? `${number}.` : '', 'tree-number'); place.setAttribute('aria-hidden', 'true');
      line.prepend(expand, place, toggle, badge, rowMenu(`Actions for ${group.title}`, [
        ...(isBook ? [] : [button('New scene here', () => { selectedGroup = group.id; newSheet(); })]),
        button('New chapter inside', () => { selectedGroup = group.id; createLibraryGroup(); }),
        ...(hooks.exportGroup ? [button(`Export ${noun}…`, () => hooks.exportGroup!(group.id, group.title))] : []),
        button('Rename…', () => renameLibraryItem(group.id, 'group')),
        ...(isBook ? [] : [button('Move to…', () => moveGroup(group.id))]), earlier, later,
        ...(entry.parentId === null ? [button(isBook ? 'Make this a chapter' : 'Make this a book', () => setBook(group.id, !isBook))] : []),
        button(`Delete ${noun}…`, () => deleteGroup(group.id)),
      ]));
      row.append(line);
      if (expanded) { const children = el('ul'); draw(group.id, children, depth + 1); if (!isBook) children.append(newCard(group)); if (children.childElementCount) row.append(children); }
      return row;
    };
    const numbers = new Map<string, number>(), counted = new Set<string>();
    for (const scene of readingScenes(state)) {
      if (counted.has(scene.path)) continue;
      const book = spineBook(state, scene.path); counted.add(scene.path);
      for (const chapter of book.chapters) { if (chapter.id && chapter.number) numbers.set(chapter.id, chapter.number); for (const other of chapter.scenes) counted.add(other.path); }
    }
    /** On the board, every chapter ends with a place for its next scene. */
    const newCard = (group: {id: string; title: string}) => {
      const card = el('li', '', 'tree-new'), add = withIcon(button('New scene', () => { selectedGroup = group.id; newSheet(); }, 'tree-new-scene'), 'add');
      add.setAttribute('aria-label', `New scene in ${group.title}`); card.append(add); return card;
    };
    const sceneRow = (scene: DraftingScene, depth: number) => {
      const index = state!.scenes.findIndex(item => item.id === scene.id);
      const row = el('li', '', `tree-scene${scene.reference ? ' tree-reference' : ''}`); row.dataset.sceneId = scene.id;
      const line = el('div', '', 'tree-row'); line.style.setProperty('--depth', String(depth));
      const open = button(scene.title || 'Untitled scene', () => hooks.open(scene.path), 'scene-open');
      if (scene.reference) {
        const badge = el('span', 'Reference', 'reference-sheet-badge');
        badge.setAttribute('aria-hidden', 'true'); open.append(document.createTextNode(' '), badge);
        open.setAttribute('aria-label', `${scene.title || 'Untitled scene'} Reference`);
      }
      open.dataset.path = scene.path; open.title = scene.path;
      open.addEventListener('keydown', event => moveByKey(event, {kind: 'scene', id: scene.id})); open.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
      // The whole sheet can be picked up, its edges included.
      pointerMoves.bind(line, {kind: 'scene', id: scene.id}); // Pressing a button on the card and sliding off it changes nothing, as everywhere else.
      let pressed: EventTarget | null = line; line.addEventListener('pointerdown', event => { pressed = event.target; });
      line.addEventListener('click', event => { const control = pressed instanceof Element && pressed.closest('.row-menu, .card-summary-edit'); pressed = line; if (event.target === line && !control) hooks.open(scene.path); });
      pointerMoves.bind(open, {kind: 'scene', id: scene.id});
      if (scene.path === current) open.setAttribute('aria-current', 'true');
      open.addEventListener('dragstart', event => { if (!event.dataTransfer) return; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(SCENE_DRAG_TYPE, JSON.stringify({repositoryId: hooks.repository()!.id, sceneId: scene.id})); row.classList.add('dragging'); });
      open.addEventListener('dragend', clearDropMarks);
      const siblings = entries.filter(entry => entry.parentId === scene.groupId); const siblingIndex = siblings.findIndex(entry => entry.id === scene.id);
      const earlier = button('Move earlier', () => state?.library ? reorderLibraryItem(scene.id, -1) : reorder(scene, -1)); earlier.disabled = state!.library ? siblingIndex <= 0 : index === 0;
      const later = button('Move later', () => state?.library ? reorderLibraryItem(scene.id, 1) : reorder(scene, 1)); later.disabled = state!.library ? siblingIndex === siblings.length - 1 : index === state!.scenes.length - 1;
      line.prepend(open, rowMenu(`Actions for ${scene.title || basename(scene.path)}`, [
        button('Rename…', () => renameLibraryItem(scene.id, 'scene')), button('Move to…', () => state?.library ? moveSheets([scene.id], scene.groupId) : moveScene(scene)),
        ...(hooks.saveSummary ? [button('Summary…', () => editSummary(scene))] : []),
        button('Add scene above', () => newSheet({sceneId:scene.id,after:false})),
        button('Add scene below', () => newSheet({sceneId:scene.id,after:true})),
        earlier, later,
        button(scene.reference ? 'Make regular scene' : 'Make reference sheet', () => {
          void changeManuscript({kind: 'setSheetReference', path: scene.path, reference: !scene.reference}, undefined, undefined, true,
            `${scene.title} is now a ${scene.reference ? 'regular' : 'reference'} scene`, {id: scene.id, kind: 'scene', parentId: scene.groupId});
        }),
        button('Delete scene…', () => deleteSheet(scene)),
        el('p', scene.path, 'scene-path'),
      ]));
      const excerpt = el('p', '', 'scene-excerpt'); excerpt.dataset.path = scene.path;
      excerpt.id = `sheet-preview-${index}`; open.setAttribute('aria-describedby', excerpt.id);
      pointerMoves.bind(excerpt, {kind: 'scene', id: scene.id});
      excerpt.addEventListener('click', () => hooks.open(scene.path));
      line.append(excerpt);
      const length = el('p', '', 'scene-length'); length.dataset.path = scene.path; paintLength(length); line.append(length);
      if (hooks.saveSummary) { const edit = button('Write summary', () => editSummary(scene), 'card-summary-edit'); edit.dataset.title = scene.title || 'Untitled scene'; edit.setAttribute('aria-label', `Write summary for ${edit.dataset.title}`); line.append(edit); }
      if (excerpts.has(scene.path)) paintExcerpt(excerpt, excerpts.get(scene.path)!); else excerpt.classList.add('is-pending');
      row.append(line); sceneDropTarget(row, line, scene, entries);
      return row;
    };
    function draw(parent: string | null, container: HTMLElement, depth: number) {
      for (const entry of entries.filter(item => item.parentId === parent)) {
        const scene = entry.kind === 'scene' ? state!.scenes.find(item => item.id === entry.id) : null;
        const row = entry.kind === 'group' ? groupRow(entry, depth) : scene ? sceneRow(scene, depth) : null;
        if (row) container.append(row);
      }
    }
    draw(null, tree, 0);
    if (tree.childElementCount) element.append(tree);
    else element.append(el('p', 'No scenes yet. A scene is one piece of your story, saved as its own file. Choose New scene below to write your first one.', 'empty'));
    if (state.groupMoveIssue) { const issue = el('p', state.groupMoveIssue, 'muted'); issue.id = 'manuscript-group-move-issue'; element.append(issue); }
    const footer = el('div', '', 'tree-footer');
    footer.append(withIcon(button('New scene', () => { selectedGroup = null; newSheet(); }, 'tree-add'), 'add'), withIcon(button('New chapter', () => { selectedGroup = null; createLibraryGroup(); }, 'tree-add'), 'add'));
    // Series projects get a New book button; single-book projects stay uncluttered.
    if (state.groups.some(group => group.kind === 'book')) footer.append(withIcon(button('New book', () => { selectedGroup = null; createLibraryGroup(true); }, 'tree-add'), 'add'));
    // Dropping on the footer places scenes and groups at the end of the project, outside any group.
    footer.addEventListener('dragover', event => { if (event.dataTransfer?.types.some(type => type === GROUP_DRAG_TYPE || type === SCENE_DRAG_TYPE || type === REPOSITORY_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer!.dropEffect = 'move'; } });
    footer.addEventListener('drop', event => {
      const raw = event.dataTransfer?.getData(GROUP_DRAG_TYPE);
      if (!raw) { acceptDrop(event); return; }
      event.preventDefault();
      try {
        const source = JSON.parse(raw) as {repositoryId?: string; groupId?: string};
        if (source.repositoryId === hooks.repository()?.id && source.groupId && state!.groups.some(item => item.id === source.groupId)) moveLibraryItems([source.groupId], null);
      } catch { hooks.report('Could not read this drag. Use the ⋯ menu to move it instead.', true); }
    });
    element.append(footer);
    if (state.untrackedPaths.length || state.missingPaths.length) {
      const changes = el('details', '', 'drafting-warning');
      changes.append(el('summary', `${state.untrackedPaths.length} unlisted · ${state.missingPaths.length} missing scene files`));
      const list = el('ul'); state.untrackedPaths.forEach(path => list.append(el('li', `Unlisted: ${path}`))); state.missingPaths.forEach(path => list.append(el('li', `Missing: ${path}`)));
      changes.append(list, el('p', 'Discovery adds unlisted files and removes missing paths from the index. Existing scenes keep their order and IDs; source text is not rewritten.'), button('Preview ms discovery', () => { void changeManuscript({kind: 'reconcile'}); })); element.append(changes);
    }
  }
  /** Project-level actions, built fresh each time the project ⋯ menu opens. */
  function menuItems(): HTMLElement[] {
    if (!state?.revision || state.recoveryRequired) return [];
    const items: HTMLElement[] = [];
    if (core.historyDraftingChange) {
      const undoLibrary = button('Undo library change', () => { void history('undo'); }); undoLibrary.disabled = !canUndo;
      const redoLibrary = button('Redo library change', () => { void history('redo'); }); redoLibrary.disabled = !canRedo;
      items.push(undoLibrary, redoLibrary);
    }
    const undoButton = button('Undo last change', () => { void undoLastChange(); }); undoButton.disabled = !undo;
    items.push(undoButton,
      button('Import files…', () => { void importExternal(); }), button('Import repository files…', () => { void importRepository(); }), button('Copy legacy scenes…', () => { void importRepository('copy'); }),
      button('Refresh from disk', () => { void hooks.run(async () => { try { const loaded = await load(); if (loaded) { await hooks.changed(loaded, null, []); hooks.report('Manuscript refreshed from disk.'); } } catch (error) { hooks.report(`Refresh failed: ${String(error)}`, true); } }); }));
    return items;
  }
  const beginMove = () => state?.revision && !state.recoveryRequired && !dialogs.size && !movementBusy && hooks.repository() ? {revision: state.revision, repositoryId: hooks.repository()!.id} : null;
  async function dropItem(source: LibraryDragSource, target: Pick<LibraryDropTarget, 'parentId' | 'beforeId'>, guard: {revision: string; repositoryId: string}) {
    if (state?.revision !== guard.revision || hooks.repository()?.id !== guard.repositoryId) { hooks.report('The library changed during the drag. Try the move again.', true); return; }
    const entries = libraryEntries(), current = entries.find(entry => entry.id === source.id);
    const siblings = entries.filter(entry => entry.parentId === current?.parentId);
    const nextId = siblings[siblings.findIndex(entry => entry.id === source.id) + 1]?.id ?? null;
    if (current?.parentId === target.parentId && nextId === target.beforeId) { hooks.report('Already in that position.'); return; }
    await moveLibraryItems([source.id], target.parentId, target.beforeId);
  }
  return { element, supported, clear, load, tally, refreshSelection,menuItems, initialize, importExternal, splitScene, splitFile, renameFile, bindMoveSource, bindMoveTarget: moveDrop, updateBuffer, get state() { return state; },
    /** The same previewed, confirmed reorder as the ↑/↓ buttons. Resolves once the change settles. */
    async reorderScene(sceneId: string, delta: -1 | 1) { const scene = state?.scenes.find(item => item.id === sceneId); if (scene && state?.revision && !dialogs.size) await (state.library ? reorderLibraryItem(sceneId, delta) : reorder(scene, delta)); },
    newScene() { if (state?.revision && !dialogs.size) newScene(); },
    importRepository(mode: 'move' | 'copy' = 'move') { void importRepository(mode); },
    undoLastChange() { void undoLastChange(); },
    entries: libraryEntries, beginMove, dropItem,
    get canUndoRename() { return Boolean(undo?.changes.some(change=>change.kind==='renameFile')); },
    get canUndo() { return Boolean(undo); }, destroy() { disposed = true; pointerMoves.destroy(); clear(); } };
}
