import { expect, test, type Page } from '@playwright/test';
import {
  expectNoScrolling,
  namesOnMap,
  nextStep,
  openMenu,
  phase,
  playTurn,
  screenshot,
  territories,
  waitForMe,
} from './helpers';

/**
 * Measures the page after every change from now on. Returns a function that gets the
 * most it was ever too tall for the screen, in pixels.
 */
async function watchHeight(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const root = document.documentElement;
    new MutationObserver(() => {
      const extra = root.scrollHeight - root.clientHeight;
      root.dataset.extra = `${Math.max(extra, Number(root.dataset.extra ?? 0))}`;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => Number(document.documentElement.dataset.extra));
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`play a turn by tapping, in ${colorScheme} mode`, async ({ page }, testInfo) => {
    const shot = (name: string) => screenshot(page, testInfo, `${name}-${colorScheme}`);

    await page.emulateMedia({ colorScheme });
    await openMenu(page, 0.17);
    await page.getByRole('button', { name: 'Quick start' }).tap();
    await shot('bot-turn');
    expect(await waitForMe(page)).toBe('my turn');

    // With this game's fixed dice, an attack from Winterdeep takes Fennimoor.
    const source = page.getByRole('button', { name: /^Winterdeep/ });
    const target = page.getByRole('button', { name: /^Fennimoor/ });
    const slider = page.getByRole('slider', { name: 'Armies to move' });

    // Reinforce: one tap places one army, Undo takes it back, All places the rest.
    await expect(phase(page)).toHaveText(/Reinforce/);
    const end = nextStep(page);
    await expect(end).toBeDisabled();
    const before = (await source.getAttribute('aria-label')) ?? '';
    await source.tap();
    await expect(source).not.toHaveAttribute('aria-label', before);
    await shot('reinforce');
    await expectNoScrolling(page);
    await page.getByRole('button', { name: 'Undo' }).tap();
    await expect(source).toHaveAttribute('aria-label', before);
    await source.tap();
    await page.getByRole('button', { name: /^All/ }).tap();
    await end.tap();

    // Attack: source, target, then Blitz.
    await expect(phase(page)).toHaveText(/Attack/);
    await source.tap();
    await expect(target).toHaveAttribute('data-target', 'true');
    await target.tap();
    await expect(page.getByText(/% chance/)).toBeVisible();
    await shot('attack');
    await expectNoScrolling(page);
    await page.getByRole('button', { name: 'Blitz' }).tap();

    // Move in: the slider starts at the most, and can be turned down.
    await expect(phase(page)).toHaveText('You took Fennimoor');
    await expect(slider).toHaveValue('7');
    await slider.fill('4');
    // The badge counts down first, and then the territory turns blue.
    await expect(page.locator('.label.blue', { hasText: 'Fennimoor' })).toBeVisible();
    await shot('move-in');
    await expectNoScrolling(page);
    await page.getByRole('button', { name: 'Move in 4' }).tap();
    await expect(target).toHaveAttribute('aria-label', 'Fennimoor, Blue, 4 armies');

    // Fortify: move some back, which ends the turn.
    await end.tap();
    await expect(phase(page)).toHaveText(/Fortify/);
    await target.tap();
    await source.tap();
    await slider.fill('2');
    await shot('fortify');
    await expectNoScrolling(page);
    await page.getByRole('button', { name: 'Move 2, end turn' }).tap();
    await expect(target).toHaveAttribute('aria-label', 'Fennimoor, Blue, 2 armies');
    await expect(phase(page)).toHaveText(/turn/);
  });
}

