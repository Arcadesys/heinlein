// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createProjectLibrary,type Project} from './projects';
import type {LocalCore} from './localCore';
const local:Project={id:'local-stable',name:'River notebook',revision:4,kind:'local',workspaceId:null,resume:null,unavailable:null,github:null};
const managed:Project={id:'managed-stable',name:'Lantern chapters',revision:7,kind:'managed',workspaceId:'workspace-stable',resume:{path:'notes.md',sourceHash:'source-hash',sceneId:null,anchor:3,head:3,scrollTop:0},unavailable:null,github:{owner:'synthetic',repository:'lantern',accountId:9,branch:'writing'}};
let library:ReturnType<typeof createProjectLibrary>|undefined;
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
beforeEach(()=>{document.body.replaceChildren();HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};});
afterEach(()=>{library?.destroy();library=undefined;});
function setup(projects:Project[]){
 const request=vi.fn(async()=>structuredClone(projects));
 const hooks={current:()=>null,switchProject:vi.fn(async(_id:string)=>true),openLocal:vi.fn(async()=>false),createLocal:vi.fn(async(_name:string)=>false),openGitHub:vi.fn(),newDraft:vi.fn(async()=>{}),drafts:vi.fn(async()=>{}),metadata:vi.fn(),focusWriting:vi.fn()};
 library=createProjectLibrary({projectRequest:request} as unknown as LocalCore,hooks);document.body.append(library.element);return{request,hooks};
}
const names=()=>[...library!.element.querySelectorAll('.project-name')].map(n=>n.textContent);
const button=(name:string)=>[...library!.element.querySelectorAll('button')].find(n=>n.textContent===name)!;
it('clearly lists recent opens in native newest-first order, with stable origins and no extra actions',async()=>{
 const f=setup([managed,local]);await library!.open();
 expect(library!.element.querySelector('#project-list-title')?.textContent).toBe('Recently opened');
 expect(names()).toEqual(['Lantern chapters','River notebook']);
 expect(library!.element.textContent).toContain('Projects opened here, newest first.');
 expect(library!.element.textContent).toContain('Heinlein-managed GitHub copy');expect(library!.element.textContent).toContain('Local folder');
 expect(f.request.mock.calls).toEqual([[{action:'list'}]]);expect(f.hooks.switchProject).not.toHaveBeenCalled();expect(f.hooks.openGitHub).not.toHaveBeenCalled();
});
it('reloads native order when returning to Projects and keeps every existing identity/action',async()=>{
 const f=setup([local,managed]);await library!.open();
 button('Open Lantern chapters').click();await tick();expect(f.hooks.switchProject).toHaveBeenCalledWith('managed-stable');
 f.request.mockResolvedValueOnce([managed,local]);await library!.open();expect(names()).toEqual(['Lantern chapters','River notebook']);
 expect(library!.element.querySelectorAll('.project-row')).toHaveLength(2);expect(button('Manage River notebook')).toBeTruthy();expect(button('Open existing project…')).toBeTruthy();
 expect(f.request).toHaveBeenCalledTimes(2);
});
it('refreshes the native history without optimistic sorting after a refused open',async()=>{
 const f=setup([local,managed]);f.hooks.switchProject.mockResolvedValue(false);await library!.open();button('Open Lantern chapters').click();await tick();
 expect(names()).toEqual(['River notebook','Lantern chapters']);expect(library!.element.open).toBe(true);
 expect(library!.element.textContent).toContain('Project not changed');button('Refresh projects').click();await tick();
 expect(f.request).toHaveBeenCalledTimes(2);expect(names()).toEqual(['River notebook','Lantern chapters']);
});
it('explains an empty private history and preserves unavailable entries without mixing standalone drafts',async()=>{
 const f=setup([]);await library!.open();expect(library!.element.textContent).toContain('No recently opened projects here yet');
 f.request.mockResolvedValueOnce([{...managed,unavailable:'Writing folder unavailable'},local]);await library!.open();
 expect(names()).toEqual(['Lantern chapters','River notebook']);expect(library!.element.textContent).toContain('Unavailable: Writing folder unavailable');
 expect(library!.element.querySelector('.project-drafts .project-name')).toBeNull();expect(button('New standalone draft')).toBeTruthy();
});
it('distinguishes independent local and managed projects with the same name before opening either',async()=>{
 const f=setup([{...managed,name:'The Zoo'},{...local,name:'The Zoo'}]);await library!.open();
 expect(names()).toEqual(['The Zoo','The Zoo']);
 expect(library!.element.querySelectorAll('.project-copy-warning')).toHaveLength(2);
 expect(library!.element.textContent).toContain('Edits in this project do not automatically appear');
 button('Open The Zoo · GitHub copy').click();await tick();expect(f.hooks.switchProject).toHaveBeenLastCalledWith('managed-stable');
 await library!.open();button('Open The Zoo · Local folder').click();await tick();expect(f.hooks.switchProject).toHaveBeenLastCalledWith('local-stable');
 expect(f.request.mock.calls).toEqual([[{action:'list'}],[{action:'list'}]]);
});

