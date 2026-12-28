import { describe, expect, it } from 'vitest';
import { nearestTo, NOTHING, tapTerritory, targetsFor } from '../../src/app/taps';
import type { GameState } from '../../src/core';
import { position } from '../helpers/game';

describe('tapping while placing armies', () => {
  const state = position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 });

  it('adds one army to your own territory', () => {
    expect(tapTerritory(state, NOTHING, 'i01')).toMatchObject({
      selection: { from: 'i01', to: null },
      action: { type: 'place', player: 0, territory: 'i01', count: 1 },
    });
  });

  it('does nothing on enemy land, or when every army is placed', () => {
    expect(tapTerritory(state, NOTHING, 'i02').action).toBeNull();
    expect(
      tapTerritory({ ...state, armiesToPlace: 0 }, NOTHING, 'i01').action,
    ).toBeNull();
  });

  it('also works in manual setup', () => {
    const setup = { ...state, phase: 'setup' as const, armiesToPlace: 1 };
    expect(tapTerritory(setup, NOTHING, 'i01').action).toMatchObject({ count: 1 });
  });
});

describe('tapping while attacking', () => {
  // i01 can attack i02. i03 has 1 army, so it can't attack anything.
  const state = position(3, { i01: [0, 4], i03: [0, 1], i12: [0, 3] });
  const from = (id: string) => ({ from: id, to: null });

  it('picks a source, then a target, without acting yet', () => {
    const first = tapTerritory(state, NOTHING, 'i01');
    expect(first).toMatchObject({ selection: from('i01'), action: null });
    const second = tapTerritory(state, first.selection, 'i02');
    expect(second).toMatchObject({ selection: { from: 'i01', to: 'i02' }, action: null });
  });

  it('lists the targets to highlight', () => {
    expect(targetsFor(state, 'i01')).toEqual(new Set(['i02']));
    expect(targetsFor(state, 'i12')).toEqual(new Set(['i10', 'i11']));
    expect(targetsFor(state, null)).toEqual(new Set());
  });

  it('switches to another source, and drops the old target', () => {
    const both = { from: 'i01', to: 'i02' };
    expect(tapTerritory(state, both, 'i12').selection).toEqual(from('i12'));
  });

  it.each([
    ['the source again', 'i01'],
    ['a territory that is out of reach', 'i07'],
    ['your own territory with 1 army', 'i03'],
  ])('clears the choice after tapping %s', (_name, id) => {
    expect(tapTerritory(state, from('i01'), id)).toMatchObject({
      selection: NOTHING,
      action: null,
    });
  });
});

describe('tapping while fortifying', () => {
  const state = position(
    3,
    { i01: [0, 4], i03: [0, 3], i05: [0, 1], i12: [0, 1] },
    { phase: 'fortify' },
  );

  it('picks a source and any connected destination', () => {
    expect(targetsFor(state, 'i01')).toEqual(new Set(['i03', 'i05']));
    const first = tapTerritory(state, NOTHING, 'i01').selection;
    expect(tapTerritory(state, first, 'i05').selection).toEqual({
      from: 'i01',
      to: 'i05',
    });
  });

  it('treats a territory as a destination first, even if it could be a source', () => {
    const chosen = tapTerritory(state, { from: 'i01', to: 'i05' }, 'i03').selection;
    expect(chosen).toEqual({ from: 'i01', to: 'i03' });
  });
});

it('forgives a tap that just misses, by picking the nearest label in reach', () => {
  const labels: { id: string; point: [number, number] }[] = [
    { id: 'i01', point: [0, 0] },
    { id: 'i02', point: [100, 0] },
  ];
  expect(nearestTo([20, 0], labels, 30)).toBe('i01');
  expect(nearestTo([75, 10], labels, 30)).toBe('i02');
  expect(nearestTo([50, 0], labels, 30)).toBeNull();
  expect(nearestTo([55, 0], labels, 60)).toBe('i02');
});

it('ignores taps while armies are moving in, and after the game', () => {
  const conquest = { from: 'i01', to: 'i02', moved: 1 };
  const occupy = position(3, { i01: [0, 4], i02: [0, 1] }, { phase: 'occupy', conquest });
  expect(tapTerritory(occupy, NOTHING, 'i01')).toMatchObject({
    selection: NOTHING,
    action: null,
  });
  const over = position(3, { i01: [0, 4] }, { phase: 'gameOver', winner: 0 });
  expect(tapTerritory(over, NOTHING, 'i01')).toMatchObject({
    selection: NOTHING,
    action: null,
  });
});

describe('refusing a tap', () => {
  const refused = (state: GameState, id: string, from: string | null = null) =>
    tapTerritory(state, { from, to: null }, id).refused;
  const attacking = position(3, { i01: [0, 4], i03: [0, 1] });

  it('refuses a tap that can do nothing', () => {
    const placing = position(
      3,
      { i01: [0, 1] },
      { phase: 'reinforce', armiesToPlace: 3 },
    );
    expect(refused(placing, 'i02')).toBe(true);
    expect(refused(placing, 'i01')).toBe(false);
    expect(refused(attacking, 'i03')).toBe(true);
    expect(refused(attacking, 'i12')).toBe(true);
  });

  it('accepts a source, a target, and a second tap to let go', () => {
    expect(refused(attacking, 'i01')).toBe(false);
    expect(refused(attacking, 'i02', 'i01')).toBe(false);
    expect(refused(attacking, 'i01', 'i01')).toBe(false);
  });

  it('keeps still once the game is over', () => {
    expect(refused({ ...attacking, phase: 'gameOver' }, 'i01')).toBe(false);
  });
});
