import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getMap, type GameState } from '../../src/core';
import { allCards, newGame, seats } from '../helpers/game';

const ISLET = getMap('islet');

const armiesOf = (state: GameState, player: number) =>
  Object.values(state.territories)
    .filter((territory) => territory.owner === player)
    .reduce((sum, territory) => sum + territory.armies, 0);

const territoriesOf = (state: GameState, player: number) =>
  Object.values(state.territories).filter((territory) => territory.owner === player)
    .length;

describe('createGame', () => {
  // The rules give 35, 30, 25 and 20 armies on 42 territories. Islet has 12.
  it.each([
    [3, 10],
    [4, 9],
    [5, 7],
    [6, 6],
  ])('gives each of %i players %i armies on Islet', (count, armies) => {
    const state = newGame(count);
    expect(state.players).toHaveLength(count);
    state.players.forEach((_, player) => expect(armiesOf(state, player)).toBe(armies));
  });

  it('uses the full amounts on a map of 42 territories', () => {
    // Pretending the numbers were written for 12 territories switches the scaling off.
    const state = newGame(3, 1, { startingArmiesMapSize: 12 });
    expect(armiesOf(state, 0)).toBe(35);
  });

  it.each([2, 3, 4, 5, 6])('deals territories evenly to %i players', (count) => {
    const state = newGame(count);
    const counts = state.players.map((_, player) => territoriesOf(state, player));
    expect(counts.reduce((a, b) => a + b)).toBe(12);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it('adds a Neutral side to a two-player game', () => {
    const state = newGame(2);
    expect(state.players.map((player) => player.kind)).toEqual([
      'human',
      'human',
      'neutral',
    ]);
    // The second player gets 3 extra armies on 42 territories, which is 1 on Islet.
    expect([0, 1, 2].map((player) => armiesOf(state, player))).toEqual([11, 12, 11]);
  });

  it('gives the second of two players 3 extra armies on the real map', () => {
    for (let seed = 0; seed < 20; seed++) {
      const state = createGame({ mapId: 'meridian-world', seats: seats(2), seed });
      const armies = [0, 1, 2].map((player) => armiesOf(state, player));
      expect(armies).toEqual([38, 41, 38]);
    }
  });

  it('puts the seats in a random order that depends on the seed', () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 50; seed++) {
      orders.add(
        newGame(3, seed)
          .players.map((player) => player.name)
          .join(),
      );
    }
    expect(orders.size).toBe(6);
  });

  it('places more armies on borders than inside', () => {
    // Give the starting armies a lot of room, so the weighting is easy to measure.
    let border = 0;
    let borderCount = 0;
    let inside = 0;
    let insideCount = 0;
    for (let seed = 0; seed < 200; seed++) {
      const state = newGame(3, seed, { startingArmiesMapSize: 12 });
      const neighborsOf = new Map(
        ISLET.territories.map((territory) => [territory.id, territory.neighbors]),
      );
      for (const [id, { owner, armies }] of Object.entries(state.territories)) {
        const isBorder = neighborsOf
          .get(id)!
          .some((neighbor) => state.territories[neighbor]!.owner !== owner);
        if (isBorder) {
          border += armies;
          borderCount += 1;
        } else {
          inside += armies;
          insideCount += 1;
        }
      }
    }
    expect(insideCount).toBeGreaterThan(20);
    expect(border / borderCount).toBeGreaterThan(1.5 * (inside / insideCount));
  });

  it('makes one card per territory in equal suits, plus 2 wild cards', () => {
    const cards = allCards(newGame(3));
    const count = (suit: string) => cards.filter((card) => card.suit === suit).length;
    expect(cards).toHaveLength(14);
    expect(['sun', 'moon', 'star', 'wild'].map(count)).toEqual([4, 4, 4, 2]);
    expect(new Set(cards.map((card) => card.id)).size).toBe(14);
  });

  it("starts on the first player's reinforce phase", () => {
    const state = newGame(3);
    expect(state).toMatchObject({
      phase: 'reinforce',
      currentPlayer: 0,
      round: 1,
      winner: null,
      conquest: null,
      tradeCount: 0,
    });
    expect(state.armiesToPlace).toBeGreaterThanOrEqual(3);
  });

  it('gives the same game for the same seed, and survives JSON', () => {
    const state = newGame(4, 99);
    expect(newGame(4, 99)).toStrictEqual(state);
    expect(newGame(4, 100)).not.toEqual(state);
    expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
  });

  it('rejects impossible seats', () => {
    const start = (list: ReturnType<typeof seats>) => () =>
      createGame({ mapId: 'islet', seats: list, seed: 1 });
    expect(start(seats(1))).toThrow(/2 to 6/);
    expect(start([...seats(6), ...seats(1)])).toThrow(/2 to 6/);
    expect(start([...seats(2), ...seats(1)])).toThrow(/colou?r/);
  });
});

describe('manual setup', () => {
  it('has players place one army each in turn, then starts the game', () => {
    let state = newGame(3, 1, { manualSetup: true });
    expect(state).toMatchObject({ phase: 'setup', currentPlayer: 0, armiesToPlace: 1 });
    // 10 armies each, 4 of them already on the board.
    expect(Object.values(state.territories).every(({ armies }) => armies === 1)).toBe(
      true,
    );

    const order: number[] = [];
    while (state.phase === 'setup') {
      const player = state.currentPlayer;
      order.push(player);
      const own = Object.keys(state.territories).find(
        (id) => state.territories[id]!.owner === player,
      )!;
      state = applyAction(state, {
        type: 'place',
        player,
        territory: own,
        count: 1,
      }).state;
    }
    expect(order).toHaveLength(18);
    expect(order.slice(0, 6)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(state).toMatchObject({ phase: 'reinforce', currentPlayer: 0, round: 1 });
    expect([0, 1, 2].map((player) => armiesOf(state, player))).toEqual([10, 10, 10]);
  });

  it("places Neutral's armies automatically", () => {
    const state = newGame(2, 1, { manualSetup: true });
    expect(armiesOf(state, 2)).toBe(11);
    expect(armiesOf(state, 0)).toBe(4);
    expect(state.players.map((player) => player.setupArmies)).toEqual([7, 8, 0]);
  });

  it('lets the second of two players place their extra army last', () => {
    let state = newGame(2, 1, { manualSetup: true });
    const order: number[] = [];
    while (state.phase === 'setup') {
      const player = state.currentPlayer;
      order.push(player);
      const territory = Object.keys(state.territories).find(
        (id) => state.territories[id]!.owner === player,
      )!;
      state = applyAction(state, { type: 'place', player, territory, count: 1 }).state;
    }
    expect(order).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1]);
    expect(state).toMatchObject({ phase: 'reinforce', currentPlayer: 0, round: 1 });
    expect([0, 1].map((player) => armiesOf(state, player))).toEqual([11, 12]);
  });
});
