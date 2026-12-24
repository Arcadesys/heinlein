import {test,expect,type Page,type Locator} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
async function drag(page:Page,source:Locator,target:Locator,part=.8){const a=await source.boundingBox(),b=await target.boundingBox();await page.mouse.move(a!.x+a!.width/2,a!.y+a!.height/2);await page.mouse.down();await page.mouse.move(b!.x+b!.width/2,b!.y+b!.height*part,{steps:12});await page.mouse.up();}
test.beforeEach(async({page})=>{await page.goto('/tests/browser/library-pointer.html');await page.evaluate(()=>localStorage.removeItem('heinlein-pointer-fixture'));await page.reload();await expect(page.locator('.scene-open')).toHaveText(['Alpha','Beta','Gamma']);});
test('physical pointer reorder persists, suppresses accidental open, and ordinary clicks still open',async({page})=>{
 await expect(page.getByRole('button',{name:'Alpha',exact:true})).toHaveAttribute('draggable','false');
 await drag(page,page.getByRole('button',{name:'Alpha',exact:true}),page.getByRole('button',{name:'Beta',exact:true}));
 await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
 await expect(page.locator('#opened')).toBeEmpty();
 await page.reload();await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
 await page.getByRole('button',{name:'Beta',exact:true}).click();await expect(page.locator('#opened')).toHaveText('ms/b.md');
});
test('a drop on a sheet preview still reorders without opening it',async({page})=>{
 await drag(page,page.getByRole('button',{name:'Alpha',exact:true}),page.locator('.tree-scene[data-scene-id="b"] .scene-excerpt'));
 await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
 await expect(page.locator('#opened')).toBeEmpty();
 await page.reload();await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
});
test('pointer can move a scene into another chapter and reorder chapter groups',async({page})=>{
 await drag(page,page.getByRole('button',{name:'Alpha',exact:true}),page.getByRole('button',{name:'Ending',exact:true}));
 await expect(page.locator('.tree-group').filter({has:page.getByRole('button',{name:'Ending',exact:true})}).first().locator('.scene-open')).toHaveText(['Gamma','Alpha']);
 await drag(page,page.getByRole('button',{name:'Ending',exact:true}),page.getByRole('button',{name:'Opening',exact:true}),.1);
 await expect(page.locator('.tree-toggle')).toHaveText(['Ending','Opening']);
 await page.reload();await expect(page.locator('.tree-toggle')).toHaveText(['Ending','Opening']);
 await expect(page.locator('.scene-open')).toHaveText(['Gamma','Alpha','Beta']);
});
test('Escape cancels a pending drag without a write',async({page})=>{
 const a=await page.getByRole('button',{name:'Alpha',exact:true}).boundingBox(),b=await page.getByRole('button',{name:'Beta',exact:true}).boundingBox();
 await page.mouse.move(a!.x+30,a!.y+20);await page.mouse.down();await page.mouse.move(b!.x+30,b!.y+b!.height*.8,{steps:8});
 await expect(page.locator('#status')).toContainText('Release to move');
 await page.keyboard.press('Escape');await page.mouse.up();
 await expect(page.locator('.scene-open')).toHaveText(['Alpha','Beta','Gamma']);
 expect(await page.evaluate(()=>localStorage.getItem('heinlein-pointer-fixture'))).toBeNull();
});
test('keyboard move controls retain focus and accessible targets at enlarged text',async({page})=>{
 await page.evaluate(()=>{document.documentElement.style.fontSize='150%';});
 await page.locator('summary[aria-label="Actions for Alpha"]').click();
 await page.getByRole('group',{name:'Actions for Alpha'}).getByRole('button',{name:'Move later',exact:true}).click();
 await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
 await expect(page.getByRole('button',{name:'Alpha',exact:true})).toBeFocused();
 expect((await new AxeBuilder({page}).include('.drafting-panel').analyze()).violations).toEqual([]);
});
test('dropping in the existing position does not write',async({page})=>{
 await drag(page,page.getByRole('button',{name:'Alpha',exact:true}),page.getByRole('button',{name:'Beta',exact:true}),.1);
 await expect(page.locator('.scene-open')).toHaveText(['Alpha','Beta','Gamma']);
 expect(await page.evaluate(()=>localStorage.getItem('heinlein-pointer-fixture'))).toBeNull();
});
test('holding a drag at the edge scrolls a long library and Escape stops it',async({page})=>{
 await page.goto('/tests/browser/library-pointer.html?long');await expect(page.locator('.scene-open')).toHaveCount(33);
 const a=await page.getByRole('button',{name:'Alpha',exact:true}).boundingBox(),box=await page.locator('.drafting-panel').boundingBox();
 await page.mouse.move(a!.x+30,a!.y+20);await page.mouse.down();await page.mouse.move(a!.x+30,box!.y+box!.height-10,{steps:10});
 await expect.poll(()=>page.locator('.drafting-panel').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await page.keyboard.press('Escape');await page.mouse.up();
 expect(await page.evaluate(()=>localStorage.getItem('heinlein-pointer-fixture'))).toBeNull();
});
test('a lifted sheet names its destination, leaves its place marked, and shifts no row',async({page})=>{
 const rows=()=>page.locator('.tree-scene').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top));
 const before=await rows(),a=(await page.getByRole('button',{name:'Alpha',exact:true}).boundingBox())!,row=(await page.locator('.tree-scene[data-scene-id="b"] > .tree-row').boundingBox())!;
 await page.mouse.move(a.x+30,a.y+20);await page.mouse.down();
 // Down through the whole next sheet: the mark crosses from "stays" to "after" once and never goes back.
 const places:string[]=[];
 for(let y=row.y+2;y<row.y+row.height-1;y+=6){await page.mouse.move(a.x+30,y);places.push(await page.locator('.sheet-held-place').innerText());}
 expect(places.filter((place,i)=>place!==places[i-1])).toEqual(['Stays where it is','After “Beta”']);
 await expect(page.locator('.sheet-held-title')).toHaveText('Alpha');
 await expect(page.locator('.tree-scene[data-scene-id="a"]')).toHaveClass(/sheet-lifted/);
 const bar=(await page.locator('.sheet-drop-bar').boundingBox())!;expect(bar.height).toBeGreaterThanOrEqual(8);expect(Math.abs(bar.y+4-(row.y+row.height))).toBeLessThan(2);
 expect(await page.locator('.sheet-held-place').evaluate(node=>Number.parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(18);
 expect(await rows()).toEqual(before);
 await page.keyboard.press('Escape');await page.mouse.up();
 await expect(page.locator('.sheet-held, .sheet-drop-bar, .sheet-lifted')).toHaveCount(0);
 await expect(page.locator('.scene-open')).toHaveText(['Alpha','Beta','Gamma']);
});
test('a sheet can be carried up one place without reaching the top of its neighbour',async({page})=>{
 await drag(page,page.getByRole('button',{name:'Beta',exact:true}),page.locator('.tree-scene[data-scene-id="a"] .scene-excerpt'),.3);
 await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);
});
test('Option and an arrow move the focused sheet or chapter, keep focus, and explain the ends',async({page})=>{
 const alpha=page.getByRole('button',{name:'Alpha',exact:true});await alpha.focus();
 await page.keyboard.press('Alt+ArrowUp');await expect(page.locator('#status')).toContainText('already first here');
 await page.keyboard.press('Alt+ArrowDown');await expect(page.locator('.scene-open')).toHaveText(['Beta','Alpha','Gamma']);await expect(alpha).toBeFocused();
 await page.keyboard.press('Alt+ArrowUp');await expect(page.locator('.scene-open')).toHaveText(['Alpha','Beta','Gamma']);await expect(alpha).toBeFocused();
 await expect(page.locator('#opened')).toBeEmpty();
 await page.getByRole('button',{name:'Ending',exact:true}).focus();await page.keyboard.press('Alt+ArrowUp');await expect(page.locator('.tree-toggle')).toHaveText(['Ending','Opening']);
});
test('pressing and pulling on the ⋯ menu never picks up the sheet',async({page})=>{
 const menu=(await page.locator('summary[aria-label="Actions for Alpha"]').boundingBox())!;
 await page.mouse.move(menu.x+10,menu.y+10);await page.mouse.down();await page.mouse.move(menu.x-20,menu.y+90,{steps:6});
 await expect(page.locator('.sheet-held')).toHaveCount(0);await page.mouse.up();
});
