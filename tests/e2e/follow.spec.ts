/** A zoomed map slides to what the bots do, and then back to where you left it. */
import { expect, test, type Page } from '@playwright/test';
import { nextStep, openMenu, phase, turnPhone } from './helpers';

const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).tap();

/** A bot moves this often, and the map takes this long to slide, both in milliseconds. */
const MOVE = 600;
const SLIDE = 300;

/**
 * Starts a game on Earth, in which three bots play before you. The clock stands still, and
 * only moves on when a test says so. That makes every run the same, however slow it is.
 */
async function startEarth(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-01-01T08:00:00') });
  await openMenu(page, 0.4);
  await tap(page, 'New game');
  await tap(page, /Change$/);
  await tap(page, /^Earth/);
  await page.clock.pauseAt(new Date('2026-01-01T09:00:00'));
  await tap(page, 'Start game');
  await expect(phase(page)).toHaveText(/turn$/);
  // The map measures the screen before it zooms in.
  await expect(page.getByRole('button', { name: 'Whole map' })).toBeVisible();
}

/** Moves the clock on, and waits until React has drawn what changed. */
async function pass(page: Page, time: number): Promise<void> {
  await page.clock.runFor(time);
  await page.evaluate(async () => {
    // React waits its turn with a message to itself, so a message sent later comes after.
    for (let turn = 0; turn < 3; turn++) {
      await new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = resolve;
        port2.postMessage(null);
      });
    }
  });
}

/** Time for a last look at the bots' moves, and then for sliding back. */
async function goBack(page: Page): Promise<void> {
  await pass(page, MOVE);
  await pass(page, SLIDE + 50);
}

interface Look {
  /** Whose turn it is, or the phase in your turn. */
  phase: string;
  /** The territories that are picked, with whether each one's badge is on the screen. */
  picked: Record<string, boolean>;
  /** Whether all of the dice are on the screen, if some have just been rolled. */
  dice: boolean | null;
  /** Where Sahara's badge is, to tell whether the map has moved. */
  sahara: number[];
}

/** What the screen shows now. */
function look(page: Page): Promise<Look> {
  return page.locator('.map-area').evaluate((area) => {
    const inside = area.getBoundingClientRect();
    const badges = [...area.querySelectorAll('.label circle')].map((circle) =>
      circle.getBoundingClientRect(),
    );
    const isInside = ({ left, right, top, bottom }: DOMRect) =>
      left >= inside.left &&
      right <= inside.right &&
      top >= inside.top &&
      bottom <= inside.bottom;
    const picked: Record<string, boolean> = {};
    let sahara: number[] = [];
    area.querySelectorAll('[role="button"]').forEach((territory, index) => {
      const name = territory.ariaLabel?.split(',')[0] ?? '';
      const badge = badges[index]!;
      if (name === 'Sahara') sahara = [badge.left, badge.top].map(Math.round);
      if (territory.ariaPressed !== 'true') return;
      picked[name] = isInside(badge);
    });
    const phase = document.querySelector('[data-testid="phase"]')?.textContent ?? '';
    // Every battle draws its own dice. Mark them, to know next time that they are old.
    const plate = area.querySelector<SVGGElement>('.plate:not([data-seen])');
    const dice = plate && isInside(plate.getBoundingClientRect());
    if (plate) plate.dataset.seen = 'yes';
    return { phase, picked, dice, sahara };
  });
}

/** Lets the bots play until `isEnough`, and returns what showed `wait` after every move. */
async function playUntil(
  page: Page,
  isEnough: (now: Look) => boolean,
  wait = SLIDE + 50,
): Promise<Look[]> {
  const looks: Look[] = [];
  for (let move = 0; move < 150; move++) {
    await pass(page, wait);
    const now = await look(page);
    looks.push(now);
    if (isEnough(now)) return looks;
    await pass(page, MOVE - wait);
  }
  throw new Error('This took too long');
}

const isMyTurn = ({ phase }: Look) => !phase.endsWith('turn');
const isOffScreen = ({ picked, dice }: Look) =>
  dice === false || Object.values(picked).includes(false);

