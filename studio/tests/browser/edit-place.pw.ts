import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
/** Edit: the scene beside one decision at a time, with the same tabs and strip as Write and Plan. */
const place=(page:Page,name:string|RegExp)=>page.getByRole('navigation',{name:'Places',exact:true}).getByRole('button',{name});
const strip=(page:Page)=>page.getByRole('navigation',{name:'Chapters and scenes',exact:true});
const edit=(page:Page)=>page.locator('dialog.edit-place');
const where=(page:Page)=>page.locator('.cm-content').first().evaluate(node=>{const b=node.getBoundingClientRect();return[b.x,b.y,b.width];});
const saved=(page:Page,path:string)=>page.evaluate(path=>(window as any).regression.fixture.documents['local-a'][path] as string,path);
let errors:string[]=[];
test.skip(()=>test.info().project.name==='narrow','Sets its own window sizes.');
test.use({storageState:{cookies:[],origins:[]},viewport:{width:1440,height:900}});
test.beforeEach(async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/tests/browser/regression.html');
 // Three invented changes: two in Arrival, one in Bridge. Memory only.
 await page.evaluate(()=>{
  const {fixture}=(window as any).regression,docs=fixture.documents['local-a'],origin={kind:'localMcp',sessionId:'s',clientLabel:'Invented editor',identityAssurance:'unverifiedLocalProcess'};
  const queue=[['p1','ms/bridge.md','Exact','Precise'],['p2','ms/arrival.md','as it always did','as ever'],['p3','ms/arrival.md','twice','three times']].map(([id,path,from,to],n)=>({id,path,from,to,createdAtMs:n}));
  const receipts:any[]=[];let current:any=null;
  const view=(q:any)=>({id:q.id,path:q.path,baseText:docs[q.path],replacementText:docs[q.path].replace(q.from,q.to),baseHash:fixture.hash(docs[q.path]),replacementHash:fixture.hash(docs[q.path].replace(q.from,q.to)),diffHash:q.id,origin,createdAtMs:q.createdAtMs});
  const settle=(q:any,kind:string,status:string)=>{const r={...view(q),id:`r-${q.id}`,kind,proposalId:q.id,status,message:null,parentReceiptId:null,revertAvailable:false};queue.splice(queue.indexOf(q),1);receipts.unshift(r);return r;};
  Object.assign(fixture.core,{
   listProposals:async()=>({pending:queue.map(view),receipts:structuredClone(receipts)}),
   reviewProposal:async(_:string,id:string)=>{current=queue.find(q=>q.id===id);return{...view(current),id:'exact',proposalId:id,kind:'apply',expiresAtMs:Date.now()+3e5,parentReceiptId:null};},
   cancelProposalReview:async()=>{},
   applyProposalReview:async()=>{const q=current,next=view(q).replacementText,r=settle(q,'apply','completed');docs[q.path]=next;return{receipt:r,warning:null};},
   rejectProposal:async(_:string,id:string)=>settle(queue.find(q=>q.id===id),'reject','rejected'),
  });
 });
 await page.locator('.project-switcher').click();await page.getByRole('button',{name:'Open Novel A',exact:true}).click();
 await page.locator('#navigation-drawer').getByText('Arrival',{exact:true}).click();
 await expect(strip(page).locator('[aria-current]')).toHaveText('Arrival');
 await place(page,/^Edit/).click();await expect(edit(page)).toBeVisible();
});
test.afterEach(()=>expect(errors).toEqual([]));

