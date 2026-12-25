import {openNavigation,openMore,showControls,moreDoor} from './heinlein';
import {test,expect,type Page} from '@playwright/test';import AxeBuilder from '@axe-core/playwright';
const first='invented-archive/lantern-survey/chapters/first-garden/opening.md',second='invented-archive/lantern-survey/chapters/second-river/opening.md';
async function documentAction(page:Page,label:string){await showControls(page);const target=page.getByRole('button',{name:label,exact:true});if(!await target.isVisible())await openMore(page);await target.click();}
async function referenceB(page:Page,state:string|RegExp='Saved'){await documentAction(page,'Read beside…');await page.getByRole('button',{name:`Read beside active document: ${second}`,exact:true}).click();await expect(page.locator('.reference-source')).toContainText('synthetic prose 1');await expect(page.locator('.status-pill .pill-save')).toBeVisible();await expect(page.locator('.status-pill .pill-save')).toHaveText(state);expect(await page.locator('.status-pill .pill-save > span:last-child').evaluate(e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return c.visibility==='visible'&&c.opacity==='1'&&e.parentElement?.parentElement?.classList.contains('status-pill')&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);}
async function caret(page:Page){return page.evaluate(()=>{const v=(window as any).layoutFixture.view(),r=v.coordsAtPos(v.state.selection.main.head),p=document.querySelector('.active-document-pane')!.getBoundingClientRect();return{top:r.top,bottom:r.bottom,paneTop:p.top,paneBottom:p.bottom,visible:r.top>=Math.max(0,p.top)&&r.bottom<=Math.min(innerHeight,p.bottom)&&!!document.elementFromPoint(r.left+1,r.top+2)?.closest('.cm-editor')};});}
async function prose(page:Page,selector='.cm-content'){return page.locator(selector).evaluate(el=>{const pane=el.closest('.active-document-pane,.reference-pane')!.getBoundingClientRect(),walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let words=0;for(let n=walker.nextNode();n;n=walker.nextNode()){for(const m of (n.textContent??'').matchAll(/Foxes|rest|invented|patient|badger|lantern|synthetic|river/g)){const r=document.createRange();r.setStart(n,m.index!);r.setEnd(n,m.index!+m[0].length);for(const b of r.getClientRects())if(b.top>=Math.max(0,pane.top)&&b.bottom<=Math.min(innerHeight,pane.bottom)&&b.left>=0&&b.right<=innerWidth&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))words++;}}return words;});}
for(const high of [false,true])test(`writing gets remaining space ${high?'200 high contrast many':'default one'}`,async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`/tests/browser/writing-layout.html${high?'?many':''}`);await page.waitForFunction(()=>document.documentElement.dataset.layoutReady==='true');await page.evaluate(async high=>{document.documentElement.dataset.zoom=high?'200':'100';(window as any).layoutFixture.theme(high);await document.fonts.ready;},high);
 await expect(page.locator('.status-pill .pill-save')).toBeVisible();await expect(page.locator('.status-pill .pill-save')).toHaveText('Saved');expect(await page.locator('.status-pill .pill-save > span:last-child').evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);await expect(page.locator('.status-pill .pill-save')).toHaveAttribute('aria-label','Saved on this Mac');
 const initial=await page.evaluate(()=>JSON.stringify((window as any).layoutFixture.fixture.documents));const active=high?page.getByRole('tab',{name:first,exact:true}):page.locator('.navigation-toggle');await active.focus();await expect(active).toBeFocused();
 // Tab focus may scroll its own strip; no writer focus or scroll helper may hide chrome failure.
 await expect.poll(()=>prose(page)).toBeGreaterThan(0);expect(await page.evaluate(()=>document.querySelector('.studio')!.scrollTop)).toBe(0);await page.screenshot({path:info.outputPath(`initial-tab-focus-${high?'hc200':'default'}.png`)});
 await page.locator('.cm-content').focus();await expect.poll(async()=>(await caret(page)).visible).toBe(true);await page.screenshot({path:info.outputPath(`initial-caret-${high?'hc200':'default'}.png`)});
 await expect(page.locator('.document-role')).toContainText('Editing');await expect(page.locator('.project-switcher')).toHaveText('Novel A');await expect(page.locator('.pill-title')).toBeVisible();
 const notice=await page.locator('.notice-slot').evaluate(e=>e.getBoundingClientRect().height);expect(notice).toBeLessThanOrEqual(high?64:40);
 if(high){await active.focus();await page.keyboard.press('ArrowRight');expect(await active.getAttribute('aria-selected')).toBe('true');expect(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label'))).toBe(second);expect(await prose(page)).toBeGreaterThan(0);await active.focus();
  await referenceB(page);await expect.poll(()=>prose(page)).toBeGreaterThan(0);await page.locator('.cm-content').focus();await expect.poll(async()=>(await caret(page)).visible).toBe(true);await page.screenshot({path:info.outputPath('reference-open-main-caret-hc200.png')});
  const writer=await page.locator('.active-document-pane').evaluate(e=>e.scrollTop);await page.locator('.reference-source').focus();for(let n=0;n<6&&await prose(page,'.reference-source')===0;n++)await page.keyboard.press(n?'ArrowDown':'PageDown');await expect.poll(()=>prose(page,'.reference-source')).toBeGreaterThan(0);expect(await page.locator('.active-document-pane').evaluate(e=>e.scrollTop)).toBe(writer);await page.screenshot({path:info.outputPath('reference-saved-prose-hc200.png')});
  await page.locator('.cm-content').focus();await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End');await expect.poll(async()=>(await caret(page)).visible).toBe(true);
 }
 // Hidden status actions are intentionally absent; required visible chrome must still exist.
 await expect(moreDoor(page)).toBeVisible();await expect(active).toBeVisible();
 await expect(moreDoor(page)).toBeVisible();
 for(const selector of ['.status-pill > button:visible',...(high?['.document-tabs button:visible']:[]),'.document-command-bar button:visible']){
  const controls=page.locator(selector);expect(await controls.count(),`${selector} must contain controls`).toBeGreaterThan(0);
  for(const c of await controls.all())expect(await c.evaluate(e=>e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
 }
 await documentAction(page,'Document details');const details=page.getByRole('dialog',{name:'Document details',exact:true});await details.locator('summary').first().focus();await page.keyboard.press('Enter');await expect(details.locator('.document-full-path').first()).toBeVisible();await expect(details.locator('.document-full-path').first()).toHaveText(first);await details.getByRole('button',{name:'Return to writing',exact:true}).click();
 if(high&&info.project.name==='desktop'){
  await page.locator('.cm-content').focus();await page.evaluate(()=>(window as any).layoutFixture.holdNextSave());await page.keyboard.type('Rest');
  await expect(page.locator('.status-pill .pill-save')).toHaveText('Unsaved');await expect(page.locator('.status-pill .pill-save')).toHaveText('Saving');
  await page.evaluate(()=>(window as any).layoutFixture.releaseSave());await expect(page.locator('.status-pill .pill-save')).toHaveText('Saved');
  const before=await caret(page),width=await page.locator('.cm-content').evaluate(e=>e.getBoundingClientRect().width);
  await page.locator('.status').evaluate(e=>e.textContent='Long synthetic notice — '+ 'only invented test information. '.repeat(40));await expect(page.locator('.status')).toHaveClass(/quiet/,{timeout:10000});
  const after=await caret(page);expect(after.top).toBeCloseTo(before.top,0);expect(await page.locator('.cm-content').evaluate(e=>e.getBoundingClientRect().width)).toBe(width);expect(after.visible).toBe(true);
  await showControls(page);await expect(page.locator('.status-pill .pill-save')).toBeVisible();await expect(page.locator('.status-pill .pill-save')).toHaveText('Saved');
  await page.evaluate(()=>{(window as any).layoutFixture.holdNextSave();(window as any).layoutFixture.fixture.setFailSave(true);});await page.locator('.cm-content').focus();await page.keyboard.type(' paused');
  // Typing may wrap a line or scroll the caret. Compare the same edited text across the save-error transition.
  await expect(page.locator('.status-pill .pill-save')).toHaveText('Saving');const edited=await caret(page);expect(edited.visible).toBe(true);
  await page.evaluate(()=>(window as any).layoutFixture.releaseSave());await expect(page.locator('.status-pill .pill-save')).toHaveText('Paused',{timeout:6000});
  await expect(page.locator('.status-pill .pill-save')).toHaveAttribute('aria-label','Unsaved · autosave paused');expect((await caret(page)).top).toBeCloseTo(edited.top,0);
  expect((await caret(page)).visible).toBe(true);expect(await page.locator('.cm-content').evaluate(e=>e.getBoundingClientRect().width)).toBe(width);
 }else expect(await page.evaluate(()=>JSON.stringify((window as any).layoutFixture.fixture.documents))).toBe(initial);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);const axe=await new AxeBuilder({page}).include('.document-workspace').analyze();expect(axe.violations.filter(v=>['serious','critical'].includes(v.impact??''))).toEqual([]);
});
test('menus preserve reference affinity; explicit view toggles activate the primary document and positions survive',async({page})=>{
 await page.goto('/tests/browser/writing-layout.html?many');await page.waitForFunction(()=>document.documentElement.dataset.layoutReady==='true');await referenceB(page);await page.locator('.reference-source').focus();await openMore(page);await page.getByRole('button',{name:'Split scene at cursor',exact:true}).click();await expect(page.locator('.status')).toHaveText('Activate this document to edit or review it.');
 await page.locator('.reference-source').focus();await page.getByRole('button',{name:'Reading',exact:true}).first().click();await expect(page.locator('.document-role')).toContainText('Reading');await page.evaluate(()=>document.querySelector('.markdown-editor')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,shiftKey:true,bubbles:true})));await expect(page.locator('.status')).toContainText('Switch to Source');
 await page.getByRole('button',{name:'Source',exact:true}).first().click();await page.evaluate(()=>{const v=(window as any).layoutFixture.view();v.dispatch({selection:{anchor:v.state.doc.line(24).from+3},scrollIntoView:true});v.focus();});await expect.poll(()=>page.locator('.active-document-pane').evaluate(e=>e.scrollTop)).toBeGreaterThan(0);const before=await page.evaluate(()=>({head:(window as any).layoutFixture.view().state.selection.main.head,top:document.querySelector('.active-document-pane')!.scrollTop}));
 await page.getByRole('button',{name:'Reading',exact:true}).first().click();await page.getByRole('button',{name:'Source',exact:true}).first().click();expect(await page.locator('.active-document-pane').evaluate(e=>e.scrollTop)).toBeCloseTo(before.top,0);expect(await page.evaluate(()=>(window as any).layoutFixture.view().state.selection.main.head)).toBe(before.head);
 await page.getByRole('tab',{name:second,exact:true}).click();await page.getByRole('tab',{name:first,exact:true}).click();expect(await page.evaluate(()=>(window as any).layoutFixture.view().state.selection.main.head)).toBe(before.head);expect(await page.locator('.active-document-pane').evaluate(e=>e.scrollTop)).toBeCloseTo(before.top,0);
 await page.evaluate(()=>{const f=(window as any).layoutFixture;f.holdNextSave();f.writerBeforeReference=f.view();});await page.locator('.cm-content').focus();await page.keyboard.type(' Draft');const dirty=await page.evaluate(()=>{const f=(window as any).layoutFixture,v=f.view();return{head:v.state.selection.main.head,text:v.state.doc.toString(),saved:f.fixture.documents['local-a'][f.paths[0]]};});await referenceB(page,/Unsaved|Saving/);expect(await page.evaluate(()=>{const f=(window as any).layoutFixture;return f.view()===f.writerBeforeReference;})).toBe(true);expect(await page.evaluate(()=>(window as any).layoutFixture.view().state.selection.main.head)).toBe(dirty.head);expect(await page.evaluate(()=>(window as any).layoutFixture.view().state.doc.toString())).toBe(dirty.text);expect(await page.evaluate(path=>(window as any).layoutFixture.fixture.documents['local-a'][path],first)).toBe(dirty.saved);await expect(page.getByRole('tab',{name:first,exact:true})).toHaveAttribute('aria-selected','true');await expect(page.locator('.status-pill .pill-save')).toHaveText('Saving');await page.evaluate(()=>(window as any).layoutFixture.releaseSave());await expect(page.locator('.status-pill .pill-save')).toHaveText('Saved');
});

