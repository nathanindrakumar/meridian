import { useState } from 'react';
import { Confirm } from './controls';
import { QUICK_START, toSeats } from './seats';
import { useOnline } from './online';
import { timeAgo } from './save';
import { randomSeed, useGameStore } from './store';
import { useUpdate } from './update';

/** The first screen: carry on, start a game, or change the settings. */
export function Menu() {
  const { game, savedAt, saveProblem, show, resume, startGame } = useGameStore();
  const { seat, rejoin } = useOnline();
  const applyUpdate = useUpdate((store) => store.apply);
  const [asking, setAsking] = useState(false);
  // The time when the menu opened. A function here runs once, and not at every redraw.
  const [now] = useState(() => Date.now());

  const quickStart = () => startGame({ seats: toSeats(QUICK_START), seed: randomSeed() });

  return (
    <main className="menu">
      {/* Decorative, so the empty alt text tells VoiceOver to skip it. */}
      <img src="/icons/icon.svg" alt="" width={96} height={96} />
      <h1>Meridian</h1>
      <p>A strategy game of territory and conquest.</p>

      {game && (
        <button className="primary resume" onClick={resume}>
          Resume
          <small>
            Round {game.round}, {timeAgo(savedAt, now)}
          </small>
          <small>
            {game.players
              .filter((player) => player.kind !== 'neutral')
              .map((player) => player.name)
              .join(', ')}
          </small>
        </button>
      )}
      {saveProblem && (
        <p role="alert">
          Your saved game is from another version of Meridian, so it can’t be opened.
        </p>
      )}
      <button
        className={game ? '' : 'primary'}
        onClick={() => (game ? setAsking(true) : quickStart())}
      >
        Quick start
      </button>
      <button onClick={() => show('newGame')}>New game</button>
      <button onClick={() => show('online')}>Play online</button>
      {seat && (
        <button
          onClick={() => {
            // It says "Joining…" there until the game arrives.
            show('online');
            rejoin();
          }}
        >
          Back to online game {seat.code}
        </button>
      )}
      <button onClick={() => show('howToPlay')}>How to play</button>
      <button onClick={() => show('settings')}>Settings</button>
      {/* Only offered here, so that an update never interrupts a game. */}
      {applyUpdate && (
        <button className="update" onClick={applyUpdate}>
          Update available. Tap to reload.
        </button>
      )}
      <small>No accounts, ads or tracking.</small>

      {asking && (
        <Confirm action="Start" onConfirm={quickStart} onCancel={() => setAsking(false)}>
          Start a new game? It replaces the one you’re playing.
        </Confirm>
      )}
    </main>
  );
}
