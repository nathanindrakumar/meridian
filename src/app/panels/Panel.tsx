import type { GameState } from '../../core';
import { useOnline } from '../online';
import { humanIsPlaying, isBotTurn, isWatching, useGameStore } from '../store';
import { AttackPanel } from './AttackPanel';
import { FortifyPanel } from './FortifyPanel';
import { OccupyPanel } from './OccupyPanel';
import { PhaseBar } from './PhaseBar';
import { ReinforcePanel } from './ReinforcePanel';

/** The bottom of the screen: whatever the player needs right now. */
export function Panel({ game }: { game: GameState }) {
  const log = useGameStore((store) => store.log);
  const watching = useGameStore(isWatching);
  return (
    // The current player's colour marks the phase.
    <section className={`panel ${game.players[game.currentPlayer]?.color ?? ''}`}>
      <PhaseBar game={game} />
      <div className="controls">
        {isBotTurn(game) ? (
          <BotPanel game={game} />
        ) : watching ? (
          <FriendPanel game={game} />
        ) : (
          <PhaseControls game={game} />
        )}
      </div>
      {/* aria-live makes VoiceOver read new lines out as they appear. */}
      <ul className="log" aria-live="polite">
        {/* Newest first, because the CSS stacks them from the bottom up. */}
        {log
          .slice(watching ? -3 : -2)
          .reverse()
          .map((line, index) => (
            <li key={index}>{line}</li>
          ))}
      </ul>
    </section>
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
        {out ? 'Only bots are left' : `${game.players[game.currentPlayer]?.name}’s turn`}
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

/** What to show while a friend plays, in an online game. */
function FriendPanel({ game }: { game: GameState }) {
  const connected = useOnline((store) => store.connected);
  const friend = game.players[game.currentPlayer];
  const isHere = connected.some((color) => color === friend?.color);
  return (
    <>
      <h2 data-testid="phase">{friend?.name}’s turn</h2>
      <p>
        {isHere
          ? 'You can look around the map while you wait.'
          : `${friend?.name} isn’t connected. The game waits for them.`}
      </p>
    </>
  );
}

function GameOver({ game }: { game: GameState }) {
  const { show, remote } = useGameStore();
  const winner = game.players[game.winner ?? -1];
  return (
    <>
      <h2 data-testid="phase">
        {winner?.kind === 'human' ? `${winner.name} won!` : `${winner?.name} won`}
      </h2>
      <p>After {game.round} rounds.</p>
      <div className="buttons">
        <button className="primary" onClick={() => show(remote ? 'online' : 'newGame')}>
          New game
        </button>
      </div>
    </>
  );
}
