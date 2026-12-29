import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Point } from '../core';
import { OnScreen } from './continentNames';
import { useFollow, type Move } from './useFollow';
import {
  fillView,
  keepOnMap,
  moveView,
  stretchOnScreen,
  viewBox,
  WHOLE_MAP,
  type View,
} from './zoom';

/** How far a finger has to move, in screen pixels, before a tap becomes a drag. */
const DRAG_DISTANCE = 8;

/** A tap that arrives this soon after a drag, in milliseconds, is the end of the drag. */
const DRAG_ECHO = 350;

interface Props {
  width: number;
  height: number;
  /** Whether to start zoomed in, so that the map fills the screen's height. */
  startFilled: boolean;
  /** The bots' latest move, which the map slides to. */
  move: Move | null;
  /** The turn under way, and whether it is a bot's. */
  turn: string;
  botTurn: boolean;
  onClick: (event: MouseEvent<SVGSVGElement>) => void;
  /** What to draw: whatever is written between <ZoomArea> and </ZoomArea>. */
  children: ReactNode;
}

/**
 * An SVG drawing that can be pinched to zoom, and then dragged.
 *
 * The zoom is kept here and not in MapView, because React redraws the component whose
 * state changes. This way a pinch only changes viewBox, and not the 40 territories.
 */
export function ZoomArea({
  width,
  height,
  startFilled,
  move,
  turn,
  botTurn,
  onClick,
  children,
}: Props) {
  const size: Point = [width, height];
  /** What fits on the screen while the whole map is showing. See keepOnMap. */
  const [frame, setFrame] = useState(size);
  /** The view that someone chose, or null until they do. */
  const [chosen, setChosen] = useState<View | null>(null);
  const start = startFilled ? fillView(size, frame) : WHOLE_MAP;
  // The space for the map can change, for example when Safari hides its toolbars.
  const own = keepOnMap(chosen ?? start, size, frame);
  const [isHeld, setHeld] = useState(false);
  const follow = useFollow({ own, move, turn, botTurn, isHeld, size, frame });
  const { view } = follow;

  /** Leaves the map where it is now, and stops following the bots. */
  const takeOver = () => {
    setChosen(view);
    follow.stop();
  };

  // useRef also remembers a value between redraws, but changing it doesn't cause one.
  const svg = useRef<SVGSVGElement>(null);
  /** Where each finger was last seen, by its id. */
  const fingers = useRef(new Map<number, Point>());
  const dragging = useRef(false);
  const draggedAt = useRef(-Infinity);

  /** Where the map is on the screen, and how many pixels one of its units takes up. */
  const measure = () => {
    const box = svg.current?.getBoundingClientRect() ?? new DOMRect();
    const pixels = Math.min(box.width / width, box.height / height) || 1;
    // The map keeps its shape, so there may be a gap on either side of it.
    const left = box.left + (box.width - width * pixels) / 2;
    const top = box.top + (box.height - height * pixels) / 2;
    return { left, top, pixels };
  };

  // A layout effect runs before the browser draws anything. So this measures the space for
  // the map right away, or a wide map would show whole for a moment before it zooms in.
  //
  // After that, a ResizeObserver calls the function whenever the space changes. What the
  // effect returns stops it when the map leaves the screen.
  useLayoutEffect(() => {
    const map = svg.current;
    if (!map) return;
    const measureFrame = () => {
      const { width: across, height: down } = map.getBoundingClientRect();
      const pixels = Math.min(across / width, down / height);
      if (pixels > 0) setFrame([across / pixels, down / pixels]);
    };
    measureFrame();
    const observer = new ResizeObserver(measureFrame);
    observer.observe(map);
    return () => observer.disconnect();
  }, [width, height]);

  /** Where a finger is, in the map's units, as if the whole map were showing. */
  const locate = (event: PointerEvent): Point => {
    const { left, top, pixels } = measure();
    return [(event.clientX - left) / pixels, (event.clientY - top) / pixels];
  };

  const press = (event: PointerEvent) => {
    if (event.isPrimary) {
      // The first finger down starts afresh, in case an earlier one was never let go.
      fingers.current.clear();
      dragging.current = false;
      draggedAt.current = -Infinity;
    }
    if (fingers.current.size < 2) fingers.current.set(event.pointerId, locate(event));
    // The map mustn't slide away under a finger that is about to tap something. In a bot's
    // turn a tap only skips, so then it can carry on.
    if (follow.isAway && !botTurn) takeOver();
  };

  const drag = (event: PointerEvent) => {
    const last = fingers.current.get(event.pointerId);
    if (!last) return;
    const now = locate(event);
    if (fingers.current.size === 1 && !dragging.current) {
      const distance = Math.hypot(now[0] - last[0], now[1] - last[1]) * measure().pixels;
      if (view.scale === 1 || distance < DRAG_DISTANCE) return;
    }
    if (!dragging.current) {
      takeOver();
      setHeld(true);
    }
    dragging.current = true;
    const before = [...fingers.current.values()];
    fingers.current.set(event.pointerId, now);
    const after = [...fingers.current.values()];
    // `old` is null for the first move, which begins at the start.
    setChosen((old) => moveView(old ?? start, before, after, size, frame));
  };

  const release = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId);
    if (dragging.current) draggedAt.current = event.timeStamp;
    if (fingers.current.size === 0) setHeld(false);
  };

  return (
    <div className="map-area">
      <svg
        ref={svg}
        className="map"
        viewBox={viewBox(view, size)}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        // "Capture" handlers run before the territories' own, so this can stop them.
        onClickCapture={(event) => {
          if (event.timeStamp - draggedAt.current < DRAG_ECHO) event.stopPropagation();
        }}
        onClick={onClick}
      >
        <OnScreen value={stretchOnScreen(view, size, frame)}>{children}</OnScreen>
      </svg>
      {view.scale > 1 ? (
        <button
          className="zoom-button"
          onClick={() => {
            setChosen(WHOLE_MAP);
            follow.stop();
          }}
        >
          Whole map
        </button>
      ) : (
        start.scale > 1 && (
          <button className="zoom-button" onClick={() => setChosen(null)}>
            Zoom in
          </button>
        )
      )}
    </div>
  );
}
