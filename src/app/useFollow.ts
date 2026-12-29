import { useEffect, useState } from 'react';
import type { Point } from '../core';
import type { Box } from './shapes';
import { prefersStill } from './useReplay';
import { between, keepOnMap, showBoxes, type View } from './zoom';

/** How long the map takes to slide to a move, in milliseconds. */
const SLIDE_TIME = 300;

/** How long the last move of a bot stays in view once it is your turn. */
const LAST_LOOK = 600;

/** A bot's move, with everything on the map that shows it. */
export interface Move {
  id: number;
  turn: string;
  boxes: Box[];
}

interface Options {
  /** What the player chose to look at. The map goes back there after the bots' turns. */
  own: View;
  /** The latest move to follow. */
  move: Move | null;
  /** The turn under way, which can be a later one than the latest move's. */
  turn: string;
  /** Whether it is still a bot's turn. */
  botTurn: boolean;
  /** Whether a finger is dragging the map, which mustn't slide away from under it. */
  isHeld: boolean;
  size: Point;
  frame: Point;
}

/**
 * Slides a zoomed map to every bot's move that is off the screen.
 *
 * It returns the view to show, whether the bots have moved it, and a function that stops
 * following them for the rest of the turn.
 */
export function useFollow({ own, move, turn, botTurn, isHeld, size, frame }: Options) {
  /** Where following the bots has taken the map, or null while it shows `own`. */
  const [away, setAway] = useState<View | null>(null);
  /** The slide that is under way, and how much of it is done, from 0 to 1. */
  const [slide, setSlide] = useState<{ from: View; done: number } | null>(null);
  /** The latest move that this has dealt with. It starts with one that is over already. */
  const [seen, setSeen] = useState(move?.id ?? null);
  const [stoppedTurn, setStoppedTurn] = useState<string | null>(null);

  const target = away ? keepOnMap(away, size, frame) : own;
  const view = slide ? between(slide.from, target, easeOut(slide.done)) : target;

  const slideTo = (next: View | null) => {
    setAway(next);
    setSlide(prefersStill() ? null : { from: view, done: 0 });
  };

  // Changing state while drawing makes React start over at once, with the new values. It is
  // the way to react to new props, as long as an `if` makes sure that it happens only once.
  const id = move?.id ?? null;
  if (id !== seen) {
    setSeen(id);
    if (!move) {
      if (away) slideTo(null);
    } else if (move.turn !== stoppedTurn && !isHeld) {
      const next = showBoxes(target, move.boxes, own.scale, size, frame);
      if (next !== target) slideTo(next);
    }
  }

  // After the bots' turns, have a last look at what they did, and then go back.
  useEffect(() => {
    if (botTurn || !away) return;
    const timer = setTimeout(() => {
      setAway(null);
      if (!prefersStill()) setSlide({ from: away, done: 0 });
    }, LAST_LOOK);
    return () => clearTimeout(timer);
  }, [botTurn, away]);

  // The browser runs a function given to requestAnimationFrame just before it next draws
  // the screen. Asking again every time, until the slide is done, makes an animation.
  const from = slide?.from;
  useEffect(() => {
    if (!from) return;
    const began = performance.now();
    const step = (now: number) => {
      const done = Math.max(now - began, 0) / SLIDE_TIME;
      setSlide(done < 1 ? { from, done } : null);
      if (done < 1) request = requestAnimationFrame(step);
    };
    let request = requestAnimationFrame(step);
    return () => cancelAnimationFrame(request);
  }, [from]);

  const stop = () => {
    setAway(null);
    setSlide(null);
    setStoppedTurn(turn);
  };

  return { view, isAway: away !== null || slide !== null, stop };
}

/** Starts fast and slows down towards the end, so that the move is in view early on. */
const easeOut = (done: number) => 1 - (1 - done) ** 3;
