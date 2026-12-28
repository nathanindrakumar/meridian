import { describe, expect, it } from 'vitest';
import {
  applyAction,
  legalActions,
  reinforcementsFor,
  type Action,
  type GameState,
} from '../../src/core';
import { play, position } from '../helpers/game';

const end = (player: number): Action => ({ type: 'endPhase', player });
const goBack = (player: number): Action => ({ type: 'returnToAttack', player });

/** The board where player 0 owns exactly `ids`, with 1 army on each. */
const owning = (ids: string[], changes: Partial<GameState> = {}) =>
  position(3, Object.fromEntries(ids.map((id) => [id, [0, 1]])), changes);

describe('reinforcement armies', () => {
  it.each([
    ['the minimum with 1 territory', ['i01'], 3],
    ['a continent bonus of 2', ['i01', 'i02', 'i03', 'i04'], 5],
    ['a continent bonus of 3', ['i05', 'i06', 'i07', 'i08'], 6],
    ['nothing for part of a continent', ['i01', 'i02', 'i03', 'i05', 'i06', 'i07'], 3],
    [
      'one third of 10, rounded down, plus 2 bonuses',
      ['i01', 'i02', 'i03', 'i04', 'i05', 'i06', 'i07', 'i08', 'i09', 'i10'],
      3 + 2 + 3,
    ],
  ])('%s', (_name, ids, expected) => {
    expect(reinforcementsFor(owning(ids), 0)).toBe(expected);
  });

  it('gives one army per 3 territories above the minimum', () => {
    // 11 territories at one army per 2 is 5, plus the bonuses for two whole continents.
    const state = owning(
      ['i01', 'i02', 'i03', 'i04', 'i05', 'i06', 'i07', 'i08', 'i09', 'i10', 'i11'],
      {},
    );
    state.rules.territoriesPerArmy = 2;
    expect(reinforcementsFor(state, 0)).toBe(5 + 2 + 3);
  });
});

describe('placing armies', () => {
  const start = () => owning(['i01', 'i02'], { phase: 'reinforce', armiesToPlace: 5 });
  const place = (territory: string, count: number): Action => ({
    type: 'place',
    player: 0,
    territory,
    count,
  });

  it('adds the armies and can be undone, latest first', () => {
    const placed = play(start(), place('i01', 2), place('i02', 3)).state;
    expect(placed.armiesToPlace).toBe(0);
    expect(placed.territories.i01!.armies).toBe(3);

    const undo: Action = { type: 'undoPlacement', player: 0 };
    const once = applyAction(placed, undo).state;
    expect(once.territories.i02!.armies).toBe(1);
    expect(once.armiesToPlace).toBe(3);
    const twice = applyAction(once, undo).state;
    expect(twice).toStrictEqual(start());
    expect(() => applyAction(twice, undo)).toThrow(
      expect.objectContaining({ code: 'nothing-to-undo' }),
    );
  });

  it('must finish before attacking, and cannot be undone afterwards', () => {
    const partly = applyAction(start(), place('i01', 4)).state;
    expect(() => applyAction(partly, end(0))).toThrow(
      expect.objectContaining({ code: 'armies-unplaced' }),
    );
    const attacking = play(partly, place('i01', 1), end(0)).state;
    expect(attacking.phase).toBe('attack');
    expect(attacking.placements).toEqual([]);
  });

  it.each([
    ['someone else’s territory', place('i05', 1), 'not-your-territory'],
    ['an unknown territory', place('i99', 1), 'unknown-territory'],
    ['a built-in object key', place('constructor', 1), 'unknown-territory'],
    ['too many armies', place('i01', 6), 'bad-count'],
    ['no armies', place('i01', 0), 'bad-count'],
    ['a negative number', place('i01', -1), 'bad-count'],
    ['part of an army', place('i01', 1.5), 'bad-count'],
  ])('rejects %s', (_name, action, code) => {
    expect(() => applyAction(start(), action)).toThrow(expect.objectContaining({ code }));
  });
});

