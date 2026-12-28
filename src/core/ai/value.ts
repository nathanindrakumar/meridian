/**
 * How good a position is for one player, as a single number. Hard compares these numbers
 * to choose its moves.
 */
import { reinforcementsFor } from '../board';
import { getMap } from '../map';
import type { GameState, TerritoryId } from '../types';
import { winChances } from './odds';

/**
 * How much each part of a position counts. The unit is one army, so an `income` of 3
 * means that one extra army every turn is worth as much as 3 armies now.
 *
 * `npm run tune` looks for better values by playing thousands of games.
 */
export interface AIWeights {
  /** Each army that the player gets at the start of a turn. */
  income: number;
  /** Progress towards continents. This is the bonus times the square of the share held. */
  continents: number;
  /** Each territory that an opponent is likely to take next turn. */
  vulnerability: number;
  /** Each card in hand. */
  cards: number;
  /** The strength of the opponents, most of all the leader's. */
  threat: number;
  /** What an army is worth when it is stuck behind the borders, from 0 to 1. */
  idle: number;
  /**
   * After this many rounds, the bot starts to care less about keeping armies and staying
   * safe. Without it, careful bots can build up armies for ever and never attack.
   */
  patience: number;
}

export const HARD_WEIGHTS: AIWeights = {
  income: 3,
  continents: 0.5,
  vulnerability: 1.25,
  cards: 2,
  threat: 0.8,
  idle: 0.5,
  patience: 15,
};

/** Winning is worth more than anything else on the board. */
const VICTORY = 10_000;

// ---------------------------------------------------------------------------
// A small, fast copy of the board
// ---------------------------------------------------------------------------

/**
 * The parts of a map that thinking ahead needs, with numbers in place of names. Looking
 * something up in a list by number is much faster than by name, and Hard does it millions
 * of times.
 */
export interface Graph {
  ids: TerritoryId[];
  indexOf: Map<TerritoryId, number>;
  neighbors: number[][];
  /** The continent of each territory. */
  continentOf: number[];
  bonuses: number[];
  /** The number of territories in each continent. */
  sizes: number[];
}

const graphs = new Map<string, Graph>();

export function getGraph(mapId: string): Graph {
  let graph = graphs.get(mapId);
  if (!graph) {
    const { territories, continents } = getMap(mapId);
    const indexOf = new Map(territories.map(({ id }, index) => [id, index]));
    graph = {
      ids: territories.map(({ id }) => id),
      indexOf,
      neighbors: territories.map((t) => t.neighbors.map((id) => indexOf.get(id) ?? -1)),
      continentOf: territories.map((t) =>
        continents.findIndex(({ id }) => id === t.continent),
      ),
      bonuses: continents.map(({ bonus }) => bonus),
      sizes: continents.map(
        ({ id }) => territories.filter((t) => t.continent === id).length,
      ),
    };
    graphs.set(mapId, graph);
  }
  return graph;
}

/** A position to think about. Armies can be fractions, because they are averages. */
export interface Board {
  graph: Graph;
  me: number;
  /** The owner of each territory and the armies on it. */
  owner: number[];
  armies: number[];
  /** Cards in each player's hand. Only the number, which everyone can see. */
  cards: number[];
  /** Whether the player gets a card at the end of this turn. */
  earnsCard: boolean;
}

