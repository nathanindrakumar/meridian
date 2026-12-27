/**
 * The game store: the one place that holds the game being played.
 *
 * Components read from it with useGameStore, and React redraws them when the part they
 * read changes. They never change the game themselves. They call the functions here,
 * which send Actions to the rules engine.
 */
import { create } from 'zustand';
import {
  applyAction,
  chooseAction,
  createGame,
  RuleError,
  type Action,
  type Difficulty,
  type GameState,
  type PlayerColor,
  type Seat,
  type TerritoryId,
} from '../core';
import { describeEvents } from './describe';
import { NOTHING, tapTerritory, type Selection } from './taps';

export interface NewGame {
  /** How many bots to play against, from 1 to 5. */
  opponents: number;
  difficulty: Exclude<Difficulty, 'hard'>;
  seed: number;
}

interface GameStore {
  /** Null while the menu is showing. */
  game: GameState | null;
  selection: Selection;
  /** What has happened, newest last. */
  log: string[];

  startGame: (options: NewGame) => void;
  quit: () => void;

  /** Carries out one of the human player's actions. */
  act: (action: Action) => void;
  tap: (id: TerritoryId) => void;
  clearSelection: () => void;

  /** Plays the next action of the bot whose turn it is. */
  playBotMove: () => void;
  /** Plays the rest of this bot's turn at once, or of the game if no human is left. */
  skipBotTurn: () => void;
}

const BOT_COLORS: PlayerColor[] = ['vermillion', 'green', 'orange', 'purple', 'sky'];
const LOG_LENGTH = 30;

/** Whether the game is waiting for a bot. */
export function isBotTurn(game: GameState): boolean {
  return game.phase !== 'gameOver' && game.players[game.currentPlayer]?.kind === 'ai';
}

/** Whether any human is still in the game. */
export function humanIsPlaying(game: GameState): boolean {
  return game.players.some((player) => player.kind === 'human' && player.alive);
}

function makeSeats({ opponents, difficulty }: NewGame): Seat[] {
  const human: Seat = { name: 'You', color: 'blue', kind: 'human', difficulty: null };
  const bots = BOT_COLORS.slice(0, opponents).map((color): Seat => ({
    name: color.charAt(0).toUpperCase() + color.slice(1),
    color,
    kind: 'ai',
    difficulty,
  }));
  return [human, ...bots];
}

/** What should be selected after an action, so that the next tap is the obvious one. */
function selectAfter(before: GameState, after: GameState, action: Action): Selection {
  if (after.phase === 'gameOver' || after.currentPlayer !== before.currentPlayer) {
    return NOTHING;
  }
  const canAttackFrom = (id: TerritoryId) =>
    after.phase === 'attack' && (after.territories[id]?.armies ?? 0) > 1;

  switch (action.type) {
    case 'place':
      return { from: action.territory, to: null };
    case 'attack':
    case 'blitz': {
      const { from, to } = action;
      if (after.phase === 'occupy') return { from, to };
      // Carry on from the conquered territory, or keep going at the same target.
      const conquered = after.territories[to]?.owner === after.currentPlayer;
      if (conquered) return canAttackFrom(to) ? { from: to, to: null } : NOTHING;
      return canAttackFrom(from) ? { from, to } : NOTHING;
    }
    case 'occupy': {
      const to = before.conquest?.to;
      return to && canAttackFrom(to) ? { from: to, to: null } : NOTHING;
    }
    default:
      return NOTHING;
  }
}

/** Applies an action, and returns everything in the store that changes with it. */
function advance(
  game: GameState,
  log: string[],
  action: Action,
): Pick<GameStore, 'game' | 'log' | 'selection'> {
  const { state, events } = applyAction(game, action);
  return {
    game: state,
    log: [...log, ...describeEvents(game, events)].slice(-LOG_LENGTH),
    selection: selectAfter(game, state, action),
  };
}

// create() makes the store. `set` changes some of its fields and `get` reads them.
export const useGameStore = create<GameStore>()((set, get) => ({
  game: null,
  selection: NOTHING,
  log: [],

  startGame: (options) => {
    const { seed } = options;
    const game = createGame({ mapId: 'meridian-world', seats: makeSeats(options), seed });
    set({ game, selection: NOTHING, log: [] });
  },

  quit: () => set({ game: null, selection: NOTHING, log: [] }),

  act: (action) => {
    const { game, log } = get();
    if (!game || isBotTurn(game)) return;
    try {
      set(advance(game, log, action));
    } catch (error) {
      // A tap can arrive just after the position has changed. The engine refuses the
      // move, and nothing happens. Any other error is a bug, so let it through.
      if (!(error instanceof RuleError)) throw error;
    }
  },

  tap: (id) => {
    const { game, selection, act } = get();
    if (!game || isBotTurn(game)) return;
    const result = tapTerritory(game, selection, id);
    set({ selection: result.selection });
    if (result.action) act(result.action);
  },

  clearSelection: () => set({ selection: NOTHING }),

  playBotMove: () => {
    const { game, log } = get();
    if (!game || !isBotTurn(game)) return;
    set(advance(game, log, chooseAction(game)));
  },

  skipBotTurn: () => {
    const { game } = get();
    if (!game || !isBotTurn(game)) return;
    // Works on a local copy, so that the screen is redrawn once and not for every move.
    const bot = game.currentPlayer;
    let next = { game: game as GameState | null, log: get().log, selection: NOTHING };
    while (
      next.game &&
      isBotTurn(next.game) &&
      (next.game.currentPlayer === bot || !humanIsPlaying(next.game))
    ) {
      next = advance(next.game, next.log, chooseAction(next.game));
    }
    set(next);
  },
}));
