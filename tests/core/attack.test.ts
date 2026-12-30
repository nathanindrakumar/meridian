import { describe, expect, it } from 'vitest';
import {
  applyAction,
  DEFAULT_RULES,
  legalActions,
  resolveRoll,
  type Action,
  type GameState,
  type RuleSet,
} from '../../src/core';
import { deepFreeze, giveCards, play, position, rngForDice } from '../helpers/game';

const attack = (from: string, to: string, dice: number): Action => ({
  type: 'attack',
  player: 0,
  from,
  to,
  dice,
});

describe('comparing dice', () => {
  it.each([
    ['attacker wins both', [6, 5, 1], [4, 3], 0, 2],
    ['one each', [6, 3, 1], [5, 3], 1, 1],
    ['ties go to the defender', [4, 4, 4], [4, 4], 2, 0],
    ['3 dice against 1', [5, 1, 1], [4], 0, 1],
    ['2 dice against 1', [3, 2], [3], 1, 0],
    ['1 die against 2 compares one pair', [6], [5, 5], 0, 1],
    ['1 die against 1', [2], [6], 1, 0],
  ])('%s', (_name, attacker, defender, attackerLosses, defenderLosses) => {
    expect(resolveRoll(attacker, defender)).toEqual({ attackerLosses, defenderLosses });
  });
});

describe('a single attack', () => {
  it('rolls for both sides, attacker first, and removes the losses', () => {
    const state = position(
      3,
      { i01: [0, 5], i02: [1, 3] },
      { rng: rngForDice(2, 6, 4, 3, 5) },
    );
    const { state: after, events } = applyAction(state, attack('i01', 'i02', 3));
    expect(events).toEqual([
      {
        type: 'diceRolled',
        player: 0,
        from: 'i01',
        to: 'i02',
        attackerDice: [6, 4, 2],
        defenderDice: [5, 3],
        attackerLosses: 0,
        defenderLosses: 2,
      },
    ]);
    expect(after.territories.i01).toEqual({ owner: 0, armies: 5 });
    expect(after.territories.i02).toEqual({ owner: 1, armies: 1 });
    expect(after.phase).toBe('attack');
  });

  it('rolls one defending die against a single army', () => {
    const state = position(3, { i01: [0, 2], i02: [1, 1] }, { rng: rngForDice(3, 3) });
    const { state: after, events } = applyAction(state, attack('i01', 'i02', 1));
    expect(events).toMatchObject([{ attackerDice: [3], defenderDice: [3] }]);
    expect(after.territories.i01!.armies).toBe(1);
  });

  it.each([
    ['from 1 army', attack('i03', 'i04', 1), 'not-enough-armies'],
    ['a territory that is not a neighbour', attack('i01', 'i04', 1), 'not-adjacent'],
    ['your own territory', attack('i01', 'i03', 1), 'own-territory'],
    ['from someone else’s territory', attack('i02', 'i01', 1), 'not-your-territory'],
    ['with more dice than armies allow', attack('i01', 'i02', 3), 'bad-dice'],
    ['with no dice', attack('i01', 'i02', 0), 'bad-dice'],
    ['with half a die', attack('i01', 'i02', 1.5), 'bad-dice'],
    ['an unknown territory', attack('i01', 'i99', 1), 'unknown-territory'],
  ])('rejects attacking %s', (_name, action, code) => {
    const state = position(3, { i01: [0, 3], i02: [1, 5], i03: [0, 1] });
    expect(() => applyAction(state, action)).toThrow(expect.objectContaining({ code }));
  });

  it('never allows more than 3 dice', () => {
    const state = position(3, { i01: [0, 10], i02: [1, 5] });
    expect(() => applyAction(state, attack('i01', 'i02', 4))).toThrow(
      expect.objectContaining({ code: 'bad-dice' }),
    );
  });
});

