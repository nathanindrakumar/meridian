import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** Loads the menu. The dice are fixed, so that every run plays the same game. */
export async function openMenu(page: Page, luck = 0.3): Promise<void> {
  // The app picks each game's seed with Math.random. Everything after that is seeded.
  await page.addInitScript((value) => {
    Math.random = () => value;
  }, luck);
  await page.goto('/');
}

/** Saves a picture. Animations skip to their end first, unless they are the point of it. */
export async function screenshot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  animations: 'allow' | 'disabled' = 'disabled',
): Promise<void> {
  const path = `test-results/screenshots/${testInfo.project.name}-${name}.png`;
  await page.screenshot({ path, animations });
}

/** Turns the phone on its side, or back again. */
export async function turnPhone(page: Page): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
}

export const phase = (page: Page) => page.getByTestId('phase');
/** The button in the phase bar that leads to the next phase, or ends the turn. */
export const nextStep = (page: Page) =>
  page.getByRole('list', { name: 'Phases' }).getByRole('button').last();
export const territories = (page: Page, owner: string) =>
  page.getByRole('button', { name: new RegExp(`, ${owner}, \\d+ arm`) });

/** The territory names that show on the map, in alphabetical order. */
export async function namesOnMap(page: Page): Promise<string[]> {
  return (await page.locator('svg.map .label .name').allTextContents()).sort();
}

/**
 * Taps a territory at its label, as a person would. A plain tap() goes for the middle of
 * the whole shape, and for a group of islands that can be out at sea.
 */
export async function tapLabel(territory: Locator): Promise<void> {
  const position = await territory.evaluate((shape) => {
    const map = shape.closest('svg')!;
    const index = [...map.querySelectorAll('[role="button"]')].indexOf(shape);
    const badge = map.querySelectorAll('.label circle')[index]!.getBoundingClientRect();
    const { left, top } = shape.getBoundingClientRect();
    // The label point is always on land, and a little below the middle of the badge.
    return {
      x: badge.left + badge.width / 2 - left,
      y: badge.top + badge.height * 0.65 - top,
    };
  });
  await territory.tap({ position });
}

/** Skips bot turns until a person has to do something, or the game is over. */
export async function waitForMe(page: Page): Promise<'my turn' | 'handoff' | 'over'> {
  const skip = page.getByRole('button', { name: 'Skip' });
  const over = page.getByRole('heading', { name: /won/ });
  const mine = nextStep(page);
  const handoff = page.getByRole('dialog', { name: 'Pass the phone' });
  for (;;) {
    await expect(skip.or(over).or(mine).or(handoff).first()).toBeVisible();
    if (await handoff.isVisible()) return 'handoff';
    if (await over.isVisible()) return 'over';
    if (await mine.isVisible()) return 'my turn';
    // The bot may finish by itself just before the click, which is fine.
    await skip.click({ timeout: 1000 }).catch(() => {});
  }
}

/** Everything must fit on the screen without scrolling. */
export async function expectNoScrolling(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return [root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight];
  });
  expect(overflow).toEqual([0, 0]);
}

/**
 * One step of a simple player: puts everything on one territory, and blitzes while the
 * odds are good. `onCards` runs while the cards are showing.
 */
export async function playTurn(
  page: Page,
  color: string,
  onCards: () => Promise<void> = async () => {},
): Promise<void> {
  const text = (await phase(page).textContent()) ?? '';
  const end = nextStep(page);
  const own = territories(page, color);

  if (/Reinforce|Trade/.test(text)) {
    const cards = page.getByRole('button', { name: /^Cards/ });
    if (await cards.isEnabled()) {
      // The button stands out whenever there is a set to trade, and only then.
      const inviting = await cards.evaluate((it) => it.matches('.pulse, .primary'));
      await cards.tap();
      await onCards();
      const trade = page.getByRole('button', { name: /^Trade/ });
      expect(await trade.isEnabled()).toBe(inviting);
      await (
        (await trade.isEnabled())
          ? trade
          : page.getByRole('button', { name: 'Back', exact: true })
      ).tap();
    }
    if (await end.isDisabled()) {
      await tapLabel(own.first());
      const all = page.getByRole('button', { name: /^All/ });
      if (await all.isEnabled()) await all.tap();
      // The attack starts by itself, unless there is another set to trade first.
      return;
    }
  }
  if (/Attack/.test(text)) {
    await tapLabel(own.first());
    const target = page.locator('[data-target="true"]').first();
    if ((await target.count()) > 0) {
      await tapLabel(target);
      const chance = parseInt((await page.getByText(/% chance/).textContent()) ?? '0');
      if (chance >= 60) {
        await page.getByRole('button', { name: 'Blitz' }).tap();
        const moveIn = page.getByRole('button', { name: /^Move in/ });
        if (await moveIn.isVisible()) await moveIn.tap();
        return;
      }
    }
  }
  await end.tap();
}
