/**
 * Tables that never scroll sideways (0.12.0, Shahab). A table is drawn as a table when it fits the width of its place;
 * when it doesn't, each row becomes a small block: its name on top, then every value next to its label. Measured on the
 * real screen before it is painted, and again whenever the width changes (turning the phone, a longer amount).
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface StackCell { label: string; value: ReactNode; className?: string }
export interface StackRow {
  key: string | number;
  title: ReactNode;
  cells: StackCell[];
  /** A heading that spans the list. */
  heading?: boolean;
  bold?: boolean;
  /** Steps to the inside (sub-categories). */
  level?: number;
  onOpen?: () => void;
}

/** `instead` = what to show when the table doesn't fit; without it, each row as a small block. */
export function FitTable({ table, rows, instead, watch }: { table: ReactNode; rows?: () => StackRow[]; instead?: ReactNode; watch: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  const [width, setWidth] = useState(0);
  // A new width or new content: try the table again.
  useLayoutEffect(() => setStacked(false), [width, watch]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!stacked && el && el.scrollWidth > el.clientWidth + 1) setStacked(true);
  });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="fit-table" ref={box}>
      {!stacked ? table : instead ?? (
        <ul className="stack">
          {rows?.().map((r) =>
            r.heading ? <li key={r.key} className="ms-heading">{r.title}</li> : (
              <li
                key={r.key}
                className={'stack-row' + (r.bold ? ' is-bold' : '') + (r.onOpen ? ' is-link' : '')}
                style={r.level ? { marginInlineStart: r.level * 14 } : undefined}
                {...(r.onOpen ? { role: 'button', tabIndex: 0, onClick: r.onOpen, onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && r.onOpen!() } : {})}
              >
                <b className="stack-title">{r.title}</b>
                <dl>{r.cells.map((c, i) => <div key={i}><dt>{c.label}</dt><dd className={c.className}>{c.value}</dd></div>)}</dl>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
