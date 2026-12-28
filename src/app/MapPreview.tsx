import type { MapDefinition, Point } from '../core';

/** The width of the drawing. CSS decides how large it is on the screen. */
const WIDTH = 100;

/**
 * A small picture of a map, with one colour per continent. It is only decoration, so
 * VoiceOver skips it: put the map's name next to it.
 */
export function MapPreview({ map }: { map: MapDefinition }) {
  const height = WIDTH / map.aspectRatio;
  const place = ([x, y]: Point): Point => [x * WIDTH, y * height];
  const labelOf = (id: string): Point =>
    place(map.territories.find((t) => t.id === id)?.labelPoint ?? [0, 0]);

  return (
    <svg className="map-preview" viewBox={`0 0 ${WIDTH} ${height}`} aria-hidden="true">
      {map.seaRoutes.map(([a, b]) => {
        const [x1, y1] = labelOf(a);
        const [x2, y2] = labelOf(b);
        return <line key={a + b} {...{ x1, y1, x2, y2 }} />;
      })}
      {map.continents.map(({ id }) => (
        // One path for the whole continent. styles.css gives each <g> its colour.
        <g key={id}>
          <path
            d={map.territories
              .filter((territory) => territory.continent === id)
              .map(({ polygon }) => `M${polygon.map((p) => place(p).join()).join('L')}Z`)
              .join('')}
          />
        </g>
      ))}
    </svg>
  );
}
