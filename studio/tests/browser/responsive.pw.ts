import {test,expect,type Page} from '@playwright/test';
/** Opening and typing touch only what changed. Uses the regression host: synthetic project, no network. */
const drawer=(page:Page)=>page.locator('#navigation-drawer');
async function open(page:Page){
 await page.goto('/tests/browser/regression.html');
 await page.locator('.project-switcher').click();
 await page.getByRole('button',{name:'Open Novel A',exact:true}).click();
 await expect(drawer(page).getByRole('button',{name:'Opening',exact:true})).toBeVisible();
}
test.describe('responsive writing',{tag:'@regression'},()=>{
 test.skip(({viewport})=>(viewport?.width??0)<600,'Desktop layout.');
 test('opening a scene keeps the scene list rows and moves only the current mark',async({page})=>{
  await open(page);await drawer(page).getByText('Arrival',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Arrival');
  await page.evaluate(()=>document.querySelectorAll('#navigation-drawer .scene-open').forEach(node=>{(node as any).kept=true;}));
  await drawer(page).getByText('Meeting',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Meeting');
  expect(await page.evaluate(()=>[...document.querySelectorAll('#navigation-drawer .scene-open')].every(node=>(node as any).kept))).toBe(true);
  await expect(page.locator('.scene-open[aria-current="true"]')).toHaveCount(1);await expect(page.locator('.scene-open[aria-current="true"]')).toContainText('Meeting');
 });
 test('the top bar is in place from its first frame, not flown in',async({page})=>{
  await open(page);
  const lefts=await page.evaluate(async()=>{
   const row=[...document.querySelectorAll<HTMLElement>('#navigation-drawer .scene-open')].find(node=>node.textContent==='Arrival')!;row.click();
   const seen:number[]=[],start=performance.now();
   while(performance.now()-start<700){await new Promise(requestAnimationFrame);if(document.querySelector('.document-open .cm-content'))seen.push(document.querySelector('.status-pill')!.getBoundingClientRect().left);}
   return seen;
  });
  expect(lefts.length).toBeGreaterThan(3);expect(new Set(lefts)).toEqual(new Set([0]));
 });
 test('a note still opens from its circle and its card after words are typed above it',async({page})=>{
  await page.setViewportSize({width:1600,height:900});
  await open(page);await drawer(page).getByText('Arrival',{exact:true}).click();
  const editor=page.locator('.cm-content');await editor.click();await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('{==She lied==}{>>say why<<}');
  await expect(page.locator('.cm-redpen-chip')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Home');await page.keyboard.type('Then ');
  await page.mouse.move(400,400);await page.mouse.move(420,420);
  for(const target of ['.cm-redpen-chip','.cm-redpen-note']){
   await page.locator(target).click();await expect(page.locator('dialog.note-dialog[open] textarea')).toHaveValue('say why');
   await page.keyboard.press('Escape');await expect(page.locator('dialog.note-dialog[open]')).toHaveCount(0);
  }
 });
});
