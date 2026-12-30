/**
 * The shapes of everything the rules engine works with.
 *
 * An `interface` describes which fields an object has, like a Python TypedDict.
 * It exists only while type-checking: at runtime these are ordinary objects.
 *
 * GameState must survive JSON.stringify and JSON.parse unchanged. So everything in it
 * is a string, number, boolean, null, array or plain object, and "nothing here" is
 * written as null, because JSON drops fields that are undefined.
 */

// ---------------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------------

/** Names a territory, for example "t01". */
export type TerritoryId = string;

/** A position on the map. Both numbers run from 0 to 1, from the top-left corner. */
export type Point = [x: number, y: number];

export interface Continent {
  id: string;
  name: string;
  /** Extra armies each turn for a player who owns every territory in it. */
  bonus: number;
  /** Where the continent's name is drawn, out at sea. */
  labelPoint: Point;
}

export interface Territory {
  id: TerritoryId;
  name: string;
  /** The id of the continent it belongs to. */
  continent: string;
  /** The outline of its main piece of land, which is where its label is. */
  polygon: Point[];
  /** The outlines of any other islands that belong to it. */
  islands: Point[][];
  /** Where the name and army count are drawn. */
  labelPoint: Point;
  /** Every territory reachable in one step, across land or by sea route. */
  neighbors: TerritoryId[];
}

/** An invented world, or real places. The map screen has a section for each. */
export type MapKind = 'fictional' | 'realistic';

export interface MapDefinition {
  id: string;
  name: string;
  /** One short line that says what sets this map apart. */
  description: string;
  kind: MapKind;
  version: number;
  /** Width divided by height. */
  aspectRatio: number;
  /**
   * How wide the grid is that the map gets drawn on. Badges and text have the same size on
   * every grid, so on a wider one they take up less of the map.
   */
  gridWidth: number;
  continents: Continent[];
  territories: Territory[];
  /** The neighbour pairs that don't touch, which are drawn as dashed lines. */
  seaRoutes: [TerritoryId, TerritoryId][];
  /** Whether a sea route may leave on the left and come back on the right, as on a globe. */
  wraps: boolean;
}

// ---------------------------------------------------------------------------
// Players and cards
// ---------------------------------------------------------------------------

// `'a' | 'b'` is a union type: the value must be one of those exact strings.
// Python's equivalent is Literal['a', 'b'].
export type PlayerColor = 'blue' | 'vermillion' | 'green' | 'orange' | 'purple' | 'sky';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Suit = 'sun' | 'moon' | 'star' | 'wild';

export interface Card {
  /** The territory's id, or "wild-1", "wild-2" and so on. */
  id: string;
  suit: Suit;
  /** The territory shown on the card. Null for a wild card. */
  territory: TerritoryId | null;
}

/** One seat, as chosen on the New Game screen. */
export interface Seat {
  name: string;
  color: PlayerColor;
  kind: 'human' | 'ai';
  /** Null for a human. */
  difficulty: Difficulty | null;
}

export interface Player {
  name: string;
  color: PlayerColor | 'neutral';
  /** The passive third side in a two-player game is "neutral". It never takes a turn. */
  kind: Seat['kind'] | 'neutral';
  difficulty: Difficulty | null;
  cards: Card[];
  /** False once the player has lost their last territory. */
  alive: boolean;
  /** Armies still to be placed during manual setup. */
  setupArmies: number;
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

/**
 * - setup: manual setup only. Players take turns placing one army each.
 * - reinforce: trade cards and place armies.
 * - attack: attack any number of times.
 * - occupy: a territory was just conquered. Choose how many armies move in.
 * - spoils: an elimination left the player with too many cards. Trade them in and
 *   place the armies, then carry on attacking. Only if the rules set `spoilsTradeAt`.
 * - fortify: move armies once, or skip.
 * - gameOver: someone has won.
 */
export type Phase =
  'setup' | 'reinforce' | 'attack' | 'occupy' | 'spoils' | 'fortify' | 'gameOver';

export interface TerritoryState {
  /** Index into GameState.players. */
  owner: number;
  armies: number;
}

export interface Placement {
  territory: TerritoryId;
  count: number;
}

/** A conquest waiting for the player to choose how many armies move in. */
export interface Conquest {
  from: TerritoryId;
  to: TerritoryId;
  /**
   * The minimum: one army per die in the final roll. These have already moved, so the
   * conquered territory is never empty.
   */
  moved: number;
}

/** Every number in the rules, so the game can be tuned without touching the engine. */
export interface RuleSet {
  /** Armies per player for 2, 3, 4, 5 and 6 players, on a map of `startingArmiesMapSize`. */
  startingArmies: number[];
  startingArmiesMapSize: number;
  minReinforcements: number;
  territoriesPerArmy: number;

