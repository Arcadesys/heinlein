import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// Synthetic host only: publishBook records the request; no publisher, files or network.
const place = (page: Page) => page.getByRole('dialog', {name: 'Publish', exact: true});
let errors: string[] = [];
test.beforeEach(({page}) => { errors = []; page.on('pageerror', error => errors.push(error.message)); });
test.afterEach(() => expect(errors).toEqual([]));

test('@smoke Publish makes the book from the live manuscript and remembers the choices', async ({page}, info) => {
  await page.goto('/tests/browser/library-app.html?export&unified&publish');
  const nav = page.getByRole('button', {name: 'Navigation', exact: true}); if (await nav.isVisible()) await nav.click();
  await page.getByRole('button', {name: 'Publish book…', exact: true}).click();
  const dialog = place(page); await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', {name: 'Paperback'})).toBeChecked(); await expect(dialog.getByRole('radio', {name: 'Plain'})).toBeChecked();
  await expect(dialog.locator('.book-turn [role=status]')).toHaveText(/^Pages? 1 of about \d+$/);
  await dialog.getByRole('button', {name: 'No author name yet Add'}).click(); await expect(dialog.getByLabel('Author', {exact: true})).toBeFocused();
  await page.keyboard.type('Synthetic Author'); await expect(dialog.getByRole('button', {name: /No author/})).toHaveCount(0);
  await dialog.getByText('More choices', {exact: true}).click(); await dialog.getByRole('checkbox', {name: 'Word document'}).check();
  await dialog.getByRole('radio', {name: 'Large print'}).check();
  // The pages are a picture of paper, so their colours are the book's and not the window's.
  expect((await new AxeBuilder({page}).include('dialog').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.screenshot({path: info.outputPath('publish.png')});
  await dialog.getByRole('button', {name: 'Make the book'}).click();
  await expect(dialog.getByText(/Your book is ready\. 2 files are in “Synthetic book — published/)).toBeVisible();
  await dialog.getByRole('button', {name: 'Make the book'}).click();
  await expect.poll(() => page.evaluate(() => (window as any).publishFixture.publishes.length)).toBe(2);
  const publishes = await page.evaluate(() => (window as any).publishFixture.publishes);
  expect(publishes[1]).toMatchObject({title: 'Synthetic book', author: 'Synthetic Author', formats: ['pdf', 'docx'], edition: 'large-print', style: 'plain', brandingApproved: false});
  expect(publishes[0].text.indexOf('ALPHA-BEGIN')).toBeLessThan(publishes[0].text.indexOf('OMEGA-END'));
  expect(publishes[0].text).not.toContain('REFERENCE-ONLY');
});

test.describe('live pages', {tag: '@regression'}, () => {
  test.skip(() => test.info().project.name === 'narrow', 'Sets its own window sizes.');
  test.use({storageState: {cookies: [], origins: []}, viewport: {width: 1440, height: 900}});
  const said = (page: Page) => page.locator('.book-turn [role=status]');
  const strip = (page: Page, title: string) => page.getByRole('navigation', {name: 'Chapters and scenes', exact: true}).locator('.spine-scene,.spine-chapter', {hasText: title});
  /** The words on the sheets in view, by where the browser really drew them. */
  const inView = (page: Page) => page.evaluate(() => {
    const box = document.querySelector('.book-flow-box')!.getBoundingClientRect(), range = document.createRange(), walker = document.createTreeWalker(document.querySelector('.book-body')!, NodeFilter.SHOW_TEXT); let out = '';
    while (walker.nextNode()) for (const word of (walker.currentNode as Text).data.matchAll(/\S+/g)) { range.setStart(walker.currentNode, word.index); range.setEnd(walker.currentNode, word.index + 1); const at = range.getBoundingClientRect(); if (at.left >= box.left && at.right <= box.right) out += `${word[0]} `; }
    return out;
  });
  test.beforeEach(async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'}); await page.goto('/tests/browser/regression.html');
    await page.evaluate(() => {
      const {fixture} = (window as any).regression, documents = fixture.documents['local-a'];
      for (const scene of fixture.manuscripts['local-a'].scenes) if (scene.path in documents) documents[scene.path] = `${scene.title} begins here. ${'The fox followed the winding path home. '.repeat(120)}\n\n${scene.title} ends here.\n`;
      fixture.core.publishBook = async () => null;
    });
    await page.locator('.project-switcher').click(); await page.getByRole('button', {name: 'Open Novel A', exact: true}).click();
    await page.locator('#navigation-drawer').getByText('Arrival', {exact: true}).click(); await expect(strip(page, 'Arrival')).toHaveAttribute('aria-current', 'true');
  });
  test('Publish opens at the scene being written, the strip turns to a scene, and the page never moves', async ({page}) => {
    const words = page.locator('.cm-content').first(), before = await words.boundingBox(), tab = page.locator('.place[data-place=publish]'), at = await tab.boundingBox();
    await tab.click(); await expect(tab).toHaveAttribute('aria-current', 'page'); expect(await tab.boundingBox()).toEqual(at);
    await expect(said(page)).toHaveText(/^Pages \d+ and \d+ of about \d+$/); expect(await inView(page)).toContain('Arrival begins here.');
    await strip(page, 'Meeting').click(); await expect(strip(page, 'Meeting')).toHaveAttribute('aria-current', 'true'); expect(await inView(page)).toContain('Meeting begins here.');
    await strip(page, 'Middle').click(); await expect(strip(page, 'Bridge')).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Escape'); await expect(place(page)).toHaveCount(0);
    await expect(strip(page, 'Arrival')).toHaveAttribute('aria-current', 'true'); await expect(words).toBeFocused(); expect(await words.boundingBox()).toEqual(before);
  });
  test('pages turn by button and by arrow, from the cover to the last page', async ({page}) => {
    await page.locator('.place[data-place=publish]').click(); const back = page.getByRole('button', {name: 'Back', exact: true}), next = page.getByRole('button', {name: 'Turn the page'});
    await expect(page.locator('.book-pages')).toBeFocused(); await expect(said(page)).toHaveText(/and/);
    for (let guard = 0; guard < 40 && await back.isEnabled(); guard++) await page.keyboard.press('ArrowLeft');
    await expect(said(page)).toHaveText(/^Page 1 of/); await expect(page.locator('.book-cover .book-name')).toHaveText('Novel A');
    await next.click(); await expect(said(page)).toHaveText(/^Pages 2 and 3 of/); let read = '';
    for (let guard = 0; guard < 60 && await next.isEnabled(); guard++) { await next.click(); read += await inView(page); }
    // Every word of the book is on exactly one page.
    for (const title of ['Prelude', 'Arrival', 'Meeting', 'Bridge', 'Afterword']) { expect(read.split(`${title} begins here.`)).toHaveLength(2); expect(read.split(`${title} ends here.`)).toHaveLength(2); }
    const total = Number(/about (\d+)/.exec((await said(page).textContent())!)![1]);
    await page.getByRole('radio', {name: 'Large print'}).check(); await expect.poll(async () => Number(/about (\d+)/.exec((await said(page).textContent())!)![1])).toBeGreaterThan(total);
  });
  test('Look closer fills the width with one page, and very large text still shows pages first', async ({page}) => {
    await page.locator('.place[data-place=publish]').click(); await expect(said(page)).toHaveText(/and/);
    const wide = () => page.locator('.book-sheet').first().evaluate(node => node.getBoundingClientRect().width), before = await wide();
    await page.getByRole('button', {name: 'Look closer'}).click(); await expect(said(page)).toHaveText(/^Page \d+ of/); expect(await wide()).toBeGreaterThan(before * 1.8);
    await page.getByRole('button', {name: 'See two pages'}).click();
    await page.keyboard.press('Escape'); await page.evaluate(() => { document.documentElement.dataset.zoom = '200'; });
    await page.locator('.place[data-place=publish]').click(); await expect(page.getByRole('button', {name: 'See two pages'})).toBeInViewport({ratio: 1}); expect(await wide()).toBeGreaterThan(1200);
    expect(await place(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});
