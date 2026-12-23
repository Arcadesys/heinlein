import {openMore,unfoldMore} from './heinlein';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const activate = async (l: import('@playwright/test').Locator) => { if(!await l.isVisible()){const nav=l.page().getByRole('dialog',{name:'Navigation'});if(await nav.isVisible())await l.page().keyboard.press('Escape');await l.page().getByRole('button',{name:'More actions'}).click();await unfoldMore(l.page());} await l.focus(); await l.page().keyboard.press('Enter'); };
const writing = (p: import('@playwright/test').Page) => p.locator('.standalone-editor .cm-content');
test('start without setup, local keep/restart/find/resume/discard/restore by keyboard', {tag: '@smoke'}, async ({ page }) => {
    await page.goto('/tests/browser/standalone.html');
    await expect(writing(page)).toBeVisible();
    await expect(writing(page)).toBeFocused();
    expect(await page.evaluate(() => (window as any).draftFixture.calls.map((c: any) => c.kind))).toEqual(['list']);
    await page.keyboard.insertText('First — 🐺 e\u0301 story.');
    await activate(page.getByRole('button', { name: 'Keep on this Mac', exact: true }));
    await expect(page.locator('.standalone-page [role=status]')).toHaveText('Kept on this Mac');
    await page.reload();
    await expect(writing(page)).toContainText('First — 🐺 e\u0301 story.');
    await activate(page.getByRole('button', { name: 'New draft', exact: true }).first());
    await expect(writing(page)).toHaveText('');
    await page.keyboard.insertText('Second independent draft');
    await activate(page.getByRole('button', { name: 'Keep on this Mac', exact: true }));
    await activate(page.getByRole('button', { name: 'Drafts', exact: true }).first());
    const list = page.getByRole('dialog', { name: 'Drafts on this Mac' });
    await expect(list).toContainText('First —');
    await activate(list.getByRole('button', { name: /First —/ }));
    await expect(writing(page)).toContainText('First —');
    await activate(page.getByText('Draft actions', { exact: true }));
    page.once('dialog', d => d.dismiss());
    await activate(page.getByRole('button', { name: 'Remove draft…' }));
    await expect(writing(page)).toContainText('First —');
    page.once('dialog', d => d.accept());
    await activate(page.getByRole('button', { name: 'Remove draft…' }));
    await expect(writing(page)).toHaveText('');
    await page.reload();
    await activate(page.getByRole('button', { name: 'Drafts', exact: true }).first());
    await expect(list).toContainText('Discarded drafts');
    await activate(list.getByRole('button', { name: /First —/ }));
    await activate(page.getByRole('button', { name: 'Restore draft', exact: true }));
    await expect(writing(page)).toContainText('First —');
    await expect(writing(page)).toHaveAttribute('contenteditable', 'true');
    expect(await page.evaluate(() => (window as any).draftFixture.calls.every((c: any) => ['list', 'open', 'release', 'restore'].includes(c.kind)))).toBe(true);
});
test('200 percent narrow writing, labelled placement, exact preview/cancel/copy and accessible focus', async ({ page }) => {
    await page.goto('/tests/browser/standalone.html');
    await expect(writing(page)).toBeFocused();
    await activate(page.getByRole('button',{name:/^Appearance/}));
    await activate(page.getByRole('button',{name:'High contrast',exact:true}));
    await page.keyboard.press('Escape');
    await writing(page).focus();
    await expect(page.locator('html')).toHaveAttribute('data-theme','contrast');
    for (let i = 0; i < 5; i++)
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+=' : 'Control+=');
    await expect(page.locator('html')).toHaveAttribute('data-zoom', '200');
    await page.keyboard.insertText('Exact — text 🐺');
    await activate(page.getByRole('button', { name: 'Keep on this Mac', exact: true }));
    const area = page.locator('.standalone-page');
    expect(await area.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    if (test.info().project.name === 'narrow')
        await page.screenshot({ path: '/tmp/heinlein-standalone-320-200.png', fullPage: true });
    const keep=page.getByRole('button',{name:'Keep on this Mac',exact:true});
    if(await page.locator('.navigation-toggle').getAttribute('aria-expanded')==='true')await page.keyboard.press('ControlOrMeta+\\');
    await keep.focus();await keep.scrollIntoViewIfNeeded();
    expect(await keep.evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===e;})).toBe(true);
    const editorBox = await writing(page).boundingBox();
    expect(editorBox!.height).toBeGreaterThan(100);
    for (const b of await page.locator('.standalone-toolbar > button').all()) {
        expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await new AxeBuilder({ page }).include('.standalone-page').analyze()).violations).toEqual([]);
    await activate(page.getByRole('button', { name: 'Choose a destination…' }));
    const d = page.getByRole('dialog', { name: 'Choose a destination', exact: true });
    await expect(d).toContainText('independent copy');
    await d.getByLabel('Destination type').selectOption('existingProject');
    await activate(d.getByRole('button', { name: 'Choose location and preview…' }));
    await expect(d.locator('pre')).toHaveText('Exact — text 🐺');
    expect(await d.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).include('.standalone-dialog').analyze()).violations).toEqual([]);
    await activate(d.getByRole('button', { name: 'Cancel', exact: true }));
    await expect(writing(page)).toBeFocused();
    await expect(writing(page)).toHaveText('Exact — text 🐺');
    await activate(page.getByRole('button', { name: 'Choose a destination…' }));
    await activate(d.getByRole('button', { name: 'Choose location and preview…' }));
    page.once('dialog', dialog => dialog.accept());
    await activate(d.getByRole('button', { name: 'Place copy…' }));
    await expect(d).toContainText('Your original stays here');
    await activate(d.getByRole('button', { name: 'Keep editing original' }));
    await expect(writing(page)).toBeFocused();
    await page.keyboard.insertText(' newer');
    await activate(page.getByRole('button', { name: 'Keep on this Mac', exact: true }));
    await expect(writing(page)).toContainText('newer');
    expect(await page.evaluate(() => (window as any).draftFixture.externalCalls)).toEqual([]);
    const saved = await page.evaluate(() => [...(window as any).draftFixture.records.values()][0]);
    expect(saved.placements).toHaveLength(1);
    expect(saved.text).toContain('newer');
    expect(saved.placements[0].sourceRevision).toBeLessThan(saved.revision);
});
test('failed keep blocks normal close and explicit retry succeeds without losing writing', async ({ page }) => {
    await page.goto('/tests/browser/standalone.html');
    await expect(writing(page)).toBeFocused();
    await page.keyboard.insertText('Unsaved — buffer');
    await page.evaluate(() => (window as any).draftFixture.failNextSave());
    await page.evaluate(() => (window as any).draftFixture.close());
    await expect(page.locator('.standalone-page [role=status]')).toContainText('Not kept yet');
    expect(await page.evaluate(() => (window as any).draftFixture.dirty)).toBe(true);
    await expect(writing(page)).toHaveText('Unsaved — buffer');
    await activate(page.getByRole('button', { name: 'Retry keeping on this Mac' }));
    await expect(page.locator('.standalone-page [role=status]')).toHaveText('Kept on this Mac');
    expect(await page.evaluate(() => (window as any).draftFixture.dirty)).toBe(false);
});
test('project navigation first keeps standalone text and Drafts returns to the independent original', async ({ page }) => {
    await page.goto('/tests/browser/standalone.html');
    await expect(writing(page)).toBeFocused();
    await page.keyboard.insertText('Original standalone — exact');
    await page.evaluate(() => (window as any).openSyntheticProject());
    await expect(page.locator('.markdown-editor .cm-content')).toHaveText('placed text');
    expect(await page.evaluate(() => [...(window as any).draftFixture.records.values()][0].text)).toBe('Original standalone — exact');
    await activate(page.getByRole('button', { name: 'Drafts', exact: true }).first());
    await activate(page.getByRole('dialog', { name: 'Drafts on this Mac' }).getByRole('button', { name: /Original standalone/ }));
    await expect(writing(page)).toHaveText('Original standalone — exact');
    await expect(page.locator('.pill-scene')).toHaveText('Untitled draft');
});
test('Open placed text copy grants only the returned session and leaves the original findable',async({page})=>{
 await page.goto('/tests/browser/standalone.html');await expect(writing(page)).toBeFocused();await page.keyboard.insertText('Original kept — text');await activate(page.getByRole('button',{name:'Choose a destination…'}));const d=page.getByRole('dialog',{name:'Choose a destination',exact:true});await activate(d.getByRole('button',{name:'Choose location and preview…'}));page.once('dialog',dialog=>dialog.accept());await activate(d.getByRole('button',{name:'Place copy…'}));await page.evaluate(()=>(window as any).draftFixture.setCopyPath('placed.txt'));await activate(d.getByRole('button',{name:'Open placed copy',exact:true}));await expect(page.locator('.markdown-editor .cm-content')).toHaveAttribute('contenteditable','true');await expect(page.locator('.page-title')).toHaveText('placed.txt');expect(await page.evaluate(()=>[...(window as any).draftFixture.records.values()][0].text)).toBe('Original kept — text');expect(await page.evaluate(()=>(window as any).draftFixture.externalCalls)).toEqual([]);
});
test('saved draft selection preserves dirty project writing across keep-editing and failed-save refusal',async({page})=>{
 await page.goto('/tests/browser/standalone.html');await expect(writing(page)).toBeFocused();await page.keyboard.insertText('Saved standalone — original');await activate(page.getByRole('button',{name:'Keep on this Mac',exact:true}));await page.evaluate(()=>(window as any).openSyntheticProject());const project=page.locator('.markdown-editor .cm-content');await expect(project).toHaveText('placed text');await page.evaluate(()=>(window as any).projectFixture.failWrites=true);await project.focus();await page.keyboard.insertText('UNSAVED 🐺 — ');
 const saved=async()=>{await activate(page.getByRole('button',{name:'Drafts',exact:true}).first());await activate(page.getByRole('dialog',{name:'Drafts on this Mac'}).getByRole('button',{name:/Saved standalone/}));};
 await saved();const guard=page.getByRole('dialog',{name:'Unsaved changes',exact:true});await expect(guard).toBeVisible();await activate(guard.getByRole('button',{name:'Keep editing',exact:true}));await expect(project).toContainText('UNSAVED 🐺 —');expect(await page.evaluate(()=>(window as any).draftFixture.calls.filter((c:any)=>c.kind==='open').length)).toBe(0);await activate(page.getByRole('dialog',{name:'Drafts on this Mac'}).getByRole('button',{name:'Back to writing'}));
 await saved();await expect(guard).toBeVisible();await activate(guard.getByRole('button',{name:'Save and continue',exact:true}));await expect(guard).not.toBeVisible();await expect(project).toContainText('UNSAVED 🐺 —');expect(await page.evaluate(()=>(window as any).draftFixture.calls.filter((c:any)=>c.kind==='open').length)).toBe(0);await activate(page.getByRole('dialog',{name:'Drafts on this Mac'}).getByRole('button',{name:'Back to writing'}));
 await page.evaluate(()=>(window as any).projectFixture.failWrites=false);await saved();await expect(guard).toBeVisible();await activate(guard.getByRole('button',{name:'Save and continue',exact:true}));await expect(writing(page)).toHaveText('Saved standalone — original');expect(await page.evaluate(()=>(window as any).projectFixture.savedText)).toContain('UNSAVED 🐺 —');
});

