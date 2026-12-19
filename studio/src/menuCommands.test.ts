// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it} from 'vitest';
import {mountStudio} from './studio';
import {MENU_COMMANDS,isMenuCommand} from './menuCommands';
import {syntheticDraftBridge} from '../tests/standaloneBridge';
let app:ReturnType<typeof mountStudio>|undefined;
beforeEach(()=>{localStorage.clear();document.body.replaceChildren();Range.prototype.getClientRects=()=>[] as unknown as DOMRectList;Range.prototype.getBoundingClientRect=()=>new DOMRect();});
afterEach(()=>{app?.destroy();app=undefined;document.body.replaceChildren();});
async function settle(){for(let i=0;i<50;i++)await Promise.resolve();}
async function setup(){
  const bridge=syntheticDraftBridge();let send:((id:string)=>void)|null=null;let unlistened=false;
  bridge.core.onMenuCommand=async callback=>{send=callback;return()=>{unlistened=true;};};
  const root=document.createElement('div');document.body.append(root);app=mountStudio(root,bridge.core);await settle();
  expect(send).not.toBeNull();
  return{root,menu:async(id:string)=>{send!(id);await settle();},unlistened:()=>unlistened};
}
it('only accepts the ids the menu bar sends',()=>{
  expect(new Set(MENU_COMMANDS).size).toBe(MENU_COMMANDS.length);
  expect(isMenuCommand('ai-connections')).toBe(true);expect(isMenuCommand('format-disk')).toBe(false);expect(isMenuCommand(3)).toBe(false);
});
it('opens the keyboard shortcuts sheet from the Help menu, and toggles it closed',async()=>{
  const f=await setup();await f.menu('keyboard-shortcuts');
  expect(document.querySelector('.help-sheet')?.textContent).toContain('Keyboard shortcuts');
  await f.menu('keyboard-shortcuts');expect(document.querySelector('.help-sheet')).toBeNull();
});
it('says in plain words why a project action cannot run yet',async()=>{
  const f=await setup();await f.menu('publish-book');
  expect(f.root.textContent).toContain('Open a manuscript first to publish it.');
  await f.menu('source-files');expect(f.root.textContent).toContain('Open a project first to see its source files.');
});
it('does not stack a second window over an open one, and ignores unknown ids',async()=>{
  const f=await setup();const dialog=document.createElement('dialog');dialog.className='appearance-dialog proposal-dialog';
  dialog.setAttribute('open','');f.root.append(dialog);
  for(const id of ['appearance','keyboard-shortcuts','go-to-scene','not-a-command']) await f.menu(id);
  expect(f.root.querySelector('.help-sheet, .settings-window[open]')).toBeNull();
  expect(f.root.querySelector('dialog[open]')).toBe(dialog);
  expect(f.root.textContent).toContain('Close the open window first');
});
it('stops listening when Studio closes',async()=>{
  const f=await setup();app!.destroy();app=undefined;expect(f.unlistened()).toBe(true);
});
