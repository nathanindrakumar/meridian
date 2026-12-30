import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSeat, QUICK_START, toSeats } from '../../src/app/seats';
import { readSave } from '../../src/app/save';
import { DEFAULT_SETTINGS, useSettings } from '../../src/app/settings';
import { isBotTurn, isHandoff, useGameStore } from '../../src/app/store';
import { chooseAction, getMap, MAPS, type GameState } from '../../src/core';
import { giveCards, position } from '../helpers/game';
import { fakeStorage } from '../helpers/storage';

const store = () => useGameStore.getState();
const game = () => store().game!;

/** Puts a hand-made position into the store, where only `humans` are people. */
function load(state: GameState, humans = [0]): void {
  state.players = state.players.map((player, index) => ({
    ...player,
    name: humans.length === 1 && index === 0 ? 'You' : player.name,
    kind: humans.includes(index) ? 'human' : 'ai',
    difficulty: humans.includes(index) ? null : 'normal',
  }));
  store().startGame({ seats: toSeats(QUICK_START), seed: 1 });
  useGameStore.setState({ game: state });
}

let items: Map<string, string>;
beforeEach(() => {
  items = fakeStorage();
  useGameStore.setState(useGameStore.getInitialState(), true);
  useSettings.setState(DEFAULT_SETTINGS);
});
afterEach(() => vi.unstubAllGlobals());

it('starts a game with the chosen seats and rules', () => {
  expect(store()).toMatchObject({ game: null, screen: 'menu' });
  const seats = toSeats(addSeat(QUICK_START));
  store().startGame({ seats, rules: { winPercent: 70 }, seed: 9 });
  expect(store().screen).toBe('game');
  expect(game().mapId).toBe('meridian-world');
  expect(game().players).toHaveLength(5);
  expect(game().rules.winPercent).toBe(70);
  const human = game().players.filter((player) => player.kind === 'human');
  expect(human).toMatchObject([{ name: 'You', color: 'blue' }]);
});

it.each(MAPS.map((map) => map.id))('plays, saves and resumes a game on %s', (mapId) => {
  store().startGame({ seats: toSeats(QUICK_START), mapId, seed: 3 });
  expect(game().mapId).toBe(mapId);
  expect(Object.keys(game().territories)).toHaveLength(getMap(mapId).territories.length);
  for (let move = 0; move < 30 && isBotTurn(game()); move++) store().playBotMove();
  const before = game();

  useGameStore.setState(useGameStore.getInitialState(), true);
  store().restore();
  expect(game()).toEqual(before);
});

describe('saving', () => {
  const placing = () =>
    position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 });

  it('saves after every action, by people and by bots', () => {
    store().startGame({ seats: toSeats(QUICK_START), seed: 2 });
    for (let move = 0; move < 30 && isBotTurn(game()); move++) store().playBotMove();
    expect(readSave()).toMatchObject({ game: game(), log: store().log });
    load(placing());
    store().tap('i01');
    expect(game().armiesToPlace).toBe(2);
    expect(readSave()).toMatchObject({ game: game(), log: store().log });
  });

  it('picks up in the same place after the app is closed', () => {
    load(position(3, { i01: [0, 30], i02: [1, 30], i05: [1, 1] }));
    store().act({ type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 3 });
    const { game: before, log, savedAt } = store();

    useGameStore.setState(useGameStore.getInitialState(), true);
    items = fakeStorage(new Map(items));
    store().restore();
    expect(store()).toMatchObject({ game: before, log, savedAt, screen: 'menu' });
    store().resume();
    expect(store().screen).toBe('game');
    expect(game()).toEqual(before);
  });

  it('keeps the game when you leave for the menu', () => {
    load(placing());
    const before = game();
    store().show('menu');
    expect(store().screen).toBe('menu');
    store().resume();
    expect(game()).toBe(before);
  });

  it('forgets a game that is over', () => {
    load(position(3, { i05: [1, 9] }, { phase: 'attack', currentPlayer: 1 }));
    game().players[0]!.alive = false;
    store().skipBotTurn();
    expect(game().phase).toBe('gameOver');
    expect(readSave()).toBeNull();
    store().show('menu');
    expect(store().game).toBeNull();
  });

  it('says so when a save can’t be opened, and keeps it until a new game starts', () => {
    load(placing());
    store().tap('i01');
    const [key] = items.keys();
    useGameStore.setState(useGameStore.getInitialState(), true);
    items.set(key!, 'nonsense');
    store().restore();
    expect(store()).toMatchObject({ game: null, saveProblem: true });
    expect(items.get(key!)).toBe('nonsense');
    store().startGame({ seats: toSeats(QUICK_START), seed: 1 });
    expect(store().saveProblem).toBe(false);
    expect(readSave()).toMatchObject({ game: game() });
  });
});

