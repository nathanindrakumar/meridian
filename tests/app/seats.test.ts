import { describe, expect, it } from 'vitest';
import {
  addSeat,
  changeSeat,
  defaultName,
  QUICK_START,
  removeSeat,
  toRules,
  toSeats,
  type SeatChoice,
} from '../../src/app/seats';

const colors = (choices: SeatChoice[]) => choices.map((choice) => choice.color);
const people = (...names: string[]) =>
  names.reduce(
    (choices, name, index) => changeSeat(choices, index, { player: 'human', name }),
    QUICK_START,
  );

it('starts with you against 3 Normal bots', () => {
  expect(toSeats(QUICK_START)).toEqual([
    { name: 'You', color: 'blue', kind: 'human', difficulty: null },
    { name: 'Vermillion', color: 'vermillion', kind: 'ai', difficulty: 'normal' },
    { name: 'Green', color: 'green', kind: 'ai', difficulty: 'normal' },
    { name: 'Orange', color: 'orange', kind: 'ai', difficulty: 'normal' },
  ]);
});

describe('changing the seats', () => {
  it('adds a bot in a free colour, up to 6 players', () => {
    const six = addSeat(addSeat(QUICK_START));
    expect(six).toHaveLength(6);
    expect(new Set(colors(six)).size).toBe(6);
    expect(addSeat(six)).toBe(six);
    // The colour of a seat that was removed is free again.
    expect(colors(addSeat(removeSeat(QUICK_START, 1)))).toContain('vermillion');
  });

  it('keeps at least 2 players', () => {
    const two = removeSeat(removeSeat(QUICK_START, 3), 2);
    expect(colors(two)).toEqual(['blue', 'vermillion']);
    expect(removeSeat(two, 0)).toBe(two);
  });

  it('swaps colours when the new one is taken', () => {
    const swapped = changeSeat(QUICK_START, 0, { color: 'green' });
    expect(colors(swapped)).toEqual(['green', 'vermillion', 'blue', 'orange']);
    const free = changeSeat(QUICK_START, 0, { color: 'sky' });
    expect(colors(free)).toEqual(['sky', 'vermillion', 'green', 'orange']);
  });
});

it('passes the chosen difficulty on', () => {
  const seats = toSeats(changeSeat(QUICK_START, 1, { player: 'hard' }));
  expect(seats[1]).toMatchObject({ kind: 'ai', difficulty: 'hard' });
});

describe('names', () => {
  it('uses the ones typed in, without stray spaces', () => {
    const [ana, ben] = toSeats(people(' Ana ', 'Ben'));
    expect([ana!.name, ben!.name]).toEqual(['Ana', 'Ben']);
  });

  it('numbers people who gave none, once there is more than one', () => {
    expect(defaultName(QUICK_START, 0)).toBe('You');
    const [first, second] = toSeats(people('', '  '));
    expect([first!.name, second!.name]).toEqual(['Player 1', 'Player 2']);
  });

  it('names bots after their colour', () => {
    expect(defaultName(changeSeat(QUICK_START, 1, { color: 'sky' }), 1)).toBe('Sky');
  });
});

it('turns the options into rules', () => {
  const off = { quickGame: false, manualSetup: false, classicFortify: false };
  expect(toRules(off)).toEqual({});
  expect(toRules({ ...off, quickGame: true })).toEqual({ winPercent: 70 });
  expect(toRules({ ...off, manualSetup: true })).toEqual({ manualSetup: true });
  expect(toRules({ ...off, classicFortify: true })).toEqual({ fortify: 'adjacent' });
});
