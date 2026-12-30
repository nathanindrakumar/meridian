import { useState } from 'react';
import {
  isValidSet,
  legalActions,
  suggestSet,
  tradeValue,
  type Card,
  type GameState,
  type Suit,
} from '../../core';
import { territoryName } from '../describe';
import { useGameStore } from '../store';

// \uFE0E asks for the plain text symbol instead of a colourful emoji.
const SYMBOLS: Record<Suit, string> = {
  sun: '☀\uFE0E',
  moon: '☾\uFE0E',
  star: '★\uFE0E',
  wild: '✦\uFE0E',
};

/** The player's cards. The best set is picked out already, and can be changed. */
export function CardsPanel({ game, onClose }: { game: GameState; onClose: () => void }) {
  const act = useGameStore((store) => store.act);
  const [picked, setPicked] = useState<Card[]>(() => suggestSet(game) ?? []);

  const player = game.currentPlayer;
  // Those three come first, so that they show in a big hand too. The order is set once,
  // when the panel opens, so that no card moves away under a finger.
  const [hand] = useState<Card[]>(() => {
    const cards = game.players[player]?.cards ?? [];
    return [...picked, ...cards.filter((card) => !picked.includes(card))];
  });
  const allowed =
    isValidSet(picked) && legalActions(game).some((move) => move.type === 'trade');

  const toggle = (card: Card) =>
    setPicked(
      picked.includes(card)
        ? picked.filter((other) => other !== card)
        : [...picked, card].slice(-3),
    );
  const isOwned = (card: Card) =>
    card.territory !== null && game.territories[card.territory]?.owner === player;

  const trade = () => {
    act({ type: 'trade', player, cards: picked.map((card) => card.id) });
    onClose();
  };

  return (
    <>
      <h2 data-testid="phase">Trade cards</h2>
      <div className="cards">
        {hand.map((card) => (
          <button
            key={card.id}
            className={`card ${isOwned(card) ? 'owned' : ''}`}
            aria-pressed={picked.includes(card)}
            aria-label={
              `${card.suit}` +
              (card.territory ? `, ${territoryName(game, card.territory)}` : '') +
              (isOwned(card) ? ', yours' : '')
            }
            onClick={() => toggle(card)}
          >
            <span>{SYMBOLS[card.suit]}</span>
            {card.territory ? territoryName(game, card.territory) : 'Wild'}
          </button>
        ))}
      </div>
      <div className="buttons">
        <button onClick={onClose}>Back</button>
        <button className="primary" disabled={!allowed} onClick={trade}>
          Trade for {tradeValue(game.rules, game.tradeCount)}
        </button>
      </div>
    </>
  );
}
