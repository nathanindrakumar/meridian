import { beforeEach, describe, expect, it } from 'vitest';
import { isBotTurn, useGameStore } from '../../src/app/store';
import { chooseAction, type GameState } from '../../src/core';
import { position } from '../helpers/game';

const store = () => useGameStore.getState();
const game = () => store().game!;

/** Puts a hand-made position into the store. Player 0 is human and the others are bots. */
function load(state: GameState): void {
  state.players = state.players.map((player, index) => ({
    ...player,
    name: index === 0 ? 'You' : player.name,
    kind: index === 0 ? 'human' : 'ai',
    difficulty: index === 0 ? null : 'normal',
  }));
  store().startGame({ opponents: 2, difficulty: 'normal', seed: 1 });
  useGameStore.setState({ game: state });
}

beforeEach(() => store().quit());

it('starts a game of one human against bots', () => {
  expect(store().game).toBeNull();
  store().startGame({ opponents: 3, difficulty: 'easy', seed: 9 });
  expect(game().mapId).toBe('meridian-world');
  expect(game().players).toHaveLength(4);
  const human = game().players.filter((player) => player.kind === 'human');
  expect(human).toMatchObject([{ name: 'You', color: 'blue' }]);
  expect(game().players.filter((player) => player.difficulty === 'easy')).toHaveLength(3);
  store().quit();
  expect(store().game).toBeNull();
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

it('plays whole games through the store', () => {
  // The human seat borrows a bot's judgement, but sends its moves like the screen does.
  for (let seed = 0; seed < 20; seed++) {
    store().startGame({ opponents: 3, difficulty: 'normal', seed });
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
});
