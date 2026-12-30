/**
 * One online game: who is in it, and the game itself. The server keeps a Room for each.
 *
 * Like the rules engine, these functions never change what they are given. They return a
 * new Room, or say why not. They know nothing about networks or storage, so the tests can
 * run them directly.
 */
import {
  applyAction,
  createGame,
  reseed,
  RuleError,
  type Action,
  type GameEvent,
  type GameState,
  type PlayerColor,
  type RuleSet,
} from '../core';
import type { GameSetup, Lobby, Refusal, Step } from './protocol';
import { changesBetween, viewFor } from './view';

interface RoomSeat {
  /** Null while the seat is waiting for somebody. */
  name: string | null;
  color: PlayerColor;
  /** The secret that proves a phone belongs to this seat. Null for an open seat. */
  token: string | null;
}

/** Plain data, like GameState, so that it can be stored as it is. */
export interface Room {
  code: string;
  mapId: string;
  rules: Partial<RuleSet>;
  /** The first seat belongs to the host. */
  seats: RoomSeat[];
  /** Null until the host starts the game. */
  game: GameState | null;
  /** How many moves the game has had. */
  moves: number;
}

/** One move, with the whole game on both sides of it. Never send this to a phone. */
export interface Move {
  action: Action;
  events: GameEvent[];
  before: GameState;
  after: GameState;
}

/** Gives a new random seed every time. The server's are impossible to predict. */
export type Seeds = () => number;

export function createRoom(code: string, setup: GameSetup, hostToken: string): Room {
  const { mapId, rules, name, colors } = setup;
  const seats = colors.map((color, index): RoomSeat =>
    index === 0
      ? { name: name || 'Player 1', color, token: hostToken }
      : { name: null, color, token: null },
  );
  return { code, mapId, rules, seats, game: null, moves: 0 };
}

/** Gives somebody the next open seat, or says why that can't be done. */
export function join(room: Room, name: string, token: string): Room | Refusal {
  if (room.game) return 'started';
  const free = room.seats.findIndex((seat) => seat.token === null);
  if (free < 0) return 'full';
  const seats = room.seats.map((seat, index) =>
    index === free ? { ...seat, name: name || `Player ${free + 1}`, token } : seat,
  );
  return { ...room, seats };
}

/** The seat that a token belongs to, by its colour. */
export function colorOf(room: Room, token: string): PlayerColor | null {
  return (
    room.seats.find((seat) => seat.token !== null && seat.token === token)?.color ?? null
  );
}

export function lobbyOf({ code, mapId, seats }: Room): Lobby {
  return {
    code,
    mapId,
    host: hostOf(seats),
    seats: seats.map(({ name, color }) => ({ name, color })),
  };
}

function hostOf(seats: RoomSeat[]): PlayerColor {
  const [host] = seats;
  if (!host) throw new Error('A room always has a host');
  return host.color;
}

/**
 * Starts the game, without the seats that are still open. Returns null if this player can't
 * start it, or not yet.
 */
export function start(room: Room, color: PlayerColor, seeds: Seeds): Room | null {
  const seats = room.seats.filter((seat) => seat.token !== null);
  if (room.game || color !== hostOf(room.seats) || seats.length < 2) return null;

  const game = createGame({
    mapId: room.mapId,
    rules: room.rules,
    seed: seeds(),
    seats: seats.map(({ name, color }) => ({
      name: name ?? '',
      color,
      kind: 'human',
      difficulty: null,
    })),
  });
  return { ...room, seats, game };
}

/** Carries out a player's move. Returns null if it isn't allowed, or comes too late. */
export function act(
  room: Room,
  color: PlayerColor,
  action: Action,
  seen: number,
  seeds: Seeds,
): { room: Room; move: Move } | null {
  const before = room.game;
  if (!before || before.players[action.player]?.color !== color) return null;
  // It takes a moment for a move to show on the phone. A second tap in that time was meant
  // for the screen as it was, and "Fortify" twice would end the turn. Placing armies is
  // the exception: people tap quickly there, and mean every one of them.
  if (action.type !== 'place' && seen !== room.moves) return null;
  try {
    const { state: after, events } = applyAction(reseed(before, seeds()), action);
    return {
      room: { ...room, game: after, moves: room.moves + 1 },
      move: { action, events, before, after },
    };
  } catch (error) {
    if (error instanceof RuleError) return null;
    throw error;
  }
}

/** A move as one player may see it, ready to send. */
export function stepFor(
  { action, events, before, after }: Move,
  color: PlayerColor,
): Step {
  const changes = changesBetween(viewFor(before, color), viewFor(after, color));
  return { action, events, changes };
}
