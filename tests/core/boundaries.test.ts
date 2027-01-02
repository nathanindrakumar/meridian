/**
 * Checks the guard rails around src/core (see "Core design rules" in docs/PLAN.md).
 *
 * Each test hands ESLint a snippet of code, pretends it lives in a given file, and
 * looks at which rules complain. No real file is created.
 */
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** Returns the names of the lint rules that `code` breaks when saved at `filePath`. */
async function brokenRules(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.map((message) => message.ruleId) ?? [];
}

describe('src/core boundaries', () => {
  it.each([
    ['window', 'export const w = window.innerWidth;', 'no-restricted-globals'],
    ['document', 'export const t = document.title;', 'no-restricted-globals'],
    ['localStorage', 'localStorage.clear();', 'no-restricted-globals'],
    ['Math.random', 'export const r = Math.random();', 'no-restricted-properties'],
    ['react', "export { useState } from 'react';", 'no-restricted-imports'],
    [
      'react-dom/client',
      "export { createRoot } from 'react-dom/client';",
      'no-restricted-imports',
    ],
    ['zustand', "export { create } from 'zustand';", 'no-restricted-imports'],
    ['src/app', "export { App } from '../app/App';", 'no-restricted-imports'],
    ['src/server', "export { x } from '../server/index';", 'no-restricted-imports'],
    ['Node APIs', "export { readFile } from 'node:fs';", 'no-restricted-imports'],
    ['any', 'export const x: any = 1;', '@typescript-eslint/no-explicit-any'],
  ])('bans %s', async (_name, code, rule) => {
    expect(await brokenRules('src/core/example.ts', code)).toContain(rule);
    // The rules of online games run on the server too, so they are just as strict.
    expect(await brokenRules('src/online/example.ts', code)).toContain(rule);
  });

  it('allows ordinary pure code', async () => {
    const code = "import { b } from './b';\nexport const a = Math.max(b, 3);\n";
    expect(await brokenRules('src/core/example.ts', code)).toEqual([]);
  });

  it('leaves the app layer free to use the browser', async () => {
    const code = 'export const w = window.innerWidth;\n';
    expect(await brokenRules('src/app/example.ts', code)).toEqual([]);
  });
});
