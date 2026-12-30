/** What each player may see of an online game, and how to send only what changed. */
import type { Card, GameState, PlayerColor, TerritoryState } from '../core';
import type { Changes } from './protocol';

/**
 * A copy of the game without the secrets: the cards of the others, the deck, and the
 * random number generator, which would give away the dice.
 *
 * It is still a complete GameState, so the map and the panels work with it as they are.
 */
export function viewFor(game: GameState, color: PlayerColor): GameState {
  return {
    ...game,
    rng: 0,
    deck: [],
    players: game.players.map((player) =>
      player.color === color ? player : { ...player, cards: player.cards.map(hidden) },
    ),
  };
}

/** Takes the place of a card in somebody else's hand, because their number is no secret. */
const hidden = (_card: Card, index: number): Card => ({
  id: `hidden-${index + 1}`,
  suit: 'wild',
  territory: null,
});

/**
 * The difference between two views of a game. A whole view is about 4 KB, and a phone that
 * watches three bots play would get a hundred of them. The differences are far smaller.
 */
export function changesBetween(before: GameState, after: GameState): Changes {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const keep = <T>(from: Record<string, T>, to: Record<string, T>) =>
    Object.fromEntries(Object.entries(to).filter(([key, it]) => !same(from[key], it)));

  // Object.entries forgets which field has which type, and `as` puts that back.
  const changes = keep({ ...before }, { ...after }) as Changes;
  if (changes.territories) {
    changes.territories = keep<TerritoryState>(before.territories, after.territories);
  }
  return changes;
}

/** Turns the view before a move into the one after it. */
export function applyChanges(before: GameState, changes: Changes): GameState {
  return {
    ...before,
    ...changes,
    territories: { ...before.territories, ...changes.territories },
  };
}
