import { expect, test, type Page } from '@playwright/test';

/** Loads the menu. The dice are fixed, so that every run plays the same game. */
async function openMenu(page: Page, luck = 0.3): Promise<void> {
  // The app picks each game's seed with Math.random. Everything after that is seeded.
  await page.addInitScript((value) => {
    Math.random = () => value;
  }, luck);
  await page.goto('/');
}

const phase = (page: Page) => page.getByTestId('phase');
const territories = (page: Page, owner: string) =>
  page.getByRole('button', { name: new RegExp(`, ${owner}, \\d+ arm`) });

/** Skips bot turns until it is the player's turn, or the game is over. */
async function waitForMe(page: Page): Promise<'my turn' | 'over'> {
  const skip = page.getByRole('button', { name: 'Skip' });
  const over = page.getByRole('heading', { name: /won/ });
  const mine = page.getByRole('button', { name: 'End phase' });
  for (;;) {
    await expect(skip.or(over).or(mine).first()).toBeVisible();
    if (await over.isVisible()) return 'over';
    if (await mine.isVisible()) return 'my turn';
    // The bot may finish by itself just before the click, which is fine.
    await skip.click({ timeout: 1000 }).catch(() => {});
  }
}

/** Everything must fit on the screen without scrolling. */
async function expectNoScrolling(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return [root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight];
  });
  expect(overflow).toEqual([0, 0]);
}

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

test('play a turn by tapping: place, attack, move in and fortify', async ({
  page,
}, testInfo) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/screenshots/${testInfo.project.name}-${name}.png`,
    });

  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Start game' }).tap();
  await shot('bot-turn');
  expect(await waitForMe(page)).toBe('my turn');

  // With this game's fixed dice, an attack from Winterdeep takes Fennimoor.
  const source = page.getByRole('button', { name: /^Winterdeep/ });
  const target = page.getByRole('button', { name: /^Fennimoor/ });
  const slider = page.getByRole('slider', { name: 'Armies to move' });

  // Reinforce: one tap places one army, Undo takes it back, All places the rest.
  await expect(phase(page)).toHaveText(/Reinforce/);
  const end = page.getByRole('button', { name: 'End phase' });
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

test('six players fit on the screen in dark mode', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openMenu(page);
  await page.getByLabel('Opponents').selectOption('5');
  await page.getByLabel('Difficulty').selectOption('easy');
  await page.getByRole('button', { name: 'Start game' }).tap();
  // The third turn, by which time everyone has cards to show as well.
  for (let turn = 1; turn <= 3; turn++) {
    if ((await waitForMe(page)) === 'over') break;
    await territories(page, 'Blue').first().tap();
    await page.getByRole('button', { name: /^All/ }).tap();
    await page.getByRole('button', { name: 'End phase' }).tap();
    if (turn === 3) break;
    await expect(phase(page)).toHaveText('Attack');
    await page.getByRole('button', { name: 'End phase' }).tap();
    await expect(phase(page)).toHaveText('Fortify');
    await page.getByRole('button', { name: 'End phase' }).tap();
  }
  await page.screenshot({
    path: `test-results/screenshots/${testInfo.project.name}-six-players-dark.png`,
  });
  await expectNoScrolling(page);
  await expect(page.getByRole('button', { name: 'Menu' })).toBeInViewport({ ratio: 1 });
});

test('a bot plays by itself until it is your turn', async ({ page }) => {
  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Start game' }).tap();
  await expect(phase(page)).toHaveText('Green’s turn');
  await expect(phase(page)).toHaveText(/^Reinforce/, { timeout: 15_000 });
});

test('a tap that just misses a territory still counts', async ({ page }) => {
  // On a tiny screen, the south coast of Silkhaven is well within 30 pixels of its label.
  await page.setViewportSize({ width: 320, height: 568 });
  await openMenu(page, 0.17);
  await page.getByRole('button', { name: 'Start game' }).tap();
  await waitForMe(page);
  const territory = page.getByRole('button', { name: /^Silkhaven/ });
  const before = (await territory.getAttribute('aria-label')) ?? '';
  const box = await territory.boundingBox();
  if (!box) throw new Error('Silkhaven is not on the screen');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height + 3);
  await expect(territory).not.toHaveAttribute('aria-label', before);
});

test('tapping the sea clears the choice', async ({ page }) => {
  await openMenu(page);
  await page.getByRole('button', { name: 'Start game' }).tap();
  await waitForMe(page);
  await territories(page, 'Blue').first().tap();
  await page.getByRole('button', { name: /^All/ }).tap();
  await page.getByRole('button', { name: 'End phase' }).tap();
  await territories(page, 'Blue').first().tap();
  await page.locator('svg.map').tap({ position: { x: 3, y: 3 } });
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test('a whole game against 3 Normal bots reaches the end', async ({ page }, testInfo) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/screenshots/${testInfo.project.name}-${name}.png`,
    });
  test.setTimeout(90_000);
  await openMenu(page, 0.7);
  await page.getByRole('button', { name: 'Start game' }).tap();
  const tooTall = await watchHeight(page);

  // A simple player: put everything on one territory, and blitz while the odds are good.
  while ((await waitForMe(page)) === 'my turn') {
    const text = (await phase(page).textContent()) ?? '';
    const end = page.getByRole('button', { name: 'End phase' });
    const own = territories(page, 'Blue');

    if (/Reinforce|Trade/.test(text)) {
      const cards = page.getByRole('button', { name: /^Cards/ });
      if (await cards.isEnabled()) {
        await cards.tap();
        await shot('cards');
        await expectNoScrolling(page);
        const trade = page.getByRole('button', { name: /^Trade/ });
        await (
          (await trade.isEnabled()) ? trade : page.getByRole('button', { name: 'Back' })
        ).tap();
      }
      if (await end.isDisabled()) {
        await own.first().tap();
        const all = page.getByRole('button', { name: /^All/ });
        if (await all.isEnabled()) await all.tap();
      }
    }
    if (/Attack/.test(text)) {
      await own.first().tap();
      const target = page.locator('[data-target="true"]').first();
      if ((await target.count()) > 0) {
        await target.tap();
        const chance = parseInt((await page.getByText(/% chance/).textContent()) ?? '0');
        if (chance >= 60) {
          await page.getByRole('button', { name: 'Blitz' }).tap();
          const moveIn = page.getByRole('button', { name: /^Move in/ });
          if (await moveIn.isVisible()) await moveIn.tap();
          continue;
        }
      }
    }
    await end.tap();
  }

  await expect(page.getByRole('heading', { name: /won/ })).toBeVisible();
  await shot('game-over');
  expect(await tooTall()).toBe(0);
  await page.getByRole('button', { name: 'New game' }).tap();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
});