// 1.21 took the chapter and scene pickers, the quick jump and the project picker out of More: Navigation already moves
// between scenes, and a project sits above a book. This replaces four tests of the nested pickers inside More.
test('More holds no chapter, scene or project pickers; Navigation moves between scenes',async({page})=>{
 await page.goto('/tests/browser/writing-layout.html?menus');await page.waitForFunction(()=>document.documentElement.dataset.layoutReady==='true');await page.evaluate(async()=>{document.documentElement.dataset.zoom='200';(window as any).layoutFixture.theme(true);await document.fonts.ready;});
 await openMore(page);const dialog=page.getByRole('dialog',{name:'More actions',exact:true});await expect(dialog).toBeVisible();
 for(const gone of ['.pill-chapter','.pill-scene','.pill-key','.project-switcher'])await expect(dialog.locator(gone)).toHaveCount(0);
 await dialog.getByRole('button',{name:'Return to writing',exact:true}).click();
 const toggle=page.locator('.navigation-toggle');await openNavigation(page);
 const scene=page.locator('#navigation-drawer').getByRole('button',{name:'Meeting',exact:true});await scene.scrollIntoViewIfNeeded();
 expect(await scene.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>=44&&r.width>0&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
 await scene.click();await expect(page.getByRole('tab',{name:'Meeting',exact:true})).toHaveAttribute('aria-selected','true');expect(await page.evaluate(()=>(window as any).layoutFixture.fixture.externalCalls)).toEqual([]);
});
test('project picker stays reachable at the top of Navigation at narrow widths and after resizing',async({page})=>{
 await page.goto('/tests/browser/writing-layout.html');await page.waitForFunction(()=>document.documentElement.dataset.layoutReady==='true');
 for(const width of [320,480,1280,320]){
  await page.setViewportSize({width,height:740});await page.waitForTimeout(100);await showControls(page);
  const toggle=page.locator('.navigation-toggle');await openNavigation(page);
  const picker=page.locator('.nav-top .project-switcher');await picker.scrollIntoViewIfNeeded();await expect(picker).toBeVisible();
  expect(await picker.evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
  await picker.click();await expect(page.getByRole('dialog',{name:'Projects',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to writing',exact:true}).click();
 }
});
