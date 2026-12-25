import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
/** The four places of a book, and the strip of chapters and scenes along the bottom of the window. */
const places=(page:Page)=>page.getByRole('navigation',{name:'Places',exact:true});
const place=(page:Page,name:string|RegExp)=>places(page).getByRole('button',{name});
const strip=(page:Page)=>page.getByRole('navigation',{name:'Chapters and scenes',exact:true});
const scene=(page:Page,title:string)=>strip(page).locator('.spine-scene',{hasText:title});
const chapter=(page:Page,title:string)=>strip(page).locator('.spine-chapter',{hasText:title});
const board=(page:Page)=>page.locator('dialog.corkboard');
const drawer=(page:Page)=>page.locator('#navigation-drawer');
const page_=(page:Page)=>page.locator('.cm-content').first();
const where=(page:Page)=>page_(page).evaluate(node=>{const b=node.getBoundingClientRect();return[b.x,b.y,b.width];});
let errors:string[]=[];
test.skip(()=>test.info().project.name==='narrow','Sets its own window sizes.');
// A first launch: nothing remembered about the navigator.
test.use({storageState:{cookies:[],origins:[]},viewport:{width:1440,height:900}});
test.beforeEach(async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/tests/browser/regression.html');await page.locator('.project-switcher').click();
 await page.getByRole('button',{name:'Open Novel A',exact:true}).click();
 await drawer(page).getByText('Arrival',{exact:true}).click();await expect(scene(page,'Arrival')).toHaveAttribute('aria-current','true');
});
test.afterEach(()=>expect(errors).toEqual([]));

