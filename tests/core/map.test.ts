import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getMap,
  MAPS,
  parseMap,
  STANDARD_MAP,
  type MapDefinition,
  type MapKind,
  type Point,
  type Territory,
} from '../../src/core';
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
});

describe('the maps to choose from', () => {
  it('are every map file except Islet, starting with the standard one', () => {
    const files = readdirSync('src/maps').map((file) => file.replace('.json', ''));
    const ids = MAPS.map((map) => map.id);
    expect([...ids, 'islet'].sort()).toEqual(files.sort());
    expect(ids[0]).toBe(STANDARD_MAP);
  });

  it('have different names', () => {
    expect(new Set(MAPS.map((map) => map.name)).size).toBe(MAPS.length);
  });

  it('come in two kinds, invented ones and real places', () => {
    const named = (kind: MapKind) =>
      MAPS.filter((m) => m.kind === kind).map((m) => m.name);
    expect(named('fictional')).toEqual([
      'Meridian',
      'Innermere',
      'Lantern Isles',
      'Twinshore',
    ]);
    expect(named('realistic')).toEqual([
      'Earth',
      'South East Asia',
      'South Asia',
      'British Isles',
    ]);
  });
});

/** Every map as a [name, map] pair, which is what describe.each wants. */
const named = (maps: MapDefinition[]) =>
  maps.map((map): [string, MapDefinition] => [map.name, map]);

describe.each(named(MAPS))('%s', (_name, map) => {
  it('has 24 to 42 territories, in 4 to 6 continents of 4 to 12', () => {
    expect(map.territories.length).toBeGreaterThanOrEqual(24);
    expect(map.territories.length).toBeLessThanOrEqual(42);
    expect(map.continents.length).toBeGreaterThanOrEqual(4);
    expect(map.continents.length).toBeLessThanOrEqual(6);
    for (const { id } of map.continents) {
      const size = map.territories.filter((t) => t.continent === id).length;
      expect(size).toBeGreaterThanOrEqual(4);
      expect(size).toBeLessThanOrEqual(12);
    }
    expect(getMap(map.id)).toBe(map);
  });

  it('gives every territory and continent a different name', () => {
    const names = [...map.territories, ...map.continents].map((each) => each.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has a way into every continent from at least two others', () => {
    // Except that Oceania can only be reached from Asia, which was a choice.
    const corner = map.id === 'earth' ? 'oceania' : null;
    const continentOf = new Map(map.territories.map((t) => [t.id, t.continent]));
    for (const { id } of map.continents) {
      const around = map.territories
        .filter((t) => t.continent === id)
        .flatMap((t) => t.neighbors.map((neighbor) => continentOf.get(neighbor)));
      const others = new Set(around.filter((other) => other !== id));
      if (id === corner) expect([...others]).toEqual(['asia']);
      else expect(others.size).toBeGreaterThan(1);
    }
  });
});

/** The edges of a polygon, as pairs of points. */
const edgesOf = (polygon: Point[]) =>
  polygon.map((point, i): [Point, Point] => [point, polygon[(i + 1) % polygon.length]!]);

/** Every outline of a territory: the main one, and then its islands. */
const outlinesOf = ({ polygon, islands }: Territory) => [polygon, ...islands];

/** Counts how often a line from the point to the right edge crosses the outline. */
function isInside([x, y]: Point, polygon: Point[]): boolean {
  const crossings = edgesOf(polygon).filter(
    ([[x1, y1], [x2, y2]]) =>
      y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1),
  );
  return crossings.length % 2 === 1;
}

/** Whether two lines properly cross. Lines that only share an end don't. */
function cross([a, b]: [Point, Point], [c, d]: [Point, Point]): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

describe.each(named([parseMap(islet), ...MAPS]))('the shapes on %s', (_name, map) => {
  it('keep every label inside', () => {
    for (const { id, polygon, labelPoint } of map.territories) {
      expect(isInside(labelPoint, polygon), id).toBe(true);
    }
  });

  it('never cross themselves', () => {
    for (const territory of map.territories) {
      const edges = outlinesOf(territory).flatMap(edgesOf);
      const crossing = edges.some((one, i) =>
        edges.slice(i + 1).some((two) => cross(one, two)),
      );
      expect(crossing, territory.id).toBe(false);
    }
  });

  it('leave the continent names in the sea', () => {
    for (const { name, labelPoint } of map.continents) {
      const hit = map.territories.find((t) =>
        outlinesOf(t).some((outline) => isInside(labelPoint, outline)),
      );
      expect(hit?.name, name).toBeUndefined();
    }
  });
});

describe('parseMap', () => {
  it('reads the optional fields, or fills them in', () => {
    const plain = parseMap(islet);
    expect(plain.territories[0]?.islands).toEqual([]);
    expect(plain.wraps).toBe(false);
    expect(plain.gridWidth).toBe(300);

    const island = [
      [0.05, 0.05],
      [0.1, 0.05],
      [0.1, 0.1],
    ];
    const map = parseMap(
      brokenIslet((m) => {
        m.territories[0].islands = [island];
        m.wraps = true;
        m.gridWidth = 450;
      }),
    );
    expect(map.territories[0]?.islands).toEqual([island]);
    expect(map.wraps).toBe(true);
    expect(map.gridWidth).toBe(450);
  });

  it.each<[string, (map: any) => void, RegExp]>([
    ['a missing field', (m) => delete m.territories[0].name, /name/],
    ['a map with no description', (m) => delete m.description, /description/],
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
    ['a continent with no label', (m) => delete m.continents[0].labelPoint, /labelPoint/],
    ['a bonus of 0', (m) => (m.continents[0].bonus = 0), /bonus/],
    [
      'a point off the map',
      (m) => (m.territories[0].labelPoint = [1.2, 0]),
      /labelPoint/,
    ],
    ['a polygon with 2 points', (m) => m.territories[0].polygon.splice(2), /polygon/],
    [
      'an island with 2 points',
      (m) => {
        m.territories[0].islands = [m.territories[0].polygon.slice(2)];
      },
      /islands/,
    ],
    ['an unknown kind of map', (m) => (m.kind = 'imaginary'), /kind/],
    ['an edge setting that is not true or false', (m) => (m.wraps = 'yes'), /wraps/],
    ['a grid with no width', (m) => (m.gridWidth = 0), /gridWidth/],
    [
      'a continent with 1 territory',
      (m) => {
        m.continents.push({ id: 'tiny', name: 'Tiny', bonus: 1, labelPoint: [0, 0] });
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
