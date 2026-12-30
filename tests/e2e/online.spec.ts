import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  expectNoScrolling,
  nextStep,
  phase,
  screenshot,
  tapLabel,
  territories,
} from './helpers';

const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).tap();

/** What VoiceOver would read for every territory: its name, owner and armies. */
const board = (page: Page) =>
  page
    .locator('svg.map [role="button"]')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));

/** Another phone, with a storage of its own. */
async function newPhone(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

/** Ana makes a game for `seats` people, and waits for them. Returns its code. */
async function createGame(ana: Page, seats = 2): Promise<string> {
  await ana.goto('/');
  await tap(ana, 'Play online');
  await ana.getByLabel('Your name').fill('Ana');
  await tap(ana, 'New online game');
  await ana.getByRole('switch', { name: /Quick game/ }).tap();
  // The screen starts with 4 seats.
  for (let last = 4; last > seats; last--) await tap(ana, `Remove player ${last}`);
  await tap(ana, 'Create game');
  await expect(ana.getByRole('heading', { name: 'Invite friends' })).toBeVisible();
  return (await ana.locator('.code').textContent()) ?? '';
}

/** A friend opens the link from Ana's message. */
async function follow(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`/?game=${code}`);
  await expect(page.getByLabel('Join a friend’s game')).toHaveValue(code);
  await page.getByLabel('Your name').fill(name);
  await tap(page, 'Join');
}

/** Ana and Ben in a game that has just started. */
async function startGame(ana: Page, browser: Browser): Promise<Page> {
  const ben = await newPhone(browser);
  await follow(ben, await createGame(ana), 'Ben');
  await expect(ben.getByText('Ana starts the game')).toBeVisible();
  await tap(ana, 'Start game');
  for (const page of [ana, ben]) await expect(page.locator('svg.map')).toBeVisible();
  return ben;
}

const COLORS = new Map<string, string>([
  ['Ana', 'Blue'],
  ['Ben', 'Vermillion'],
]);

/** Waits until it is Ana's or Ben's turn, and says whose. */
async function nextPlayer(ana: Page, ben: Page): Promise<[string, Page, Page]> {
  for (;;) {
    if (await nextStep(ana).isVisible()) return ['Ana', ana, ben];
    if (await nextStep(ben).isVisible()) return ['Ben', ben, ana];
    await ana.waitForTimeout(50);
  }
}

/** Places every army on one territory, attacks once if possible, and ends the turn. */
async function playTurn(page: Page, color: string): Promise<void> {
  await expect(phase(page)).toHaveText(/^Reinforce/);
  await tapLabel(territories(page, color).first());
  await tap(page, /^All/);
  await expect(phase(page)).toHaveText(/^Attack/);
  await tapLabel(territories(page, color).first());
  const target = page.locator('[data-target="true"]').first();
  if ((await target.count()) > 0) {
    await tapLabel(target);
    await tap(page, 'Blitz');
    // Either side may win. Wait for the answer, which always changes the heading.
    await expect(phase(page)).toHaveText(/^You took|^Attack$/);
    const moveIn = page.getByRole('button', { name: /^Move in/ });
    if (await moveIn.isVisible()) await moveIn.tap();
  }
  await expect(phase(page)).toHaveText(/^Attack/);
  await nextStep(page).tap();
  await expect(phase(page)).toHaveText(/^Fortify/);
  await nextStep(page).tap();
  await expect(nextStep(page)).toHaveCount(0);
}

test('two friends play on their own phones', async ({ page: ana, browser }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  const ben = await newPhone(browser);
  for (const page of [ana, ben]) page.on('pageerror', (it) => errors.push(it.message));

  // Two of the four seats stay open.
  const code = await createGame(ana, 4);
  await expect(ana.getByRole('button', { name: 'Start game' })).toBeDisabled();
  await screenshot(ana, testInfo, 'online-lobby-waiting');
  await ben.goto(`/?game=${code}`);
  await ben.getByLabel('Your name').fill('Ben');
  await screenshot(ben, testInfo, 'online-join');
  await tap(ben, 'Join');
  await expect(ben.getByText('Ana starts the game')).toBeVisible();
  await expect(ana.getByRole('listitem').filter({ hasText: 'Ben' })).toHaveText(/Here/);
  await expect(ana.getByText('the open seats are left out')).toBeVisible();
  await screenshot(ana, testInfo, 'online-lobby-ready');
  await screenshot(ben, testInfo, 'online-lobby-friend');
  await tap(ana, 'Start game');

  let shown = false;
  for (let turn = 0; turn < 6; turn++) {
    const [name, player, other] = await nextPlayer(ana, ben);
    // The other phone shows the last moves one by one, and then arrives at the same place.
    await expect(phase(other)).toHaveText(`${name}’s turn`);
    await expect.poll(() => board(other)).toEqual(await board(player));
    // Nobody but the two of them, and Neutral.
    await expect(player.getByLabel(/territories, \d+ cards/)).toHaveCount(3);
    await expect(other.getByRole('button', { name: /^Cards/ })).toHaveCount(0);
    for (const page of [ana, ben]) await expectNoScrolling(page);
    if (!shown) {
      await screenshot(player, testInfo, 'online-my-turn');
      await screenshot(other, testInfo, 'online-friends-turn');
      shown = true;
    }
    await playTurn(player, COLORS.get(name) ?? '');
  }
  expect(errors).toEqual([]);
});

