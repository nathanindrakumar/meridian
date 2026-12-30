import { useState } from 'react';
import { legalActions, type Action, type GameState, type Phase } from '../../core';
import { Confirm } from '../controls';
import { useSettings } from '../settings';
import { isWatching, useGameStore } from '../store';

const STEPS = ['Reinforce', 'Attack', 'Fortify', 'End turn'];

/** Which of the steps each phase belongs to. */
const STEP_OF: Record<Phase, number> = {
  setup: 0,
  reinforce: 0,
  attack: 1,
  occupy: 1,
  // Captured cards bring armies to place, and then the attack goes on.
  spoils: 0,
  fortify: 2,
  gameOver: -1,
};

/**
 * Shows the steps of a turn. The next one is a button, so that moving on is never in the
 * same place as the buttons for attacking, which people tap quickly.
 */
export function PhaseBar({ game }: { game: GameState }) {
  const { act, selection } = useGameStore();
  const watching = useGameStore(isWatching);
  const confirmFirst = useSettings((store) => store.confirmEndPhase);
  const [asking, setAsking] = useState(false);

  const { phase, currentPlayer: player } = game;
  const current = STEP_OF[phase];
  const playing = phase !== 'gameOver' && !watching;
  const moves = playing ? legalActions(game) : [];
  const can = (type: Action['type']) => moves.some((move) => move.type === type);

  // The next step stands out, unless there is something better to do first.
  let standsOut = can('endPhase');
  if (phase === 'attack') standsOut = !can('blitz');
  if (phase === 'fortify') standsOut = !(selection.from && selection.to);

  const goOn = () => {
    setAsking(false);
    act({ type: 'endPhase', player });
  };

  /** What a step looks like: a button if it leads somewhere, and words if not. */
  const show = (name: string, index: number) => {
    if (playing && index === current + 1) {
      return (
        <button
          className={standsOut ? 'primary' : ''}
          disabled={!can('endPhase')}
          onClick={() => (confirmFirst ? setAsking(true) : goOn())}
        >
          {name} <span aria-hidden="true">›</span>
        </button>
      );
    }
    if (index === 1 && can('returnToAttack')) {
      return (
        <button onClick={() => act({ type: 'returnToAttack', player })}>
          <span aria-hidden="true">‹</span> {name}
        </button>
      );
    }
    return name;
  };

  return (
    <>
      <ol className="phases" aria-label="Phases">
        {STEPS.map((name, index) => (
          <li key={name} aria-current={index === current ? 'step' : undefined}>
            {show(name, index)}
          </li>
        ))}
      </ol>
      {asking && (
        <Confirm
          action={phase === 'fortify' ? 'End turn' : 'End phase'}
          onConfirm={goOn}
          onCancel={() => setAsking(false)}
        >
          {phase === 'fortify' ? 'End your turn?' : `End the ${phase} phase?`}
        </Confirm>
      )}
    </>
  );
}
