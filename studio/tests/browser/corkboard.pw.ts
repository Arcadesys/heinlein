import {test,expect,type Page,type Locator} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
/** The corkboard: one click spreads the sidebar's scenes over the window as cards. */
const board=(page:Page)=>page.locator('dialog.corkboard');
const card=(page:Page,title:string)=>board(page).locator('.tree-scene').filter({has:page.getByRole('button',{name:title,exact:true})});
const cards=(page:Page)=>board(page).locator('.scene-open');
const inChapter=(page:Page,title:string)=>board(page).locator('.tree-group').filter({has:page.getByRole('button',{name:title,exact:true})}).locator('.scene-open');
const openButton=(page:Page)=>page.locator('#navigation-drawer').getByRole('button',{name:'Corkboard',exact:true});
async function carry(page:Page,from:Locator,x:number,y:number){const a=(await from.boundingBox())!;await page.mouse.move(a.x+a.width/2,a.y+40);await page.mouse.down();await page.mouse.move(x,y,{steps:10});}
let errors:string[]=[];
test.skip(()=>test.info().project.name==='narrow','Sets its own window sizes.');
test.beforeEach(async({page})=>{
 // Positions are compared below, so the board must not still be growing into place.
 await page.emulateMedia({reducedMotion:'reduce'});
 errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/tests/browser/regression.html');await page.locator('.project-switcher').click();
 await page.getByRole('button',{name:'Open Novel A',exact:true}).click();await expect(page.locator('.project-library')).not.toBeVisible();
 await page.locator('#navigation-drawer').getByText('Arrival',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Arrival');
});
test.afterEach(()=>expect(errors).toEqual([]));

test('one click opens the board, a click on a card opens its scene, and the page never moves',async({page})=>{
 const where=()=>page.locator('.cm-content').evaluate(node=>{const b=node.getBoundingClientRect();return[b.x,b.y,b.width];});
 const before=await where();
 await openButton(page).click();await expect(board(page)).toBeVisible();
 await expect(cards(page)).toHaveText(['Arrival','Meeting','Bridge','Finale','Prelude','Afterword']);
 await expect(card(page,'Arrival').locator('.scene-open')).toBeFocused();
 expect(await where()).toEqual(before);
 const a=(await card(page,'Arrival').boundingBox())!,b=(await card(page,'Meeting').boundingBox())!;expect(b.y).toBe(a.y);expect(b.x).toBeGreaterThan(a.x);
 await board(page).getByRole('button',{name:'Write',exact:true}).click();await expect(board(page)).toHaveCount(0);
 await expect(page.locator('#navigation-drawer .scene-open')).toHaveCount(6);expect(await where()).toEqual(before);
 await openButton(page).click();await cards(page).filter({hasText:'Bridge'}).click();
 await expect(board(page)).toHaveCount(0);await expect(page.locator('.pill-title')).toHaveText('Bridge');
});
test('dragging a card beside another reorders it, says so on the board, and stays on the board',async({page})=>{
 await openButton(page).click();const to=(await card(page,'Meeting').boundingBox())!;
 await carry(page,card(page,'Arrival'),to.x+to.width*.8,to.y+60);
 await expect(page.locator('.sheet-held-place')).toHaveText('After “Meeting”');
 const bar=(await page.locator('.sheet-drop-bar').boundingBox())!,held=(await page.locator('.sheet-held').boundingBox())!;
 expect(bar.height).toBeGreaterThan(bar.width*5);expect(bar.x).toBeGreaterThan(to.x+to.width-24);
 expect(held.x>bar.x+bar.width||held.x+held.width<bar.x).toBe(true);
 await page.mouse.up();
 await expect(cards(page)).toHaveText(['Meeting','Arrival','Bridge','Finale','Prelude','Afterword']);
 await expect(board(page).getByRole('status').first()).toContainText('Moved Arrival');await expect(board(page)).toBeVisible();
});
test('the empty space after a chapter’s last card means the end of that chapter',async({page})=>{
 await openButton(page).click();const last=(await card(page,'Bridge').boundingBox())!;
 await carry(page,card(page,'Arrival'),last.x+last.width+120,last.y+60);
 await expect(page.locator('.sheet-held-place')).toHaveText('End of “Middle”');await page.mouse.up();
 await expect(inChapter(page,'Middle')).toHaveText(['Bridge','Arrival']);
});
test('Escape drops a carried card first, then closes the board',async({page})=>{
 await openButton(page).click();const to=(await card(page,'Meeting').boundingBox())!;
 await carry(page,card(page,'Arrival'),to.x+to.width*.8,to.y+60);
 await page.keyboard.press('Escape');await expect(page.locator('.sheet-held')).toHaveCount(0);await page.mouse.up();
 await expect(board(page)).toBeVisible();await expect(cards(page)).toHaveText(['Arrival','Meeting','Bridge','Finale','Prelude','Afterword']);
 await page.keyboard.press('Escape');await expect(board(page)).toHaveCount(0);await expect(openButton(page)).toBeFocused();
});
test('no dragging needed: arrows walk the cards, Option and an arrow moves one, and the shortcut toggles the board',async({page})=>{
 await page.keyboard.press('Control+Shift+K');await expect(card(page,'Arrival').locator('.scene-open')).toBeFocused();
 await page.keyboard.press('ArrowRight');await expect(card(page,'Meeting').locator('.scene-open')).toBeFocused();
 await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowDown');await expect(card(page,'Bridge').locator('.scene-open')).toBeFocused();
 await page.keyboard.press('ArrowUp');await expect(card(page,'Arrival').locator('.scene-open')).toBeFocused();
 await page.keyboard.press('Alt+ArrowRight');await expect(cards(page)).toHaveText(['Meeting','Arrival','Bridge','Finale','Prelude','Afterword']);
 await expect(card(page,'Arrival').locator('.scene-open')).toBeFocused();
 await page.keyboard.press('Control+Shift+K');await expect(board(page)).toHaveCount(0);
});
test('a scene made on the board stays on the board, with the keyboard on its card',async({page})=>{
 await openButton(page).click();await board(page).getByRole('button',{name:'New scene',exact:true}).click();
 await page.getByLabel('Scene title').fill('The storeroom');await page.getByRole('button',{name:'Create scene',exact:true}).click();
 await expect(card(page,'The storeroom').locator('.scene-open')).toBeFocused();await expect(board(page)).toBeVisible();
});
test('large text keeps whole titles, big targets, and no accessibility faults',async({page})=>{
 await openButton(page).click();
 expect((await new AxeBuilder({page}).include('.corkboard').analyze()).violations).toEqual([]);
 await page.evaluate(()=>{document.documentElement.style.fontSize='250%';});
 for(const open of await cards(page).all()){
  const fit=await open.evaluate(node=>({wide:node.scrollWidth-node.clientWidth,size:Number.parseFloat(getComputedStyle(node).fontSize),tall:node.getBoundingClientRect().height}));
  expect(fit.wide).toBeLessThanOrEqual(1);expect(fit.size).toBeGreaterThanOrEqual(50);expect(fit.tall).toBeGreaterThanOrEqual(48);
 }
 expect(await board(page).evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(0);
});
test('in a narrow window the board opens over the navigator and closes back to it',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 const nav=page.getByRole('dialog',{name:'Navigation',exact:true});if(!await nav.isVisible())await page.locator('.navigation-toggle').click();
 await page.getByRole('button',{name:'Corkboard',exact:true}).click();await expect(board(page)).toBeVisible();
 expect(await board(page).evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(0);
 await cards(page).filter({hasText:'Meeting'}).click();await expect(board(page)).toHaveCount(0);await expect(page.locator('.pill-title')).toHaveText('Meeting');
});
