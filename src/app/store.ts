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
  legalActions,
  RuleError,
  STANDARD_MAP,
  type Action,
  type GameEvent,
  type GameState,
  type PlayerColor,
  type RuleSet,
  type Seat,
  type TerritoryId,
} from '../core';
import type { Step } from '../online/protocol';
import { applyChanges } from '../online/view';
import { battleFrom, type Battle } from './battle';
import { botMoveFrom, type BotMove } from './botMove';
import { describeEvents } from './describe';
import { haptic } from './haptic';
import { clearSave, readSave, writeSave } from './save';
import { useSettings } from './settings';
import { NOTHING, tapTerritory, type Selection } from './taps';

/** Which screen is showing. */
export type Screen =
  | 'menu'
  | 'newGame'
  | 'howToPlay'
  | 'settings'
  | 'game'
  // Playing with friends on their own phones.
  | 'online'
  | 'newOnlineGame'
  | 'lobby';

/**
 * An online game's connection to the server, as far as this store needs to know. There the
 * server applies the rules, so this store sends actions away and shows what comes back.
 */
export interface Remote {
  /** Which player you are. */
  me: PlayerColor;
  send: (action: Action) => void;
  /** Closes the connection. */
  leave: () => void;
}

export interface NewGame {
  seats: Seat[];
  /** Leave it out for the standard map. */
  mapId?: string;
  /** Rules to change from the standard ones. */
  rules?: Partial<RuleSet>;
  seed: number;
}

interface GameStore {
  screen: Screen;
  /** The game in progress. It stays here while another screen is showing. */
  game: GameState | null;
  /** When the last move was made, in milliseconds since 1970. */
  savedAt: number;
  /** Whether there is a save that this version of the app can't open. */
  saveProblem: boolean;
  /** The last person to say they have the phone, by index. Null if nobody has yet. */
  holder: number | null;
  selection: Selection;
  /** What has happened, newest last. */
  log: string[];
  /** The latest battle, for the map to replay. */
  battle: Battle | null;
  /** The bots' latest move, for a zoomed map to follow. Null once somebody else plays. */
  botMove: BotMove | null;
  /**
   * The latest tap, if it couldn't do anything. The map shows the territory's name until
   * something else happens. The id is different every time.
   */
  refusal: { id: number; territory: TerritoryId } | null;

  /** Null for a game on this phone. */
  remote: Remote | null;
  /** Moves in an online game that have arrived but haven't been shown yet, oldest first. */
  queue: Step[];

  show: (screen: Screen) => void;
  startGame: (options: NewGame) => void;
  /** Loads the saved game when the app opens, ready to resume. */
  restore: () => void;
  resume: () => void;
  /** The next person has the phone. */
  ready: () => void;

  /** Carries out one of the human player's actions. */
  act: (action: Action) => void;
  tap: (id: TerritoryId) => void;
  clearSelection: () => void;

  /** Plays the next action of the bot whose turn it is. */
  playBotMove: () => void;
  /** Plays the rest of this bot's turn at once, or of the game if no human is left. */
  skipBotTurn: () => void;

  /** Shows an online game as it is right now. */
  showRemote: (game: GameState, remote: Remote) => void;
  /** Takes in new moves of the online game. */
  receive: (steps: Step[]) => void;
  /** Shows the next move that is waiting in `queue`. */
  playStep: () => void;
}

const LOG_LENGTH = 30;

/**
 * A seed for a new game. This is the only place that uses real randomness, and everything
 * in the game follows from it.
 */
export const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

/** Whether the game is waiting for a bot. */
export function isBotTurn(game: GameState): boolean {
  return game.phase !== 'gameOver' && game.players[game.currentPlayer]?.kind === 'ai';
}

/** Whether there is nothing for you to do but watch: a bot plays, or a friend online. */
export function isWatching({
  game,
  remote,
  queue,
}: Pick<GameStore, 'game' | 'remote' | 'queue'>): boolean {
  if (!game || game.phase === 'gameOver') return false;
  if (!remote) return isBotTurn(game);
  // Even if it is your turn on the server, first see what the others did.
  return queue.length > 0 || game.players[game.currentPlayer]?.color !== remote.me;
}