describe('fortify', () => {
  // Player 0 holds the chain i01 - i03 - i05 - i07, and i12 on its own.
  const chain = (changes: Partial<GameState> = {}) =>
    position(
      3,
      { i01: [0, 5], i03: [0, 1], i05: [0, 1], i07: [0, 1], i12: [0, 1] },
      { phase: 'fortify', ...changes },
    );
  const move = (from: string, to: string, count: number): Action => ({
    type: 'fortify',
    player: 0,
    from,
    to,
    count,
  });

  it('moves along a chain of owned territories, then ends the turn', () => {
    const { state, events } = applyAction(chain(), move('i01', 'i07', 4));
    expect(state.territories.i01!.armies).toBe(1);
    expect(state.territories.i07!.armies).toBe(5);
    expect(state).toMatchObject({ phase: 'reinforce', currentPlayer: 1 });
    expect(events.map((event) => event.type)).toEqual(['armiesMoved', 'turnStarted']);
  });

  it('allows only one step under the classic rule', () => {
    const state = chain();
    state.rules.fortify = 'adjacent';
    expect(() => applyAction(state, move('i01', 'i07', 1))).toThrow(
      expect.objectContaining({ code: 'not-connected' }),
    );
    expect(applyAction(state, move('i01', 'i03', 1)).state.territories.i03!.armies).toBe(
      2,
    );
    const targets = legalActions(state).flatMap((m) =>
      m.type === 'fortify' ? [m.to] : [],
    );
    expect(targets).toEqual(['i03']);
  });

  it('lists every reachable territory under the connected rule', () => {
    expect(legalActions(chain())).toEqual([
      ...['i03', 'i05', 'i07'].map((to) => ({
        type: 'fortify',
        player: 0,
        from: 'i01',
        to,
        minCount: 1,
        maxCount: 4,
      })),
      end(0),
      goBack(0),
    ]);
  });

  it.each([
    ['leaving no army behind', move('i01', 'i03', 5), 'bad-count'],
    ['moving nothing', move('i01', 'i03', 0), 'bad-count'],
    ['a territory cut off by an opponent', move('i01', 'i12', 1), 'not-connected'],
    ['staying put', move('i01', 'i01', 1), 'not-connected'],
    ['moving into enemy land', move('i01', 'i02', 1), 'not-your-territory'],
    ['moving enemy armies', move('i02', 'i01', 1), 'not-your-territory'],
  ])('rejects %s', (_name, action, code) => {
    expect(() => applyAction(chain(), action)).toThrow(expect.objectContaining({ code }));
  });

  it('can be skipped', () => {
    expect(applyAction(chain(), end(0)).state).toMatchObject({
      phase: 'reinforce',
      currentPlayer: 1,
    });
  });
});

describe('going back from fortify to attack', () => {
  const attacking = () =>
    position(
      3,
      { i01: [0, 5], i03: [0, 1] },
      { phase: 'attack', conqueredThisTurn: true },
    );

  it('leads to exactly the position before, as often as you like', () => {
    const { state, events } = play(attacking(), end(0), goBack(0));
    expect(state).toStrictEqual(attacking());
    expect(events.at(-1)).toEqual({ type: 'phaseChanged', player: 0, phase: 'attack' });
    expect(play(state, end(0), goBack(0)).state).toStrictEqual(attacking());
  });

  it('is too late once armies have moved, because that ends the turn', () => {
    const move: Action = { type: 'fortify', player: 0, from: 'i01', to: 'i03', count: 1 };
    const { state } = play(attacking(), end(0), move);
    expect(() => applyAction(state, goBack(0))).toThrow(
      expect.objectContaining({ code: 'out-of-turn' }),
    );
  });

  it.each(['setup', 'reinforce', 'attack', 'occupy', 'spoils'] as const)(
    'is not allowed in the %s phase',
    (phase) => {
      const state = position(3, { i01: [0, 5] }, { phase });
      expect(() => applyAction(state, goBack(0))).toThrow(
        expect.objectContaining({ code: 'wrong-phase' }),
      );
    },
  );
});

describe('turn order', () => {
  it('starts the next turn with fresh armies and a new round after the last player', () => {
    const state = position(
      3,
      { i01: [0, 1], i05: [1, 1] },
      { phase: 'fortify', currentPlayer: 2, round: 4 },
    );
    const { state: next, events } = applyAction(state, end(2));
    expect(next).toMatchObject({
      phase: 'reinforce',
      currentPlayer: 0,
      round: 5,
      armiesToPlace: 3,
    });
    expect(events).toEqual([{ type: 'turnStarted', player: 0, round: 5, armies: 3 }]);
  });

  it('skips players who are out, and Neutral', () => {
    // Player 1 has no territories. In a two-player game, player 2 is Neutral.
    const three = position(3, { i01: [0, 1] }, { phase: 'fortify' });
    three.players[1]!.alive = false;
    expect(applyAction(three, end(0)).state.currentPlayer).toBe(2);

    const two = position(
      2,
      { i01: [0, 1], i05: [1, 1] },
      { phase: 'fortify', currentPlayer: 1 },
    );
    expect(applyAction(two, end(1)).state.currentPlayer).toBe(0);
  });

  it.each<[Partial<GameState>, Action, string]>([
    [{ phase: 'attack' }, end(1), 'out-of-turn'],
    [
      { phase: 'attack' },
      { type: 'place', player: 0, territory: 'i01', count: 1 },
      'wrong-phase',
    ],
    [
      { phase: 'reinforce' },
      { type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 1 },
      'wrong-phase',
    ],
    [
      { phase: 'attack' },
      { type: 'fortify', player: 0, from: 'i01', to: 'i03', count: 1 },
      'wrong-phase',
    ],
    [{ phase: 'attack' }, { type: 'occupy', player: 0, count: 1 }, 'wrong-phase'],
    [{ phase: 'attack' }, { type: 'trade', player: 0, cards: [] }, 'wrong-phase'],
    [{ phase: 'gameOver', winner: 0 }, end(0), 'game-over'],
  ])('in %o, rejects %o', (changes, action, code) => {
    const state = position(3, { i01: [0, 5] }, changes);
    expect(() => applyAction(state, action)).toThrow(expect.objectContaining({ code }));
  });
});
