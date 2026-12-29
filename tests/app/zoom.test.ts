import { describe, expect, it } from 'vitest';
import {
  between,
  fillView,
  keepOnMap,
  MAX_ZOOM,
  moveView,
  showBoxes,
  viewBox,
  WHOLE_MAP,
  type View,
} from '../../src/app/zoom';
import { badgeBox, diceBox } from '../../src/app/shapes';
import { getMap, MAPS, type Point } from '../../src/core';

const SIZE: Point = [300, 400];
const move = (view: View, before: Point[], after: Point[]) =>
  moveView(view, before, after, SIZE);
/** The place on the map under a finger. */
const under = (view: View, [x, y]: Point): Point => [
  view.x + x / view.scale,
  view.y + y / view.scale,
];

describe('pinching', () => {
  it('zooms in, and keeps the map still under the fingers', () => {
    const before: Point[] = [
      [100, 200],
      [140, 200],
    ];
    const after: Point[] = [
      [90, 210],
      [170, 210],
    ];
    const view = move(WHOLE_MAP, before, after);
    expect(view.scale).toBe(2);
    // The midpoint moved from (120, 200) to (130, 210), and took the map with it.
    expect(under(view, [130, 210])).toEqual([120, 200]);
  });

  it('stops at 3 times, and at the whole map', () => {
    const near: Point[] = [
      [150, 200],
      [151, 200],
    ];
    const far: Point[] = [
      [50, 200],
      [250, 200],
    ];
    expect(move(WHOLE_MAP, near, far).scale).toBe(3);
    expect(move({ x: 50, y: 50, scale: 2 }, far, near)).toEqual(WHOLE_MAP);
  });

  it('copes with two fingers in the same place', () => {
    const same: Point[] = [
      [100, 100],
      [100, 100],
    ];
    expect(move(WHOLE_MAP, same, same)).toEqual(WHOLE_MAP);
    const apart: Point[] = [
      [90, 100],
      [110, 100],
    ];
    expect(move(WHOLE_MAP, same, apart)).toEqual(WHOLE_MAP);
  });
});

describe('dragging', () => {
  it('moves the map along with the finger', () => {
    const view = move({ x: 100, y: 100, scale: 2 }, [[50, 50]], [[70, 40]]);
    expect(view).toEqual({ x: 90, y: 105, scale: 2 });
  });

  it('stops at the edges', () => {
    const view = { x: 10, y: 10, scale: 2 };
    expect(move(view, [[0, 0]], [[300, 300]])).toEqual({ x: 0, y: 0, scale: 2 });
    expect(move(view, [[300, 400]], [[-900, -900]])).toEqual({
      x: 150,
      y: 200,
      scale: 2,
    });
  });

  it('does nothing while the whole map is showing', () => {
    expect(move(WHOLE_MAP, [[50, 50]], [[90, 90]])).toEqual(WHOLE_MAP);
  });
});

it('describes the visible part of the map to SVG', () => {
  expect(viewBox({ x: 10, y: 20, scale: 2 }, SIZE)).toBe('10 20 150 200');
});

describe('a wide map on an upright phone', () => {
  const world: Point = [600, 400];
  // The screen is as wide as the map, and there is room for it twice over in height.
  const frame: Point = [600, 800];

  it('fills the height, with the middle of the map in the middle', () => {
    expect(fillView(world, frame)).toEqual({ x: 150, y: 100, scale: 2 });
    // A map that already fills the screen has nothing to gain.
    expect(fillView(world, world)).toEqual(WHOLE_MAP);
  });

  it('never fills more than the furthest zoom', () => {
    expect(fillView(world, [600, 4000]).scale).toBe(3);
  });

  it('drags as far as both ends, but not past the top or the bottom', () => {
    const drag = (dx: number, dy: number) =>
      moveView(fillView(world, frame), [[0, 0]], [[dx, dy]], world, frame);
    expect(drag(900, 500)).toEqual({ x: 0, y: 100, scale: 2 });
    expect(drag(-900, -500)).toEqual({ x: 300, y: 100, scale: 2 });
  });

  it('leaves no gap at the top or the bottom when zoomed in further', () => {
    const view: View = { x: 200, y: 100, scale: 2.5 };
    // The screen shows 320 units from top to bottom. The viewBox is the middle 160.
    const drag = (dy: number) => moveView(view, [[0, 0]], [[0, dy]], world, frame).y;
    expect(drag(900)).toBe(80);
    expect(drag(-900)).toBe(400 - 160 - 80);
  });
});

