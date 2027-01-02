import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUICK_START, toSeats } from '../../src/app/seats';
import { readSave } from '../../src/app/save';
import { DEFAULT_SETTINGS, useSettings } from '../../src/app/settings';
import { isHandoff, isWatching, useGameStore } from '../../src/app/store';
import {
  applyAction,
  chooseAction,
  type Action,
  type GameState,
  type PlayerColor,
} from '../../src/core';
import type { Step } from '../../src/online/protocol';
import { changesBetween, viewFor } from '../../src/online/view';
import { giveCards, position } from '../helpers/game';
import { fakeStorage } from '../helpers/storage';

const store = () => useGameStore.getState();
const game = () => store().game!;

/** The server's copy of the game, which knows everything. */
let real: GameState;
let sent: Action[];
let left: number;
const me = (): PlayerColor => 'blue';

/** Starts an online game in an exact position, with you as player 0 and a bot as player 2. */
function connect(state: GameState): void {
  const colors = ['blue', 'green', 'sky'] as const;
  real = {
    ...state,
    players: state.players.map((player, index) => ({
      ...player,
      color: colors[index]!,
      name: ['Ana', 'Ben', 'Sky'][index]!,
      kind: index === 2 ? 'ai' : 'human',
      difficulty: index === 2 ? 'normal' : null,
    })),
  };
  sent = [];
  left = 0;
  store().showRemote(viewFor(real, me()), {
    me: me(),
    send: (action) => sent.push(action),
    leave: () => (left += 1),
  });
}

/** Makes a move on the server, and returns what it would send. */
function serverPlays(action: Action): Step {
  const { state, events } = applyAction(real, action);
  const changes = changesBetween(viewFor(real, me()), viewFor(state, me()));
  real = state;
  return { action, events, changes };
}

beforeEach(() => {
  fakeStorage();
  useGameStore.setState(useGameStore.getInitialState(), true);
  useSettings.setState(DEFAULT_SETTINGS);
});
afterEach(() => vi.unstubAllGlobals());

const placing = (currentPlayer = 0) =>
  position(
    3,
    { i01: [0, 3], i02: [1, 3], i05: [2, 9] },
    { phase: 'reinforce', armiesToPlace: 3, currentPlayer },
  );
const place = (player: number, territory: string, count: number): Action => ({
  type: 'place',
  player,
  territory,
  count,
});

describe('your turn in an online game', () => {
  it('sends a move to the server, and waits for the answer to show it', () => {
    connect(placing());
    expect(store().screen).toBe('game');
    expect(isWatching(store())).toBe(false);
    const before = game();
    store().tap('i01');
    expect(sent).toEqual([place(0, 'i01', 1)]);
    expect(game()).toBe(before);

    store().receive([serverPlays(sent[0]!)]);
    expect(game().territories.i01!.armies).toBe(4);
    expect(game()).toEqual(viewFor(real, me()));
    expect(store().log.at(-1)).toBe('Ana placed 1 army on Coldbarrow.');
  });

  it('asks to start the attack after the last army, like a game on one phone', () => {
    connect(placing());
    store().receive([serverPlays(place(0, 'i01', 2))]);
    expect(sent).toEqual([]);
    store().receive([serverPlays(place(0, 'i01', 1))]);
    expect(sent).toEqual([{ type: 'endPhase', player: 0 }]);
  });

  it('waits for you after the last army when Undo is on, or with cards to trade', () => {
    useSettings.setState({ undoPlacements: true });
    connect(placing());
    store().receive([serverPlays(place(0, 'i01', 3))]);
    expect(sent).toEqual([]);

    useSettings.setState({ undoPlacements: false });
    connect(giveCards(placing(), 0, ['i01', 'i04', 'i07']));
    store().receive([serverPlays(place(0, 'i01', 3))]);
    expect(sent).toEqual([]);
  });

  it('never asks who has the phone', () => {
    connect(placing());
    expect(isHandoff(store())).toBe(false);
  });
});

describe('watching the others', () => {
  it('leaves the controls alone while somebody else plays', () => {
    connect(placing(1));
    expect(isWatching(store())).toBe(true);
    store().tap('i02');
    store().act(place(1, 'i02', 1));
    expect(sent).toEqual([]);
    expect(store().selection.from).toBeNull();
  });

  it('shows their moves one by one, and lets the map follow', () => {
    connect(placing(1));
    store().receive([serverPlays(place(1, 'i02', 1)), serverPlays(place(1, 'i02', 2))]);
    expect(game().territories.i02!.armies).toBe(3);
    store().playStep();
    expect(game().territories.i02!.armies).toBe(4);
    expect(store().botMove?.places).toEqual(['i02']);
    store().playStep();
    expect(game()).toEqual(viewFor(real, me()));
    // Nothing left to show, so this does nothing.
    const before = game();
    store().playStep();
    expect(game()).toBe(before);
    // Moving on is up to Ben.
    expect(sent).toEqual([]);
  });

  /** A bot plays its whole turn on the server at once. */
  const botTurn = (): Step[] => {
    const steps: Step[] = [];
    while (real.phase !== 'gameOver' && real.currentPlayer === 2)
      steps.push(serverPlays(chooseAction(real)));
    return steps;
  };

  it('keeps your turn back until you have seen what came before it', () => {
    connect(placing(2));
    store().receive(botTurn());
    expect(real.currentPlayer).toBe(0);
    expect(isWatching(store())).toBe(true);
    while (store().queue.length > 0) {
      expect(isWatching(store())).toBe(true);
      store().playStep();
    }
    expect(isWatching(store())).toBe(false);
    expect(game()).toEqual(viewFor(real, me()));
  });

  it('can skip the rest of a bot’s turn', () => {
    connect(placing(2));
    store().receive(botTurn());
    store().skipBotTurn();
    expect(store().queue).toEqual([]);
    expect(isWatching(store())).toBe(false);
    expect(store()).toMatchObject({ battle: null, botMove: null });
  });

  it('ignores moves that arrive after leaving', () => {
    connect(placing(1));
    const step = serverPlays(place(1, 'i02', 1));
    store().show('menu');
    store().receive([step]);
    expect(store()).toMatchObject({ game: null, screen: 'menu' });
  });

  it('drops what was waiting when the whole game arrives again', () => {
    connect(placing(2));
    store().receive(botTurn());
    const now = real;
    connect(now);
    expect(store().queue).toEqual([]);
    expect(game().currentPlayer).toBe(0);
  });
});

describe('next to a game on this phone', () => {
  it('neither saves the online game nor touches the saved one', () => {
    store().startGame({ seats: toSeats(QUICK_START), seed: 1 });
    const saved = readSave();
    connect(placing());
    store().receive([serverPlays(place(0, 'i01', 1))]);
    expect(readSave()).toEqual(saved);

    // Leaving brings back the game on this phone, ready to resume.
    store().show('menu');
    expect(left).toBe(1);
    expect(store()).toMatchObject({ remote: null, queue: [], screen: 'menu' });
    expect(store()).toMatchObject(saved as object);
  });
});
