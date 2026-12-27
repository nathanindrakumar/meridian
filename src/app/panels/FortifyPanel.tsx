import { useState } from 'react';
import type { GameState, TerritoryId } from '../../core';
import { territoryName } from '../describe';
import { useGameStore } from '../store';
import { CountSlider } from './CountSlider';
import { EndPhase } from './EndPhase';

/** One move between the player's own territories, which ends the turn. */
export function FortifyPanel({ game }: { game: GameState }) {
  const { from, to } = useGameStore((store) => store.selection);
  if (from && to) {
    // A new `key` makes React start afresh, so the slider resets for each new pair.
    return <FortifyMove key={from + to} game={game} from={from} to={to} />;
  }
  return (
    <>
      <h2 data-testid="phase">Fortify</h2>
      <p>
        {from
          ? `Tap where to send armies from ${territoryName(game, from)}.`
          : 'Tap a territory to move armies from, or end your turn.'}
      </p>
      <div className="buttons">
        <EndPhase game={game} />
      </div>
    </>
  );
}

interface MoveProps {
  game: GameState;
  from: TerritoryId;
  to: TerritoryId;
}

function FortifyMove({ game, from, to }: MoveProps) {
  const act = useGameStore((store) => store.act);
  const max = (game.territories[from]?.armies ?? 1) - 1;
  const [count, setCount] = useState(max);
  const player = game.currentPlayer;
  return (
    <>
      <h2 data-testid="phase">
        Fortify: {territoryName(game, from)} → {territoryName(game, to)}
      </h2>
      <CountSlider min={1} max={max} value={count} onChange={setCount} />
      <div className="buttons">
        <button
          className="notice"
          onClick={() => act({ type: 'fortify', player, from, to, count })}
        >
          Move {count}, end turn
        </button>
        <EndPhase game={game} />
      </div>
    </>
  );
}
