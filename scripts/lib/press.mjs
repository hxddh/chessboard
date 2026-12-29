/**
 * Press a control of the finished game the way a person would (42.0): where
 * it stands when it is on the page, in the moves' ⋯ menu when that is where
 * it is (src/web/js/tool-menu.js: 复盘, 精细复盘, the live engine, the arrows,
 * 选对手接着下, 从这里续下, copy, export, the explorer). A control that is in
 * neither place times out, as a click on it did.
 * @param {import("playwright").Page} page
 * @param {string} id the control's own id
 */
export async function press(page, id) {
  const own = page.locator("#" + id).filter({ visible: true });
  if (await own.count()) return own.click();
  if (await page.evaluate(() => document.getElementById("more-row").hidden)) await page.click("#more-tools");
  return page.click("#more-" + id);
}
