/**
 * The computer players. Easy and Normal follow the rules of thumb in this file, and
 * differ only in the numbers in PROFILES. Hard trades its cards the same way as Normal,
 * but plans everything else by looking ahead. See lookahead.ts.
 *
 * A bot looks at the position and returns one Action, exactly as a person would make
 * one tap. It plays a turn by being asked again and again. It remembers nothing between
 * calls, so any position can be handed to it.
 */
import { fortifyTargets, mustTrade } from '../board';
import { findSets, tradeValue } from '../cards';
import { legalActions } from '../legal';
import { nextInt, type RngHolder } from '../rng';
import type {
  Action,
  Card,
  Difficulty,
  GameState,
  LegalAction,
  Phase,
  TerritoryId,
} from '../types';
import { attackAhead, fortifyAhead, occupyAhead, placeAhead } from './lookahead';
import { surveyBoard, type AttackOption, type Survey } from './survey';
import { HARD_WEIGHTS, type AIWeights } from './value';

interface BotProfile {
  /** The lowest win chance that is worth an attack. */
  attackAt: number;
  /** How often to make a random legal move instead of a sensible one, in percent. */
  randomMovePercent: number;
  /** Whether to work towards continents, or just hit whatever looks easiest. */
  plansContinents: boolean;
}

const PROFILES: Record<Difficulty, BotProfile> = {
  easy: { attackAt: 0.5, randomMovePercent: 20, plansContinents: false },
  normal: { attackAt: 0.65, randomMovePercent: 0, plansContinents: true },
  // Only used to decide when to trade cards.
  hard: { attackAt: 0.65, randomMovePercent: 0, plansContinents: true },
};

/** Win chance that Normal needs to attack anywhere that doesn't further its plans. */
const ATTACK_ELSEWHERE_AT = 0.8;
/** Trade as soon as a hand has this many cards, if it holds a set. */
const TRADE_AT = 4;

/**
 * Decides the current player's next action. The simulator passes in other `weights` to
 * find better ones for Hard. The game never does.
 */
export function chooseAction(state: GameState, weights = HARD_WEIGHTS): Action {
  const difficulty = state.players[state.currentPlayer]?.difficulty;
  if (!difficulty) throw new Error(`Player ${state.currentPlayer} is not a bot`);
  const profile = PROFILES[difficulty];

  const random = botRandom(state);
  if (nextInt(random, 100) < profile.randomMovePercent) return randomMove(state, random);

  if (difficulty === 'hard') return lookAhead(state, profile, weights);

  const survey = surveyBoard(state);
  switch (state.phase) {
    case 'setup':
    case 'reinforce':
    case 'spoils':
      return reinforce(state, survey, profile);
    case 'attack':
      return attack(state, survey, profile);
    case 'occupy':
      return occupy(state, survey);
    case 'fortify':
      return fortify(state, survey);
    case 'gameOver':
      throw new Error('The game is over');
  }
}

/** Hard's choice. */
function lookAhead(state: GameState, profile: BotProfile, weights: AIWeights): Action {
  switch (state.phase) {
    case 'setup':
    case 'reinforce':
    case 'spoils': {
      const next = reinforce(state, surveyBoard(state), profile);
      return next.type === 'place' ? placeAhead(state, weights) : next;
    }
    case 'attack':
      return attackAhead(state, weights);
    case 'occupy':
      return occupyAhead(state, weights);
    case 'fortify':
      return fortifyAhead(state, weights);
    case 'gameOver':
      throw new Error('The game is over');
  }
}

// ---------------------------------------------------------------------------
// Randomness
// ---------------------------------------------------------------------------

const PHASES: Phase[] = ['setup', 'reinforce', 'attack', 'occupy', 'spoils', 'fortify'];

/**
 * A generator for the bot's own choices. It starts from the position, so a game can be
 * replayed exactly. It is scrambled so that a bot's choices have nothing to do with the
 * dice that come next, which would be a hidden form of cheating.
 */
