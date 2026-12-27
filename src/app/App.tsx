import { Game } from './Game';
import { Menu } from './Menu';
import { useGameStore } from './store';

/** The top-level component. It shows the menu until a game starts. */
export function App() {
  // A hook that reads one value from the store. React calls App again when it changes.
  const game = useGameStore((store) => store.game);
  return game ? <Game game={game} /> : <Menu />;
}
