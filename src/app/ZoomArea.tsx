import {
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Point } from '../core';
import { moveView, viewBox, WHOLE_MAP } from './zoom';

/** How far a finger has to move, in screen pixels, before a tap becomes a drag. */
const DRAG_DISTANCE = 8;

/** A tap that arrives this soon after a drag, in milliseconds, is the end of the drag. */
const DRAG_ECHO = 350;

interface Props {
  width: number;
  height: number;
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
export function ZoomArea({ width, height, onClick, children }: Props) {
  const [view, setView] = useState(WHOLE_MAP);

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
  };

  const move = (event: PointerEvent) => {
    const last = fingers.current.get(event.pointerId);
    if (!last) return;
    const now = locate(event);
    if (fingers.current.size === 1 && !dragging.current) {
      const distance = Math.hypot(now[0] - last[0], now[1] - last[1]) * measure().pixels;
      if (view.scale === 1 || distance < DRAG_DISTANCE) return;
    }
    dragging.current = true;
    const before = [...fingers.current.values()];
    fingers.current.set(event.pointerId, now);
    const after = [...fingers.current.values()];
    setView((old) => moveView(old, before, after, [width, height]));
  };

  const release = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId);
    if (dragging.current) draggedAt.current = event.timeStamp;
  };

  return (
    <div className="map-area">
      <svg
        ref={svg}
        className="map"
        viewBox={viewBox(view, [width, height])}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        // "Capture" handlers run before the territories' own, so this can stop them.
        onClickCapture={(event) => {
          if (event.timeStamp - draggedAt.current < DRAG_ECHO) event.stopPropagation();
        }}
        onClick={onClick}
      >
        {children}
      </svg>
      {view.scale > 1 && (
        <button className="whole-map" onClick={() => setView(WHOLE_MAP)}>
          Whole map
        </button>
      )}
    </div>
  );
}
