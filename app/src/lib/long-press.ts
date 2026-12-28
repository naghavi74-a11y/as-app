/**
 * Long press on a row (0.27.0): half a second without moving. A tap still opens the row. On a computer the right mouse button,
 * and the keyboard's menu key, do the same. Only pointer events and nothing that blocks scrolling (Shahab, 0.18.5).
 */
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD = 500;
const SLIP = 10;

export function useLongPress<T>(run: (x: T) => void) {
  const held = useRef<{ timer: number; x: number; y: number } | undefined>(undefined);
  const last = useRef(0);
  const latest = useRef(run);
  latest.current = run;
  const drop = () => {
    window.clearTimeout(held.current?.timer);
    held.current = undefined;
  };
  useEffect(() => drop, []);

  const fire = (x: T) => {
    drop();
    // Android sends its own long-press event (contextmenu) at about the same moment.
    if (Date.now() - last.current < 700) return;
    last.current = Date.now();
    latest.current(x);
  };
  /** The finger is still down: lifting it must not tap what opened under it. */
  const swallowTap = () => {
    const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const end = () => window.setTimeout(() => {
      window.removeEventListener('click', stop, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    }, 60);
    window.addEventListener('click', stop, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  };

  return (x: T) => ({
    onPointerDown: (e: PointerEvent) => {
      drop();
      if (e.button !== 0) return;
      held.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { swallowTap(); fire(x); }, HOLD) };
    },
    onPointerMove: (e: PointerEvent) => {
      const h = held.current;
      if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLIP) drop();
    },
    onPointerUp: drop,
    onPointerCancel: drop,
    onPointerLeave: drop,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      if (held.current) swallowTap(); // the phone's own long press came first: the finger is still down
      fire(x);
    },
  });
}
