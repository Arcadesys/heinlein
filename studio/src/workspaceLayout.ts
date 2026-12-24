import {el} from './studioControls';
import {createNavSwitch, createThreadsNav, type NavMode} from './threadsNav';
import {createDocumentTabs} from './documentTabs';
import {createReferencePane} from './referencePane';
import {createTypingChrome} from './typingChrome';
import type {LocalCore} from './localCore';

export function createProjectNavigator(options: {
  manuscriptPane: HTMLElement;
  files: HTMLElement;
  backToProject: HTMLElement;
  projectMenu: HTMLElement;
  standalone(): boolean;
  refreshThreads(): void;
  select(focus: boolean): void;
  threads: Parameters<typeof createThreadsNav>[0];
}) {
  const {manuscriptPane, files, backToProject, projectMenu} = options;
  let mode: NavMode = 'manuscript';
  const navSwitch = createNavSwitch(next => {
    mode = next;
    showNavView('project');
    if (mode === 'threads') options.refreshThreads();
    navSwitch.element.querySelector<HTMLElement>(`[data-mode="${mode}"]`)?.focus({preventScroll:true});
  });
  const threads = createThreadsNav(options.threads);
  const navPanel = el('section', '', 'panel nav-panel');
  navPanel.setAttribute('aria-label', 'Project navigator');
  // Above the scene list: which project this is, and the quick jump to any scene.
  const navTop = el('div', '', 'nav-top');
  navPanel.append(navTop, navSwitch.element, manuscriptPane, threads.element, files);

  function refreshNavSwitch() { navSwitch.set(mode, threads.render()); }
  function showNavView(view: 'project' | 'files', focus = false) {
    const inThreads = view === 'project' && mode === 'threads';
    manuscriptPane.hidden = view !== 'project' || inThreads;
    files.hidden = view !== 'files';
    threads.element.hidden = !inThreads;
    navSwitch.element.hidden = view !== 'project' || options.standalone();
    refreshNavSwitch();
    if (focus) (view === 'files' ? backToProject : inThreads ? null : projectMenu.querySelector('summary'))?.focus();
  }
  function showProject(focus = true) {
    mode = 'manuscript';
    showNavView('project');
    options.select(focus);
  }
  return {navPanel, navTop, showNavView, refreshNavSwitch, showProject};
}

export function createWorkspaceLayout(core: LocalCore, options: {
  root: HTMLElement;
  reference: Parameters<typeof createReferencePane>[1];
  tabs: Omit<Parameters<typeof createDocumentTabs>[0], 'read'>;
  scrolled(): void;
  canHide(): boolean;
}) {
  const preview = el('section', '', 'panel preview');
  preview.setAttribute('aria-label', 'Document preview');
  preview.tabIndex = 0;
  const activeDocumentPane = el('section', '', 'active-document-pane');
  activeDocumentPane.id = 'active-document-pane';
  activeDocumentPane.setAttribute('role', 'tabpanel');
  activeDocumentPane.tabIndex = -1;
  const readingPanes = el('div', '', 'document-reading-panes');
  const documentWorkspace = el('div', '', 'document-workspace');
  const documentCommandBar = el('div', '', 'document-command-bar');
  const splitReadingOffer = el('div', '', 'split-reading-offer');
  splitReadingOffer.hidden = true;
  const reference = createReferencePane(core, options.reference);
  const documentTabs = createDocumentTabs({...options.tabs, read(tab) {
    if (options.reference.binding()) void reference.read({path:tab.path, sceneId:tab.sceneId});
  }});
  for (const host of [activeDocumentPane, documentCommandBar]) {
    for (const event of ['focusin','pointerdown']) host.addEventListener(event, e => {
      if ((e.target as Element)?.closest('.markdown-editor,.source-text,.markdown-reader,.md-view-toggle')) reference.activateWriter();
    });
  }
  activeDocumentPane.addEventListener('scroll', options.scrolled);
  const typingChrome = createTypingChrome({
    root: options.root, writerPane: activeDocumentPane,
    controls: [documentTabs.element,splitReadingOffer], canHide: options.canHide,
  });
  readingPanes.append(activeDocumentPane,reference.element);
  const chatTabPane = el('section', '', 'chat-tab-pane');
  chatTabPane.id = 'chat-tab-pane';
  chatTabPane.setAttribute('role','tabpanel');
  chatTabPane.hidden = true;
  documentWorkspace.append(typingChrome.element,readingPanes,chatTabPane);
  // Whether a document or a reference is open is written down as a class. Asking the browser to work it out with
  // `:has()` on these containers made it restyle the whole window on every keystroke.
  const syncOpen = () => {
    options.root.classList.toggle('document-open', documentWorkspace.parentNode === preview);
    for (const host of [documentWorkspace, readingPanes]) host.classList.toggle('reference-open', !reference.element.hidden);
  };
  const showInPreview = (node: HTMLElement) => { if (node.parentNode !== preview || preview.childElementCount !== 1) preview.replaceChildren(node); syncOpen(); };
  // Standalone drafts and the reference pane change these on their own; observers run before the next paint.
  if (typeof MutationObserver !== 'undefined') {
    const watch = new MutationObserver(syncOpen);
    watch.observe(preview, {childList: true});
    watch.observe(reference.element, {attributes: true, attributeFilter: ['hidden']});
  }
  return {preview, showInPreview, activeDocumentPane, documentWorkspace, documentCommandBar, splitReadingOffer,
    reference, documentTabs, typingChrome, chatTabPane};
}