/** Whether any human is still in the game. */
export function humanIsPlaying(game: GameState): boolean {
  return game.players.some((player) => player.kind === 'human' && player.alive);
}

/** Whether the phone has to be passed on before the current player can start. */
export function isHandoff({
  game,
  holder,
  remote,
}: Pick<GameStore, 'game' | 'holder' | 'remote'>): boolean {
  // Online, everyone has a phone of their own.
  if (remote) return false;
  // Setting up hands round the table one army at a time, and nobody has cards to hide.
  if (!game || game.phase === 'setup' || game.phase === 'gameOver') return false;
  const people = game.players.filter((player) => player.kind === 'human').length;
  return people > 1 && !isBotTurn(game) && holder !== game.currentPlayer;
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

type Progress = Pick<GameStore, 'game' | 'savedAt' | 'log' | 'selection' | 'battle'>;

/** Applies an action, and returns everything in the store that changes with it. */
function advance(
  game: GameState,
  { log, battle }: Pick<Progress, 'log' | 'battle'>,
  action: Action,
): Progress {
  const { state, events } = applyAction(game, action);
  return progress(game, state, events, action, { log, battle });
}

/** What changes in the store when an action turns `before` into `after`. */
function progress(
  before: GameState,
  after: GameState,
  events: GameEvent[],
  action: Action,
  { log, battle }: Pick<Progress, 'log' | 'battle'>,
): Progress {
  return {
    game: after,
    savedAt: Date.now(),
    log: [...log, ...describeEvents(before, events)].slice(-LOG_LENGTH),
    selection: selectAfter(before, after, action),
    // Between battles, keep the last one, so that its animation can finish.
    battle: battleFrom(before, events) ?? battle,
  };
}

/**
 * Whether every army is placed and all that is left is to attack. While there are cards to
 * trade that is up to the player, because it is too late for that once the attack starts.
 */
function isDonePlacing(game: GameState): boolean {
  if (game.phase !== 'reinforce' && game.phase !== 'spoils') return false;
  const moves = legalActions(game).map((move) => move.type);
  return moves.includes('endPhase') && !moves.includes('trade');
}

/** Nothing picked, and no battle, bot's move or refused tap to show. */
const EMPTY_MAP = { selection: NOTHING, battle: null, botMove: null, refusal: null };

/** The store before any game has started. */
const EMPTY = {
  ...EMPTY_MAP,
  game: null,
  savedAt: 0,
  saveProblem: false,
  holder: null,
  log: [],
  remote: null,
  queue: [],
};

// create() makes the store. `set` changes some of its fields and `get` reads them.
export const useGameStore = create<GameStore>()((set, get) => ({
  ...EMPTY,
  screen: 'menu',

  show: (screen) => {
    const { game, remote, restore } = get();
    // A finished game has nothing left to resume.
    if (remote || game?.phase === 'gameOver') set(EMPTY);
    if (remote) {
      remote.leave();
      // The game on this phone made way for the online one, and comes back now.
      restore();
    }
    set({ screen });
  },

  startGame: (options) => {
    const game = createGame({ mapId: STANDARD_MAP, ...options });
    set({ ...EMPTY, screen: 'game', game, savedAt: Date.now() });
  },

  restore: () => {
    const save = readSave();
    if (save === 'unreadable') set({ saveProblem: true });
    else if (save) set(save);
  },

  // Whoever resumes may not be the person who was playing, so ask again.
  resume: () => set({ ...EMPTY_MAP, screen: 'game', holder: null }),

  ready: () => set({ holder: get().game?.currentPlayer ?? null }),

  act: (action) => {
    const { game, remote } = get();
    if (!game || isWatching(get()) || isHandoff(get())) return;
    if (remote) {
      remote.send(action);
      return;
    }
    try {
      let next = advance(game, get(), action);
      // Go straight on to the attack, unless the player wants the chance to undo.
      const { undoPlacements } = useSettings.getState();
      if (!undoPlacements && next.game && isDonePlacing(next.game)) {
        const { currentPlayer: player } = next.game;
        next = advance(next.game, next, { type: 'endPhase', player });
      }
      set({ ...next, botMove: null, refusal: null });
      haptic(next.game?.phase === 'occupy' ? 'conquered' : 'tap');
    } catch (error) {
      // A tap can arrive just after the position has changed. The engine refuses the
      // move, and nothing happens. Any other error is a bug, so let it through.
      if (!(error instanceof RuleError)) throw error;
    }
  },

  tap: (id) => {
    const { game, selection, refusal, act } = get();
    if (!game || isWatching(get()) || isHandoff(get())) return;
    const result = tapTerritory(game, selection, id);
    set({
      selection: result.selection,
      refusal: result.refused ? { id: (refusal?.id ?? 0) + 1, territory: id } : null,
    });
    if (result.refused) haptic('refused');
    if (result.action) act(result.action);
  },

  clearSelection: () => set({ selection: NOTHING, refusal: null }),

  playBotMove: () => {
    const { game } = get();
    if (!game || !isBotTurn(game)) return;
    const action = chooseAction(game);
    // Some actions change nothing on the map, so then keep looking at the last one.
    const botMove = botMoveFrom(game, action) ?? get().botMove;
    set({ ...advance(game, get(), action), botMove });
  },

  skipBotTurn: () => {
    const { game, remote } = get();
    if (!game || !isBotTurn(game)) return;
    if (remote) {
      const bot = game.currentPlayer;
      while (get().queue.length > 0) {
        get().playStep();
        const { game: now } = get();
        if (now && humanIsPlaying(now) && now.currentPlayer !== bot) break;
      }
      set({ battle: null, botMove: null });
      return;
    }
    // Works on a local copy, so that the screen is redrawn once and not for every move.
    const bot = game.currentPlayer;
    let next: Progress = get();
    while (
      next.game &&
      isBotTurn(next.game) &&
      (next.game.currentPlayer === bot || !humanIsPlaying(next.game))
    ) {
      next = advance(next.game, next, chooseAction(next.game));
    }
    // There is no time to watch the moves, so leave them out.
    set({ ...next, battle: null, botMove: null });
  },

  showRemote: (game, remote) => set({ ...EMPTY, screen: 'game', game, remote }),

  receive: (steps) => {
    set({ queue: [...get().queue, ...steps] });
    // Your own moves show at once. The Game component sets the pace for the others.
    for (;;) {
      const { game, remote, queue } = get();
      const [next] = queue;
      if (!next || !game || !remote) return;
      if (game.players[next.action.player]?.color !== remote.me) return;
      get().playStep();
    }
  },

  playStep: () => {
    const { game, remote, queue, log, battle, botMove } = get();
    const [step, ...rest] = queue;
    if (!game || !remote || !step) return;
    const { action, events, changes } = step;
    const after = applyChanges(game, changes);
    const isMine = game.players[action.player]?.color === remote.me;
    set({
      ...progress(game, after, events, action, { log, battle }),
      queue: rest,
      botMove: isMine ? null : (botMoveFrom(game, action) ?? botMove),
      refusal: null,
    });
    if (!isMine) return;
    haptic(after.phase === 'occupy' ? 'conquered' : 'tap');
    const { undoPlacements } = useSettings.getState();
    if (!undoPlacements && isDonePlacing(after)) {
      remote.send({ type: 'endPhase', player: action.player });
    }
  },
}));

// Autosave: runs after every change to the store, wherever it came from. The server keeps
// the online games.
useGameStore.subscribe(({ game, savedAt, log, remote }, before) => {
  if (!game || game === before.game || remote) return;
  if (game.phase === 'gameOver') clearSave();
  else writeSave({ savedAt, game, log });
});