test('Cmd+N keeps writing and opens a focused blank Markdown draft with discoverable keyboard help',async({page})=>{
  await page.goto('/tests/browser/standalone.html');await expect(writing(page)).toBeFocused();
  const appearance=page.getByRole('button',{name:/^Appearance/});
  await activate(appearance);await activate(page.getByRole('button',{name:'High contrast',exact:true}));await page.keyboard.press('Escape');
  // The native dialog close event restores focus asynchronously. Finish that
  // transition before beginning a separate keyboard action in the editor.
  await expect(page.getByRole('button',{name:'More actions'})).toBeFocused();
  for(let i=0;i<5;i++)await page.keyboard.press('Meta+=');
  await expect(page.locator('html')).toHaveAttribute('data-zoom','200');
  await writing(page).focus();await page.keyboard.insertText('Keyboard draft — café 🦊');
  await page.keyboard.press('Meta+n');await expect(writing(page)).toHaveText('');await expect(writing(page)).toBeFocused();
  expect(await page.evaluate(()=>[...(window as any).draftFixture.records.values()].map((d:any)=>d.text))).toEqual(['Keyboard draft — café 🦊']);
  expect(await page.evaluate(()=>(window as any).draftFixture.externalCalls)).toEqual([]);
  await openMore(page);const newDraft=page.locator('button[aria-keyshortcuts="Meta+N Control+N"]');await expect(newDraft).toHaveAccessibleName('New draft');await page.keyboard.press('Escape');await writing(page).focus();
  await page.keyboard.insertText('Second draft');await page.keyboard.press('Control+n');await expect(writing(page)).toHaveText('');await expect(writing(page)).toBeFocused();
  await page.keyboard.press('Meta+/');const help=page.getByRole('dialog',{name:'Keyboard shortcuts'});await expect(help).toContainText('New standalone draft');
  const layout=await help.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth,overflow:[...e.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>e.getBoundingClientRect().right+1).map(n=>({tag:n.tagName,text:n.textContent?.slice(0,40),width:n.getBoundingClientRect().width}))}));
  expect(layout.scroll,JSON.stringify(layout)).toBeLessThanOrEqual(layout.client+1);
  expect((await new AxeBuilder({page}).include('.help-sheet').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');await writing(page).focus();await expect(writing(page)).toBeFocused();
  expect((await new AxeBuilder({page}).include('.standalone-page').analyze()).violations).toEqual([]);
});

