import type { RuleSet } from './types';

/** The standard rules, from "Game rules specification" in docs/PLAN.md. */
export const DEFAULT_RULES: RuleSet = {
  startingArmies: [40, 35, 30, 25, 20],
  startingArmiesMapSize: 42,
  minReinforcements: 3,
  territoriesPerArmy: 3,

  wildCards: 2,
  // One trade should help, but never beat the whole board, so the value stops at 15.
  tradeValues: [4, 6, 8, 10, 12, 15],
  tradeValueStep: 0,
  tradeTerritoryBonus: 2,
  mustTradeAt: 5,
  // Captured cards wait. Otherwise each knockout pays for the next one in the same turn.
  spoilsTradeAt: null,
  spoilsTradeDownTo: 4,

  maxAttackDice: 3,
  maxDefendDice: 2,

  winPercent: 100,
  manualSetup: false,
  fortify: 'connected',
};