test('six players fit on the screen in dark mode', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openMenu(page);
  await page.getByRole('button', { name: 'New game' }).tap();
  await page.getByRole('button', { name: 'Add player' }).tap();
  await page.getByRole('button', { name: 'Add player' }).tap();
  for (let seat = 2; seat <= 6; seat++) {
    await page.getByLabel(`Type of player ${seat}`).selectOption('easy');
  }
  await page.getByRole('button', { name: 'Start game' }).tap();
  // The third turn, by which time everyone has cards to show as well.
  for (let turn = 1; turn <= 3; turn++) {
    if ((await waitForMe(page)) === 'over') break;
    await territories(page, 'Blue').first().tap();
    await page.getByRole('button', { name: /^All/ }).tap();
    await nextStep(page).tap();
    if (turn === 3) break;
    await expect(phase(page)).toHaveText('Attack');
    await nextStep(page).tap();
    await expect(phase(page)).toHaveText('Fortify');
    await nextStep(page).tap();
  }
  await screenshot(page, testInfo, 'six-players-dark');
  await expectNoScrolling(page);
  await expect(page.getByRole('button', { name: 'Menu' })).toBeInViewport({ ratio: 1 });
});

test('a bot plays by itself until it is your turn', async ({ page }) => {
  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await expect(phase(page)).toHaveText('Green’s turn');
  await expect(phase(page)).toHaveText(/^Reinforce/, { timeout: 15_000 });
});

test('a tap that just misses a territory still counts', async ({ page }) => {
  // On a tiny screen, the south coast of Silkhaven is well within 30 pixels of its label.
  await page.setViewportSize({ width: 320, height: 568 });
  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await waitForMe(page);
  const territory = page.getByRole('button', { name: /^Silkhaven/ });
  const before = (await territory.getAttribute('aria-label')) ?? '';
  const box = await territory.boundingBox();
  if (!box) throw new Error('Silkhaven is not on the screen');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height + 3);
  await expect(territory).not.toHaveAttribute('aria-label', before);
});

/** Moves two fingers apart or together over the middle of the map, then lifts them. */
async function pinch(page: Page, from: number, to: number): Promise<void> {
  // Playwright can only tap with one finger, so this sends what the browser would.
  await page.locator('svg.map').evaluate(
    (svg, gaps) => {
      const box = svg.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const send = (type: string, finger: 1 | 2, gap: number) => {
        const x = middle + (finger === 1 ? -gap : gap) / 2;
        const target = document.elementFromPoint(x, y) ?? svg;
        const options = { pointerId: finger, isPrimary: finger === 1, bubbles: true };
        target.dispatchEvent(
          new PointerEvent(type, { ...options, clientX: x, clientY: y }),
        );
      };
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        const gap = type === 'pointerdown' ? gaps.from : gaps.to;
        send(type, 1, gap);
        send(type, 2, gap);
      }
    },
    { from, to },
  );
}