test('immediate Escape then Cmd+N retains kept writing and new editor focus',async({page})=>{
  await page.goto('/tests/browser/standalone.html');await expect(writing(page)).toBeFocused();
  await page.keyboard.insertText('Already kept — café 🦊');await activate(page.getByRole('button',{name:'Keep on this Mac',exact:true}));
  await expect(page.locator('.standalone-page [role=status]')).toHaveText('Kept on this Mac');
  await activate(page.getByRole('button',{name:/^Appearance/}));
  // No wait for the asynchronous close event between these user actions.
  await page.keyboard.press('Escape');await page.keyboard.press('Meta+n');
  await expect(writing(page)).toHaveText('');await expect(writing(page)).toBeFocused();
  expect(await page.evaluate(()=>[...(window as any).draftFixture.records.values()].map((d:any)=>d.text))).toEqual(['Already kept — café 🦊']);
  expect(await page.evaluate(()=>(window as any).draftFixture.externalCalls)).toEqual([]);
});

test('wide standalone editors use the existing gutter without changing source or reading layout',async({page})=>{
  await page.setViewportSize({width:3200,height:1000});
  await page.goto('/tests/browser/standalone.html');await expect(writing(page)).toBeFocused();
  await page.keyboard.insertText('A standalone draft — with agents beside it.\n\nThe writing width stays unchanged.');
  await activate(page.getByRole('button',{name:'Keep on this Mac',exact:true}));
  const sourceBox=await writing(page).boundingBox(),source=await writing(page).textContent();
  await activate(page.locator('.heinlein-launch:visible').first());await activate(page.locator('.heinlein-door [data-choice="ask"]'));
  await expect(page.locator('.conversation-rail-dock')).toBeVisible();
  await expect(page.locator('.conversation-rail-dialog')).not.toBeVisible();
  expect(await writing(page).boundingBox()).toEqual(sourceBox);expect(await writing(page).textContent()).toBe(source);
  await activate(page.locator('button[aria-label="Close Heinlein"]:visible'));
  await activate(page.getByRole('button',{name:'Reading',exact:true}));
  const reader=page.getByRole('region',{name:'Draft reading view'}),readingBox=await reader.boundingBox();
  await activate(page.locator('.heinlein-launch:visible').first());await activate(page.locator('.heinlein-door [data-choice="ask"]'));
  await expect(page.locator('.conversation-rail-dock')).toBeVisible();
  await expect(page.locator('.conversation-rail-dialog')).not.toBeVisible();
  expect(await reader.boundingBox()).toEqual(readingBox);
  expect(await page.evaluate(()=>(window as any).draftFixture.externalCalls)).toEqual([]);
});
