import type { GameState } from '../core';
import { playerLabel } from './describe';
import { useOnline } from './online';
import { useGameStore } from './store';

/** One chip per player in turn order: colour, territories and cards. */
export function PlayerBar({ game }: { game: GameState }) {
  const { show, remote } = useGameStore();
  const connected = useOnline((store) => store.connected);
  const owners = Object.values(game.territories).map((territory) => territory.owner);

  return (
    <header className="players">
      <ul>
        {game.players.map((player, index) => {
          const territories = owners.filter((owner) => owner === index).length;
          const cards = player.cards.length;
          const current = index === game.currentPlayer && game.phase !== 'gameOver';
          // Only an online game has these two.
          const isMe = player.color === remote?.me;
          const isAway =
            remote !== null &&
            player.kind === 'human' &&
            !connected.some((color) => color === player.color);
          return (
            // `key` tells React which item is which when a list changes.
            <li
              key={player.color}
              className={[
                player.color,
                player.alive ? '' : 'out',
                isMe ? 'me' : '',
                isAway ? 'away' : '',
              ].join(' ')}
              aria-current={current ? 'true' : undefined}
              aria-label={
                `${playerLabel(player)}: ${territories} territories, ${cards} cards` +
                (isMe ? ', you' : '') +
                (isAway ? ', not connected' : '')
              }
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
