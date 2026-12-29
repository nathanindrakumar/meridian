/** Turning the phone on its side, which gives a wide map like Earth more room. */
import { expect, test, type Page } from '@playwright/test';
import {
  expectNoScrolling,
  namesOnMap,
  nextStep,
  openMenu,
  playTurn,
  screenshot,
  territories,
  turnPhone,
  waitForMe,
} from './helpers';

const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).tap();

async function start(page: Page, map: string): Promise<void> {
  await openMenu(page, 0.4);
  await tap(page, 'New game');
  await tap(page, /Change$/);
  await tap(page, new RegExp(`^${map}`));
  await tap(page, 'Start game');
  expect(await waitForMe(page)).toBe('my turn');
}

/** Where the map's part of the screen is, and every army badge on it. */
async function measure(page: Page) {
  return page.locator('.map-area').evaluate((area) => {
    const edges = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const badges = [...area.querySelectorAll('.label circle')].map(edges);
    const inside = edges(area);
    return {
      area: inside,
      badges,
      size: badges[0]!.right - badges[0]!.left,
      outside: badges.filter(
        (badge) =>
          badge.left < inside.left - 1 ||
          badge.right > inside.right + 1 ||
          badge.top < inside.top - 1 ||
          badge.bottom > inside.bottom + 1,
      ).length,
    };
  });
}

test('Earth starts zoomed in on an upright phone, and shows it all sideways', async ({
  page,
}, testInfo) => {
  await start(page, 'Earth');
  const upright = await measure(page);
  // It fills the height, so there is more of it to the left and to the right.
  expect(upright.outside).toBeGreaterThan(10);
  const tops = upright.badges.map((badge) => badge.top);
  const height = upright.area.bottom - upright.area.top;
  expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(height * 0.55);
  expect(Math.min(...tops)).toBeGreaterThanOrEqual(upright.area.top);
  await screenshot(page, testInfo, 'earth-upright');

  // Dragging reaches both ends, and doesn't count as a tap.
  const middle = (upright.area.top + upright.area.bottom) / 2;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(from, middle);
    await page.mouse.down();
    await page.mouse.move((from + to) / 2, middle);
    await page.mouse.move(to, middle);
    await page.mouse.up();
  };
  const see = (name: string) =>
    expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeInViewport();
  await drag(20, 350);
  await drag(20, 350);
  await see('Alaska');
  for (let i = 0; i < 4; i++) await drag(350, 20);
  await see('Japan');
  expect(await namesOnMap(page)).toEqual([]);

  // The whole map is one tap away, and so is the way back.
  await tap(page, 'Whole map');
  await expect.poll(async () => (await measure(page)).outside).toBe(0);
  const whole = await measure(page);
  await screenshot(page, testInfo, 'earth-whole');
  await tap(page, 'Zoom in');
  await expect.poll(async () => (await measure(page)).size).toBeCloseTo(upright.size, 1);

  await turnPhone(page);
  await expect.poll(async () => (await measure(page)).outside).toBe(0);
  const sideways = await measure(page);
  expect(sideways.size).toBeGreaterThan(whole.size * 1.15);
  await expect(page.getByRole('button', { name: /^(Whole map|Zoom in)$/ })).toHaveCount(
    0,
  );
  await expectNoScrolling(page);
  await screenshot(page, testInfo, 'earth-sideways');

  await turnPhone(page);
  await expect.poll(async () => (await measure(page)).size).toBeCloseTo(upright.size, 1);
});

test('only wide maps start zoomed in', async ({ page }) => {
  await start(page, 'Meridian');
  expect((await measure(page)).outside).toBe(0);
  await expect(page.getByRole('button', { name: /^(Whole map|Zoom in)$/ })).toHaveCount(
    0,
  );
  await turnPhone(page);
  await expect.poll(async () => (await measure(page)).outside).toBe(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every screen works sideways, in ${colorScheme} mode`, async ({
    page,
  }, testInfo) => {
    const shot = (name: string) =>
      screenshot(page, testInfo, `sideways-${name}-${colorScheme}`);
    const fits = async () => {
      const root = page.locator('html');
      expect(await root.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
    };
    await page.emulateMedia({ colorScheme });
    await turnPhone(page);
    await openMenu(page, 0.4);
    await fits();
    await shot('menu');
    for (const screen of ['Settings', 'How to play']) {
      await tap(page, screen);
      await fits();
      await tap(page, 'Back');
    }
    await tap(page, 'New game');
    // Only Earth asks for it, because it is so wide.
    const advice = page.getByText(/on its side/);
    await expect(advice).toHaveCount(0);
    await tap(page, /Change$/);
    await fits();
    await tap(page, /^Earth/);
    await expect(advice).toBeVisible();
    // Six players are the most that have to fit.
    while (await page.getByRole('button', { name: 'Add player' }).isVisible())
      await tap(page, 'Add player');
    await fits();
    await shot('new-game');
    await tap(page, 'Start game');
    expect(await waitForMe(page)).toBe('my turn');
    await shot('six-players');

    // The controls are beside the map, and nothing is cut off or out of reach.
    const { area } = await measure(page);
    const isBeside = async () => {
      const panel = (await page.locator('.panel').boundingBox())!;
      expect(panel.x).toBeGreaterThanOrEqual(area.right - 1);
      const players = (await page.locator('.players').boundingBox())!;
      expect(players.x).toBeGreaterThanOrEqual(area.right - 1);
      expect(players.y + players.height).toBeLessThanOrEqual(panel.y + 1);
      const { width, height } = page.viewportSize()!;
      // A hand of cards can be too tall, and scrolls. It should never be too wide.
      const cards = page.locator('.cards');
      for (const wide of await cards.evaluateAll((all) =>
        all.map((each) => each.scrollWidth - each.clientWidth),
      ))
        expect(wide).toBe(0);
      const buttons = page.locator('.panel button:not(.card):visible, .players li');
      for (const box of await buttons.evaluateAll((all) =>
        all.map((each) => each.getBoundingClientRect().toJSON()),
      )) {
        expect(box.left).toBeGreaterThanOrEqual(area.right - 1);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.bottom).toBeLessThanOrEqual(height);
      }
      await expectNoScrolling(page);
    };
    await isBeside();

    await territories(page, 'Blue').first().dispatchEvent('click');
    await tap(page, /^All/);
    await isBeside();
    await nextStep(page).tap();
    // The last of these that can attack is as good as any.
    for (const own of await territories(page, 'Blue').all()) {
      await own.dispatchEvent('click');
      if ((await page.locator('[data-target="true"]').count()) > 0) break;
    }
    await shot('attack');
    await page.locator('[data-target="true"]').first().dispatchEvent('click');
    await expect(page.getByRole('button', { name: 'Blitz' })).toBeVisible();
    await isBeside();
    await shot('target');

    // Safari's bar takes some of the height, and Blitz still has to be in reach.
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 325 });
    const hiddenControls = () =>
      page.locator('.controls').evaluate((it) => it.scrollHeight - it.clientHeight);
    await expect.poll(hiddenControls).toBe(0);
    await shot('target-in-safari');
    await page.setViewportSize({ width, height });
    for (let turn = 0; turn < 12; turn++) {
      await playTurn(page, 'Blue', async () => {
        await isBeside();
        await shot('cards');
      });
      if ((await waitForMe(page)) === 'over') break;
      await isBeside();
    }
  });
}