test.describe('places and strip',{tag:'@regression'},()=>{
 test('the strip replaces the navigator, which stays one click away and is then remembered',async({page})=>{
  await expect(drawer(page)).toBeHidden();await expect(page_(page)).toBeFocused();
  await expect(strip(page).locator('.spine-chapter,.spine-scene')).toHaveText(['Prelude','Arrival','Meeting','2 Middle','3 Ending','Afterword']);
  const toggle=page.locator('.navigation-toggle');await expect(toggle).toBeHidden();
  await page.keyboard.press('ControlOrMeta+k');await page.keyboard.type('navigation');await page.keyboard.press('Enter');await expect(drawer(page)).toBeVisible();await expect(toggle).toBeVisible();
  await scene(page,'Meeting').click();await expect(scene(page,'Meeting')).toHaveAttribute('aria-current','true');await expect(drawer(page)).toBeVisible();
 });
 test('Plan and Write keep their tabs and the strip in one place, and the page never moves',async({page})=>{
  const before=await where(page),tab=(await place(page,'Plan').boundingBox())!,foot=(await strip(page).boundingBox())!;
  await place(page,'Plan').click();await expect(board(page)).toBeVisible();await expect(place(page,'Plan')).toHaveAttribute('aria-current','page');
  expect((await place(page,'Plan').boundingBox())!).toEqual(tab);expect((await strip(page).boundingBox())!).toEqual(foot);
  await place(page,'Write').click();await expect(board(page)).toHaveCount(0);await expect(place(page,'Write')).toHaveAttribute('aria-current','page');
  await expect(page_(page)).toBeFocused();expect(await where(page)).toEqual(before);
  await place(page,'Plan').click();await scene(page,'Meeting').click();
  await expect(board(page)).toHaveCount(0);await expect(scene(page,'Meeting')).toHaveAttribute('aria-current','true');
  await place(page,'Plan').click();await place(page,/^Edit/).click();
  await expect(board(page)).toHaveCount(0);await expect(page.getByRole('dialog',{name:'Changes to decide',exact:true})).toBeVisible();
 });
 test('a click on another chapter opens its first scene',async({page})=>{
  await chapter(page,'Middle').click();await expect(scene(page,'Bridge')).toHaveAttribute('aria-current','true');await expect(chapter(page,'Opening')).toBeVisible();
 });
 test('a scene is dragged along the strip, or into another chapter, and Escape lets it go',async({page})=>{
  const carry=async(x:number,y:number)=>{const a=(await scene(page,'Arrival').boundingBox())!;await page.mouse.move(a.x+a.width/2,a.y+20);await page.mouse.down();await page.mouse.move(x,y,{steps:8});};
  let to=(await scene(page,'Meeting').boundingBox())!;
  await carry(to.x+to.width*.8,to.y+20);await expect(page.locator('.sheet-held-place')).toHaveText('After “Meeting”');
  await page.keyboard.press('Escape');await page.mouse.up();await expect(strip(page).locator('.spine-scene')).toHaveText(['Arrival','Meeting']);
  await carry(to.x+to.width*.8,to.y+20);await page.mouse.up();await expect(strip(page).locator('.spine-scene')).toHaveText(['Meeting','Arrival']);
  to=(await chapter(page,'Middle').boundingBox())!;await carry(to.x+to.width/2,to.y+20);await expect(page.locator('.sheet-held-place')).toHaveText('End of “Middle”');
  await page.mouse.up();await expect(strip(page).locator('.spine-scene')).toHaveText(['Bridge','Arrival']);
 });
 test('no dragging needed: Option and an arrow moves the scene, and the keyboard stays on it',async({page})=>{
  await scene(page,'Arrival').focus();await page.keyboard.press('Alt+ArrowRight');
  await expect(strip(page).locator('.spine-scene')).toHaveText(['Meeting','Arrival']);await expect(scene(page,'Arrival')).toBeFocused();
 });
 test('the page opens with its chapter and scene, which are never part of the words',async({page})=>{
  const said=()=>page.locator('.cm-scroller > .page-heading [data-text]').evaluateAll(nodes=>nodes.map(node=>(node as HTMLElement).dataset.text));
  expect(await said()).toEqual(['Chapter 1: Opening','Arrival']);await expect(page.locator('.page-heading-title').first()).toBeInViewport();
  await page_(page).focus();await page.keyboard.press('ControlOrMeta+a');expect(await page.evaluate(()=>getSelection()!.toString())).not.toContain('Opening');
  await page.keyboard.press('ControlOrMeta+Home');await page.keyboard.type('x');expect(await said()).toEqual(['Chapter 1: Opening','Arrival']);
  await page.keyboard.press('Backspace');await page.keyboard.press('Escape');
  const first=page.locator('.cm-content .cm-line').first(),written=(await first.boundingBox())!;
  await page.getByRole('button',{name:'Reading',exact:true}).click();const read=(await page.locator('.markdown-reader-content > :first-child').boundingBox())!;
  expect(Math.abs(read.y-written.y)).toBeLessThanOrEqual(2);await expect(page.locator('.markdown-reader .page-heading')).toHaveCount(1);
  await page.getByRole('button',{name:'Source',exact:true}).click();
  await scene(page,'Arrival').focus();const to=(await chapter(page,'Middle').boundingBox())!,from=(await scene(page,'Arrival').boundingBox())!;
  await page.mouse.move(from.x+20,from.y+20);await page.mouse.down();await page.mouse.move(to.x+to.width/2,to.y+20,{steps:8});await page.mouse.up();
  await expect.poll(said).toEqual(['Chapter 2: Middle','Arrival']);
 });
 test('Find or do and Heinlein are in the corner of every place, and work there',async({page})=>{
  const tools=page.locator('.place-tools'),box=page.getByRole('dialog',{name:'Find or do',exact:true});
  await expect(tools).toHaveCount(0);
  for(const name of ['Plan',/^Edit/]){
   await place(page,name).click();await expect(tools.getByRole('button')).toHaveText(['Heinlein',/^Find or do/]);
   await page.keyboard.press('ControlOrMeta+k');await expect(box.getByRole('combobox')).toBeFocused();
   // Escape closes only the finder.
   await page.keyboard.press('Escape');await expect(box).toHaveCount(0);await expect(place(page,name)).toHaveAttribute('aria-current','page');
   expect((await new AxeBuilder({page}).include('.places').analyze()).violations).toEqual([]);
   await tools.getByRole('button',{name:/^Find or do/}).click();await page.keyboard.type('bridge');await page.keyboard.press('Enter');
   await expect(scene(page,'Bridge')).toHaveAttribute('aria-current','true');await expect(place(page,'Write')).toHaveAttribute('aria-current','page');await expect(tools).toHaveCount(0);
   await strip(page).locator('.spine-chapter',{hasText:'Opening'}).click();await expect(scene(page,'Arrival')).toHaveAttribute('aria-current','true');
  }
  await place(page,'Plan').click();await tools.getByRole('button',{name:'Heinlein'}).click();
  await expect(board(page)).toHaveCount(0);await expect(page.locator('.heinlein-door')).toBeVisible();
 });
 test('Plan numbers the chapters, counts the words, and ends each chapter with a new scene',async({page})=>{
  await page_(page).focus();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.type(' Two more.');await page.keyboard.press('Escape');
  await place(page,'Plan').click();
  await expect(board(page).locator('.tree-number:visible')).toHaveText(['1.','2.','3.']);
  await expect(board(page).locator('.tree-scene',{hasText:'Arrival'}).locator('.scene-length')).toHaveText('16 words');
  await expect(board(page).locator('.corkboard-total')).toHaveText(/^6 scenes · \d+ words$/);
  await board(page).getByRole('button',{name:'New scene in Middle',exact:true}).click();
  const form=page.getByRole('dialog',{name:'New scene',exact:true});await form.getByRole('textbox').first().fill('The lamp');await form.getByRole('button',{name:/create|add/i}).last().click();
  await expect(board(page).locator('.tree-group',{hasText:'Middle'}).locator('.scene-open')).toHaveText(['Bridge','The lamp']);
  expect((await new AxeBuilder({page}).include('.corkboard').analyze()).violations).toEqual([]);
 });
 test('typing hides the tabs and the strip without moving a word',async({page})=>{
  await page_(page).focus();const before=await where(page);await page.keyboard.type('x');
  await expect(strip(page)).toBeHidden();await expect(places(page)).toBeHidden();expect(await where(page)).toEqual(before);
  await page.keyboard.press('Escape');await expect(strip(page)).toBeVisible();expect(await where(page)).toEqual(before);
 });
 test('large text shows where you are and a step either way, and has no accessibility faults',async({page})=>{
  expect((await new AxeBuilder({page}).include('.places').include('.spine').analyze()).violations).toEqual([]);
  await page.evaluate(()=>{document.documentElement.dataset.zoom='200';});
  await expect(strip(page).locator('.spine-here')).toHaveText('Arrival2 of 6');await expect(strip(page).locator('.spine-track')).toBeHidden();
  for(const button of await page.locator('.places button:visible,.spine button:visible').all()){
   const box=await button.evaluate(node=>({wide:node.scrollWidth-node.clientWidth,tall:node.getBoundingClientRect().height}));
   expect(box.wide).toBeLessThanOrEqual(1);expect(box.tall).toBeGreaterThanOrEqual(48);
  }
  await strip(page).getByRole('button',{name:'Next scene: Meeting'}).click();await expect(strip(page).locator('.spine-here')).toHaveText('Meeting3 of 6');
  expect((await new AxeBuilder({page}).include('.places').include('.spine').analyze()).violations).toEqual([]);
 });
 test('Find or do opens a scene or runs any command in More, from one box',async({page})=>{
  const box=page.getByRole('dialog',{name:'Find or do',exact:true}),rows=box.getByRole('option');
  // Every command is one press further on, sorted into groups, for a writer who would rather look than type.
  await expect(page.locator('.status-pill .more-actions')).toBeHidden();
  await page.getByRole('button',{name:/^Find or do/}).click();await box.getByRole('button',{name:'More actions',exact:true}).click();
  const more=page.getByRole('dialog',{name:'More actions',exact:true});await more.getByRole('button',{name:'Show all commands',exact:true}).click();
  const names=(await more.locator('.more-group-main > button:visible:enabled:not(.pill-goal)').evaluateAll(nodes=>nodes.map(node=>[...node.childNodes].filter(child=>(child as Element).tagName!=='KBD').map(child=>child.textContent).join('').replace(/…$/,'').trim())));
  await page.keyboard.press('Escape');expect(names.length).toBeGreaterThan(10);
  await page.getByRole('button',{name:/^Find or do/}).click();await expect(box.locator('.palette-group')).toHaveText(['Go to','Do']);
  expect((await new AxeBuilder({page}).include('.palette').analyze()).violations).toEqual([]);
  const labels=(await rows.locator('.palette-label').allTextContents()).map(name=>name.toLowerCase());
  for(const name of names)expect(labels.some(label=>name.toLowerCase().split(' ').every(word=>label.includes(word))),`${name} is in Find or do`).toBe(true);
  await page.keyboard.type('brid');await expect(rows.first()).toContainText('Bridge');await page.keyboard.press('Enter');await expect(scene(page,'Bridge')).toHaveAttribute('aria-current','true');
  await page.keyboard.press('ControlOrMeta+k');await page.keyboard.type('word count');await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:/word counts/i})).toBeVisible();
 });
});
