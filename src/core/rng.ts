/**
 * Seeded random numbers (the "mulberry32" generator).
 *
 * The same seed always gives the same sequence, like `random.Random(seed)` in Python.
 * The generator's position is one number, kept in GameState, so a saved game carries
 * on with exactly the rolls it would have had.
 *
 * It uses only 32-bit integer maths, so a Swift version can produce the same numbers.
 */

/** Anything with an `rng` position. GameState is one. */
export interface RngHolder {
  rng: number;
}

/** Returns a whole number from 0 to 2^32 - 1, and moves the generator on by one step. */
export function nextUint32(holder: RngHolder): number {
  // Math.imul multiplies as 32-bit integers. `>>> 0` turns the result into an unsigned one.
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Returns a whole number from 0 to n - 1. */
export function nextInt(holder: RngHolder, n: number): number {
  return Math.floor((nextUint32(holder) * n) / 2 ** 32);
}

/** Rolls one six-sided die. */
export function rollDie(holder: RngHolder): number {
  return nextInt(holder, 6) + 1;
}

/** Rolls several dice and sorts them, highest first. */
export function rollDice(holder: RngHolder, count: number): number[] {
  const dice: number[] = [];
  for (let i = 0; i < count; i++) dice.push(rollDie(holder));
  return dice.sort((a, b) => b - a);
}

/** Returns a shuffled copy of a list (the Fisher-Yates method). */
export function shuffle<T>(holder: RngHolder, items: readonly T[]): T[] {
  // <T> is a type parameter, like TypeVar in Python: a list of cards in, a list of cards out.
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = nextInt(holder, i + 1);
    // The `as T` is safe because both positions are inside the list.
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
}
