import { expect, test, type Page } from '@playwright/test';
import { expectNoScrolling, openMenu, screenshot, waitForMe } from './helpers';

/**
 * iOS 26 and later blurs the top of a Home Screen app, unless it finds a bar there: fixed,
 * solid, as wide as the screen and more than 10px tall. It looks 4px down from the middle
 * of the top edge. No desktop browser has the blur, so this checks for the bar instead.
 */
async function expectSolidTop(page: Page): Promise<void> {
  const top = await page.evaluate(() => {
    let element = document.elementFromPoint(innerWidth / 2, 4);
    while (element && getComputedStyle(element).position !== 'fixed') {
      element = element.parentElement;
    }
    if (!element) return null;
    const { width, height } = element.getBoundingClientRect();
    return {
      isFullWidth: width === innerWidth,
      isTallEnough: height > 10,
      color: getComputedStyle(element).backgroundColor,
      page: getComputedStyle(document.body).backgroundColor,
      bottom: height,
    };
  });
  expect(top).toMatchObject({ isFullWidth: true, isTallEnough: true });
  expect(top?.color).toBe(top?.page);
  // Nothing useful is hidden behind it.
  for (const button of await page.locator('header button').all()) {
    expect((await button.boundingBox())?.y).toBeGreaterThanOrEqual(top?.bottom ?? 0);
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the top of the Home Screen app stays sharp in ${colorScheme} mode`, async ({
    page,
  }, testInfo) => {
    // Playwright can't pretend to be a Home Screen app, so switch its styles on for good.
    let found = false;
    await page.route('**/*.css', async (route) => {
      const css = await (await route.fetch()).text();
      const always = css.replace(/@media \(display-mode:\s?standalone\)/g, '@media all');
      found = always !== css;
      await route.fulfill({ contentType: 'text/css', body: always });
    });
    await page.emulateMedia({ colorScheme });
    await openMenu(page, 0.17);
    expect(found).toBe(true);
    await expectSolidTop(page);
    await expectNoScrolling(page);

    await page.getByRole('button', { name: 'Settings' }).tap();
    await expectSolidTop(page);
    await page.getByRole('button', { name: 'Back' }).tap();
    await page.getByRole('button', { name: 'New game' }).tap();
    await expectSolidTop(page);
    await page.getByLabel('Type of player 2').selectOption('human');
    await page.getByRole('button', { name: 'Start game' }).tap();
    expect(await waitForMe(page)).toBe('handoff');
    await expectSolidTop(page);
    await page.getByRole('button', { name: 'Ready' }).tap();
    await expectSolidTop(page);
    await expectNoScrolling(page);
    await screenshot(page, testInfo, `standalone-${colorScheme}`);
  });
}
