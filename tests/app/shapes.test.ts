import { describe, expect, it } from 'vitest';
import { continentBorders, placeDice } from '../../src/app/shapes';
import { getMap, type MapDefinition, type Point } from '../../src/core';

it('finds the edges between continents, and no others', () => {
  // On Islet, Westfen and Eastmere meet along one straight line. Highmoor is an island.
  const edges = continentBorders(getMap('islet'));
  expect(edges).toHaveLength(2);
  for (const [[x1], [x2]] of edges) expect([x1, x2]).toEqual([0.5, 0.5]);
});

it('finds land borders on the real map', () => {
  // Northreach meets Westermarch in the north, and Southmoor meets Duskara in the south.
  const heights = continentBorders(getMap('meridian-world')).map(([[, y]]) => y);
  expect(heights.some((y) => y < 0.4)).toBe(true);
  expect(heights.some((y) => y > 0.6)).toBe(true);
  expect(heights.every((y) => y < 0.4 || y > 0.6)).toBe(true);
});

it('finds nothing when there is only one continent', () => {
  const islet = getMap('islet');
  const joined: MapDefinition = {
    ...islet,
    territories: islet.territories.map((t) => ({ ...t, continent: 'highmoor' })),
  };
  expect(continentBorders(joined)).toEqual([]);
});

describe('placing the dice', () => {
  const map = getMap('meridian-world');
  const size: Point = [300, 300 / map.aspectRatio];
  const plate: Point = [51, 35];
  const badge = (id: string): Point => {
    const [x, y] = map.territories.find((t) => t.id === id)!.labelPoint;
    return [x * size[0], y * size[1] - 3];
  };
  /** How far a point is from the nearest part of the dice. */
  const distance = ([x, y]: Point, [left, top]: Point) =>
    Math.hypot(
      Math.max(left - x, 0, x - left - plate[0]),
      Math.max(top - y, 0, y - top - plate[1]),
    );

  const attacks = map.territories.flatMap(({ id, neighbors }) =>
    neighbors.map((to) => [id, to] as const),
  );

  it('never covers either badge or leaves the map, for any attack', () => {
    for (const [from, to] of attacks) {
      const [left, top] = placeDice(badge(from), badge(to), plate, size);
      const name = `${from} to ${to}`;
      expect(distance(badge(from), [left, top]), name).toBeGreaterThanOrEqual(10);
      expect(distance(badge(to), [left, top]), name).toBeGreaterThanOrEqual(10);
      expect(Math.min(left, top), name).toBeGreaterThanOrEqual(0);
      expect(left + plate[0], name).toBeLessThanOrEqual(size[0]);
      expect(top + plate[1], name).toBeLessThanOrEqual(size[1]);
    }
  });

  it('stays close to the target', () => {
    for (const [from, to] of attacks) {
      const corner = placeDice(badge(from), badge(to), plate, size);
      expect(distance(badge(to), corner), `${from} to ${to}`).toBeLessThan(30);
    }
  });
});
