import { useState } from 'react';
import { legalActions, type GameState } from '../../core';
import { Confirm } from '../controls';
import { useSettings } from '../settings';
import { useGameStore } from '../store';

interface Props {
  game: GameState;
  /** Set while another button matters more, so that only one stands out. */
  quiet?: boolean;
}

/** The End phase button. It is switched off until the rules allow it. */
export function EndPhase({ game, quiet = false }: Props) {
  const act = useGameStore((store) => store.act);
  const confirmFirst = useSettings((store) => store.confirmEndPhase);
  const [asking, setAsking] = useState(false);
  const allowed = legalActions(game).some((move) => move.type === 'endPhase');
  const end = () => {
    setAsking(false);
    act({ type: 'endPhase', player: game.currentPlayer });
  };
  return (
    <>
      <button
        className={quiet ? '' : 'primary'}
        disabled={!allowed}
        onClick={() => (confirmFirst ? setAsking(true) : end())}
      >
        End phase
      </button>
      {asking && (
        <Confirm action="End phase" onConfirm={end} onCancel={() => setAsking(false)}>
          End the {game.phase} phase?
        </Confirm>
      )}
    </>
  );
}
