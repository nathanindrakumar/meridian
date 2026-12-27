import { describe, expect, it } from 'vitest';
import { getMap, parseMap } from '../../src/core';
import islet from '../../src/maps/islet.json';

/** A copy of Islet that a test can damage. `any` lets it break the types on purpose. */
function brokenIslet(damage: (map: any) => void): unknown {
  const copy = structuredClone(islet);
  damage(copy);
  return copy;
}

describe('Islet, the test map', () => {
  it('is valid, with 12 territories in 3 continents', () => {
    const map = parseMap(islet);
    expect(map.territories).toHaveLength(12);
    expect(map.continents).toHaveLength(3);
    expect(getMap('islet')).toEqual(map);
  });

  it('keeps every label inside its rectangle', () => {
    for (const { polygon, labelPoint } of parseMap(islet).territories) {
      const xs = polygon.map(([x]) => x);
      const ys = polygon.map(([, y]) => y);
      expect(labelPoint[0]).toBeGreaterThan(Math.min(...xs));
      expect(labelPoint[0]).toBeLessThan(Math.max(...xs));
      expect(labelPoint[1]).toBeGreaterThan(Math.min(...ys));
      expect(labelPoint[1]).toBeLessThan(Math.max(...ys));
    }
  });
});

describe('parseMap', () => {
  it.each<[string, (map: any) => void, RegExp]>([
    ['a missing field', (m) => delete m.territories[0].name, /name/],
    ['a field of the wrong type', (m) => (m.continents[0].bonus = '5'), /bonus/],
    ['a duplicate territory', (m) => (m.territories[1].id = 'i01'), /i01/],
    ['a duplicate continent', (m) => (m.continents[1].id = 'highmoor'), /highmoor/],
    [
      'an unknown continent',
      (m) => (m.territories[0].continent = 'atlantis'),
      /atlantis/,
    ],
    ['an unknown neighbour', (m) => m.territories[0].neighbors.push('i99'), /i99/],
    ['a one-way border', (m) => m.territories[0].neighbors.pop(), /i03.*i01/],
    ['its own neighbour', (m) => m.territories[0].neighbors.push('i01'), /itself/],
    ['a repeated neighbour', (m) => m.territories[0].neighbors.push('i02'), /twice/],
    ['a sea route that is not a border', (m) => m.seaRoutes.push(['i01', 'i12']), /i12/],
    ['a bonus of 0', (m) => (m.continents[0].bonus = 0), /bonus/],
    [
      'a point off the map',
      (m) => (m.territories[0].labelPoint = [1.2, 0]),
      /labelPoint/,
    ],
    ['a polygon with 2 points', (m) => m.territories[0].polygon.splice(2), /polygon/],
    [
      'a continent with 1 territory',
      (m) => {
        m.continents.push({ id: 'tiny', name: 'Tiny', bonus: 1 });
        m.territories[0].continent = 'tiny';
      },
      /tiny/,
    ],
    [
      'an island nobody can reach',
      (m) => {
        // Remove both sea routes, which cuts Highmoor off from the rest.
        const cut = (a: number, b: string) =>
          (m.territories[a].neighbors = m.territories[a].neighbors.filter(
            (id: string) => id !== b,
          ));
        cut(2, 'i05');
        cut(4, 'i03');
        cut(3, 'i10');
        cut(9, 'i04');
        m.seaRoutes = [];
      },
      /connected/,
    ],
  ])('rejects %s', (_name, damage, message) => {
    expect(() => parseMap(brokenIslet(damage))).toThrow(message);
  });

  it('rejects something that is not a map at all', () => {
    expect(() => parseMap(null)).toThrow();
    expect(() => parseMap([])).toThrow();
  });
});

it('getMap rejects an unknown map', () => {
  expect(() => getMap('nowhere')).toThrow(/nowhere/);
});
