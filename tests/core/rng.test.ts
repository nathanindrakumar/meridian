import { describe, expect, it } from 'vitest';
import { nextInt, nextUint32, rollDice, rollDie, shuffle } from '../../src/core/rng';

describe('seeded random numbers', () => {
  // Worked out separately in Python, so a Swift port can be held to the same numbers.
  it.each([
    [0, [1144304738, 1416247, 958946056, 627933444], 3031295956],
    [42, [2581720956, 1925393290, 3661312704, 2876485805], 3031295998],
    [4294967295, [3850105811, 813802916, 3073704848, 4054706436], 3031295955],
  ])('matches the mulberry32 reference for seed %i', (seed, expected, finalRng) => {
    const holder = { rng: seed };
    expect(expected.map(() => nextUint32(holder))).toEqual(expected);
    expect(holder.rng).toBe(finalRng);
  });

  it('nextInt covers 0 to n - 1 evenly', () => {
    const holder = { rng: 7 };
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 50_000; i++) counts[nextInt(holder, 5)]! += 1;
    for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(400);
  });

  it('rolls dice from 1 to 6, highest first', () => {
    const holder = { rng: 3 };
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(rollDie(holder));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);

    for (let i = 0; i < 200; i++) {
      const dice = rollDice(holder, 3);
      expect(dice).toEqual([...dice].sort((a, b) => b - a));
    }
  });

  it('shuffles without losing anything, the same way for the same seed', () => {
    const original = Array.from({ length: 20 }, (_, i) => i);
    const first = shuffle({ rng: 5 }, original);
    expect(first).not.toEqual(original);
    expect([...first].sort((a, b) => a - b)).toEqual(original);
    expect(shuffle({ rng: 5 }, original)).toEqual(first);
  });
});
