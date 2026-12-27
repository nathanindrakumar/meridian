import { useState } from 'react';
import type { GameState } from '../../core';
import { territoryName } from '../describe';
import { useGameStore } from '../store';
import { CountSlider } from './CountSlider';

/** Choosing how many armies move into a territory that was just conquered. */
export function OccupyPanel({ game }: { game: GameState }) {
  const act = useGameStore((store) => store.act);
  const [chosen, setChosen] = useState<number | null>(null);
  if (!game.conquest) return null;

  const { from, to, moved } = game.conquest;
  const max = moved + (game.territories[from]?.armies ?? 1) - 1;
  const count = chosen ?? max;
  return (
    <>
      <h2 data-testid="phase">You took {territoryName(game, to)}</h2>
      <CountSlider min={moved} max={max} value={count} onChange={setChosen} />
      <div className="buttons">
        <button
          className="primary"
          onClick={() => act({ type: 'occupy', player: game.currentPlayer, count })}
        >
          Move in {count}
        </button>
      </div>
    </>
  );
}
