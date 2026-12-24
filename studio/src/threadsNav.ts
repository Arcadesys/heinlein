import {readThreads,setThreadStatus,type WriterThread} from './threadStore';
import './threadsNav.css';
/**
 * The sidebar does double duty: a labelled Manuscript / Threads switch sits above it.
 * Threads lists every Heinlein chat and review saved for this project. Choosing one
 * opens it as a full-screen tab beside the scene tabs.
 */
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
export type NavMode='manuscript'|'threads';
export function relativeTime(at:number,now=Date.now()){
  if(!at)return '';
  const minutes=Math.floor((now-at)/60000);
  if(minutes<1)return 'just now';if(minutes<60)return `${minutes} min ago`;
  const hours=Math.round(minutes/60);if(hours<24)return `${hours} hr ago`;
  const days=Math.round(hours/24);if(days===1)return 'yesterday';if(days<7)return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
export function createNavSwitch(change:(mode:NavMode)=>void){
  const element=el('div','','nav-switch');element.setAttribute('role','tablist');element.setAttribute('aria-label','Sidebar shows');
  const make=(mode:NavMode,text:string)=>{const b=el('button',text,'nav-switch-option');b.type='button';b.setAttribute('role','tab');b.dataset.mode=mode;b.onclick=()=>change(mode);
    b.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const other=mode==='manuscript'?threads:manuscript;change(other.dataset.mode as NavMode);other.focus();});return b;};
  const manuscript=make('manuscript','Manuscript'),threads=make('threads','Threads');element.append(manuscript,threads);
  return {element,set(mode:NavMode,count?:number){
    // The count is spoken, not shown: a number here read as something waiting.
    threads.setAttribute('aria-label',count?`Threads, ${count}`:'Threads');
    for(const b of [manuscript,threads]){const on=b.dataset.mode===mode;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;}
  }};
}
export function createThreadsNav(hooks:{
  project():{id:string}|null;
  open(thread:WriterThread):Promise<void>|void;
  create():void;
  canCreate():string|null;
  openTabs():Set<string>;
  changed?():void;
}){
  const element=el('section','','threads-nav nav-view');element.setAttribute('aria-label','Threads');element.hidden=true;
  const head=el('div','','threads-nav-head');const heading=el('h2','Threads');heading.tabIndex=-1;
  const fresh=el('button','New chat','threads-nav-new');fresh.type='button';fresh.onclick=()=>hooks.create();
  head.append(heading,fresh);
  const hint=el('p','','threads-nav-hint');
  const list=el('ul','','threads-nav-list');list.setAttribute('aria-label','Heinlein threads');
  const show=el('input');show.type='checkbox';const showLabel=el('label','Show resolved threads','threads-nav-resolved');showLabel.prepend(show);show.onchange=()=>render();
  const notice=el('p','','threads-nav-notice');notice.setAttribute('role','status');
  element.append(head,hint,list,showLabel,notice);
  let count=0;
  function render(){
    const project=hooks.project();list.replaceChildren();count=0;
    const blocked=hooks.canCreate();fresh.disabled=Boolean(blocked);hint.textContent=blocked??'Newest first. Choose one to open it as a tab.';
    if(!project){list.append(el('li','Open a project to see its Heinlein threads.','threads-nav-empty'));return 0;}
    let threads:WriterThread[];
    try{threads=readThreads(project.id);}catch(error){notice.textContent=error instanceof Error?error.message:String(error);return 0;}
    count=threads.filter(t=>t.status==='open').length;
    const open=hooks.openTabs();
    const shown=threads.filter(t=>show.checked||t.status==='open').sort((a,b)=>b.updatedAt-a.updatedAt);
    if(!shown.length){list.append(el('li',show.checked?'No threads yet. Choose New chat to start one.':'No open threads. Choose New chat to start one.','threads-nav-empty'));return count;}
    for(const thread of shown){
      const item=el('li','','threads-nav-item');if(open.has(thread.id))item.classList.add('is-open');
      const kind=thread.kind==='review'?'Review':'Chat';
      const go=el('button','','threads-nav-open');go.type='button';
      const title=el('span',thread.title,'threads-nav-title');
      const when=relativeTime(thread.updatedAt);
      const about=el('span',`About ${thread.scope.label}${when?` · ${when}`:''}`,'threads-nav-about');
      const tags=el('span','','threads-nav-tags');
      tags.append(el('span',kind,'threads-nav-tag'));
      if(open.has(thread.id))tags.append(el('span','Open tab','threads-nav-tag'));
      if(thread.status==='resolved')tags.append(el('span','Resolved','threads-nav-tag'));
      go.append(title,about,tags);
      go.setAttribute('aria-label',`${kind}: ${thread.title}. About ${thread.scope.label}.${when?` ${when}.`:''}${open.has(thread.id)?' Open in a tab.':''}${thread.status==='resolved'?' Resolved.':''}`);
      go.onclick=()=>{notice.textContent='';Promise.resolve(hooks.open(thread)).catch(error=>{notice.textContent=error instanceof Error?error.message:'This thread could not be opened.';});};
      const resolve=el('button',thread.status==='open'?'Resolve':'Reopen','threads-nav-resolve');resolve.type='button';resolve.setAttribute('aria-label',`${resolve.textContent} ${kind.toLowerCase()}: ${thread.title}`);
      resolve.onclick=()=>{try{setThreadStatus(project.id,thread.id,thread.status==='open'?'resolved':'open');notice.textContent=`${kind} ${thread.status==='open'?'resolved':'reopened'}.`;render();hooks.changed?.();}catch(error){notice.textContent=String(error);}};
      item.append(go,resolve);list.append(item);
    }
    return count;
  }
  return {element,render,count:()=>count,focus(){heading.focus({preventScroll:true});}};
}