describe('conquest', () => {
  const conquer = (armies: number, dice: number): GameState => {
    const rolls = [6, 6, 6].slice(0, dice);
    const state = position(
      3,
      { i01: [0, armies], i02: [1, 1], i05: [1, 1] },
      { rng: rngForDice(...rolls, 1) },
    );
    return applyAction(state, attack('i01', 'i02', dice)).state;
  };

  it('moves in the minimum at once, then asks how many should go', () => {
    const state = conquer(8, 2);
    expect(state.phase).toBe('occupy');
    expect(state.territories.i02).toEqual({ owner: 0, armies: 2 });
    expect(state.territories.i01!.armies).toBe(6);
    expect(legalActions(state)).toEqual([
      { type: 'occupy', player: 0, minCount: 2, maxCount: 7 },
    ]);
  });

  it.each([2, 3, 7])('lets the attacker move in %i of 8 armies after 2 dice', (count) => {
    const { state } = applyAction(conquer(8, 2), { type: 'occupy', player: 0, count });
    expect(state.territories.i02!.armies).toBe(count);
    expect(state.territories.i01!.armies).toBe(8 - count);
    expect(state).toMatchObject({ phase: 'attack', conquest: null });
  });

  it.each([1, 8, 2.5])('rejects moving in %d', (count) => {
    expect(() =>
      applyAction(conquer(8, 2), { type: 'occupy', player: 0, count }),
    ).toThrow(expect.objectContaining({ code: 'bad-count' }));
  });

  it('blocks everything else until the armies have moved', () => {
    const state = conquer(8, 2);
    expect(() => applyAction(state, { type: 'endPhase', player: 0 })).toThrow(
      expect.objectContaining({ code: 'wrong-phase' }),
    );
    expect(() => applyAction(state, attack('i01', 'i03', 1))).toThrow(
      expect.objectContaining({ code: 'wrong-phase' }),
    );
  });

  it('skips the question when the minimum is all there is', () => {
    const state = conquer(4, 3);
    expect(state.phase).toBe('attack');
    expect(state.territories.i01!.armies).toBe(1);
    expect(state.territories.i02!.armies).toBe(3);
  });
});

describe('blitz', () => {
  const blitz: Action = { type: 'blitz', player: 0, from: 'i01', to: 'i02' };

  it('ends in a conquest or with 1 army left, for many seeds', () => {
    let wins = 0;
    for (let seed = 0; seed < 300; seed++) {
      const start = position(
        3,
        { i01: [0, 8], i02: [1, 6], i05: [1, 1] },
        { rng: seed * 7919 },
      );
      const { state, events } = applyAction(start, blitz);
      const rolls = events.filter((event) => event.type === 'diceRolled');
      const lastRoll = rolls.at(-1)!;
      if (state.territories.i02!.owner === 0) {
        wins += 1;
        // At least as many armies move in as dice in the final roll.
        expect(state.territories.i02!.armies).toBe(lastRoll.attackerDice.length);
        expect(state.territories.i01!.armies).toBeGreaterThanOrEqual(1);
      } else {
        expect(state.territories.i01!.armies).toBe(1);
        expect(state.territories.i02!.armies).toBeGreaterThanOrEqual(1);
        expect(state.phase).toBe('attack');
      }
      const lost = rolls.reduce(
        (sum, roll) => sum + roll.attackerLosses + roll.defenderLosses,
        0,
      );
      const left = state.territories.i01!.armies + state.territories.i02!.armies;
      expect(left).toBe(14 - lost);
    }
    expect(wins).toBeGreaterThan(100);
    expect(wins).toBeLessThan(290);
  });

  it('needs 2 armies', () => {
    const state = position(3, { i01: [0, 1], i02: [1, 1] });
    expect(() => applyAction(state, blitz)).toThrow(
      expect.objectContaining({ code: 'not-enough-armies' }),
    );
  });
});

