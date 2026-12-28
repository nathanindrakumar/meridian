/**
 * Hard's way of thinking: imagine a chain of attacks, work out how it goes on average,
 * and score where it ends.
 *
 * A chain is one stack of armies that attacks, moves in and attacks again. The best chain
 * settles everything: where to place armies, what to attack, how many armies move in, and
 * when to stop. Hard thinks again after every battle, so a surprise changes its plan.
 */
import { fortifyTargets } from '../board';
import { getMap } from '../map';
import type { Action, GameState } from '../types';
import { battleOdds } from './odds';
import { makeScorer, toBoard, type AIWeights } from './value';

/** Hard doesn't think about battles that are less likely to succeed than this. */
const MIN_CHANCE = 0.35;
/** The number of attacks to look into at each step of a chain. Later steps get one. */
const BRANCHES = [4, 2];
const MAX_CHAIN = 12;

interface Plan {
  /** The average score from following the plan. */
  value: number;
  /** The first attack, or null if it's best to stop. */
  attack: { from: number; to: number } | null;
}

/** One battle, imagined. */
interface Battle {
  to: number;
  chance: number;
  /** Armies left after a win, on average. */
  left: number;
  /** The scores after a win and after a loss. */
  won: number;
  lost: number;
  /** The average of the two scores, counting how likely each one is. */
  value: number;
}

function makePlanner(state: GameState, weights: AIWeights) {
  const score = makeScorer(state, weights);
  // The functions below change this board to imagine things, and always change it back.
  const board = toBoard(state);
  const { owner, armies, cards, graph, me } = board;

  const neighborsOf = (id: number) => graph.neighbors[id] ?? [];
  const armiesIn = (id: number) => armies[id] ?? 0;
  const mine = [...owner.keys()].filter((id) => owner[id] === me);
  const borders = mine.filter((id) => neighborsOf(id).some((next) => owner[next] !== me));

  /** Changes the board to show a win, with all but 1 army moving in. Returns an undo. */
  function conquer(from: number, to: number, left: number): () => void {
    const before = { from: armiesIn(from), to: armiesIn(to), earnsCard: board.earnsCard };
    const loser = owner[to] ?? -1;
    armies[from] = 1;
    armies[to] = left - 1;
    owner[to] = me;
    board.earnsCard = true;
    // Knocking a player out captures their cards.
    const loot = owner.includes(loser) ? 0 : (cards[loser] ?? 0);
    cards[me] = (cards[me] ?? 0) + loot;
    return () => {
      armies[from] = before.from;
      armies[to] = before.to;
      owner[to] = loser;
      board.earnsCard = before.earnsCard;
      cards[me] = (cards[me] ?? 0) - loot;
    };
  }

  /** How one battle goes on average, or null if it isn't worth thinking about. */
  function imagine(from: number, to: number): Battle | null {
    const attackers = armiesIn(from);
    const defenders = armiesIn(to);
    const odds = battleOdds(state.rules, Math.round(attackers), Math.round(defenders));
    const chance = odds.winChance;
    if (chance < MIN_CHANCE) return null;

    let lost = 0;
    if (chance < 1) {
      armies[from] = 1;
      armies[to] = Math.max(1, odds.defendersLeft / (1 - chance));
      lost = score(board);
      armies[from] = attackers;
      armies[to] = defenders;
    }
    // attackersLeft is an average over wins and losses. A loss always leaves 1 army, so
    // take those away to get the average for a win.
    const left = Math.max(2, (odds.attackersLeft - (1 - chance)) / chance);
    const undo = conquer(from, to, left);
    const won = score(board);
    undo();
    return { to, chance, left, won, lost, value: chance * won + (1 - chance) * lost };
  }

  /** The best way to carry on from `from`. `stopping` is the score for ending here. */
  function chain(from: number, stopping: number, step = 0): Plan {
    let plan: Plan = { value: stopping, attack: null };
    if (step >= MAX_CHAIN || armiesIn(from) < 2) return plan;

    // Score every battle by itself, and then look further along the best few.
    const battles = neighborsOf(from)
      .filter((to) => owner[to] !== me)
      .flatMap((to) => imagine(from, to) ?? [])
      .sort((a, b) => b.value - a.value)
      .slice(0, BRANCHES[step] ?? 1);
    for (const { to, chance, left, won, lost } of battles) {
      const undo = conquer(from, to, left);
      const next = chain(to, won, step + 1);
      undo();
      const value = chance * next.value + (1 - chance) * lost;
      if (value > plan.value) plan = { value, attack: { from, to } };
    }
    return plan;
  }

  /** The best plan that starts from one of these territories. */
  function bestPlan(starts: number[]): Plan {
    const stopping = score(board);
    let best: Plan = { value: stopping, attack: null };
    for (const from of starts) {
      const plan = chain(from, stopping);
      if (plan.value > best.value) best = plan;
    }
    return best;
  }

  /** Runs `think` as if `count` armies had moved. Leave out `from` for new armies. */
  function ifMoved<T>(from: number | null, to: number, count: number, think: () => T): T {
    if (from !== null) armies[from] = armiesIn(from) - count;
    armies[to] = armiesIn(to) + count;
    const result = think();
    if (from !== null) armies[from] = armiesIn(from) + count;
    armies[to] = armiesIn(to) - count;
    return result;
  }

  return {
    mine,
    borders,
    armiesIn,
    bestPlan,
    ifMoved,
    scoreNow: () => score(board),
    idOf: (index: number) => graph.ids[index] ?? '',
    indexOf: (id: string) => graph.indexOf.get(id) ?? -1,
  };
}

