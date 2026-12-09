import type {LocalCore} from './localCore';
import {flushPreferences,preferenceStorage,type PreferenceStorage} from './preferences';
export interface UpdateStatus {state:string;commit?:string|null;tree?:string|null;availableCommit?:string|null;availableTree?:string|null;generation?:number|null;step?:string|null;channel?:string|null;currentVersion?:string|null;availableVersion?:string|null;updateChannel?:string|null;availableTag?:string|null}
export type UpdateChannel='stable'|'canary';
export type UpdateAction='status'|'check'|'schedule'|'openRelease'|'installRelease'|'restartToInstall';
/** Read natively before every release check, so the choice also governs the check at launch. */
export const UPDATE_CHANNEL_KEY='heinlein-studio-updates-v1';
export function readUpdateChannel(storage:Pick<PreferenceStorage,'getItem'>):UpdateChannel{
  try{return JSON.parse(storage.getItem(UPDATE_CHANNEL_KEY)??'null')?.channel==='canary'?'canary':'stable';}catch{return 'stable';}
}
const messages:Record<string,string>={
  'release-not-checked':'No release check yet. Checks contact the public Heinlein release page without using your GitHub account.',
  'release-current':'No newer published Heinlein Studio release is available. Local builds can be newer than published downloads.',
  'release-available':'A new version of Heinlein Studio is ready. Choose Download and install. Your writing stays where it is.',
  'release-install-ready':'The update is downloaded and checked. Choose Restart to update. Heinlein saves, closes, puts the new version in place, and opens again.',
  'release-install-failed':'The update could not be installed. Nothing was changed. Try again, or use the download page.',
  'release-check-failed':'The release check failed. Keep writing offline and try Check for updates again later.',
  unavailable:'Updates are available in the managed macOS app. Local writing remains available.',
  'not-checked':'No update check yet. Checks contact only the Heinlein main-source repository.',
  current:'This app is current on the main-source channel.',
  available:'A newer main-source build is available.',
  scheduled:'Update requested for the next launch. Your running app has not been replaced.',
  running:'Heinlein is already running. Finish writing before opening it again to update.',
  'startup-uncertain':'The app may still be starting. Nothing will be replaced or stopped while it may be running.',
  'rolled-back':'The previous valid app was restored. Your writing and saved accounts were not rolled back.',
  'fetch-failed':'The update source could not be checked. You can keep writing offline and explicitly check again later.',
  'build-recovery-required':'Interrupted or in-use builds have reached the safety limit. Keep writing. Wait for an active build to finish, or arrange supervised updater-cache maintenance; retained app rollback bundles are unchanged.',
  'build-failed':'The new app could not be built. The previous app remains available.',
  'sign-failed':'The new app could not be signed. The previous app remains available.',
  'signature-failed':'App integrity verification failed. Keep the previous app and resolve the installation before updating.',
  busy:'Another launch or update check is in progress. Wait, then check again.',
};
const installFailures:Record<string,string>={
  'download-failed':'The update could not download. Check your internet connection and try again. Nothing was changed.',
  'verification-failed':'The download did not pass its safety check, so Heinlein threw it away. Nothing was changed. Try again later, or use the download page.',
  'location-locked':'Heinlein cannot replace itself in the folder it is in. Use the download page, then drag the new app into Applications.',
  'move-to-applications':'Move Heinlein Studio into your Applications folder, open it from there, then try again.',
};
export function createUpdatePanel(core:LocalCore,options:{quit:()=>Promise<void>;storage?:()=>PreferenceStorage;flush?:()=>Promise<void>}){
  const storage=options.storage??preferenceStorage,flush=options.flush??flushPreferences;
  const element=document.createElement('dialog');element.className='update-panel';element.setAttribute('aria-labelledby','update-panel-title');
  const heading=document.createElement('h2');heading.id='update-panel-title';heading.textContent='Heinlein updates';heading.tabIndex=-1;
  const status=document.createElement('p');status.setAttribute('role','status');
  status.setAttribute('aria-atomic','true');
  const controls=document.createElement('div');
  const notice=document.createElement('div');notice.className='update-notice';notice.hidden=true;notice.setAttribute('role','status');notice.setAttribute('aria-atomic','true');
  const announcement=document.createElement('span');
  const noticeButton=document.createElement('button');noticeButton.type='button';noticeButton.append(announcement);notice.append(noticeButton);
  let latest:UpdateStatus|null=null,destroyed=false,timer:ReturnType<typeof setTimeout>|undefined,interval:ReturnType<typeof setInterval>|undefined;
  function announce(value:UpdateStatus){
    if(destroyed)return;latest=value;
    const label=value.state==='release-install-ready'?'Update ready. Restart…':value.state==='available'||value.state==='release-available'?'Update available…':value.state==='scheduled'?'Update scheduled…':/failed|rolled-back|recovery-required/.test(value.state)?'Update needs attention…':'';
    notice.hidden=!label;announcement.textContent=label;
  }
  noticeButton.onclick=()=>{void open()};
  const channelChoice=document.createElement('fieldset');channelChoice.className='update-channel';channelChoice.hidden=true;
  const channelLegend=document.createElement('legend');channelLegend.textContent='Update channel';channelChoice.append(channelLegend);
  const channelInputs=new Map<UpdateChannel,HTMLInputElement>();
  for(const [value,title,hint] of [
    ['stable','Stable (recommended)','Tested releases. You hear about an update when a new version is published.'],
    ['canary','Canary','The newest build, published after every change to Heinlein. Expect rough edges, and keep a backup of your writing.'],
  ] as const){
    const label=document.createElement('label');const input=document.createElement('input');input.type='radio';input.name='heinlein-update-channel';input.value=value;
    const text=document.createElement('span');const name=document.createElement('strong');name.textContent=title;const note=document.createElement('span');note.textContent=hint;text.append(name,note);
    label.append(input,text);channelChoice.append(label);channelInputs.set(value,input);
    input.addEventListener('change',()=>{if(input.checked)void chooseChannel(value);});
  }
  const syncChannel=()=>{const current=readUpdateChannel(storage());channelInputs.forEach((input,value)=>{input.checked=value===current;});};
  const details=document.createElement('p');let openedFrom:HTMLElement|null=null,busy=false,generation=0,pending:Promise<void>=Promise.resolve(),unavailable=false;
  function close(){generation++;element.close();openedFrom?.focus();}
  const button=(label:string,run:()=>Promise<void>)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{void act(run)};return b;};
  const exit=button('Close updates',async()=>close());
  const check=button('Check for updates',async()=>load('check'));
  const schedule=button('Update on next launch',async()=>load('schedule'));
  const download=button('Open release download page',async()=>load('openRelease'));
  const install=button('Download and install',async()=>load('installRelease'));install.classList.add('update-primary');
  const restart=button('Restart to update',async()=>{
    await load('restartToInstall');
    status.textContent='Saving your work and restarting Heinlein…';
    try{await options.quit()}catch{status.textContent='Heinlein stayed open because something still needs saving. Save your work, then choose Restart to update again.'}
  });restart.classList.add('update-primary');
  const quit=button('Save and quit when ready',async()=>{try{await options.quit()}catch{status.textContent='Heinlein could not quit safely. Keep the app open and finish any save or GitHub operation. If a renewed connection was not saved, close Updates, open GitHub projects and choose Retry saved GitHub connection before quitting again.'}});
  function render(value:UpdateStatus){
    const canaryBuild=value.availableTag==='canary';
    status.textContent=(value.state==='release-install-failed'&&value.step&&installFailures[value.step])||(canaryBuild&&value.state==='release-available'?'A new canary build of Heinlein Studio is ready. Choose Download and install. Your writing stays where it is.':messages[value.state])||'The update could not finish safely. Keep writing with the previous app, then explicitly check again.';
    channelChoice.hidden=value.channel!=='release';if(!channelChoice.hidden)syncChannel();
    download.textContent=value.updateChannel==='canary'?'Open canary download page':'Open release download page';
    details.textContent=value.channel==='release'?`${value.updateChannel==='canary'?'Canary':'Stable'} channel · Installed ${value.currentVersion??'unknown'}${value.availableVersion?` · Latest published ${value.availableVersion}`:''}. Updates come only from Heinlein's public release page, and each download is checked before it is installed. Your writing and GitHub account are not sent. After an update, macOS may ask once to let Heinlein use its saved GitHub sign-in.`:`Main-source channel${value.commit?` · Installed ${value.commit.slice(0,12)}`:''}${value.availableCommit?` · Available ${value.availableCommit.slice(0,12)}`:''}${value.generation!=null?` · Install ${value.generation}`:''}. Saved GitHub credentials stay in the same OS store. macOS may ask you to allow access after an ad-hoc signed update; this is not a sign-out.`;
    install.hidden=value.channel!=='release'||!['release-available','release-install-failed'].includes(value.state);
    restart.hidden=value.state!=='release-install-ready';
    for(const b of [install,restart])if(b.hidden&&document.activeElement===b)heading.focus();
    download.hidden=value.channel!=='release';explanation.hidden=value.channel==='release';
    unavailable=value.state==='unavailable';schedule.hidden=value.state!=='available';quit.hidden=value.state!=='scheduled';check.disabled=unavailable;
  }
  async function load(action:UpdateAction){
    const current=generation;
    if(!core.updateRequest){render({state:'unavailable'});return;}
    status.textContent=action==='openRelease'?'Opening the release download page…':action==='check'?'Checking for Heinlein updates…':action==='installRelease'?'Downloading and checking the update… This can take a minute. Keep writing if you like.':action==='restartToInstall'?'Getting ready to restart…':'Reading update status…';
    const value=await core.updateRequest(action);
    announce(value);if(element.open&&current===generation){
      render(value);
      if(action==='openRelease')status.textContent='The release download page opened in your browser.';
    }
  }
  function act(run:()=>Promise<void>){
    if(busy)return pending;
    const view=generation;busy=true;[check,schedule,quit,download,install,restart].forEach(b=>b.disabled=true);controls.setAttribute('aria-busy','true');
    pending=run().catch(()=>{announce({state:'release-check-failed'});if(element.open&&view===generation)status.textContent='The update check is unavailable. Your running app, writing and saved accounts are unchanged. Try again later.'}).finally(()=>{busy=false;[check,schedule,quit,download,install,restart].forEach(b=>b.disabled=false);check.disabled=unavailable;controls.removeAttribute('aria-busy')});return pending;
  }
  async function chooseChannel(value:UpdateChannel){
    try{storage().setItem(UPDATE_CHANNEL_KEY,JSON.stringify({version:1,channel:value}));await flush();}
    catch{syncChannel();status.textContent='Your update channel could not be saved. Your previous choice is still in use.';return;}
    await act(()=>load('check'));
  }
  exit.onclick=close;
  const explanation=document.createElement('p');explanation.textContent='Updates build the trusted Heinlein main source locally. Nothing replaces the app while it is running. You can defer an update and keep writing; quitting uses the normal save and recovery checks. Python, Node/npm, Rust and Apple build tools are required.';
  controls.append(install,restart,check,schedule,download,quit);element.append(heading,exit,status,channelChoice,details,explanation,controls);install.hidden=true;restart.hidden=true;schedule.hidden=true;quit.hidden=true;download.hidden=true;
  element.addEventListener('cancel',event=>{event.preventDefault();close()});
  async function open(action:'status'|'check'='status'){if(element.open){if(action==='check')await act(()=>load('check'));return;}openedFrom=document.activeElement as HTMLElement;const view=++generation;element.showModal();heading.focus();await pending;if(element.open&&view===generation)await act(()=>load(action))}
  async function poll(){
    if(destroyed||busy||element.open||!core.updateRequest||latest?.state==='scheduled'||latest?.state==='release-install-ready')return;
    await act(async()=>{
      status.textContent='Checking for Heinlein updates…';
      const value=await core.updateRequest!('status');announce(value);
      if(value.state!=='scheduled'&&value.state!=='unavailable'){
        const checked=await core.updateRequest!('check');announce(checked);if(element.open)render(checked);
      }
    });
  }
  function startChecking(){if(timer||interval||destroyed)return;timer=setTimeout(()=>{void poll()},5000);interval=setInterval(()=>{if(document.visibilityState==='visible')void poll()},60*60*1000);}
  return{element,notice,startChecking,poll,open:()=>open(),checkNow:()=>open('check'),destroy(){destroyed=true;generation++;clearTimeout(timer);clearInterval(interval);element.remove();notice.remove()}};
}
