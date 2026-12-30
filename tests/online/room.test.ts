import { beforeEach, describe, expect, it } from 'vitest';
import type { Action, GameState } from '../../src/core';
import type { GameSetup } from '../../src/online/protocol';
import {
  act,
  colorOf,
  createRoom,
  isBotNext,
  join,
  lobbyOf,
  playBots,
  start,
  stepsFor,
  type Room,
} from '../../src/online/room';
import { position } from '../helpers/game';

const SETUP: GameSetup = {
  mapId: 'islet',
  rules: {},
  seats: [
    { name: 'Ana', color: 'blue', player: 'human' },
    { name: '', color: 'green', player: 'human' },
    { name: 'Orange', color: 'orange', player: 'easy' },
    { name: '', color: 'purple', player: 'human' },
  ],
};

/** Stands in for the server's real randomness. */
let last = 0;
const seed = () => (last = (last * 7919 + 104729) >>> 0);
beforeEach(() => void (last = 1));

const open = () => createRoom('ABC234', SETUP, 'ana-token');

/** Joins, and insists that it worked. */
function joined(room: Room, name: string, token: string): Room {
  const result = join(room, name, token);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

const full = () => joined(joined(open(), 'Ben', 'ben-token'), 'Cat', 'cat-token');

/** A game under way in an exact position, with Ana, Ben and Cat as players 0, 1 and 2. */
function playing(game: GameState): Room {
  const colors = ['blue', 'green', 'purple'] as const;
  const players = game.players.map((player, index) => ({
    ...player,
    color: colors[index] ?? ('neutral' as const),
  }));
  return { ...full(), game: { ...game, players } };
}

describe('waiting for friends', () => {
  it('starts with the host, the bots and some open seats', () => {
    expect(lobbyOf(open())).toEqual({
      code: 'ABC234',
      mapId: 'islet',
      host: 'blue',
      seats: [
        { name: 'Ana', color: 'blue', player: 'human' },
        { name: null, color: 'green', player: 'human' },
        { name: 'Orange', color: 'orange', player: 'easy' },
        { name: null, color: 'purple', player: 'human' },
      ],
    });
  });

  it('gives each friend the next open seat, until there are none', () => {
    const room = full();
    expect(lobbyOf(room).seats.map((seat) => seat.name)).toEqual([
      'Ana',
      'Ben',
      'Orange',
      'Cat',
    ]);
    expect(colorOf(room, 'ben-token')).toBe('green');
    expect(colorOf(room, 'cat-token')).toBe('purple');
    expect(join(room, 'Dan', 'dan-token')).toBe('full');
  });

  it('names people who leave it empty by their seat', () => {
    expect(lobbyOf(joined(open(), '', 'x')).seats[1]?.name).toBe('Player 2');
  });

  it('never shows a token, which would let someone play for another', () => {
    expect(JSON.stringify(lobbyOf(full()))).not.toMatch(/token/);
    expect(colorOf(full(), 'guess')).toBeNull();
    expect(colorOf(open(), '')).toBeNull();
  });
});

describe('starting', () => {
  it('is up to the host, once somebody has joined', () => {
    expect(start(open(), 'blue', seed)).toBeNull();
    expect(start(full(), 'green', seed)).toBeNull();
    const room = start(full(), 'blue', seed)!;
    expect(room.game?.players.map((player) => player.name).sort()).toEqual([
      'Ana',
      'Ben',
      'Cat',
      'Orange',
    ]);
    // Only once, and nobody can join any more.
    expect(start(room, 'blue', seed)).toBeNull();
    expect(join(room, 'Dan', 'dan-token')).toBe('started');
  });

  it('gives the seats that are still open to bots', () => {
    const room = start(joined(open(), 'Ben', 'ben-token'), 'blue', seed)!;
    const purple = room.game?.players.find((player) => player.color === 'purple');
    expect(purple).toMatchObject({ kind: 'ai', difficulty: 'normal', name: 'Purple' });
    expect(lobbyOf(room).seats[3]).toMatchObject({ player: 'normal', name: 'Purple' });
  });
});

describe('playing', () => {
  const endPhase: Action = { type: 'endPhase', player: 0 };
  const attack: Action = { type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 3 };
  const duel = () => playing(position(3, { i01: [0, 30], i02: [1, 30] }));

  it('lets a player move only for themselves, and in turn', () => {
    const room = duel();
    expect(act(room, 'green', endPhase, 0, seed)).toBeNull();
    expect(act(room, 'green', { ...endPhase, player: 1 }, 0, seed)).toBeNull();
    expect(act(room, 'blue', { ...endPhase, player: 1 }, 0, seed)).toBeNull();
    expect(act(room, 'blue', endPhase, 0, seed)?.room.game?.phase).toBe('fortify');
    expect(act(full(), 'blue', endPhase, 0, seed)).toBeNull();
  });

  it('refuses what the rules forbid', () => {
    expect(act(duel(), 'blue', { ...attack, to: 'i01' }, 0, seed)).toBeNull();
    expect(act(duel(), 'blue', { ...attack, from: 'constructor' }, 0, seed)).toBeNull();
  });

  it('refuses a second tap sent before the first one showed, but not for placing', () => {
    const after = act(duel(), 'blue', endPhase, 0, seed)!.room;
    // This would have ended the turn by accident.
    expect(act(after, 'blue', endPhase, 0, seed)).toBeNull();
    expect(act(after, 'blue', endPhase, 1, seed)?.room.game?.currentPlayer).toBe(1);

    const place: Action = { type: 'place', player: 0, territory: 'i01', count: 1 };
    let room = playing(
      position(3, { i01: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }),
    );
    for (let tap = 0; tap < 3; tap++) room = act(room, 'blue', place, 0, seed)!.room;
    expect(room.game?.territories.i01?.armies).toBe(4);
    expect(act(room, 'blue', place, 0, seed)).toBeNull();
  });

  it('rolls new dice every time, whatever the game’s own generator says', () => {
    const rolls = Array.from({ length: 20 }, () =>
      JSON.stringify(act(duel(), 'blue', attack, 0, seed)?.moves[0]?.events),
    );
    expect(new Set(rolls).size).toBeGreaterThan(10);
  });

  it('tells every player what happened, without telling them any secrets', () => {
    const { room, moves } = act(duel(), 'blue', attack, 0, seed)!;
    expect(room.moves).toBe(1);
    const [step] = stepsFor(moves, 'green');
    expect(step?.action).toEqual(attack);
    expect(step?.events[0]).toMatchObject({ type: 'diceRolled' });
    expect(Object.keys(step?.changes ?? {})).toEqual(['territories']);
    expect(Object.keys(step?.changes.territories ?? {})).not.toContain('i03');
  });
});

describe('bots', () => {
  it('play a few moves at a time, and stop when a person is next', () => {
    let room = start(full(), 'blue', seed)!;
    // Get to the bot's turn, by ending everyone else's.
    const color = () => room.game!.players[room.game!.currentPlayer]!.color as 'blue';
    while (!isBotNext(room)) {
      const { currentPlayer: player, armiesToPlace, phase, territories } = room.game!;
      const [territory] = Object.entries(territories).find(
        ([, t]) => t.owner === player,
      )!;
      const action: Action =
        phase === 'reinforce' && armiesToPlace > 0
          ? { type: 'place', player, territory, count: armiesToPlace }
          : { type: 'endPhase', player };
      room = act(room, color(), action, room.moves, seed)!.room;
    }
    const before = room.moves;
    const first = playBots(room, 2, seed);
    expect(first.moves).toHaveLength(2);
    expect(first.room.moves).toBe(before + 2);

    const rest = playBots(first.room, 1000, seed);
    expect(isBotNext(rest.room)).toBe(false);
    expect(playBots(rest.room, 1000, seed).moves).toEqual([]);
  });

  it('finish the game once every person is out', () => {
    const room = start(full(), 'blue', seed)!;
    const players = room.game!.players.map((player) => ({
      ...player,
      kind: 'ai' as const,
      difficulty: 'normal' as const,
    }));
    const end = playBots({ ...room, game: { ...room.game!, players } }, 10_000, seed);
    expect(end.room.game?.phase).toBe('gameOver');
    expect(isBotNext(end.room)).toBe(false);
  });
});

it('survives being saved as JSON', () => {
  const room = start(full(), 'blue', seed)!;
  expect(JSON.parse(JSON.stringify(room))).toEqual(room);
});
