/** Turning the phone on its side, which gives a wide map like Earth more room. */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { MapDefinition } from '../../src/core';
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

/** The names of continents that have a badge on the screen, and those that show in full. */
async function continents(page: Page) {
  return page.locator('.map-area').evaluate((area) => {
    const inside = area.getBoundingClientRect();
    const button = area.querySelector('.zoom-button')?.getBoundingClientRect();
    const territories = [...area.querySelectorAll('[role="button"]')].map(
      (it) => it.getAttribute('aria-label')!.split(',')[0]!,
    );
    const badges = [...area.querySelectorAll('.label circle')];
    const onScreen = territories.filter((_, index) => {
      const { left, right } = badges[index]!.getBoundingClientRect();
      const middle = (left + right) / 2;
      return middle > inside.left + 1 && middle < inside.right - 1;
    });
    const boxes = [...area.querySelectorAll('.continent')].map((it) => ({
      name: it.textContent!.replace(/ \+\d+$/, ''),
      box: it.getBoundingClientRect(),
    }));
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return {
      onScreen,
      full: boxes
        .filter(({ box }) => box.left >= inside.left && box.right <= inside.right)
        .filter(({ box }) => !button || !overlap(box, button))
        .map(({ name }) => name),
      clashes: boxes.filter(({ box, name }) =>
        boxes.some((other) => other.name < name && overlap(other.box, box)),
      ).length,
    };
  });
}

const EARTH = JSON.parse(readFileSync('src/maps/earth.json', 'utf8')) as MapDefinition;
/** Which continents on Earth these territories are in. */
const continentsOf = (names: string[]) =>
  EARTH.continents
    .filter(({ id }) =>
      EARTH.territories.some((it) => it.continent === id && names.includes(it.name)),
    )
    .map(({ name }) => name);

test('the names of continents stay on the screen while Earth is zoomed in', async ({
  page,
}, testInfo) => {
  await start(page, 'Earth');
  const check = async () => {
    const { onScreen, full, clashes } = await continents(page);
    expect(full).toEqual(expect.arrayContaining(continentsOf(onScreen)));
    expect(clashes).toBe(0);
    return continentsOf(onScreen);
  };
  expect(await check()).toEqual(
    expect.arrayContaining(['North America', 'South America', 'Europe', 'Africa']),
  );
  await screenshot(page, testInfo, 'earth-names');

  // In Safari, its bars leave less height, so the button is closer to the names.
  const phone = page.viewportSize()!;
  await page.setViewportSize({ ...phone, height: phone.height - 114 });
  await expect.poll(async () => (await continents(page)).full.length).toBeGreaterThan(3);
  await check();
  await page.setViewportSize(phone);
  await check();

  // From one end of the map to the other.
  const { x, y, width, height } = (await page.locator('.map-area').boundingBox())!;
  const drag = async (distance: number) => {
    const from = distance > 0 ? x + 20 : x + width - 20;
    await page.mouse.move(from, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(from + distance / 2, y + height / 2);
    await page.mouse.move(from + distance, y + height / 2);
    await page.mouse.up();
  };
  for (let i = 0; i < 4; i++) await drag(width - 40);
  const seen = new Set(await check());
  for (let i = 0; i < 20; i++) {
    await drag(-50);
    for (const name of await check()) seen.add(name);
  }
  expect(seen.size).toBe(6);

  // All of them have room when the whole map shows, and after turning the phone there and
  // back, they are on the screen again.
  await tap(page, 'Whole map');
  await expect.poll(async () => (await check()).length).toBe(6);
  await turnPhone(page);
  // Sideways, there is nothing to zoom. Wait for that, or the browser may miss the turn.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toHaveCount(0);
  expect((await check()).length).toBe(6);
  await turnPhone(page);
  await expect(page.getByRole('button', { name: 'Whole map' })).toBeVisible();
  await check();
});

test('Earth never shows whole for a moment before it zooms in', async ({ page }) => {
  await start(page, 'Earth');
  await turnPhone(page);
  await expect(page.getByRole('button', { name: 'Whole map' })).toHaveCount(0);
  // Note what is drawn in every frame while the phone turns back.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    const watch = () => {
      const map = document.querySelector('svg.map');
      if (map && innerWidth < innerHeight) seen.push(map.getAttribute('viewBox') ?? '');
      requestAnimationFrame(watch);
    };
    watch();
  });
  await turnPhone(page);
  await expect(page.getByRole('button', { name: 'Whole map' })).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((view) => view.startsWith('0 0 600'))).toEqual([]);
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
