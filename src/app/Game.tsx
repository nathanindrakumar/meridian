import { useEffect } from 'react';
import type { GameState } from '../core';
import { MapView } from './MapView';
import { Panel } from './panels/Panel';
import { PassDevice } from './PassDevice';
import { PlayerBar } from './PlayerBar';
import { useSettings } from './settings';
import { isBotTurn, isHandoff, useGameStore } from './store';

/** Milliseconds between a bot's actions, so that you can follow them. */
const BOT_DELAYS = { normal: 600, fast: 200, instant: 0 };

/** In manual setup each bot places dozens of armies, one at a time. */
const SETUP_DELAY = 100;

/** The game screen: players at the top, then the map, then the controls. */
export function Game({ game }: { game: GameState }) {
  const { playBotMove, skipBotTurn } = useGameStore();
  const handoff = useGameStore(isHandoff);
  const speed = useSettings((store) => store.botSpeed);

  // useEffect runs code after the screen is drawn, here each time `game` changes. While
  // it is a bot's turn, each move sets a timer for the next one. The function it returns
  // cleans up, so leaving the game or skipping ahead cancels a timer that is waiting.
  useEffect(() => {
    if (!isBotTurn(game)) return;
    const longest = game.phase === 'setup' ? SETUP_DELAY : Infinity;
    const delay = Math.min(BOT_DELAYS[speed], longest);
    const timer = setTimeout(speed === 'instant' ? skipBotTurn : playBotMove, delay);
    return () => clearTimeout(timer);
  }, [game, speed, playBotMove, skipBotTurn]);

  return (
    <>
      {/* `inert` switches off taps and VoiceOver for everything inside. */}
      <main className={handoff ? 'game blurred' : 'game'} inert={handoff}>
        <PlayerBar game={game} />
        <MapView game={game} />
        <Panel game={game} />
      </main>
      {handoff && <PassDevice game={game} />}
    </>
  );
}
