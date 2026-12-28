/**
 * Looks for better weights for the Hard bot. Run it with `npm run tune`.
 *
 * It changes one weight at a time, and plays the changed bot against the current one.
 * A share above 50% means that the change made it stronger. If one stands out, put it in
 * HARD_WEIGHTS in src/core/ai/value.ts and run this again.
 */
import { parseArgs } from 'node:util';
import { HARD_WEIGHTS, type AIWeights } from '../src/core';
import { readWholeNumber } from './options';
import { simulate } from './simulate';

/** What to multiply each weight by. */
const FACTORS = [0.5, 0.75, 1.33, 2];

export interface Trial {
  /** Share of the games between two bots that the changed one won, from 0 to 1. */
  duels: number;
  /** The same with four players, two of each. */
  fours: number;
}

/** Plays `challenger` against the current weights, or against `champion`. */
export function compare(
  challenger: AIWeights,
  games: number,
  seed: number,
  champion: AIWeights = HARD_WEIGHTS,
  map = 'meridian-world',
): Trial {
  const share = (pairs: number) => {
    // Seats 1 and 3 are the challenger's. The turn order is random in every game.
    const weights = Array.from({ length: pairs }, () => [challenger, champion]).flat();
    const players = weights.map(() => 'hard' as const);
    const results = simulate({ games, players, map, seed, weights });
    const winners = results.flatMap(({ winner }) => (winner === null ? [] : [winner]));
    return winners.filter((seat) => seat % 2 === 0).length / Math.max(1, winners.length);
  };
  return { duels: share(1), fours: share(2) };
}

export function tune(names: (keyof AIWeights)[], games: number, seed: number): void {
  const percent = (share: number) => `${(100 * share).toFixed(1)}%`.padStart(9);
  // Results this close to 50% could easily be luck.
  const luck = percent(1 / Math.sqrt(games)).trim();
  console.log(`${games} games of each kind. Differences under ${luck} can be luck.\n`);
  console.log('Weight            Now      Try    Duels  4 players');
  for (const name of names) {
    for (const factor of FACTORS) {
      const value = Number((HARD_WEIGHTS[name] * factor).toFixed(3));
      const { duels, fours } = compare({ ...HARD_WEIGHTS, [name]: value }, games, seed);
      console.log(
        name.padEnd(14) +
          String(HARD_WEIGHTS[name]).padStart(7) +
          String(value).padStart(9) +
          percent(duels) +
          percent(fours).padStart(11),
      );
    }
  }
}

export function parseTuneOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      games: { type: 'string', default: '100' },
      seed: { type: 'string', default: '1' },
      weight: { type: 'string' },
    },
  });
  const all = Object.keys(HARD_WEIGHTS) as (keyof AIWeights)[];
  const names = values.weight === undefined ? all : values.weight.split(',');
  const unknown = names.find((name) => !all.some((known) => known === name));
  if (unknown !== undefined) {
    throw new Error(`--weight takes ${all.join(', ')}, not ${unknown}`);
  }
  return {
    names: names as (keyof AIWeights)[],
    games: readWholeNumber('--games', values.games, 1),
    seed: readWholeNumber('--seed', values.seed, 0),
  };
}
