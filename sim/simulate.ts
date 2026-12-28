/** Plays bots against each other and reports the results. */
import {
  applyAction,
  chooseAction,
  createGame,
  getMap,
  type AIWeights,
  type Difficulty,
  type GameState,
  type PlayerColor,
  type Seat,
} from '../src/core';
import { nextUint32 } from '../src/core/rng';

export interface SimOptions {
  games: number;
  /** One difficulty per seat. */
  players: Difficulty[];
  map: string;
  seed: number;
  /** Weights for Hard bots to try out, by seat. Seats without any use the real ones. */
  weights?: (AIWeights | undefined)[];
}

export interface SeatResult {
  difficulty: Difficulty;
  /** Place in the turn order, starting at 1. It is drawn at random for each game. */
  turn: number;
  /** Territories held at the end. */
  territories: number;
}

export interface ContinentResult {
  name: string;
  bonus: number;
  /** The first seat to own it all at the end of a turn, or null if nobody ever did. */
  firstHolder: number | null;
  /** The share of all turns that ended with it in one player's hands, from 0 to 1. */
  held: number;
}

export interface GameResult {
  game: number;
  /** Recreates this one game. */
  seed: number;
  map: string;
  /** Position in `seats`, or null if nobody had won by the round limit. */
  winner: number | null;
  rounds: number;
  actions: number;
  seats: SeatResult[];
  /** Territories held by Neutral, in two-player games. */
  neutral: number;
  continents: ContinentResult[];
}

/** Games still going after this many rounds are recorded as having no winner. */
const MAX_ROUNDS = 1000;

const COLORS: PlayerColor[] = ['blue', 'vermillion', 'green', 'orange', 'purple', 'sky'];

/** Plays every game. The same options always give the same results. */
export function simulate(options: SimOptions): GameResult[] {
  const { games, players, map, seed, weights = [] } = options;
  const seeds = { rng: seed };
  const results: GameResult[] = [];
  for (let game = 1; game <= games; game++) {
    results.push(playGame(game, nextUint32(seeds), map, players, weights));
  }
  return results;
}

function playGame(
  game: number,
  seed: number,
  map: string,
  players: Difficulty[],
  weights: (AIWeights | undefined)[],
): GameResult {
  const seats = players.map((difficulty, index): Seat => ({
    name: `Seat ${index + 1}`,
    color: COLORS[index] ?? 'blue',
    kind: 'ai',
    difficulty,
  }));

  let state = createGame({ mapId: map, seats, seed });
  // The game shuffles the turn order, so find each seat again by its colour.
  const turnOf = (seat: Seat) => state.players.findIndex((p) => p.color === seat.color);
  const weightsOf = state.players.map((_, player) =>
    weights.find((_, index) => turnOf(seats[index] as Seat) === player),
  );
  let actions = 0;
  let turns = 0;
  const { continents, territories } = getMap(map);
  const tallies = continents.map(({ id }) => ({
    members: territories.filter((t) => t.continent === id).map((t) => t.id),
    firstHolder: -1,
    turnsHeld: 0,
  }));

  while (state.phase !== 'gameOver' && state.round <= MAX_ROUNDS) {
    const player = state.currentPlayer;
    state = applyAction(state, chooseAction(state, weightsOf[player])).state;
    actions += 1;
    if (state.currentPlayer === player && state.phase !== 'gameOver') continue;

    // The turn just ended, so see who holds what.
    turns += 1;
    for (const tally of tallies) {
      const holder = soleOwner(state, tally.members);
      if (holder === null) continue;
      tally.turnsHeld += 1;
      if (tally.firstHolder === -1) tally.firstHolder = holder;
    }
  }

  const winner = seats.findIndex((seat) => turnOf(seat) === state.winner);
  return {
    game,
    seed,
    map,
    winner: winner === -1 ? null : winner,
    rounds: state.round,
    actions,
    seats: seats.map((seat, index) => ({
      difficulty: players[index] ?? 'normal',
      turn: turnOf(seat) + 1,
      territories: countTerritories(state, turnOf(seat)),
    })),
    neutral: countTerritories(
      state,
      state.players.findIndex((player) => player.kind === 'neutral'),
    ),
    continents: continents.map(({ name, bonus }, index) => {
      const { firstHolder = -1, turnsHeld = 0 } = tallies[index] ?? {};
      const seat = seats.findIndex((each) => turnOf(each) === firstHolder);
      return {
        name,
        bonus,
        firstHolder: seat === -1 ? null : seat,
        held: turnsHeld / Math.max(1, turns),
      };
    }),
  };
}

