import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
/** Home: where you stopped, and the shelf of books. */
const home = (page: Page) => page.locator('dialog.home');
const words = (page: Page) => page.locator('.cm-content').first();
let errors: string[] = [];
test.skip(() => test.info().project.name === 'narrow', 'Sets its own window sizes.');
test.use({storageState: {cookies: [], origins: []}, viewport: {width: 1440, height: 900}});
test.beforeEach(async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'}); errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/browser/regression.html'); await page.locator('.project-switcher').click();
  await page.getByRole('button', {name: 'Open Novel A', exact: true}).click();
  await page.locator('#navigation-drawer').getByText('Arrival', {exact: true}).click();
  await expect(words(page)).toBeFocused();
});
test.afterEach(() => expect(errors).toEqual([]));

test('Home shows where you stopped, and Enter goes back to the same place on the same page', {tag: '@regression'}, async ({page}, info) => {
  const before = await words(page).boundingBox(), line = (await words(page).locator('.cm-line').filter({hasText: /\w/}).first().textContent())!;
  await page.locator('.place[data-place=home]').click(); await expect(home(page)).toBeVisible();
  await expect(home(page).getByRole('heading', {level: 1})).toHaveText('Novel A'); await expect(home(page).getByText('You stopped here, in “Arrival”')).toBeVisible();
  await expect(home(page).locator('blockquote')).toContainText(line.slice(0, 20)); await expect(home(page).getByRole('button', {name: 'Novel A, the open book'})).toBeVisible();
  expect((await new AxeBuilder({page}).include('dialog').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.setViewportSize({width: 360, height: 740}); expect(await home(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true); await page.setViewportSize({width: 1440, height: 900}); await page.screenshot({path: info.outputPath('home.png')});
  await expect(home(page).getByRole('button', {name: 'Keep writing'})).toBeFocused(); await page.keyboard.press('Enter');
  await expect(home(page)).toHaveCount(0); await expect(words(page)).toBeFocused(); expect(await words(page).boundingBox()).toEqual(before);
});
test('a book on the shelf opens with one click, and New book asks for its name', {tag: '@regression'}, async ({page}) => {
  await page.locator('.place[data-place=home]').click(); await home(page).getByRole('button', {name: 'Open Novel B'}).click();
  await expect(home(page)).toHaveCount(0); await expect(page.locator('.project-switcher')).toHaveText('Novel B');
  await page.keyboard.press('Control+k'); await page.keyboard.type('home'); await page.getByRole('option', {name: /^Home/}).click();
  await expect(home(page).getByRole('button', {name: 'Novel B, the open book'})).toBeVisible();
  await home(page).getByRole('button', {name: 'New book'}).click(); await expect(home(page)).toHaveCount(0); await expect(page.getByLabel('Project name')).toBeFocused();
});
