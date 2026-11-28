export async function openLanguageMenu(page) {
  await page.locator('#extension-language').click();
  await page.waitForFunction(()=>document.activeElement===document.querySelector('.language-menu'));
  await page.locator('.language-menu').evaluate(async()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
export async function chooseLanguage(page, value) {
  await openLanguageMenu(page);
  await page.locator('.language-menu [data-language="'+value+'"]').click();
  await page.locator('.language-menu').waitFor({state:'hidden'});
}
