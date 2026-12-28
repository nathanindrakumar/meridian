import { describe, expect, it } from 'vitest';
import {
  battleOdds,
  chooseAction,
  DEFAULT_RULES,
  HARD_WEIGHTS,
  type Action,
  type GameState,
} from '../../src/core';
import { winChances } from '../../src/core/ai/odds';
import { makeScorer, toBoard } from '../../src/core/ai/value';
import { giveCards, position } from '../helpers/game';

type Board = Parameters<typeof position>[1];

/** What Hard does in a position where player 0 is to move. */
const hard = (state: GameState): Action =>
  chooseAction({
    ...state,
    players: state.players.map((player) =>
      player.kind === 'neutral' ? player : { ...player, kind: 'ai', difficulty: 'hard' },
    ),
  });

/** How much player 0 likes a position. */
const score = (state: GameState, weights = HARD_WEIGHTS) =>
  makeScorer(state, weights)(toBoard(state));

describe('the score of a position', () => {
  /** Scores two versions of a board, with everything else the same. */
  const better = (good: Board, bad: Board, changes: Partial<GameState> = {}) =>
    expect(score(position(3, good, changes))).toBeGreaterThan(
      score(position(3, bad, changes)),
    );
  const highmoor: Board = { i01: [0, 2], i02: [0, 2], i03: [0, 4], i04: [0, 4] };

  it('goes up with armies, land and a whole continent', () => {
    better({ ...highmoor, i03: [0, 6] }, highmoor);
    better({ ...highmoor, i05: [0, 1] }, highmoor);
    better(highmoor, { ...highmoor, i01: [1, 2] });
  });

  it('goes down when a border is weak', () => {
    // The same number of armies, on the border or behind it.
    const border = { i01: [0, 1], i02: [0, 1], i03: [0, 5], i04: [0, 5] } as Board;
    const behind = { i01: [0, 5], i02: [0, 5], i03: [0, 1], i04: [0, 1] } as Board;
    better({ ...border, i05: [1, 6] }, { ...behind, i05: [1, 6] });
  });

  it('is not afraid of Neutral', () => {
    const next = (armies: number) => {
      const state = position(2, { ...highmoor, i12: [1, 9] });
      state.territories.i05!.armies = armies;
      return score(state);
    };
    expect(next(30)).toBe(next(1));
  });

  it('goes up with cards, but only the number of cards counts', () => {
    const state = position(3, highmoor);
    const one = score(giveCards(state, 0, ['i01']));
    expect(one).toBeCloseTo(score(state) + HARD_WEIGHTS.cards);
    expect(score(giveCards(state, 0, ['wild-1']))).toBe(one);
  });

  /** The part of the score that is about the strength of the opponents. */
  const threat = (state: GameState, board = toBoard(state)) =>
    makeScorer(state, { ...HARD_WEIGHTS, threat: 0 })(board) -
    makeScorer(state, HARD_WEIGHTS)(board);

  it('fears one strong opponent more than two weaker ones', () => {
    // Players 1 and 2 have four territories each, and 20 armies between them.
    const split = (one: number, two: number) => {
      const first: Board = { i05: [1, 1], i06: [1, 1], i09: [1, 1], i10: [1, one - 3] };
      return position(3, { ...highmoor, ...first, i12: [2, two - 3] });
    };
    const equal = split(10, 10);
    const leader = split(16, 4);
    expect(threat(leader)).toBeGreaterThan(threat(equal));
  });

  it('cares half as much about hurting an opponent when there are two of them', () => {
    const state = position(3, highmoor);
    const two = threat(state);
    state.players[1]!.alive = false;
    expect(threat(state)).toBeCloseTo(2 * two);
  });

  it('likes armies on the border, and land in the same continent', () => {
    // The neighbours are Neutral, so nothing is in danger.
    const quiet = (board: Board) => score(position(2, { ...board, i12: [1, 9] }));
    expect(quiet({ ...highmoor, i03: [0, 9] })).toBeGreaterThan(
      quiet({ ...highmoor, i01: [0, 7] }),
    );
    expect(quiet({ i01: [0, 1], i02: [0, 1], i03: [0, 1] })).toBeGreaterThan(
      quiet({ i01: [0, 1], i05: [0, 1], i09: [0, 1] }),
    );
  });

  it('sees less danger once an opponent is knocked out, not more', () => {
    const state = position(4, { ...highmoor, i05: [1, 1], i06: [2, 1] });
    const after = toBoard(state);
    after.owner[after.graph.indexOf.get('i05')!] = 0;
    expect(threat(state, after)).toBeLessThan(threat(state));
  });

  it('puts winning above everything', () => {
    const all = Object.fromEntries(
      Object.keys(position(3, {}).territories).map((id) => [id, [0, 1]]),
    ) as Board;
    expect(score(position(3, all))).toBeGreaterThan(1000);
    // Nine of the 12 territories are enough in a quick game.
    const most = { ...all, i10: [1, 9], i11: [1, 9], i12: [1, 9] } as Board;
    const quick = { rules: { ...DEFAULT_RULES, winPercent: 70 } };
    expect(score(position(3, most))).toBeLessThan(1000);
    expect(score(position(3, most, quick))).toBeGreaterThan(1000);
  });

  it('cares less about armies and safety once its patience runs out', () => {
    const gain = (round: number) => {
      const armies = (count: number) =>
        score(position(3, { ...highmoor, i04: [0, count], i10: [1, 40] }, { round }));
      return armies(30) - armies(20);
    };
    expect(gain(HARD_WEIGHTS.patience * 2)).toBeLessThan(gain(1) / 2);
  });
});

