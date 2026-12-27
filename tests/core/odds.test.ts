import { describe, expect, it } from 'vitest';
import { applyAction, battleOdds, DEFAULT_RULES, resolveRoll } from '../../src/core';
import { rollOdds } from '../../src/core/ai/odds';
import { rollDice } from '../../src/core/rng';
import { position } from '../helpers/game';

const odds = (attackers: number, defenders: number) =>
  battleOdds(DEFAULT_RULES, attackers, defenders);

describe('one roll', () => {
  // The exact fractions, which are well known for these dice rules.
  // Each row: attacker dice, defender dice, then the chance the defender loses 2 (or 1),
  // the chance that both lose 1, and the chance the attacker loses 2 (or 1).
  it.each([
    [3, 2, [2890 / 7776, 2611 / 7776, 2275 / 7776]],
    [2, 2, [295 / 1296, 420 / 1296, 581 / 1296]],
    [3, 1, [855 / 1296, 0, 441 / 1296]],
    [2, 1, [125 / 216, 0, 91 / 216]],
    [1, 2, [55 / 216, 0, 161 / 216]],
    [1, 1, [15 / 36, 0, 21 / 36]],
  ])('%i dice against %i', (attack, defend, [win, split, lose]) => {
    const chance = (test: (attackerLosses: number, defenderLosses: number) => boolean) =>
      rollOdds(attack, defend)
        .filter((o) => test(o.attackerLosses, o.defenderLosses))
        .reduce((sum, o) => sum + o.chance, 0);
    expect(chance((a) => a === 0)).toBeCloseTo(win!, 12);
    expect(chance((a, d) => a > 0 && d > 0)).toBeCloseTo(split!, 12);
    expect(chance((_, d) => d === 0)).toBeCloseTo(lose!, 12);
  });
});

describe('a whole blitz', () => {
  it('is certain when one side cannot fight', () => {
    expect(odds(1, 5)).toEqual({ winChance: 0, attackersLeft: 1, defendersLeft: 5 });
    expect(odds(5, 0)).toEqual({ winChance: 1, attackersLeft: 5, defendersLeft: 0 });
  });

  it('is a single roll for 2 armies against 1', () => {
    expect(odds(2, 1).winChance).toBeCloseTo(15 / 36, 12);
  });

  it('never gets worse with more attackers, or better with more defenders', () => {
    // Adding up many fractions leaves tiny rounding errors, as it does in Python.
    const ROUNDING = 1e-12;
    for (let a = 1; a <= 60; a++) {
      for (let d = 1; d <= 60; d++) {
        const { winChance } = odds(a, d);
        expect(winChance).toBeGreaterThanOrEqual(0);
        expect(winChance).toBeLessThanOrEqual(1 + ROUNDING);
        const fewer = a > 1 ? odds(a - 1, d).winChance : 0;
        expect(winChance).toBeGreaterThanOrEqual(fewer - ROUNDING);
        const easier = odds(a, d - 1).winChance;
        expect(winChance).toBeLessThanOrEqual(easier + ROUNDING);
      }
    }
  });

  it('estimates battles too big for the table from the ratio', () => {
    expect(odds(300, 100).winChance).toBeGreaterThan(0.99);
    expect(odds(100, 300).winChance).toBeLessThan(0.01);
    expect(odds(300, 100).attackersLeft).toBeGreaterThan(150);
    expect(odds(300, 100).attackersLeft).toBeLessThan(300);
    // Even a huge stack can't push the smaller side down to nothing.
    expect(odds(500, 1).winChance).toBeGreaterThan(0.999);
    expect(odds(2, 500).winChance).toBe(0);
  });

  // Rolls the dice for real and compares. With 100,000 battles, chance alone moves the
  // result by about 0.15 points, so 1 point is a safe limit.
  it.each([
    [2, 1],
    [3, 2],
    [4, 4],
    [6, 5],
    [9, 9],
    [8, 12],
    [15, 12],
    [25, 25],
  ])('matches 100,000 simulated battles for %i against %i', (attackers, defenders) => {
    const TRIALS = 100_000;
    const holder = { rng: attackers * 1000 + defenders };
    let wins = 0;
    let attackersLeft = 0;
    let defendersLeft = 0;
    for (let i = 0; i < TRIALS; i++) {
      let a = attackers;
      let d = defenders;
      while (a > 1 && d > 0) {
        const roll = resolveRoll(
          rollDice(holder, Math.min(3, a - 1)),
          rollDice(holder, Math.min(2, d)),
        );
        a -= roll.attackerLosses;
        d -= roll.defenderLosses;
      }
      if (d === 0) wins += 1;
      attackersLeft += a;
      defendersLeft += d;
    }
    const expected = odds(attackers, defenders);
    expect(Math.abs(wins / TRIALS - expected.winChance)).toBeLessThan(0.01);
    expect(Math.abs(attackersLeft / TRIALS - expected.attackersLeft)).toBeLessThan(0.1);
    expect(Math.abs(defendersLeft / TRIALS - expected.defendersLeft)).toBeLessThan(0.1);
  });

  it('matches what the engine does in a blitz', () => {
    const TRIALS = 5000;
    let wins = 0;
    for (let i = 0; i < TRIALS; i++) {
      const state = position(
        3,
        { i01: [0, 8], i02: [1, 6], i05: [1, 1] },
        { rng: i * 7919 },
      );
      const after = applyAction(state, {
        type: 'blitz',
        player: 0,
        from: 'i01',
        to: 'i02',
      }).state;
      if (after.territories.i02!.owner === 0) wins += 1;
    }
    expect(Math.abs(wins / TRIALS - odds(8, 6).winChance)).toBeLessThan(0.025);
  });
});
