/** The player's settings. They stay on the phone, separately from the game. */
import { create } from 'zustand';
import { parse, readText, writeText } from './storage';

/** The values each choice can have. The types below are worked out from these lists. */
const BOT_SPEEDS = ['normal', 'fast', 'instant'] as const;
const APPEARANCES = ['system', 'light', 'dark'] as const;

export interface Settings {
  botSpeed: (typeof BOT_SPEEDS)[number];
  /** Whether the attack panel shows the chance of winning. */
  showOdds: boolean;
  /**
   * Whether placed armies can be taken back. The game then waits after the last one.
   * Otherwise the attack starts straight away.
   */
  undoPlacements: boolean;
  confirmEndPhase: boolean;
  appearance: (typeof APPEARANCES)[number];
}

export const DEFAULT_SETTINGS: Settings = {
  botSpeed: 'normal',
  showOdds: true,
  undoPlacements: false,
  confirmEndPhase: false,
  appearance: 'system',
};

const KEY = 'meridian.settings';

/** Reads the settings, using the default for any that are missing or make no sense. */
export function readSettings(): Settings {
  const found = (parse(readText(KEY) ?? '') ?? {}) as Partial<Settings>;
  const { botSpeed, appearance } = DEFAULT_SETTINGS;
  const onOrOff = (key: 'showOdds' | 'undoPlacements' | 'confirmEndPhase') => {
    const value = found[key];
    return typeof value === 'boolean' ? value : DEFAULT_SETTINGS[key];
  };
  return {
    botSpeed: BOT_SPEEDS.find((speed) => speed === found.botSpeed) ?? botSpeed,
    showOdds: onOrOff('showOdds'),
    undoPlacements: onOrOff('undoPlacements'),
    confirmEndPhase: onOrOff('confirmEndPhase'),
    appearance: APPEARANCES.find((each) => each === found.appearance) ?? appearance,
  };
}

interface SettingsStore extends Settings {
  change: (changes: Partial<Settings>) => void;
}

export const useSettings = create<SettingsStore>()((set, get) => ({
  ...readSettings(),
  change: (changes) => {
    set(changes);
    // JSON leaves functions out, so this stores the settings and not `change`.
    writeText(KEY, JSON.stringify(get()));
  },
}));
