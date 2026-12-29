/** Says where a bot's move happens, so that a zoomed map can follow it. No React here. */
import type { Action, GameState, TerritoryId } from '../core';

export interface BotMove {
  /** Different for every move, so that React can tell two of them apart. */
  id: number;
  /** The turn it belongs to. See turnOf. */
  turn: string;
  /** One territory, or the two that armies fight or move between. */
  places: TerritoryId[];
}

let nextId = 1;

/** A name for the turn under way, to tell it from every other turn in the game. */
export const turnOf = (game: GameState) => `${game.round}-${game.currentPlayer}`;

/** Where an action happens, or nowhere if it changes nothing on the map. */
function placesOf(game: GameState, action: Action): TerritoryId[] {
  switch (action.type) {
    case 'place':
      return [action.territory];
    case 'attack':
    case 'blitz':
    case 'fortify':
      return [action.from, action.to];
    case 'occupy':
      return game.conquest ? [game.conquest.from, game.conquest.to] : [];
    default:
      return [];
  }
}

/**
 * The move for the map to follow, given the game before it. Null if there is nothing to
 * see. In manual setup the bots take turns placing one army each, which is too quick to
 * follow.
 */
export function botMoveFrom(game: GameState, action: Action): BotMove | null {
  const places = game.phase === 'setup' ? [] : placesOf(game, action);
  if (places.length === 0) return null;
  return { id: nextId++, turn: turnOf(game), places };
}
