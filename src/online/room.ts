/**
 * One online game: who is in it, and the game itself. The server keeps a Room for each.
 *
 * Like the rules engine, these functions never change what they are given. They return a
 * new Room, or say why not. They know nothing about networks or storage, so the tests can
 * run them directly.
 */
import {
  applyAction,
  chooseAction,
  createGame,
  reseed,
  RuleError,
  type Action,
  type GameEvent,
  type GameState,
  type PlayerColor,
  type RuleSet,
} from '../core';
import type { GameSetup, Lobby, Refusal, SeatSetup, Step } from './protocol';
import { changesBetween, viewFor } from './view';

interface RoomSeat {
  /** Null while the seat is waiting for somebody. */
  name: string | null;
  color: PlayerColor;
  player: SeatSetup['player'];
  /** The secret that proves a phone belongs to this seat. Null for bots and open seats. */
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
  const seats = setup.seats.map(({ name, color, player }, index): RoomSeat => {
    if (index === 0) return { name: name || 'Player 1', color, player, token: hostToken };
    // A friend brings their own name.
    const isOpen = player === 'human';
    return { name: isOpen ? null : name || nameOf(color), color, player, token: null };
  });
  return { code, mapId: setup.mapId, rules: setup.rules, seats, game: null, moves: 0 };
}

/** What a bot is called: "vermillion" becomes "Vermillion". */
const nameOf = (color: PlayerColor) => color.charAt(0).toUpperCase() + color.slice(1);

const isOpen = (seat: RoomSeat) => seat.player === 'human' && seat.token === null;

/** Gives somebody the next open seat, or says why that can't be done. */
export function join(room: Room, name: string, token: string): Room | Refusal {
  if (room.game) return 'started';
  const free = room.seats.findIndex(isOpen);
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
    seats: seats.map(({ name, color, player }) => ({ name, color, player })),
  };
}

function hostOf(seats: RoomSeat[]): PlayerColor {
  const [host] = seats;
  if (!host) throw new Error('A room always has a host');
  return host.color;
}

/**
 * Starts the game. Bots take the seats that are still open. Returns null if this player
 * can't start it, or not yet.
 */
export function start(room: Room, color: PlayerColor, seeds: Seeds): Room | null {
  const friends = room.seats.filter((seat) => seat.token !== null).length - 1;
  if (room.game || color !== hostOf(room.seats) || friends < 1) return null;

  const seats = room.seats.map((seat): RoomSeat =>
    isOpen(seat) ? { ...seat, name: nameOf(seat.color), player: 'normal' } : seat,
  );
  const game = createGame({
    mapId: room.mapId,
    rules: room.rules,
    seed: seeds(),
    seats: seats.map(({ name, color, player }) => ({
      name: name ?? nameOf(color),
      color,
      kind: player === 'human' ? 'human' : 'ai',
      difficulty: player === 'human' ? null : player,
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
): { room: Room; moves: Move[] } | null {
  if (!room.game || room.game.players[action.player]?.color !== color) return null;
  // It takes a moment for a move to show on the phone. A second tap in that time was meant
  // for the screen as it was, and "Fortify" twice would end the turn. Placing armies is
  // the exception: people tap quickly there, and mean every one of them.
  if (action.type !== 'place' && seen !== room.moves) return null;
  try {
    return makeMove(room, room.game, action, seeds);
  } catch (error) {
    if (error instanceof RuleError) return null;
    throw error;
  }
}

function makeMove(
  room: Room,
  before: GameState,
  action: Action,
  seeds: Seeds,
): { room: Room; moves: Move[] } {
  const { state: after, events } = applyAction(reseed(before, seeds()), action);
  return {
    room: { ...room, game: after, moves: room.moves + 1 },
    moves: [{ action, events, before, after }],
  };
}

/** Whether the game is waiting for a bot. */
export function isBotNext({ game }: Room): boolean {
  if (!game || game.phase === 'gameOver') return false;
  return game.players[game.currentPlayer]?.kind === 'ai';
}

/** Plays for the bots until a person is next, but no more than `limit` moves. */
export function playBots(
  room: Room,
  limit: number,
  seeds: Seeds,
): { room: Room; moves: Move[] } {
  const moves: Move[] = [];
  while (room.game && isBotNext(room) && moves.length < limit) {
    const next = makeMove(room, room.game, chooseAction(room.game), seeds);
    room = next.room;
    moves.push(...next.moves);
  }
  return { room, moves };
}

/** Moves as one player may see them, ready to send. */
export function stepsFor(moves: Move[], color: PlayerColor): Step[] {
  return moves.map(({ action, events, before, after }) => ({
    action,
    events,
    changes: changesBetween(viewFor(before, color), viewFor(after, color)),
  }));
}
