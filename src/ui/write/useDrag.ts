import { useEffect, useRef, useState, type RefObject } from 'react';
import { dropTarget, type DropTarget, type ShownLine } from './drop';

/** How far a press on a grip moves before it is a drag, in px: a tap moves nothing. */
const SLOP = 4;
/** Within this many px of the list's top or bottom edge, a drag scrolls the list. */
export const EDGE = 40;
/** The most a drag scrolls the list in a frame, in px. */
export const EDGE_SPEED = 12;

/** How far to scroll the list this frame for a finger at `y`, between `top` and `bottom` (negative: up); faster nearer the edge. */
export function edgeScroll(y: number, top: number, bottom: number): number {
  const up = top + EDGE - y;
  if (up > 0) return -Math.ceil((EDGE_SPEED * Math.min(up, EDGE)) / EDGE);
  const down = y - (bottom - EDGE);
  if (down > 0) return Math.ceil((EDGE_SPEED * Math.min(down, EDGE)) / EDGE);
  return 0;
}

/** An item being dragged: where it would land, and where the finger is on the screen. */
export interface Drag {
  id: string;
  target: DropTarget;
  x: number;
  y: number;
}

export interface DragOptions {
  /** The lines shown, in the scroller's own coordinates (they scroll with it). */
  lines: () => ShownLine[];
  scroller: RefObject<HTMLElement | null>;
  /** Let go somewhere else than where it started. */
  onDrop: (id: string, t: DropTarget) => void;
}

/** A press on a grip, while the finger, the mouse button or the pen is down. */
interface Press {
  id: string;
  depth: number;
  block: ReadonlySet<string>;
  pointer: number;
  grip: Element;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** It has moved far enough to be a drag. */
  on: boolean;
  frame: number;
}

/**
 * Dragging a line of the list by its grip: the press is held by the grip,
 * becomes a drag once it moves, scrolls the list near its edges, and drops on
 * release. A second finger, the system taking the touch, or Escape cancels it.
 */
export function useDrag(opts: DragOptions): {
  start: (e: React.PointerEvent, id: string, depth: number, block: ReadonlySet<string>) => void;
  drag: Drag | null;
} {
  const [drag, setDrag] = useState<Drag | null>(null);
  const o = useRef(opts);
  o.current = opts;
  const press = useRef<Press | null>(null);
  const shown = useRef<Drag | null>(null);
  const unlisten = useRef(() => {});

  /** Where the press would land now: the finger's y is taken in the list's own coordinates, so a scroll moves it too. */
  const aim = (p: Press): DropTarget | null => {
    const s = o.current.scroller.current;
    if (!s) return null;
    const y = p.y - s.getBoundingClientRect().top - s.clientTop + s.scrollTop;
    return dropTarget(o.current.lines(), p.block, y, p.x - p.x0, p.depth);
  };
  const show = (p: Press) => {
    const target = aim(p);
    const was = shown.current;
    if (!target) return;
    if (was && was.x === p.x && was.y === p.y && was.target.gap === target.gap && was.target.depth === target.depth && was.target.y === target.y) return;
    shown.current = { id: p.id, target, x: p.x, y: p.y };
    setDrag(shown.current);
  };
  /** A frame of the drag: near an edge of the list it scrolls, and goes on scrolling while the finger stays there. */
  const frame = () => {
    const p = press.current;
    const s = o.current.scroller.current;
    if (!p || !s) return;
    p.frame = 0;
    // The part of the list in sight: the iPad's keyboard can cover its bottom.
    const r = s.getBoundingClientRect();
    const vv = window.visualViewport;
    const step = edgeScroll(p.y, Math.max(r.top, vv?.offsetTop ?? 0), Math.min(r.bottom, vv ? vv.offsetTop + vv.height : innerHeight));
    if (step) s.scrollTop += step;
    show(p);
    if (step) p.frame = requestAnimationFrame(frame);
  };
  const stop = () => {
    const p = press.current;
    press.current = null;
    unlisten.current();
    unlisten.current = () => {};
    if (p) {
      cancelAnimationFrame(p.frame);
      if (p.grip.hasPointerCapture(p.pointer)) p.grip.releasePointerCapture(p.pointer);
    }
    shown.current = null;
    setDrag(null);
  };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (e: React.PointerEvent, id: string, depth: number, block: ReadonlySet<string>) => {
    // One finger, the mouse's main button or the pen: a second finger is no new drag.
    if (!e.isPrimary || e.button !== 0) return;
    stop();
    const pointer = e.pointerId;
    const grip = e.currentTarget;
    try {
      grip.setPointerCapture(pointer);
    } catch {
      // The pointer is already gone; the events still come to the window.
    }
    press.current = { id, depth, block, pointer, grip, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, frame: 0 };

    const move = (ev: PointerEvent) => {
      const p = press.current;
      if (!p || ev.pointerId !== pointer) return;
      p.x = ev.clientX;
      p.y = ev.clientY;
      if (!p.on && Math.hypot(p.x - p.x0, p.y - p.y0) < SLOP) return;
      p.on = true;
      if (!p.frame) p.frame = requestAnimationFrame(frame);
    };
    const up = (ev: PointerEvent) => {
      const p = press.current;
      if (!p || ev.pointerId !== pointer) return;
      p.x = ev.clientX;
      p.y = ev.clientY;
      const target = p.on ? aim(p) : null;
      stop();
      if (target && !target.still) o.current.onDrop(p.id, target);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointer) stop();
    };
    // Any other pointer going down: a second finger.
    const other = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) stop();
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') stop();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('pointerdown', other, true);
    addEventListener('keydown', key);
    unlisten.current = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('pointerdown', other, true);
      removeEventListener('keydown', key);
    };
  };

  return { start, drag };
}
