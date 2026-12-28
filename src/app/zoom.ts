/** The arithmetic of zooming and dragging the map. It knows nothing about React. */
import type { Point } from '../core';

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
 * Moves the view along with one or two fingers, so that the map sticks to them.
 *
 * `before` and `after` hold the same fingers in the same order. Their positions are in
 * the map's own units, measured on the screen as if the whole map were showing.
 */
export function moveView(
  view: View,
  before: Point[],
  after: Point[],
  [width, height]: Point,
): View {
  const [x1, y1] = middle(before);
  const [x2, y2] = middle(after);
  const [spread1, spread2] = [spread(before), spread(after)];
  const stretch = spread1 > 0 && spread2 > 0 ? spread2 / spread1 : 1;
  const scale = clamp(view.scale * stretch, 1, MAX_ZOOM);

  // The spot on the map under the fingers has to be under them again afterwards.
  const x = view.x + x1 / view.scale - x2 / scale;
  const y = view.y + y1 / view.scale - y2 / scale;
  return {
    x: clamp(x, 0, width - width / scale),
    y: clamp(y, 0, height - height / scale),
    scale,
  };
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
