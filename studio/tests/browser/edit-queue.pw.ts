import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const fixture = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).editQueueFixture.editor.text() as string);

test('edit queue: one edit at a time, keyboard decisions, typing keeps edits valid @regression', async ({page}, info) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/tests/browser/edit-queue.html');
    const queue = page.getByRole('region', {name: 'Edit queue'});
    await expect(queue.locator('.eq-count')).toContainText('5 left');

    // Typing elsewhere in the chapter leaves every pending edit valid.
    await page.evaluate(() => {
        const {editor} = (window as any).editQueueFixture;
        const at = editor.text().indexOf('The heat had made');
        editor.view.dispatch({changes: {from: at, insert: 'It was July. '}});
    });
    await expect(queue.locator('.eq-count')).toContainText('5 left');
    await expect(queue.locator('.eq-count')).not.toContainText('fresh look');

    // Before and After are separate labelled blocks, with words, not colour alone.
    const card = queue.locator('.eq-card');
    await expect(card.getByRole('region', {name: 'Before'})).toContainText('Removed:');
    await expect(card.getByRole('region', {name: 'After'})).toContainText('[removed]');
    await page.screenshot({path: info.outputPath('edit-queue-first.png'), fullPage: true});

    // A = accept: the paragraph cut lands in the editor.
    await card.getByRole('button', {name: /Accept/}).focus();
    await page.keyboard.press('a');
    expect(await fixture(page)).not.toContain('much, much worse');
    await expect(queue.locator('.eq-count')).toContainText('4 left');

    // Changing the exact words of one edit makes only that one stale; it stays in the queue.
    await page.evaluate(() => {
        const {editor} = (window as any).editQueueFixture;
        const t: string = editor.text(); const at = t.indexOf('great difficulty');
        editor.view.dispatch({changes: {from: at, to: at + 5, insert: 'real'}});
    });
    await expect(queue.locator('.eq-count')).toContainText('4 left · 1 need a fresh look');

    // E = edit then accept.
    await expect(card).toContainText('breath he had been holding');
    await card.getByRole('button', {name: /Edit, then accept/}).focus();
    await page.keyboard.press('e');
    const area = page.getByRole('textbox', {name: 'Your version of this edit'});
    await area.fill('exhaled slowly');
    await page.keyboard.press('Control+Enter');
    expect(await fixture(page)).toContain('Theo exhaled slowly.');

    // Question items: S skips, R dismisses, A adds a margin note.
    await expect(card).toContainText('Question');
    await card.getByRole('button', {name: /Add as margin note/}).focus();
    await page.keyboard.press('a');
    expect(await fixture(page)).toContain('{==He had halfway expected to find the twins==}{>>Contextual: Who are the twins?');

    // Filters by source.
    await queue.getByLabel('Source').selectOption('swarm');
    await expect(queue.locator('.eq-count')).toContainText('1 left');
    await queue.getByLabel('Source').selectOption('');

    // S skips (it comes back), R dismisses; the stale edit is still shown, never dropped.
    await card.getByRole('button', {name: /Skip/}).focus();
    await page.keyboard.press('s');
    await expect(card).toContainText('beat showing Theo');
    await page.keyboard.press('r');
    await expect(card).toContainText('Your text changed here');
    await expect(card.getByRole('button', {name: /Accept/})).toHaveCount(0);

    const saved = await page.evaluate(() => (window as any).editQueueSaved().items.map((i: any) => i.decision));
    expect(saved.filter((d: string) => d === 'accepted')).toHaveLength(3);

    const axe = await new AxeBuilder({page}).include('.eq-fixture-queue').analyze();
    expect(axe.violations.map(v => v.id)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    expect(overflow).toBe(false);
    await page.screenshot({path: info.outputPath('edit-queue-end.png'), fullPage: true});
    expect(errors).toEqual([]);
});
