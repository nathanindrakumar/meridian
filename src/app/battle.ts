/** Sums up a battle, so that the map can replay it. It knows nothing about React. */
import type { GameEvent, GameState, TerritoryId } from '../core';

/** The armies on each side: the attacker's, then the defender's. */
export type Counts = [attackers: number, defenders: number];

export interface Roll {
  /** Both are sorted, highest first. */
  attackerDice: number[];
  defenderDice: number[];
}

export interface Battle {
  /** Different for every battle, so that React can tell two of them apart. */
  id: number;
  from: TerritoryId;
  to: TerritoryId;
  /** The two players, by index. */
  attacker: number;
  defender: number;
  /** One for a single roll, and more for a blitz. */
  rolls: Roll[];
  /** Before the first roll, and then after each one. */
  counts: Counts[];
  losses: Counts;
}

/** How long it takes the dice to settle, or a blitz to count down, in milliseconds. */
export const REPLAY_TIME = 400;

/** The most steps a blitz counts down in. Any more would be too quick to see. */
const MAX_FRAMES = 8;

let nextId = 1;

/** The battle in one action's events, or null if there wasn't one. */
export function battleFrom(before: GameState, events: GameEvent[]): Battle | null {
  const rolls = events.filter((event) => event.type === 'diceRolled');
  const [first] = rolls;
  if (!first) return null;

  const { from, to, player } = first;
  let attackers = before.territories[from]?.armies ?? 0;
  let defenders = before.territories[to]?.armies ?? 0;
  const start: Counts = [attackers, defenders];
  const counts = [start];
  for (const roll of rolls) {
    attackers -= roll.attackerLosses;
    defenders -= roll.defenderLosses;
    counts.push([attackers, defenders]);
  }
  return {
    id: nextId++,
    from,
    to,
    attacker: player,
    defender: before.territories[to]?.owner ?? -1,
    rolls,
    counts,
    losses: [start[0] - attackers, start[1] - defenders],
  };
}

/**
 * What the two badges show during the replay, step by step. The result is left out,
 * because the badges go back to showing the real game when the replay ends.
 */
export function replayFrames({ counts }: Battle): Counts[] {
  const steps = counts.slice(0, -1);
  if (steps.length <= MAX_FRAMES) return steps;
  // Pick steps that are spread out evenly, including the first.
  return steps.filter(
    (_, index) =>
      Math.floor((index * MAX_FRAMES) / steps.length) !==
      Math.floor(((index - 1) * MAX_FRAMES) / steps.length),
  );
}

/**
 * The roll to show as dice, if there is one. A longer blitz has too many dice to show, so
 * its badges count down instead.
 */
export const diceOf = ({ rolls }: Battle): Roll | null =>
  rolls.length === 1 ? (rolls[0] ?? null) : null;

/** Which dice lost, by position. The highest dice meet, then the next highest. */
export function losingDice({ attackerDice, defenderDice }: Roll): {
  attacker: number[];
  defender: number[];
} {
  const attacker: number[] = [];
  const defender: number[] = [];
  attackerDice.forEach((die, index) => {
    const rival = defenderDice[index];
    if (rival === undefined) return;
    (die > rival ? defender : attacker).push(index);
  });
  return { attacker, defender };
}
