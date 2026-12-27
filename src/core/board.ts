/** Read-only questions about the board, shared by the engine and legalActions. */
import { getMap } from './map';
import type { GameState, MapDefinition, Territory, TerritoryId } from './types';

/** The territories a player owns, in map order. */
export function ownedTerritories(
  state: GameState,
  map: MapDefinition,
  player: number,
): Territory[] {
  return map.territories.filter(({ id }) => state.territories[id]?.owner === player);
}

/** The armies a player gets at the start of a turn, before any card trade. */
export function reinforcementsFor(state: GameState, player: number): number {
  const map = getMap(state.mapId);
  const { minReinforcements, territoriesPerArmy } = state.rules;
  const owned = ownedTerritories(state, map, player).length;

  let armies = Math.max(minReinforcements, Math.floor(owned / territoriesPerArmy));
  for (const continent of map.continents) {
    const ownsAll = map.territories
      .filter((territory) => territory.continent === continent.id)
      .every(({ id }) => state.territories[id]?.owner === player);
    if (ownsAll) armies += continent.bonus;
  }
  return armies;
}

/**
 * The territories that armies in `from` can be fortified to. Under the connected rule
 * that is everything joined to it by a chain of the owner's territories. Under the
 * adjacent rule it is only the owner's territories next door.
 */
export function fortifyTargets(
  state: GameState,
  map: MapDefinition,
  from: TerritoryId,
): Set<TerritoryId> {
  const owner = state.territories[from]?.owner;
  const neighborsOf = new Map(map.territories.map((t) => [t.id, t.neighbors]));
  const ownNeighbors = (id: TerritoryId) =>
    (neighborsOf.get(id) ?? []).filter((n) => state.territories[n]?.owner === owner);

  const found = new Set(ownNeighbors(from));
  if (state.rules.fortify === 'connected') {
    // Going through a Set also visits anything added along the way.
    for (const id of found) {
      for (const next of ownNeighbors(id)) found.add(next);
    }
  }
  found.delete(from);
  return found;
}

/** The most dice an attacker can roll from a territory holding `armies`. */
export function maxAttackDice(state: GameState, armies: number): number {
  return Math.min(state.rules.maxAttackDice, armies - 1);
}

/** Whether the current player has too many cards to carry on without trading. */
export function mustTrade(state: GameState): boolean {
  const cards = state.players[state.currentPlayer]?.cards.length ?? 0;
  if (state.phase === 'reinforce') return cards >= state.rules.mustTradeAt;
  if (state.phase === 'spoils') return cards > state.rules.spoilsTradeDownTo;
  return false;
}
