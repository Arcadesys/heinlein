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
/** What leads to every command: Find or do with a book open, More without one. It takes the focus back afterwards. */
export const moreDoor=(page:Page)=>page.locator('.status-pill > :is(.more-actions,.pill-key):visible');
/** Opens More as it first appears, with only the everyday commands. */
export async function openMenu(page:Page){
 const door=moreDoor(page);await door.focus();await page.keyboard.press('Enter');
 const all=page.locator('.palette-browse');if(await all.isVisible())await all.click();
 await expect(page.getByRole('dialog',{name:'More actions',exact:true})).toBeVisible();
}
/** Opens More with every command showing: This scene, This book, The app. */
export async function openMore(page:Page){
 await showControls(page);
 const nav=page.getByRole('dialog',{name:'Navigation',exact:true});if(await nav.isVisible())await page.keyboard.press('Escape');
 await openMenu(page);await unfoldMore(page);
}
export async function unfoldMore(page:Page){
 const all=page.getByRole('button',{name:'Show all commands',exact:true});if(await all.isVisible())await all.click();
}
/** A launch with a project to return to lands on Home. This goes on to the page, as a writer would. */
export async function keepWriting(page:Page){
 const go=page.locator('.home .home-write');await expect(go).toBeFocused();await page.keyboard.press('Enter');await expect(page.locator('.home')).toHaveCount(0);
}

/** Navigation is a command, not a button in the bar, once a book is open. Opens it when it is closed. */
export async function openNavigation(page:Page){if(await page.locator('.navigation-toggle').getAttribute('aria-expanded')!=='true')await page.keyboard.press('ControlOrMeta+\\');}
