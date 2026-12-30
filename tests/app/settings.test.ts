import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, readSettings, useSettings } from '../../src/app/settings';
import { fakeStorage } from '../helpers/storage';

let items: Map<string, string>;
beforeEach(() => {
  items = fakeStorage();
});
afterEach(() => vi.unstubAllGlobals());

it('starts with the defaults from the plan', () => {
  expect(readSettings()).toEqual({
    botSpeed: 'normal',
    showOdds: true,
    undoPlacements: false,
    confirmEndPhase: false,
    appearance: 'system',
  });
});

it('remembers a change', () => {
  useSettings.getState().change({ botSpeed: 'fast' });
  useSettings.getState().change({ showOdds: false });
  expect(useSettings.getState()).toMatchObject({ botSpeed: 'fast', showOdds: false });
  expect(readSettings()).toEqual({
    ...DEFAULT_SETTINGS,
    botSpeed: 'fast',
    showOdds: false,
  });
});

it('replaces anything it doesn’t recognise with the default', () => {
  useSettings.getState().change({ appearance: 'dark' });
  const [key] = items.keys();
  items.set(
    key!,
    JSON.stringify({
      appearance: 'dark',
      botSpeed: 'warp',
      showOdds: 'yes',
      undoPlacements: 1,
      junk: 1,
    }),
  );
  expect(readSettings()).toEqual({ ...DEFAULT_SETTINGS, appearance: 'dark' });
  items.set(key!, 'oops');
  expect(readSettings()).toEqual(DEFAULT_SETTINGS);
});
