import { describe, expect, it } from 'vitest';
import { parseOptions } from '../../sim/options';
import { simulate, summarize, toCsv, type SimOptions } from '../../sim/simulate';

const options = (changes: Partial<SimOptions> = {}): SimOptions => ({
  games: 20,
  players: ['normal', 'easy', 'easy'],
  map: 'islet',
  seed: 42,
  ...changes,
});

describe('command line options', () => {
  it('reads every option', () => {
    const args =
      '--games 50 --players normal,easy --map islet --seed 7 --out results.csv'.split(
        ' ',
      );
    expect(parseOptions(args)).toEqual({
      games: 50,
      players: ['normal', 'easy'],
      map: 'islet',
      seed: 7,
      out: 'results.csv',
    });
  });

  it('has defaults, and writes no file unless asked', () => {
    expect(parseOptions([])).toEqual({
      games: 1000,
      players: ['normal', 'easy'],
      map: 'meridian-world',
      seed: 1,
      out: null,
    });
  });

  it.each([
    [['--games', '0'], /games/],
    [['--games', 'lots'], /games/],
    [['--seed', '1.5'], /seed/],
    [['--players', 'normal'], /2 to 6/],
    [['--players', 'normal,genius'], /genius/],
    [['--players', 'hard,easy'], /Milestone 7/],
    [['--map', 'atlantis'], /atlantis/],
    [['--speed', '9'], /speed/],
  ])('rejects %j', (args, message) => {
    expect(() => parseOptions(args)).toThrow(message);
  });
});

describe('simulating', () => {
  it('plays every game to the end, and the same way each time', () => {
    const results = simulate(options());
    expect(results).toHaveLength(20);
    for (const game of results) {
      expect(game.winner).not.toBeNull();
      expect(game.seats).toHaveLength(3);
      expect(game.seats[game.winner!]!.territories).toBe(12);
      expect(game.seats.map((seat) => seat.turn).sort()).toEqual([1, 2, 3]);
    }
    expect(simulate(options())).toEqual(results);
    expect(simulate(options({ seed: 43 }))).not.toEqual(results);
  });

  it('records who held each continent first, and for how much of the game', () => {
    // Two-player games also have Neutral, which never counts as a holder. In one of the
    // games from this seed, it starts with a whole continent.
    const duels = simulate(options({ seed: 67, games: 5, players: ['normal', 'easy'] }));
    for (const game of [...simulate(options()), ...duels]) {
      expect(game.continents.map((c) => c.name)).toEqual([
        'Highmoor',
        'Westfen',
        'Eastmere',
      ]);
      for (const { firstHolder, held } of game.continents) {
        expect(held).toBeGreaterThanOrEqual(0);
        expect(held).toBeLessThanOrEqual(1);
        // Someone held it exactly when there is a first holder.
        expect(held > 0).toBe(firstHolder !== null);
        if (firstHolder !== null) expect([0, 1, 2]).toContain(firstHolder);
      }
    }
  });

  it('tells the first holder from the last', () => {
    const results = simulate(options());
    const all = results.flatMap(({ winner, continents }) =>
      continents.map((c) => ({ ...c, winner })),
    );
    // The winner ends up with everything, but often someone else got there first.
    expect(all.some((c) => c.firstHolder !== c.winner)).toBe(true);
    // Nobody starts with a whole continent, so none is held all game long.
    expect(all.every((c) => c.held < 1)).toBe(true);
  });

  it('sums up the continents', () => {
    const report = summarize(simulate(options()));
    expect(report).toMatch(/Highmoor +2 +\d+\.\d% +\d+\.\d%/);
  });

  it('writes one CSV row per game, with one group of columns per seat', () => {
    const lines = toCsv(simulate(options({ games: 3 })))
      .trimEnd()
      .split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      'game,seed,map,winner_seat,winner_difficulty,rounds,actions,' +
        'seat1_difficulty,seat1_turn,seat1_territories,' +
        'seat2_difficulty,seat2_turn,seat2_territories,' +
        'seat3_difficulty,seat3_turn,seat3_territories,' +
        'neutral_territories',
    );
    for (const line of lines) expect(line.split(',')).toHaveLength(17);
    expect(lines[1]).toMatch(
      /^1,\d+,islet,[123],(normal|easy),\d+,\d+,normal,[123],\d+,/,
    );
  });

  it('sums up wins by difficulty and by turn order', () => {
    const results = simulate(options());
    const summary = summarize(results);
    const wins = (difficulty: string) =>
      results.filter((game) => game.seats[game.winner!]!.difficulty === difficulty)
        .length;
    expect(summary).toContain('20 games');
    expect(summary).toMatch(new RegExp(`normal +${wins('normal')} `));
    expect(summary).toMatch(new RegExp(`easy +${wins('easy')} `));
  });
});

it('Normal beats Easy in at least 80% of 1,000 one-on-one games', () => {
  const results = simulate(options({ games: 1000, players: ['normal', 'easy'] }));
  const wins = results.filter((game) => game.winner === 0).length;
  expect(wins).toBeGreaterThanOrEqual(800);
});
