import { legalActions, type GameState } from '../../core';
import { useGameStore } from '../store';

/** The End phase button. It is switched off until the rules allow it. */
export function EndPhase({ game }: { game: GameState }) {
  const act = useGameStore((store) => store.act);
  const allowed = legalActions(game).some((move) => move.type === 'endPhase');
  return (
    <button
      className="primary"
      disabled={!allowed}
      onClick={() => act({ type: 'endPhase', player: game.currentPlayer })}
    >
      End phase
    </button>
  );
}
