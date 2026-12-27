import { useEffect } from 'react';
import type { GameState } from '../core';
import { MapView } from './MapView';
import { Panel } from './panels/Panel';
import { PlayerBar } from './PlayerBar';
import { isBotTurn, useGameStore } from './store';

/** Milliseconds between a bot's actions, so that you can follow them. */
const BOT_DELAY = 600;

/** The game screen: players at the top, then the map, then the controls. */
export function Game({ game }: { game: GameState }) {
  const playBotMove = useGameStore((store) => store.playBotMove);

  // useEffect runs code after the screen is drawn, here each time `game` changes. While
  // it is a bot's turn, each move sets a timer for the next one. The function it returns
  // cleans up, so leaving the game or skipping ahead cancels a timer that is waiting.
  useEffect(() => {
    if (!isBotTurn(game)) return;
    const timer = setTimeout(playBotMove, BOT_DELAY);
    return () => clearTimeout(timer);
  }, [game, playBotMove]);

  return (
    <main className="game">
      <PlayerBar game={game} />
      <MapView game={game} />
      <Panel game={game} />
    </main>
  );
}
