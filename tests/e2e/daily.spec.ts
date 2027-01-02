/** The prototype of the daily puzzle, which is a page of its own at /daily/. */
import { expect, test, type Page } from '@playwright/test';
import { screenshot } from './helpers';

/** The parts of the page's own test hook, `window.daymarch`, that are used here. */
interface Hook {
  DATA: { boards: Record<string, { names: string[]; at: [number, number][] }> };
  state: () => {
    puzzle: {
      board: string;
      heads: [number, number][];
      steps: { l: [number, number][] }[];
    };
  };
}

/** Drags a finger from badge to badge, through territories given by name. */
async function drag(page: Page, ...names: string[]): Promise<void> {
  const [start, ...rest] = await page.evaluate((wanted) => {
    const { DATA, state } = (window as unknown as { daymarch: Hook }).daymarch;
    const board = DATA.boards[state().puzzle.board]!;
    const toScreen = document.querySelector<SVGSVGElement>('#map')!.getScreenCTM()!;
    return wanted.map((name) => {
      const { x, y } = new DOMPoint(...board.at[board.names.indexOf(name)]!);
      const point = new DOMPoint(x, y).matrixTransform(toScreen);
      return { x: point.x, y: point.y };
    });
  }, names);
  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

/** The solution of the puzzle on the screen: the names that each army passes. */
const marches = (page: Page) =>
  page.evaluate(() => {
    const { DATA, state } = (window as unknown as { daymarch: Hook }).daymarch;
    const { puzzle } = state();
    const links = puzzle.steps.flatMap((step) => step.l);
    return puzzle.heads.map(([start]) => {
      const march = [start];
      for (;;) {
        const at = march[march.length - 1]!;
        const next = links
          .filter((link) => link.includes(at))
          .map(([a, b]) => (a === at ? b : a))
          .find((territory) => !march.includes(territory));
        if (next === undefined) break;
        march.push(next);
      }
      return march.map((territory) => DATA.boards[puzzle.board]!.names[territory]!);
    });
  });

/** Plays the first three lessons, which ends on the start of the fourth. */
async function reachLastLesson(page: Page): Promise<void> {
  const lessons = [
    [['Cornwall', 'Devon', 'Wessex', 'Hampshire']],
    [['Glamorgan', 'Pembroke', 'Powys', 'Snowdonia']],
    [
      ['Northumbria', 'Cumbria', 'Isle of Man'],
      ['Lancashire', 'Yorkshire'],
    ],
  ];
  for (const lesson of lessons) {
    for (const march of lesson) await drag(page, ...march);
    await page.getByRole('button', { name: 'Next' }).tap();
  }
  await expect(page.getByText('Tutorial, 4 of 4')).toBeVisible();
}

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
  for (const march of await marches(page)) await drag(page, ...march);
  await expect(page.getByRole('heading', { name: /^Solved in/ })).toBeVisible();
  const result = await page.getByRole('textbox', { name: 'Your result' }).inputValue();
  expect(result).toMatch(/^Daymarch 12 · .*\n.* with no hints\nhttps:.*\/daily\/$/);
  await screenshot(page, testInfo, 'daily-solved');

  // It is still solved after closing the page.
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Solved in/ })).toBeVisible();
});

test.describe('the last lesson', () => {
  const title = (page: Page) => page.locator('#title');

  test('can be solved by dragging straight away', async ({ page }) => {
    await reachLastLesson(page);
    await drag(page, 'Northern Isles', 'Grampian');
    await expect(title(page)).toHaveText('Red has 5 left');
    // The answer to the question still counts after the first march.
    await drag(page, 'Hebrides');
    await expect(title(page)).toHaveText('Yes: a march has to end there');
    await page.getByRole('button', { name: 'Undo' }).tap();
    await drag(page, 'Argyll', 'Highlands', 'Hebrides');
    await expect(title(page)).toHaveText('Red has 9 left');
    await drag(page, 'Northern Isles', 'Grampian', 'Tayside', 'Lowlands');
    await expect(title(page)).toHaveText('You never have to guess');
  });

  test('explains what went wrong after a march past the dead end', async ({
    page,
  }, testInfo) => {
    await reachLastLesson(page);
    await drag(page, 'Argyll', 'Highlands', 'Tayside');
    await expect(title(page)).toHaveText('Nothing can reach Hebrides now');
    await expect(page.locator('#over .hint')).toHaveCount(1);
    await screenshot(page, testInfo, 'daily-lesson-cut-off');
  });

  test('can be solved by answering its question', async ({ page }, testInfo) => {
    await reachLastLesson(page);
    await expect(title(page)).toHaveText('Which territory has only one way in?');
    await screenshot(page, testInfo, 'daily-lesson-question');
    // An army isn't an answer, so this says what to do with one.
    await drag(page, 'Argyll');
    await expect(title(page)).toHaveText('Blue starts there');
    await drag(page, 'Lowlands');
    await expect(title(page)).toHaveText('Lowlands has 2 ways in');
    await drag(page, 'Hebrides');
    await expect(title(page)).toHaveText('Yes: so a march has to end there');
    await drag(page, 'Hebrides', 'Highlands');
    await expect(title(page)).toHaveText('Grey is waiting for an army');
  });
});
