import {openMore} from './heinlein';
import {test, expect} from '@playwright/test';
// Invented manuscript + mocked host through production Studio. No native/provider/filesystem actions.
test('chapter revision reveals a scene left in Reading and keeps its exact selected source visible', async ({page}, info) => {
  const high = page.viewportSize()!.width === 320;
  const external: string[] = [], errors: string[] = [];
  const allowedOrigin = new URL(String(info.project.use.baseURL)).origin;
  page.on('request', request => {if (new URL(request.url()).origin !== allowedOrigin) external.push(request.url());});
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/browser/markdown-reading.html?doc=chapter.md');
  const review = page.getByRole('region', {name: 'Heinlein Review', exact: true});
  await expect(review.locator('.review-edit').first()).toBeVisible();
  await page.locator('button[aria-label="Close Heinlein"]:visible').click();
  if (high) await page.evaluate(() => {document.documentElement.dataset.zoom = '200';(window as any).readingFixture.theme();});
  const before = await page.evaluate(() => JSON.stringify((window as any).readingFixture.docs));
  await page.evaluate(() => (window as any).readingFixture.app.showDocument('harbor.md'));
  const mode = page.getByRole('group', {name: 'Document view', exact: true});
  await mode.getByRole('button', {name: 'Reading', exact: true}).click();
  await expect(page.locator('.active-document-pane .markdown-reader')).toBeVisible();
  await page.evaluate(() => (window as any).readingFixture.app.showDocument('chapter.md'));
  await mode.getByRole('button', {name: 'Reading', exact: true}).click();
  await expect(page.locator('.active-document-pane .markdown-reader')).toContainText('The Harbor');
  await mode.getByRole('button', {name: 'Source', exact: true}).click();
  await page.evaluate(() => {
    const view = (window as any).readingFixture.view(), from = view.state.doc.toString().lastIndexOf('twice');
    if (from < 0) throw Error('Synthetic chapter target missing');
    view.dispatch({selection: {anchor: from, head: from + 5}, scrollIntoView: true});view.focus();
  });
  const hint = page.getByRole('toolbar', {name: 'Actions for the highlighted text'});
  if (high) {
    // The zoomed pane can have less than one button's height beside the selection.
    // The toolbar must never block access to the document menu or the selected words.
    const actions = page.getByRole('button', {name:'More actions', exact:true});
    await expect(actions).toBeVisible();
    await expect.poll(() => actions.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const view = (window as any).readingFixture.view();
      const selection = view.state.selection.main;
      const start = view.coordsAtPos(selection.from), end = view.coordsAtPos(selection.to);
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) &&
        view.contentDOM.contains(document.elementFromPoint((start.left + end.right) / 2, (start.top + end.bottom) / 2));
    })).toBe(true);
  } else {
    await expect(hint).toBeVisible();
    await expect.poll(() => hint.evaluate(element => {
      const menu = element.getBoundingClientRect();
      const pane = document.querySelector('.active-document-pane')!.getBoundingClientRect();
      const view = (window as any).readingFixture.view();
      const range = view.state.selection.main;
      const start = view.coordsAtPos(range.from), end = view.coordsAtPos(range.to);
      return {
        inside: menu.top >= pane.top && menu.bottom <= pane.bottom + 1 && menu.left >= 0 && menu.right <= innerWidth,
        // Above or below the highlight, or (since 1.21) in the margin beside the text column.
        clear: menu.bottom <= start.top || menu.top >= end.bottom || menu.left >= view.contentDOM.getBoundingClientRect().right,
        fits: element.scrollWidth <= element.clientWidth + 1,
      };
    })).toEqual({inside: true, clear: true, fits: true});
  }
  await openMore(page);
  const revise = page.getByRole('button', {name: 'Revise', exact: true});
  await revise.focus();await revise.scrollIntoViewIfNeeded();
  const trigger = await revise.boundingBox();expect(trigger!.height).toBeGreaterThanOrEqual(48);expect(trigger!.width).toBeGreaterThanOrEqual(48);
  await page.keyboard.press('Enter');
  const content = page.locator('.active-document-pane .markdown-editor:not(.assembled-editor) .cm-content');
  await expect(content).toBeVisible();
  await expect(mode.getByRole('button', {name: 'Reading', exact: true})).toBeVisible();
  await expect(page.locator('.active-document-pane .markdown-reader')).toBeHidden();
  await expect(page.getByRole('textbox', {name: 'Your drafting question', exact: true})).toBeFocused();
  const selection = await page.evaluate(() => {const v = (window as any).readingFixture.view();return v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);});
  expect(selection).toBe('twice');
  await page.locator('button[aria-label="Close Heinlein"]:visible').click();
  await expect(content).toBeFocused();
  const visible = () => page.evaluate(() => {
    const v = (window as any).readingFixture.view(), range = v.state.selection.main;
    const from = v.coordsAtPos(range.from), to = v.coordsAtPos(range.to), box = v.scrollDOM.getBoundingClientRect();
    const rect = from && to && {left:Math.min(from.left,to.left),right:Math.max(from.right,to.right),top:Math.min(from.top,to.top),bottom:Math.max(from.bottom,to.bottom)};
    return {text:v.state.sliceDoc(range.from,range.to),visible:!!rect && rect.left>=0 && rect.right<=innerWidth && rect.top>=Math.max(0,box.top) && rect.bottom<=Math.min(innerHeight,box.bottom),
      hit:!!rect && v.contentDOM.contains(document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2)),
      exact:v.state.doc.toString()===(window as any).readingFixture.baseline['harbor.md'].replace(/\r\n|\r/g,'\n')};
  });
  await expect.poll(visible).toEqual({text:'twice',visible:true,hit:true,exact:true});
  const prose = await content.evaluate(element => {
    const bounds = element.closest('.cm-scroller')!.getBoundingClientRect(), words = new Set<string>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of (node.textContent ?? '').matchAll(/[A-Za-z]{3,}/g)) {
        const range = document.createRange();range.setStart(node, match.index!);range.setEnd(node, match.index! + match[0].length);
        const rects = [...range.getClientRects()];
        if (rects.length === 1 && rects.every(r => r.top >= Math.max(0,bounds.top) && r.bottom <= Math.min(innerHeight,bounds.bottom) && r.left >= 0 && r.right <= innerWidth && element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))) words.add(match[0]);
      }
    }
    return {wholeVisibleWords: words.size, fontSize: parseFloat(getComputedStyle(element).fontSize)};
  });
  // At 320px and 200% the bar used to push the text column 168px past the window edge. The column now wraps close to
  // the window, so the line with the selected word holds one word fewer, but it can be read without scrolling sideways.
  expect(prose.wholeVisibleWords).toBeGreaterThanOrEqual(high ? 2 : 3);
  if (high) expect(await content.evaluate(element => element.getBoundingClientRect().width - innerWidth)).toBeLessThan(40);
  if (high) expect(prose.fontSize).toBeGreaterThanOrEqual(32);
  expect(await page.evaluate(() => JSON.stringify((window as any).readingFixture.docs))).toBe(before);
  expect(await page.evaluate(() => (window as any).readingFixture.calls)).toEqual([]);
  await expect(page.locator('.markdown-editor')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(external).toEqual([]);expect(errors).toEqual([]);
  await page.screenshot({path:info.outputPath(`chapter-source-${high?'320-200HC':'desktop'}.png`),fullPage:true});
});