function botRandom(state: GameState): RngHolder {
  const setupLeft = state.players[state.currentPlayer]?.setupArmies ?? 0;
  let seed = state.rng ^ 0x9e3779b9;
  // Not every action rolls dice. These numbers make sure that something always changes.
  for (const part of [
    state.round,
    state.currentPlayer,
    PHASES.indexOf(state.phase),
    state.armiesToPlace,
    state.tradeCount,
    setupLeft,
  ]) {
    seed = Math.imul(seed ^ part, 0x85ebca6b);
    seed ^= seed >>> 13;
  }
  return { rng: seed >>> 0 };
}

function randomMove(state: GameState, random: RngHolder): Action {
  // Going back would lead straight here again, and round in circles for ever.
  const moves = legalActions(state).filter(
    (move) => move.type !== 'undoPlacement' && move.type !== 'returnToAttack',
  );
  const move: LegalAction | undefined = moves[nextInt(random, moves.length)];
  if (!move) throw new Error('There are no legal moves');
  if (!('minCount' in move)) return move;
  const { minCount, maxCount, ...rest } = move;
  return { ...rest, count: minCount + nextInt(random, maxCount - minCount + 1) };
}

/** Returns the item with the highest score. The first one wins a tie. */
function best<T>(items: readonly T[], score: (item: T) => number): T | undefined {
  let winner: T | undefined;
  let highest = -Infinity;
  for (const item of items) {
    const value = score(item);
    if (value > highest) {
      winner = item;
      highest = value;
    }
  }
  return winner;
}

// ---------------------------------------------------------------------------
// Cards and reinforcements
// ---------------------------------------------------------------------------

function reinforce(state: GameState, survey: Survey, profile: BotProfile): Action {
  const player = state.currentPlayer;
  if (state.phase !== 'setup' && shouldTrade(state, survey, profile)) {
    const cards = bestSet(state, survey);
    if (cards) return { type: 'trade', player, cards: cards.map((card) => card.id) };
  }
  if (state.armiesToPlace === 0) return { type: 'endPhase', player };
  return profile.plansContinents
    ? placeByPlan(state, survey)
    : placeThinly(state, survey);
}

function shouldTrade(state: GameState, survey: Survey, profile: BotProfile): boolean {
  if (mustTrade(state)) return true;
  if (state.phase !== 'reinforce') return false;
  const cards = state.players[state.currentPlayer]?.cards.length ?? 0;
  if (cards >= TRADE_AT) return true;
  if (!profile.plansContinents) return false;

  // Trade early if the extra armies turn a poor attack on something important into a
  // good one.
  const now = state.armiesToPlace;
  const afterTrade = now + tradeValue(state.rules, state.tradeCount);
  return survey.attacks.some(
    (option) =>
      (option.completes || option.breaks) &&
      survey.winChance(option, now) < profile.attackAt &&
      survey.winChance(option, afterTrade) >= profile.attackAt,
  );
}

/** The best set for the current player to trade, or undefined if they hold none. */
export function suggestSet(state: GameState): Card[] | undefined {
  return bestSet(state, surveyBoard(state));
}

/** Picks the set to trade: one showing an owned territory if possible, sparing wilds. */
function bestSet(state: GameState, survey: Survey): Card[] | undefined {
  const isOwned = (card: Card) =>
    card.territory !== null && survey.mine.includes(card.territory);
  // The extra armies go to the first owned card, so put the neediest territory first.
  const need = (card: Card) =>
    card.territory !== null && isOwned(card)
      ? 1000 + survey.shortfall(card.territory)
      : -Infinity;

  const hand = state.players[state.currentPlayer]?.cards ?? [];
  const set = best(findSets(hand), (cards) => {
    const wilds = cards.filter((card) => card.suit === 'wild').length;
    return (cards.some(isOwned) ? 10 : 0) - wilds;
  });
  return set?.sort((a, b) => (need(b) > need(a) ? 1 : need(b) < need(a) ? -1 : 0));
}

/**
 * Normal: shore up the weakest border with up to half of the armies, then stack the rest
 * next to the target.
 */
