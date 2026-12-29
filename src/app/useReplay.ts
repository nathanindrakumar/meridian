import { useEffect, useMemo, useState } from 'react';
import { REPLAY_TIME, replayFrames, type Battle, type Counts } from './battle';

/** Whether the phone's Reduce Motion setting is on. */
export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Replays the latest battle. It returns the armies to show on the two badges for now,
 * or null once they should show the real game.
 *
 * The game itself never waits for this, so a quick player can carry on straight away.
 */
export function useReplay(battle: Battle | null): Counts | null {
  const [progress, setProgress] = useState({ battle, step: 0 });
  const frames = useMemo(
    () => (battle && !prefersStill() ? replayFrames(battle) : []),
    [battle],
  );

  useEffect(() => {
    if (frames.length === 0) return;
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      setProgress({ battle, step });
      if (step === frames.length) clearInterval(timer);
    }, REPLAY_TIME / frames.length);
    return () => clearInterval(timer);
  }, [battle, frames]);

  // A new battle starts from its first step, even before the timer has caught up.
  return frames[progress.battle === battle ? progress.step : 0] ?? null;
}
