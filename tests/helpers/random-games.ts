/** Whole games of random legal moves, for tests that check many positions. */
import {
  applyAction,
  legalActions,
  type GameEvent,
  type GameState,
  type RuleSet,
} from '../../src/core';
import { newGame, pick, toAction } from './game';

const MAX_ROUNDS = 1000;
/** Stops a game that is stuck inside one turn. Normal games take a few thousand moves. */
const MAX_MOVES = 200_000;

/** Rule choices to rotate through, so every option gets played. */
const VARIANTS: Partial<RuleSet>[] = [
  {},
  { winPercent: 70 },
  { manualSetup: true },
  { fortify: 'adjacent' },
  { winPercent: 70, manualSetup: true, fortify: 'adjacent' },
];

/** The game for a given number: 2 to 6 players, each with every rule variant. */
export function gameNumber(n: number): GameState {
  return newGame(2 + (n % 5), n, VARIANTS[Math.floor(n / 5) % VARIANTS.length]);
}

/** Plays random legal moves to the end, calling `visit` on every position. */
export function playRandomly(
  start: GameState,
  // `events` says what led to the position. It is empty for the first one.
  visit: (state: GameState, events: GameEvent[]) => void,
): GameState {
  const random = { rng: start.rng ^ 0x5eed };
  let state = start;
  visit(state, []);
  for (let moves = 0; state.phase !== 'gameOver'; moves++) {
    if (state.round > MAX_ROUNDS || moves > MAX_MOVES)
      throw new Error('The game went on too long');
    const action = toAction(random, pick(random, legalActions(state)));
    const result = applyAction(state, action);
    state = result.state;
    visit(state, result.events);
  }
  return state;
}
