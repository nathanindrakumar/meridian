/**
 * What the phones and the server say to each other, as JSON over a WebSocket. A WebSocket
 * is a connection that stays open, so that both sides can speak whenever they like.
 *
 * Both sides use this file. The server can't trust what it receives, because anybody can
 * send it anything, so the read... functions check every field. They return null for
 * whatever makes no sense, and leave out fields that don't belong.
 */
import {
  COLORS,
  getMap,
  type Action,
  type Difficulty,
  type GameEvent,
  type GameState,
  type PlayerColor,
  type RuleSet,
} from '../core';

/**
 * Raise this when an older app and a newer server can no longer understand each other. A
 * phone keeps its copy of the app until somebody taps "Update available", so that happens.
 */
export const PROTOCOL_VERSION = 1;

// ---------------------------------------------------------------------------
// Game codes and names
// ---------------------------------------------------------------------------

export const CODE_LENGTH = 6;

/** Without 0, O, 1, I and L, which are easy to mix up. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Makes a game's code from random bytes. There are 31 to the power 6: 887 million. */
export function makeCode(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
}

/** Reads a code that somebody typed, in any case and with any spaces or dashes. */
export function readCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const letters = [...value.toUpperCase().replace(/[\s-]/g, '')];
  const isCode =
    letters.length === CODE_LENGTH && letters.every((it) => CODE_LETTERS.includes(it));
  return isCode ? letters.join('') : null;
}

export const NAME_LENGTH = 12;

/** A name that fits on the screen, or `fallback` if nothing is left of it. */
export function cleanName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  // \p{C} is any invisible control character, and \s any kind of space or line break.
  const text = value.replace(/[\p{C}\s]+/gu, ' ').trim();
  // Spreading the text keeps an emoji whole, where slice() could cut it in half.
  return [...text].slice(0, NAME_LENGTH).join('').trim() || fallback;
}

// ---------------------------------------------------------------------------
// Setting up a game
// ---------------------------------------------------------------------------

export interface SeatSetup {
  /** Empty for a friend's seat, because friends bring their own name. */
  name: string;
  color: PlayerColor;
  player: 'human' | Difficulty;
}

export interface GameSetup {
  mapId: string;
  /** Only the rules that the New Game screen can change. */
  rules: Partial<RuleSet>;
  /** The first seat belongs to the host: the person who made the game. */
  seats: SeatSetup[];
}

export function readSetup(value: unknown): GameSetup | null {
  if (!isObject(value) || typeof value.mapId !== 'string') return null;
  const { mapId } = value;
  try {
    getMap(mapId);
  } catch {
    return null;
  }

  const listed: unknown[] = Array.isArray(value.seats) ? value.seats : [];
  const seats = listed.flatMap((seat) => readSeat(seat) ?? []);
  if (seats.length !== listed.length) return null;
  if (seats.length < 2 || seats.length > COLORS.length) return null;
  if (new Set(seats.map((seat) => seat.color)).size < seats.length) return null;
  const people = seats.filter((seat) => seat.player === 'human').length;
  if (seats[0]?.player !== 'human' || people < 2) return null;

  return { mapId, seats, rules: readRules(value.rules) };
}

function readSeat(value: unknown): SeatSetup | null {
  if (!isObject(value)) return null;
  const color = COLORS.find((each) => each === value.color);
  const players = ['human', 'easy', 'normal', 'hard'] as const;
  const player = players.find((each) => each === value.player);
  if (!color || !player) return null;
  return { name: cleanName(value.name, ''), color, player };
}

function readRules(value: unknown): Partial<RuleSet> {
  const rules: Partial<RuleSet> = {};
  if (!isObject(value)) return rules;
  if (value.winPercent === 70) rules.winPercent = 70;
  if (value.manualSetup === true) rules.manualSetup = true;
  if (value.fortify === 'adjacent') rules.fortify = 'adjacent';
  return rules;
}

// ---------------------------------------------------------------------------
// From a phone to the server
// ---------------------------------------------------------------------------

