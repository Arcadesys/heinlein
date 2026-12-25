import {moreDoor,openMenu} from './heinlein';
import {expect,test,type Page} from '@playwright/test';

async function open(page:Page){
 await page.goto('/tests/browser/regression.html');
 await page.locator('.project-switcher').click();await page.getByRole('button',{name:'Open Novel A',exact:true}).click();
 await page.locator('#navigation-drawer').getByRole('button',{name:'Arrival',exact:true}).click();
 await expect(page.locator('.pill-title')).toHaveText('Arrival');
}
const lines=(page:Page)=>page.locator('.cm-content').first().evaluate(el=>[...el.querySelectorAll('.cm-line')].map(line=>{const box=line.getBoundingClientRect();return[Math.round(box.x),Math.round(box.y),Math.round(box.width),Math.round(box.height)];}));

test.describe('calm menu',{tag:'@regression'},()=>{
 for(const zoom of ['100','200'])test(`More is large rows of icon and name, and the page stays put, at ${zoom}%`,async({page})=>{
  await page.setViewportSize({width:1440,height:900});await open(page);
  await page.evaluate(zoom=>{document.documentElement.dataset.zoom=zoom;},zoom);await page.waitForTimeout(100);
  const before=await lines(page);
  const more=moreDoor(page);await openMenu(page);
  const menu=page.getByRole('dialog',{name:'More actions',exact:true});
  await menu.getByRole('button',{name:'Show all commands',exact:true}).click();
  await expect(menu.getByRole('button',{name:'Undo',exact:true})).toBeVisible();
  expect(await lines(page)).toEqual(before);
  const rows=await menu.locator('.more-group-main > button:visible').evaluateAll(nodes=>nodes.map(node=>{
   const style=getComputedStyle(node);
   return{name:node.textContent,icon:(node as HTMLElement).dataset.icon??'',height:(node as HTMLElement).offsetHeight,size:parseFloat(style.fontSize),clipped:node.scrollWidth>node.clientWidth+1};
  }));
  expect(rows.length).toBeGreaterThan(12);
  for(const row of rows){
   expect(row.icon,`${row.name} has an icon`).not.toBe('');expect(row.name?.trim(),`${row.icon} has words`).not.toBe('');
   expect(row.height).toBeGreaterThanOrEqual(48);expect(row.size).toBeGreaterThanOrEqual(zoom==='200'?36:18);expect(row.clipped,`${row.name} fits`).toBe(false);
  }
  expect(await menu.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(0);
  // The closing X stays in the top right corner however far the list is scrolled.
  await menu.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const corner=await menu.evaluate(el=>{const box=el.getBoundingClientRect(),x=el.querySelector('.workspace-actions-close')!.getBoundingClientRect();return{right:box.right-x.right,top:x.top-box.top};});
  expect(corner.right).toBeLessThan(60);expect(corner.top).toBeGreaterThanOrEqual(0);expect(corner.top).toBeLessThan(60);
  // A press beside the menu closes it and hands the keyboard back to Find or do, which led to it.
  await page.mouse.click(3,890);await expect(menu).toHaveCount(0);await expect(more).toBeFocused();
 });

 test('the bar keeps every name in a narrow window, in no more than two lines',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await open(page);await page.setViewportSize({width:640,height:800});
  const buttons=page.locator('.status-pill button:visible');
  await expect(buttons).toHaveText(['Home','Plan','Write','Edit','Navigation','Reading','Heinlein',/^Find or do/]);
  expect(new Set(await buttons.evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().y)))).size).toBeLessThanOrEqual(2);
 });
});
