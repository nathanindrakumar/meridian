/** Plays bots against each other and reports the results. */
import {
  applyAction,
  chooseAction,
  createGame,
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
}

export interface SeatResult {
  difficulty: Difficulty;
  /** Place in the turn order, starting at 1. It is drawn at random for each game. */
  turn: number;
  /** Territories held at the end. */
  territories: number;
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
}

/** Games still going after this many rounds are recorded as having no winner. */
const MAX_ROUNDS = 1000;

const COLORS: PlayerColor[] = ['blue', 'vermillion', 'green', 'orange', 'purple', 'sky'];

/** Plays every game. The same options always give the same results. */
export function simulate({ games, players, map, seed }: SimOptions): GameResult[] {
  const seeds = { rng: seed };
  const results: GameResult[] = [];
  for (let game = 1; game <= games; game++) {
    results.push(playGame(game, nextUint32(seeds), map, players));
  }
  return results;
}

function playGame(
  game: number,
  seed: number,
  map: string,
  players: Difficulty[],
): GameResult {
  const seats = players.map((difficulty, index): Seat => ({
    name: `Seat ${index + 1}`,
    color: COLORS[index] ?? 'blue',
    kind: 'ai',
    difficulty,
  }));

  let state = createGame({ mapId: map, seats, seed });
  let actions = 0;
  while (state.phase !== 'gameOver' && state.round <= MAX_ROUNDS) {
    state = applyAction(state, chooseAction(state)).state;
    actions += 1;
  }

  // The game shuffles the turn order, so find each seat again by its colour.
  const turnOf = (seat: Seat) => state.players.findIndex((p) => p.color === seat.color);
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
  };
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
  return lines.join('\n');
}
