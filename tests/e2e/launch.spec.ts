import { expect, test, type Page } from '@playwright/test';
import { openMenu, playTurn, screenshot, waitForMe } from './helpers';

const tap = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).tap();

async function expectNoSidewaysScrolling(page: Page): Promise<void> {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra).toBe(0);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`How to play, in ${colorScheme} mode`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    await openMenu(page);
    await expect(page.getByText('No accounts, ads or tracking.')).toBeVisible();
    await tap(page, 'How to play');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to play');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Your turn',
      'Dice',
      'Cards',
      'Handy to know',
      'Playing online',
      'Add it to your Home Screen',
      'Privacy',
    ]);
    // The numbers come from the rules, so check that they read well.
    const guide = page.getByRole('main');
    await expect(guide).toContainText('1 army for every 3 territories');
    await expect(guide).toContainText('worth 4 armies, then 6, 8, 10, 12 and 15');
    await expectNoSidewaysScrolling(page);
    await screenshot(page, testInfo, `how-to-play-${colorScheme}`);
    // Online games do leave the phone, so the privacy note has to say so.
    await guide
      .getByText('It is deleted a day after the last move.')
      .scrollIntoViewIfNeeded();
    await screenshot(page, testInfo, `how-to-play-end-${colorScheme}`);
    // The way back stays in sight on this long page.
    await expect(page.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });
    await tap(page, 'Back');
    await expect(page.getByRole('button', { name: 'Quick start' })).toBeVisible();
  });
}

test('How to play copes with very large text', async ({ page }, testInfo) => {
  await openMenu(page);
  await page.addStyleTag({ content: 'html { font-size: 30px !important }' });
  await tap(page, 'How to play');
  await expectNoSidewaysScrolling(page);
  await screenshot(page, testInfo, 'how-to-play-large');
});

test('How to play opens at the top, even after scrolling the menu', async ({ page }) => {
  await openMenu(page);
  // Text this large makes the menu taller than the screen.
  await page.addStyleTag({ content: 'html { font-size: 40px !important }' });
  await page.getByRole('button', { name: 'Settings' }).scrollIntoViewIfNeeded();
  await tap(page, 'How to play');
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('the Home Screen app does not explain how to install itself', async ({ page }) => {
  // Playwright can't pretend to be a Home Screen app, so switch its styles on for good.
  await page.route('**/*.css', async (route) => {
    const css = await (await route.fetch()).text();
    const always = css.replace(/@media \(display-mode:\s?standalone\)/g, '@media all');
    await route.fulfill({ contentType: 'text/css', body: always });
  });
  await openMenu(page);
  await tap(page, 'How to play');
  await expect(page.getByRole('heading', { name: 'Privacy' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Home Screen/ })).toBeHidden();
});

/** The privacy note is a promise, so check that the app keeps it. */
test('nothing leaves the phone', async ({ page, context, baseURL }) => {
  const elsewhere: string[] = [];
  const sent: string[] = [];
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.protocol.startsWith('http')) return; // For example data: and blob:
    if (url.origin !== new URL(baseURL ?? '').origin) elsewhere.push(url.href);
    if (request.method() !== 'GET' || url.search.length > 0) sent.push(url.href);
  });
  await openMenu(page);
  await tap(page, 'Quick start');
  await waitForMe(page);
  await playTurn(page, 'Blue');
  await tap(page, 'Menu');
  expect(elsewhere).toEqual([]);
  // The service worker asks for files with a version number at the end. Nothing else may
  // carry anything along.
  expect(sent.filter((url) => !/\?__WB_REVISION__=\w+$/.test(url))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});
