/** Works out where to draw extra things on the map. It knows nothing about React. */
import type { MapDefinition, Point, Territory, TerritoryId } from '../core';

/** Whether a map is so wide that it only fits an upright phone if it is small. */
export const isWide = (map: MapDefinition) => map.aspectRatio > 1;

/** Every outline of a territory: its main piece of land, and then any other islands. */
const outlinesOf = ({ polygon, islands }: Territory): Point[][] => [polygon, ...islands];

/**
 * All of a territory as one SVG path. `place` turns a position on the map, from 0 to 1,
 * into one in the drawing.
 */
export function pathOf(territory: Territory, place: (point: Point) => Point): string {
  return outlinesOf(territory)
    .map((outline) => `M${outline.map((point) => place(point).join()).join('L')}Z`)
    .join('');
}

/**
 * The lines that show a sea route, from label to label.
 *
 * On a globe, Alaska and the far east of Russia are neighbours, but on a flat map they are
 * at opposite ends. Then this gives two lines: each starts at one of the labels and runs
 * off the edge towards the other. The drawing cuts off what is outside the map.
 */
export function routeLines(
  map: MapDefinition,
  [a, b]: [TerritoryId, TerritoryId],
): [Point, Point][] {
  const labelOf = (id: TerritoryId): Point =>
    map.territories.find((territory) => territory.id === id)?.labelPoint ?? [0, 0];
  const [ax, ay] = labelOf(a);
  const [bx, by] = labelOf(b);
  const straight: [Point, Point][] = [
    [
      [ax, ay],
      [bx, by],
    ],
  ];
  if (!map.wraps || Math.abs(ax - bx) <= 0.5) return straight;

  const turn = ax < bx ? 1 : -1;
  return [
    [
      [ax, ay],
      [bx - turn, by],
    ],
    [
      [ax + turn, ay],
      [bx, by],
    ],
  ];
}

/**
 * The land borders between continents, as short straight lines.
 *
 * Neighbours share the exact same points along their border. So an edge that belongs to
 * two territories is a border, and if their continents differ, it is one of these.
 */
export function continentBorders(map: MapDefinition): [Point, Point][] {
  const borders: [Point, Point][] = [];
  const seen = new Map<string, string>();
  for (const territory of map.territories) {
    const { continent } = territory;
    for (const outline of outlinesOf(territory)) {
      outline.forEach((start, index) => {
        const end = outline[(index + 1) % outline.length] ?? start;
        // The two owners list the edge in opposite directions, so sort its ends.
        const key = [start.join(), end.join()].sort().join(' ');
        const other = seen.get(key);
        if (other !== undefined && other !== continent) borders.push([start, end]);
        seen.set(key, continent);
      });
    }
  }
  return borders;
}

/** A rectangle on the map's grid. */
export type Box = [topLeft: Point, bottomRight: Point];

/** The space for a badge and its territory's name, given the badge's centre. */
export const badgeBox = ([x, y]: Point): Box => [
  [x - 30, y - 30],
  [x + 30, y + 30],
];

/** The sizes of the dice, and of the plate they lie on. */
export const DIE = 13;
export const GAP = 3;
export const PLATE: Point = [3 * DIE + 4 * GAP, 2 * DIE + 3 * GAP];

/** Where the plate goes for a battle between two badges. */
export function diceBox(attacker: Point, target: Point, mapSize: Point): Box {
  const [x, y] = placeDice(attacker, target, PLATE, mapSize);
  return [
    [x, y],
    [x + PLATE[0], y + PLATE[1]],
  ];
}

/** How much room a badge needs around its centre. */
const BADGE_ROOM = 12;

/**
 * The top left corner for a box of dice: next to the target's badge, inside the map, and
 * not on top of the attacker's badge. All sizes are on the map's grid.
 */
export function placeDice(
  attacker: Point,
  target: Point,
  [width, height]: Point,
  [mapWidth, mapHeight]: Point,
): Point {
  const [x, y] = target;
  // Slide along the edge of the map rather than over it.
  const middle = Math.min(Math.max(x - width / 2, 0), mapWidth - width);
  const level = Math.min(Math.max(y - height / 2, 0), mapHeight - height);
  const above = y - 16 - height;
  // Further away below, because the territory's name is there.
  const below = Math.min(y + 22, mapHeight - height);
  const before = x - 16 - width;
  const after = x + 24;
  const sides: Point[] = [
    [middle, above],
    [middle, below],
    [before, level],
    [after, level],
  ];
  // Near a corner of the map, the attacker can be in the way on every side that has room.
  // Then slide the dice along one of the sides, until they are just past its badge.
  const [badgeX, badgeY] = attacker;
  const pastBadge = [
    ...[above, below].flatMap((top): Point[] => [
      [badgeX - BADGE_ROOM - width, top],
      [badgeX + BADGE_ROOM, top],
    ]),
    ...[before, after].flatMap((left): Point[] => [
      [left, badgeY - BADGE_ROOM - height],
      [left, badgeY + BADGE_ROOM],
    ]),
  ];

  const fits = ([left, top]: Point) =>
    left >= 0 && top >= 0 && left + width <= mapWidth && top + height <= mapHeight;
  const covers = ([left, top]: Point, [centerX, centerY]: Point) =>
    centerX > left - BADGE_ROOM &&
    centerX < left + width + BADGE_ROOM &&
    centerY > top - BADGE_ROOM &&
    centerY < top + height + BADGE_ROOM;
  const isFree = (spot: Point) =>
    fits(spot) && !covers(spot, attacker) && !covers(spot, target);
  const distance = ([left, top]: Point) =>
    Math.hypot(left + width / 2 - x, top + height / 2 - y);

  const [closest] = pastBadge.filter(isFree).sort((a, b) => distance(a) - distance(b));
  return sides.find(isFree) ?? closest ?? [middle, level];
}
