import {test,expect,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
/** A writer's own summary on a scene's card, saved in that scene's file. */
const board=(page:Page)=>page.locator('dialog.corkboard');
const card=(page:Page,title:string)=>board(page).locator('.tree-scene').filter({has:page.getByRole('button',{name:title,exact:true})});
const openBoard=(page:Page)=>page.locator('#navigation-drawer').getByRole('button',{name:'Corkboard',exact:true}).click();
const box=(page:Page)=>page.getByLabel('What happens in this scene?');
const save=(page:Page)=>page.getByRole('button',{name:'Save summary',exact:true});
const files=(page:Page):Promise<Record<string,string>>=>page.evaluate(()=>({...(window as any).regression.fixture.documents['local-a']}));
const pathOf=async(page:Page,title:string)=>(await card(page,title).locator('.scene-excerpt').getAttribute('data-path'))!;
async function write(page:Page,title:string,text:string){await card(page,title).locator('.card-summary-edit').click();await box(page).fill(text);await save(page).click();}
let errors:string[]=[];
test.skip(()=>test.info().project.name==='narrow','Sets its own window sizes.');
test.beforeEach(async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/tests/browser/regression.html');await page.locator('.project-switcher').click();
 await page.getByRole('button',{name:'Open Novel A',exact:true}).click();await expect(page.locator('.project-library')).not.toBeVisible();
 await page.locator('#navigation-drawer').getByText('Arrival',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Arrival');
});
test.afterEach(()=>expect(errors).toEqual([]));

test('a summary for a scene that is not open changes only that scene’s file, and clearing it restores every byte',async({page})=>{
 await openBoard(page);const path=await pathOf(page,'Meeting'),before=await files(page),opening=await card(page,'Meeting').locator('.scene-excerpt').textContent();
 await write(page,'Meeting','Marlo lies: "I was never here."');
 await expect(card(page,'Meeting').locator('.scene-excerpt')).toHaveText('Summary: Marlo lies: "I was never here."');
 await expect(card(page,'Meeting').locator('.card-summary-edit')).toBeFocused();await expect(card(page,'Meeting').locator('.card-summary-edit')).toHaveText('Edit summary');
 expect(await files(page)).toEqual({...before,[path]:`---\r\nsynopsis: "Marlo lies: \\"I was never here.\\""\r\n---\r\n${before[path]}`});
 await page.keyboard.press('Escape');await expect(page.locator('#navigation-drawer .scene-excerpt.is-summary')).toHaveCount(1);await expect(page.locator('.pill-title')).toHaveText('Arrival');
 await openBoard(page);await write(page,'Meeting','');await expect(card(page,'Meeting').locator('.scene-excerpt')).toHaveText(opening!);expect(await files(page)).toEqual(before);
});
test('a summary for the open scene saves with it, and neither the page nor the cursor moves',async({page})=>{
 await page.evaluate(()=>(window as any).regression.select('counted'));await page.keyboard.type('checked');
 const look=()=>page.evaluate(()=>{const p=[...document.querySelectorAll('.cm-line')].find(n=>n.textContent!.startsWith('Marlo'))!.getBoundingClientRect();return[p.x,p.y,p.width];});
 const before=await look();await openBoard(page);const path=await pathOf(page,'Arrival');await write(page,'Arrival','The ferry is late.');
 await expect(card(page,'Arrival').locator('.scene-excerpt')).toHaveText('Summary: The ferry is late.');
 expect((await files(page))[path]).toBe('---\nsynopsis: "The ferry is late."\n---\nThe ferry came in late, as it always did.\n\nMarlo checked the crates twice.\n');
 await page.locator('.corkboard').getByRole('button',{name:'Write',exact:true}).click();expect(await look()).toEqual(before);
 await page.locator('.cm-content').focus();await page.keyboard.type('!');await expect(page.locator('.cm-content')).toContainText('Marlo checked! the crates twice.');
});
test('when a save fails, the words stay in the box and the card keeps what is on disk',async({page})=>{
 await openBoard(page);const before=await files(page);await page.evaluate(()=>(window as any).regression.fixture.setFailSave(true));
 await write(page,'Meeting','Do not lose this');await expect(page.locator('.card-summary-dialog').getByRole('alert')).toBeVisible();await expect(box(page)).toHaveValue('Do not lose this');
 await expect(card(page,'Meeting').locator('.is-summary')).toHaveCount(0);expect(await files(page)).toEqual(before);
 await page.evaluate(()=>(window as any).regression.fixture.setFailSave(false));await box(page).press('Control+Enter');
 await expect(card(page,'Meeting').locator('.scene-excerpt')).toHaveText('Summary: Do not lose this');
});
test('the ⋯ menu offers it in the sidebar, and a chapter page asks for the scene by itself',async({page})=>{
 const nav=page.locator('#navigation-drawer');await nav.getByText('Middle',{exact:true}).click();await expect(page.locator('.pill-title')).toHaveText('Middle');
 const row=nav.locator('.tree-scene').filter({has:page.getByRole('button',{name:'Bridge',exact:true})}),before=await files(page);
 await row.locator('.row-menu > summary').click();await page.getByRole('button',{name:'Summary…',exact:true}).click();
 await box(page).fill('They cross.');await save(page).click();await expect(page.getByRole('alert').filter({hasText:'Open the scene by itself'})).toBeVisible();
 await expect(box(page)).toHaveValue('They cross.');expect(await files(page)).toEqual(before);
});
test('large text fits, the button is a big target that never starts a drag, and there are no accessibility faults',async({page})=>{
 await openBoard(page);await write(page,'Meeting','Marlo and Ines agree on a price, and neither of them means to pay it.');
 const edit=card(page,'Meeting').locator('.card-summary-edit'),at=(await edit.boundingBox())!;expect(at.height).toBeGreaterThanOrEqual(48);
 await page.mouse.move(at.x+20,at.y+20);await page.mouse.down();await page.mouse.move(at.x+260,at.y+60,{steps:6});await expect(page.locator('.sheet-held')).toHaveCount(0);await page.mouse.up();await expect(board(page)).toBeVisible();
 expect((await new AxeBuilder({page}).include('.corkboard').analyze()).violations).toEqual([]);
 await page.evaluate(()=>{document.documentElement.style.fontSize='250%';});expect(await board(page).evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(0);
 await edit.click();const dialog=page.locator('.card-summary-dialog');await expect(box(page)).toBeFocused();expect(await dialog.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
 expect((await new AxeBuilder({page}).include('.card-summary-dialog').analyze()).violations).toEqual([]);
});
