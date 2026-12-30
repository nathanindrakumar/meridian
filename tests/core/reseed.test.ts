import { expect, it } from 'vitest';
import { applyAction, reseed } from '../../src/core';
import { allCards, deepFreeze, newGame, position } from '../helpers/game';

const ids = (cards: { id: string }[]) => cards.map((card) => card.id);

it('changes only what chance decides from here on', () => {
  const before = deepFreeze(newGame(3));
  const after = reseed(before, 12345);
  expect({ ...after, rng: 0, deck: [] }).toEqual({ ...before, rng: 0, deck: [] });
  expect(after.rng).not.toBe(before.rng);
  expect(ids(after.deck)).not.toEqual(ids(before.deck));
  expect(ids(allCards(after)).sort()).toEqual(ids(allCards(before)).sort());
});

it('gives the same result for the same seed, and other dice for another', () => {
  const state = position(3, { i01: [0, 60], i02: [1, 60] });
  const roll = (seed: number) =>
    applyAction(reseed(state, seed), {
      type: 'blitz',
      player: 0,
      from: 'i01',
      to: 'i02',
    });
  expect(roll(1)).toEqual(roll(1));
  expect(roll(1).events).not.toEqual(roll(2).events);
});