it('looks up the same win chances as the attack panel, and rounds fractions', () => {
  const chance = winChances(DEFAULT_RULES);
  for (const [attackers, defenders] of [
    [3, 2],
    [10, 8],
    [200, 150],
  ] as const) {
    const { winChance } = battleOdds(DEFAULT_RULES, attackers, defenders);
    expect(chance(attackers, defenders)).toBeCloseTo(winChance, 10);
  }
  expect(chance(9.7, 8.2)).toBe(chance(10, 8));
  // A territory always holds at least 1 army.
  expect(chance(10, 0.2)).toBe(chance(10, 1));
});

describe('attacking', () => {
  it('finishes a continent', () => {
    const board: Board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 9],
      i04: [1, 2],
      i05: [2, 9],
      i10: [1, 9],
    };
    expect(hard(position(3, board))).toMatchObject({ from: 'i03', to: 'i04' });
  });

  it('chases a weak player for their cards', () => {
    const board: Board = { i05: [0, 8], i06: [1, 4], i07: [2, 1], i03: [2, 5] };
    const poor = position(4, board); // i06 is player 1's last territory.
    const rich = giveCards(poor, 1, ['i01', 'i02', 'i03', 'i04']);
    expect(hard(poor)).toMatchObject({ type: 'blitz', from: 'i05', to: 'i07' });
    expect(hard(rich)).toMatchObject({ type: 'blitz', from: 'i05', to: 'i06' });
  });

  it('does not count the same cards twice', () => {
    // Player 1's cards are out of reach. Having thought about them, Hard must forget
    // them again before it looks at the other attacks.
    const board: Board = { i05: [0, 6], i06: [1, 6], i07: [2, 6], i03: [2, 6] };
    const state = giveCards(position(4, board), 1, ['i01', 'i02']);
    expect(hard(state)).toEqual({ type: 'endPhase', player: 0 });
  });

  it('follows a chain of attacks past a territory it does not need', () => {
    // Player 1 has one territory left, two steps away and full of cards.
    const board: Board = { i03: [0, 14], i04: [2, 1], i05: [2, 30], i10: [1, 1] };
    const state = giveCards(position(4, board), 1, ['i01', 'i02', 'i05', 'i06']);
    for (const id of ['i01', 'i02', 'i12']) state.territories[id]!.armies = 30;
    expect(hard(state)).toMatchObject({ from: 'i03', to: 'i04' });
  });

  it('stops when every attack is bad', () => {
    const state = position(3, { i01: [0, 4], i02: [1, 9], i03: [1, 9] });
    expect(hard(state)).toEqual({ type: 'endPhase', player: 0 });
  });

  it('finishes a game that it has all but won', () => {
    // Only Neutral is left. Beating it costs armies and brings nothing except the win.
    const board = Object.fromEntries(
      Object.keys(position(2, {}).territories).map((id) => [id, [0, 1]]),
    ) as Board;
    const state = position(2, { ...board, i10: [0, 300], i12: [2, 8], i11: [2, 8] });
    state.players[1]!.alive = false;
    expect(hard(state).type).toBe('blitz');
  });
});

