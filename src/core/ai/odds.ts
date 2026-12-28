/**
 * Exact battle odds, worked out from the dice. No simulation is involved.
 *
 * The bots use these to decide what to attack, and the attack panel shows them.
 */
import { resolveRoll } from '../engine';
import type { RuleSet } from '../types';

/** The largest army the table covers, for each side. */
const TABLE_SIZE = 60;

export interface RollOutcome {
  attackerLosses: number;
  defenderLosses: number;
  /** From 0 to 1. */
  chance: number;
}

export interface BattleOdds {
  /** The chance that a blitz conquers the territory, from 0 to 1. */
  winChance: number;
  /** Average armies left at the end, over wins and losses alike. */
  attackersLeft: number;
  defendersLeft: number;
}

/** Every way that `count` dice can land. Two dice give 36 lists. */
function allRolls(count: number): number[][] {
  let rolls: number[][] = [[]];
  for (let i = 0; i < count; i++) {
    rolls = rolls.flatMap((roll) => [1, 2, 3, 4, 5, 6].map((face) => [...roll, face]));
  }
  return rolls;
}

const highestFirst = (dice: number[]) => dice.sort((a, b) => b - a);

/** The possible results of one roll, found by trying every combination of dice. */
export function rollOdds(attackDice: number, defendDice: number): RollOutcome[] {
  const attackRolls = allRolls(attackDice).map(highestFirst);
  const defendRolls = allRolls(defendDice).map(highestFirst);
  const each = 1 / (attackRolls.length * defendRolls.length);

  const outcomes: RollOutcome[] = [];
  for (const attack of attackRolls) {
    for (const defend of defendRolls) {
      const losses = resolveRoll(attack, defend);
      const known = outcomes.find((o) => o.attackerLosses === losses.attackerLosses);
      if (known) known.chance += each;
      else outcomes.push({ ...losses, chance: each });
    }
  }
  return outcomes;
}

/**
 * Works out the odds for every pair of army sizes, smallest first. Each battle is one
 * roll followed by a smaller battle that is already in the table. This is dynamic
 * programming: the same idea as filling in a grid instead of using recursion.
 */
function buildTable(maxAttackDice: number, maxDefendDice: number): BattleOdds[][] {
  // The outcomes for each number of dice, looked up as outcomes[attack][defend].
  const outcomes: RollOutcome[][][] = [];
  for (let attack = 1; attack <= maxAttackDice; attack++) {
    const row: RollOutcome[][] = [];
    for (let defend = 1; defend <= maxDefendDice; defend++) {
      row[defend] = rollOdds(attack, defend);
    }
    outcomes[attack] = row;
  }

  const table: BattleOdds[][] = [];
  for (let attackers = 0; attackers <= TABLE_SIZE; attackers++) {
    const row: BattleOdds[] = [];
    table[attackers] = row;
    for (let defenders = 0; defenders <= TABLE_SIZE; defenders++) {
      const odds: BattleOdds = {
        winChance: defenders === 0 ? 1 : 0,
        attackersLeft: attackers,
        defendersLeft: defenders,
      };
      if (attackers > 1 && defenders > 0) {
        odds.attackersLeft = 0;
        odds.defendersLeft = 0;
        const attackDice = Math.min(maxAttackDice, attackers - 1);
        const defendDice = Math.min(maxDefendDice, defenders);
        for (const roll of outcomes[attackDice]?.[defendDice] ?? []) {
          const next =
            table[attackers - roll.attackerLosses]?.[defenders - roll.defenderLosses];
          if (!next) continue;
          odds.winChance += roll.chance * next.winChance;
          odds.attackersLeft += roll.chance * next.attackersLeft;
          odds.defendersLeft += roll.chance * next.defendersLeft;
        }
      }
      row[defenders] = odds;
    }
  }
  return table;
}

/** Finished tables. There is one per dice rule, and in practice only one dice rule. */
const tables = new Map<string, BattleOdds[][]>();

function getTable({ maxAttackDice, maxDefendDice }: RuleSet): BattleOdds[][] {
  const key = `${maxAttackDice} against ${maxDefendDice}`;
  let table = tables.get(key);
  if (!table) {
    table = buildTable(maxAttackDice, maxDefendDice);
    tables.set(key, table);
  }
  return table;
}

/**
 * The odds of a blitz from a territory holding `attackers` armies, one of which has to
 * stay behind, against one holding `defenders`.
 */
export function battleOdds(
  rules: RuleSet,
  attackers: number,
  defenders: number,
): BattleOdds {
  // A battle too big for the table is shrunk to fit, keeping the ratio. In large battles
  // the ratio decides the result almost completely.
  const scale = Math.max(1, attackers / TABLE_SIZE, defenders / TABLE_SIZE);
  const shrink = (armies: number) =>
    armies === 0 ? 0 : Math.max(1, Math.round(armies / scale));
  const smallAttackers = shrink(attackers);
  const smallDefenders = shrink(defenders);

  const odds = getTable(rules)[smallAttackers]?.[smallDefenders];
  if (!odds) throw new Error(`No odds for ${attackers} against ${defenders}`);
  if (scale === 1) return { ...odds };
  return {
    winChance: odds.winChance,
    attackersLeft: attackers - (smallAttackers - odds.attackersLeft) * scale,
    defendersLeft: Math.min(defenders, odds.defendersLeft * scale),
  };
}

/**
 * A quicker way to look up only the win chance, for a bot that thinks many moves ahead.
 * Takes fractions of an army, and rounds them.
 */
export function winChances(
  rules: RuleSet,
): (attackers: number, defenders: number) => number {
  const table = getTable(rules);
  return (attackers, defenders) => {
    const scale = Math.max(1, attackers / TABLE_SIZE, defenders / TABLE_SIZE);
    const row = table[Math.round(attackers / scale)];
    return row?.[Math.max(1, Math.round(defenders / scale))]?.winChance ?? 0;
  };
}
