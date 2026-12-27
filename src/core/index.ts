/**
 * The game core: map, rules, seeded randomness and AI.
 *
 * Everything in src/core is plain TypeScript with no React and no browser APIs.
 * The rules engine arrives in Milestone 1.
 */

/**
 * Version of the save format. Raise it whenever the shape of GameState changes, so
 * old saves can be migrated or turned away with a clear message.
 */
export const SCHEMA_VERSION = 1;
