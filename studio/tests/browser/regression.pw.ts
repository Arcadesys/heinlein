import {openNavigation,openMore,showControls,openMenu} from './heinlein';
import {test,expect,type Page} from '@playwright/test';
/**
 * Core-flow regression suite (@regression). One synthetic project ("Novel A") with
 * chapters and scenes that persist in sessionStorage, so a reload is a real reopen.
 * The AI provider is a recording mock in regression.fixture.ts, and every test fails
 * if the page tries to reach any host other than the local dev server.
 *
 * Covers: the project model (chapters, scenes, reading order, reopen), editing and
 * saving, the highlight box, author notes and "Have Heinlein address notes", Ask,
 * Revise with Accept / Keep mine, and the shortcut sheet.
 */
const scene='ms/arrival.md';
const opening='The ferry came in late, as it always did.\n\nMarlo counted the crates twice.\n';
type Call={kind:'ask'|'revise';question:string;notesOnly:boolean;target?:{selectedText:string}};

const stored=(page:Page,path=scene)=>page.evaluate(path=>(window as any).regression.fixture.documents['local-a'][path] as string|undefined,path);
const providerCalls=(page:Page)=>page.evaluate(()=>(window as any).regression.providerCalls as Call[]);
const select=(page:Page,text:string)=>page.evaluate(text=>(window as any).regression.select(text),text);
const editor=(page:Page)=>page.locator('.cm-content');
const saveState=(page:Page)=>page.locator('.pill-save');
const drawer=(page:Page)=>page.locator('#navigation-drawer');

async function openProject(page:Page){
 await page.locator('.project-switcher').click();
 await page.getByRole('button',{name:'Open Novel A',exact:true}).click();
 await expect(page.locator('.project-library')).not.toBeVisible();
 await expect(drawer(page).getByRole('button',{name:'Opening',exact:true})).toBeVisible();
}
async function openScene(page:Page,title:string){
 await drawer(page).getByText(title,{exact:true}).click();
 await expect(page.locator('.pill-title')).toHaveText(title);
 await expect(editor(page)).toBeVisible();
}
async function typeAtEnd(page:Page,text:string){
 await editor(page).focus();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText(text);
}
async function save(page:Page){
 await page.keyboard.press('ControlOrMeta+S');
 await expect(saveState(page)).toHaveAttribute('aria-label','Saved on this Mac');
}