/** The player who owns all of these territories, or null. Neutral doesn't count. */
function soleOwner(state: GameState, ids: string[]): number | null {
  const owners = new Set(ids.map((id) => state.territories[id]?.owner));
  const [owner] = owners;
  if (owners.size !== 1 || owner === undefined) return null;
  return state.players[owner]?.kind === 'neutral' ? null : owner;
}

function countTerritories(state: GameState, player: number): number {
  return Object.values(state.territories).filter(({ owner }) => owner === player).length;
}

/** One row per game, ready for pandas or R. Seats and turns count from 1. */
export function toCsv(results: GameResult[]): string {
  const seatCount = results[0]?.seats.length ?? 0;
  const header = ['game', 'seed', 'map', 'winner_seat', 'winner_difficulty'];
  header.push('rounds', 'actions');
  for (let seat = 1; seat <= seatCount; seat++) {
    header.push(`seat${seat}_difficulty`, `seat${seat}_turn`, `seat${seat}_territories`);
  }
  header.push('neutral_territories');

  const rows = results.map((result) => {
    const { winner } = result;
    return [
      result.game,
      result.seed,
      result.map,
      // Left empty when nobody won, which pandas and R both read as missing.
      winner === null ? '' : winner + 1,
      winner === null ? '' : result.seats[winner]?.difficulty,
      result.rounds,
      result.actions,
      ...result.seats.flatMap((seat) => [seat.difficulty, seat.turn, seat.territories]),
      result.neutral,
    ].join(',');
  });
  return [header.join(','), ...rows].join('\n') + '\n';
}

/** A short report for the terminal. */
export function summarize(results: GameResult[]): string {
  const finished = results.filter((result) => result.winner !== null);
  const percent = (part: number, whole: number) =>
    whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`;
  const average = (numbers: number[]) =>
    (numbers.reduce((sum, n) => sum + n, 0) / Math.max(1, numbers.length)).toFixed(1);

  const seats = results[0]?.seats ?? [];
  const winners = finished.flatMap(({ winner, seats: s }) => s[winner ?? -1] ?? []);
  const lines = [
    `${results.length} games, ${results.length - finished.length} without a winner`,
    `Average length: ${average(results.map((r) => r.rounds))} rounds, ` +
      `${average(results.map((r) => r.actions))} actions`,
    '',
    'Difficulty    Wins   Share   Fair share',
  ];
  for (const level of new Set(seats.map((seat) => seat.difficulty))) {
    const wins = winners.filter((seat) => seat.difficulty === level).length;
    const seatsHeld = seats.filter((seat) => seat.difficulty === level).length;
    lines.push(
      level.padEnd(10) +
        String(wins).padStart(8) +
        percent(wins, results.length).padStart(8) +
        percent(seatsHeld, seats.length).padStart(13),
    );
  }

  lines.push('', 'Turn order    Wins   Share   Fair share');
  for (let turn = 1; turn <= seats.length; turn++) {
    const wins = winners.filter((seat) => seat.turn === turn).length;
    lines.push(
      String(turn).padEnd(10) +
        String(wins).padStart(8) +
        percent(wins, results.length).padStart(8) +
        percent(1, seats.length).padStart(13),
    );
  }

  // Balanced continents give their first owner a similar chance of winning.
  lines.push('', 'Continent    Bonus    Held   First owner wins');
  results[0]?.continents.forEach(({ name, bonus }, index) => {
    const taken = results.flatMap(({ winner, continents }) => {
      const first = continents[index]?.firstHolder ?? null;
      return first === null ? [] : [first === winner];
    });
    const held = results.map((result) => 100 * (result.continents[index]?.held ?? 0));
    lines.push(
      name.padEnd(13) +
        String(bonus).padStart(5) +
        `${average(held)}%`.padStart(8) +
        percent(taken.filter(Boolean).length, taken.length).padStart(19),
    );
  });
  return lines.join('\n');
}