  wildCards: number;
  /** Armies for the first trades of the game. Later ones add `tradeValueStep` each time. */
  tradeValues: number[];
  tradeValueStep: number;
  /** Extra armies when a traded card shows a territory the player owns. */
  tradeTerritoryBonus: number;
  /** Holding this many cards in the reinforce phase means trading is compulsory. */
  mustTradeAt: number;
  /**
   * Holding this many after an elimination means trading at once. With null, captured
   * cards wait for the player's next turn. Games saved before that rule still have 6.
   */
  spoilsTradeAt: number | null;
  /** Trading at once goes on until this many or fewer are left. */
  spoilsTradeDownTo: number;

  maxAttackDice: number;
  maxDefendDice: number;

  /** Share of territories needed to win. 100 normally, 70 for a quick game. */
  winPercent: number;
  /** True lets players place their starting armies themselves. */
  manualSetup: boolean;
  /** "connected" moves along a chain of owned territories. "adjacent" is one step only. */
  fortify: 'connected' | 'adjacent';
}

export interface GameState {
  schemaVersion: number;
  mapId: string;
  rules: RuleSet;
  /** The random number generator's position: a whole number from 0 to 2^32 - 1. */
  rng: number;

  /** In turn order. A player is always referred to by their index in this list. */
  players: Player[];
  // Record<K, V> is a plain object used as a lookup table, like dict[K, V].
  territories: Record<TerritoryId, TerritoryState>;

  /** Goes up by one each time play returns to the start of the turn order. */
  round: number;
  currentPlayer: number;
  phase: Phase;
  /** Armies the current player still has to place. */
  armiesToPlace: number;
  /** What was placed in this phase, oldest first, so that it can be undone. */
  placements: Placement[];
  /** Set only in the occupy phase. */
  conquest: Conquest | null;
  /** Whether the current player has earned a card this turn. */
  conqueredThisTurn: boolean;

  /** Cards are drawn from the end of the list. */
  deck: Card[];
  discard: Card[];
  /** Card trades made so far, by everyone. Sets the value of the next trade. */
  tradeCount: number;

  /** Null until the game is over. */
  winner: number | null;
}

// ---------------------------------------------------------------------------
// Actions: what a player can do
// ---------------------------------------------------------------------------

/**
 * A union of object shapes, told apart by `type`. After checking `action.type`,
 * TypeScript knows which other fields exist, much like `match` on dataclasses in Python.
 */
export type Action =
  | { type: 'place'; player: number; territory: TerritoryId; count: number }
  /** Takes back the latest placement in this phase. */
  | { type: 'undoPlacement'; player: number }
  /**
   * Trades in three cards, given by id. If more than one shows a territory the player
   * owns, the first one listed gets the extra armies.
   */
  | { type: 'trade'; player: number; cards: string[] }
  | {
      type: 'attack';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
      dice: number;
    }
  /** Attacks with the most dice, over and over, until one side can't go on. */
  | { type: 'blitz'; player: number; from: TerritoryId; to: TerritoryId }
  /** Sets how many armies move into a conquered territory, counting the minimum. */
  | { type: 'occupy'; player: number; count: number }
  /** Moves armies between two owned territories, which ends the turn. */
  | {
      type: 'fortify';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
      count: number;
    }
  | { type: 'endPhase'; player: number }
  /** Goes back from fortify to attack. Nothing has happened in between. */
  | { type: 'returnToAttack'; player: number };

interface CountRange {
  minCount: number;
  maxCount: number;
}

/**
 * One valid move, as listed by legalActions. It looks like an Action, except that moves
 * with an army count give the allowed range instead of one entry per possible number.
 */
export type LegalAction =
  // Exclude<...> means "every Action except the ones that have a count".
  | Exclude<Action, { count: number }>
  | ({ type: 'place'; player: number; territory: TerritoryId } & CountRange)
  | ({ type: 'occupy'; player: number } & CountRange)
  | ({
      type: 'fortify';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
    } & CountRange);

// ---------------------------------------------------------------------------
// Events: what happened, for animations and the battle log
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'turnStarted'; player: number; round: number; armies: number }
  | { type: 'phaseChanged'; player: number; phase: Phase }
  | { type: 'armiesPlaced'; player: number; territory: TerritoryId; count: number }
  | { type: 'placementUndone'; player: number; territory: TerritoryId; count: number }
  | {
      type: 'cardsTraded';
      player: number;
      cards: Card[];
      armies: number;
      /** The territory that got the extra armies, if any. */
      bonusTerritory: TerritoryId | null;
    }
  | {
      type: 'diceRolled';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
      /** Both rolls are sorted, highest first. */
      attackerDice: number[];
      defenderDice: number[];
      attackerLosses: number;
      defenderLosses: number;
    }
  | {
      type: 'territoryConquered';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
      previousOwner: number;
    }
  | {
      type: 'armiesMoved';
      player: number;
      from: TerritoryId;
      to: TerritoryId;
      count: number;
    }
  | { type: 'playerEliminated'; player: number; by: number; cardsTaken: number }
  /** Doesn't say which card, because hands are private. */
  | { type: 'cardDrawn'; player: number }
  | { type: 'gameWon'; player: number };

/** What applyAction gives back. */
export interface ActionResult {
  state: GameState;
  events: GameEvent[];
}