test.describe('Edit place',{tag:'@regression'},()=>{
 test('shows the scene beside one decision, in reading order, with the tabs and strip where they were',async({page})=>{
  await expect(place(page,/^Edit/)).toHaveAttribute('aria-current','page');await expect(place(page,'Edit 3 to decide')).toBeVisible();
  await expect(edit(page).locator('.revision-location')).toHaveText('1 of 3 · Arrival');
  await expect(edit(page).locator('.edit-page h2')).toHaveText('Arrival');await expect(edit(page).locator('.edit-page mark')).toContainText('The ferry came in late');
  await expect(edit(page).getByRole('heading',{name:'Now',exact:true})).toBeVisible();await expect(edit(page).getByRole('heading',{name:'Change to',exact:true})).toBeVisible();
  await expect(strip(page).getByRole('button',{name:'Arrival 2 to decide, the open scene'})).toBeVisible();
  await expect(strip(page).getByRole('button',{name:'2 Middle 1 to decide: open this chapter'})).toBeVisible();
  const tab=(await place(page,'Plan').boundingBox())!,foot=(await strip(page).boundingBox())!;
  expect((await new AxeBuilder({page}).include('.edit-place').analyze()).violations).toEqual([]);
  await place(page,'Write').click();await expect(edit(page)).toHaveCount(0);await expect(page.locator('.cm-content')).toBeFocused();
  expect((await place(page,'Plan').boundingBox())!).toEqual(tab);expect((await strip(page).boundingBox())!).toEqual(foot);
 });
 test('A accepts and K keeps your words; the counts follow and Edit stays open',async({page})=>{
  await edit(page).locator('.revision-location').press('k');
  await expect(edit(page).locator('.revision-location')).toHaveText('1 of 2 · Arrival');await expect(place(page,'Edit 2 to decide')).toBeVisible();
  await page.keyboard.press('a');await expect(edit(page).locator('.revision-next')).toContainText('Your text is updated');
  await expect(edit(page).locator('.revision-location')).toHaveText('1 of 1 · Bridge');await expect(place(page,'Edit 1 to decide')).toBeVisible();
  // The first change was kept as written, the second was accepted.
  expect(await saved(page,'ms/arrival.md')).toBe('The ferry came in late, as it always did.\n\nMarlo counted the crates three times.\n');
  // Nothing was switched off by the decision.
  await place(page,'Plan').click();await expect(page.locator('dialog.corkboard')).toBeVisible();await expect(edit(page)).toHaveCount(0);
  await place(page,/^Edit/).click();await page.keyboard.press('a');await expect(edit(page)).toContainText('Nothing left to decide.');await expect(place(page,'Edit')).toHaveAttribute('aria-current','page');
  await expect(edit(page).locator('.edit-page h2')).toHaveText('Bridge');await edit(page).getByRole('button',{name:'Back to Write'}).click();await expect(page.locator('.cm-content')).toBeFocused();
 });
 test('letters typed in the search box are only letters',async({page})=>{
  await edit(page).getByRole('button',{name:'Search revisions'}).click();await page.keyboard.type('ak');
  await expect(place(page,'Edit 3 to decide')).toBeVisible();await expect(edit(page).getByRole('searchbox')).toHaveValue('ak');
 });
 test('the strip moves between scenes without leaving Edit, and says when nothing waits',async({page})=>{
  await strip(page).getByRole('button',{name:/^2 Middle/}).click();await expect(edit(page).locator('.revision-location')).toHaveText('3 of 3 · Bridge');
  await expect(edit(page).locator('.edit-page h2')).toHaveText('Bridge');
  await strip(page).getByRole('button',{name:/^3 Ending/}).click();await expect(edit(page)).toContainText('Nothing to decide in “Finale”.');await expect(edit(page).locator('.edit-page h2')).toHaveText('Finale');
  await page.keyboard.press('a');await expect(place(page,'Edit 3 to decide')).toBeVisible();
  await edit(page).getByRole('button',{name:'Open in Write'}).click();await expect(edit(page)).toHaveCount(0);await expect(strip(page).locator('[aria-current]')).toHaveText('Finale');
 });
 test('the page underneath never moves',async({page})=>{
  await place(page,'Write').click();const before=await where(page);
  await place(page,/^Edit/).click();expect(await where(page)).toEqual(before);await page.keyboard.press('Escape');expect(await where(page)).toEqual(before);
 });
 for(const zoom of ['200','300'])test(`at ${zoom}% the decision fills the window and both answers stay in sight`,async({page})=>{
  await place(page,'Write').click();await page.evaluate(zoom=>{document.documentElement.dataset.zoom=zoom;},zoom);await place(page,/^Edit/).click();
  await expect(edit(page).locator('.edit-page')).toBeHidden();
  await expect(edit(page).getByRole('button',{name:'Accept',exact:true})).toBeInViewport({ratio:1});await expect(edit(page).getByRole('button',{name:'Keep mine',exact:true})).toBeInViewport({ratio:1});
  // Never an answer without the words it answers for.
  if(zoom==='200'){
   const words=(await edit(page).locator('ins').first().boundingBox())!,answers=(await edit(page).locator('.revision-actions').boundingBox())!;
   expect(words.y+words.height).toBeLessThanOrEqual(answers.y);
  }
  expect(await edit(page).locator('.edit-side').evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  expect((await new AxeBuilder({page}).include('.edit-place').analyze()).violations).toEqual([]);
 });
});
