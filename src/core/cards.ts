/** Cards: the deck, valid sets and what they are worth. */
import { shuffle } from './rng';
import type { Card, GameState, MapDefinition, RuleSet, Suit } from './types';

const SUITS: Suit[] = ['sun', 'moon', 'star'];

/** One card per territory, with the suits dealt out in turn, plus the wild cards. */
export function buildDeck(map: MapDefinition, rules: RuleSet): Card[] {
  const cards = map.territories.map((territory, index): Card => ({
    id: territory.id,
    // `??` gives a fallback for null or undefined. It is never needed here, but
    // TypeScript can't tell that the index is always in range.
    suit: SUITS[index % SUITS.length] ?? 'sun',
    territory: territory.id,
  }));
  for (let i = 1; i <= rules.wildCards; i++) {
    cards.push({ id: `wild-${i}`, suit: 'wild', territory: null });
  }
  return cards;
}

/** Three of one suit, one of each suit, or any two cards plus a wild. */
export function isValidSet(cards: readonly Card[]): boolean {
  if (cards.length !== 3) return false;
  const suits = new Set(cards.map((card) => card.suit));
  return suits.has('wild') || suits.size === 1 || suits.size === 3;
}

/** Every valid set that can be made from a hand. */
export function findSets(hand: readonly Card[]): Card[][] {
  // entries() gives [index, item] pairs, like enumerate() in Python.
  const sets: Card[][] = [];
  for (const [i, a] of hand.entries()) {
    for (const [j, b] of hand.entries()) {
      for (const [k, c] of hand.entries()) {
        if (i < j && j < k && isValidSet([a, b, c])) sets.push([a, b, c]);
      }
    }
  }
  return sets;
}

/** Armies for the next trade, when `tradeCount` trades have already been made. */
export function tradeValue(rules: RuleSet, tradeCount: number): number {
  const listed = rules.tradeValues[tradeCount];
  if (listed !== undefined) return listed;
  const last = rules.tradeValues.at(-1) ?? 0;
  const extraTrades = tradeCount - rules.tradeValues.length + 1;
  return last + extraTrades * rules.tradeValueStep;
}

/**
 * Takes the top card off the deck, reshuffling the discards first if the deck is empty.
 * Returns undefined when every card is in someone's hand. Changes the state it is given,
 * so it is only for use on the engine's working copy.
 */
export function drawCard(draft: GameState): Card | undefined {
  if (draft.deck.length === 0) {
    draft.deck = shuffle(draft, draft.discard);
    draft.discard = [];
  }
  return draft.deck.pop();
}
