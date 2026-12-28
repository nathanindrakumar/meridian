import { expect, test } from '@playwright/test';
import { build } from 'vite';

/**
 * Bots think on the same thread that draws the screen, so a slow decision would make the
 * map stutter. This plays Hard against itself inside the browser and times every decision.
 */
test('Hard decides fast enough to keep the map smooth', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  // The game's rules as one plain script, which puts everything in a variable `core`.
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/core/index.ts', formats: ['iife'], name: 'core' },
    },
  });
  const output = [result].flat().flatMap((each) => ('output' in each ? each.output : []));
  const script = output.find((file) => file.type === 'chunk');
  await page.goto('/');
  await page.addScriptTag({ content: script?.code ?? '' });

  const times = await page.evaluate(() => {
    const { createGame, chooseAction, applyAction } = (
      window as unknown as { core: typeof import('../../src/core') }
    ).core;
    const all: number[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      let state = createGame({
        mapId: 'meridian-world',
        seed,
        seats: (['blue', 'green', 'orange', 'sky'] as const).map((color) => ({
          name: color,
          color,
          kind: 'ai',
          difficulty: 'hard',
        })),
      });
      while (state.phase !== 'gameOver' && state.round <= 12) {
        const start = performance.now();
        const action = chooseAction(state);
        all.push(performance.now() - start);
        state = applyAction(state, action).state;
      }
    }
    return all.sort((a, b) => a - b);
  });

  const slowest = times.at(-1) ?? Infinity;
  const typical = times[Math.floor(times.length * 0.99)] ?? Infinity;
  const summary = `${times.length} decisions, 99% within ${typical} ms, slowest ${slowest} ms`;
  testInfo.annotations.push({ type: 'speed', description: summary });
  console.log(`${testInfo.project.name}: ${summary}`);
  // The slowest one can be a hiccup of the test machine, so allow for that.
  expect(typical).toBeLessThan(50);
});
