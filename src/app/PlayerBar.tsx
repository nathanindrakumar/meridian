import type { GameState } from '../core';
import { playerLabel } from './describe';
import { useGameStore } from './store';

/** One chip per player in turn order: colour, territories and cards. */
export function PlayerBar({ game }: { game: GameState }) {
  const show = useGameStore((store) => store.show);
  const owners = Object.values(game.territories).map((territory) => territory.owner);

  return (
    <header className="players">
      <ul>
        {game.players.map((player, index) => {
          const territories = owners.filter((owner) => owner === index).length;
          const cards = player.cards.length;
          const current = index === game.currentPlayer && game.phase !== 'gameOver';
          return (
            // `key` tells React which item is which when a list changes.
            <li
              key={player.color}
              className={`${player.color} ${player.alive ? '' : 'out'}`}
              aria-current={current ? 'true' : undefined}
              aria-label={`${playerLabel(player)}: ${territories} territories, ${cards} cards`}
            >
              <span className="dot" />
              <b>{territories}</b>
              <small>
                {cards > 0 && <span className="card-icon" />}
                {cards > 0 && cards}
              </small>
            </li>
          );
        })}
      </ul>
      <button onClick={() => show('menu')}>Menu</button>
    </header>
  );
}
