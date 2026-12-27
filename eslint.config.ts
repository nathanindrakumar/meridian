import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist', 'playwright-report', 'test-results', '.wrangler']),

  js.configs.recommended,
  // Includes the rule that bans `any`.
  tseslint.configs.strict,

  {
    files: ['src/app/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },

  // The game core must stay pure: no React, no browser, no Node, no hidden randomness.
  // tests/core/boundaries.test.ts checks that these rules work.
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...Object.keys(globals.browser)],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Use the seeded RNG in GameState, so games can be replayed.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(react|react-dom|zustand)(/|$)',
              message: 'src/core must not depend on the UI.',
            },
            { regex: '(^|/)app(/|$)', message: 'src/core must not import from src/app.' },
            { regex: '^node:', message: 'src/core also runs in the browser.' },
          ],
        },
      ],
    },
  },

  {
    files: ['tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      // `value!` says "this is never null". In a test, a wrong guess just fails the test.
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },

  // Last, so it can switch off any rule that would fight with Prettier.
  prettier,
]);
