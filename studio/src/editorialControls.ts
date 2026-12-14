import {button, el} from './studioControls';
import type {createConversationRail} from './conversationRail';

type OpenTool = (view: 'scene' | 'passage', verb?: 'ask' | 'revision') => Promise<void>;

export function editorialTabs(active: 'ask' | 'review', open: OpenTool) {
  const tabs = el('div', '', 'heinlein-tabs heinlein-verbs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'What should Heinlein do?');
  const tools = [
    ['ask','Ask','Advice only. Nothing changes.'],
    ['revise','Revise','Proposes an edit. You decide.'],
    ['review','Review','Reviewers read it and list fixes.'],
  ] as const;
  for (const [verb, label, detail] of tools) {
    const tab = button('', () => {
      if (verb === 'review') void open('scene');
      else void open('passage', verb === 'revise' ? 'revision' : 'ask');
    }, 'heinlein-verb');
    tab.dataset.verb = verb;
    tab.append(el('span', label, 'heinlein-verb-name'), ' ', el('span', detail, 'heinlein-verb-detail'));
    tab.setAttribute('aria-pressed', String(verb === active));
    tabs.append(tab);
  }
  return tabs;
}

/** Move the same live panel between a chat tab and the rail without recreating its editor. */
export function placeEditorialPanel(detail: HTMLElement | null, inTab: boolean, tab: HTMLElement,
  rail: ReturnType<typeof createConversationRail>, layout: HTMLElement, trigger: HTMLElement | null) {
  if (inTab) {
    if (detail) {
      if (detail.parentElement !== tab) tab.replaceChildren(detail);
      rail.dismiss();
    }
  } else if (detail) rail.showDetail(detail);
  else rail.showList();
  layout.classList.toggle('questions-open', !inTab && Boolean(detail));
  trigger?.setAttribute('aria-expanded', String(Boolean(detail)));
}