export function toBoard(state: GameState): Board {
  const graph = getGraph(state.mapId);
  return {
    graph,
    me: state.currentPlayer,
    owner: graph.ids.map((id) => state.territories[id]?.owner ?? -1),
    armies: graph.ids.map((id) => state.territories[id]?.armies ?? 0),
    cards: state.players.map((player) => player.cards.length),
    earnsCard: state.conqueredThisTurn,
  };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Reads a list. Every index used here exists, but TypeScript can't know that. */
const at = (list: number[], index: number) => list[index] ?? 0;

/**
 * Makes a function that scores boards of one game for the current player. It returns a
 * function so that the parts that never change are worked out only once.
 */
export function makeScorer(
  state: GameState,
  weights: AIWeights,
): (board: Board) => number {
  const graph = getGraph(state.mapId);
  const { rules, currentPlayer: me } = state;
  const chances = winChances(rules);
  const isNeutral = state.players.map((player) => player.kind === 'neutral');
  const opponents = [...isNeutral.keys()].filter(
    (id) => id !== me && !isNeutral[id] && state.players[id]?.alive,
  );
  // With several opponents, hurting one also helps the others, so their strength counts
  // for less than it does in a duel. This stays the same while looking ahead. Otherwise,
  // knocking an opponent out would seem to make the rest more dangerous.
  const threatWeight = weights.threat / Math.max(1, opponents.length);
  const toWin = (graph.ids.length * rules.winPercent) / 100;

  // 1 at first. Once patience runs out it climbs steeply, to break up long standoffs.
  const boldness = Math.max(1, state.round / weights.patience) ** 3;
  // Armies beyond what the strongest opponent has are worth less and less. Without this,
  // a bot that has all but won would rather keep its armies than spend some to finish.
  // The limit comes from the real position, and stays the same while looking ahead.
  // Otherwise, weakening the strongest opponent would seem to make one's own armies worse.
  const enough = 1 + strongestRival(state, weights) / boldness;

  // Running totals. Hard scores thousands of boards for one move, so this code is written
  // for speed: plain loops, and lists that are reused instead of made again.
  const lands = isNeutral.map(() => 0);
  const armies = isNeutral.map(() => 0);
  const incomes = isNeutral.map(() => 0);
  /** held[continent][player] is the number of territories the player has there. */
  const held = graph.sizes.map(() => isNeutral.map(() => 0));
  /** The chance of still holding each continent when the next turn starts. */
  const keep = graph.sizes.map(() => 1);

  function countUp({ owner, armies: armiesIn }: Board): void {
    lands.fill(0);
    armies.fill(0);
    for (const row of held) row.fill(0);
    for (let id = 0; id < owner.length; id++) {
      const player = at(owner, id);
      lands[player] = at(lands, player) + 1;
      armies[player] = at(armies, player) + at(armiesIn, id);
      const row = held[at(graph.continentOf, id)] ?? [];
      row[player] = at(row, player) + 1;
    }
    // Income is counted in fractions, so that every single territory helps a little.
    for (let player = 0; player < lands.length; player++) {
      const land = at(lands, player);
      const income = Math.max(rules.minReinforcements, land / rules.territoriesPerArmy);
      incomes[player] = land === 0 ? 0 : income;
    }
    for (let continent = 0; continent < held.length; continent++) {
      const row = held[continent] ?? [];
      for (const player of opponents) {
        if (at(row, player) < at(graph.sizes, continent)) continue;
        incomes[player] = at(incomes, player) + at(graph.bonuses, continent);
      }
    }
  }

  /** Looks along the borders for what opponents could take before the next turn. */
  function checkBorders({ owner, armies: armiesIn }: Board) {
    let atRisk = 0;
    let idle = 0;
    keep.fill(1);
    for (let id = 0; id < owner.length; id++) {
      if (owner[id] !== me) continue;
      let isBorder = false;
      let strongest = 0;
      for (const next of graph.neighbors[id] ?? []) {
        const other = at(owner, next);
        if (other === me) continue;
        isBorder = true;
        if (isNeutral[other]) continue;
        // Expect the opponent to add half of their new armies here.
        strongest = Math.max(strongest, at(armiesIn, next) + at(incomes, other) / 2);
      }
      if (!isBorder) idle += at(armiesIn, id) - 1;
      if (strongest <= 1) continue;
      const risk = chances(strongest, at(armiesIn, id));
      atRisk += risk;
      const continent = at(graph.continentOf, id);
      keep[continent] = at(keep, continent) * (1 - risk);
    }
    return { atRisk, idle };
  }

  /** The strength of all the opponents together. */
  function threat(): number {
    let squares = 0;
    for (const player of opponents) {
      const strength = at(armies, player) + weights.income * at(incomes, player);
      squares += strength * strength;
    }
    // Like the length of a vector (numpy.linalg.norm), so the leader counts the most.
    return Math.sqrt(squares);
  }

  return function score(board) {
    countUp(board);
    if (at(lands, me) >= toWin) return VICTORY;
    const { atRisk, idle } = checkBorders(board);

    let income = at(incomes, me);
    let progress = 0;
    for (let continent = 0; continent < held.length; continent++) {
      const bonus = at(graph.bonuses, continent);
      const share = at(held[continent] ?? [], me) / at(graph.sizes, continent);
      progress += bonus * share * share;
      // A bonus only counts as far as the player is likely to keep it.
      if (share === 1) income += bonus * at(keep, continent);
    }

    const useful = at(armies, me) - (1 - weights.idle) * idle;
    const cards = at(board.cards, me) + (board.earnsCard ? 1 : 0);
    return (
      (useful > enough ? enough * (1 + Math.log(useful / enough)) : useful) +
      weights.income * income +
      weights.continents * progress -
      (weights.vulnerability / boldness) * atRisk +
      weights.cards * cards -
      threatWeight * threat()
    );
  };
}

/** The strength of the strongest opponent in the real position. */
function strongestRival(state: GameState, weights: AIWeights): number {
  const strengths = state.players.map((player, index) => {
    if (index === state.currentPlayer || player.kind === 'neutral' || !player.alive) {
      return 0;
    }
    const armies = Object.values(state.territories)
      .filter(({ owner }) => owner === index)
      .reduce((sum, territory) => sum + territory.armies, 0);
    return armies + weights.income * reinforcementsFor(state, index);
  });
  return Math.max(...strengths);
}