describe('eliminating a player', () => {
  /** Player 0 is about to take i02, the last territory player 1 has. */
  const lastStand = (
    mine: string[],
    theirs: string[],
    rules: RuleSet = DEFAULT_RULES,
  ): GameState => {
    const base = position(
      3,
      { i01: [0, 10], i02: [1, 1] },
      { rng: rngForDice(6, 6, 6, 1), rules },
    );
    return giveCards(giveCards(base, 0, mine), 1, theirs);
  };
  const take = attack('i01', 'i02', 3);
  const moveIn: Action = { type: 'occupy', player: 0, count: 3 };

  it('hands over their cards', () => {
    const { state, events } = play(lastStand(['i01'], ['i02', 'i03']), take, moveIn);
    expect(state.players[1]).toMatchObject({ alive: false, cards: [] });
    expect(state.players[0]!.cards.map((card) => card.id)).toEqual(['i01', 'i02', 'i03']);
    expect(events).toContainEqual({
      type: 'playerEliminated',
      player: 1,
      by: 0,
      cardsTaken: 2,
    });
    expect(state.phase).toBe('attack');
  });

  it('keeps the captured cards until the next turn, however many there are', () => {
    const mine = ['i01', 'i02', 'i03', 'i04'];
    const state = lastStand(mine, ['i05', 'i06', 'i07', 'i08']);
    const trade: Action = { type: 'trade', player: 0, cards: ['i01', 'i02', 'i03'] };
    const after = play(state, take, moveIn).state;
    expect(after).toMatchObject({ phase: 'attack', armiesToPlace: 0, tradeCount: 0 });
    expect(after.players[0]!.cards).toHaveLength(8);
    expect(legalActions(after).some((move) => move.type === 'trade')).toBe(false);
    expect(() => applyAction(after, trade)).toThrow(
      expect.objectContaining({ code: 'wrong-phase' }),
    );

    // The other player who is left has a turn, and then the cards have to be traded.
    const skip = (player: number): Action => ({ type: 'endPhase', player });
    const theirs = play(after, skip(0), skip(0)).state;
    expect(theirs).toMatchObject({ phase: 'reinforce', currentPlayer: 2 });
    const next = play(
      theirs,
      { type: 'place', player: 2, territory: 'i12', count: theirs.armiesToPlace },
      skip(2),
      skip(2),
      skip(2),
    ).state;
    expect(next).toMatchObject({ phase: 'reinforce', currentPlayer: 0 });
    // One more for taking a territory. 9 cards need two trades: 9 to 6, then 6 to 3.
    expect(next.players[0]!.cards).toHaveLength(9);
    const traded = play(
      { ...next, armiesToPlace: 0 },
      trade,
      { type: 'trade', player: 0, cards: ['i04', 'i05', 'i06'] },
      { type: 'place', player: 0, territory: 'i01', count: 10 },
      skip(0),
    ).state;
    expect(traded).toMatchObject({ phase: 'attack', tradeCount: 2 });
  });

  // Captured cards used to be traded at once. Saved games keep
  // the rules that they started with.
  const AT_ONCE: RuleSet = { ...DEFAULT_RULES, spoilsTradeAt: 6 };

  it('does not force a trade at 5 cards, under the old rules', () => {
    const state = lastStand(['i01', 'i02', 'i03'], ['i04', 'i05'], AT_ONCE);
    expect(play(state, take, moveIn).state.phase).toBe('attack');
  });

  it('forces trades from 6 cards until 4 or fewer are left, under the old rules', () => {
    // 8 cards need two trades: 8 to 5, then 5 to 2.
    const theirs = ['i05', 'i06', 'i07', 'i08'];
    const state = lastStand(['i01', 'i02', 'i03', 'i04'], theirs, AT_ONCE);
    const spoils = play(state, take, moveIn).state;
    expect(spoils).toMatchObject({ phase: 'spoils', armiesToPlace: 0 });
    expect(legalActions(spoils).every((move) => move.type === 'trade')).toBe(true);

    const end: Action = { type: 'endPhase', player: 0 };
    expect(() => applyAction(spoils, end)).toThrow(
      expect.objectContaining({ code: 'must-trade' }),
    );
    const first = applyAction(spoils, {
      type: 'trade',
      player: 0,
      cards: ['i01', 'i02', 'i03'],
    }).state;
    expect(first.armiesToPlace).toBe(4);
    expect(() => applyAction(first, end)).toThrow(
      expect.objectContaining({ code: 'must-trade' }),
    );
    const second = applyAction(first, {
      type: 'trade',
      player: 0,
      cards: ['i04', 'i05', 'i06'],
    }).state;
    expect(second.armiesToPlace).toBe(10);
    expect(() => applyAction(second, end)).toThrow(
      expect.objectContaining({ code: 'armies-unplaced' }),
    );
    const done = play(
      second,
      { type: 'place', player: 0, territory: 'i01', count: 10 },
      end,
    ).state;
    expect(done).toMatchObject({ phase: 'attack', currentPlayer: 0 });
    expect(done.players[0]!.cards).toHaveLength(2);
  });

  it('allows no optional trade once 4 or fewer cards are left', () => {
    const state = lastStand(['i01', 'i04', 'i07'], ['i02', 'i05', 'i08'], AT_ONCE);
    const after = play(state, take, moveIn, {
      type: 'trade',
      player: 0,
      cards: ['i01', 'i04', 'i07'],
    }).state;
    const trade: Action = { type: 'trade', player: 0, cards: ['i02', 'i05', 'i08'] };
    expect(legalActions(after).some((move) => move.type === 'trade')).toBe(false);
    expect(() => applyAction(after, trade)).toThrow(
      expect.objectContaining({ code: 'trade-not-needed' }),
    );
  });
});

