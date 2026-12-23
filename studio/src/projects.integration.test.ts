// @vitest-environment jsdom
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {EditorView} from '@codemirror/view';
import {mountStudio} from './studio';
import type {RepositorySession} from './localCore';
import {syntheticProjects} from '../tests/projectBridge';
const apps:ReturnType<typeof mountStudio>[]=[];
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setTimeout(r,0));};
beforeEach(()=>{Range.prototype.getClientRects=()=>[] as unknown as DOMRectList;Range.prototype.getBoundingClientRect=()=>new DOMRect();HTMLElement.prototype.scrollIntoView=vi.fn();HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'));};document.body.replaceChildren(document.createElement('div'));});
afterEach(()=>{apps.splice(0).forEach(a=>a.destroy());vi.useRealTimers();});
function start(f=syntheticProjects()){const root=document.body.firstElementChild as HTMLElement;const app=mountStudio(root,f.core);apps.push(app);return{f,root,app};}
function button(text:string,scope:ParentNode=document){const b=[...scope.querySelectorAll('button')].find(b=>b.textContent===text);if(!b)throw Error(`Missing ${text}`);return b;}
async function library(){document.querySelector<HTMLButtonElement>('.project-switcher')!.click();await tick();}
async function open(name:string){await library();button(`Open ${name}`,document.querySelector('.project-library')!).click();await tick();}
/** Open the drawer on the project tree (the drawer has no tabs). */
function showLibrary(){const toggle=document.querySelector<HTMLButtonElement>('.navigation-toggle')!;if(toggle.getAttribute('aria-expanded')!=='true')toggle.click();const back=document.querySelector<HTMLElement>('.files.nav-view:not([hidden]) .nav-back');back?.click();}
/** Open a row's ⋯ menu and return one of its buttons. */
function rowAction(row:string,action:string){const menu=document.querySelector<HTMLElement>(`summary[aria-label="Actions for ${row}"]`)!.parentElement as HTMLDetailsElement;menu.open=true;menu.dispatchEvent(new Event('toggle'));return button(action,document.querySelector(`.row-menu-items[aria-label="Actions for ${row}"]`)!);}
const sourceView=()=>document.querySelector<HTMLElement>('.files.nav-view')!,projectView=()=>document.querySelector<HTMLElement>('.manuscript.nav-view')!;
function view(){return EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;}
it.each([null,'Novel A'])('opens the GitHub repository chooser directly from More actions with project %s',async(name)=>{
 const f=syntheticProjects(),request=f.core.githubRequest!;
 const account={id:9,login:'writer'};
 const github=vi.fn(async(r:Parameters<typeof request>[0])=>{
  if(r.action==='chooserStatus')return {auth:{configured:true,account,confirmed:true,pending:null,message:'Connected'},error:null,workspaces:[],repositories:{id:'repository-list',account,repositories:[{id:42,owner:'writer',name:'novel',private:true,defaultBranch:'main',installationId:7}],unavailable:0},app:{id:1,clientId:'synthetic',owner:'writer',slug:'heinlein',installUrl:'https://github.com/apps/heinlein'}};
  if(r.action==='status')return {auth:{configured:true,account,confirmed:true,pending:null,message:'Connected'},error:null,workspaces:[],app:{id:1,clientId:'synthetic',owner:'writer',slug:'heinlein',installUrl:'https://github.com/apps/heinlein'}};
  if(r.action==='repositories')return {id:'repository-list',account,repositories:[{id:42,owner:'writer',name:'novel',private:true,defaultBranch:'main',installationId:7}],unavailable:0};
  return request(r);
 });f.core.githubRequest=github;
 start(f);await tick();if(name)await open(name);
 const before=JSON.stringify(f.documents);
 button('More').click();
 const menu=document.querySelector<HTMLDialogElement>('.workspace-actions-dialog')!;
 expect(menu.open).toBe(true);
 button('Open GitHub project…',menu).click();
 await vi.waitFor(()=>expect(document.querySelector('.github-panel')?.textContent).toContain('Preview writer/novel…'));
 expect(document.querySelector('.workspace-actions-dialog')).toBeNull();
 expect(document.querySelector<HTMLDialogElement>('.github-panel')!.open).toBe(true);
 expect(github.mock.calls.filter(([r])=>r.action==='chooserStatus')).toHaveLength(1);
 expect(github.mock.calls.some(([r])=>r.action==='repositories')).toBe(false);
 expect(github.mock.calls.some(([r])=>r.action==='confirmOpen')).toBe(false);
 expect(JSON.stringify(f.documents)).toBe(before);expect(f.externalCalls).toEqual([]);
});
it.each([undefined,{open:true,active:'manuscript'},{open:false,active:'manuscript'}])('lands a manifest-free project on visible source files despite saved navigation %j',async(saved)=>{
 localStorage.removeItem('heinlein-studio-navigation-v1');
 if(saved)localStorage.setItem('heinlein-studio-navigation-v1',JSON.stringify(saved));
 const {f}=start();await tick();const before=structuredClone(f.documents);
 await open('Novel B');
 expect(sourceView().hidden).toBe(false);
 expect(document.querySelector<HTMLElement>('.navigation-drawer')?.hidden).toBe(false);
 expect(document.querySelector('.files')?.textContent).toContain('Browse writing files to edit or review. No manuscript setup is required.');
 const file=document.querySelector<HTMLButtonElement>('[aria-label="Open file scene.md"]');expect(file).not.toBeNull();
 file!.click();await tick();expect([...document.querySelectorAll('.badge')].map(b=>b.textContent)).toContain('Source file · Editable Markdown');
 expect(document.querySelector('.page .eyebrow')?.textContent).toBe('Source file');
 expect(document.querySelector('.pill-scene')?.getAttribute('aria-label')).toBe('Source file: scene.md');
 expect(f.documents).toEqual(before);expect(f.draftingCalls).toEqual([]);expect(f.externalCalls).toEqual([]);
 view().dispatch({selection:{anchor:4}});await open('Novel A');await open('Novel B');
 expect(view().state.selection.main.anchor).toBe(4);expect(document.querySelector('.page-title')?.textContent).toBe('scene');expect(view().hasFocus).toBe(true);
 expect(sourceView().hidden).toBe(false);
 expect(f.documents).toEqual(before);localStorage.removeItem('heinlein-studio-navigation-v1');
});

it.each(['manuscript','recovery','load-error','discovery-warning','legacy'] as const)('does not infer metadata absence from %s state',async(kind)=>{
 localStorage.setItem('heinlein-studio-navigation-v1',JSON.stringify({open:false,active:'manuscript'}));
 const f=syntheticProjects(),load=f.core.loadDrafting!,request=f.core.projectRequest!;
 f.core.loadDrafting=async id=>{if(kind==='load-error')throw Error('Malformed manuscript');const state=await load(id);return {...state,revision:kind==='manuscript'?'manifest-revision':null,recoveryRequired:kind==='recovery'};};
 if(kind==='discovery-warning'||kind==='legacy')f.core.projectRequest=async r=>{const value=await request(r);return r.action==='activate'?{...(value as RepositorySession),manifests:kind==='legacy'?['scene-manifest.json']:[],warning:kind==='discovery-warning'?'Discovery incomplete':null}:value;};
 const {root}=start(f);await tick();await open('Novel B');
 expect(projectView().hidden).toBe(false);
 expect(root.querySelector<HTMLElement>('.navigation-drawer')?.hidden).toBe(true);
 expect(root.querySelector<HTMLElement>('.source-file-guide')?.hidden).toBe(true);
 expect(f.externalCalls).toEqual([]);expect(f.draftingCalls).toEqual([]);localStorage.removeItem('heinlein-studio-navigation-v1');
});
it('starts an immediately editable standalone draft and lists one local/managed inventory without remote calls',async()=>{const {f}=start();await tick();expect(document.querySelector('.standalone-editor')).not.toBeNull();await library();expect(document.querySelector('.project-library')!.textContent).toContain('Novel A');expect(document.querySelector('.project-library')!.textContent).toContain('Novel C');expect(f.externalCalls).toEqual([]);});
it('switches local to managed and back, saving exact Unicode/newlines and resuming position',async()=>{
 const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');const original=f.documents['local-a']['scene.md'];const v=view();v.dispatch({changes:{from:v.state.doc.length,insert:' More — 🦊'},selection:{anchor:4}});
 await open('Novel B');expect(f.documents['local-a']['scene.md']).toBe(original+' More — 🦊');await app.showDocument('scene.md');
 await open('Novel A');expect(document.querySelector('.cm-content')?.textContent).toContain('More — 🦊');expect(view().state.selection.main.anchor).toBe(4);expect(f.externalCalls).toEqual([]);
 expect(f.githubCalls.every(a=>a==='localProjects'||a==='localProject')).toBe(true);
});
it('a failed save refuses switching and keeps buffered writing in the editor',async()=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');const before=f.documents['local-a']['scene.md'];const v=view();v.dispatch({changes:{from:v.state.doc.length,insert:' Not lost'}});f.setFailSave(true);await open('Novel B');expect(f.documents['local-a']['scene.md']).toBe(before);expect(view().state.doc.toString()).toContain('Not lost');expect(document.querySelector('.pill-project')?.textContent).toBe('Novel A');expect(f.requests.filter(r=>r.action==='activate')).toHaveLength(1);});
it('an unavailable target preserves current project and acknowledged writing',async()=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');f.setFailTarget('github-a');await open('Novel B');expect(document.querySelector('.pill-project')?.textContent).toBe('Novel A');expect(view().state.doc.toString()).toContain('Exact —');expect(f.externalCalls).toEqual([]);});
it('a mid-transition edit cancels the target before native activation',async()=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');let release!:()=>void;f.holdPreview(r=>release=r);await library();button('Open Novel B',document.querySelector('.project-library')!).click();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));const v=view();v.dispatch({changes:{from:v.state.doc.length,insert:' Late words'}});release();await tick();expect(document.querySelector('.pill-project')?.textContent).toBe('Novel A');expect(view().state.doc.toString()).toContain('Late words');expect(f.requests.filter(r=>r.action==='activate')).toHaveLength(1);expect(f.requests.some(r=>r.action==='cancel')).toBe(true);});
it('restart reopens the same project with validated saved position and durable renamed label',async()=>{let x=start();await tick();await open('Novel A');await x.app.showDocument('scene.md');view().dispatch({selection:{anchor:5}});await open('Essay collection');const seed=x.f.state();x.app.destroy();apps.pop();document.body.replaceChildren(document.createElement('div'));x=start(syntheticProjects(seed));await tick();await open('Novel A');expect(view().state.selection.main.anchor).toBe(5);await library();button('Manage Novel A',document.querySelector('.project-library')!).click();await tick();const input=document.querySelector<HTMLInputElement>('.project-library input')!;input.value='My first novel';button('Save project name',document.querySelector('.project-library')!).click();await tick();expect(x.f.projects.find(p=>p.id==='local-a')!.name).toBe('My first novel');expect(x.f.documents['local-a']['scene.md']).toContain('Exact —');expect(document.querySelector('.pill-project')?.textContent).toBe('My first novel');});
it('different managed account bindings can be opened for local writing without sign-in or fallback',async()=>{const {f,app}=start();await tick();await open('Novel B');await app.showDocument('scene.md');await open('Novel C');await app.showDocument('scene.md');await library();button('Manage Novel C',document.querySelector('.project-library')!).click();await tick();expect(document.querySelector('.project-library')!.textContent).toContain('Bound GitHub account ID: 19');expect(f.externalCalls).toEqual([]);expect(f.projects[2].github!.accountId).toBe(9);});
it('changed resume content opens the overview rather than guessing at a repeated passage',async()=>{const f=syntheticProjects();f.projects[0].resume={path:'scene.md',sourceHash:'old-hash',sceneId:null,anchor:5,head:5,scrollTop:50};start(f);await tick();await open('Novel A');expect(document.querySelector('.markdown-editor')).toBeNull();expect(document.querySelector('.status')?.textContent).toContain('last document changed');});
it('leaving a standalone draft retains its exact local original and separate origin',async()=>{const {f}=start();await tick();const v=view();v.dispatch({changes:{from:0,insert:'Standalone — e\u0301 🦊\n'}});await open('Novel A');expect([...f.draft.records.values()].some(d=>d.text==='Standalone — e\u0301 🦊\n')).toBe(true);await library();button('Find standalone drafts',document.querySelector('.project-library')!).click();await tick();const kept=[...document.querySelectorAll<HTMLButtonElement>('.draft-list-item button')].find(b=>b.textContent?.includes('Standalone —'));expect(kept).toBeDefined();kept!.click();await tick();expect(view().state.doc.toString()).toBe('Standalone — e\u0301 🦊\n');expect(document.querySelector('.pill-project')?.textContent).toContain('Standalone draft');expect(document.querySelector<HTMLButtonElement>('.repository-send')!.hidden).toBe(true);expect(f.externalCalls).toEqual([]);});

it('unknown Send stays with its original workspace through switches and restart without remote replay',async()=>{const f=syntheticProjects();f.setUnknownSend('workspace-a');let x=start(f);await tick();await open('Novel B');await x.app.showDocument('scene.md');await open('Novel A');await open('Novel C');await open('Novel B');const seed=f.state();expect(seed.unknownWorkspaces).toEqual(['workspace-a']);expect(f.externalCalls).toEqual([]);x.app.destroy();apps.pop();document.body.replaceChildren(document.createElement('div'));x=start(syntheticProjects(seed));await tick();await open('Novel B');expect(x.f.state().unknownWorkspaces).toEqual(['workspace-a']);expect(x.f.externalCalls).toEqual([]);expect(x.f.githubCalls.every(a=>a==='localProjects'||a==='localProject')).toBe(true);});
it('creates an empty group and scene while preserving existing writing',async()=>{
 const f=syntheticProjects();f.seedManuscript('local-a');const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');const old=f.documents['local-a']['scene.md'];showLibrary();await tick();
 button('New chapter').click();document.querySelector<HTMLInputElement>('[aria-label="New chapter"] input')!.value='Opening';button('Create chapter').click();await vi.waitFor(()=>expect(f.manuscripts['local-a'].groups).toHaveLength(1));const group=f.manuscripts['local-a'].groups[0];await vi.waitFor(()=>expect(document.querySelector('summary[aria-label="Actions for Opening"]')).not.toBeNull());
 rowAction('Opening','New scene here').click();document.querySelector<HTMLInputElement>('[aria-label="New scene"] input')!.value='Arrival';button('Create scene').click();await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes).toHaveLength(1));const scene=f.manuscripts['local-a'].scenes[0];expect(scene.groupId).toBe(group.id);expect(f.documents['local-a'][scene.path]).toBe('');expect(f.documents['local-a']['scene.md']).toBe(old);expect(f.externalCalls).toEqual([]);
});
it('canceling a new group or sheet keeps the manuscript and writing unchanged',async()=>{
 const f=syntheticProjects();f.seedManuscript('local-a');const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');showLibrary();await tick();const before=JSON.stringify(f.state());for(const name of ['New chapter','New scene']){button(name).focus();button(name).click();button('Cancel').click();expect(document.activeElement?.textContent).toBe(name);}expect(JSON.stringify(f.state())).toBe(before);expect(f.draftingCalls).toEqual([]);expect(f.externalCalls).toEqual([]);
});
it('standalone and uninitialized projects do not create manuscripts implicitly',async()=>{const {f}=start();await tick();showLibrary();await tick();expect(document.querySelector('.manuscript')?.textContent).toContain('standalone draft');await open('Novel A');showLibrary();await tick();button('Open library').click();await tick();expect(document.querySelector('.manuscript')?.textContent).toContain('Set up the library');expect(f.manuscripts['local-a']).toBeUndefined();expect(f.externalCalls).toEqual([]);});
it('a stale library revision refuses a group change without changing source',async()=>{
 const f=syntheticProjects();f.seedManuscript('local-a');const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');showLibrary();await tick();const before=f.documents['local-a']['scene.md'];const original=f.core.previewDraftingChange!;let release!:()=>void;f.core.previewDraftingChange=async(...args)=>{const result=await original(...args);await new Promise<void>(resolve=>release=resolve);return result;};button('New chapter').click();document.querySelector<HTMLInputElement>('[aria-label="New chapter"] input')!.value='Blocked';button('Create chapter').click();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));f.manuscripts['local-a'].revision='external-manifest-revision';release();await tick();expect(f.manuscripts['local-a'].groups).toHaveLength(0);expect(f.documents['local-a']['scene.md']).toBe(before);expect(view().state.doc.toString()).toContain('Exact —');expect(f.externalCalls).toEqual([]);
});
function moveTransfer(){const data=new Map<string,string>();return{clearData:()=>data.clear(),setData:(k:string,v:string)=>data.set(k,v),getData:(k:string)=>data.get(k)??'',get types(){return[...data.keys()];},effectAllowed:'',dropEffect:'',files:[]};}
function moveEvent(node:Element,type:string,data:ReturnType<typeof moveTransfer>){const event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(event,{dataTransfer:{value:data},clientY:{value:0}});node.dispatchEvent(event);}
it('library drag hover and self-drop do not write; a group drop saves once with unchanged source',async()=>{
 const f=syntheticProjects();f.seedMovement();start(f);await tick();await open('Novel A');showLibrary();await tick();const bytes=JSON.stringify(f.documents);const source=()=>document.querySelector<HTMLElement>('[data-scene-id="scene-bridge"] .scene-open')!;const target=()=>document.querySelector<HTMLElement>('[data-group-id="group-ending"]')!;
 let data=moveTransfer();moveEvent(source(),'dragstart',data);moveEvent(target(),'dragover',data);expect(f.draftingCalls).toEqual([]);moveEvent(source(),'drop',data);await tick();expect(f.draftingCalls).toEqual([]);
 data=moveTransfer();moveEvent(source(),'dragstart',data);moveEvent(target(),'drop',data);moveEvent(target(),'drop',data);await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes.find(s=>s.id==='scene-bridge')!.groupId).toBe('group-ending'));expect(f.draftingCalls).toEqual(['preview','apply']);expect(JSON.stringify(f.documents)).toBe(bytes);expect(f.externalCalls).toEqual([]);
});
it('keyboard-equivalent library moves preserve identities, empty groups and source text',async()=>{
 const f=syntheticProjects();f.seedMovement();start(f);await tick();await open('Novel A');showLibrary();await tick();const bytes=JSON.stringify(f.documents);rowAction('Bridge','Move to…').click();const dialog=document.querySelector<HTMLDialogElement>('[aria-label="Move scene"]')!;dialog.querySelector('select')!.value='group-empty';button('Move scene',dialog).click();await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes.find(s=>s.id==='scene-bridge')!.groupId).toBe('group-empty'));expect(f.manuscripts['local-a'].groups.some(g=>g.id==='group-middle')).toBe(true);expect(JSON.stringify(f.documents)).toBe(bytes);expect(f.externalCalls).toEqual([]);
});
it('stale library drag revision refuses a move and preserves unsaved source',async()=>{
 const f=syntheticProjects();f.seedMovement();const {app}=start(f);await tick();await open('Novel A');await app.showDocument('ms/bridge.md');showLibrary();await tick();view().dispatch({changes:{from:0,insert:'Unsaved — 🦊 '}});const source=document.querySelector<HTMLElement>('[data-scene-id="scene-bridge"] .scene-open')!,target=document.querySelector<HTMLElement>('[data-group-id="group-ending"]')!;const data=moveTransfer();moveEvent(source,'dragstart',data);f.manuscripts['local-a'].revision='external-manifest';moveEvent(target,'drop',data);await tick();expect(f.manuscripts['local-a'].scenes.find(s=>s.id==='scene-bridge')!.groupId).toBe('group-middle');expect(view().state.doc.toString()).toContain('Unsaved —');expect(f.externalCalls).toEqual([]);
});
it('group reorder is immediate and retains scene membership and source',async()=>{
 const f=syntheticProjects();f.seedMovement();start(f);await tick();await open('Novel A');showLibrary();await tick();const bytes=JSON.stringify(f.documents),membership=f.manuscripts['local-a'].scenes.map(x=>[x.id,x.groupId]);rowAction('Opening','Move later').click();await vi.waitFor(()=>expect(f.manuscripts['local-a'].library!.filter(x=>x.kind==='group').map(x=>x.id)).toEqual(['group-middle','group-opening','group-empty','group-ending']));expect(f.manuscripts['local-a'].scenes.map(x=>[x.id,x.groupId])).toEqual(membership);expect(JSON.stringify(f.documents)).toBe(bytes);expect(f.externalCalls).toEqual([]);
});
it('organizing while an editor is dirty keeps its unsaved text and source intact',async()=>{
 const f=syntheticProjects();f.seedMovement();const {app}=start(f);await tick();await open('Novel A');await app.showDocument('ms/bridge.md');showLibrary();await tick();const bytes=f.documents['local-a']['ms/bridge.md'];view().dispatch({changes:{from:0,insert:'Unsaved — 🦊 '}});await tick();f.setFailSave(true);const source=document.querySelector<HTMLElement>('[data-scene-id="scene-bridge"] .scene-open')!,target=document.querySelector<HTMLElement>('[data-group-id="group-ending"]')!;const data=moveTransfer();moveEvent(source,'dragstart',data);moveEvent(target,'drop',data);await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes.find(x=>x.id==='scene-bridge')!.groupId).toBe('group-ending'));expect(view().state.doc.toString()).toContain('Unsaved — 🦊');expect(f.documents['local-a']['ms/bridge.md']).toBe(bytes);expect(f.externalCalls).toEqual([]);
});
it.each(['changed','deleted'])('clean externally %s source cannot trap project switching on a stale resume hint',async(kind)=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');const old=view().state.doc.toString();if(kind==='changed')f.documents['local-a']['scene.md']='External — 🦊\r\nnew bytes';else delete f.documents['local-a']['scene.md'];await open('Novel B');expect(document.querySelector('.pill-project')?.textContent).toBe('Novel B');expect(f.requests.filter(r=>r.action==='activate')).toHaveLength(2);expect(f.documents['local-a']['scene.md']).toBe(kind==='changed'?'External — 🦊\r\nnew bytes':undefined);expect(f.externalCalls).toEqual([]);expect(old).toContain('Exact —');});
it('an edit during failed resume metadata persistence still prevents target selection',async()=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');const request=f.core.projectRequest!;let reject!:(e:Error)=>void;f.core.projectRequest=async r=>r.action==='saveResume'?await new Promise((_resolve,no)=>{reject=no;}):request(r);await library();button('Open Novel B',document.querySelector('.project-library')!).click();await vi.waitFor(()=>expect(reject).toBeTypeOf('function'));view().dispatch({changes:{from:view().state.doc.length,insert:' New buffered writing'}});reject(Error('Stale source position'));await tick();expect(document.querySelector('.pill-project')?.textContent).toBe('Novel A');expect(view().state.doc.toString()).toContain('New buffered writing');expect(f.requests.filter(r=>r.action==='activate')).toHaveLength(1);expect(f.externalCalls).toEqual([]);});
it('an unavailable origin root during resume-only capture does not block a healthy target',async()=>{const {f,app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');const bytes=f.documents['local-a']['scene.md'],request=f.core.projectRequest!;f.core.projectRequest=async r=>{if(r.action==='saveResume')throw Error('Original folder is unavailable');return request(r);};await open('Novel B');expect(document.querySelector('.pill-project')?.textContent).toBe('Novel B');expect(f.documents['local-a']['scene.md']).toBe(bytes);expect(f.externalCalls).toEqual([]);});
it('project-bound native close honors an explicit discard without capturing its dirty resume',async()=>{const f=syntheticProjects();let close!:()=>void;f.core.onCloseRequested=async cb=>{close=cb;return()=>{};};const request=vi.fn(async(discard:boolean)=>{expect(discard).toBe(true);});f.core.requestClose=request;const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');const bytes=f.documents['local-a']['scene.md'],calls=f.requests.filter(r=>r.action==='saveResume').length;view().dispatch({changes:{from:view().state.doc.length,insert:' Explicitly discarded — 🦊'}});close();await tick();button('Discard changes').click();await tick();expect(request).toHaveBeenCalledOnce();expect(f.requests.filter(r=>r.action==='saveResume')).toHaveLength(calls);expect(f.documents['local-a']['scene.md']).toBe(bytes);expect(f.externalCalls).toEqual([]);});
it.each(['changed','deleted','unavailable'])('clean project-bound native close tolerates %s resume metadata',async(kind)=>{const f=syntheticProjects();let close!:()=>void;f.core.onCloseRequested=async cb=>{close=cb;return()=>{};};const request=vi.fn(async()=>{});f.core.requestClose=request;const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');if(kind==='changed')f.documents['local-a']['scene.md']='External new source';else if(kind==='deleted')delete f.documents['local-a']['scene.md'];else{const call=f.core.projectRequest!;f.core.projectRequest=async r=>{if(r.action==='saveResume')throw Error('Origin unavailable');return call(r);};}close();await tick();expect(request).toHaveBeenCalledWith(true);expect(f.externalCalls).toEqual([]);});
it('project-bound close refuses a new edit while resume capture is pending',async()=>{const f=syntheticProjects();let close!:()=>void;f.core.onCloseRequested=async cb=>{close=cb;return()=>{};};const request=vi.fn(async()=>{});f.core.requestClose=request;const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');const call=f.core.projectRequest!;let reject!:(e:Error)=>void;f.core.projectRequest=async r=>r.action==='saveResume'?await new Promise((_yes,no)=>{reject=no;}):call(r);close();await vi.waitFor(()=>expect(reject).toBeTypeOf('function'));view().dispatch({changes:{from:view().state.doc.length,insert:' Never discard this late edit'}});reject(Error('Stale position'));await tick();expect(request).not.toHaveBeenCalled();expect(view().state.doc.toString()).toContain('Never discard this late edit');expect(f.externalCalls).toEqual([]);});
it('foreground Send and its background local refreshes never overlap the native operation lock',async()=>{const f=syntheticProjects();const original=f.core.githubRequest!;let busy=false;const overlaps:string[]=[],calls:string[]=[];const repo={id:42,owner:'example',name:'novel-b',private:true,defaultBranch:'main',installationId:7};const workspace={id:'workspace-a',repo,accountId:9,authBinding:'opaque',baseOid:'base',headOid:'local',remoteOid:null,branch:'story/novel-b',pr:null};f.core.githubRequest=async r=>{calls.push(r.action);if(busy){overlaps.push(r.action);throw Error('Another GitHub operation is running');}busy=true;try{await new Promise(resolve=>setTimeout(resolve,10));if(r.action==='status')return{auth:{configured:true,account:{id:9,login:'writer'},confirmed:true,pending:null,message:'Connected'},error:null,workspaces:[],app:{id:5412628,clientId:'public',owner:'Arcadesys',slug:'heinlein-studio',installUrl:'https://github.com/apps/heinlein-studio'}};if(r.action==='workspace')return{workspace,changes:[],receipts:[]};if(r.action==='previewSend')return{id:'send-preview',workspaceId:'workspace-a',head:'local',files:[],selectedFiles:[],existingVersions:[{head:'local',files:[{path:'scene.md',kind:'edit',beforeHash:'old',afterHash:'new'}]}],createsVersion:false,canSend:true,identity:r.identity,message:r.message,kind:'push',repository:repo,account:{id:9,login:'writer'},branch:workspace.branch,base:'main',commits:['local'],title:'',body:'',warning:'Synthetic preview only'};return await original(r);}finally{busy=false;}};start(f);await tick();await open('Novel B');document.querySelector<HTMLButtonElement>('.repository-send')!.click();await vi.waitFor(()=>expect(document.querySelector('.github-panel')?.textContent).toContain('Earlier changes will also be sent'));await vi.waitFor(()=>expect(busy).toBe(false));expect(overlaps).toEqual([]);expect(calls).toContain('localProject');expect(calls).toContain('localProjects');expect(calls).toContain('previewSend');expect(calls).not.toContain('confirm');expect(f.externalCalls).toEqual([]);});
it('dropping a scene on the tree footer moves it out of its group without rewriting text',async()=>{
 const f=syntheticProjects();f.seedMovement();start(f);await tick();await open('Novel A');showLibrary();await tick();const bytes=JSON.stringify(f.documents);const source=document.querySelector<HTMLElement>('[data-scene-id="scene-bridge"] .scene-open')!;const data=moveTransfer();moveEvent(source,'dragstart',data);moveEvent(document.querySelector('.tree-footer')!,'drop',data);await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes.find(s=>s.id==='scene-bridge')!.groupId).toBeNull());expect(JSON.stringify(f.documents)).toBe(bytes);expect(f.externalCalls).toEqual([]);
});
it('library drag moves an open sheet into an empty group without changing the editor',async()=>{
 const f=syntheticProjects();f.seedMovement();const {app}=start(f);await tick();await open('Novel A');await app.showDocument('ms/bridge.md');showLibrary();await tick();const text=view().state.doc.toString(),bytes=JSON.stringify(f.documents);const source=document.querySelector<HTMLElement>('[data-scene-id="scene-bridge"] .scene-open')!,target=document.querySelector<HTMLElement>('[data-group-id="group-empty"]')!;const data=moveTransfer();moveEvent(source,'dragstart',data);moveEvent(target,'drop',data);await vi.waitFor(()=>expect(f.manuscripts['local-a'].scenes.find(s=>s.id==='scene-bridge')!.groupId).toBe('group-empty'));expect(view().state.doc.toString()).toBe(text);expect(JSON.stringify(f.documents)).toBe(bytes);expect(f.externalCalls).toEqual([]);
});

it('moves the project picker from the header into More once a scene is open',async()=>{
 const original=window.matchMedia;
 window.matchMedia=vi.fn(query=>({matches:query==='(max-width:480px)',media:query,onchange:null,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){},dispatchEvent(){return true;}}));
 try{
  const {app}=start();await tick();await open('Novel A');await app.showDocument('scene.md');
  const picker=document.querySelector<HTMLButtonElement>('.project-switcher')!;
  expect(picker.closest('.more-group')?.querySelector('h3')?.textContent).toBe('This book');
  expect(document.querySelector('.pill-title')?.textContent).toBeTruthy();
  document.querySelector<HTMLButtonElement>('[aria-label="More actions"]')!.click();expect(picker.closest('[hidden]')).toBeNull();picker.click();await tick();expect(document.querySelector<HTMLDialogElement>('.project-library')!.open).toBe(true);
 }finally{window.matchMedia=original;}
});

it('refuses project creation when current writing cannot be saved',async()=>{
 const f=syntheticProjects(),create=vi.fn(f.core.createLocalProject!);f.core.createLocalProject=create;const {app}=start(f);await tick();await open('Novel A');await app.showDocument('scene.md');const before=f.documents['local-a']['scene.md'];view().dispatch({changes:{from:0,insert:'Unsaved — '}});f.setFailSave(true);
 await library();button('New project…',document.querySelector('.project-library')!).click();await tick();document.querySelector<HTMLInputElement>('#new-project-name')!.value='New novel';button('Choose location and create project…').click();await tick();expect(create).not.toHaveBeenCalled();expect(view().state.doc.toString()).toContain('Unsaved — ');expect(f.documents['local-a']['scene.md']).toBe(before);
});
it('shows native creation errors inside the project form and preserves the entered name',async()=>{
 const f=syntheticProjects();f.core.createLocalProject=vi.fn(async()=>{throw Error('A folder with this name already exists.');});start(f);await tick();await library();button('New project…',document.querySelector('.project-library')!).click();await tick();document.querySelector<HTMLInputElement>('#new-project-name')!.value='Existing novel';button('Choose location and create project…').click();await tick();expect(document.querySelector('.project-status')?.textContent).toContain('already exists');expect(document.querySelector<HTMLInputElement>('#new-project-name')!.value).toBe('Existing novel');expect(document.querySelector<HTMLDialogElement>('.project-library')!.open).toBe(true);
});

it('opens a created project directly into its empty first scene and saves typed writing there',async()=>{
 const {f}=start();await tick();await library();button('New project…',document.querySelector('.project-library')!).click();await tick();document.querySelector<HTMLInputElement>('#new-project-name')!.value='Ready project';button('Choose location and create project…').click();await tick();
 const p=f.projects.find(p=>p.name==='Ready project')!;expect(p).toBeTruthy();expect(document.querySelector<HTMLDialogElement>('.project-library')!.open).toBe(false);expect(view().state.doc.toString()).toBe('');expect(view().hasFocus).toBe(true);view().dispatch({changes:{from:0,insert:'Ready to write — 🦊'}});await open('Novel A');expect(f.documents[p.id]['ms/first-scene.md']).toBe('Ready to write — 🦊');await open('Ready project');expect(view().state.doc.toString()).toBe('Ready to write — 🦊');expect(f.externalCalls).toEqual([]);
});
it('offers a visible writing setup action when reopening an empty folder',async()=>{
 const f=syntheticProjects();f.documents['local-a']={};start(f);await tick();await open('Novel A');const before=structuredClone(f.documents);const startWriting=button('Start writing…',sourceView());expect(startWriting.hidden).toBe(false);startWriting.click();await tick();expect(document.querySelector('dialog[open]')?.textContent).toContain('Manuscript title');expect(f.documents).toEqual(before);expect(f.draftingCalls).toEqual([]);
});

it('reserves one picker while saving a position and releases it on cancellation', async () => {
  const {f, app} = start();
  await tick();
  await open('Novel A');
  await app.showDocument('scene.md');
  const writer = view();
  writer.dispatch({selection: {anchor: 4, head: 8}});
  const original = f.documents['local-a']['scene.md'];
  const request = f.core.projectRequest!;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let captures = 0;
  f.core.projectRequest = async message => {
    if (message.action === 'saveResume') {
      captures++;
      await gate;
    }
    return request(message);
  };
  const first = vi.fn(async () => null);
  const second = vi.fn(async () => null);
  const pending = app.selectRepository(first);
  await vi.waitFor(() => expect(captures).toBe(1));
  const overlap = app.selectRepository(second);
  release();
  await Promise.all([pending, overlap]);
  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
  expect(captures).toBe(1);
  expect(view()).toBe(writer);
  expect(view().state.selection.main).toMatchObject({anchor: 4, head: 8});
  expect(f.documents['local-a']['scene.md']).toBe(original);
  await app.selectRepository(second);
  expect(second).toHaveBeenCalledOnce();
});
