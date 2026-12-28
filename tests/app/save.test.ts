import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSave, readSave, timeAgo, writeSave, type Save } from '../../src/app/save';
import { position } from '../helpers/game';
import { fakeStorage } from '../helpers/storage';

let items: Map<string, string>;
beforeEach(() => {
  items = fakeStorage();
});
afterEach(() => vi.unstubAllGlobals());

const save: Save = {
  savedAt: 1_800_000_000_000,
  game: position(3, { i01: [0, 5] }),
  log: ['You placed 1 army on Coldbarrow.'],
};

/** Changes the text of the save, like an older version of the app or a bug might. */
function tamper(change: (saved: any) => void): void {
  const [key, text] = [...items][0]!;
  const saved = JSON.parse(text);
  change(saved);
  items.set(key, JSON.stringify(saved));
}

it('gives back exactly what was saved', () => {
  expect(readSave()).toBeNull();
  writeSave(save);
  expect(readSave()).toEqual(save);
  clearSave();
  expect(readSave()).toBeNull();
});

describe('a save that can’t be used', () => {
  beforeEach(() => writeSave(save));

  it.each<[string, (saved: any) => void]>([
    ['comes from another version', (saved) => (saved.game.schemaVersion = 999)],
    ['is for a map that no longer exists', (saved) => (saved.game.mapId = 'atlantis')],
    ['is missing a territory', (saved) => delete saved.game.territories.i01],
    ['has an extra territory', (saved) => (saved.game.territories.i99 = {})],
    ['belongs to a player who isn’t there', (saved) => (saved.game.currentPlayer = 7)],
    ['has no players', (saved) => delete saved.game.players],
    ['has no rules', (saved) => delete saved.game.rules],
    ['has no game', (saved) => delete saved.game],
    ['has no log', (saved) => delete saved.log],
    ['has no time', (saved) => delete saved.savedAt],
  ])('is turned away if it %s', (_reason, change) => {
    tamper(change);
    expect(readSave()).toBe('unreadable');
  });

  it('is turned away if it isn’t JSON', () => {
    items.set([...items.keys()][0]!, '{"game":');
    expect(readSave()).toBe('unreadable');
    items.set([...items.keys()][0]!, 'null');
    expect(readSave()).toBe('unreadable');
  });
});

it('carries on without saving when the browser blocks storage', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('full');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  });
  expect(() => writeSave(save)).not.toThrow();
  expect(() => clearSave()).not.toThrow();
  expect(readSave()).toBeNull();
});

it.each([
  [0, 'just now'],
  [59, 'just now'],
  [60, '1 minute ago'],
  [59 * 60, '59 minutes ago'],
  [60 * 60, '1 hour ago'],
  [23 * 3600, '23 hours ago'],
  [24 * 3600, '1 day ago'],
  [9.5 * 86400, '9 days ago'],
  [-500, 'just now'], // The phone's clock was put back.
])('describes %d seconds as %s', (seconds, text) => {
  expect(timeAgo(1_000_000_000, 1_000_000_000 + seconds * 1000)).toBe(text);
});
