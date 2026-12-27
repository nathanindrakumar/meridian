/** Shared helpers for building games and positions in tests. */
import {
  applyAction,
  createGame,
  type Action,
  type Card,
  type GameEvent,
  type GameState,
  type LegalAction,
  type RuleSet,
  type Seat,
} from '../../src/core';
import { nextInt, rollDie, type RngHolder } from '../../src/core/rng';

const COLORS = ['blue', 'vermillion', 'green', 'orange', 'purple', 'sky'] as const;

/** Makes `count` human seats, named P1, P2 and so on. */
export function seats(count: number): Seat[] {
  return COLORS.slice(0, count).map((color, index) => ({
    name: `P${index + 1}`,
    color,
    kind: 'human',
    difficulty: null,
  }));
}

export function newGame(
  players: number,
  seed = 1,
  rules: Partial<RuleSet> = {},
): GameState {
  return createGame({ mapId: 'islet', seats: seats(players), seed, rules });
}

/** What each territory holds, written as [owner, armies]. */
type Board = Record<string, [owner: number, armies: number]>;

/**
 * Builds an exact position on Islet. Player 0 is to move, in the attack phase, with no
 * cards. Territories not listed in `board` go to the last player with 1 army each.
 */
export function position(
  players: number,
  board: Board,
  changes: Partial<GameState> = {},
): GameState {
  const state = newGame(players);
  for (const [id, territory] of Object.entries(state.territories)) {
    const [owner, armies] = board[id] ?? [state.players.length - 1, 1];
    territory.owner = owner;
    territory.armies = armies;
  }
  return { ...state, phase: 'attack', armiesToPlace: 0, ...changes };
}

/** Moves cards out of the deck into a player's hand, by card id. */
export function giveCards(state: GameState, player: number, ids: string[]): GameState {
  const taken = ids.map((id) => {
    const card = state.deck.find((candidate) => candidate.id === id);
    if (!card) throw new Error(`${id} is not in the deck`);
    return card;
  });
  return {
    ...state,
    deck: state.deck.filter((card) => !taken.includes(card)),
    players: state.players.map((entry, index) =>
      index === player ? { ...entry, cards: [...entry.cards, ...taken] } : entry,
    ),
  };
}

/** Finds a generator position whose next die rolls are exactly `dice`, in order. */
export function rngForDice(...dice: number[]): number {
  for (let start = 0; start < 1_000_000; start++) {
    const holder = { rng: start };
    if (dice.every((die) => rollDie(holder) === die)) return start;
  }
  throw new Error(`No generator position found for ${dice.join(', ')}`);
}

/** Makes an object and everything inside it read-only, so any change to it throws. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Applies several actions in a row. Returns the last state and all the events. */
export function play(
  state: GameState,
  ...actions: Action[]
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  let current = state;
  for (const action of actions) {
    const result = applyAction(current, action);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}

/** Picks one item from a list, using the test's own generator and not the game's. */
export function pick<T>(random: RngHolder, items: readonly T[]): T {
  const item = items[nextInt(random, items.length)];
  if (item === undefined) throw new Error('Nothing to pick from');
  return item;
}

/** Turns a listed move into an action, choosing any army count from its range. */
export function toAction(random: RngHolder, move: LegalAction): Action {
  if (!('minCount' in move)) return move;
  const { minCount, maxCount, ...rest } = move;
  return { ...rest, count: minCount + nextInt(random, maxCount - minCount + 1) };
}

/** Whether `action` is one of the listed moves. */
export function isListed(moves: LegalAction[], action: Action): boolean {
  return moves.some((move) => {
    if ('minCount' in move) {
      const { minCount, maxCount, ...rest } = move;
      if (!('count' in action)) return false;
      const { count, ...actionRest } = action;
      return (
        same(rest, actionRest) &&
        Number.isInteger(count) &&
        count >= minCount &&
        count <= maxCount
      );
    }
    if (move.type === 'trade' && action.type === 'trade') {
      return (
        move.player === action.player &&
        same([...move.cards].sort(), [...action.cards].sort())
      );
    }
    return same(move, action);
  });
}

/** Compares two plain values, ignoring the order of object keys. */
function same(a: object, b: object): boolean {
  const sorted = (value: object) =>
    JSON.stringify(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)));
  return sorted(a) === sorted(b);
}

/** Every card in the game, wherever it is. */
export function allCards(state: GameState): Card[] {
  return [
    ...state.deck,
    ...state.discard,
    ...state.players.flatMap((player) => player.cards),
  ];
}
