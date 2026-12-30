import { describe, expect, it } from 'vitest';
import {
  applyAction,
  isValidSet,
  legalActions,
  tradeValue,
  type GameState,
  type Suit,
} from '../../src/core';
import { DEFAULT_RULES } from '../../src/core/rules';
import { allCards, giveCards, play, position, rngForDice } from '../helpers/game';

// Suits go round in map order: i01 sun, i02 moon, i03 star, i04 sun, and so on.
const SUNS = ['i01', 'i04', 'i07'];
const ONE_OF_EACH = ['i01', 'i02', 'i03'];

describe('card sets', () => {
  // Every possible combination of three suits, worked out from the rule itself.
  const suits: Suit[] = ['sun', 'moon', 'star', 'wild'];
  const combinations = suits.flatMap((a) =>
    suits.flatMap((b) => suits.map((c) => [a, b, c] as const)),
  );
  it.each(combinations)('%s + %s + %s', (...set) => {
    const plain = set.filter((suit) => suit !== 'wild');
    const different = new Set(plain).size;
    const valid = plain.length < 3 || different === 1 || different === 3;
    const cards = set.map((suit, i) => ({ id: `c${i}`, suit, territory: null }));
    expect(isValidSet(cards)).toBe(valid);
  });

  it('needs exactly three cards', () => {
    const wild = { id: 'w', suit: 'wild' as const, territory: null };
    expect(isValidSet([])).toBe(false);
    expect(isValidSet([wild, wild])).toBe(false);
    expect(isValidSet([wild, wild, wild, wild])).toBe(false);
  });
});

it('trade values rise up to the 6th trade, and then stay the same', () => {
  const values = [0, 1, 2, 3, 4, 5, 6, 7, 40].map((n) => tradeValue(DEFAULT_RULES, n));
  expect(values).toEqual([4, 6, 8, 10, 12, 15, 15, 15, 15]);
});

it('trade values go on rising in a game that started under the old rules', () => {
  const old = { ...DEFAULT_RULES, tradeValueStep: 5 };
  expect([5, 6, 7, 8].map((n) => tradeValue(old, n))).toEqual([15, 20, 25, 30]);
});

describe('trading in the reinforce phase', () => {
  const start = (cards: string[], owned = 'i12'): GameState =>
    giveCards(
      position(3, { [owned]: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }),
      0,
      cards,
    );

  it('adds the armies, discards the cards and raises the next value', () => {
    const { state, events } = applyAction(start(SUNS), {
      type: 'trade',
      player: 0,
      cards: SUNS,
    });
    expect(state.armiesToPlace).toBe(7);
    expect(state.tradeCount).toBe(1);
    expect(state.players[0]!.cards).toEqual([]);
    expect(state.discard.map((card) => card.id)).toEqual(SUNS);
    expect(events).toMatchObject([
      { type: 'cardsTraded', player: 0, armies: 4, bonusTerritory: null },
    ]);
  });

  it('puts 2 extra armies on a territory shown on a card, if the player owns it', () => {
    const { state, events } = applyAction(start(SUNS, 'i04'), {
      type: 'trade',
      player: 0,
      cards: SUNS,
    });
    expect(state.territories.i04!.armies).toBe(3);
    expect(state.armiesToPlace).toBe(7);
    expect(events).toMatchObject([{ bonusTerritory: 'i04' }]);
  });

  it('gives the extra armies once per trade, to the first owned card listed', () => {
    const state = giveCards(
      position(3, { i01: [0, 1], i04: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }),
      0,
      SUNS,
    );
    const after = applyAction(state, {
      type: 'trade',
      player: 0,
      cards: ['i04', 'i07', 'i01'],
    }).state;
    expect(after.territories.i04!.armies).toBe(3);
    expect(after.territories.i01!.armies).toBe(1);
  });

  it.each([
    ['a mixed pair', ['i01', 'i04', 'i02'], 'invalid-set'],
    ['two cards', ['i01', 'i04'], 'invalid-set'],
    ['the same card twice', ['i01', 'i01', 'i04'], 'invalid-set'],
    ['a card not in hand', ['i01', 'i04', 'i10'], 'card-not-held'],
  ])('rejects %s', (_name, cards, code) => {
    const state = start(['i01', 'i04', 'i02']);
    expect(() => applyAction(state, { type: 'trade', player: 0, cards })).toThrow(
      expect.objectContaining({ code }),
    );
  });

  it('forces a trade when holding 5 cards', () => {
    const cards = [...ONE_OF_EACH, 'i04', 'i05'];
    const place = { type: 'place', player: 0, territory: 'i12' } as const;
    const placed = applyAction(start(cards), { ...place, count: 3 }).state;
    const end = { type: 'endPhase', player: 0 } as const;

    expect(legalActions(placed)).not.toContainEqual(end);
    expect(() => applyAction(placed, end)).toThrow(
      expect.objectContaining({ code: 'must-trade' }),
    );

    const { state } = play(
      placed,
      { type: 'trade', player: 0, cards: ONE_OF_EACH },
      { ...place, count: 4 },
      end,
    );
    expect(state.phase).toBe('attack');
  });

  it('does not force a trade when holding 4 cards', () => {
    const { state } = play(
      start([...ONE_OF_EACH, 'i04']),
      { type: 'place', player: 0, territory: 'i12', count: 3 },
      { type: 'endPhase', player: 0 },
    );
    expect(state.phase).toBe('attack');
  });
});

describe('earning a card', () => {
  /** Player 0 conquers `times` territories, then ends the turn. */
  const conquerAndEnd = (state: GameState, targets: string[]): GameState => {
    let current = state;
    for (const to of targets) {
      current = { ...current, rng: rngForDice(6, 6, 6, 1) };
      current = play(
        current,
        { type: 'attack', player: 0, from: 'i04', to, dice: 3 },
        { type: 'occupy', player: 0, count: 3 },
      ).state;
    }
    return play(current, { type: 'endPhase', player: 0 }, { type: 'endPhase', player: 0 })
      .state;
  };

  it('gives one card for any number of conquests in a turn', () => {
    const before = position(3, { i04: [0, 20] });
    const after = conquerAndEnd(before, ['i02', 'i03', 'i10']);
    expect(after.players[0]!.cards).toHaveLength(1);
    expect(after.deck).toHaveLength(13);
    expect(after.conqueredThisTurn).toBe(false);
  });

  it('gives no card without a conquest', () => {
    expect(conquerAndEnd(position(3, { i04: [0, 20] }), []).players[0]!.cards).toEqual(
      [],
    );
  });

  it('shuffles the traded cards back in when the deck runs out', () => {
    const state = position(3, { i04: [0, 20] });
    const empty = { ...state, deck: [], discard: state.deck };
    const after = conquerAndEnd(empty, ['i02']);
    expect(after.players[0]!.cards).toHaveLength(1);
    expect(after.deck).toHaveLength(13);
    expect(after.discard).toEqual([]);
    expect(allCards(after)).toHaveLength(14);
  });

  it('gives nothing when every card is already in a hand', () => {
    const state = position(3, { i04: [0, 20] });
    const hands = giveCards(
      state,
      1,
      state.deck.map((card) => card.id),
    );
    expect(conquerAndEnd(hands, ['i02']).players[0]!.cards).toEqual([]);
  });
});