describe('following a move', () => {
  const world: Point = [600, 400];
  // Filled, 300 of the 600 units fit from left to right, and all 400 from top to bottom.
  const frame: Point = [600, 800];
  const filled = fillView(world, frame);
  const show = (view: View, places: Point[], scale = view.scale) =>
    showBoxes(view, places.map(badgeBox), scale, world, frame);
  /** The part of the map on the screen, from left to right. */
  const across = ({ x, scale }: View) => {
    const middle = x + world[0] / scale / 2;
    return [middle - frame[0] / scale / 2, middle + frame[0] / scale / 2];
  };

  it('stays still if the move is on the screen already', () => {
    expect(show(filled, [[300, 200]])).toBe(filled);
    expect(
      show(filled, [
        [185, 100],
        [415, 300],
      ]),
    ).toBe(filled);
    expect(show(WHOLE_MAP, [[5, 5]])).toBe(WHOLE_MAP);
  });

  it('puts a move that is off the screen, or only just on it, in the middle', () => {
    expect(across(show(filled, [[440, 200]]))).toEqual([290, 590]);
    const both: Point[] = [
      [400, 200],
      [460, 200],
    ];
    expect(across(show(filled, both))).toEqual([280, 580]);
  });

  it('goes no further than the edge of the map', () => {
    const atTheEdge = show(filled, [[5, 200]]);
    expect(across(atTheEdge)).toEqual([0, 300]);
    // From there, a move even closer to the edge is as much on the screen as it can be.
    expect(show(atTheEdge, [[1, 200]])).toBe(atTheEdge);
  });

  it('zooms out for two places that are too far apart, and back in afterwards', () => {
    const wide = show(filled, [
      [80, 200],
      [500, 200],
    ]);
    expect(wide.scale).toBeLessThan(filled.scale);
    const [left = 0, right = 0] = across(wide);
    expect(left).toBeLessThanOrEqual(80 - 20);
    expect(right).toBeGreaterThanOrEqual(500 + 20);

    const next = show(wide, [[500, 200]], filled.scale);
    expect(next.scale).toBe(filled.scale);
    expect(across(next)).toEqual([300, 600]);
  });

  it.each(MAPS.map(({ id }) => id))('shows all of a battle anywhere on %s', (mapId) => {
    const map = getMap(mapId);
    const size: Point = [map.gridWidth, map.gridWidth / map.aspectRatio];
    const badges = new Map(
      map.territories.map(({ id, labelPoint: [x, y] }): [string, Point] => [
        id,
        // A badge is a little above the label's point.
        [x * size[0], y * size[1] - 3],
      ]),
    );
    // About as high as the space for the map on a small and on a large phone.
    for (const height of [1.05, 1.25]) {
      const screen: Point = [size[0], size[0] * height];
      const start = fillView(size, screen);
      const closeUp: View = { ...start, scale: MAX_ZOOM };
      for (const own of [start, keepOnMap(closeUp, size, screen)]) {
        for (const { id, neighbors } of map.territories) {
          for (const other of neighbors) {
            const [from, to] = [badges.get(id)!, badges.get(other)!];
            const dice = diceBox(from, to, size);
            const boxes = [badgeBox(from), badgeBox(to), dice];
            const view = showBoxes(own, boxes, own.scale, size, screen);
            for (const axis of [0, 1] as const) {
              const middle = [view.x, view.y][axis]! + size[axis] / view.scale / 2;
              const reach = screen[axis] / view.scale / 2 + 0.01;
              const spots = [
                from[axis] - 10,
                from[axis] + 10,
                to[axis] - 10,
                to[axis] + 10,
              ];
              for (const spot of [...spots, dice[0][axis], dice[1][axis]]) {
                expect(
                  Math.abs(Math.min(Math.max(spot, 0), size[axis]) - middle),
                ).toBeLessThan(reach);
              }
            }
          }
        }
      }
    }
  });

  it('slides from one view to the next', () => {
    const from: View = { x: 0, y: 0, scale: 1 };
    const to: View = { x: 100, y: 50, scale: 2 };
    expect(between(from, to, 0)).toEqual(from);
    expect(between(from, to, 1)).toEqual(to);
    const halfway = between(from, to, 0.5);
    expect(halfway).toMatchObject({ x: 50, y: 25 });
    // The part of the map that shows shrinks evenly: from all of it, to 3/4, to 1/2.
    expect(1 / halfway.scale).toBeCloseTo(0.75);
  });
});
