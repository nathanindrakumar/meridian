/** The prototype of the daily puzzle, which is a page of its own at /daily/. */
import { expect, test, type Page } from '@playwright/test';
import { screenshot } from './helpers';

/** The parts of the page's own test hook, `window.daymarch`, that are used here. */
interface Hook {
  state: () => {
    puzzle: { id: string; heads: [number, number][]; steps: { l: [number, number][] }[] };
  };
}

/** The badges that each army passes in the solution, as points on the screen. */
const marches = (page: Page) =>
  page.evaluate(() => {
    const { puzzle } = (window as unknown as { daymarch: Hook }).daymarch.state();
    const links = puzzle.steps.flatMap((step) => step.l);
    const badges = [...document.querySelectorAll<SVGCircleElement>('#over .foe')];
    const homes = [...document.querySelectorAll<SVGRectElement>('#over .home')];
    const starts = puzzle.heads.map(([start]) => start);
    // The page draws the armies first, and then the other territories in order.
    const others = [...document.querySelectorAll('.land')]
      .map((_, index) => index)
      .filter((index) => !starts.includes(index));
    const spot = (territory: number) => {
      const army = starts.indexOf(territory);
      const mark = army >= 0 ? homes[army] : badges[others.indexOf(territory)];
      const { x, y, width, height } = mark!.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    };
    return starts.map((start) => {
      const march = [start];
      for (;;) {
        const at = march[march.length - 1]!;
        const next = links
          .filter((link) => link.includes(at))
          .map(([a, b]) => (a === at ? b : a))
          .find((territory) => !march.includes(territory));
        if (next === undefined) return march.map(spot);
        march.push(next);
      }
    });
  });

test.beforeEach(async ({ page }) => {
  // A Tuesday, so that it is always the same puzzle.
  await page.clock.install({ time: new Date('2027-01-05T09:00:00') });
  await page.goto('/daily/');
});

test('also opens without the slash at the end', async ({ page, baseURL }) => {
  await page.goto('/daily');
  await expect(page).toHaveURL(`${baseURL}/daily/`);
  await expect(page.getByRole('heading', { name: 'Daymarch' })).toBeVisible();
});

test('starts with the tutorial, and then today’s puzzle', async ({ page }, testInfo) => {
  await expect(page.getByText('Tutorial, 1 of 4')).toBeVisible();
  await screenshot(page, testInfo, 'daily-tutorial');
  await page.getByRole('button', { name: 'Skip tutorial' }).tap();
  // Browsers disagree about the comma after the day of the week.
  await expect(page.getByText(/^No\. 12, Tue,? 5 Jan$/)).toBeVisible();
  await screenshot(page, testInfo, 'daily-today');
});

test('can be solved by dragging, and shared with a link', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'Skip tutorial' }).tap();
  for (const [start, ...rest] of await marches(page)) {
    await page.mouse.move(start!.x, start!.y);
    await page.mouse.down();
    for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  }
  await expect(page.getByRole('heading', { name: /^Solved in/ })).toBeVisible();
  const result = await page.getByRole('textbox', { name: 'Your result' }).inputValue();
  expect(result).toMatch(/^Daymarch 12 · .*\n.* with no hints\nhttps:.*\/daily\/$/);
  await screenshot(page, testInfo, 'daily-solved');

  // It is still solved after closing the page.
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Solved in/ })).toBeVisible();
});