describe('passing the phone', () => {
  const endTurn = () => {
    const player = game().currentPlayer;
    store().act({ type: 'endPhase', player });
    store().act({ type: 'endPhase', player });
  };
  const handoff = () => isHandoff(store());

  it('waits for the next person, who has to say they are ready', () => {
    load(position(3, { i01: [0, 3], i02: [1, 3] }), [0, 1]);
    expect(handoff()).toBe(true);
    store().ready();
    expect(handoff()).toBe(false);
    endTurn();
    expect(game().currentPlayer).toBe(1);
    expect(handoff()).toBe(true);

    // Until then, a stray tap does nothing.
    const before = game();
    store().tap('i02');
    store().act({ type: 'place', player: 1, territory: 'i02', count: 1 });
    expect(game()).toBe(before);
    store().ready();
    store().tap('i02');
    expect(game().territories.i02!.armies).toBe(4);
  });

  it('is not needed when only bots played in between', () => {
    load(position(3, { i01: [0, 90], i02: [1, 3] }), [0, 1]);
    store().ready();
    game().players[1]!.alive = false;
    endTurn();
    expect(isBotTurn(game())).toBe(true);
    expect(handoff()).toBe(false);
    store().skipBotTurn();
    expect(game().currentPlayer).toBe(0);
    expect(handoff()).toBe(false);
  });

  it('is never needed with one person, while setting up, or once the game is over', () => {
    load(position(3, { i01: [0, 3] }));
    expect(handoff()).toBe(false);
    load(position(3, { i01: [0, 3] }, { phase: 'setup', armiesToPlace: 1 }), [0, 1]);
    expect(handoff()).toBe(false);
    load(position(3, { i01: [0, 3] }, { phase: 'gameOver', winner: 0 }), [0, 1]);
    expect(handoff()).toBe(false);
  });

  it('is needed again after resuming, because anyone may have picked up the phone', () => {
    load(position(3, { i01: [0, 3] }), [0, 1]);
    store().ready();
    store().show('menu');
    store().resume();
    expect(handoff()).toBe(true);
  });
});