it('creates a named local project only after an explicit location action and keeps canceled input',async()=>{
 const f=setup([]);await library!.open();button('New project…').click();await tick();
 const input=library!.element.querySelector<HTMLInputElement>('#new-project-name')!;
 expect(document.activeElement).toBe(input);expect(f.hooks.createLocal).not.toHaveBeenCalled();
 button('Choose location and create project…').click();await tick();expect(f.hooks.createLocal).not.toHaveBeenCalled();
 input.value='../Existing';button('Choose location and create project…').click();await tick();expect(f.hooks.createLocal).not.toHaveBeenCalled();
 input.value='My new novel';button('Choose location and create project…').click();await tick();expect(f.hooks.createLocal).toHaveBeenCalledWith('My new novel');expect(library!.element.open).toBe(true);expect(input.value).toBe('My new novel');
 f.hooks.createLocal.mockResolvedValue(true);button('Choose location and create project…').click();await tick();expect(library!.element.open).toBe(false);expect(f.hooks.focusWriting).toHaveBeenCalled();expect(f.hooks.openLocal).not.toHaveBeenCalled();
});
it('keeps the creation form open with an actionable host error',async()=>{
 const f=setup([]);f.hooks.createLocal.mockRejectedValue(Error('A folder with this name already exists.'));await library!.open();button('New project…').click();await tick();library!.element.querySelector<HTMLInputElement>('input')!.value='Existing';button('Choose location and create project…').click();await tick();expect(library!.element.open).toBe(true);expect(library!.element.textContent).toContain('already exists');expect(button('Choose location and create project…').disabled).toBe(false);
});
it('removes a project from the list in two clicks, with a safety check and a keep-folder option',async()=>{
 const f=setup([local,managed]);await library!.open();
 f.request.mockImplementation((async(r:{action:string})=>r.action==='removalCheck'?{...structuredClone(local),removal:{current:false,warnings:['This folder is not connected to Git or GitHub. Its writing may exist only on this Mac.'],folder:'/Writing/River',folderExists:true}}:r.action==='remove'?null:[structuredClone(managed)]) as never);
 button('Remove River notebook…').click();await tick();
 expect(library!.element.querySelector('h2')?.textContent).toBe('Remove River notebook?');
 expect(library!.element.textContent).toContain('⚠ Check before removing');expect(library!.element.textContent).toContain('not connected to Git');expect(library!.element.textContent).toContain('Nothing on GitHub is deleted');
 expect(f.request).not.toHaveBeenCalledWith(expect.objectContaining({action:'remove'}));
 button('Remove anyway: Move folder to Trash and remove').click();await tick();await tick();
 expect(f.request).toHaveBeenCalledWith({action:'remove',id:'local-stable',revision:4,moveToTrash:true});
 expect(names()).toEqual(['Lantern chapters']);expect(library!.element.textContent).toContain('Removed River notebook. Its folder is in the Trash.');
});
it('never deletes the GitHub repository and refuses the open project',async()=>{
 const f=setup([managed]);await library!.open();
 f.request.mockImplementation((async(r:{action:string})=>r.action==='removalCheck'?{...structuredClone(managed),removal:{current:false,warnings:[],folder:'/Heinlein/x',folderExists:true}}:[structuredClone(managed)]) as never);
 button('Remove Lantern chapters…').click();await tick();
 expect(library!.element.textContent).toContain('The GitHub repository synthetic/lantern is not deleted');expect(library!.element.textContent).toContain('✓ No unsent changes found');
 expect(button('Move copy to Trash and remove')).toBeTruthy();expect(button('Remove from list only (keep folder)')).toBeUndefined();
 button('Cancel').click();await tick();expect(f.request).not.toHaveBeenCalledWith(expect.objectContaining({action:'remove'}));
 f.request.mockImplementation((async(r:{action:string})=>r.action==='removalCheck'?{...structuredClone(managed),removal:{current:true,warnings:[],folder:null,folderExists:true}}:[structuredClone(managed)]) as never);
 button('Remove Lantern chapters…').click();await tick();
 expect(library!.element.textContent).toContain('This project is open now');expect(button('Move copy to Trash and remove')).toBeUndefined();
});
