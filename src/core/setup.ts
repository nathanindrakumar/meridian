/** Creates a new game: turn order, territories, starting armies and the deck. */
import { ownedTerritories } from './board';
import { buildDeck } from './cards';
import { getMap } from './map';
import { nextInt, shuffle } from './rng';
import { DEFAULT_RULES } from './rules';
import { continueSetup } from './turns';
import type {
  GameState,
  MapDefinition,
  Player,
  PlayerColor,
  RuleSet,
  Seat,
  TerritoryId,
} from './types';

/**
 * Version of the save format. Raise it whenever the shape of GameState changes, so
 * old saves can be migrated or turned away with a clear message.
 */
export const SCHEMA_VERSION = 1;

/** Every colour a player can have. There is one for each seat of a full game. */
export const COLORS: PlayerColor[] = [
  'blue',
  'vermillion',
  'green',
  'orange',
  'purple',
  'sky',
];

/**
 * Extra starting armies for the second player in a two-player game, on a map of
 * `startingArmiesMapSize`. Going first is a big advantage with two players: without
 * these, the first of two equal bots wins more than 60% of games.
 */
const SECOND_PLAYER_BONUS = 3;

export interface NewGameOptions {
  mapId: string;
  seats: Seat[];
  /** Any whole number. The same seed and choices always give the same game. */
  seed: number;
  /** Rules to change from the defaults. Partial<> makes every field optional. */
  rules?: Partial<RuleSet>;
}

/** Sets up a game. It is ready for its first action. */
export function createGame({ mapId, seats, seed, rules }: NewGameOptions): GameState {
  if (seats.length < 2 || seats.length > 6) {
    throw new Error(`A game needs 2 to 6 players, not ${seats.length}`);
  }
  if (new Set(seats.map((seat) => seat.color)).size < seats.length) {
    throw new Error('Every player needs a different colour');
  }

  const map = getMap(mapId);
  // structuredClone isn't part of the plain language, so copy the two lists by hand.
  const allRules: RuleSet = { ...DEFAULT_RULES, ...rules };
  allRules.startingArmies = [...allRules.startingArmies];
  allRules.tradeValues = [...allRules.tradeValues];

  const state: GameState = {
    schemaVersion: SCHEMA_VERSION,
    mapId,
    rules: allRules,
    rng: seed >>> 0,
    players: [],
    territories: {},
    round: 1,
    currentPlayer: 0,
    phase: 'reinforce',
    armiesToPlace: 0,
    placements: [],
    conquest: null,
    conqueredThisTurn: false,
    deck: [],
    discard: [],
    tradeCount: 0,
    winner: null,
  };

  state.players = shuffle(state, seats).map((seat): Player => ({
    ...seat,
    cards: [],
    alive: true,
    setupArmies: 0,
  }));
  if (seats.length === 2) state.players.push(neutralPlayer());

  state.deck = shuffle(state, buildDeck(map, allRules));
  dealTerritories(state, map);
  handOutArmies(state, map, seats.length);

  continueSetup(state, 0, []);
  return state;
}

/**
 * Gives a game new luck: another position for its random number generator, and a newly
 * shuffled deck. Nothing that the players can see changes.
 *
 * A game on one phone never needs this. An online game does it before every move, because
 * a seed is only 32 bits long. A computer can try all of them in seconds, and find the one
 * that explains the territories it was dealt or the dice it has seen. With one seed for the
 * whole game, that would give away every card and every roll to come.
 */
export function reseed(state: GameState, seed: number): GameState {
  const fresh: GameState = { ...state, rng: seed >>> 0 };
  fresh.deck = shuffle(fresh, state.deck);
  return fresh;
}

function neutralPlayer(): Player {
  return {
    name: 'Neutral',
    color: 'neutral',
    kind: 'neutral',
    difficulty: null,
    cards: [],
    alive: true,
    setupArmies: 0,
  };
}

/** Deals the territories round the table in a random order, with one army on each. */
function dealTerritories(state: GameState, map: MapDefinition): void {
  const order = shuffle(
    state,
    map.territories.map((territory) => territory.id),
  );
  // Fill in map order, so the saved game reads in the same order as the map file.
  for (const { id } of map.territories) {
    state.territories[id] = {
      owner: order.indexOf(id) % state.players.length,
      armies: 1,
    };
  }
}

function handOutArmies(state: GameState, map: MapDefinition, seatCount: number): void {
  const { startingArmies, startingArmiesMapSize, manualSetup } = state.rules;
  const fullAmount = startingArmies[seatCount - 2] ?? 0;
  const scale = (amount: number) =>
    Math.round((amount * map.territories.length) / startingArmiesMapSize);

  for (const [index, player] of state.players.entries()) {
    const placed = ownedTerritories(state, map, index).length;
    const bonus = seatCount === 2 && index === 1 ? scale(SECOND_PLAYER_BONUS) : 0;
    const remaining = Math.max(0, scale(fullAmount) + bonus - placed);
    // Neutral has nobody to place its armies, so that always happens automatically.
    if (manualSetup && player.kind !== 'neutral') player.setupArmies = remaining;
    else autoPlace(state, map, index, remaining);
  }
}

/**
 * Drops armies at random on a player's territories. Each territory's chance is
 * 1 + the number of enemy neighbours, so armies gather on the borders.
 */
function autoPlace(
  state: GameState,
  map: MapDefinition,
  player: number,
  count: number,
): void {
  // One ticket per point of weight, then draw tickets.
  const tickets: TerritoryId[] = [];
  for (const { id, neighbors } of ownedTerritories(state, map, player)) {
    tickets.push(id);
    for (const neighbor of neighbors) {
      if (state.territories[neighbor]?.owner !== player) tickets.push(id);
    }
  }
  for (let i = 0; i < count; i++) {
    const territory = state.territories[tickets[nextInt(state, tickets.length)] ?? ''];
    if (territory) territory.armies += 1;
  }
}