describe('your turn', () => {
  it('places an army with one tap, and logs it', () => {
    load(position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }));
    store().tap('i01');
    expect(game().territories.i01!.armies).toBe(2);
    expect(store().log.at(-1)).toBe('You placed 1 army on Coldbarrow.');
  });

  it('keeps the attack selected after a roll that settles nothing', () => {
    load(position(3, { i01: [0, 30], i02: [1, 30], i05: [1, 1] }));
    store().tap('i01');
    store().tap('i02');
    store().act({ type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 3 });
    expect(store().selection).toEqual({ from: 'i01', to: 'i02' });
  });

  it('selects the new territory after moving in, ready to attack again', () => {
    const conquest = { from: 'i01', to: 'i02', moved: 3 };
    load(position(3, { i01: [0, 4], i02: [0, 3] }, { phase: 'occupy', conquest }));
    store().act({ type: 'occupy', player: 0, count: 6 });
    expect(store().selection).toEqual({ from: 'i02', to: null });
  });

  it('clears the choice when the phase changes, and on a tap in the sea', () => {
    load(position(3, { i01: [0, 4] }));
    store().tap('i01');
    store().clearSelection();
    expect(store().selection.from).toBeNull();
    store().tap('i01');
    store().act({ type: 'endPhase', player: 0 });
    expect(store().selection.from).toBeNull();
  });

  it('can go back to attacking after ending the phase by mistake', () => {
    load(position(3, { i01: [0, 4], i03: [0, 1] }));
    const before = game();
    store().act({ type: 'endPhase', player: 0 });
    store().tap('i01');
    store().act({ type: 'returnToAttack', player: 0 });
    expect(game()).toEqual(before);
    expect(store().selection).toEqual({ from: null, to: null });
    expect(readSave()).toMatchObject({ game: { phase: 'attack' } });
  });

  it('clears the choice when the attacking territory is down to 1 army', () => {
    load(position(3, { i01: [0, 2], i02: [1, 30], i05: [1, 1] }));
    store().tap('i01');
    store().tap('i02');
    store().act({ type: 'blitz', player: 0, from: 'i01', to: 'i02' });
    expect(game().territories.i01!.armies).toBe(1);
    expect(store().selection.from).toBeNull();
  });

  it('clears the choice when placing an army passes the turn on, in manual setup', () => {
    const state = position(3, { i01: [0, 1] }, { phase: 'setup', armiesToPlace: 1 });
    for (const player of state.players) player.setupArmies = 2;
    load(state);
    store().tap('i01');
    expect(game().currentPlayer).toBe(1);
    expect(store().selection.from).toBeNull();
  });

  it('ignores a move the rules forbid, such as a double tap that comes too late', () => {
    load(position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 0 }));
    const before = game();
    store().act({ type: 'place', player: 0, territory: 'i01', count: 1 });
    expect(game()).toBe(before);
  });
});

describe('placing the last army', () => {
  const placing = (more: Partial<GameState> = {}) =>
    position(
      3,
      { i01: [0, 1], i02: [1, 1] },
      { phase: 'reinforce', armiesToPlace: 3, ...more },
    );
  const placeAll = () => {
    const count = game().armiesToPlace;
    store().act({ type: 'place', player: 0, territory: 'i01', count });
  };

  it('starts the attack straight away', () => {
    load(placing());
    store().tap('i01');
    store().tap('i01');
    expect(game()).toMatchObject({ phase: 'reinforce', armiesToPlace: 1 });
    store().tap('i01');
    expect(game().phase).toBe('attack');
    expect(game().territories.i01!.armies).toBe(4);
    expect(store().log.at(-1)).toBe('You placed 1 army on Coldbarrow.');
    expect(readSave()).toMatchObject({ game: { phase: 'attack' } });
  });

  it('makes one tap too many harmless, because it only picks an attacker', () => {
    load(placing());
    placeAll();
    expect(store().selection).toEqual({ from: null, to: null });
    store().tap('i01');
    expect(game().phase).toBe('attack');
    expect(store().selection).toEqual({ from: 'i01', to: null });
  });

  it('waits while there are cards to trade, and goes on after the trade', () => {
    // Three suns, so trading them is possible but not compulsory.
    const cards = ['i01', 'i04', 'i07'];
    load(giveCards(placing(), 0, cards));
    placeAll();
    expect(game()).toMatchObject({ phase: 'reinforce', armiesToPlace: 0 });
    store().act({ type: 'trade', player: 0, cards });
    expect(game()).toMatchObject({ phase: 'reinforce', armiesToPlace: 4 });
    placeAll();
    expect(game().phase).toBe('attack');
  });

  it('lets you keep the cards and attack', () => {
    load(giveCards(placing(), 0, ['i01', 'i04', 'i07']));
    placeAll();
    store().act({ type: 'endPhase', player: 0 });
    expect(game().phase).toBe('attack');
  });

  it('goes on with cards that don’t make a set', () => {
    load(giveCards(placing(), 0, ['i01', 'i02', 'i04']));
    placeAll();
    expect(game().phase).toBe('attack');
  });

  it('goes back to the attack after placing armies for captured cards', () => {
    load(placing({ phase: 'spoils' }));
    placeAll();
    expect(game().phase).toBe('attack');
  });

  it('waits for you when Undo is on in Settings', () => {
    useSettings.getState().change({ undoPlacements: true });
    load(placing());
    placeAll();
    expect(game()).toMatchObject({ phase: 'reinforce', armiesToPlace: 0 });
    store().act({ type: 'undoPlacement', player: 0 });
    expect(game()).toMatchObject({ phase: 'reinforce', armiesToPlace: 3 });
    expect(game().territories.i01!.armies).toBe(1);
    placeAll();
    store().act({ type: 'endPhase', player: 0 });
    expect(game().phase).toBe('attack');
  });
});

