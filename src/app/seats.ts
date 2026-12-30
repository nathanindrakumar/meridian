/** The choices on the New Game screen, and how they become a game. No React here. */
import {
  COLORS,
  type Difficulty,
  type PlayerColor,
  type RuleSet,
  type Seat,
} from '../core';

export interface SeatChoice {
  /** Empty means "use the default name". */
  name: string;
  color: PlayerColor;
  player: 'human' | Difficulty;
}

export interface RuleChoices {
  quickGame: boolean;
  manualSetup: boolean;
  classicFortify: boolean;
}

/** You against 3 Normal bots. */
export const QUICK_START: SeatChoice[] = COLORS.slice(0, 4).map((color, index) => ({
  name: '',
  color,
  player: index === 0 ? 'human' : 'normal',
}));

/** You, a friend and 2 Normal bots. */
export const ONLINE_START: SeatChoice[] = QUICK_START.map((seat, index) => ({
  ...seat,
  player: index < 2 ? 'human' : 'normal',
}));

export const MIN_SEATS = 2;
export const MAX_SEATS = COLORS.length;

/** Adds a bot in the first colour that is free. */
export function addSeat(choices: SeatChoice[]): SeatChoice[] {
  const color = COLORS.find((each) => !choices.some((choice) => choice.color === each));
  return color ? [...choices, { name: '', color, player: 'normal' }] : choices;
}

export function removeSeat(choices: SeatChoice[], index: number): SeatChoice[] {
  if (choices.length <= MIN_SEATS) return choices;
  return choices.filter((_, each) => each !== index);
}

/** Changes one seat. If its new colour is taken, the two seats swap colours. */
export function changeSeat(
  choices: SeatChoice[],
  index: number,
  changes: Partial<SeatChoice>,
): SeatChoice[] {
  const oldColor = choices[index]?.color;
  return choices.map((choice, each) => {
    if (each === index) return { ...choice, ...changes };
    if (oldColor && choice.color === changes.color) return { ...choice, color: oldColor };
    return choice;
  });
}

/** The name for a seat that wasn't given one. */
export function defaultName(choices: SeatChoice[], index: number): string {
  const choice = choices[index];
  if (choice?.player !== 'human') {
    const color = choice?.color ?? '';
    return color.charAt(0).toUpperCase() + color.slice(1);
  }
  const alone = choices.filter(({ player }) => player === 'human').length === 1;
  return alone ? 'You' : `Player ${index + 1}`;
}

export function toSeats(choices: SeatChoice[]): Seat[] {
  return choices.map(({ name, color, player }, index) => ({
    name: name.trim() || defaultName(choices, index),
    color,
    kind: player === 'human' ? 'human' : 'ai',
    difficulty: player === 'human' ? null : player,
  }));
}

/** Only the rules that differ from the standard ones. */
export function toRules(choices: RuleChoices): Partial<RuleSet> {
  const rules: Partial<RuleSet> = {};
  if (choices.quickGame) rules.winPercent = 70;
  if (choices.manualSetup) rules.manualSetup = true;
  if (choices.classicFortify) rules.fortify = 'adjacent';
  return rules;
}
