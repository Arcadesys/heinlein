import type {LocalCore,RepositorySession} from './localCore';
export interface ProjectResume {path:string;sourceHash:string;sceneId:string|null;anchor:number;head:number;scrollTop:number;readingScrollTop?:number|null}
export interface Project {id:string;name:string;revision:number;kind:'local'|'managed';workspaceId:string|null;resume:ProjectResume|null;unavailable:string|null;github:{owner:string;repository:string;accountId:number;branch:string}|null;writingLocation?:string}
export type ProjectRequest={action:'list'|'lastOpened'|'clearLastOpened'}|{action:'create';name:string}|{action:'settings'|'previewOpen';id:string}|{action:'activate'|'cancel';previewId:string}|{action:'rename';id:string;revision:number;name:string}|{action:'removalCheck';id:string}|{action:'remove';id:string;revision:number;moveToTrash:boolean}|{action:'saveResume';repositoryId:string;projectId:string;revision:number;resume:ProjectResume};
export interface RemovalCheck {current:boolean;warnings:string[];folder:string|null;folderExists:boolean}
export type ProjectResponse=Project[]|Project|RepositorySession|{id:string}|null;
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
export function createProjectLibrary(core:LocalCore,hooks:{current():RepositorySession|null;switchProject(id:string):Promise<boolean>;openLocal():Promise<boolean>;createLocal?(name:string):Promise<boolean>;openGitHub():void;newDraft():Promise<void>;drafts():Promise<void>;metadata(project:Project):void;focusWriting():void}){
 const element=el('dialog');element.className='project-library github-panel';element.setAttribute('aria-labelledby','project-library-title');
 let generation=0,busy=false,opener:HTMLElement|null=null,nextFocus:HTMLElement|null=null;
 const title=el('h2','Projects');title.id='project-library-title';title.tabIndex=-1;
 const status=el('p');status.setAttribute('role','status');const body=el('section');
 function controls(){element.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,input').forEach(b=>b.disabled=busy);element.setAttribute('aria-busy',String(busy));status.setAttribute('aria-busy',String(busy&&!!status.textContent));}
 async function act(run:()=>Promise<void>){if(busy)return;busy=true;controls();try{await run();}catch(e){status.textContent=String(e);}finally{busy=false;controls();if(element.open&&nextFocus?.isConnected)nextFocus.focus();nextFocus=null;}}
 function button(text:string,run:()=>Promise<void>){const b=el('button',text);b.type='button';b.onclick=()=>void act(run);return b;}
 function close(writing=false){generation++;element.close();if(writing)hooks.focusWriting();else opener?.focus();}
 async function request<T>(r:ProjectRequest){if(!core.projectRequest)throw Error('The project library is unavailable in this host.');return await core.projectRequest(r) as T;}
 const div=(cls:string,...kids:Node[])=>{const n=el('div');n.className=cls;n.append(...kids);return n;};
 const para=(text:string,cls='')=>{const n=el('p',text);if(cls)n.className=cls;return n;};
 const origin=(p:Project)=>p.kind==='local'?'Local folder':'Heinlein-managed GitHub copy';
 async function library(){const view=generation;title.textContent='Projects';status.textContent='';const projects=await request<Project[]>({action:'list'});if(!element.open||view!==generation)return;
  const active=projects.find(p=>p.id===hooks.current()?.projectId);if(active)hooks.metadata(active);
  body.replaceChildren(para('Choose the writing you want to return to. Project changes stay on this Mac until you explicitly send them.','project-intro'));
  const addTitle=el('h3','Add a project');addTitle.className='project-section-title';
  const actions=div('project-actions',...(hooks.createLocal?[button('New project…',async()=>newProject())]:[]),button('Open existing project…',async()=>{if(await hooks.openLocal())close(true);}),button('Bring in from GitHub…',async()=>{close();hooks.openGitHub();}));actions.setAttribute('role','group');actions.setAttribute('aria-label','Add a project');actions.firstElementChild?.classList.add('project-primary');body.append(addTitle,actions);
  const listTitle=el('h3','Recently opened');listTitle.id='project-list-title';listTitle.className='project-section-title';body.append(listTitle,para('Projects opened here, newest first.','project-help'));
  if(!projects.length)body.append(para('No recently opened projects here yet. Create a new project, open an existing folder, or bring in a GitHub project. You can also keep writing in standalone drafts.','project-empty'));
  else{const list=el('ul');list.className='project-list';list.setAttribute('aria-labelledby','project-list-title');
   for(const p of projects){const duplicate=projects.filter(other=>other.name===p.name).length>1;const copyLabel=p.kind==='local'?'Local folder':'GitHub copy';const current=p.id===hooks.current()?.projectId;const row=el('li');row.className='project-row';if(current)row.setAttribute('aria-current','true');if(p.unavailable)row.dataset.unavailable='true';
    const name=el('h4',p.name);name.className='project-name';const heading=div('project-row-heading',name);if(current)heading.append(para('Current project','project-current-label'));
    const where=para('','project-origin');where.append(el('span',origin(p)));if(p.github){const repo=el('span',`${p.github.owner}/${p.github.repository}`);repo.className='project-repository';where.append(repo);}const meta=div('project-row-meta',where);
    if(duplicate)meta.append(para('Separate writing copy. Edits in this project do not automatically appear in the other project with this name.','project-copy-warning'));
    if(p.resume)meta.append(para(`Last document: ${p.resume.path}`,'project-resume'));
    if(p.unavailable)meta.append(para(`Unavailable: ${p.unavailable}. Your other projects and drafts are unchanged.`,'project-unavailable'));
    const open=button(`Open ${p.name}${duplicate?` · ${copyLabel}`:''}`,async()=>{if(await hooks.switchProject(p.id))close(true);else status.textContent='Project not changed. Your current writing is still here; resolve the save or recovery message before switching.';});open.classList.add('project-open');
    const config=button(`Manage ${p.name}${duplicate?` · ${copyLabel}`:''}`,()=>settings(p.id));config.classList.add('project-settings-link');
    const remove=button(`Remove ${p.name}${duplicate?` · ${copyLabel}`:''}…`,()=>removal(p.id));remove.classList.add('project-remove-link');
    row.append(div('project-row-info',heading,meta),div('project-row-actions',open,config,remove));list.append(row);
   }body.append(list);}
  const draftsTitle=el('h3','Standalone drafts');draftsTitle.className='project-section-title';
  const drafts=el('section');drafts.className='project-drafts';drafts.setAttribute('aria-label','Standalone drafts');drafts.append(draftsTitle,para('Start immediately without a project. Choose a destination later.'),div('project-actions',button('New standalone draft',async()=>{await hooks.newDraft();close(true);}),button('Find standalone drafts',async()=>{close();await hooks.drafts();})));
  const refresh=button('Refresh projects',library);refresh.classList.add('project-quiet');body.append(drafts,div('project-footer',refresh));title.focus();
 }
 function newProject(){
  title.textContent='New project';status.textContent='';
  const label=el('label','Project name'),input=el('input');input.type='text';input.maxLength=120;input.autocomplete='off';input.id='new-project-name';label.htmlFor=input.id;label.append(input);
  const help=para('Choose where to keep your writing. Heinlein creates a new folder with this name on your Mac.','project-help');help.id='new-project-help';input.setAttribute('aria-describedby',help.id);
  const create=button('Choose location and create project…',async()=>{
   nextFocus=input;const name=input.value.trim();if(!name||name==='.'||name==='..'||name.startsWith('.')||/[\\/:\x00-\x1f\x7f]/.test(name)){status.textContent='Enter a project name without slashes, colons, control characters or a leading dot.';input.focus();return;}
   if(await hooks.createLocal!(name))close(true);else{status.textContent='Project creation canceled or not completed. Choose a location to try again.';input.focus();}
  });create.classList.add('project-primary');
  const form=el('form');form.className='project-create-form';form.onsubmit=e=>{e.preventDefault();create.click();};form.append(label,help,para('Your project opens with an empty First scene, ready to write.','project-help'),div('project-actions',create,button('Back to projects',library)));body.replaceChildren(para('Start a new writing project.','project-intro'),form);input.focus();
 }
 function group(heading:string,...kids:Node[]){const s=el('section');s.className='project-settings-group';if(heading)s.append(el('h3',heading));s.append(...kids);return s;}
 async function settings(id:string){const view=generation;const p=await request<Project>({action:'settings',id});if(!element.open||view!==generation)return;hooks.metadata(p);title.textContent=`Manage — ${p.name}`;body.replaceChildren();
  const back=button('← All projects',library);back.classList.add('project-quiet');body.append(div('project-settings-nav',back));
  if(p.unavailable)body.append(para(`Unavailable: ${p.unavailable}. Open another folder from Projects to create a separate entry. Original recovery data is retained; no location is silently replaced.`,'project-unavailable'));
  const label=el('label','Project name'),input=el('input');input.type='text';input.value=p.name;input.maxLength=240;label.append(input);
  const save=button('Save project name',async()=>{const next=await request<Project>({action:'rename',id:p.id,revision:p.revision,name:input.value});hooks.metadata(next);status.textContent='Project name saved. Writing location unchanged.';await settings(p.id);});
  body.append(group('',label,para('Renaming changes this label only. It does not move files or rename a GitHub repository.','project-help'),save));
  const location=el('details');location.className='project-location';location.append(el('summary','Show writing location'),para(p.writingLocation??'Location unavailable','project-path'));
  body.append(group('Writing location',para(origin(p),'project-origin'),location));
  body.append(p.github?group('GitHub',para(`${p.github.owner}/${p.github.repository}`,'project-repository'),para(`Bound GitHub account ID: ${p.github.accountId}. Working branch: ${p.github.branch}.`),para('This binding belongs to this project. Opening it for local writing does not sign in, switch accounts or send changes. Use GitHub actions for explicit account or branch changes.','project-help'))
   :group('GitHub',para('Not connected. An ordinary .git folder does not enable managed GitHub actions. Open a separate managed GitHub project to use Send; files are never copied there automatically.')));
  body.append(group('When I return',para(p.resume?`Return to ${p.resume.path} when its saved source still matches. Changed or missing documents open the overview instead.`:'The last saved source document and position will be remembered when you leave.')));
  const removeLink=button('Remove this project…',()=>removal(p.id));removeLink.classList.add('project-remove-link');
  body.append(group('Remove project',para('Take this project off the list. Nothing on GitHub is deleted.','project-help'),removeLink));
  body.append(para('Writing goals use the existing writing controls. Appearance and account connections remain global. Publishing and draft placement are separate explicit copies.','project-help project-settings-note'));title.focus();
 }
 async function removal(id:string){const view=generation;const p=await request<Project&{removal:RemovalCheck}>({action:'removalCheck',id});if(!element.open||view!==generation)return;const check=p.removal;
  title.textContent=`Remove ${p.name}?`;body.replaceChildren();
  const back=button('← All projects',library);back.classList.add('project-quiet');body.append(div('project-settings-nav',back));
  const repo=p.github?`${p.github.owner}/${p.github.repository}`:'';
  if(check.current){body.append(para('This project is open now. Open another project or a standalone draft first, then remove this one.','project-remove-warning'),div('project-actions',button('Back to projects',library)));title.focus();return;}
  body.append(para(p.kind==='managed'
   ?`Removing takes this project off your list and moves Heinlein's copy on this Mac to the Trash. The GitHub repository ${repo} is not deleted. You can bring it in from GitHub again at any time.`
   :'Removing takes this project off your list. You can also move its folder to the Trash, and put it back from the Trash in Finder if you change your mind. Nothing on GitHub is deleted.','project-intro'));
  if(check.folder)body.append(group('Folder',para(check.folderExists?check.folder:`${check.folder} (already missing)`,'project-path')));
  const safety=el('section');safety.className='project-settings-group project-remove-safety';safety.setAttribute('aria-label','Safety check');
  if(check.warnings.length){safety.dataset.state='warning';safety.append(el('h3','⚠ Check before removing'));const list=el('ul');list.className='project-remove-warnings';for(const w of check.warnings)list.append(el('li',w));safety.append(list,para(p.kind==='managed'?'To keep these changes, open the project and send them to GitHub first.':'To keep these changes, commit and push them to GitHub first, or keep the folder.','project-help'));}
  else{safety.dataset.state='safe';safety.append(el('h3','✓ No unsent changes found'),para(p.kind==='managed'?'Everything in this copy has been sent to GitHub, as far as this Mac knows.':check.folderExists?'Everything in this folder has been pushed to GitHub, as far as this Mac knows.':'The folder is already gone, so only the list entry will be removed.','project-help'));}
  safety.append(para('Checked on this Mac. Heinlein did not contact GitHub.','project-help'));body.append(safety);
  const risky=check.warnings.length>0;const done=async(trash:boolean)=>{await request({action:'remove',id:p.id,revision:p.revision,moveToTrash:trash});await library();status.textContent=trash?`Removed ${p.name}. Its folder is in the Trash.`:`Removed ${p.name} from the list. Its folder was not changed.`;};
  const actions=div('project-actions');actions.setAttribute('role','group');actions.setAttribute('aria-label','Remove project');
  if(p.kind==='managed'||check.folderExists){const go=button(`${risky?'Remove anyway: ':''}${p.kind==='managed'?'Move copy to Trash and remove':'Move folder to Trash and remove'}`,()=>done(true));go.classList.add('project-danger');actions.append(go);}
  if(p.kind==='local'){const keep=button(check.folderExists?'Remove from list only (keep folder)':'Remove from list',()=>done(false));if(!check.folderExists)keep.classList.add('project-danger');actions.append(keep);}
  actions.append(button('Cancel',library));body.append(actions);title.focus();
 }
 function shell(){const back=button('Back to writing',async()=>close(true));back.classList.add('project-back');element.replaceChildren(div('project-library-header',title,back),status,body);status.className='project-status';status.textContent='';}
 element.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
 return{element,supported:!!core.projectRequest,/** Newest first. Books that cannot be opened stay in Projects, where the reason is told. */async books(){return (await request<Project[]>({action:'list'})).filter(p=>!p.unavailable);},async open(){opener=document.activeElement as HTMLElement;generation++;shell();element.showModal();await act(library);},async create(){opener=document.activeElement as HTMLElement;generation++;shell();element.showModal();newProject();},async settings(id:string){opener=document.activeElement as HTMLElement;generation++;shell();element.showModal();await act(()=>settings(id));},destroy(){generation++;element.remove();}};
}
