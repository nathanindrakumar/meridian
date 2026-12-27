import { expect, test } from '@playwright/test';

// Runs once per device in playwright.config.ts, in light and in dark mode.
for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('placeholder screen loads and fits the phone', async ({ page }, testInfo) => {
      // Collect anything that goes wrong in the page while it loads.
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });

      await page.goto('/');
      await expect(page).toHaveTitle('Meridian');
      await expect(page.getByRole('heading', { name: 'Meridian' })).toBeVisible();

      // The sea colours from the palette in docs/PLAN.md: #F4F2ED and #121417.
      await expect(page.locator('body')).toHaveCSS(
        'background-color',
        colorScheme === 'light' ? 'rgb(244, 242, 237)' : 'rgb(18, 20, 23)',
      );

      // Nothing may stick out past the edge of the screen in either direction.
      const overflow = await page.evaluate(() => {
        const root = document.documentElement;
        return {
          x: root.scrollWidth - root.clientWidth,
          y: root.scrollHeight - root.clientHeight,
        };
      });
      expect(overflow).toEqual({ x: 0, y: 0 });

      await page.screenshot({
        path: `test-results/screenshots/${testInfo.project.name}-${colorScheme}.png`,
      });
      expect(problems).toEqual([]);
    });
  });
}
