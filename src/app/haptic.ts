/** Vibration patterns in milliseconds: buzz, pause, buzz and so on. */
const PATTERNS = {
  tap: [10],
  refused: [15, 40, 15],
  conquered: [20, 40, 40],
};

/**
 * A small buzz, for phones that can. Safari on iPhone can't, so there it does nothing.
 * Every vibration goes through here, so that the iOS app can swap in the real thing.
 */
export function haptic(kind: keyof typeof PATTERNS): void {
  if ('vibrate' in navigator) navigator.vibrate(PATTERNS[kind]);
}
