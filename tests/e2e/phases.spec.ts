/** Moving on to the next phase must be easy to do, and hard to do by accident. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { nextStep, openMenu, phase, screenshot, waitForMe } from './helpers';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

/** Starts a game in which an attack from Winterdeep takes Fennimoor. */
async function startAttacking(page: Page): Promise<void> {
  await openMenu(page, 0.17);
  await button(page, 'Quick start').tap();
  await waitForMe(page);
  // The next step is Attack, once every army is placed.
  await expect(nextStep(page)).toHaveText(/^Attack/);
  await expect(nextStep(page)).toBeDisabled();
  await button(page, /^Winterdeep/).tap();
  // Placing the last army starts the attack.
  await button(page, /^All/).tap();
  await expect(phase(page)).toHaveText('Attack');
}

/** Three quick taps on the same spot, wherever the buttons go in the meantime. */
async function mash(page: Page, target: Locator): Promise<void> {
  const box = (await target.boundingBox())!;
  for (let tap = 0; tap < 3; tap++) {
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }
}

test('quick taps on All go no further than the attack', async ({ page }, testInfo) => {
  await openMenu(page, 0.17);
  await button(page, 'Quick start').tap();
  await waitForMe(page);
  await expect(button(page, 'Undo')).toHaveCount(0);
  await button(page, /^Winterdeep/).tap();
  await screenshot(page, testInfo, 'placing');
  await mash(page, button(page, /^All/));
  await expect(phase(page)).toHaveText('Attack');
  await expect(nextStep(page)).toHaveText(/^Fortify/);
  await screenshot(page, testInfo, 'placed');
});

test('with Undo on in Settings, armies can be taken back until you tap Attack', async ({
  page,
}, testInfo) => {
  await openMenu(page, 0.17);
  await button(page, 'Settings').tap();
  await page.getByRole('switch', { name: /^Undo/ }).tap();
  await screenshot(page, testInfo, 'settings-undo');
  await button(page, 'Back').tap();
  await button(page, 'Quick start').tap();
  await waitForMe(page);

  const winterdeep = button(page, /^Winterdeep/);
  const before = (await winterdeep.getAttribute('aria-label')) ?? '';
  await winterdeep.tap();
  await expect(winterdeep).not.toHaveAttribute('aria-label', before);
  await button(page, 'Undo').tap();
  await expect(winterdeep).toHaveAttribute('aria-label', before);

  // It is not too late after the last one either.
  await winterdeep.tap();
  await button(page, /^All/).tap();
  await expect(phase(page)).toHaveText('Reinforce: 0 armies left');
  await expect(nextStep(page)).toHaveClass(/primary/);
  await screenshot(page, testInfo, 'placed-undo');
  await button(page, 'Undo').tap();
  await button(page, 'Undo').tap();
  await expect(winterdeep).toHaveAttribute('aria-label', before);
  await expect(nextStep(page)).toBeDisabled();

  await winterdeep.tap();
  await button(page, /^All/).tap();
  await nextStep(page).tap();
  await expect(phase(page)).toHaveText('Attack');
});

test('the attack waits while there are cards to trade', async ({ page }, testInfo) => {
  await openMenu(page, 0.17);
  await button(page, 'Quick start').tap();
  await waitForMe(page);
  // Deal a set into the save: one of each suit.
  const save = await page.evaluate(() => {
    const it = JSON.parse(localStorage.getItem('meridian.save')!);
    const { deck, players, currentPlayer } = it.game;
    for (const suit of ['sun', 'moon', 'star']) {
      const index = deck.findIndex((card: { suit: string }) => card.suit === suit);
      players[currentPlayer].cards.push(...deck.splice(index, 1));
    }
    return JSON.stringify(it);
  });
  await page.addInitScript((text) => localStorage.setItem('meridian.save', text), save);
  await page.reload();
  await button(page, /^Resume/).tap();

  await button(page, /^Winterdeep/).tap();
  await button(page, /^All/).tap();
  await expect(phase(page)).toHaveText('Reinforce: 0 armies left');
  await expect(page.getByText('Trade cards for more')).toBeVisible();
  await expect(nextStep(page)).toBeEnabled();
  await screenshot(page, testInfo, 'placed-cards');
  await button(page, 'Cards 3').tap();
  await button(page, /^Trade for/).tap();
  await button(page, /^Winterdeep/).tap();
  await button(page, /^All/).tap();
  await expect(phase(page)).toHaveText('Attack');
});

test('quick taps while attacking never end the phase', async ({ page }) => {
  await startAttacking(page);
  await button(page, /^Winterdeep/).tap();
  await button(page, /^Fennimoor/).tap();
  await button(page, 'Blitz').tap();
  await expect(phase(page)).toHaveText('You took Fennimoor');
  await mash(page, button(page, /^Move in/));
  await expect(phase(page)).toHaveText('Attack');

  // The new territory is picked already, so carry on from there with quick taps on Blitz.
  await page.locator('[data-target="true"]').first().tap();
  await mash(page, button(page, 'Blitz'));
  await expect(phase(page)).toHaveText(/^(Attack|You took)/);
});

test('the next step stays well away from the other buttons', async ({ page }) => {
  await startAttacking(page);
  const gap = async () => {
    const bar = (await page.getByRole('list', { name: 'Phases' }).boundingBox())!;
    const tops = await page
      .locator('.controls button')
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().top));
    expect(tops.length).toBeGreaterThan(0);
    return Math.min(...tops) - (bar.y + bar.height);
  };
  await button(page, /^Winterdeep/).tap();
  await button(page, /^Fennimoor/).tap();
  expect(await gap()).toBeGreaterThan(40);
  // While there is something to attack, moving on shouldn't look like the thing to do.
  await expect(nextStep(page)).not.toHaveClass(/primary/);
  await button(page, 'Blitz').tap();
  await expect(phase(page)).toHaveText('You took Fennimoor');
  expect(await gap()).toBeGreaterThan(40);
});

test('going on to fortify, back to attack, and to the end of the turn', async ({
  page,
}, testInfo) => {
  await startAttacking(page);
  await screenshot(page, testInfo, 'attack-start');
  // A double tap goes one step, not two.
  await expect(nextStep(page)).toHaveText(/^Fortify/);
  await mash(page, nextStep(page));
  await expect(phase(page)).toHaveText('Fortify');
  await expect(nextStep(page)).toHaveText(/^End turn/);
  await expect(nextStep(page)).toHaveClass(/primary/);
  await screenshot(page, testInfo, 'fortify-start');

  await mash(page, button(page, 'Attack'));
  await expect(phase(page)).toHaveText('Attack');
  await button(page, /^Winterdeep/).tap();
  await button(page, /^Fennimoor/).tap();
  await button(page, 'Blitz').tap();
  await expect(phase(page)).toHaveText('You took Fennimoor');
  // Armies have to move in before anything else.
  await expect(nextStep(page)).toBeDisabled();
  await button(page, /^Move in/).tap();

  await nextStep(page).tap();
  await nextStep(page).tap();
  await expect(phase(page)).toHaveText(/’s turn$/);
  // There is nothing to press in the bar while a bot plays.
  await expect(nextStep(page)).toHaveCount(0);
});
