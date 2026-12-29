import { useSyncExternalStore } from 'react';

/** A phone on its side. A tablet has room to spare, so it keeps the upright layout. */
const query = window.matchMedia('(orientation: landscape) and (max-height: 500px)');

/**
 * Whether the game is laid out for a phone on its side. styles.css has the same condition.
 *
 * The browser knows this, and not React. useSyncExternalStore connects the two: the first
 * function tells React when to look again, and the second one looks.
 */
export function useSideways(): boolean {
  return useSyncExternalStore(
    (lookAgain) => {
      query.addEventListener('change', lookAgain);
      return () => query.removeEventListener('change', lookAgain);
    },
    () => query.matches,
  );
}
