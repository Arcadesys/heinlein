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
