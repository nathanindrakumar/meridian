/** The arithmetic of zooming and dragging the map. It knows nothing about React. */
import type { Point } from '../core';
import type { Box } from './shapes';

/** The part of the map that is showing: its top left corner, and how enlarged it is. */
export interface View {
  x: number;
  y: number;
  scale: number;
}

export const WHOLE_MAP: View = { x: 0, y: 0, scale: 1 };
export const MAX_ZOOM = 3;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/**
 * Slides the view back over the map, if some of the screen would be left empty.
 *
 * `frame` is how much fits on the screen while the whole map is showing: the map itself, and
 * the gap that is left on two of its sides. It is in the map's own units, like everything
 * here. Where the screen has room to spare, the map goes in the middle.
 */
export function keepOnMap({ x, y, scale }: View, size: Point, frame: Point): View {
  const along = (axis: 0 | 1, start: number) => {
    const shown = frame[axis] / scale;
    const inView = size[axis] / scale;
    const middle =
      shown >= size[axis]
        ? size[axis] / 2
        : clamp(start + inView / 2, shown / 2, size[axis] - shown / 2);
    return middle - inView / 2;
  };
  return { x: along(0, x), y: along(1, y), scale };
}

/** The middle of the map, just large enough to leave no gap on any side. */
export function fillView(size: Point, frame: Point): View {
  const scale = clamp(Math.max(frame[0] / size[0], frame[1] / size[1]), 1, MAX_ZOOM);
  const [x, y] = [(size[0] - size[0] / scale) / 2, (size[1] - size[1] / scale) / 2];
  return { x, y, scale };
}

/**
 * Moves the view along with one or two fingers, so that the map sticks to them.
 *
 * `before` and `after` hold the same fingers in the same order. Their positions are in
 * the map's own units, measured on the screen as if the whole map were showing.
 */
export function moveView(
  view: View,
  before: Point[],
  after: Point[],
  size: Point,
  frame = size,
): View {
  const [x1, y1] = middle(before);
  const [x2, y2] = middle(after);
  const [spread1, spread2] = [spread(before), spread(after)];
  const stretch = spread1 > 0 && spread2 > 0 ? spread2 / spread1 : 1;
  const scale = clamp(view.scale * stretch, 1, MAX_ZOOM);

  // The spot on the map under the fingers has to be under them again afterwards.
  const x = view.x + x1 / view.scale - x2 / scale;
  const y = view.y + y1 / view.scale - y2 / scale;
  return keepOnMap({ x, y, scale }, size, frame);
}

/**
 * Slides the view until all the `boxes` are on the screen, and puts them in the middle.
 *
 * It returns the same view if they can be seen already, so that the map doesn't move more
 * than it has to. `scale` is how enlarged the map should be, but if two boxes are too far
 * apart for that, they decide.
 */
export function showBoxes(
  view: View,
  boxes: Box[],
  scale: number,
  size: Point,
  frame: Point,
): View {
  /** The stretch of the map that has to be on the screen, from its start to its end. */
  const needed = (axis: 0 | 1): Point => {
    const first = Math.min(...boxes.map(([topLeft]) => topLeft[axis]));
    const last = Math.max(...boxes.map(([, bottomRight]) => bottomRight[axis]));
    // Nothing is drawn outside the map.
    return [Math.max(first, 0), Math.min(last, size[axis])];
  };
  const [left, right] = needed(0);
  const [top, bottom] = needed(1);
  const furthest = Math.min(frame[0] / (right - left), frame[1] / (bottom - top));
  const newScale = clamp(Math.min(scale, furthest), 1, MAX_ZOOM);

  const isShown = (axis: 0 | 1, [first, last]: Point) => {
    const start = axis === 0 ? view.x : view.y;
    const middle = start + size[axis] / view.scale / 2;
    const reach = frame[axis] / view.scale / 2;
    // Sums with fractions can be a hair out.
    return first >= middle - reach - 0.01 && last <= middle + reach + 0.01;
  };
  const stays =
    newScale === view.scale && isShown(0, [left, right]) && isShown(1, [top, bottom]);
  if (stays) return view;

  const x = (left + right) / 2 - size[0] / newScale / 2;
  const y = (top + bottom) / 2 - size[1] / newScale / 2;
  return keepOnMap({ x, y, scale: newScale }, size, frame);
}

/** A view on the way from one to another. `progress` goes from 0 to 1. */
export function between(from: View, to: View, progress: number): View {
  const mix = (a: number, b: number) => a + (b - a) * progress;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    // Mixing the sizes of the part that shows keeps the movement straight.
    scale: 1 / mix(1 / from.scale, 1 / to.scale),
  };
}

/** The part of the map that is on the screen, from left to right. */
export function stretchOnScreen(view: View, [width]: Point, frame: Point): Point {
  const middle = view.x + width / view.scale / 2;
  const reach = frame[0] / view.scale / 2;
  return [Math.max(middle - reach, 0), Math.min(middle + reach, width)];
}

/** The view as SVG's viewBox attribute, which picks the part of a drawing to show. */
export function viewBox({ x, y, scale }: View, [width, height]: Point): string {
  return `${x} ${y} ${width / scale} ${height / scale}`;
}

function middle(fingers: Point[]): Point {
  const sum = (axis: 0 | 1) => fingers.reduce((total, point) => total + point[axis], 0);
  return [sum(0) / fingers.length, sum(1) / fingers.length];
}

/** How far apart two fingers are. One finger has no spread. */
function spread([a, b]: Point[]): number {
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
}
