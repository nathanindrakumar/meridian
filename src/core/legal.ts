/** Lists what the current player can do. The UI highlights these and the AI picks from them. */
import { fortifyTargets, maxAttackDice, mustTrade, ownedTerritories } from './board';
import { findSets } from './cards';
import { getMap } from './map';
import type { GameState, LegalAction } from './types';

/** Every valid move in this position. Moves with an army count give its range. */
export function legalActions(state: GameState): LegalAction[] {
  switch (state.phase) {
    case 'setup':
      return placements(state);
    case 'reinforce':
    case 'spoils':
      return [...placements(state), ...trades(state), ...undo(state), ...endPhase(state)];
    case 'attack':
      return [...attacks(state), ...endPhase(state)];
    case 'occupy':
      return occupations(state);
    case 'fortify':
      return [
        ...fortifications(state),
        ...endPhase(state),
        { type: 'returnToAttack', player: state.currentPlayer },
      ];
    case 'gameOver':
      return [];
  }
}

function placements(state: GameState): LegalAction[] {
  if (state.armiesToPlace === 0) return [];
  const player = state.currentPlayer;
  return ownedTerritories(state, getMap(state.mapId), player).map(({ id }) => ({
    type: 'place',
    player,
    territory: id,
    minCount: 1,
    maxCount: state.armiesToPlace,
  }));
}

function trades(state: GameState): LegalAction[] {
  // In the reinforce phase trading is always allowed. After an elimination it is only
  // for getting down to the card limit.
  if (state.phase === 'spoils' && !mustTrade(state)) return [];
  const player = state.currentPlayer;
  const hand = state.players[player]?.cards ?? [];
  return findSets(hand).map((set) => ({
    type: 'trade',
    player,
    cards: set.map((card) => card.id),
  }));
}

function undo(state: GameState): LegalAction[] {
  if (state.placements.length === 0) return [];
  return [{ type: 'undoPlacement', player: state.currentPlayer }];
}

function endPhase(state: GameState): LegalAction[] {
  if (state.armiesToPlace > 0 || mustTrade(state)) return [];
  return [{ type: 'endPhase', player: state.currentPlayer }];
}

function attacks(state: GameState): LegalAction[] {
  const player = state.currentPlayer;
  const moves: LegalAction[] = [];
  for (const { id: from, neighbors } of ownedTerritories(
    state,
    getMap(state.mapId),
    player,
  )) {
    const most = maxAttackDice(state, state.territories[from]?.armies ?? 0);
    if (most < 1) continue;
    for (const to of neighbors) {
      if (state.territories[to]?.owner === player) continue;
      for (let dice = 1; dice <= most; dice++) {
        moves.push({ type: 'attack', player, from, to, dice });
      }
      moves.push({ type: 'blitz', player, from, to });
    }
  }
  return moves;
}

function occupations(state: GameState): LegalAction[] {
  if (!state.conquest) return [];
  const { from, moved } = state.conquest;
  const left = state.territories[from]?.armies ?? 1;
  return [
    {
      type: 'occupy',
      player: state.currentPlayer,
      minCount: moved,
      maxCount: moved + left - 1,
    },
  ];
}

function fortifications(state: GameState): LegalAction[] {
  const map = getMap(state.mapId);
  const player = state.currentPlayer;
  const moves: LegalAction[] = [];
  for (const { id: from } of ownedTerritories(state, map, player)) {
    const armies = state.territories[from]?.armies ?? 0;
    if (armies < 2) continue;
    const targets = fortifyTargets(state, map, from);
    // Going through the map's own list keeps the moves in a fixed order.
    for (const { id: to } of map.territories) {
      if (!targets.has(to)) continue;
      moves.push({
        type: 'fortify',
        player,
        from,
        to,
        minCount: 1,
        maxCount: armies - 1,
      });
    }
  }
  return moves;
}