test('pinching zooms the map, dragging moves it, and taps still work', async ({
  page,
}, testInfo) => {
  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await waitForMe(page);
  const map = page.locator('svg.map');
  const territory = page.getByRole('button', { name: /^Stillmark/ });
  const width = async () => (await territory.boundingBox())?.width ?? 0;
  const label = (await territory.getAttribute('aria-label')) ?? '';
  const start = await width();

  await pinch(page, 50, 100);
  await expect.poll(width).toBeCloseTo(start * 2, 0);
  await pinch(page, 20, 200);
  await expect.poll(width).toBeCloseTo(start * 3, 0);
  await expectNoScrolling(page);

  // A drag that starts and ends on land moves the map, and doesn't count as a tap.
  const left = async () => (await territory.boundingBox())?.x ?? 0;
  const before = await left();
  const box = await map.boundingBox();
  if (!box) throw new Error('The map is not on the screen');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y);
  await page.mouse.move(x + 40, y);
  await page.mouse.up();
  await expect.poll(left).toBeCloseTo(before + 40, 0);
  await expect(territory).toHaveAttribute('aria-label', label);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);

  await territory.tap();
  await expect(territory).not.toHaveAttribute('aria-label', label);
  await screenshot(page, testInfo, 'zoomed');
  await page.getByRole('button', { name: 'Whole map' }).tap();
  await expect.poll(width).toBeCloseTo(start, 0);
  await expect(page.getByRole('button', { name: 'Whole map' })).toHaveCount(0);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  const still = reducedMotion === 'reduce';

  test(`dice and refused taps ${still ? 'fade' : 'move'} with Reduce Motion ${still ? 'on' : 'off'}`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion });
    await openMenu(page, 0.17);
    await page.getByRole('button', { name: 'Quick start' }).tap();
    await waitForMe(page);
    const animation = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).animationName);

    // Someone else's land shakes when you try to place an army on it.
    await page.getByRole('button', { name: /^Fennimoor/ }).tap();
    await expect(page.locator('.shake')).toHaveText(/Fennimoor/);
    expect(await animation('.shake')).toBe(still ? 'blink' : 'shake');

    await page.getByRole('button', { name: /^Winterdeep/ }).tap();
    await expect(page.locator('.shake')).toHaveCount(0);
    await page.getByRole('button', { name: /^All/ }).tap();
    await nextStep(page).tap();
    await page.getByRole('button', { name: /^Winterdeep/ }).tap();
    await page.getByRole('button', { name: /^Fennimoor/ }).tap();
    await page.getByRole('button', { name: 'Roll' }).tap();
    // Three dice against two.
    await expect(page.locator('.die')).toHaveCount(5);
    expect(await animation('.die')).toBe(still ? 'appear' : 'tumble');
    await page.waitForTimeout(700); // Long enough for the dice to settle.
    await screenshot(page, testInfo, `dice-${reducedMotion}`, 'allow');
    // By the end, the badge shows the same number as the button VoiceOver reads.
    const label = await page
      .getByRole('button', { name: /^Fennimoor/ })
      .getAttribute('aria-label');
    const badge = page.locator('.label', { hasText: 'Fennimoor' }).locator('.count');
    expect(label).toContain(`, ${await badge.textContent()} arm`);
  });
}

