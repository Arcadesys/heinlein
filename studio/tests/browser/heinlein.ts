import {expect,type Page} from '@playwright/test';
/** The Heinlein button asks what you want help with; Review the scene or chapter opens Review. */
export async function openHeinleinReview(page:Page) {
 const review=page.getByRole('region',{name:'Heinlein Review',exact:true});
 if(!await review.isVisible()){await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door [data-choice="review"]').click();}
 await expect(review).toBeVisible();
}
/** Opens Heinlein ready to Ask (or Revise) about the highlighted words or the scene. */
export async function openHeinleinAsk(page:Page) {
 await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door [data-choice="ask"]').click();
}
/** Past conversations live behind the toolbar's one Heinlein button. */
export async function openHistory(page:Page){
 await page.locator('.heinlein-launch:visible').first().click();await page.locator('.heinlein-door').getByRole('button',{name:'Past conversations'}).click();
}
/** Everything beside the page is hidden while typing. Moving the pointer brings it back, as it does for a writer. */
export async function showControls(page:Page){
 if(!await page.locator('.studio.writing-only').count())return;
 await page.mouse.move(300,300);await page.mouse.move(310,310);await expect(page.locator('.studio.writing-only')).toHaveCount(0);
}
/** Opens More with every group unfolded: This scene, This book, The app. */
export async function openMore(page:Page){
 await showControls(page);
 const nav=page.getByRole('dialog',{name:'Navigation',exact:true});if(await nav.isVisible())await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'More actions',exact:true}).click();await unfoldMore(page);
}
export async function unfoldMore(page:Page){
 await page.locator('.more-group-rest:not([hidden])').evaluateAll(folds=>folds.forEach(fold=>{(fold as HTMLDetailsElement).open=true;}));
}
