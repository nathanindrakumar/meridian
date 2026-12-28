/** Works out where to draw extra things on the map. It knows nothing about React. */
import type { MapDefinition, Point } from '../core';

/**
 * The land borders between continents, as short straight lines.
 *
 * Neighbours share the exact same points along their border. So an edge that belongs to
 * two territories is a border, and if their continents differ, it is one of these.
 */
export function continentBorders(map: MapDefinition): [Point, Point][] {
  const borders: [Point, Point][] = [];
  const seen = new Map<string, string>();
  for (const { polygon, continent } of map.territories) {
    polygon.forEach((start, index) => {
      const end = polygon[(index + 1) % polygon.length] ?? start;
      // The two owners list the edge in opposite directions, so sort its ends.
      const key = [start.join(), end.join()].sort().join(' ');
      const other = seen.get(key);
      if (other !== undefined && other !== continent) borders.push([start, end]);
      seen.set(key, continent);
    });
  }
  return borders;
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
  const spots: Point[] = [
    [middle, y - 16 - height],
    // Further away below, because the territory's name is there.
    [middle, Math.min(y + 22, mapHeight - height)],
    [x - 16 - width, level],
    [x + 24, level],
  ];

  const fits = ([left, top]: Point) =>
    left >= 0 && top >= 0 && left + width <= mapWidth && top + height <= mapHeight;
  const covers = ([left, top]: Point, [badgeX, badgeY]: Point) =>
    badgeX > left - BADGE_ROOM &&
    badgeX < left + width + BADGE_ROOM &&
    badgeY > top - BADGE_ROOM &&
    badgeY < top + height + BADGE_ROOM;

  const best = spots.find(
    (spot) => fits(spot) && !covers(spot, attacker) && !covers(spot, target),
  );
  return best ?? [middle, level];
}
