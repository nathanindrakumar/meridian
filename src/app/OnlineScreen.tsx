import { useState } from 'react';
import { CODE_LENGTH, NAME_LENGTH, readCode } from '../online/protocol';
import { ScreenHeader } from './controls';
import { useOnline, type Problem } from './online';
import { useGameStore } from './store';

const PROBLEMS: Record<Problem, string> = {
  offline: 'Can’t reach the game server. Check your connection and try again.',
  'not-found': 'There is no game with that code. Games end a day after the last move.',
  full: 'Every seat in that game is taken.',
  started: 'That game has started without you.',
  elsewhere: 'This game is open in another tab, so it was closed here.',
  version:
    'This copy of Meridian is out of date. Close it, open it again, and tap “Update ' +
    'available” on the menu.',
};

/** What went wrong with the online game, if anything did. */
export function OnlineProblem() {
  const problem = useOnline((store) => store.problem);
  return problem && <p role="alert">{PROBLEMS[problem]}</p>;
}

/** Joining a friend's game, or starting one for friends to join. */
export function OnlineScreen() {
  const show = useGameStore((store) => store.show);
  const { name, setName, invitation, join, leave, status } = useOnline();
  const [typed, setTyped] = useState(invitation);
  const code = readCode(typed);
  const isBusy = status !== 'off';

  return (
    <main className="screen online">
      <ScreenHeader
        title="Play online"
        onBack={() => {
          leave();
          show('menu');
        }}
      />
      <p>
        For 2 to 6 people, each on their own phone. You need a connection, but no account.
      </p>

      <h2>
        <label htmlFor="name">Your name</label>
      </h2>
      <input
        id="name"
        value={name}
        placeholder="What your friends call you"
        maxLength={NAME_LENGTH}
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
      />

      <h2>
        <label htmlFor="code">Join a friend’s game</label>
      </h2>
      {/* In a form, the Go key on the phone's keyboard does the same as the button. */}
      <form
        className="join"
        onSubmit={(event) => {
          event.preventDefault(); // The browser would load a new page.
          if (code && !isBusy) join(code);
        }}
      >
        <input
          id="code"
          value={typed}
          placeholder="Code"
          // Room for a space or a dash in the middle.
          maxLength={CODE_LENGTH + 2}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
        />
        <button className={code ? 'primary' : ''} disabled={!code || isBusy}>
          {isBusy ? 'Joining…' : 'Join'}
        </button>
      </form>
      <OnlineProblem />

      <h2>Or start your own</h2>
      <button
        className={code ? '' : 'primary'}
        disabled={isBusy}
        onClick={() => show('newOnlineGame')}
      >
        New online game
      </button>
    </main>
  );
}
