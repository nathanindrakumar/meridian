import { describe, expect, it } from 'vitest';
import { battleFrom, losingDice, replayFrames, type Battle } from '../../src/app/battle';
import { applyAction, type Action } from '../../src/core';
import { position } from '../helpers/game';

const before = position(3, { i01: [0, 30], i02: [1, 20], i05: [1, 1] });
const fight = (action: Action) => battleFrom(before, applyAction(before, action).events)!;
const move = { player: 0, from: 'i01', to: 'i02' };

describe('summing up a battle', () => {
  it('follows both armies through every roll of a blitz', () => {
    const { state } = applyAction(before, { type: 'blitz', ...move });
    const battle = fight({ type: 'blitz', ...move });
    expect(battle).toMatchObject({ from: 'i01', to: 'i02', attacker: 0, defender: 1 });
    expect(battle.counts).toHaveLength(battle.rolls.length + 1);
    expect(battle.counts[0]).toEqual([30, 20]);

    const [mine, theirs] = battle.counts.at(-1)!;
    expect(battle.losses).toEqual([30 - mine, 20 - theirs]);
    // The attackers are all still there, but some have moved into the new territory.
    expect(theirs).toBe(0);
    expect(mine).toBe(state.territories.i01!.armies + state.territories.i02!.armies);
  });

  it('shows dice for a single roll', () => {
    const battle = fight({ type: 'attack', ...move, dice: 3 });
    expect(battle.rolls).toHaveLength(1);
    expect(battle.rolls[0]!.attackerDice).toHaveLength(3);
    expect(battle.losses[0] + battle.losses[1]).toBe(2);
  });

  it('finds no battle in any other action', () => {
    const { events } = applyAction(before, { type: 'endPhase', player: 0 });
    expect(battleFrom(before, events)).toBeNull();
  });
});

describe('replaying a battle on the badges', () => {
  const battle = (counts: Battle['counts']) =>
    replayFrames({ ...fight({ type: 'blitz', ...move }), counts });

  it('starts from the old numbers, and leaves the result to the real game', () => {
    expect(
      battle([
        [5, 2],
        [4, 1],
        [4, 0],
      ]),
    ).toEqual([
      [5, 2],
      [4, 1],
    ]);
  });

  it('skips some steps of a long blitz, so that every replay is short', () => {
    const counts = Array.from({ length: 50 }, (_, i): [number, number] => [60, 50 - i]);
    const frames = battle(counts);
    expect(frames).toHaveLength(8);
    expect(frames[0]).toEqual([60, 50]);
    const defenders = frames.map(([, count]) => count);
    expect(defenders).toEqual([...new Set(defenders)].sort((a, b) => b - a));
  });
});

it('marks the dice that lost, where a tie goes to the defender', () => {
  const roll = { attackerDice: [6, 3, 1], defenderDice: [5, 3] };
  // Highest against highest: 6 beats 5, then 3 ties with 3. The third die has no rival.
  expect(losingDice(roll)).toEqual({ attacker: [1], defender: [0] });
});
