import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {keepWriting} from './heinlein';
test('@smoke failed output can be retried explicitly and changed writing starts a fresh capture',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/tests/browser/review-retry.html');await keepWriting(page);
 const writer=page.locator('.active-document-pane .cm-content');await expect(writer).toBeVisible();await page.evaluate(async()=>{await document.fonts.ready;});
 const shape=()=>writer.evaluate(n=>({text:n.textContent,width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height}));const before=await shape();
 await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door [data-choice="review"]').click();
 const panel=page.getByRole('region',{name:'Heinlein Review',exact:true});
 await panel.getByRole('button',{name:'Reopen saved review saved-failed'}).click();
 const retry=panel.getByRole('button',{name:'Retry failed chunks',exact:true});await expect(retry).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).retryFixture.state().attempts)).toBe(0);
 await expect(panel).toContainText('The completed assessment is preserved.');
 await retry.focus();await page.keyboard.press('Enter');await expect(retry).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).retryFixture.state().attempts)).toBe(1);
 expect(await shape()).toEqual(before);
 await expect(panel).toContainText('Invalid responses need another explicit retry');
 expect((await new AxeBuilder({page}).include('.heinlein-review-panel').analyze()).violations).toEqual([]);
 await retry.scrollIntoViewIfNeeded();await page.screenshot({path:`/tmp/heinlein-manual-retry-${info.project.name}.png`});
 await page.locator('button[aria-label="Close Heinlein"]:visible').click();await page.evaluate(()=>(window as any).retryFixture.acceptElsewhere());
 await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door [data-choice="review"]').click();
 await expect(panel.locator('.review-progress')).toContainText('1 decided');
 await panel.getByRole('button',{name:'Start a new review',exact:true}).click();await expect(panel).toContainText('Current text captured.');
 await panel.getByRole('button',{name:'Preview review',exact:true}).click();await expect(panel.getByRole('button',{name:'Run review',exact:true})).toBeEnabled();
 const state=await page.evaluate(()=>(window as any).retryFixture.state());expect(state.requests).toEqual([]);expect(state.previews[0].snapshots[0].source).toBe('Fresh current source after author approval.');expect(state.saved.edits[0].status).toBe('accepted');expect(state.attempts).toBe(1);
 expect(await shape()).toEqual(before);expect(errors).toEqual([]);
});

for(const action of ['repair','discard']) test(`source mismatch offers accessible ${action}`,async({page},info)=>{
 await page.goto('/tests/browser/review-retry.html');await keepWriting(page);
 await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door [data-choice="review"]').click();
 const panel=page.getByRole('region',{name:'Heinlein Review',exact:true});
 await panel.getByRole('button',{name:'Reopen saved review saved-failed'}).click();
 await page.evaluate(()=>(window as any).retryFixture.mismatch());
 const original=await page.evaluate(()=>JSON.stringify((window as any).retryFixture.state().documents));
 await panel.getByRole('button',{name:'Retry failed chunks',exact:true}).click();
 const recovery=panel.getByRole('region',{name:'Review recovery'});await expect(recovery).toBeVisible();
 await recovery.scrollIntoViewIfNeeded();
 expect((await new AxeBuilder({page}).include('.heinlein-review-panel').analyze()).violations).toEqual([]);
 for(const name of ['Repair review','Discard saved review']){const b=recovery.getByRole('button',{name,exact:true});const box=await b.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);}
 await page.screenshot({path:`/tmp/heinlein-recovery-choices-${info.project.name}.png`});
 const button=recovery.getByRole('button',{name:action==='repair'?'Repair review':'Discard saved review',exact:true});await button.focus();await page.keyboard.press('Enter');
 if(action==='repair') await expect(panel).toContainText('Current text captured.');
 else {const confirm=recovery.getByRole('button',{name:'Confirm discard saved review',exact:true});await expect(confirm).toBeFocused();await page.keyboard.press('Enter');await expect(panel).toBeHidden();expect(await page.evaluate(()=>(window as any).retryFixture.state().discarded)).toBe(true);}
 expect(await page.evaluate(()=>JSON.stringify((window as any).retryFixture.state().documents))).toBe(original);
 expect(await page.evaluate(()=>(window as any).retryFixture.state().requests)).toEqual([]);
});
