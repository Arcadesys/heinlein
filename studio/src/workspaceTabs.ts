import {placeEditorialPanel} from './editorialControls';
import {readThreads, type WriterThread, type ThreadScope} from './threadStore';
import type {createDocumentTabs, DocumentTab} from './documentTabs';
import type {createConversationRail} from './conversationRail';
import type {createDocumentNavigation} from './documentNavigation';
import type {createQuestionPanel} from './questionPanel';
import type {createReviewPanel} from './reviewPanel';
import type {RepositorySession} from './localCore';

interface TabHost {
  root: HTMLElement;
  preview: HTMLElement;
  showInPreview(node: HTMLElement): void;
  documentWorkspace: HTMLElement;
  chatTabPane: HTMLElement;
  layout: HTMLElement;
  status: HTMLElement;
  documentTabs: ReturnType<typeof createDocumentTabs>;
  chatRail: ReturnType<typeof createConversationRail>;
  documentNavigation: ReturnType<typeof createDocumentNavigation>;
  readonly draftingQuestions: ReturnType<typeof createQuestionPanel> | null;
  readonly reviewPanel: ReturnType<typeof createReviewPanel> | null;
  readonly questionButton: HTMLElement | null;
  blocked(): boolean;
  allowLeave(): Promise<boolean>;
  writerVersion(): string;
  currentThreadScope(): ThreadScope | null;
  reviewRepository(): RepositorySession | null;
  openThread(thread: WriterThread): Promise<boolean>;
  openWriterThread(thread: WriterThread | undefined, scope: ThreadScope): Promise<boolean>;
  reportError(error: unknown): void;
  refreshNavSwitch(): void;
  focusWriterView(): void;
  resetPreview(): void;
}

