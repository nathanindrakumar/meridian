/** Works out extra lines to draw on the map. It knows nothing about React. */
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