export type ClientMessage =
  /** Takes an open seat. */
  | { type: 'join'; name: string }
  /** Comes back to a seat, for example after the phone was locked for a while. */
  | { type: 'resume'; token: string }
  /** The host starts the game. */
  | { type: 'start' }
  /** Makes a move. `seen` is how many moves of the game this phone knows about. */
  | { type: 'act'; action: Action; seen: number };

/** Longer than any real message. */
const MAX_LENGTH = 2000;

export function readClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;

  switch (value.type) {
    case 'join':
      return { type: 'join', name: cleanName(value.name, '') };
    case 'resume':
      return isText(value.token) ? { type: 'resume', token: value.token } : null;
    case 'start':
      return { type: 'start' };
    case 'act': {
      const action = readAction(value.action);
      return action && isNumber(value.seen)
        ? { type: 'act', action, seen: value.seen }
        : null;
    }
    default:
      return null;
  }
}

/** Checks the shape of an action. Whether the rules allow it is up to applyAction. */
function readAction(value: unknown): Action | null {
  if (!isObject(value) || !isNumber(value.player)) return null;
  const { type, player, territory, from, to, count, dice, cards } = value;
  switch (type) {
    case 'undoPlacement':
    case 'endPhase':
    case 'returnToAttack':
      return { type, player };
    case 'place':
      return isText(territory) && isNumber(count)
        ? { type, player, territory, count }
        : null;
    case 'occupy':
      return isNumber(count) ? { type, player, count } : null;
    case 'trade':
      return Array.isArray(cards) && cards.every(isText) ? { type, player, cards } : null;
    case 'attack':
      return isText(from) && isText(to) && isNumber(dice)
        ? { type, player, from, to, dice }
        : null;
    case 'blitz':
      return isText(from) && isText(to) ? { type, player, from, to } : null;
    case 'fortify':
      return isText(from) && isText(to) && isNumber(count)
        ? { type, player, from, to, count }
        : null;
    default:
      return null;
  }
}

// `value is string` tells TypeScript what a true answer means, so that it knows the type
// of the value from there on. Python's typing has TypeGuard for this.
const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------------------
// From the server to a phone
// ---------------------------------------------------------------------------

/** A game that hasn't started yet, as everyone in it may see it. */
export interface Lobby {
  code: string;
  mapId: string;
  /** The colour of the player who can start the game. */
  host: PlayerColor;
  /** The name is null while the seat is waiting for somebody. */
  seats: { name: string | null; color: PlayerColor; player: SeatSetup['player'] }[];
}

/** The parts of a game that one move changed. Among the territories, only those too. */
export type Changes = Partial<GameState>;

/** One move, with everything a phone needs to show it. */
export interface Step {
  action: Action;
  events: GameEvent[];
  changes: Changes;
}

/** Why the server says no. */
export type Refusal =
  /** There is no such game, or it ended a while ago. */
  | 'not-found'
  /** Every seat is taken. */
  | 'full'
  /** The game is under way without you. */
  | 'started'
  /** This phone's copy of the app is too old, or too new. */
  | 'version';

export type ServerMessage =
  /** You are in. The token is the key to your seat, so the phone has to keep it. */
  | { type: 'welcome'; token: string; color: PlayerColor }
  | { type: 'lobby'; lobby: Lobby }
  /** The whole game, as you may see it, and how many moves it has had so far. */
  | { type: 'game'; game: GameState; moves: number }
  /** What has happened since. */
  | { type: 'steps'; steps: Step[] }
  /** Who has the game open right now. */
  | { type: 'connected'; colors: PlayerColor[] }
  | { type: 'refused'; reason: Refusal };

/** The answer to POST /api/games. */
export interface NewGameReply {
  code: string;
  token: string;
}

/**
 * The code that the server closes a connection with when the same seat is opened somewhere
 * else. Without it, two tabs would keep taking the seat back from each other.
 */
export const REPLACED = 4001;

/** Sent now and then to check that the connection still works. */
export const PING = 'ping';
export const PONG = 'pong';
