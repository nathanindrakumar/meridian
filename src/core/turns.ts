/**
 * Moving from one turn to the next.
 *
 * Functions here change the `draft` they are given. A draft is the engine's private
 * working copy of a GameState, so the caller's own state is never touched.
 */
import { ownedTerritories, reinforcementsFor } from './board';
import { drawCard } from './cards';
import { getMap } from './map';
import type { GameEvent, GameState, Player } from './types';

/** The player whose turn it is. */
export function currentPlayer(state: GameState): Player {
  const player = state.players[state.currentPlayer];
  if (!player) throw new Error(`There is no player ${state.currentPlayer}`);
  return player;
}

/** Begins `player`'s turn with their reinforcements ready to place. */
export function startTurn(draft: GameState, player: number, events: GameEvent[]): void {
  draft.currentPlayer = player;
  draft.phase = 'reinforce';
  draft.armiesToPlace = reinforcementsFor(draft, player);
  draft.placements = [];
  draft.conqueredThisTurn = false;
  events.push({
    type: 'turnStarted',
    player,
    round: draft.round,
    armies: draft.armiesToPlace,
  });
}

/** Hands out a card if one was earned, then starts the next player's turn. */
export function endTurn(draft: GameState, events: GameEvent[]): void {
  if (draft.conqueredThisTurn) {
    const card = drawCard(draft);
    if (card) {
      currentPlayer(draft).cards.push(card);
      events.push({ type: 'cardDrawn', player: draft.currentPlayer });
    }
  }

  let next = draft.currentPlayer;
  do {
    next += 1;
    if (next === draft.players.length) {
      next = 0;
      draft.round += 1;
    }
  } while (!canTakeTurns(draft.players[next]));
  startTurn(draft, next, events);
}

function canTakeTurns(player: Player | undefined): boolean {
  return player !== undefined && player.alive && player.kind !== 'neutral';
}

/**
 * Manual setup: gives the turn to the next player who still has armies to place,
 * starting the search at `from`. Once nobody has any left, the first turn begins.
 */
export function continueSetup(draft: GameState, from: number, events: GameEvent[]): void {
  const count = draft.players.length;
  for (let step = 0; step < count; step++) {
    const player = (from + step) % count;
    if ((draft.players[player]?.setupArmies ?? 0) > 0) {
      draft.phase = 'setup';
      draft.currentPlayer = player;
      draft.armiesToPlace = 1;
      return;
    }
  }
  startTurn(draft, 0, events);
}

/** Whether `player` holds enough of the map to win. */
export function hasWon(state: GameState, player: number): boolean {
  const map = getMap(state.mapId);
  const owned = ownedTerritories(state, map, player).length;
  // Compares whole numbers, which avoids rounding trouble with 0.7.
  return owned * 100 >= map.territories.length * state.rules.winPercent;
}
