import { expect, it } from 'vitest';
import { continentBorders } from '../../src/app/shapes';
import { getMap, type MapDefinition } from '../../src/core';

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