describe('placing and moving', () => {
  it('puts new armies where they open up an attack', () => {
    const board: Board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 3],
      i04: [1, 4],
      i05: [2, 1],
      i10: [1, 3],
      i12: [0, 1],
    };
    const state = position(3, board, { phase: 'reinforce', armiesToPlace: 8 });
    const action = hard(state);
    if (action.type !== 'place') throw new Error('Expected to place armies');
    expect(['i02', 'i03']).toContain(action.territory);
  });

  it('protects its own continent before expanding', () => {
    // Highmoor is safe at i04 and in danger at i03.
    const board: Board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 2],
      i04: [0, 14],
      i05: [1, 7],
      i10: [2, 1],
    };
    const state = position(3, board, { phase: 'fortify' });
    expect(hard(state)).toMatchObject({ type: 'fortify', from: 'i04', to: 'i03' });
  });

  it('brings armies up from behind the lines', () => {
    const board: Board = {
      i01: [0, 9],
      i02: [0, 2],
      i03: [0, 2],
      i04: [0, 2],
      i05: [1, 6],
    };
    const action = hard(position(3, board, { phase: 'fortify' }));
    expect(action).toMatchObject({ type: 'fortify', from: 'i01' });
  });

  it('leaves nobody behind when the source is out of danger', () => {
    // i01's neighbours are i02 and i03, and both are owned now.
    const conquest = { from: 'i01', to: 'i02', moved: 3 };
    const board: Board = { i01: [0, 6], i02: [0, 3], i03: [0, 2], i04: [1, 8] };
    const state = position(3, board, { phase: 'occupy', conquest });
    expect(hard(state)).toEqual({ type: 'occupy', player: 0, count: 8 });
  });

  it('keeps enough behind to hold a continent', () => {
    // Player 0 owns Highmoor, and took i10 from i04.
    const conquest = { from: 'i04', to: 'i10', moved: 3 };
    const board: Board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 1],
      i04: [0, 9],
      i10: [0, 3],
      i05: [1, 12],
      i09: [2, 1],
      i12: [2, 1],
    };
    const state = position(3, board, { phase: 'occupy', conquest });
    const action = hard(state);
    if (action.type !== 'occupy') throw new Error('Expected to move in');
    expect(action.count).toBeGreaterThanOrEqual(3);
  });

  describe('with two borders to hold', () => {
    // Player 1 has a big stack next to both ways into Highmoor.
    const board: Board = { i01: [0, 1], i02: [0, 1], i05: [1, 6], i10: [1, 6] };

    it('splits new armies between them', () => {
      const state = position(
        3,
        { ...board, i03: [0, 3], i04: [0, 3] },
        { phase: 'reinforce', armiesToPlace: 6 },
      );
      expect(hard(state)).toMatchObject({ type: 'place', count: 3 });
    });

    it('moves half of a stack to the other one', () => {
      const state = position(
        3,
        { ...board, i03: [0, 1], i04: [0, 21] },
        { phase: 'fortify' },
      );
      const expected = { type: 'fortify', from: 'i04', to: 'i03', count: 10 };
      expect(hard(state)).toMatchObject(expected);
    });

    it('moves in with only part of a stack', () => {
      const conquest = { from: 'i03', to: 'i04', moved: 3 };
      const state = position(
        3,
        { ...board, i03: [0, 7], i04: [0, 3] },
        { phase: 'occupy', conquest },
      );
      const action = hard(state);
      if (action.type !== 'occupy') throw new Error('Expected to move in');
      expect(action.count).toBeGreaterThan(3);
      expect(action.count).toBeLessThan(9);
    });
  });
});
