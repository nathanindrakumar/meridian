import { legalActions, type GameState } from '../../core';
import { useGameStore } from '../store';

interface Props {
  game: GameState;
  /** Set while another button matters more, so that only one stands out. */
  quiet?: boolean;
}

/** The End phase button. It is switched off until the rules allow it. */
export function EndPhase({ game, quiet = false }: Props) {
  const act = useGameStore((store) => store.act);
  const allowed = legalActions(game).some((move) => move.type === 'endPhase');
  return (
    <button
      className={quiet ? '' : 'primary'}
      disabled={!allowed}
      onClick={() => act({ type: 'endPhase', player: game.currentPlayer })}
    >
      End phase
    </button>
  );
}
