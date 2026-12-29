/** Keeps the names of continents on the screen while a wide map is zoomed in. */
import { createContext } from 'react';
import type { Point } from '../core';

/** A continent's name. Everything is in the map's own units. */
export interface ContinentName {
  /** The middle of the name while there is room for it. */
  home: Point;
  width: number;
  /** How far across the map each of its territories' badges is. */
  badges: number[];
}

/**
 * The stretch of the map that is on the screen, from left to right.
 *
 * ZoomArea knows this, and the names are drawn deep inside it. A context hands a value
 * straight to whatever asks for it, so only the names are drawn again when it changes, and
 * not the territories.
 */
export const OnScreen = createContext<Point>([-Infinity, Infinity]);

/** Roughly how wide a letter is, and the least space around a name. */
const LETTER = 5;
const AIR = 3;

/** How wide a name is, with its bonus. */
export const nameWidth = (name: string, bonus: number) =>
  `${name} +${bonus}`.length * LETTER;

/**
 * Where the middle of each name goes, from left to right.
 *
 * A name leaves its home only if it would be cut off while some of its continent shows.
 * Then it slides along its row, just far enough. Names in the same row push each other
 * aside.
 */
export function slideNames(names: ContinentName[], [left, right]: Point): number[] {
  const places = names.map(({ home: [x], width, badges }) => {
    if (!badges.some((badge) => badge >= left && badge <= right)) return x;
    const reach = width / 2 + AIR;
    return Math.min(Math.max(x, left + reach), right - reach);
  });
  const isOnScreen = (index: number) => {
    const reach = (names[index]?.width ?? 0) / 2;
    const x = places[index] ?? 0;
    return x - reach >= left && x + reach <= right;
  };

  const rows = new Set(names.map(({ home }) => home[1]));
  for (const row of rows) {
    // In the order of their homes, so that names never swap places.
    const inRow = names
      .map(({ home, width }, index) => ({ home, width, index }))
      .filter(({ home, index }) => home[1] === row && isOnScreen(index))
      .sort((a, b) => a.home[0] - b.home[0]);
    // Push them apart to the right, and then back from the edge of the screen.
    let start = left;
    for (const { width, index } of inRow) {
      places[index] = Math.max(places[index] ?? 0, start + width / 2 + AIR);
      start = places[index] + width / 2;
    }
    let end = right;
    for (const { width, index } of inRow.reverse()) {
      places[index] = Math.min(places[index] ?? 0, end - width / 2 - AIR);
      end = places[index] - width / 2;
    }
  }
  return places;
}