describe('winning', () => {
  const almost = (theirs: string[], changes: Partial<GameState> = {}) => {
    const state = position(3, {}, { rng: rngForDice(6, 6, 6, 1), ...changes });
    for (const [id, territory] of Object.entries(state.territories)) {
      territory.owner = theirs.includes(id) ? 2 : 0;
      territory.armies = id === 'i01' ? 9 : 1;
    }
    state.players[1]!.alive = false;
    return state;
  };

  it('needs every territory by default', () => {
    const { state, events } = applyAction(almost(['i02']), attack('i01', 'i02', 3));
    expect(state).toMatchObject({ phase: 'gameOver', winner: 0, conquest: null });
    expect(events.at(-1)).toEqual({ type: 'gameWon', player: 0 });
    expect(legalActions(state)).toEqual([]);
  });

  it('needs Neutral’s territories too', () => {
    const state = position(
      2,
      { i01: [0, 9], i02: [1, 1] },
      { rng: rngForDice(6, 6, 6, 1) },
    );
    const after = applyAction(state, attack('i01', 'i02', 3)).state;
    expect(after.players[1]!.alive).toBe(false);
    expect(after.winner).toBeNull();
  });

  it('needs 70% in a quick game: 9 of 12, not 8', () => {
    const quick = (theirs: string[]) => {
      const state = almost(theirs);
      state.rules.winPercent = 70;
      return applyAction(state, attack('i01', 'i02', 3)).state;
    };
    expect(quick(['i02', 'i10', 'i11', 'i12', 'i09']).winner).toBeNull();
    expect(quick(['i02', 'i10', 'i11', 'i12']).winner).toBe(0);
  });
});

it('applyAction never changes the state it is given', () => {
  const state = deepFreeze(
    position(3, { i01: [0, 9], i02: [1, 4], i05: [1, 1] }, { rng: 12345 }),
  );
  const before = JSON.stringify(state);
  applyAction(state, { type: 'blitz', player: 0, from: 'i01', to: 'i02' });
  expect(JSON.stringify(state)).toBe(before);
});
