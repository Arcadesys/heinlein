import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {openHistory} from './heinlein';
for(const action of ['Accept note','Give direction','Chat about it']) {
  test(action+' from the reading overview',async({page},info)=>{
    await page.goto('/tests/browser/questions.html');
    await page.evaluate(()=>(window as any).questionsFixture.ready);
    const state=()=>page.evaluate(()=>(window as any).questionsFixture.state());
    const open=async()=>{
      await page.locator('.heinlein-launch:visible').first().click();
      await page.locator('.heinlein-door [data-choice="review"]').click();
    };
    await open();
    const pane=page.locator('.heinlein-review-panel');
    await pane.getByRole('button',{name:'Run review',exact:true}).click();
    await page.evaluate(()=>(window as any).questionsFixture.finishReviewWithFeedback(true));
    await expect(pane).toBeHidden();
    await open();
    const group=pane.locator('.review-feedback-list .editorial-note-actions').nth(2);
    const button=group.getByRole('button',{name:action,exact:true});
    await button.focus();
    await expect(button).toBeFocused();
    await expect(group.evaluate(e=>e.scrollWidth<=e.clientWidth)).resolves.toBe(true);
    if(action==='Give direction'){
      await group.scrollIntoViewIfNeeded();
      await page.screenshot({path:'/tmp/zoo-sync.ibSQdL/notes-'+info.project.name+'.png'});
      expect((await new AxeBuilder({page}).include('.editorial-note-actions').analyze()).violations).toEqual([]);
    }
    await button.press('Enter');
    if(action==='Give direction'){
      const input=group.getByRole('textbox');
      await expect(input).toBeFocused();
      await input.fill('Keep the quiet rain.');
      expect((await state()).sent).toBe(0);
      await group.getByText('Generate with my direction').click();
    }
    if(action==='Chat about it'){
      const draft=page.getByLabel('Your drafting question',{exact:true});
      await expect(draft).toHaveValue(/Make the rain sound more forceful/);
      await expect(draft).toHaveValue(/Rain tapped the glass roof/);
      expect((await state()).sent).toBe(0);
      expect(await page.evaluate(()=>Object.values(localStorage).some(v=>v.includes('Make the rain sound more forceful')))).toBe(true);
      await page.reload();
      await page.evaluate(()=>(window as any).questionsFixture.ready);
      await openHistory(page);
      await page.getByRole('button',{name:/^Editorial note — Make the rain/}).first().click();
      await expect(draft).toHaveValue(/Rain tapped the glass roof/);
      expect((await state()).sent).toBe(0);
    }else{
      await expect.poll(async()=>(await state()).sent).toBe(1);
      const request=(await state()).request;
      expect(request.question).toContain('Make the rain sound more forceful');
      if(action==='Give direction')expect(request.question).toContain('Keep the quiet rain.');
      await page.evaluate(()=>(window as any).questionsFixture.finish());
    }
    const data=await state();
    expect(data.source).toBe(data.original);
    expect(data.applied).toBe(0);
  });
}

test('local packet checks the saved source before proposing a fix',async({page})=>{
  await page.goto('/tests/browser/questions.html');
  await page.evaluate(()=>(window as any).questionsFixture.ready);
  await page.locator('.heinlein-launch:visible').first().click();
  await page.locator('.heinlein-door [data-choice="review"]').click();
  const box=page.locator('.review-packet');
  await box.locator('summary').click();
  const source=await page.evaluate(()=>(window as any).questionsFixture.state().source);
  const {createHash}=await import('node:crypto');
  const note={kind:'Question',note:'Could we hear the rain?',chapter:'Station',path:'sample-scene.md',passage:'Rain tapped the glass roof.',sourceHash:createHash('sha256').update(source).digest('hex')};
  const packet={format:'heinlein-review-1',title:'Train',notes:[{...note,sourceHash:'0'.repeat(64)},note]};
  await box.locator('input').setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
  await box.getByText('Accept note',{exact:true}).click();
  await expect(box.getByText(/does not match/)).toBeVisible();
  expect(await page.evaluate(()=>(window as any).questionsFixture.state().sent)).toBe(0);
  await box.locator('select').selectOption('1');
  await box.getByText('Accept note',{exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).questionsFixture.state().sent)).toBe(1);
  expect(await page.evaluate(()=>(window as any).questionsFixture.state().request.question)).toContain('Could we hear the rain?');
});
