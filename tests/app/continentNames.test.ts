import { describe, expect, it } from 'vitest';
import { slideNames, type ContinentName } from '../../src/app/continentNames';
import { isWide } from '../../src/app/shapes';
import { getMap, MAPS, type Point } from '../../src/core';

describe('sliding the names of continents', () => {
  // Two rows, like on Earth. Every name is 40 wide.
  const names: ContinentName[] = [
    { home: [60, 10], width: 40, badges: [30, 90, 210] },
    { home: [300, 10], width: 40, badges: [270, 350] },
    { home: [500, 10], width: 40, badges: [340, 480, 560] },
    { home: [230, 300], width: 40, badges: [150, 200] },
  ];
  const slide = (left: number, right: number) => slideNames(names, [left, right]);

  it('leaves them at home while there is room', () => {
    expect(slide(0, 600)).toEqual([60, 300, 500, 230]);
  });

  it('brings a name onto the screen if some of its continent is there', () => {
    const [west = 0, , east = 0, south] = slide(180, 420);
    expect(west).toBeGreaterThanOrEqual(180 + 20);
    expect(west).toBeLessThan(180 + 30);
    expect(east).toBeLessThanOrEqual(420 - 20);
    expect(east).toBeGreaterThan(420 - 30);
    expect(south).toBe(230);
  });

  it('leaves a name behind once all of its continent is off the screen', () => {
    expect(slide(400, 600)[0]).toBe(60);
    expect(slide(400, 600)[3]).toBe(230);
  });

  it('keeps names in a row from covering each other', () => {
    for (let left = 0; left <= 420; left += 5) {
      const right = left + 180;
      const places = slide(left, right);
      const row = places.slice(0, 3).sort((a, b) => a - b);
      expect(row[1]! - row[0]!).toBeGreaterThanOrEqual(40);
      expect(row[2]! - row[1]!).toBeGreaterThanOrEqual(40);
      names.forEach(({ badges }, index) => {
        if (!badges.some((x) => x >= left && x <= right)) return;
        expect(places[index]! - 20).toBeGreaterThanOrEqual(left);
        expect(places[index]! + 20).toBeLessThanOrEqual(right);
      });
    }
  });
});

describe.each(MAPS.filter(isWide).map((map) => [map.name, map] as const))(
  'the names of continents on %s',
  (_name, map) => {
    const size: Point = [map.gridWidth, map.gridWidth / map.aspectRatio];
    const rows = map.continents.map(({ labelPoint }) => labelPoint[1] * size[1]);

    it('can slide all the way along their row without covering a badge or a name', () => {
      for (const { labelPoint } of map.territories) {
        // A badge goes up to 13 above the label's point, and a territory's name down to
        // about 16 below it. A continent's name reaches 4 from its middle.
        const y = labelPoint[1] * size[1];
        for (const row of rows) {
          const isClear = y + 16 <= row - 4 || y - 13 >= row + 4;
          expect(isClear, `${labelPoint.join()} is clear of ${row}`).toBe(true);
        }
      }
      for (const row of rows) {
        expect(row).toBeGreaterThan(6);
        expect(row).toBeLessThan(size[1] - 6);
      }
    });

    it('all show in any view as wide as a phone starts with', () => {
      const names = map.continents.map(({ id, name, bonus, labelPoint: [x, y] }) => ({
        home: [x * size[0], y * size[1]] as Point,
        // Wider than in any font that a phone is likely to have.
        width: `${name} +${bonus}`.length * 6,
        badges: map.territories
          .filter((territory) => territory.continent === id)
          .map((territory) => territory.labelPoint[0] * size[0]),
      }));
      for (let left = 0; left <= size[0] - 240; left += 2) {
        const right = left + 240;
        slideNames(names, [left, right]).forEach((x, index) => {
          const { width, badges } = names[index]!;
          if (!badges.some((badge) => badge >= left && badge <= right)) return;
          expect(x - width / 2).toBeGreaterThanOrEqual(left);
          expect(x + width / 2).toBeLessThanOrEqual(right);
        });
      }
    });
  },
);

it('has no sea lane between Oceania and South America', () => {
  const { territories, seaRoutes } = getMap('earth');
  const idOf = (name: string) => territories.find((it) => it.name === name)!.id;
  const neighborsOf = (name: string) =>
    territories.find((it) => it.name === name)!.neighbors;
  expect(neighborsOf('Tasman')).not.toContain(idOf('Patagonia'));
  expect(neighborsOf('Patagonia')).not.toContain(idOf('Tasman'));
  const pair = [idOf('Tasman'), idOf('Patagonia')];
  expect(seaRoutes.filter((route) => route.every((id) => pair.includes(id)))).toEqual([]);
});
