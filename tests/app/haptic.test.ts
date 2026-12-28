import { afterEach, expect, it, vi } from 'vitest';
import { haptic } from '../../src/app/haptic';

afterEach(() => vi.unstubAllGlobals());

it('vibrates where the phone can', () => {
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', { vibrate });
  haptic('tap');
  expect(vibrate).toHaveBeenCalledOnce();
});

it('does nothing on iPhone, where Safari has no vibration', () => {
  vi.stubGlobal('navigator', {});
  expect(() => haptic('refused')).not.toThrow();
});
