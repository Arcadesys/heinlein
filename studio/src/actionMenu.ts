import {withIcon} from './icons';
/** Presentation only: existing command nodes keep their handlers and guard state. */
export function actionMenu(label:string,nodes:HTMLElement[],root:HTMLElement,context?:()=>string,closed?:()=>void,/** Takes the focus back when the button itself is not on show. */ instead?:()=>HTMLElement|null){
 const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');
 const storage=document.createElement('div');storage.hidden=true;storage.className='action-storage';storage.append(...nodes);
 let current:HTMLDialogElement|null=null;
 button.addEventListener('click',()=>{
  if(current)return;const dialog=document.createElement('dialog');current=dialog;dialog.className='appearance-dialog workspace-actions-dialog';dialog.setAttribute('aria-label',label);
  const title=document.createElement('h2');title.textContent=label;title.className='workspace-actions-title';const close=document.createElement('button');close.type='button';close.className='workspace-actions-close';close.setAttribute('aria-label','Return to writing');close.title='Return to writing (Esc)';withIcon(close,'close');
  const body=document.createElement('div');body.className='workspace-action-controls';if(button.closest('.editor-toolbar')?.classList.contains('document-reading'))body.classList.add('document-reading');body.append(...storage.children);
  const finish=()=>{if(!current)return;dialog.dispatchEvent(new Event('dismiss-menus'));if(dialog.open&&typeof dialog.close==='function')dialog.close();storage.append(...body.children);dialog.remove();current=null;button.setAttribute('aria-expanded','false');closed?.();const back=button.hidden?instead?.():button;if(back?.isConnected)back.focus({preventScroll:true});};
  close.addEventListener('click',finish);dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
  // A click beside the menu closes it, as menus do. The menu itself is the dialog's only box, so a click on that box is not beside it.
  dialog.addEventListener('pointerdown',e=>{if(e.target!==dialog)return;const box=dialog.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom){e.preventDefault();finish();}});
  body.addEventListener('click',e=>{const command=(e.target as Element).closest('button');if(command&&command.getAttribute('aria-haspopup')!=='menu'&&!command.hasAttribute('data-keeps-menu'))finish();},true);
  dialog.append(title,close);const note=context?.();if(note){const p=document.createElement('p');p.textContent=note;dialog.append(p);}dialog.append(body);root.append(dialog);button.setAttribute('aria-expanded','true');if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');close.focus();
 });
 return {button,storage,isOpen:()=>!!current,destroy(){if(current){const close=current.querySelector<HTMLButtonElement>('button');close?.click();}}};
}
