import {openMore} from './heinlein';
import {expect, test} from '@playwright/test';

test('@smoke More actions lists labelled commands without header fragments', async ({page}) => {
  await page.goto('/tests/browser/document-tabs.html');
  await page.waitForFunction(() => document.documentElement.dataset.tabsReady === 'true');
  await openMore(page);
  const dialog = page.getByRole('dialog', {name: 'More actions'});
  await expect(dialog).toBeVisible();
  // Breadcrumb separators and the divider rule are pill-only decoration.
  for (const node of await dialog.locator('.pill-muted, .pill-rule').all()) await expect(node).toBeHidden();
  const words = dialog.locator('.pill-words');
  await expect(words).toBeVisible();
  expect(await words.evaluate(el => getComputedStyle(el, '::before').content)).toContain('Current scene');
  // Since 1.21 the quick jump sits at the top of Navigation, named in words, and no longer in More.
  await expect(dialog.locator('.pill-key')).toHaveCount(0);
  await page.keyboard.press('Escape');
  const palette = page.locator('.nav-top').getByRole('button', {name: /^Jump to…/});
  if (!await palette.isVisible()) await page.getByRole('button', {name: 'Navigation'}).click();
  await expect(palette).toBeVisible();
});

test('the bar shows quiet names with icons, and fills in the one under the pointer', async ({page}) => {
  await page.goto('/tests/browser/document-tabs.html');
  await page.waitForFunction(() => document.documentElement.dataset.tabsReady === 'true');
  const more = page.getByRole('button', {name: 'More actions', exact: true});
  await expect(more).toBeVisible(); await expect(more).toHaveText('More'); await expect(more).toHaveAttribute('data-icon', 'more');
  const face = () => more.evaluate(el => getComputedStyle(el).backgroundColor);
  await page.mouse.move(0, 700); await expect.poll(face).toBe('rgba(0, 0, 0, 0)');
  await more.hover(); await expect.poll(face).not.toBe('rgba(0, 0, 0, 0)');
});

test('the bar offers Reading or Source, never both', async ({page}) => {
  await page.goto('/tests/browser/markdown-reading.html?doc=harbor.md');
  const close = page.locator('button[aria-label="Close Heinlein"]:visible'); if (await close.count()) await close.click();
  const shown = page.locator('.document-command-bar .md-view-toggle button:visible');
  await expect(shown).toHaveText(['Reading']); await shown.click(); await expect(shown).toHaveText(['Source']);
});
