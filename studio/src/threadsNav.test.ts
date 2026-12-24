// @vitest-environment jsdom
import {beforeEach,expect,it,vi} from 'vitest';
import {createDocumentTabs} from './documentTabs';
import {createNavSwitch,createThreadsNav,relativeTime} from './threadsNav';
import {putThread,readThreads} from './threadStore';

beforeEach(()=>{localStorage.clear();document.body.replaceChildren();});
const thread=(id:string,title:string,extra:Partial<Parameters<typeof putThread>[1]>={})=>({id,kind:'conversation' as const,title,scope:{kind:'scene' as const,id:'s1',label:'Arrival',path:'ms/arrival.md',sceneId:'s1'},status:'open' as const,updatedAt:Date.now(),storageKey:`k-${id}`,...extra});

it('names every tab kind in words and labels a thread tab as a chat or review',()=>{
  const close=vi.fn(async()=>{});const tabs=createDocumentTabs({open:async()=>{},close,read:()=>{}});document.body.append(tabs.element);
  tabs.mount({path:'ms/arrival.md',kind:'source',title:'Arrival',sceneId:'s1'});
  const chat=tabs.showThread({kind:'thread',path:'thread:t1',title:'Is the opening slow?',threadId:'t1',threadKind:'conversation'});
  tabs.showThread({kind:'thread',path:'thread:r1',title:'Chapter 1 review',threadId:'r1',threadKind:'review'});
  const buttons=[...tabs.element.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  expect(buttons.map(b=>b.dataset.kind)).toEqual(['Scene','Chat','Review']);
  expect(buttons.map(b=>b.getAttribute('aria-label'))).toEqual(['Arrival','Chat: Is the opening slow?','Review: Chapter 1 review']);
  expect(buttons[2].getAttribute('aria-selected')).toBe('true');
  expect(tabs.element.querySelector('[aria-label="Close chat Is the opening slow?"]')).not.toBeNull();
  expect([...tabs.threadIds()]).toEqual(['t1','r1']);
  // The same thread never opens twice.
  tabs.showThread({kind:'thread',path:'thread:t1',title:'Is the opening slow?',threadId:'t1',threadKind:'conversation'});
  expect(tabs.items()).toHaveLength(3);expect(tabs.active()).toBe(chat);
  tabs.updateThread(chat,'t9','A better title');
  expect(tabs.element.querySelector('[aria-label="Chat: A better title"]')).not.toBeNull();expect(chat.path).toBe('thread:t9');
});

it('lists every open thread with what it is about, marks open tabs, and hides resolved ones until asked',()=>{
  putThread('p',thread('a','Opening pace',{updatedAt:Date.now()-120_000}));
  putThread('p',thread('b','Old question',{status:'resolved',updatedAt:1}));
  const open=vi.fn();
  const nav=createThreadsNav({project:()=>({id:'p'}),open,create:()=>{},canCreate:()=>null,openTabs:()=>new Set(['a'])});
  document.body.append(nav.element);
  expect(nav.render()).toBe(1);
  const items=[...nav.element.querySelectorAll<HTMLButtonElement>('.threads-nav-open')];
  expect(items).toHaveLength(1);
  expect(items[0].getAttribute('aria-label')).toBe('Chat: Opening pace. About Arrival. 2 min ago. Open in a tab.');
  expect(items[0].textContent).toContain('Open tab');
  items[0].click();expect(open).toHaveBeenCalledWith(expect.objectContaining({id:'a'}));
  nav.element.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
  expect(nav.element.querySelectorAll('.threads-nav-open')).toHaveLength(2);
  nav.element.querySelector<HTMLButtonElement>('[aria-label="Resolve chat: Opening pace"]')!.click();
  expect(readThreads('p').find(t=>t.id==='a')?.status).toBe('resolved');
});

it('explains why New chat is unavailable instead of hiding it',()=>{
  const nav=createThreadsNav({project:()=>({id:'p'}),open:()=>{},create:()=>{},canCreate:()=>'Open a scene first.',openTabs:()=>new Set()});
  nav.render();
  expect(nav.element.querySelector<HTMLButtonElement>('.threads-nav-new')!.disabled).toBe(true);
  expect(nav.element.textContent).toContain('Open a scene first.');
});

it('switch marks the selected side with aria-selected and speaks the count of open threads without showing it',()=>{
  const change=vi.fn();const nav=createNavSwitch(change);nav.set('threads',3);
  const [manuscript,threads]=[...nav.element.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  expect(threads.textContent).toBe('Threads');expect(threads.getAttribute('aria-label')).toBe('Threads, 3');expect(threads.getAttribute('aria-selected')).toBe('true');expect(manuscript.tabIndex).toBe(-1);
  manuscript.click();expect(change).toHaveBeenCalledWith('manuscript');
  expect(relativeTime(Date.now()-30_000)).toBe('just now');expect(relativeTime(Date.now()-26*3600_000)).toBe('yesterday');
});