/** A chat may cover the single mounted writer without taking ownership of its position. */
export function createWorkspaceTabs(host: TabHost) {
  const {
    root,
    preview,
    showInPreview,
    documentWorkspace,
    chatTabPane,
    layout,
    status,
    documentTabs,
    chatRail,
    documentNavigation,
    blocked,
    currentThreadScope,
    reviewRepository,
    openThread,
    openWriterThread,
    reportError,
    refreshNavSwitch,
    focusWriterView,
    resetPreview,
  } = host;
  const {showDocument} = documentNavigation;
  function mountedTab() {
    return chatTab ? (underTab ?? undefined) : documentTabs.active();
  }
  async function canCloseWriter(tab: DocumentTab) {
    const version = host.writerVersion(),
      active = documentTabs.active();
    return (
      (await host.allowLeave()) &&
      !blocked() &&
      host.writerVersion() === version &&
      documentTabs.active() === active &&
      mountedTab() === tab
    );
  }
  function reset() {
    documentNavigation.cancel();
    leaveChatTab();
    documentTabs.clear();
  }
  let chatTab: DocumentTab | null = null,
    underTab: DocumentTab | null = null,
    switchingThread = false,
    newChats = 0;
  function heinleinDetail() {
    return host.draftingQuestions?.visible()
      ? host.draftingQuestions.element
      : host.reviewPanel?.visible()
        ? host.reviewPanel.element
        : null;
  }
  function enterChatTab(tab: DocumentTab, prior: DocumentTab | undefined) {
    documentNavigation.cancel();
    if (prior && prior.kind !== 'thread') underTab = prior;
    chatTab = tab;
    root.classList.add('chat-tab-active');
    documentWorkspace.classList.add('chat-tab-showing');
    chatTabPane.hidden = false;
    chatTabPane.setAttribute('aria-labelledby', tab.id);
    showInPreview(documentWorkspace);
    syncHeinleinLayout();
    refreshNavSwitch();
  }
  function leaveChatTab() {
    if (!chatTab) return;
    chatTab = null;
    underTab = null;
    root.classList.remove('chat-tab-active');
    documentWorkspace.classList.remove('chat-tab-showing');
    chatTabPane.hidden = true;
    chatTabPane.removeAttribute('aria-labelledby');
    // The conversation is saved; tuck it away so the page is just the page again.
    switchingThread = true;
    try {
      if (host.draftingQuestions?.visible()) host.draftingQuestions.collapse();
      if (host.reviewPanel?.visible()) host.reviewPanel.hide();
    } finally {
      switchingThread = false;
    }
    for (const child of [...chatTabPane.children]) chatRail.body.append(child);
    syncHeinleinLayout();
    refreshNavSwitch();
  }
  async function openThreadTab(thread: WriterThread) {
    if (blocked()) return;
    switchingThread = true;
    try {
      const live =
        thread.kind === 'conversation' &&
        host.draftingQuestions?.currentThread()?.id === thread.id &&
        host.draftingQuestions.visible();
      if (!live && !(await openThread(thread))) return;
      if (blocked() || !heinleinDetail()) return;
      const prior = documentTabs.active();
      const tab = documentTabs.showThread({
        kind: 'thread',
        path: `thread:${thread.id}`,
        title: thread.title,
        threadId: thread.id,
        threadKind: thread.kind,
      });
      enterChatTab(tab, prior);
    } finally {
      switchingThread = false;
    }
    chatTabPane.querySelector<HTMLElement>('textarea,h2,h3')?.focus({preventScroll: true});
  }
  async function newChatTab() {
    const scope = currentThreadScope();
    if (!scope || blocked()) return;
    switchingThread = true;
    try {
      if (!(await openWriterThread(undefined, scope))) return;
      if (blocked() || !host.draftingQuestions?.visible()) return;
      const prior = documentTabs.active(),
        id = `new-${++newChats}`;
      const tab = documentTabs.showThread({
        kind: 'thread',
        path: `thread:${id}`,
        title: 'New chat',
        threadId: id,
        threadKind: 'conversation',
      });
      enterChatTab(tab, prior);
    } finally {
      switchingThread = false;
    }
    chatTabPane.querySelector<HTMLElement>('textarea')?.focus({preventScroll: true});
  }
  /** A new chat tab takes its saved thread's id and title once its first message is kept. */
  function syncChatTab() {
    const thread = host.draftingQuestions?.currentThread();
    if (
      chatTab?.threadKind === 'conversation' &&
      thread &&
      (chatTab.threadId === thread.id || chatTab.threadId?.startsWith('new-'))
    )
      documentTabs.updateThread(chatTab, thread.id, thread.title);
  }
  async function openThreadTabFromTab(tab: DocumentTab) {
    if (tab === chatTab) {
      documentNavigation.cancel();
      chatTabPane.querySelector<HTMLElement>('textarea')?.focus({preventScroll: true});
      return true;
    }
    const project = reviewRepository();
    let thread: WriterThread | undefined;
    try {
      thread = project ? readThreads(project.projectKey ?? project.id).find((t) => t.id === tab.threadId) : undefined;
    } catch (error) {
      reportError(error);
      return false;
    }
    if (thread) {
      await openThreadTab(thread);
      return chatTab === tab;
    }
    documentTabs.remove(tab);
    refreshNavSwitch();
    status.textContent = 'That chat had no messages yet, so its tab was closed.';
    return false;
  }
  function openDocumentTab(tab: DocumentTab) {
    if (tab.kind === 'thread') return openThreadTabFromTab(tab);
    // Back from a chat to the scene still loaded underneath it: no reload, no reflow.
    if (chatTab && tab === underTab && !tab.unavailable) {
      documentNavigation.cancel();
      leaveChatTab();
      documentTabs.mount(tab);
      focusWriterView();
      return Promise.resolve(true);
    }
    return !tab.unavailable && !blocked()
      ? showDocument(tab.path, false, () => documentTabs.items().includes(tab) && !tab.unavailable, tab.chapter)
      : Promise.resolve(false);
  }
  async function closeDocumentTab(tab: DocumentTab) {
    if (blocked()) return;
    documentNavigation.cancel(tab.path);
    if (tab.kind === 'thread') {
      if (chatTab !== tab) {
        documentTabs.remove(tab);
        documentTabs.focus();
        refreshNavSwitch();
        return;
      }
      const under = underTab && documentTabs.items().includes(underTab) ? underTab : null;
      leaveChatTab();
      documentTabs.remove(tab);
      refreshNavSwitch();
      if (under) {
        documentTabs.mount(under);
        documentTabs.focus();
        return;
      }
      const next = documentTabs.items().find(availableDocument);
      if (next && (await openDocumentTab(next))) documentTabs.focus();
      else if (!documentTabs.active()) showWelcome();
      return;
    }
    if (mountedTab() !== tab) {
      documentTabs.remove(tab);
      documentTabs.focus();
      return;
    }
    // A saved chat may reopen its source. Only another document can replace a closing writer.
    const entries = documentTabs.items();
    const index = entries.indexOf(tab);
    const next = entries.slice(index + 1).find(availableDocument) ?? entries.slice(0, index).reverse().find(availableDocument);
    if (next) {
      await openDocumentTab(next);
      if (documentTabs.active() === next) {
        documentTabs.remove(tab);
        documentTabs.focus();
      }
      return;
    }
    if (!(await canCloseWriter(tab))) return;
    documentNavigation.cancel();
    leaveChatTab();
    documentTabs.remove(tab);
    // Empty chats have no stored conversation to reopen once their scene is gone.
    for (const item of entries) {
      if (item.kind === 'thread' && item.threadId?.startsWith('new-')) documentTabs.remove(item);
    }
    showWelcome();
  }

  function availableDocument(tab: DocumentTab) {
    return tab.kind !== 'thread' && !tab.unavailable;
  }

  function showWelcome() {
    resetPreview();
    const heading = preview.querySelector('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    } else preview.focus({preventScroll: true});
  }

  function syncHeinleinLayout() {
    const detail = heinleinDetail();
    placeEditorialPanel(
      detail,
      Boolean(chatTab || switchingThread),
      chatTabPane,
      chatRail,
      layout,
      host.questionButton,
    );
    const closing = chatTab;
    if (!detail && closing && !switchingThread)
      queueMicrotask(() => {
        if (chatTab === closing && !switchingThread && !heinleinDetail()) void closeDocumentTab(closing);
      });
  }
  return {
    openThreadTab,
    newChatTab,
    openDocumentTab,
    closeDocumentTab,
    syncChatTab,
    syncHeinleinLayout,
    leaveChatTab,
    mountedTab,
    reset,
  };
}
