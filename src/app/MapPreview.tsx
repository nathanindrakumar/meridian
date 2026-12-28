import type { MapDefinition, Point } from '../core';
import { pathOf, routeLines } from './shapes';

/** The width of the drawing. CSS decides how large it is on the screen. */
const WIDTH = 100;

/**
 * A small picture of a map, with one colour per continent. It is only decoration, so
 * VoiceOver skips it: put the map's name next to it.
 */
export function MapPreview({ map }: { map: MapDefinition }) {
  const height = WIDTH / map.aspectRatio;
  const place = ([x, y]: Point): Point => [x * WIDTH, y * height];

  return (
    <svg className="map-preview" viewBox={`0 0 ${WIDTH} ${height}`} aria-hidden="true">
      {map.seaRoutes.flatMap((route) =>
        routeLines(map, route).map(([start, end], index) => {
          const [x1, y1] = place(start);
          const [x2, y2] = place(end);
          return <line key={`${route.join()} ${index}`} {...{ x1, y1, x2, y2 }} />;
        }),
      )}
      {map.continents.map(({ id }) => (
        // One path for the whole continent. styles.css gives each <g> its colour.
        <g key={id}>
          <path
            d={map.territories
              .filter((territory) => territory.continent === id)
              .map((territory) => pathOf(territory, place))
              .join('')}
          />
        </g>
      ))}
    </svg>
  );
}