test('a lost connection comes back by itself', async ({
  page: ana,
  browser,
}, testInfo) => {
  // Stands between Ana's phone and the server, to cut the connection.
  let cut = async (): Promise<void> => {};
  let blocked = false;
  await ana.routeWebSocket(/\/api\/games\//, async (phone) => {
    if (blocked) return phone.close();
    const server = phone.connectToServer();
    cut = async () => {
      await server.close();
      await phone.close();
    };
  });
  const ben = await startGame(ana, browser);
  await nextPlayer(ana, ben);

  blocked = true;
  await cut();
  await expect(ana.getByText('Reconnecting…')).toBeVisible();
  await expect(ben.getByLabel(/Ana.*not connected/)).toBeVisible();
  await screenshot(ana, testInfo, 'online-reconnecting');
  blocked = false;
  await expect(ana.getByText('Reconnecting…')).toHaveCount(0, { timeout: 15_000 });
  await expect(ben.getByLabel(/Ana.*not connected/)).toHaveCount(0);

  const [name, player] = await nextPlayer(ana, ben);
  await playTurn(player, COLORS.get(name) ?? '');
});

test('closing the app keeps your seat, and your game on this phone', async ({
  page: ana,
  browser,
}) => {
  // A game on this phone, which the online one must not replace.
  await ana.goto('/');
  await tap(ana, 'Quick start');
  await expect(ana.locator('svg.map')).toBeVisible();
  await tap(ana, 'Menu');
  const ben = await startGame(ana, browser);
  await nextPlayer(ana, ben);

  await ana.reload();
  await expect(ana.getByRole('button', { name: /^Resume/ })).toBeVisible();
  await tap(ana, /^Back to online game/);
  await expect(ana.locator('svg.map')).toBeVisible();
  await expect.poll(async () => (await nextPlayer(ana, ben))[0]).toMatch(/Ana|Ben/);
  await expect.poll(async () => board(ana)).toEqual(await board(ben));

  // Leaving for the menu works too, and shows on the other phone.
  await tap(ana, 'Menu');
  await expect(ben.getByLabel(/Ana.*not connected/)).toBeVisible();
  await tap(ana, /^Resume/);
  await expect(ana.getByLabel(/^You/)).toBeVisible();
});

test('a second tab takes the seat over, and the first one lets go', async ({
  page: ana,
  browser,
}) => {
  await startGame(ana, browser);
  const tab = await ana.context().newPage();
  await tab.goto('/');
  await tap(tab, /^Back to online game/);
  await expect(tab.locator('svg.map')).toBeVisible();
  await expect(ana.getByRole('alert')).toHaveText(/open in another tab/);
  // It stays that way, and they don't keep taking it from each other.
  await tab.waitForTimeout(1500);
  await expect(tab.locator('svg.map')).toBeVisible();
  await expect(tab.getByText('Reconnecting…')).toHaveCount(0);
  await expect(ana.getByRole('alert')).toBeVisible();
});

test('says why a game can’t be joined', async ({ page: ana, browser }) => {
  const ben = await newPhone(browser);
  await follow(ben, 'ABC234', 'Ben');
  await expect(ben.getByRole('alert')).toHaveText(/no game with that code/);

  // Typed by hand, in the Home Screen app.
  const code = await createGame(ana);
  const typed = ben.getByLabel('Join a friend’s game');
  await typed.fill(`${code.slice(0, 3)} ${code.slice(3)}`.toLowerCase());
  await tap(ben, 'Join');
  await expect(ben.getByText('Ana starts the game')).toBeVisible();

  const cat = await newPhone(browser);
  await follow(cat, code, 'Cat');
  await expect(cat.getByRole('alert')).toHaveText(/Every seat/);
  await tap(ana, 'Start game');
  await expect(ana.locator('svg.map')).toBeVisible();
  await tap(cat, 'Join');
  await expect(cat.getByRole('alert')).toHaveText(/started without you/);
});

test('the menu screens for online games fit', async ({ page }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await screenshot(page, testInfo, `menu-${colorScheme}`);
    await tap(page, 'Play online');
    await screenshot(page, testInfo, `online-${colorScheme}`);
    await tap(page, 'New online game');
    await expect(page.getByLabel('Name of player 2')).toBeDisabled();
    // Bots only play on one phone.
    await expect(page.getByLabel(/^Type of player/)).toHaveCount(0);
    await screenshot(page, testInfo, `online-new-${colorScheme}`);
    await page.addStyleTag({ content: 'html { font-size: 30px !important }' });
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra).toBe(0);
  }
  // You can't take yourself out, nor the last friend.
  await expect(page.getByRole('button', { name: 'Remove player 1' })).toBeDisabled();
  for (const last of [4, 3]) await tap(page, `Remove player ${last}`);
  await expect(page.getByRole('button', { name: 'Remove player 2' })).toBeDisabled();
});