test.describe('core regression',{tag:'@regression'},()=>{
 test.skip(({viewport})=>(viewport?.width??0)<600,'Core flows run at desktop width; narrow layout has its own specs.');
 let errors:string[]=[],offline:string[]=[];
 test.beforeEach(async({page,baseURL})=>{
  errors=[];offline=[];
  page.on('pageerror',error=>errors.push(error.message));
  const local=new URL(baseURL!).host;
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.protocol==='data:'||url.protocol==='blob:'||url.host===local)return route.continue();offline.push(url.href);return route.abort();});
  if(process.env.HEINLEIN_CPU_THROTTLE){const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.HEINLEIN_CPU_THROTTLE)});}
  await page.goto('/tests/browser/regression.html');
  await expect(page.locator('.project-switcher')).toBeVisible();
 });
 test.afterEach(async({page},info)=>{
  // CI artifacts can be hard to reach: print what the writer would see when a test fails.
  if(info.status!==info.expectedStatus)console.log(`[regression diagnostics] ${info.title}\n`+await page.evaluate(()=>JSON.stringify({
   project:document.querySelector('.project-switcher')?.textContent,status:[...document.querySelectorAll('.status')].map(e=>e.textContent).filter(Boolean),
   drawer:(document.querySelector('#navigation-drawer') as HTMLElement|null)?.innerText.slice(0,800),
   buttons:[...document.querySelectorAll('button')].filter(e=>(e as HTMLElement).offsetParent).map(e=>e.getAttribute('aria-label')||e.textContent?.trim()).slice(0,80),
  },null,1)).catch(error=>String(error)));
  expect(offline,'no request may leave the local dev server').toEqual([]);
  expect(errors,'no uncaught page errors').toEqual([]);
 });

 test('project model: chapters and scenes appear in reading order and open their exact text',async({page})=>{
  await openProject(page);
  const groups=drawer(page).locator('.tree-toggle[data-group-id]');
  await expect(groups).toHaveText(['Opening','Middle','Empty chapter','Ending']);
  const manuscript=await page.evaluate(()=>(window as any).regression.fixture.manuscripts['local-a']);
  expect(manuscript.scenes.map((s:{title:string})=>s.title)).toEqual(['Prelude','Arrival','Meeting','Bridge','Finale','Afterword']);
  for(const title of ['Prelude','Arrival','Meeting','Bridge','Finale','Afterword'])await expect(drawer(page).getByText(title,{exact:true})).toBeVisible();
  await openScene(page,'Arrival');
  await expect(editor(page)).toContainText('The ferry came in late, as it always did.');
  await expect(saveState(page)).toHaveAttribute('aria-label','Saved on this Mac');
  await openScene(page,'Bridge');
  // Decomposed é (e + combining accent) must reach the editor byte-for-byte.
  await expect(editor(page)).toContainText('Bridge — e\u0301 🦊');
  expect(await page.evaluate(()=>document.querySelector('.cm-content')!.textContent)).toContain('e\u0301');
 });

 test('editing: typed words save to the scene file and survive reopening the app',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await typeAtEnd(page,'Rain fell on the pier — 🦊.');
  await expect(saveState(page)).toHaveAttribute('aria-label','Unsaved changes');
  expect(await stored(page)).toBe(opening);
  await save(page);
  expect(await stored(page)).toBe(`${opening}Rain fell on the pier — 🦊.`);
  await page.reload();
  await expect(page.locator('.project-switcher')).toContainText('Novel A');
  await openScene(page,'Arrival');
  await expect(editor(page)).toContainText('Rain fell on the pier — 🦊.');
  await expect(saveState(page)).toHaveAttribute('aria-label','Saved on this Mac');
 });

 test('editing: undo and redo restore exact text',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await typeAtEnd(page,'Undo me.');
  await expect(editor(page)).toContainText('Undo me.');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(editor(page)).not.toContainText('Undo me.');
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(editor(page)).toContainText('Undo me.');
 });

 test('saving: a failed save keeps the writing on screen and leaves the file untouched',async({page})=>{
  await page.goto('/tests/browser/regression.html?save-failure');
  await openProject(page);await openScene(page,'Arrival');
  await typeAtEnd(page,'Do not lose this.');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(saveState(page)).not.toHaveAttribute('aria-label','Saved on this Mac');
  await expect(editor(page)).toContainText('Do not lose this.');
  expect(await stored(page)).toBe(opening);
 });

 test('project model: a new chapter and a new scene are written to the manuscript and persist',async({page})=>{
  await openProject(page);
  await drawer(page).getByRole('button',{name:'New chapter',exact:true}).click();
  await page.locator(':focus').fill('Storm');
  await page.getByRole('button',{name:'Create chapter',exact:true}).click();
  await expect(drawer(page).locator('.tree-toggle[data-group-id]').last()).toHaveText('Storm');
  await drawer(page).getByRole('button',{name:'New scene',exact:true}).first().click();
  await page.locator(':focus').fill('Lightning');
  await page.getByRole('button',{name:'Create scene',exact:true}).click();
  await expect(page.getByRole('button',{name:'Navigation'})).toBeVisible();
  await typeAtEnd(page,'A white flash over the harbor.');
  await save(page);
  const manuscript=await page.evaluate(()=>(window as any).regression.fixture.manuscripts['local-a']);
  expect(manuscript.groups.map((g:{title:string})=>g.title)).toContain('Storm');
  const created=manuscript.scenes.find((s:{title:string})=>s.title==='Lightning');
  expect(created?.path).toMatch(/^ms\/.+\.md$/);
  expect(await stored(page,created.path)).toBe('A white flash over the harbor.');
  await page.reload();
  await expect(drawer(page).getByRole('button',{name:'Storm',exact:true})).toBeVisible();
  await openScene(page,'Lightning');
  await expect(editor(page)).toHaveText('A white flash over the harbor.');
 });

 test('highlight box: shows icons and names, explains on request, and hides on Escape',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  const box=page.getByRole('toolbar',{name:'Actions for the highlighted text'});
  await expect(box).toBeHidden();
  await select(page,'Marlo counted the crates twice.');
  await expect(box).toBeVisible();
  const rows=box.locator('button:visible');
  await expect(rows.locator('.selection-hint-label')).toHaveText(['Sticky','X out','Ask Heinlein','Revise']);
  await expect(box.locator('kbd:visible, .selection-hint-line:visible')).toHaveCount(0);
  for(const row of await rows.all())expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await box.getByRole('button',{name:'? Help'}).click();
  await expect(box.locator('.selection-hint-line:visible')).toHaveCount(4);
  await expect(rows.locator('kbd')).toHaveText([/^(⌘⌥M|Ctrl\+Alt\+M)$/,/^(⌘⌥X|Ctrl\+Alt\+X)$/,/^(⌘J|Ctrl\+J)$/,/^(⌘⇧J|Ctrl\+Shift\+J)$/]);
  for(const row of await rows.all())expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(editor(page)).toBeFocused();
  expect(await stored(page)).toBe(opening);
 });

 test('notes: Sticky writes a CriticMarkup note, and Address notes sends a notes-only revision that resolves it on Accept',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await select(page,'Marlo counted the crates twice.');
  await page.keyboard.press('ControlOrMeta+Alt+KeyM');
  const dialog=page.getByRole('dialog',{name:'Sticky note'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.note-dialog-quote')).toHaveText('On “Marlo counted the crates twice.”');
  await dialog.getByRole('textbox').fill('make this tenser');
  await dialog.getByRole('button',{name:'Add note',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.cm-redpen-passage')).toHaveText('Marlo counted the crates twice.');
  await expect(page.locator('.address-notes-action')).toHaveAttribute('aria-label','Fix my notes with Heinlein. 1 note in this scene.');
  await save(page);
  expect(await stored(page)).toContain('{==Marlo counted the crates twice.==}{>>make this tenser<<}');
  // A highlight that holds a note offers Fix my notes in the highlight box.
  await select(page,'{==Marlo counted the crates twice.==}{>>make this tenser<<}');
  await expect(page.getByRole('toolbar',{name:'Actions for the highlighted text'}).locator('.selection-hint-label:visible')).toHaveText(['Sticky','X out','Ask Heinlein','Revise','Fix my notes']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+Alt+Shift+KeyM');
  // Fixing notes is a checkbox on the request, already checked; the message box stays empty and optional.
  const addressBox=page.getByRole('checkbox',{name:/Only fix what my notes ask for/});
  await expect(addressBox).toBeChecked();
  await expect(page.getByLabel('Your drafting question')).toHaveValue('');
  await expect(page.locator('[data-send="ask"]')).toBeHidden();
  expect(await providerCalls(page)).toEqual([]);
  await page.getByRole('button',{name:'Fix 1 note',exact:true}).click();
  await expect.poll(async()=>(await providerCalls(page)).length).toBe(1);
  const [call]=await providerCalls(page);
  expect(call.kind).toBe('revise');expect(call.notesOnly).toBe(true);
  expect(call.question).toMatch(/^Address my notes in this passage\./);
  expect(call.target?.selectedText).toContain('{>>make this tenser<<}');
  expect(await stored(page),'nothing changes before Accept').toContain('{>>make this tenser<<}');
  // The fix shows on the page, old words struck and new words marked, with Accept and Keep mine.
  const card=page.locator('.cm-inline-revision-card');
  await expect(card).toContainText('fixes your notes');
  await card.getByRole('button',{name:'✓ Accept',exact:true}).click();
  await expect.poll(()=>stored(page)).toBe('The ferry came in late, as it always did.\n\nMARLO COUNTED THE CRATES TWICE.\n');
  await expect(editor(page)).toContainText('MARLO COUNTED THE CRATES TWICE.');
  await expect(editor(page)).not.toContainText('{>>');
  await expect(editor(page)).not.toContainText('{==');
 });

 test('red pen: notes sit in the margin as numbered marks; Next note jumps, and Mark done keeps the words',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await page.getByRole('button',{name:'Close navigation'}).click();
  await select(page,'came in late');
  await page.keyboard.press('ControlOrMeta+Alt+KeyM');
  const dialog=page.getByRole('dialog',{name:'Sticky note'});
  await dialog.getByRole('textbox').fill('why late?');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await select(page,'crates');
  await page.keyboard.press('ControlOrMeta+Alt+KeyM');
  await dialog.getByRole('textbox').fill('which crates');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(()=>(window as any).regression.fixture.documents['local-a']['ms/arrival.md'])).toBe(opening);
  // Wide enough: each note is a numbered circle in the text and a card in the margin, level with its line.
  const margin=page.getByRole('list',{name:'Notes in the margin'});
  await expect(margin.getByRole('listitem')).toHaveText(['1why late?','2which crates']);
  await expect(page.locator('.cm-redpen-chip')).toHaveText(['1','2']);
  await expect(editor(page)).toContainText('The ferry came in late1, as it always did.');
  const [line,card]=await Promise.all([page.locator('.cm-line',{hasText:'Marlo'}).boundingBox(),margin.getByRole('listitem').nth(1).boundingBox()]);
  // A card sits level with its line, or just below when an earlier card or the margin's own header needs the space.
  expect(card!.y-line!.y).toBeGreaterThan(-6);expect(card!.y-line!.y).toBeLessThan(line!.height+56);
  // The notes pane collapses to numbered circles in the margin, and expands back.
  await page.getByRole('button',{name:'Collapse notes to the margin'}).click();
  await expect(margin.getByRole('listitem')).toHaveText(['1','2']);
  await expect(margin.getByRole('listitem').first()).toHaveAttribute('aria-label','Note 1: why late?. Edit or clear.');
  await page.getByRole('button',{name:'Expand notes in the margin'}).click();
  await expect(margin.getByRole('listitem')).toHaveText(['1why late?','2which crates']);
  // Next note / Previous note.
  await editor(page).focus();await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('ControlOrMeta+Alt+ArrowDown');
  await expect(page.locator('.status').filter({hasText:'Note 1 of 2'})).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Alt+ArrowDown');
  await expect(page.locator('.status').filter({hasText:'Note 2 of 2: which crates'})).toBeVisible();
  // Open a margin note and mark it done: the note and its marks go, the words stay.
  await margin.getByRole('listitem').first().click();
  const edit=page.getByRole('dialog',{name:'Edit note 1'});
  await expect(edit.getByRole('textbox')).toHaveValue('why late?');
  await edit.getByRole('button',{name:'Mark done'}).click();
  await expect(margin.getByRole('listitem')).toHaveText(['1which crates']);
  await save(page);
  expect(await stored(page)).toBe('The ferry came in late, as it always did.\n\nMarlo counted the {==crates==}{>>which crates<<} twice.\n');
 });

 test('navigation: Escape on the page never closes it, the bar and scene list return together, and the project and Jump sit at its top',async({page})=>{
  test.skip(test.info().project.name==='narrow','A narrow window shows Navigation as a full-screen dialog.');
  // Wide enough for the scene list to fit in the margin beside the text column; below that it takes its own column.
  await page.setViewportSize({width:1440,height:900});await openProject(page);await openScene(page,'Arrival');
  const toggle=page.locator('.navigation-toggle'),list=page.locator('#navigation-drawer');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('.nav-top button:visible')).toHaveText([/^Novel A/]);
  const line=()=>page.locator('.cm-line').first().evaluate(el=>{const r=el.getBoundingClientRect();return [r.x,r.width];});
  await editor(page).focus();await page.keyboard.press('ControlOrMeta+End');const before=await line();
  // Typing hides the bar and the scene list together; one Escape brings both back.
  const faded=()=>page.locator('.navigator').evaluate(el=>Number(getComputedStyle(el).opacity)<.2);
  await page.mouse.move(900,500);await page.keyboard.type('More words');await expect(page.locator('.status-pill')).toBeHidden();await expect.poll(faded).toBe(true);
  await page.keyboard.press('Escape');await expect(page.locator('.status-pill')).toBeVisible();await expect.poll(faded).toBe(false);
  // More Escapes change nothing: Navigation stays, the keyboard stays in the words, the text holds still.
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(list).toBeVisible();await expect(editor(page)).toBeFocused();expect(await line()).toEqual(before);
  // With room beside the text column, closing and opening Navigation does not move the words either.
  await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','false');expect(await line()).toEqual(before);
  // The button leaves the bar with the drawer, and the keyboard goes back to the words.
  await expect(toggle).toBeHidden();await expect(editor(page)).toBeFocused();
  await openNavigation(page);await expect(toggle).toHaveAttribute('aria-expanded','true');expect(await line()).toEqual(before);
  // And it never lies over them.
  expect(await page.evaluate(()=>document.querySelector('.navigator')!.getBoundingClientRect().right<=document.querySelector('.cm-content')!.getBoundingClientRect().left)).toBe(true);
 });
 test('calm layout: the places and one short bar at rest, only words while typing, one sorted menu, and tabs only for a second document',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await page.getByRole('button',{name:'Close navigation'}).click();
  const shown=()=>page.locator('.studio button:visible').allTextContents();
  await expect.poll(async()=>(await page.locator('.status-pill button:visible').allTextContents()).map(name=>name.trim())).toEqual(['Home','Plan','Write','Edit','Reading','Heinlein',expect.stringMatching(/^Find or do/)]);
  // The strip names the open scene, so the bar does not say it twice.
  await expect(page.locator('.pill-title')).toBeHidden();await expect(page.locator('.spine [aria-current]')).toHaveText('Arrival');await expect(page.locator('.document-tabs')).toBeHidden();
  const line=()=>page.locator('.cm-line').first().evaluate(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
  await editor(page).focus();await page.keyboard.press('ControlOrMeta+End');const before=await line();
  await page.keyboard.type('More words');
  await expect.poll(shown).toEqual([]);expect(await line()).toEqual(before);
  await page.keyboard.press('Escape');await expect(page.locator('.status-pill')).toBeVisible();await expect(editor(page)).toBeFocused();expect(await line()).toEqual(before);
  await page.keyboard.type('.');await expect(page.locator('.status-pill')).toBeHidden();await showControls(page);
  await openMenu(page);
  const more=page.getByRole('dialog',{name:'More actions'});
  await expect(more.getByRole('region',{name:'This scene'}).locator('.more-group-main > button:visible')).toHaveText(['Find','Split scene at cursor','Read beside…']);
  await expect(more.getByRole('region',{name:'This book'}).locator('button:visible').first()).toHaveText(/^Word counts/);await expect(more.locator('.project-switcher')).toHaveCount(0);
  await expect(more.getByRole('region',{name:'The app'}).getByRole('button',{name:/^Appearance/})).toBeVisible();
  await page.keyboard.press('Escape');await openMore(page);await expect(more.getByRole('button',{name:'Undo',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await save(page);await openNavigation(page);await openScene(page,'Bridge');
  await expect(page.locator('.document-tabs').getByRole('tab')).toHaveCount(2);await expect(page.locator('.document-tabs')).toBeVisible();
 });

 test('marks: Sticky and X appear only beside a highlight; X brackets words, and only its Delete button removes them',async({page})=>{
  await page.goto('/tests/browser/regression.html?no-ai');
  await openProject(page);await openScene(page,'Arrival');
  await page.getByRole('button',{name:'Close navigation'}).click();
  const hint=page.getByRole('toolbar',{name:'Actions for the highlighted text'});
  const xOut=hint.getByRole('button',{name:/^X out\./});
  // Nothing to mark, so no marking tools anywhere. The shortcut says what it needs.
  await editor(page).focus();await page.keyboard.press('ControlOrMeta+Home');
  await expect(hint).toBeHidden();await expect(page.getByRole('button',{name:/Sticky|X out|Pencil/})).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Alt+KeyX');
  await expect(page.locator('.status').filter({hasText:'Highlight the words you want to X out first.'})).toBeVisible();
  await select(page,'as it always did');
  await xOut.click();
  const box=page.getByRole('dialog',{name:'X out these words'});
  await expect(box.locator('.note-dialog-quote')).toHaveText('On “as it always did”');
  await page.keyboard.press('Enter');
  await expect(box).toBeHidden();await expect(editor(page)).toBeFocused();
  await expect(page.locator('.cm-redpen-removal')).toHaveText('as it always did');
  // The letters stay clear: no line through them, and a bracket at each end.
  expect(await page.locator('.cm-redpen-removal').evaluate(n=>getComputedStyle(n).textDecorationLine)).toBe('none');
  await expect(page.locator('.cm-redpen-bracket-open')).toHaveText('a');await expect(page.locator('.cm-redpen-bracket-close')).toHaveText('d');
  await expect(page.locator('.cm-redpen-chip')).toHaveText('✕ 1');
  await select(page,'crates');await page.keyboard.press('ControlOrMeta+Alt+KeyX');
  await box.getByRole('textbox').fill('too many crates');await page.keyboard.press('Enter');
  const margin=page.getByRole('list',{name:'Notes in the margin'});
  await expect(margin.getByRole('listitem')).toHaveText(['✕ 1X out','✕ 2X out: too many crates']);
  await save(page);
  expect(await stored(page)).toBe('The ferry came in late, {==as it always did==}{>>Removal requested<<}.\n\nMarlo counted the {==crates==}{>>Removal requested: too many crates<<} twice.\n');
  // Opening an X edits its reason or keeps the words.
  await margin.getByRole('listitem').nth(1).click();
  const edit=page.getByRole('dialog',{name:'Edit X 2'});
  await expect(edit.getByRole('textbox')).toHaveValue('too many crates');
  await edit.getByRole('button',{name:'Keep these words'}).click();
  // Typing over a highlight is the edit; it needs no tool.
  await select(page,'twice');await expect(hint).toBeVisible();
  await page.keyboard.insertText('again');await expect(hint).toBeHidden();
  await showControls(page);
  // Reading offers no marking tools, because it has no highlight to mark.
  await page.getByRole('button',{name:'Reading',exact:true}).click();
  const reading=page.getByRole('region',{name:'Reading view'});
  await expect(reading.locator('.md-redpen-tag')).toHaveText('✕ 1');await expect(reading.locator('.md-author-comment')).toBeHidden();
  await reading.getByRole('button',{name:'Hide 1 mark'}).click();await expect(reading.locator('.md-redpen-tag')).toHaveCount(0);
  await reading.getByRole('button',{name:'Show 1 mark'}).click();
  await expect(page.getByRole('button',{name:/Sticky|X out/})).toHaveCount(0);
  await page.getByRole('button',{name:'Source',exact:true}).click();
  await expect(editor(page)).toBeFocused();await expect(page.locator('dialog.note-dialog')).toHaveCount(0);
  await save(page);
  expect(await stored(page)).toBe('The ferry came in late, {==as it always did==}{>>Removal requested<<}.\n\nMarlo counted the crates again.\n');
  // Delete these words finishes the X in one step, and one Undo brings it back.
  await page.locator('.cm-redpen-chip-x').click();
  await page.getByRole('dialog',{name:'Edit X 1'}).getByRole('button',{name:'Delete these words'}).click();
  await save(page);
  expect(await stored(page)).toBe('The ferry came in late,.\n\nMarlo counted the crates again.\n');
  await editor(page).focus();await page.keyboard.press('ControlOrMeta+KeyZ');await save(page);
  expect(await stored(page)).toContain('{==as it always did==}{>>Removal requested<<}');
  expect(await providerCalls(page)).toEqual([]);
 });

 test('Ask Heinlein: the mocked provider answers and the scene does not change',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await select(page,'Marlo counted the crates twice.');
  await page.keyboard.press('ControlOrMeta+KeyJ');
  const question=page.getByLabel('Your drafting question');
  await expect(question).toBeFocused();
  await expect(page.locator('.question-panel').getByRole('button',{name:/Ready · mock-model/})).toBeVisible();
  await question.fill('Is this clear?');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('MOCK ANSWER: the passage reads clearly.').first()).toBeVisible();
  const calls=await providerCalls(page);
  expect(calls.map(c=>[c.kind,c.question,c.notesOnly])).toEqual([['ask','Is this clear?',false]]);
  expect(await stored(page)).toBe(opening);
  await expect(saveState(page)).toHaveAttribute('aria-label','Saved on this Mac');
 });

 test('threads: cancelling a project picker preserves the unsent question and its scene',async({page})=>{
  await openProject(page);
  await openScene(page,'Arrival');
  await page.getByRole('tab',{name:'Threads',exact:true}).click();
  await drawer(page).getByRole('button',{name:'New chat',exact:true}).click();
  const question=page.locator('.chat-tab-pane').getByLabel('Your drafting question');
  const chat=page.getByRole('tab',{name:/^Chat:/});
  const tabId=await chat.getAttribute('id');
  await question.fill('What changes at the dock?');
  await page.evaluate(()=>(window as any).regression.app.selectRepository(async()=>null));
  await expect(chat).toHaveAttribute('aria-selected','true');
  expect(await chat.getAttribute('id')).toBe(tabId);
  await expect(question).toHaveValue('What changes at the dock?');
  await page.getByRole('tab',{name:'Arrival',exact:true}).click();
  await expect(editor(page)).toContainText('The ferry');
  expect(await stored(page)).toBe(opening);
  expect(await providerCalls(page)).toEqual([]);
 });

 test('threads: the covered scene keeps its cursor when another scene opens from chat',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await editor(page).evaluate(async node=>{
   const {EditorView}=await import('/node_modules/@codemirror/view/dist/index.js');
   EditorView.findFromDOM(node)!.dispatch({selection:{anchor:11}});
  });
  const switcher=page.getByRole('tablist',{name:'Sidebar shows'});
  await switcher.getByRole('tab',{name:'Threads'}).click();
  await drawer(page).getByRole('button',{name:'New chat',exact:true}).click();
  await expect(page.getByRole('tab',{name:'Chat: New chat'})).toHaveAttribute('aria-selected','true');
  await switcher.getByRole('tab',{name:'Manuscript'}).click();
  await openScene(page,'Bridge');
  await page.getByRole('tab',{name:'Arrival',exact:true}).click();
  await expect(editor(page)).toContainText('The ferry');
  expect(await editor(page).evaluate(async node=>{
   const {EditorView}=await import('/node_modules/@codemirror/view/dist/index.js');
   return EditorView.findFromDOM(node)!.state.selection.main.head;
  })).toBe(11);
  expect(await stored(page)).toBe(opening);
  expect(await providerCalls(page)).toEqual([]);
 });

 test('threads: closing a covered scene saves its words without asking',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  // Keep the autosave deadline from racing the keyboard and pointer actions.
  await page.clock.install({time:new Date('2026-01-01T12:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T12:00:01Z'));
  await typeAtEnd(page,'Unsaved words');
  await page.getByRole('tab',{name:'Threads',exact:true}).click();
  await drawer(page).getByRole('button',{name:'New chat',exact:true}).click();
  await expect(editor(page)).toBeHidden();
  await page.getByRole('button',{name:'Close scene Arrival',exact:true}).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Unsaved changes',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'A quiet place to write'})).toBeFocused();
  expect(await stored(page)).toContain('Unsaved words');
 });

 test('threads: the sidebar switches to Threads, a new chat opens as a full-screen CHAT tab, and the scene tab comes back unchanged',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  const switcher=page.getByRole('tablist',{name:'Sidebar shows'});
  await expect(switcher.getByRole('tab',{name:'Manuscript'})).toHaveAttribute('aria-selected','true');
  await switcher.getByRole('tab',{name:'Threads'}).click();
  await expect(drawer(page).getByRole('heading',{name:'Threads'})).toBeVisible();
  await expect(drawer(page).getByRole('button',{name:'Arrival',exact:true})).toBeHidden();
  await drawer(page).getByRole('button',{name:'New chat',exact:true}).click();
  const chatTab=page.getByRole('tab',{name:'Chat: New chat'});
  await expect(chatTab).toHaveAttribute('aria-selected','true');
  await expect(editor(page)).toBeHidden();
  const question=page.locator('.chat-tab-pane').getByLabel('Your drafting question');
  await question.fill('Is the opening slow?');await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('.chat-tab-pane').getByText('MOCK ANSWER: the passage reads clearly.').first()).toBeVisible();
  // The tab and the Threads list take the saved conversation's title.
  await expect(page.getByRole('tab',{name:'Chat: Is the opening slow?'})).toBeVisible();
  await expect(switcher.getByRole('tab',{name:'Threads, 1'})).toHaveText('Threads');
  await expect(drawer(page).getByRole('button',{name:/^Chat: Is the opening slow\?\. About Arrival\..*Open in a tab\.$/})).toBeVisible();
  // Back to the scene: same text, no reload, nothing sent or changed.
  await page.getByRole('tab',{name:'Arrival',exact:true}).click();
  await expect(editor(page)).toBeVisible();await expect(page.locator('.chat-tab-pane')).toBeHidden();
  expect(await stored(page)).toBe(opening);
  // Reopen from the list, then close the chat tab: the scene is what remains.
  await drawer(page).getByRole('button',{name:/^Chat: Is the opening slow\?/}).click();
  await expect(page.getByRole('tab',{name:'Chat: Is the opening slow?'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('button',{name:'Close chat Is the opening slow?'}).click();
  await expect(page.getByRole('tab',{name:/^Chat:/})).toHaveCount(0);
  // One document left, so no tabs: its name is in the bar.
  await expect(page.locator('.document-tabs')).toBeHidden();await expect(page.locator('.pill-title')).toHaveText('Arrival');
  await expect(editor(page)).toBeVisible();
  expect((await providerCalls(page)).map(c=>c.kind)).toEqual(['ask']);
 });

 test('one door: the Heinlein button asks what you want help with, names what it will use, and opens the chosen verb',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await select(page,'Marlo counted the crates twice.');
  await page.mouse.move(5,5);
  await page.locator('.heinlein-launch:visible').first().click();
  const door=page.getByRole('region',{name:'What do you want help with?'});
  await expect(door).toBeVisible();
  // It is Heinlein's own panel, at the side, and the choice opens in the same place.
  const panel=page.locator('#conversation-rail');await expect(panel.locator('.heinlein-door')).toBeVisible();
  expect((await panel.boundingBox())!.x).toBeGreaterThan(300);
  await expect(door.locator('.heinlein-door-using')).toContainText('Highlighted words');
  await expect(door.locator('.heinlein-door-choice strong')).toHaveText(['Ask a question','Revise these words','Review the scene or chapter']);
  for(const row of await door.locator('.heinlein-door-choice').all())expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await door.locator('[data-choice="revise"]').click();
  await expect(door).toBeHidden();
  // One panel, one verb: Revise is pressed and the one send button says what it will do.
  await expect(page.locator('.heinlein-verb[data-verb="revise"]:visible')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-send="revise"]')).toContainText('Revise these words');
  await expect(page.locator('[data-send="ask"]')).toBeHidden();
  // Back returns to the choices; clicking the page puts the panel away.
  await panel.getByRole('button',{name:'Back',exact:true}).click();await expect(door).toBeVisible();
  await page.mouse.click(60,400);await expect(panel).toBeHidden();await expect(editor(page)).toBeFocused();
  expect(await providerCalls(page)).toEqual([]);
  expect(await stored(page)).toBe(opening);
 });

 test('Revise: the change shows on the page; Keep mine leaves the scene alone, Accept applies exactly that change',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  for(const accept of [false,true]){
   await select(page,'Marlo counted the crates twice.');
   await page.keyboard.press('ControlOrMeta+Shift+KeyJ');
   const question=page.getByLabel('Your drafting question');
   if(!accept)await expect(question).toBeFocused();
   await expect(page.locator('.question-panel')).toContainText('Marlo counted the crates twice.');
   await question.fill('Make it louder');
   await page.locator('[data-send="revise"]').click();
   // Decide on the page: old words struck, new words marked, and a card with Accept and Keep mine.
   const card=page.locator('.cm-inline-revision-card');
   await expect(card).toBeVisible();
   await expect(page.locator('.cm-inline-revision-old')).toHaveText('Marlo counted the crates twice.');
   await expect(page.locator('.cm-inline-revision-new')).toContainText('MARLO COUNTED THE CRATES TWICE.');
   expect(await stored(page),'a suggestion alone never edits the file').toBe(opening);
   if(!accept){
    await card.getByRole('button',{name:'Keep mine',exact:true}).click();
    await expect(card).toHaveCount(0);
    expect(await stored(page)).toBe(opening);
    await expect(editor(page)).toContainText('Marlo counted the crates twice.');
    continue;
   }
   await card.getByRole('button',{name:'✓ Accept',exact:true}).click();
   await expect.poll(()=>stored(page)).toBe('The ferry came in late, as it always did.\n\nMARLO COUNTED THE CRATES TWICE.\n');
   await expect(card).toHaveCount(0);
  }
  const calls=await providerCalls(page);
  expect(calls.map(c=>[c.kind,c.notesOnly,c.target?.selectedText])).toEqual([['revise',false,'Marlo counted the crates twice.'],['revise',false,'Marlo counted the crates twice.']]);
 });

 test('shortcut sheet lists the writing, Ask and notes shortcuts, and search narrows it',async({page})=>{
  await openProject(page);await openScene(page,'Arrival');
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+Slash');
  const sheet=page.locator('.help-sheet');
  await expect(sheet).toBeVisible();
  for(const name of ['Save now','Undo / redo','Ask Heinlein about selection','Revise selection','Sticky: add a note','X out: ask to remove words','Fix my notes'])await expect(sheet).toContainText(name);
  const search=sheet.getByRole('searchbox',{name:'Find a shortcut'});
  await search.fill('note');
  await expect(sheet.locator('.shortcut-row:visible dt')).toHaveText(['Sticky: add a note','X out: ask to remove words','Next note','Previous note','Fix my notes']);
  await search.fill('zzzz');
  await expect(sheet.locator('.shortcut-row:visible')).toHaveCount(0);
  await expect(sheet.getByText(/^No shortcut matches\./)).toBeVisible();
  await search.fill('');
  await expect(sheet.locator('.shortcut-row:visible dt').filter({hasText:'Save now'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
 });

 test('highlight box: with no AI account connected, Ask Heinlein still shows (to connect) and notes still work',async({page})=>{
  await page.goto('/tests/browser/regression.html?no-ai');
  await openProject(page);await openScene(page,'Arrival');
  await select(page,'Marlo counted the crates twice.');
  const box=page.getByRole('toolbar',{name:'Actions for the highlighted text'});
  await expect(box).toBeVisible();
  // Ask Heinlein never disappears; without a connection it says to connect Claude or ChatGPT. Revise waits.
  await expect(box.locator('.selection-hint-label:visible')).toHaveText(['Sticky','X out','Ask Heinlein']);
  await expect(box.getByRole('button',{name:/^Ask Heinlein\. Connect Claude or ChatGPT/})).toBeVisible();
  await box.getByRole('button',{name:/^Sticky\./}).click();
  const dialog=page.getByRole('dialog',{name:'Sticky note'});
  await dialog.getByRole('textbox').fill('check the count');
  await dialog.getByRole('button',{name:'Add note',exact:true}).click();
  await expect(page.locator('.cm-redpen-passage')).toHaveText('Marlo counted the crates twice.');
  await save(page);
  expect(await stored(page)).toContain('{==Marlo counted the crates twice.==}{>>check the count<<}');
  expect(await providerCalls(page)).toEqual([]);
 });

 test('tooltips: a control hint shows on hover and keyboard focus, readably, and Escape dismisses it',async({page})=>{
  await openProject(page);
  const control=drawer(page).locator('summary[aria-label="Actions for Arrival"]');
  const tip=page.getByRole('tooltip');
  await control.hover();
  await expect(tip).toHaveText('Actions for Arrival');
  expect(await control.getAttribute('title'),'the small native tooltip never doubles ours').toBeNull();
  expect(await tip.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
  await page.mouse.move(1000,880);
  await expect(tip).toBeHidden();
  // Keyboard focus shows the same tip.
  await control.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
  await expect(control).toBeFocused();
  await expect(tip).toHaveText('Actions for Arrival');
  // Escape dismisses a tip (here on a place in the bar).
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveAttribute('aria-hidden','true');
  await page.locator('.place[data-place=plan]').hover();
  await expect(tip).toHaveText(/^Every scene as a card/);
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
 });
});
