/** Keeps the game in progress on the phone, so that closing the app loses nothing. */
import { getMap, legalActions, SCHEMA_VERSION, type GameState } from '../core';
import { parse, readText, writeText } from './storage';

export interface Save {
  /** When the last move was made, in milliseconds since 1970. */
  savedAt: number;
  game: GameState;
  log: string[];
}

const KEY = 'meridian.save';

export function writeSave(save: Save): void {
  writeText(KEY, JSON.stringify(save));
}

export function clearSave(): void {
  writeText(KEY, null);
}

/** The saved game, null if there isn't one, or "unreadable" if it can't be used. */
export function readSave(): Save | 'unreadable' | null {
  const text = readText(KEY);
  if (text === null) return null;
  // `as` tells TypeScript what to expect. Partial<> admits that any field may be missing.
  const save = parse(text) as Partial<Save> | null | undefined;
  const { savedAt, game, log } = save ?? {};
  if (typeof savedAt !== 'number' || !Array.isArray(log) || !game || !isPlayable(game)) {
    return 'unreadable';
  }
  return { savedAt, game, log };
}

/** Whether this version of the app can carry on with a saved game. */
function isPlayable(game: GameState): boolean {
  if (game.schemaVersion !== SCHEMA_VERSION) return false;
  try {
    if (!game.players[game.currentPlayer]) return false;
    const wanted = getMap(game.mapId).territories.map((territory) => territory.id);
    const found = Object.keys(game.territories);
    if (wanted.length !== found.length) return false;
    if (!wanted.every((id) => game.territories[id])) return false;
    // Listing the moves reads most of the state, so it fails if something is missing.
    return legalActions(game).length > 0;
  } catch {
    return false;
  }
}

const UNITS = [
  { name: 'day', seconds: 24 * 60 * 60 },
  { name: 'hour', seconds: 60 * 60 },
  { name: 'minute', seconds: 60 },
];

/** For example "5 minutes ago". Both times are in milliseconds since 1970. */
export function timeAgo(then: number, now: number): string {
  const elapsed = (now - then) / 1000;
  for (const { name, seconds } of UNITS) {
    const count = Math.floor(elapsed / seconds);
    if (count > 0) return `${count} ${name}${count === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}