for (const { name, height, rem } of [
  { name: 'behind Safari’s toolbars', height: 548, rem: 17 },
  { name: 'with very large text', height: 667, rem: 30 },
]) {
  test(`everything can be reached on a small iPhone ${name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 375, height });
    await openMenu(page, 0.17);
    await page.addStyleTag({ content: `html { font-size: ${rem}px !important }` });
    await page.getByRole('button', { name: 'Quick start' }).tap();
    await waitForMe(page);
    await page.getByRole('button', { name: /^Winterdeep/ }).tap();
    await page.getByRole('button', { name: /^All/ }).tap();
    await expectNoScrolling(page);
    await nextStep(page).tap();
    await page.getByRole('button', { name: /^Winterdeep/ }).tap();
    await page.getByRole('button', { name: /^Fennimoor/ }).tap();
    await screenshot(page, testInfo, `small-${rem}`);
    await expectNoScrolling(page);
    await page.getByRole('button', { name: 'Blitz' }).tap();
    await expect(phase(page)).toHaveText('You took Fennimoor');
    await expectNoScrolling(page);
  });
}

test('names show only for the choice and where it can go', async ({ page }, testInfo) => {
  const shot = (name: string) => screenshot(page, testInfo, `names-${name}`);
  const winterdeep = page.getByRole('button', { name: /^Winterdeep/ });
  const fennimoor = page.getByRole('button', { name: /^Fennimoor/ });
  const tapSea = () => page.locator('svg.map').tap({ position: { x: 3, y: 3 } });
  /** What VoiceOver calls each place that the choice can go to, without the armies. */
  const targets = async () => {
    const labels = await page
      .locator('[data-target="true"]')
      .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')!));
    return labels.map((label) => label.split(',')[0]!);
  };

  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await waitForMe(page);
  expect(await namesOnMap(page)).toEqual([]);
  await shot('none');

  // Reinforce: the territory that gets the armies.
  await winterdeep.tap();
  expect(await namesOnMap(page)).toEqual(['Winterdeep']);
  await expect(page.locator('.controls')).toContainText('Winterdeep');
  await shot('reinforce');
  // A territory that can't be used still says what it is called.
  await fennimoor.tap();
  expect(await namesOnMap(page)).toEqual(['Fennimoor']);
  await tapSea();
  expect(await namesOnMap(page)).toEqual([]);

  // Attack: where it starts and everywhere it can go, also once a target is picked.
  await winterdeep.tap();
  await page.getByRole('button', { name: /^All/ }).tap();
  await nextStep(page).tap();
  expect(await namesOnMap(page)).toEqual([]);
  await winterdeep.tap();
  const enemies = await targets();
  expect(enemies).toContain('Fennimoor');
  expect(await namesOnMap(page)).toEqual(['Winterdeep', ...enemies].sort());
  await shot('attack');
  await fennimoor.tap();
  expect(await namesOnMap(page)).toEqual(['Winterdeep', ...enemies].sort());
  await expect(phase(page)).toHaveText(/Winterdeep \d+ → Fennimoor \d+/);
  await page.getByRole('button', { name: 'Blitz' }).tap();
  await page.getByRole('button', { name: /^Move in/ }).tap();
  await tapSea();
  expect(await namesOnMap(page)).toEqual([]);

  // Fortify: the same, between the player's own territories.
  await nextStep(page).tap();
  await fennimoor.tap();
  const own = await targets();
  expect(own).toContain('Winterdeep');
  expect(await namesOnMap(page)).toEqual(['Fennimoor', ...own].sort());
  await shot('fortify');
});

test('tapping the sea clears the choice', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await waitForMe(page);
  await territories(page, 'Blue').first().tap();
  await page.getByRole('button', { name: /^All/ }).tap();
  await nextStep(page).tap();
  await territories(page, 'Blue').first().tap();
  await page.locator('svg.map').tap({ position: { x: 3, y: 3 } });
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test('the suggested set shows straight away in a big hand', async ({
  page,
}, testInfo) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  await waitForMe(page);

  // Knocking players out can leave someone with a lot of cards. Deal them into the save.
  const save = await page.evaluate(() => {
    const it = JSON.parse(localStorage.getItem('meridian.save')!);
    it.game.players[it.game.currentPlayer].cards.push(...it.game.deck.splice(0, 14));
    it.game.tradeCount = 9;
    return JSON.stringify(it);
  });
  await page.addInitScript((text) => localStorage.setItem('meridian.save', text), save);
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).tap();
  await page.getByRole('button', { name: 'Cards 14' }).tap();

  const picked = page.locator('.cards [aria-pressed="true"]');
  await expect(picked).toHaveCount(3);
  const row = (await page.locator('.cards').boundingBox())!;
  // The third can stick out a little on a small phone, but it is easy to see.
  const last = (await picked.last().boundingBox())!;
  expect(last.x + last.width / 2).toBeLessThan(row.x + row.width);
  await screenshot(page, testInfo, 'big-hand');

  // The 10th trade is worth no more than the 6th.
  await page.getByRole('button', { name: 'Trade for 15' }).tap();
  await expect(page.getByRole('button', { name: 'Cards 11' })).toBeVisible();
});

test('a whole game against 3 Normal bots reaches the end', async ({ page }, testInfo) => {
  const shot = (name: string) => screenshot(page, testInfo, name);
  test.setTimeout(90_000);
  await openMenu(page, 0.7);
  await page.getByRole('button', { name: 'Quick start' }).tap();
  const tooTall = await watchHeight(page);

  while ((await waitForMe(page)) === 'my turn') {
    await playTurn(page, 'Blue', async () => {
      await shot('cards');
      await expectNoScrolling(page);
    });
  }

  await expect(page.getByRole('heading', { name: /won/ })).toBeVisible();
  await shot('game-over');
  expect(await tooTall()).toBe(0);
  await page.getByRole('button', { name: 'New game' }).tap();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
});
