import './conversationRail.css';
import type {HelpStart} from './helpSheet';
export function createConversationRail(list:HTMLElement,measure:()=>HTMLElement|null,returnToWriter?:()=>void,modalChanged?:(modal:boolean)=>void,start?:()=>HelpStart|null) {
  const root=document.createElement('div');root.className='conversation-rail-root';
  const dock=document.createElement('aside');dock.className='conversation-rail-dock';dock.setAttribute('aria-label','Heinlein');
  const modal=document.createElement('dialog');modal.className='conversation-rail-dialog';modal.setAttribute('aria-label','Heinlein');
  const panel=document.createElement('section');panel.id='conversation-rail';panel.className='conversation-rail';panel.setAttribute('aria-label','Heinlein');
  const header=document.createElement('header');const heading=document.createElement('h2');heading.textContent='Heinlein';heading.tabIndex=-1;
  const back=document.createElement('button');back.type='button';back.textContent='Back';
  const close=document.createElement('button');close.type='button';close.textContent='Close';close.setAttribute('aria-label','Close Heinlein');
  const body=document.createElement('div');body.className='conversation-rail-body';const listHost=document.createElement('div');listHost.className='conversation-rail-list';const startHost=document.createElement('div');const empty=document.createElement('p');empty.textContent='Open a project, then choose a scene or chapter.';empty.className='thread-sidebar';listHost.append(startHost,list,empty);body.append(listHost);header.append(heading,back,close);panel.append(header,body);dock.append(panel);root.append(dock,modal);
  let opener:HTMLElement|null=null;let focusHidden=false;let open=false,detail:HTMLElement|null=null;let disposed=false;let closing=false,returning=false,initialized=false,modalState=false,listOpen=false,startView:HelpStart|null=null,starting=false;
  function render(){
    if(disposed)return;
    const focused=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const bounds=measure()?.getBoundingClientRect();const gap=bounds?innerWidth-bounds.right:0;
    // Dock only when the existing gutter can hold a readable panel. Otherwise
    // overlay the writer without resizing or rewrapping the manuscript.
    const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
    const railWidth=Math.min(48*rem,Math.max(0,gap-16));dock.style.width=`${railWidth}px`;
    const wide=innerWidth>=1100&&!!bounds&&gap>=36*rem+16;
    if(bounds&&!initialized)open=wide;
    const showing=open&&!focusHidden;root.hidden=focusHidden;
    // The choices describe the words highlighted right now, so they are made each time the start comes into view.
    if(!showing)starting=listOpen=false;else if(detail)starting=false;else if(!starting)renew(true);
    const isModal=showing&&!wide;if(isModal!==modalState){modalState=isModal;modalChanged?.(isModal);}
    root.dataset.open=String(showing);back.hidden=!detail;listHost.hidden=!!detail;empty.hidden=!!startView||!list.hidden;list.classList.toggle('rail-list-folded',!!startView&&!listOpen);
    dock.hidden=!showing||!wide;
    if(showing&&!wide){if(panel.parentElement!==modal)modal.append(panel);if(!modal.open){if(modal.showModal)modal.showModal();else modal.setAttribute('open','');}}
    else {if(modal.open){if(modal.close)modal.close();else modal.removeAttribute('open');}if(panel.parentElement!==dock)dock.append(panel);}
    if(showing&&focused&&panel.contains(focused)&&!focused.closest('[hidden]')&&document.activeElement!==focused)focused.focus({preventScroll:true});
  }
  function renew(keepList=false){starting=true;listOpen&&=keepList;startView=start?.()??null;startHost.replaceChildren(...(startView?[startView.element]:[]));startView?.listed(listOpen);}
  /** Put away an open chat or review, without closing the panel. */
  function putAway(){returning=true;detail?.querySelector<HTMLButtonElement>('.heinlein-close')?.click();returning=false;detail=null;}
  function show(){if(!open)opener=document.activeElement instanceof HTMLElement?document.activeElement:null;initialized=true;open=true;render();heading.focus({preventScroll:true});}
  function hide(){if(closing||returning)return;initialized=true;closing=true;detail?.querySelector<HTMLButtonElement>('.heinlein-close')?.click();open=false;render();closing=false;returnToWriter?.();
    // With no document to go back to, return to whatever opened Heinlein.
    if(document.activeElement===document.body&&opener?.isConnected)opener.focus({preventScroll:true});opener=null;}
  close.onclick=hide;
  function showStart(){putAway();starting=listOpen=false;show();startView?.focus();}
  back.onclick=()=>{putAway();open=true;render();heading.focus({preventScroll:true});};
  // Beside the page, the writer can highlight other words while the choices wait: catch up as the pointer comes back.
  panel.addEventListener('pointerenter',()=>{if(startView&&!detail&&!listOpen&&!modal.open&&!startHost.contains(document.activeElement))renew();});
  // The page dimmed behind the panel is a way back to it.
  modal.addEventListener('click',event=>{if(event.target===modal)hide();});
  modal.addEventListener('cancel',event=>{event.preventDefault();hide();});
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing){event.preventDefault();event.stopPropagation();hide();}});
  modal.addEventListener('keydown',event=>{
    if(event.key!=='Tab'||!modal.open)return;
    const controls=[...modal.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,summary,[tabindex="0"]')].filter(node=>!node.closest('[hidden]')&&!node.matches(':disabled')&&node.getClientRects().length&&!node.closest('details:not([open]) :not(summary)'));
    if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}
    else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}
  });
  function showList(){detail=null;render();}
  const resize=()=>render();window.addEventListener('resize',resize);const appearance=new MutationObserver(resize);appearance.observe(document.documentElement,{attributes:true,attributeFilter:['style','data-zoom','data-theme']});void document.fonts?.ready.then(()=>render());
  return {element:root,body,focus(value:boolean){focusHidden=value;render();},show,hide,showStart,
    /** Whether the start is on screen, so the button that opened it can close it. */
    startShowing:()=>open&&!focusHidden&&!detail,
    toggleList(value:boolean){listOpen=value;startView?.listed(value);render();if(value)list.scrollIntoView?.({block:'nearest'});},
    /** Close the rail quietly (no focus move): a thread opened as a tab takes the panel instead. */
    dismiss(){initialized=true;open=false;detail=null;render();},showList,refresh:render,showDetail(node:HTMLElement){detail=node;if(node.parentElement!==body)body.append(node);show();},destroy(){disposed=true;appearance.disconnect();window.removeEventListener('resize',resize);if(modal.open&&modal.close)modal.close();root.remove();}};
}