describe('bot turns', () => {
  const botToMove = () =>
    position(
      3,
      { i01: [0, 3], i05: [1, 9] },
      { phase: 'reinforce', armiesToPlace: 3, currentPlayer: 1 },
    );

  it('plays one action at a time, the one the bot chooses', () => {
    load(botToMove());
    expect(isBotTurn(game())).toBe(true);
    const action = chooseAction(game());
    if (action.type !== 'place') throw new Error('Expected to place armies');
    store().playBotMove();
    expect(game().armiesToPlace).toBe(3 - action.count);
  });

  it('ignores taps and moves from you', () => {
    load(botToMove());
    const before = game();
    store().tap('i05');
    store().act({ type: 'place', player: 1, territory: 'i05', count: 1 });
    expect(game()).toBe(before);
    expect(store().selection.from).toBeNull();
  });

  it('can skip to the end of this bot’s turn', () => {
    load(botToMove());
    store().skipBotTurn();
    expect(game().currentPlayer).toBe(2);
  });

  it('does nothing when it is your turn', () => {
    load(position(3, { i01: [0, 5] }));
    const before = game();
    store().playBotMove();
    store().skipBotTurn();
    expect(game()).toBe(before);
  });

  it('skips to the end of the game once you are out', () => {
    load(position(3, { i05: [1, 9] }, { phase: 'attack', currentPlayer: 1 }));
    game().players[0]!.alive = false;
    store().skipBotTurn();
    expect(game().phase).toBe('gameOver');
  });
});

describe('the bot move for the map to follow', () => {
  const attacking = (more: Partial<GameState> = {}) =>
    position(
      3,
      { i01: [0, 1], i05: [1, 20] },
      { phase: 'attack', currentPlayer: 1, ...more },
    );

  it('says where each move happened', () => {
    load(attacking({ phase: 'reinforce', armiesToPlace: 3 }));
    expect(store().botMove).toBeNull();
    const seen = new Set<string>();
    let last = store().botMove;
    for (let move = 0; move < 40 && game().currentPlayer === 1; move++) {
      const before = game();
      const action = chooseAction(before);
      store().playBotMove();
      const { botMove } = store();
      if (action.type === 'place') expect(botMove?.places).toEqual([action.territory]);
      if (action.type === 'blitz' || action.type === 'fortify')
        expect(botMove?.places).toEqual([action.from, action.to]);
      if (action.type === 'occupy')
        expect(botMove?.places).toEqual([before.conquest?.from, before.conquest?.to]);
      // Nothing happens on the map, so carry on looking at the last move.
      if (action.type === 'endPhase') expect(botMove).toBe(last);
      else expect(botMove?.id).not.toBe(last?.id);
      seen.add(action.type);
      last = botMove;
    }
    expect([...seen]).toEqual(expect.arrayContaining(['place', 'blitz', 'occupy']));
  });

  it('tells one turn from the next', () => {
    store().startGame({ seats: toSeats(QUICK_START), seed: 1 });
    const turns = new Map<string, number>();
    for (let move = 0; move < 100 && isBotTurn(game()); move++) {
      const player = game().currentPlayer;
      store().playBotMove();
      const { botMove } = store();
      if (botMove && game().currentPlayer === player) turns.set(botMove.turn, player);
    }
    expect(new Set(turns.values()).size).toBe(turns.size);
  });

  it('is forgotten after a skip, and once you play', () => {
    load(attacking());
    store().playBotMove();
    expect(store().botMove).not.toBeNull();
    store().skipBotTurn();
    expect(store().botMove).toBeNull();

    load(position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }));
    const botMove = { id: 1, turn: '1', places: ['i05'] };
    useGameStore.setState({ botMove });
    store().tap('i01');
    expect(store().botMove).toBeNull();
  });

  it('leaves out manual setup, where bots take turns too quickly', () => {
    store().startGame({
      seats: toSeats(QUICK_START),
      rules: { manualSetup: true },
      seed: 4,
    });
    for (let move = 0; move < 20; move++) {
      if (isBotTurn(game())) store().playBotMove();
      else {
        const [mine] = Object.entries(game().territories).find(
          ([, it]) => it.owner === 0,
        )!;
        store().act({ type: 'place', player: 0, territory: mine, count: 1 });
      }
      expect(game().phase).toBe('setup');
      expect(store().botMove).toBeNull();
    }
  });
});