function placeByPlan(state: GameState, survey: Survey): Action {
  const player = state.currentPlayer;

  if (state.phase === 'reinforce' && state.placements.length === 0) {
    // Borders of a continent the bot owns come first, because there is a bonus to lose.
    const outnumbered = survey.borders.filter((id) => survey.shortfall(id) > 0);
    const weakest = best(
      outnumbered,
      (id) => (survey.inOwnedContinent(id) ? 1000 : 0) + survey.shortfall(id),
    );
    const spare = Math.floor(state.armiesToPlace / 2);
    if (weakest && spare > 0) {
      const count = Math.min(spare, survey.shortfall(weakest));
      return { type: 'place', player, territory: weakest, count };
    }
  }

  const fronts = survey.attacks.filter((option) => option.inTarget);
  const front = best(fronts, (option) => survey.winChance(option, state.armiesToPlace));
  const territory = front?.from ?? survey.mine[0] ?? '';
  return { type: 'place', player, territory, count: state.armiesToPlace };
}

/** Easy: an equal share for every border, weakest first. */
function placeThinly(state: GameState, survey: Survey): Action {
  const weakest = best(survey.borders, (id) => -survey.armiesIn(id));
  return {
    type: 'place',
    player: state.currentPlayer,
    territory: weakest ?? survey.mine[0] ?? '',
    count: Math.ceil(state.armiesToPlace / Math.max(1, survey.borders.length)),
  };
}

// ---------------------------------------------------------------------------
// Attacking and moving armies
// ---------------------------------------------------------------------------

function attack(state: GameState, survey: Survey, profile: BotProfile): Action {
  const player = state.currentPlayer;
  const importance = (option: AttackOption) => {
    if (!profile.plansContinents) return 0;
    if (option.completes) return 3;
    if (option.breaks) return 2;
    return option.inTarget ? 1 : 0;
  };

  const worthwhile = survey.attacks.filter((option) => {
    const chance = survey.winChance(option);
    if (!profile.plansContinents || importance(option) > 0) {
      return chance >= profile.attackAt;
    }
    return chance >= ATTACK_ELSEWHERE_AT;
  });
  // Importance comes first. The win chance is below 1, so it only settles ties.
  const choice = best(
    worthwhile,
    (option) => importance(option) + survey.winChance(option) * 0.99,
  );
  if (!choice) return { type: 'endPhase', player };
  return { type: 'blitz', player, from: choice.from, to: choice.to };
}

function occupy(state: GameState, survey: Survey): Action {
  if (!state.conquest) throw new Error('There is nothing to occupy');
  const { from, to, moved } = state.conquest;
  const total = moved + survey.armiesIn(from);

  let count = total - 1;
  if (survey.enemiesNextTo(to).length === 0) {
    count = moved;
  } else if (survey.threatTo(from) > 0) {
    // The old position is still in danger, so leave a third of the armies there.
    count = total - Math.max(1, Math.floor(total / 3));
  }
  return { type: 'occupy', player: state.currentPlayer, count: Math.max(moved, count) };
}

function fortify(state: GameState, survey: Survey): Action {
  const player = state.currentPlayer;
  const skip: Action = { type: 'endPhase', player };

  const inside = survey.mine.filter(
    (id) => !survey.borders.includes(id) && survey.armiesIn(id) > 1,
  );
  const from = best(inside, survey.armiesIn);
  if (!from) return skip;

  const reachable = [...fortifyTargets(state, survey.map, from)];
  let to: TerritoryId | undefined = best(
    reachable.filter((id) => survey.borders.includes(id)),
    survey.shortfall,
  );
  if (!to) {
    // Under the classic rule the border can be several moves away. Take a step closer.
    const steps = survey.stepsToBorder();
    const distance = (id: TerritoryId) => steps.get(id) ?? Infinity;
    to = reachable.find((id) => distance(id) < distance(from));
  }
  if (!to) return skip;
  return { type: 'fortify', player, from, to, count: survey.armiesIn(from) - 1 };
}
