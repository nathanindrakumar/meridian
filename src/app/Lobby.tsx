import { useState } from 'react';
import { getMap } from '../core';
import type { Lobby as LobbyData } from '../online/protocol';
import { ScreenHeader } from './controls';
import { invitationLink, useOnline } from './online';
import { useGameStore } from './store';

const BOTS = { easy: 'Easy bot', normal: 'Normal bot', hard: 'Hard bot' };

/** The wait for friends to join, before an online game starts. */
export function Lobby({ lobby }: { lobby: LobbyData }) {
  const show = useGameStore((store) => store.show);
  const { me, connected, start, leave, status } = useOnline();
  const { code, seats, host } = lobby;

  const isHost = me === host;
  const people = seats.filter((seat) => seat.player === 'human');
  const open = people.filter((seat) => seat.name === null).length;
  const hasCompany = people.length - open > 1;
  const hostName = seats.find((seat) => seat.color === host)?.name;

  return (
    <main className="screen online">
      <ScreenHeader
        title="Online game"
        onBack={() => {
          leave();
          show('menu');
        }}
      />
      {status !== 'on' && <p role="status">Reconnecting…</p>}

      {open > 0 && (
        <>
          <h2>Invite friends</h2>
          <p className="code">{code}</p>
          <ShareButton link={invitationLink(code)} />
          <p>
            The link opens in the browser. In the Home Screen app, tap Play online and
            type the code.
          </p>
        </>
      )}

      <h2>Players on {getMap(lobby.mapId).name}</h2>
      <ul className="lobby">
        {seats.map(({ name, color, player }) => (
          <li key={color} className={color}>
            <span className="dot" />
            {name === null ? <i>Open seat</i> : <span>{name}</span>}
            <small>
              {player !== 'human' && BOTS[player]}
              {color === me && 'You'}
              {player === 'human' &&
                name !== null &&
                color !== me &&
                (connected.includes(color) ? 'Here' : 'Not connected')}
            </small>
          </li>
        ))}
      </ul>

      {isHost ? (
        <>
          <button className="primary" disabled={!hasCompany} onClick={start}>
            Start game
          </button>
          {!hasCompany && <p>You can start once a friend has joined.</p>}
          {hasCompany && open > 0 && <p>Normal bots will play for the open seats.</p>}
        </>
      ) : (
        <p>{hostName} starts the game when everyone is here.</p>
      )}
    </main>
  );
}

/** Not every browser on a computer has a share sheet. */
const canShare = () => 'share' in navigator;

/** Opens the phone's own share sheet, or copies the link where there isn't one. */
function ShareButton({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      if (canShare()) {
        await navigator.share({ text: 'Play Meridian with me:', url: link });
      } else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
      }
    } catch {
      // Closing the share sheet ends up here too. The code is still on the screen.
    }
  };
  return (
    <button className="primary" onClick={() => void share()}>
      {copied ? 'Link copied' : 'Send a link'}
    </button>
  );
}
