import { beforeEach, describe, expect, it } from 'vitest';
import type { Action, GameState } from '../../src/core';
import type { GameSetup } from '../../src/online/protocol';
import {
  act,
  colorOf,
  createRoom,
  join,
  lobbyOf,
  start,
  stepFor,
  type Room,
} from '../../src/online/room';
import { position } from '../helpers/game';

const SETUP: GameSetup = {
  mapId: 'islet',
  rules: {},
  name: 'Ana',
  colors: ['blue', 'green', 'purple'],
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
  it('starts with the host and some open seats', () => {
    expect(lobbyOf(open())).toEqual({
      code: 'ABC234',
      mapId: 'islet',
      host: 'blue',
      seats: [
        { name: 'Ana', color: 'blue' },
        { name: null, color: 'green' },
        { name: null, color: 'purple' },
      ],
    });
  });

  it('gives each friend the next open seat, until there are none', () => {
    const room = full();
    expect(lobbyOf(room).seats.map((seat) => seat.name)).toEqual(['Ana', 'Ben', 'Cat']);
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
    ]);
    // Only once, and nobody can join any more.
    expect(start(room, 'blue', seed)).toBeNull();
    expect(join(room, 'Dan', 'dan-token')).toBe('started');
  });

  it('leaves out the seats that are still open', () => {
    const room = start(joined(open(), 'Ben', 'ben-token'), 'blue', seed)!;
    const colors = room.game?.players.map((player) => player.color);
    // A game for two has a Neutral side, which never takes a turn.
    expect(colors?.slice(0, 2).sort()).toEqual(['blue', 'green']);
    expect(colors?.slice(2)).toEqual(['neutral']);
    expect(lobbyOf(room).seats.map((seat) => seat.name)).toEqual(['Ana', 'Ben']);
  });

  it('never needs a bot, which the server would have to think for', () => {
    for (const room of [full(), joined(open(), 'Ben', 'ben-token')]) {
      const { game } = start(room, 'blue', seed)!;
      const others = game!.players.filter((player) => player.color !== 'neutral');
      expect(others.every((player) => player.kind === 'human')).toBe(true);
    }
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
      JSON.stringify(act(duel(), 'blue', attack, 0, seed)?.move.events),
    );
    expect(new Set(rolls).size).toBeGreaterThan(10);
  });

  it('tells every player what happened, without telling them any secrets', () => {
    const { room, move } = act(duel(), 'blue', attack, 0, seed)!;
    expect(room.moves).toBe(1);
    const step = stepFor(move, 'green');
    expect(step.action).toEqual(attack);
    expect(step.events[0]).toMatchObject({ type: 'diceRolled' });
    expect(Object.keys(step.changes)).toEqual(['territories']);
    expect(Object.keys(step.changes.territories ?? {})).not.toContain('i03');
  });
});

it('survives being saved as JSON', () => {
  const room = start(full(), 'blue', seed)!;
  expect(JSON.parse(JSON.stringify(room))).toEqual(room);
});