it('plays whole games through the store', () => {
  // The human seat borrows a bot's judgement, but sends its moves like the screen does.
  for (let seed = 0; seed < 20; seed++) {
    store().startGame({ seats: toSeats(QUICK_START), seed });
    while (game().phase !== 'gameOver') {
      if (isBotTurn(game())) {
        store().playBotMove();
        continue;
      }
      const advised: GameState = {
        ...game(),
        players: game().players.map((p) => ({ ...p, difficulty: 'normal' })),
      };
      store().act(chooseAction(advised));
    }
    expect(store().log.at(-1)).toMatch(/won the game/);
  }
});

describe('what the map animates', () => {
  const attack = { type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 3 } as const;
  const duel = () => position(3, { i01: [0, 30], i02: [1, 30], i05: [1, 1] });

  it('keeps the latest battle, and gives each one a new id', () => {
    load(duel());
    expect(store().battle).toBeNull();
    store().act(attack);
    const first = store().battle!;
    expect(first.rolls).toHaveLength(1);
    store().act(attack);
    expect(store().battle!.id).not.toBe(first.id);
    // Other actions leave it alone, so that its animation can finish.
    const second = store().battle;
    store().act({ type: 'endPhase', player: 0 });
    expect(store().battle).toBe(second);
  });

  it('shows no battle after skipping a turn', () => {
    load(duel());
    store().act(attack);
    store().act({ type: 'endPhase', player: 0 });
    store().act({ type: 'endPhase', player: 0 });
    store().skipBotTurn();
    expect(store().battle).toBeNull();
  });

  it('remembers a refused tap, and gives each one a new id', () => {
    load(duel());
    store().tap('i01');
    expect(store().refusal).toBeNull();
    store().clearSelection();
    store().tap('i05');
    const first = store().refusal!;
    expect(first.territory).toBe('i05');
    store().tap('i05');
    expect(store().refusal!.id).not.toBe(first.id);
    store().tap('i01');
    expect(store().refusal).toBeNull();
  });

  // The map shows the name of the territory until then.
  it('forgets a refused tap on a tap in the sea, and when the game moves on', () => {
    load(position(3, { i01: [0, 4] }));
    store().tap('i05');
    expect(store().refusal).not.toBeNull();
    store().clearSelection();
    expect(store().refusal).toBeNull();

    store().tap('i05');
    store().act({ type: 'endPhase', player: 0 });
    expect(store().refusal).toBeNull();

    store().tap('i05');
    store().show('menu');
    store().resume();
    expect(store().refusal).toBeNull();
  });
});
