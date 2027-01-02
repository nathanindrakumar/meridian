import { useLayoutEffect } from 'react';
import { Game } from './Game';
import { HowToPlay } from './HowToPlay';
import { Lobby } from './Lobby';
import { Menu } from './Menu';
import { NewGame } from './NewGame';
import { OnlineScreen } from './OnlineScreen';
import { useOnline } from './online';
import { useSettings, type Settings } from './settings';
import { SettingsScreen } from './SettingsScreen';
import { useGameStore } from './store';

/** The top-level component. One value in the store picks the screen. */
export function App() {
  // A hook that reads one value from the store. React calls App again when it changes.
  const screen = useGameStore((store) => store.screen);
  const game = useGameStore((store) => store.game);
  const lobby = useOnline((store) => store.lobby);
  const appearance = useSettings((store) => store.appearance);

  // Like useEffect, but runs before the screen is drawn, so there is no flash of the
  // wrong colours when the app opens.
  useLayoutEffect(() => showAppearance(appearance), [appearance]);

  if (screen === 'game' && game) return <Game game={game} />;
  if (screen === 'newGame') return <NewGame />;
  if (screen === 'online') return <OnlineScreen />;
  if (screen === 'newOnlineGame') return <NewGame online />;
  if (screen === 'lobby' && lobby) return <Lobby lobby={lobby} />;
  if (screen === 'howToPlay') return <HowToPlay />;
  if (screen === 'settings') return <SettingsScreen />;
  return <Menu />;
}

/** Applies the Appearance setting to the parts of the page that React doesn't draw. */
function showAppearance(appearance: Settings['appearance']): void {
  // The colours in styles.css look at this.
  document.documentElement.dataset.appearance = appearance;
  // index.html has one toolbar colour for light mode and one for dark. Each has a `media`
  // condition, so to force one of them, switch the other off.
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[data-mode]')) {
    const { mode } = tag.dataset;
    if (appearance === 'system') tag.media = `(prefers-color-scheme: ${mode})`;
    else tag.media = mode === appearance ? 'all' : 'not all';
  }
}
