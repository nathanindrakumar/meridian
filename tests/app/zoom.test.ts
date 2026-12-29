import { describe, expect, it } from 'vitest';
import { fillView, moveView, viewBox, WHOLE_MAP, type View } from '../../src/app/zoom';
import type { Point } from '../../src/core';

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