/** Drags the map with one finger, from the middle of the screen. */
async function drag(page: Page, distance: number): Promise<void> {
  const { x, y, width, height } = (await page.locator('.map-area').boundingBox())!;
  const [left, top] = [x + width / 2, y + height / 2];
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left + distance / 2, top);
  await page.mouse.move(left + distance, top);
  await page.mouse.up();
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  // With Reduce Motion on, the map jumps to the move instead of sliding there.
  const wait = reducedMotion === 'reduce' ? 10 : SLIDE + 50;
  test(`the map follows every move of the bots, and then goes back (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await startEarth(page);
    const { sahara } = await look(page);
    const looks = await playUntil(page, isMyTurn, wait);
    expect(looks.length).toBeGreaterThan(10);
    expect(looks.filter(isOffScreen)).toEqual([]);
    expect(looks.some((now) => now.dice)).toBe(true);
    expect(looks.some((now) => now.sahara.join() !== sahara.join())).toBe(true);

    // There is time for a last look at what happened, and then it is back where it was.
    for (let step = 0; step < 2; step++) {
      await pass(page, 100);
      expect((await look(page)).sahara).toEqual(looks.at(-1)?.sahara);
    }
    await goBack(page);
    expect((await look(page)).sahara).toEqual(sahara);

    // Turning the phone starts the map afresh, but the bots' last move is old news.
    await turnPhone(page);
    await expect(page.getByRole('button', { name: 'Whole map' })).toHaveCount(0);
    await turnPhone(page);
    await expect(page.getByRole('button', { name: 'Whole map' })).toBeVisible();
    await pass(page, SLIDE + 50);
    expect((await look(page)).sahara).toEqual(sahara);
  });
}

test('some moves would be off the screen without following them', async ({ page }) => {
  await startEarth(page);
  let missed = 0;
  // Dragging back and forth a little before every move keeps the map where it is.
  for (let move = 0; move < 60 && missed === 0; move++) {
    await drag(page, 20);
    await drag(page, -20);
    await pass(page, MOVE);
    if (isOffScreen(await look(page))) missed++;
  }
  expect(missed).toBe(1);
});

test('a slide is smooth', async ({ page }) => {
  await startEarth(page);
  const places = new Set<string>();
  const { sahara } = await look(page);
  for (let step = 0; step < 600 && places.size < 4; step++) {
    await pass(page, 50);
    const now = (await look(page)).sahara.join();
    if (now !== sahara.join()) places.add(now);
  }
  // Every 50 milliseconds, it is a little further.
  expect(places.size).toBeGreaterThanOrEqual(4);
});

test('dragging in a bot’s turn stops the sliding for that turn', async ({ page }) => {
  await startEarth(page);
  await pass(page, MOVE);
  const { phase: bot } = await look(page);
  await drag(page, -100);
  const { sahara } = await look(page);
  const looks = await playUntil(page, (now) => now.phase !== bot);
  for (const now of looks.slice(0, -1)) expect(now.sahara).toEqual(sahara);

  // The next bot's moves are followed again, and you get your own view back.
  const rest = await playUntil(page, isMyTurn);
  expect(rest.some((now) => now.sahara.join() !== sahara.join())).toBe(true);
  await goBack(page);
  expect((await look(page)).sahara).toEqual(sahara);
});

test('a skip goes straight back, and the whole map keeps still', async ({ page }) => {
  await startEarth(page);
  const { sahara } = await look(page);
  await playUntil(page, (now) => now.sahara.join() !== sahara.join());
  while (!(await nextStep(page).isVisible())) await tap(page, 'Skip');
  await pass(page, SLIDE + 50);
  expect((await look(page)).sahara).toEqual(sahara);

  // Now with all of the map showing.
  await tap(page, 'Whole map');
  const whole = (await look(page)).sahara;
  const own = page.getByRole('button', { name: /, Blue, \d+ arm/ }).first();
  await own.dispatchEvent('click');
  await tap(page, /^All/);
  for (let step = 0; step < 2; step++) await nextStep(page).tap();
  const looks = await playUntil(page, isMyTurn);
  for (const now of looks) expect(now.sahara).toEqual(whole);
});

test('the map never slides away from under your finger', async ({ page }) => {
  await startEarth(page);
  const { sahara } = await look(page);
  const isAway = (now: Look) => now.sahara.join() !== sahara.join();
  await playUntil(page, isMyTurn);
  // The last move is still in view, and the map is about to go back.
  const last = await look(page);
  expect(isAway(last)).toBe(true);
  const { x, y, width, height } = (await page.locator('.map-area').boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await pass(page, 2 * MOVE);
  expect((await look(page)).sahara).toEqual(last.sahara);
  await page.mouse.up();
  await pass(page, 2 * MOVE);
  expect((await look(page)).sahara).toEqual(last.sahara);
});

test('dragging before a bot’s first move counts for that turn too', async ({ page }) => {
  await startEarth(page);
  const { phase: bot } = await look(page);
  await drag(page, -100);
  const { sahara } = await look(page);
  const looks = await playUntil(page, (now) => now.phase !== bot);
  expect(looks.length).toBeGreaterThan(2);
  for (const now of looks.slice(0, -1)) expect(now.sahara).toEqual(sahara);
});

test('a drag that lasts into the next bot’s turn holds on to the map', async ({
  page,
}) => {
  await startEarth(page);
  await pass(page, MOVE);
  const { phase: bot } = await look(page);
  const { x, y, width, height } = (await page.locator('.map-area').boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 - 50, y + height / 2);
  const { sahara } = await look(page);
  await playUntil(page, (now) => now.phase !== bot);
  const looks = await playUntil(page, isMyTurn);
  for (const now of looks) expect(now.sahara).toEqual(sahara);
  await page.mouse.up();
});
