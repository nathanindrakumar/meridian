import { vi } from 'vitest';

/** Gives the code under test a localStorage, which Node doesn't have. It starts empty. */
export function fakeStorage(items = new Map<string, string>()): Map<string, string> {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
  return items;
}
