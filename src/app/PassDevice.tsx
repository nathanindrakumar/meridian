import type { GameState } from '../core';
import { useGameStore } from './store';

/** Covers the screen between two people's turns, so that nobody's cards are seen. */
export function PassDevice({ game }: { game: GameState }) {
  const ready = useGameStore((store) => store.ready);
  const player = game.players[game.currentPlayer];
  return (
    <div
      className={`pass ${player?.color ?? ''}`}
      role="dialog"
      aria-label="Pass the phone"
    >
      <h2>Pass to {player?.name}</h2>
      <button onClick={ready} autoFocus>
        Ready
      </button>
    </div>
  );
}
