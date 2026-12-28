/** Works out what a tap on the map means. It knows nothing about React or the screen. */
import {
  legalActions,
  type Action,
  type GameState,
  type Point,
  type TerritoryId,
} from '../core';

/** The territories the player has picked out: where a move starts and where it goes. */
export interface Selection {
  from: TerritoryId | null;
  to: TerritoryId | null;
}

export const NOTHING: Selection = { from: null, to: null };

/** The attacks and fortify moves that are allowed right now, as pairs of territories. */
function possibleMoves(game: GameState): { from: TerritoryId; to: TerritoryId }[] {
  return legalActions(game).flatMap((move) =>
    move.type === 'blitz' || move.type === 'fortify'
      ? [{ from: move.from, to: move.to }]
      : [],
  );
}

/** Where armies in `from` could go. These are the territories to highlight. */
export function targetsFor(game: GameState, from: TerritoryId | null): Set<TerritoryId> {
  const moves = possibleMoves(game).filter((move) => move.from === from);
  return new Set(moves.map((move) => move.to));
}

/** The territory whose label is closest to a tap, or null if none is within `reach`. */
export function nearestTo(
  [x, y]: Point,
  labels: readonly { id: TerritoryId; point: Point }[],
  reach: number,
): TerritoryId | null {
  let nearest: TerritoryId | null = null;
  let shortest = reach;
  for (const { id, point } of labels) {
    const distance = Math.hypot(point[0] - x, point[1] - y);
    if (distance <= shortest) {
      nearest = id;
      shortest = distance;
    }
  }
  return nearest;
}

/** What a tap leads to: a new selection, and sometimes an action to carry out. */
export interface TapResult {
  selection: Selection;
  action: Action | null;
  /** Whether the tap can't do anything here, so that the map can shake its head. */
  refused: boolean;
}

export function tapTerritory(
  game: GameState,
  selection: Selection,
  id: TerritoryId,
): TapResult {
  const nothing: TapResult = { selection: NOTHING, action: null, refused: false };
  const refuse: TapResult = { ...nothing, refused: true };
  const select = (from: TerritoryId, to: TerritoryId | null): TapResult => ({
    selection: { from, to },
    action: null,
    refused: false,
  });

  switch (game.phase) {
    case 'setup':
    case 'reinforce':
    case 'spoils': {
      const canPlace = legalActions(game).some(
        (move) => move.type === 'place' && move.territory === id,
      );
      if (!canPlace) return refuse;
      return {
        ...select(id, null),
        action: { type: 'place', player: game.currentPlayer, territory: id, count: 1 },
      };
    }

    case 'attack':
    case 'fortify': {
      // A possible destination wins over a possible new starting point.
      if (selection.from && targetsFor(game, selection.from).has(id)) {
        return select(selection.from, id);
      }
      if (id === selection.from) return nothing;
      const canStart = possibleMoves(game).some((move) => move.from === id);
      return canStart ? select(id, null) : refuse;
    }

    case 'occupy':
      return refuse;
    case 'gameOver':
      return nothing;
  }
}
