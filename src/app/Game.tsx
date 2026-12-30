import { useEffect } from 'react';
import type { GameState } from '../core';
import { MapView } from './MapView';
import { Panel } from './panels/Panel';
import { PassDevice } from './PassDevice';
import { PlayerBar } from './PlayerBar';
import { useSettings } from './settings';
import { isBotTurn, isHandoff, useGameStore } from './store';
import { useOnline } from './online';

/** Milliseconds between a bot's actions, so that you can follow them. */
const BOT_DELAYS = { normal: 600, fast: 200, instant: 0 };

/** Milliseconds between a friend's actions online, if several arrive at once. */
const FRIEND_DELAY = 200;

/** In manual setup each bot places dozens of armies, one at a time. */
const SETUP_DELAY = 100;

/** The game screen: players at the top, then the map, then the controls. */
export function Game({ game }: { game: GameState }) {
  const { playBotMove, skipBotTurn, playStep, remote } = useGameStore();
  // In an online game, the next move that has arrived but hasn't been shown.
  const waiting = useGameStore((store) => store.queue[0]);
  const status = useOnline((store) => store.status);
  const handoff = useGameStore(isHandoff);
  const speed = useSettings((store) => store.botSpeed);

  // useEffect runs code after the screen is drawn, here each time `game` changes. While
  // it is a bot's turn, each move sets a timer for the next one. Online, the moves come from
  // the server, and the timer only shows them at a pace to follow. The function it returns
  // cleans up, so leaving the game or skipping ahead cancels a timer that is waiting.
  useEffect(() => {
    if (remote ? !waiting : !isBotTurn(game)) return;
    const longest = game.phase === 'setup' ? SETUP_DELAY : Infinity;
    const usual = isBotTurn(game) ? BOT_DELAYS[speed] : FRIEND_DELAY;
    const play = remote ? playStep : playBotMove;
    const timer = setTimeout(
      isBotTurn(game) && speed === 'instant' ? skipBotTurn : play,
      Math.min(usual, longest),
    );
    return () => clearTimeout(timer);
  }, [game, remote, waiting, speed, playBotMove, playStep, skipBotTurn]);

  return (
    <>
      {/* `inert` switches off taps and VoiceOver for everything inside. */}
      <main className={handoff ? 'game blurred' : 'game'} inert={handoff}>
        <PlayerBar game={game} />
        <MapView game={game} />
        <Panel game={game} />
      </main>
      {remote && status !== 'on' && (
        <p className="notice" role="status">
          Reconnecting…
        </p>
      )}
      {handoff && <PassDevice game={game} />}
    </>
  );
}
