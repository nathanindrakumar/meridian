import type { GameState } from '../../core';
import { colorName } from '../describe';
import { humanIsPlaying, isBotTurn, useGameStore } from '../store';
import { AttackPanel } from './AttackPanel';
import { FortifyPanel } from './FortifyPanel';
import { OccupyPanel } from './OccupyPanel';
import { ReinforcePanel } from './ReinforcePanel';

/** The bottom of the screen: whatever the player needs right now. */
export function Panel({ game }: { game: GameState }) {
  const log = useGameStore((store) => store.log);
  const botTurn = isBotTurn(game);
  return (
    // The current player's colour marks the phase.
    <section className={`panel ${game.players[game.currentPlayer]?.color ?? ''}`}>
      <PhaseBar game={game} />
      <div className="controls">
        {botTurn ? <BotPanel game={game} /> : <PhaseControls game={game} />}
      </div>
      {/* aria-live makes VoiceOver read new lines out as they appear. */}
      <ul className="log" aria-live="polite">
        {/* Newest first, because the CSS stacks them from the bottom up. */}
        {log
          .slice(botTurn ? -3 : -2)
          .reverse()
          .map((line, index) => (
            <li key={index}>{line}</li>
          ))}
      </ul>
    </section>
  );
}

function PhaseBar({ game }: { game: GameState }) {
  const steps = [
    { name: 'Reinforce', active: ['setup', 'reinforce'].includes(game.phase) },
    { name: 'Attack', active: ['attack', 'occupy', 'spoils'].includes(game.phase) },
    { name: 'Fortify', active: game.phase === 'fortify' },
  ];
  return (
    <ol className="phases">
      {steps.map(({ name, active }) => (
        <li key={name} aria-current={active ? 'step' : undefined}>
          {name}
        </li>
      ))}
    </ol>
  );
}

function PhaseControls({ game }: { game: GameState }) {
  switch (game.phase) {
    case 'setup':
    case 'reinforce':
    case 'spoils':
      return <ReinforcePanel game={game} />;
    case 'attack':
      return <AttackPanel game={game} />;
    case 'occupy':
      return <OccupyPanel game={game} />;
    case 'fortify':
      return <FortifyPanel game={game} />;
    case 'gameOver':
      return <GameOver game={game} />;
  }
}

function BotPanel({ game }: { game: GameState }) {
  const skip = useGameStore((store) => store.skipBotTurn);
  const out = !humanIsPlaying(game);
  return (
    <>
      <h2 data-testid="phase">
        {out ? 'You are out' : `${colorName(game.players[game.currentPlayer])}’s turn`}
      </h2>
      <p>
        {out ? 'Watch the others, or skip to the end.' : 'Tap the map or Skip to hurry.'}
      </p>
      <div className="buttons">
        <button onClick={skip}>Skip</button>
      </div>
    </>
  );
}

function GameOver({ game }: { game: GameState }) {
  const quit = useGameStore((store) => store.quit);
  const winner = game.players[game.winner ?? -1];
  return (
    <>
      <h2 data-testid="phase">
        {winner?.kind === 'human' ? 'You won!' : `${colorName(winner)} won`}
      </h2>
      <p>After {game.round} rounds.</p>
      <div className="buttons">
        <button className="primary" onClick={quit}>
          New game
        </button>
      </div>
    </>
  );
}
