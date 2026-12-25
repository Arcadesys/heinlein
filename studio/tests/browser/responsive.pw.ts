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
 test('switching scenes in the middle of typing saves the words and asks nothing',async({page})=>{
  await open(page);await drawer(page).getByText('Arrival',{exact:true}).click();
  const editor=page.locator('.cm-content');await editor.click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText(' Last words.');
  await drawer(page).getByText('Meeting',{exact:true}).click();
  await expect(page.locator('.pill-title')).toHaveText('Meeting');await expect(page.getByRole('dialog',{name:'Unsaved changes',exact:true})).toHaveCount(0);
  await drawer(page).getByText('Arrival',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Arrival');await expect(editor).toContainText('Last words.');
 });
 test('jumping to a scene brings its row into view in the list, clear of the buttons below it',async({page})=>{
  await page.setViewportSize({width:1280,height:480});await open(page);
  await page.keyboard.press('ControlOrMeta+k');await page.getByRole('combobox',{name:'Search scenes, files and commands'}).fill('arrival');await page.keyboard.press('Enter');
  await expect(page.locator('.pill-title')).toHaveText('Arrival');
  await expect.poll(()=>page.evaluate(()=>{
   const row=document.querySelector('.scene-open[aria-current="true"]')!.getBoundingClientRect(),panel=document.querySelector('.scene-open')!.closest('.panel')!.getBoundingClientRect(),footer=document.querySelector('.tree-footer')!.getBoundingClientRect();
   return row.top>=panel.top&&row.bottom<=footer.top;
  })).toBe(true);
 });
 test('Reading breaks lines where writing does',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await open(page);await drawer(page).getByText('Arrival',{exact:true}).click();
  const editor=page.locator('.cm-content');await editor.click();await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('The harbor office kept its lamps low, and every crate that came off the late ferry was counted twice before anyone thought to sign for it. '.repeat(5).trim());
  const breaks=(selector:string)=>page.locator(selector).first().evaluate(node=>{
   const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),out:string[]=[];let line='',top:number|null=null,text:Node|null;
   while((text=walker.nextNode()))for(let i=0;i<text.textContent!.length;i++){const range=document.createRange();range.setStart(text,i);range.setEnd(text,i+1);const y=range.getBoundingClientRect().top;if(top!==null&&Math.abs(y-top)>8){out.push(line.trim());line='';}top=y;line+=text.textContent![i];}
   return[...out,line.trim()];
  });
  const writing=await breaks('.cm-line');expect(writing.length).toBeGreaterThan(5);
  await page.mouse.move(400,400);await page.mouse.move(420,420);await page.getByRole('button',{name:'Reading',exact:true}).click();
  await expect(page.locator('.markdown-reader-content p').first()).toBeVisible();
  expect(await breaks('.markdown-reader-content p')).toEqual(writing);
 });
 test('switching to Reading keeps the first line in sight where it was',async({page})=>{
  await page.setViewportSize({width:1440,height:700});await open(page);await drawer(page).getByText('Arrival',{exact:true}).click();
  const editor=page.locator('.cm-content');await editor.click();await page.keyboard.press('ControlOrMeta+a');
  // Hidden notes and closed-up gaps make Reading shorter than the source above the place being read.
  await page.keyboard.insertText(Array.from({length:40},(_,n)=>`Paragraph ${n+1}. {==The ferry==}{>>a long note about the ferry that the page does not show in the text<<} came in late, and nobody had counted the crates.`).join('\n\n\n'));
  const pane=page.locator('.active-document-pane');await pane.evaluate(node=>{node.scrollTop=1500;});
  const first=(selector:string)=>page.evaluate(selector=>{
   const top=document.querySelector('.active-document-pane')!.getBoundingClientRect().top;
   for(const node of document.querySelectorAll(selector)){const box=node.getBoundingClientRect();if(box.height&&box.top>=top&&node.textContent!.trim())return{name:/Paragraph \d+/.exec(node.textContent!)![0],y:Math.round(box.top)};}
   return null;
  },selector);
  // The editor draws the lines at the new place a moment after the scroll; until then the first one found is far below the window.
  await expect.poll(async()=>(await first('.cm-line'))?.y).toBeLessThan(400);
  // Drawing them can correct the guessed heights above, so the place to come back to is read now.
  const writing=(await first('.cm-line'))!,place=await pane.evaluate(node=>node.scrollTop);
  await page.mouse.move(400,400);await page.mouse.move(420,420);await page.getByRole('button',{name:'Reading',exact:true}).click();
  const reading=await page.locator('.markdown-reader-content > p',{hasText:`${writing.name}.`}).first().evaluate(node=>node.getBoundingClientRect().top);
  expect(Math.abs(reading-writing.y)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'Source',exact:true}).click();expect(await pane.evaluate(node=>node.scrollTop)).toBe(place);
 });
});
