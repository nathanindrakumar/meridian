/** Reads the simulator's command line options. */
import { parseArgs } from 'node:util';
import { getMap, type Difficulty } from '../src/core';
import type { SimOptions } from './simulate';

export interface CommandLine extends SimOptions {
  /** Where to write the CSV, or null for no file. */
  out: string | null;
}

export function parseOptions(args: string[]): CommandLine {
  // parseArgs does the job of argparse in Python. It rejects unknown options itself.
  const { values } = parseArgs({
    args,
    options: {
      games: { type: 'string', default: '1000' },
      players: { type: 'string', default: 'normal,easy' },
      map: { type: 'string', default: 'meridian-world' },
      seed: { type: 'string', default: '1' },
      out: { type: 'string' },
    },
  });

  const players = values.players.split(',').map(readDifficulty);
  if (players.length < 2 || players.length > 6) {
    throw new Error(`--players needs 2 to 6 difficulties, not ${players.length}`);
  }
  getMap(values.map); // Throws if there is no such map.

  return {
    games: readWholeNumber('--games', values.games, 1),
    players,
    map: values.map,
    seed: readWholeNumber('--seed', values.seed, 0),
    out: values.out ?? null,
  };
}

function readWholeNumber(option: string, text: string, min: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${option} should be a whole number from ${min}, not ${text}`);
  }
  return value;
}

function readDifficulty(text: string): Difficulty {
  if (text === 'hard') throw new Error('The Hard bot arrives in Milestone 7');
  if (text !== 'easy' && text !== 'normal') {
    throw new Error(`--players takes easy and normal, not ${text}`);
  }
  return text;
}
