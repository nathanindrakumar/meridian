import { expect, test, type Page } from '@playwright/test';
import {
  expectNoScrolling,
  namesOnMap,
  nextStep,
  openMenu,
  phase,
  playTurn,
  screenshot,
  waitForMe,
} from './helpers';

const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).tap();

/** What VoiceOver would read for every territory: its name, owner and armies. */
const board = (page: Page) =>
  page
    .locator('svg.map [role="button"]')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));

/** The saved game, as the app stored it. */
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('meridian.save') ?? 'null'));

async function expectNoSidewaysScrolling(page: Page): Promise<void> {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra).toBe(0);
}

test('the menu screens cope with very large text', async ({ page }, testInfo) => {
  await openMenu(page);
  await page.addStyleTag({ content: 'html { font-size: 30px !important }' });
  await expectNoSidewaysScrolling(page);
  await tap(page, 'Settings');
  await expectNoSidewaysScrolling(page);
  await screenshot(page, testInfo, 'settings-large');
  await tap(page, 'Back');
  await tap(page, 'New game');
  await expectNoSidewaysScrolling(page);
  await screenshot(page, testInfo, 'new-game-large');
  await tap(page, /Change$/);
  await expectNoSidewaysScrolling(page);
  await screenshot(page, testInfo, 'maps-large');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every menu screen, in ${colorScheme} mode`, async ({ page }, testInfo) => {
    const shot = (name: string) => screenshot(page, testInfo, `${name}-${colorScheme}`);
    await page.emulateMedia({ colorScheme });
    await openMenu(page, 0.17);

    await tap(page, 'Settings');
    await expectNoSidewaysScrolling(page);
    await shot('settings');
    await tap(page, 'Back');

    await tap(page, 'New game');
    await page.getByLabel('Type of player 2').selectOption('human');
    await page.getByLabel('Name of player 1').fill('Ana');
    await page.getByLabel('Name of player 2').fill('Ben');
    await page.getByRole('switch', { name: /Quick game/ }).tap();
    await expectNoSidewaysScrolling(page);
    await shot('new-game');
    await tap(page, 'Start game');
    expect(await waitForMe(page)).toBe('handoff');
    await shot('pass');
    await tap(page, 'Ready');

    await tap(page, 'Menu');
    await expect(page.getByRole('button', { name: /^Resume/ })).toHaveText(
      /Round 1, just now.*Ana/,
    );
    await shot('resume');
    await tap(page, 'Quick start');
    await expect(page.getByRole('dialog')).toHaveText(/replaces the one/);
    await shot('replace');
    // Cancelling keeps the game.
    await tap(page, 'Cancel');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await tap(page, /^Resume/);
    expect(await waitForMe(page)).toBe('handoff');
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`choosing a map, in ${colorScheme} mode`, async ({ page }, testInfo) => {
    const shot = (name: string) => screenshot(page, testInfo, `${name}-${colorScheme}`);
    const title = page.getByRole('heading', { level: 1 });
    await page.emulateMedia({ colorScheme });
    await openMenu(page, 0.17);
    await tap(page, 'New game');
    // What is filled in already has to survive a visit to the maps.
    await page.getByLabel('Name of player 1').fill('Ana');
    await tap(page, 'Remove player 4');
    await tap(page, /^Meridian.*Change$/);

    await expect(title).toHaveText('Choose a map');
    const section = (name: string) =>
      page.getByRole('list', { name }).getByRole('button');
    const fictional = section('Fictional maps');
    const realistic = section('Realistic maps');
    await expect(fictional).toHaveText([
      /^Meridian/,
      /^Innermere/,
      /^Lantern Isles/,
      /^Twinshore/,
    ]);
    await expect(realistic).toHaveText([
      /^Earth/,
      /^South East Asia/,
      /^South Asia/,
      /^British Isles/,
    ]);
    await expect(fictional.first()).toHaveAttribute('aria-pressed', 'true');
    await expectNoSidewaysScrolling(page);
    await shot('maps');
    await realistic.last().scrollIntoViewIfNeeded();
    await shot('maps-realistic');
    // Going back changes nothing.
    await tap(page, 'Back');
    await expect(page.getByRole('button', { name: /^Meridian.*Change$/ })).toBeVisible();

    await tap(page, /Change$/);
    await realistic.last().tap();
    await expect(title).toHaveText('New game');
    // The last map is further down, but the next screen starts at the top.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByLabel('Name of player 1')).toHaveValue('Ana');
    await expect(page.getByLabel('Name of player 4')).toHaveCount(0);
    await shot('new-game-map');
    await tap(page, /^British Isles.*Change$/);
    await expect(realistic.last()).toHaveAttribute('aria-pressed', 'true');
    await expect(fictional.first()).toHaveAttribute('aria-pressed', 'false');
    await realistic.last().tap();

    await tap(page, 'Start game');
    expect(await waitForMe(page)).toBe('my turn');
    expect(await board(page)).toHaveLength(36);
    expect((await saved(page)).game.mapId).toBe('british-isles');
    await page.reload();
    await tap(page, /^Resume/);
    expect(await waitForMe(page)).toBe('my turn');
    expect(await board(page)).toHaveLength(36);
  });
}

/** Switches Undo on or off in Settings, starting from the menu and ending there. */
async function toggleUndo(page: Page): Promise<void> {
  await tap(page, 'Settings');
  await page.getByRole('switch', { name: /Undo/ }).tap();
  await tap(page, 'Back');
}

/**
 * Taps every territory in turn. Each one has to show its name and no other, with no army
 * badge in front of any part of it. Undo has to be on, because these taps also place
 * armies, and the last one would start the attack.
 */
async function expectReadableNames(page: Page): Promise<void> {
  // With less motion, a refused tap blinks and doesn't shake, so everything stays put.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = await page.locator('svg.map').evaluate(async (map) => {
    const found: string[] = [];
    for (const territory of map.querySelectorAll('[role="button"]')) {
      const called = territory.getAttribute('aria-label')!.split(',')[0]!;
      territory.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise(requestAnimationFrame);

      const names = [...map.querySelectorAll('.label .name')];
      const [name] = names;
      if (names.length !== 1 || name?.textContent !== called) {
        found.push(`${called} shows ${names.map((each) => each.textContent).join()}`);
        continue;
      }
      const { left, top, width, height } = name.getBoundingClientRect();
      const others = [...map.querySelectorAll('.label')]
        .filter((label) => !label.contains(name))
        .map((label) => label.querySelector('circle')!.getBoundingClientRect());
      // Looks at 60 points along the middle of the name.
      const covered = Array.from(
        { length: 60 },
        (_, i) => left + ((i + 0.5) * width) / 60,
      ).filter((x) =>
        others.some((badge) => {
          const radius = badge.width / 2;
          const dx = x - (badge.left + radius);
          const dy = top + height / 2 - (badge.top + radius);
          return Math.hypot(dx, dy) < radius;
        }),
      );
      if (covered.length > 0) found.push(`${called} is behind a badge`);
    }
    return found;
  });
  expect(problems).toEqual([]);
  await page.emulateMedia({ reducedMotion: null });
}

// Whole games are played elsewhere, and the rules are the same on every map. What differs
// is the drawing, so this looks at that and plays the first few rounds.
for (const name of [
  'Meridian',
  'Innermere',
  'Lantern Isles',
  'Twinshore',
  'Earth',
  'South East Asia',
  'South Asia',
  'British Isles',
]) {
  test(`playing on ${name}`, async ({ page }, testInfo) => {
    const shot = (mode: string) =>
      screenshot(page, testInfo, `${name.toLowerCase().replaceAll(' ', '-')}-${mode}`);
    await openMenu(page, 0.4);
    await toggleUndo(page);
    await tap(page, 'New game');
    await tap(page, /Change$/);
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).tap();
    await tap(page, 'Start game');
    expect(await waitForMe(page)).toBe('my turn');
    expect(await namesOnMap(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });
    await shot('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('dark');
    await expectReadableNames(page);
    // Play on without Undo, as most people will.
    await tap(page, 'Menu');
    await toggleUndo(page);
    await tap(page, /^Resume/);
    // A wide map starts zoomed in, with some of the territories off the screen.
    if (name === 'Earth') await tap(page, 'Whole map');

    const round = async () => (await saved(page)).game.round;
    const first = await round();
    while ((await round()) < first + 3) {
      await playTurn(page, 'Blue');
      await expectNoScrolling(page);
      if ((await waitForMe(page)) === 'over') return;
    }
  });
}

test('closing the app in the middle of an attack loses nothing', async ({ page }) => {
  await openMenu(page, 0.17);
  await tap(page, 'Quick start');
  await waitForMe(page);
  await page.getByRole('button', { name: /^Winterdeep/ }).tap();
  await tap(page, /^All/);
  await page.getByRole('button', { name: /^Winterdeep/ }).tap();
  await page.getByRole('button', { name: /^Fennimoor/ }).tap();
  await tap(page, 'Blitz');
  // Fennimoor has fallen, and the armies haven't moved in yet.
  await expect(phase(page)).toHaveText('You took Fennimoor');
  const before = { board: await board(page), game: (await saved(page)).game };
  expect(before.board).toHaveLength(40);

  await page.reload();
  await tap(page, /^Resume/);
  await expect(phase(page)).toHaveText('You took Fennimoor');
  expect({ board: await board(page), game: (await saved(page)).game }).toEqual(before);
  await tap(page, /^Move in/);
  await expect(phase(page)).toHaveText(/Attack/);
});

test('a broken save gives a message, and a new game still starts', async ({ page }) => {
  await openMenu(page);
  await page.evaluate(() =>
    localStorage.setItem('meridian.save', '{"savedAt":1,"game":{"schemaVersion":0}}'),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText(/can’t be opened/);
  await expect(page.getByRole('button', { name: /^Resume/ })).toHaveCount(0);
  await tap(page, 'Quick start');
  await expect(phase(page)).toBeVisible();
  await tap(page, 'Menu');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('settings take effect, and are still there after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openMenu(page, 0.17);
  await tap(page, 'Settings');
  await page.getByText('Instant', { exact: true }).tap();
  await page.getByText('Dark', { exact: true }).tap();
  await page.getByRole('switch', { name: /Battle odds/ }).tap();
  await page.getByRole('switch', { name: /Confirm/ }).tap();
  await page.getByRole('switch', { name: /Undo/ }).tap();
  await page.reload();

  const background = (color: string) =>
    expect(page.locator('body')).toHaveCSS('background-color', color);
  await background('rgb(18, 20, 23)');
  await expect(page.locator('meta[data-mode="dark"]')).toHaveAttribute('media', 'all');
  await expect(page.locator('meta[data-mode="light"]')).toHaveAttribute(
    'media',
    'not all',
  );
  await tap(page, 'Settings');
  await expect(page.getByRole('radio', { name: 'Instant' })).toBeChecked();
  await expect(page.getByRole('switch', { name: /Undo/ })).toBeChecked();
  await page.getByText('Light', { exact: true }).tap();
  await background('rgb(244, 242, 237)');
  // "Light" and "Dark" win over the phone's own setting, and "System" follows it.
  await page.emulateMedia({ colorScheme: 'dark' });
  await background('rgb(244, 242, 237)');
  await page.getByText('System', { exact: true }).tap();
  await background('rgb(18, 20, 23)');
  await tap(page, 'Back');

  // Instant: two bots play before you in this game, without anyone tapping Skip.
  await tap(page, 'Quick start');
  await expect(phase(page)).toHaveText(/^Reinforce/, { timeout: 1000 });
  await page.getByRole('button', { name: /^Winterdeep/ }).tap();
  await tap(page, /^All/);
  // Undo: the game waits here. Confirm: the first tap only asks.
  await nextStep(page).tap();
  const question = page.getByRole('dialog');
  await expect(question).toHaveText(/End the reinforce phase/);
  await tap(page, 'Cancel');
  await expect(phase(page)).toHaveText(/^Reinforce/);
  await nextStep(page).tap();
  await question.getByRole('button', { name: 'End phase' }).tap();
  // Battle odds: hidden.
  await page.getByRole('button', { name: /^Winterdeep/ }).tap();
  await page.getByRole('button', { name: /^Fennimoor/ }).tap();
  await expect(page.getByRole('button', { name: 'Blitz' })).toBeVisible();
  await expect(page.getByText(/% chance/)).toHaveCount(0);
});

test('a whole game against Hard bots reaches the end', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openMenu(page, 0.4);
  await tap(page, 'New game');
  for (const player of [2, 3, 4]) {
    await page.getByLabel(`Type of player ${player}`).selectOption({ label: 'Hard bot' });
  }
  await screenshot(page, testInfo, 'new-game-hard');
  await tap(page, 'Start game');
  await waitForMe(page);
  // Reloading continues from the save, and the bots have to stay as they were.
  await page.reload();
  await tap(page, /^Resume/);
  const { game } = await saved(page);
  const levels = game.players.map((player: { difficulty: string }) => player.difficulty);
  expect(levels.filter((level: string) => level === 'hard')).toHaveLength(3);

  while ((await waitForMe(page)) === 'my turn') await playTurn(page, 'Blue');
  await expect(page.getByRole('heading', { name: /won/ })).toBeVisible();
});

test('two people and two bots play a whole game, passing the phone', async ({ page }) => {
  test.setTimeout(120_000);
  await openMenu(page, 0.6);
  await tap(page, 'New game');
  await page.getByLabel('Type of player 2').selectOption('human');
  await page.getByLabel('Name of player 1').fill('Ana');
  await page.getByLabel('Name of player 2').fill('Ben');
  await page.getByLabel('Type of player 3').selectOption('easy');
  await page.getByRole('switch', { name: /Quick game/ }).tap();
  await tap(page, 'Start game');

  const colors: Record<string, string> = { Ana: 'Blue', Ben: 'Vermillion' };
  let playing = '';
  let handoffs = 0;
  for (;;) {
    const now = await waitForMe(page);
    if (now === 'over') break;
    if (now === 'handoff') {
      const card = page.getByRole('dialog', { name: 'Pass the phone' });
      const text = (await card.getByRole('heading').textContent()) ?? '';
      const next = text.replace('Pass to ', '');
      expect(next).not.toBe(playing);
      // The next player's cards, and every other control, stay out of reach.
      await expect(page.locator('main')).toHaveAttribute('inert');
      await expect(page.locator('.controls')).toBeHidden();
      await card.getByRole('button', { name: 'Ready' }).tap();
      await expect(card).toHaveCount(0);
      playing = next;
      handoffs += 1;
    }
    const { game } = await saved(page);
    // The person holding the phone is the one whose turn it is.
    expect(game.players[game.currentPlayer].name).toBe(playing);
    await playTurn(page, colors[playing] ?? '');
  }
  expect(handoffs).toBeGreaterThan(2);
  await expect(page.getByRole('heading', { name: /won/ })).toBeVisible();
  await expect.poll(() => saved(page)).toBeNull();
});

test('placing the starting armies yourself', async ({ page }, testInfo) => {
  await openMenu(page, 0.17);
  await tap(page, 'New game');
  await tap(page, 'Remove player 4');
  await tap(page, 'Remove player 3');
  await expect(page.getByText(/Neutral side/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove player 1' })).toBeDisabled();
  await page.getByRole('switch', { name: /Manual setup/ }).tap();
  await tap(page, 'Start game');
  // 38 armies (40, scaled down to this map), of which 13 are out already. In this game
  // you go second, which brings 3 more.
  await expect(phase(page)).toHaveText('You: 28 armies to place');
  await screenshot(page, testInfo, 'setup');
  const mine = page.getByRole('button', { name: /, Blue, \d+ arm/ }).first();
  const before = (await mine.getAttribute('aria-label')) ?? '';
  await mine.tap();
  await expect(mine).not.toHaveAttribute('aria-label', before);
  // The bot places one, and then it is your turn again.
  await expect(phase(page)).toHaveText('You: 27 armies to place');
});
