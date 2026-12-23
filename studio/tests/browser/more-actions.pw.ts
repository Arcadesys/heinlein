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

test('toolbar menu buttons keep a visible edge so they read as controls', async ({page}) => {
  await page.goto('/tests/browser/document-tabs.html');
  await page.waitForFunction(() => document.documentElement.dataset.tabsReady === 'true');
  const toolbar = page.getByRole('button', {name: 'More actions', exact: true});
  await expect(toolbar).toBeVisible();
  const [color, width] = await toolbar.evaluate(el => [getComputedStyle(el).borderTopColor, getComputedStyle(el).borderTopWidth]);
  expect(color).not.toBe('rgba(0, 0, 0, 0)');
  expect(color).not.toBe('transparent');
  expect(width).not.toBe('0px');
});
