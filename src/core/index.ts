/**
 * The game core: map, rules, seeded randomness and, from Milestone 2, the AI.
 *
 * Everything in src/core is plain TypeScript with no React and no browser APIs.
 * Code outside this folder should import from here, not from the files inside.
 */
export { reinforcementsFor } from './board';
export { isValidSet, tradeValue } from './cards';
export { applyAction, resolveRoll } from './engine';
export { RuleError, type RuleErrorCode } from './errors';
export { legalActions } from './legal';
export { getMap, parseMap } from './map';
export { DEFAULT_RULES } from './rules';
export { createGame, SCHEMA_VERSION, type NewGameOptions } from './setup';
export type * from './types';
