import { useMemo, type MouseEvent } from 'react';
import { getMap, type GameState, type Point, type Territory } from '../core';
import { BattleEffects } from './BattleEffects';
import { diceOf } from './battle';
import { turnOf, type BotMove } from './botMove';
import { territoryLabel } from './describe';
import {
  badgeBox,
  continentBorders,
  diceBox,
  isWide,
  pathOf,
  routeLines,
  type Box,
} from './shapes';
import { isBotTurn, useGameStore } from './store';
import { nearestTo, targetsFor } from './taps';
import { useReplay } from './useReplay';
import { useSideways } from './useSideways';
import { ZoomArea } from './ZoomArea';

/** How far a tap can miss a territory's label and still count, in screen pixels. */
const TAP_REACH = 30;

/** The board: an SVG image in which every territory can be tapped. */
export function MapView({ game }: { game: GameState }) {
  const { selection, battle, botMove, refusal, tap, clearSelection, skipBotTurn } =
    useGameStore();
  const replay = useReplay(battle);
  const sideways = useSideways();
  const map = getMap(game.mapId);
  // The map is drawn on a grid of this size, then stretched to fit the screen.
  const width = map.gridWidth;
  const height = width / map.aspectRatio;

  const botTurn = isBotTurn(game);
  const targets = botTurn ? new Set() : targetsFor(game, selection.from);
  // With a source picked, everything that can't be tapped next fades into the background.
  const choosing = targets.size > 0;

  /** Turns a position from the map file, from 0 to 1, into one on the grid. */
  const place = ([x, y]: Point): Point => [x * width, y * height];

  // useMemo keeps the answer until something in the list changes, like lru_cache in
  // Python. The borders depend only on the map, so they are worked out once per game.
  const borders = useMemo(
    () =>
      continentBorders(map)
        .map(([[x1, y1], [x2, y2]]) => {
          const [left, right] = [x1 * width, x2 * width];
          return `M${left} ${y1 * height}L${right} ${y2 * height}`;
        })
        .join(''),
    [map, width, height],
  );

  const pointOf = (id: string): Point =>
    place(map.territories.find((t) => t.id === id)?.labelPoint ?? [0, 0]);
  /** The centre of a badge, a little above the label point to leave room for the name. */
  const badgeOf = (id: string): Point => {
    const [x, y] = pointOf(id);
    return [x, y - 3];
  };

  /** What a zoomed map has to show of a bot's move: the badges, and the dice. */
  const boxesOf = ({ places: [first = '', second] }: BotMove): Box[] => {
    const from = badgeOf(first);
    if (second === undefined) return [badgeBox(from)];
    const to = badgeOf(second);
    // The dice are still there when the armies move in, right after the battle.
    const hasDice =
      battle?.from === first && battle.to === second && diceOf(battle) !== null;
    const dice = hasDice ? [diceBox(from, to, [width, height])] : [];
    return [badgeBox(from), badgeBox(to), ...dice];
  };

  const isPicked = (id: string) => id === selection.from || id === selection.to;
  const isOutlined = (id: string) => isPicked(id) || targets.has(id);
  /**
   * All the names at once would clutter the map. So they only show where there is an
   * outline, and on a territory that was tapped but can't be used, to say what it is.
   */
  const showsName = (id: string) => isOutlined(id) || id === refusal?.territory;

  /** Who holds a territory and with how many armies, or did, while a battle replays. */
  const holderOf = (id: string) => {
    const { owner = -1, armies = 0 } = game.territories[id] ?? {};
    if (replay && id === battle?.from) return { owner, armies: replay[0] };
    if (replay && id === battle?.to) return { owner: battle.defender, armies: replay[1] };
    return { owner, armies };
  };

  /** The class names for a territory's colour, and for fading into the background. */
  const styleOf = (territory: Territory) => {
    const { id } = territory;
    const dimmed = choosing && !isOutlined(id);
    const color = game.players[holderOf(id).owner]?.color ?? 'neutral';
    return `${color} ${dimmed ? 'dimmed' : ''}`;
  };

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
    <ZoomArea
      // With another key, React starts again with a new one. So turning the phone forgets
      // any zoom, which was for a screen of another shape.
      key={sideways ? 'sideways' : 'upright'}
      width={width}
      height={height}
      startFilled={!sideways && isWide(map)}
      move={botMove && { ...botMove, boxes: boxesOf(botMove) }}
      turn={turnOf(game)}
      botTurn={botTurn}
      // Taps on a territory also reach the map underneath it, unless they are stopped there.
      onClick={botTurn ? skipBotTurn : tapSea}
    >
      {map.seaRoutes.flatMap((route) =>
        routeLines(map, route).map(([start, end], index) => {
          const [x1, y1] = place(start);
          const [x2, y2] = place(end);
          const key = `${route.join()} ${index}`;
          return <line key={key} className="sea-route" {...{ x1, y1, x2, y2 }} />;
        }),
      )}

      {map.territories.map((territory) => {
        const { id } = territory;
        const isTarget = targets.has(id);
        const isSelected = isPicked(id);

        return (
          <g
            key={id}
            className={`territory ${styleOf(territory)}`}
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
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault(); // Space would scroll the page.
              if (!botTurn) tap(id);
            }}
          >
            <path d={pathOf(territory, place)} />
          </g>
        );
      })}

      <path className="continent-border" d={borders} />
      {map.continents.map(({ id, name, bonus, labelPoint }) => {
        const [x, y] = place(labelPoint);
        return (
          <text key={id} className="continent" x={x} y={y}>
            {name} +{bonus}
          </text>
        );
      })}

      {/* SVG has no z-index: later shapes cover earlier ones. So outlines come last. */}
      {map.territories
        .filter(({ id }) => isOutlined(id))
        .map((territory) => (
          <path
            key={territory.id}
            className={isPicked(territory.id) ? 'outline picked' : 'outline'}
            d={pathOf(territory, place)}
          />
        ))}

      {/* Labels go on top of everything, or the land next door would cut off long names.
          VoiceOver skips them, because each territory's button already says it all. */}
      <g aria-hidden="true">
        {map.territories.map((territory) => {
          const { id, name } = territory;
          const [x, y] = badgeOf(id);
          const shake = refusal?.territory === id;
          return (
            <g
              // A new key makes React replace the label, which starts the shake again.
              key={shake ? `${id}-${refusal.id}` : id}
              className={`label ${styleOf(territory)} ${shake ? 'shake' : ''}`}
            >
              <circle cx={x} cy={y} r={10} />
              <text className="count" x={x} y={y}>
                {holderOf(id).armies}
              </text>
              {showsName(id) && (
                <text className="name" x={x} y={y + 15}>
                  {name}
                </text>
              )}
            </g>
          );
        })}
        {battle && (
          <BattleEffects
            key={battle.id}
            battle={battle}
            game={game}
            from={badgeOf(battle.from)}
            to={badgeOf(battle.to)}
            size={[width, height]}
          />
        )}
      </g>
    </ZoomArea>
  );
}
