import type { MouseEvent } from 'react';
import { getMap, type GameState, type Point, type Territory } from '../core';
import { territoryLabel } from './describe';
import { isBotTurn, useGameStore } from './store';
import { nearestTo, targetsFor } from './taps';

/** The map is drawn on a grid this wide, then stretched to fit the screen. */
const WIDTH = 300;

/** How far a tap can miss a territory's label and still count, in screen pixels. */
const TAP_REACH = 30;

/** The board: an SVG image in which every territory can be tapped. */
export function MapView({ game }: { game: GameState }) {
  const { selection, tap, clearSelection, skipBotTurn } = useGameStore();
  const map = getMap(game.mapId);
  const height = WIDTH / map.aspectRatio;

  const botTurn = isBotTurn(game);
  const targets = botTurn ? new Set() : targetsFor(game, selection.from);
  // With a source picked, everything that can't be tapped next fades into the background.
  const choosing = targets.size > 0;

  /** Turns a position from the map file, from 0 to 1, into one on the grid. */
  const place = ([x, y]: Point): Point => [x * WIDTH, y * height];

  const pointOf = (id: string): Point =>
    place(map.territories.find((t) => t.id === id)?.labelPoint ?? [0, 0]);

  const outlineOf = (territory: Territory) =>
    territory.polygon.map((point) => place(point).join()).join(' ');
  const isPicked = (id: string) => id === selection.from || id === selection.to;

  /** Handles a tap that hit no territory: either a near miss or the open sea. */
  const tapSea = (event: MouseEvent<SVGSVGElement>) => {
    // This matrix converts between positions on the grid and positions on the screen.
    const toScreen = event.currentTarget.getScreenCTM();
    if (!toScreen) return;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      toScreen.inverse(),
    );
    const labels = map.territories.map((t) => ({ id: t.id, point: place(t.labelPoint) }));
    const id = nearestTo([x, y], labels, TAP_REACH / toScreen.a);
    if (id) tap(id);
    else clearSelection();
  };

  return (
    <svg
      className="map"
      viewBox={`0 0 ${WIDTH} ${height}`}
      // Taps on a territory also reach the map underneath it, unless they are stopped there.
      onClick={botTurn ? skipBotTurn : tapSea}
    >
      {map.seaRoutes.map(([a, b]) => {
        const [x1, y1] = pointOf(a);
        const [x2, y2] = pointOf(b);
        return <line key={a + b} className="sea-route" {...{ x1, y1, x2, y2 }} />;
      })}

      {map.territories.map((territory) => {
        const { id } = territory;
        const isTarget = targets.has(id);
        const isSelected = isPicked(id);
        const classes = ['territory', colorOf(game, territory)];
        if (choosing && !isTarget && !isSelected) classes.push('dimmed');
        const [x, y] = place(territory.labelPoint);

        return (
          <g
            key={id}
            className={classes.join(' ')}
            role="button"
            tabIndex={0}
            aria-label={territoryLabel(game, id)}
            aria-pressed={isSelected}
            data-target={isTarget}
            onClick={(event) => {
              if (botTurn) return; // Let the map underneath skip the bot's turn.
              event.stopPropagation();
              tap(id);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !botTurn) tap(id);
            }}
          >
            <polygon points={outlineOf(territory)} />
            <text className="name" x={x} y={y - 16}>
              {territory.name}
            </text>
            <circle cx={x} cy={y + 6} r={14} />
            <text className="count" x={x} y={y + 6}>
              {game.territories[id]?.armies}
            </text>
          </g>
        );
      })}

      {/* SVG has no z-index: later shapes cover earlier ones. So outlines come last. */}
      {map.territories
        .filter(({ id }) => targets.has(id) || isPicked(id))
        .map((territory) => (
          <polygon
            key={territory.id}
            className={isPicked(territory.id) ? 'outline picked' : 'outline'}
            points={outlineOf(territory)}
          />
        ))}
    </svg>
  );
}

function colorOf(game: GameState, { id }: Territory): string {
  return game.players[game.territories[id]?.owner ?? -1]?.color ?? 'neutral';
}
