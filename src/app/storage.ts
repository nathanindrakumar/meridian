/** Reading and writing small pieces of data that stay on the phone. */

/**
 * The value stored under `key`, or null if there is none. Browsers can block storage, and
 * then the game still works but forgets everything when it closes.
 */
export function readText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Stores a value, or removes it if the value is null. */
export function writeText(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is blocked or full, and there is nothing useful to do about it.
  }
}

/**
 * Turns text into data. `unknown` means it could be anything, so TypeScript makes the
 * caller check before using it. Gives undefined if the text isn't JSON.
 */
export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
