import { useState } from 'react';
import { useGameStore, type NewGame } from './store';

/** The first screen: pick the opponents and start. */
export function Menu() {
  const startGame = useGameStore((store) => store.startGame);
  // useState remembers a value between redraws. It gives back the value and a function
  // that changes it, and changing it makes React draw the component again.
  const [opponents, setOpponents] = useState(3);
  const [difficulty, setDifficulty] = useState<NewGame['difficulty']>('normal');

  const start = () => {
    // The only place that uses real randomness. Everything in the game follows from it.
    const seed = Math.floor(Math.random() * 2 ** 32);
    startGame({ opponents, difficulty, seed });
  };

  return (
    <main className="menu">
      {/* Decorative, so the empty alt text tells VoiceOver to skip it. */}
      <img src="/icons/icon.svg" alt="" width={96} height={96} />
      <h1>Meridian</h1>
      <p>A strategy game of territory and conquest.</p>

      <label>
        Opponents
        <select
          value={opponents}
          onChange={(event) => setOpponents(Number(event.target.value))}
        >
          {[1, 2, 3, 4, 5].map((count) => (
            <option key={count}>{count}</option>
          ))}
        </select>
      </label>
      <label>
        Difficulty
        <select
          value={difficulty}
          onChange={(event) =>
            setDifficulty(event.target.value === 'easy' ? 'easy' : 'normal')
          }
        >
          <option value="easy">Easy</option>
          <option value="normal">Normal</option>
        </select>
      </label>
      <button className="primary" onClick={start}>
        Start game
      </button>
    </main>
  );
}
