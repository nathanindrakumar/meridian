/**
 * The game core: map, rules, seeded randomness and AI.
 *
 * Everything in src/core is plain TypeScript with no React and no browser APIs.
 * Code outside this folder should import from here, not from the files inside.
 */
export { chooseAction, suggestSet } from './ai/bot';
export { HARD_WEIGHTS, type AIWeights } from './ai/value';
export { battleOdds, type BattleOdds } from './ai/odds';
export { reinforcementsFor } from './board';
export { isValidSet, tradeValue } from './cards';
export { applyAction, resolveRoll } from './engine';
export { RuleError, type RuleErrorCode } from './errors';
export { legalActions } from './legal';
export { getMap, MAPS, parseMap, STANDARD_MAP } from './map';
export { DEFAULT_RULES } from './rules';
export { COLORS, createGame, reseed, SCHEMA_VERSION, type NewGameOptions } from './setup';
export type * from './types';
