import { defineConfig } from 'vitest/config';

// Unit tests only. Playwright runs tests/e2e.
export default defineConfig({
  test: {
    include: ['tests/{core,sim,app,online,server}/**/*.test.ts'],
    // The random-game tests take a few seconds, and longer on a slow CI machine.
    testTimeout: 30_000,
  },
});
