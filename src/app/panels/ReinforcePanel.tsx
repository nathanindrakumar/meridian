import { useState } from 'react';
import { legalActions, type GameState } from '../../core';
import { armies, territoryName } from '../describe';
import { useSettings } from '../settings';
import { useGameStore } from '../store';
import { CardsPanel } from './CardsPanel';

/** Placing armies. A tap on the map places one, and the buttons place more. */
export function ReinforcePanel({ game }: { game: GameState }) {
  const { act, selection } = useGameStore();
  const undoPlacements = useSettings((store) => store.undoPlacements);
  const [showCards, setShowCards] = useState(false);

  const player = game.currentPlayer;
  const left = game.armiesToPlace;
  const territory = selection.from;
  const moves = legalActions(game);
  const canTrade = moves.some((move) => move.type === 'trade');
  const canUndo = moves.some((move) => move.type === 'undoPlacement');
  const owner = game.players[player];
  const hand = owner?.cards ?? [];

  if (showCards) return <CardsPanel game={game} onClose={() => setShowCards(false)} />;

  // Manual setup: one army each, round the table, so there is nothing to press.
  if (game.phase === 'setup') {
    return (
      <>
        <h2 data-testid="phase">
          {owner?.name}: {armies(owner?.setupArmies ?? 0)} to place
        </h2>
        <p>Tap your land to place one. Then it’s the next player’s turn.</p>
      </>
    );
  }

  const place = (count: number) => {
    if (territory) act({ type: 'place', player, territory, count });
  };

  // Every army is placed but the phase can't end, so the rules must want a trade.
  const mustTrade = left === 0 && !moves.some((move) => move.type === 'endPhase');
  let hint = 'Tap your land to place them, one at a time.';
  if (mustTrade) hint = 'You hold too many cards. Trade a set to carry on.';
  else if (left === 0 && canTrade) hint = 'Trade cards for more, or tap Attack to go on.';
  else if (left === 0) hint = 'All armies placed. Tap Attack to go on.';
  else if (territory) hint = `Add more to ${territoryName(game, territory)}:`;

  return (
    <>
      <h2 data-testid="phase">
        {game.phase === 'spoils' ? 'Trade captured cards' : 'Reinforce'}: {armies(left)}{' '}
        left
      </h2>
      <p>{hint}</p>
      <div className="buttons">
        <button disabled={!territory || left < 5} onClick={() => place(5)}>
          +5
        </button>
        <button disabled={!territory || left === 0} onClick={() => place(left)}>
          All
        </button>
        {undoPlacements && (
          <button
            disabled={!canUndo}
            onClick={() => act({ type: 'undoPlacement', player })}
          >
            Undo
          </button>
        )}
        <button
          className={mustTrade ? 'primary' : canTrade ? 'pulse' : ''}
          disabled={hand.length === 0}
          onClick={() => setShowCards(true)}
        >
          Cards {hand.length}
        </button>
      </div>
    </>
  );
}
