import { defineConfig } from 'vitest/config';

// Unit tests only. Playwright runs tests/e2e.
export default defineConfig({
  test: { include: ['tests/core/**/*.test.ts'] },
});
