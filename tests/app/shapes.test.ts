import { describe, expect, it } from 'vitest';
import { continentBorders, pathOf, placeDice, routeLines } from '../../src/app/shapes';
import { getMap, MAPS, type MapDefinition, type Point } from '../../src/core';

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

it('finds borders on islands too', () => {
  const islet = getMap('islet');
  // Turn the first territory's outline into an island. Its borders should stay the same.
  const [first, ...others] = islet.territories.map((t) => ({ ...t, continent: t.id }));
  const moved = { ...first!, polygon: [], islands: [first!.polygon] };
  expect(continentBorders({ ...islet, territories: [moved, ...others] })).toHaveLength(
    continentBorders({ ...islet, territories: [first!, ...others] }).length,
  );
});

it('draws all of a territory as one path', () => {
  const territory = {
    ...getMap('islet').territories[0]!,
    polygon: [
      [0, 0],
      [0.5, 0],
      [0.5, 0.5],
    ] as Point[],
    islands: [
      [
        [0.8, 0.8],
        [1, 0.8],
        [1, 1],
      ],
    ] as Point[][],
  };
  expect(pathOf(territory, ([x, y]) => [x * 10, y * 20])).toBe(
    'M0,0L5,0L5,10ZM8,16L10,16L10,20Z',
  );
});

describe('sea routes', () => {
  /** Two territories with their labels near the left and right edges. */
  const apart = (wraps: boolean): MapDefinition => {
    const islet = getMap('islet');
    const at: Point[] = [
      [0.1, 0.2],
      [0.9, 0.4],
    ];
    const territories = islet.territories.map((t, i) => ({
      ...t,
      labelPoint: at[i] ?? t.labelPoint,
    }));
    return { ...islet, wraps, territories };
  };

  it('are one straight line', () => {
    expect(routeLines(apart(false), ['i01', 'i02'])).toEqual([
      [
        [0.1, 0.2],
        [0.9, 0.4],
      ],
    ]);
  });

  it('go round the edge of the world when that is shorter', () => {
    const lines = routeLines(apart(true), ['i01', 'i02']);
    const rounded = lines.map((line) => line.map((p) => p.map((n) => +n.toFixed(6))));
    expect(rounded).toEqual([
      [
        [0.1, 0.2],
        [-0.1, 0.4],
      ],
      [
        [1.1, 0.2],
        [0.9, 0.4],
      ],
    ]);
    // The other way round is the same route.
    expect(routeLines(apart(true), ['i02', 'i01'])).toHaveLength(2);
    // Meridian doesn't wrap. On Earth, only Alaska to Chukotka crosses the Pacific.
    const count = (id: string) =>
      getMap(id).seaRoutes.filter((route) => routeLines(getMap(id), route).length === 2);
    expect(count('meridian-world')).toHaveLength(0);
    expect(count('earth')).toHaveLength(1);
  });
});

describe.each(MAPS.map((map) => [map.name, map] as const))(
  'placing the dice on %s',
  (_name, map) => {
    const size: Point = [map.gridWidth, map.gridWidth / map.aspectRatio];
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
  },
);