export function attackAhead(state: GameState, weights: AIWeights): Action {
  const player = state.currentPlayer;
  const { bestPlan, borders, idOf } = makePlanner(state, weights);
  const { attack } = bestPlan(borders);
  if (!attack) return { type: 'endPhase', player };
  return { type: 'blitz', player, from: idOf(attack.from), to: idOf(attack.to) };
}

/** Tries several ways to split the armies, and plans ahead from both territories. */
export function occupyAhead(state: GameState, weights: AIWeights): Action {
  if (!state.conquest) throw new Error('There is nothing to occupy');
  const { armiesIn, bestPlan, ifMoved, indexOf } = makePlanner(state, weights);
  const { moved } = state.conquest;
  const from = indexOf(state.conquest.from);
  const to = indexOf(state.conquest.to);
  const spare = armiesIn(from) - 1;

  let best = { value: -Infinity, extra: spare };
  for (const share of [1, 0.75, 0.5, 0.25, 0]) {
    const extra = Math.round(share * spare);
    const { value } = ifMoved(from, to, extra, () => bestPlan([from, to]));
    if (value > best.value) best = { value, extra };
  }
  return { type: 'occupy', player: state.currentPlayer, count: moved + best.extra };
}

/** Places the armies where they lead to the best plan. */
export function placeAhead(state: GameState, weights: AIWeights): Action {
  const { mine, borders, bestPlan, ifMoved, idOf } = makePlanner(state, weights);
  const left = state.armiesToPlace;
  const place = (index: number, count: number): Action => ({
    type: 'place',
    player: state.currentPlayer,
    territory: idOf(index),
    count,
  });

  // First, all of them in one place.
  let front = mine[0] ?? -1;
  let highest = -Infinity;
  for (const id of borders) {
    const { value } = ifMoved(null, id, left, () => bestPlan([id]));
    if (value > highest) {
      highest = value;
      front = id;
    }
  }

  // Then, would half of them do more good somewhere else? If so, place those now. The
  // bot is asked again for the rest.
  let action = place(front, left);
  const half = Math.floor(left / 2);
  if (half === 0) return action;
  for (const id of borders) {
    if (id === front) continue;
    const { value } = ifMoved(null, front, left - half, () =>
      ifMoved(null, id, half, () => bestPlan([front])),
    );
    if (value > highest) {
      highest = value;
      action = place(id, half);
    }
  }
  return action;
}

/** Tries every move, with all of the spare armies or half of them. */
export function fortifyAhead(state: GameState, weights: AIWeights): Action {
  const player = state.currentPlayer;
  const map = getMap(state.mapId);
  const planner = makePlanner(state, weights);
  const { mine, armiesIn, ifMoved, scoreNow, idOf, indexOf } = planner;

  let best: Action = { type: 'endPhase', player };
  let highest = scoreNow();
  for (const source of mine) {
    const spare = armiesIn(source) - 1;
    if (spare < 1) continue;
    const from = idOf(source);
    for (const to of fortifyTargets(state, map, from)) {
      for (const count of new Set([spare, Math.ceil(spare / 2)])) {
        const value = ifMoved(source, indexOf(to), count, scoreNow);
        if (value > highest) {
          highest = value;
          best = { type: 'fortify', player, from, to, count };
        }
      }
    }
  }
  return best;
}
