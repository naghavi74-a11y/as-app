/**
 * Picking a time (Shahab, 0.14.1): a small box in the middle of the screen with two rollers that never end, like the
 * phone's own alarm. The number in the middle band is the picked one; a tap on another number rolls to it.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { nowTime } from '../lib/when';
import { reducedMotion, Sheet } from './ui';

const two = (n: number) => String(n).padStart(2, '0');

/**
 * One roller: 0 … count-1, repeated often enough that no flick reaches the end. When it comes to rest it jumps,
 * unseen, to the same number in the middle repeat, so it goes on for ever in both directions.
 */
const Wheel = memo(function Wheel({ count, value, onChange, label }: { count: number; value: number; onChange: (v: number) => void; label: string }) {
  const { lang } = useSettings();
  const box = useRef<HTMLDivElement>(null);
  const at = useRef(-1);
  const rest = useRef(0);
  const repeats = Math.ceil(480 / count) | 1;
  const middle = Math.floor(repeats / 2) * count;
  const row = () => (box.current?.firstElementChild?.getBoundingClientRect().height || 44);
  const mark = (i: number) => {
    if (i === at.current) return;
    box.current?.children[at.current]?.classList.remove('is-on');
    box.current?.children[i]?.classList.add('is-on');
    at.current = i;
  };
  const jump = (i: number) => {
    if (box.current) box.current.scrollTop = i * row();
    mark(i);
  };
  const roll = (i: number) => box.current?.scrollTo({ top: i * row(), behavior: reducedMotion() ? 'auto' : 'smooth' });

  useLayoutEffect(() => {
    // Set from outside (at the start, or "now").
    if (at.current < 0) jump(middle + value);
    else if (at.current % count !== value) roll(middle + value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useEffect(() => () => window.clearTimeout(rest.current), []);

  const onScroll = () => {
    const i = Math.max(0, Math.min(repeats * count - 1, Math.round(box.current!.scrollTop / row())));
    mark(i);
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => {
      const v = at.current % count;
      if (at.current !== middle + v) jump(middle + v);
      onChange(v);
    }, 110);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
    if (!by) return;
    e.preventDefault();
    const i = at.current + by;
    jump(i);
    onChange(((i % count) + count) % count);
  };
  return (
    <div
      ref={box} className="wheel num" role="spinbutton" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={count - 1}
      aria-valuenow={value} aria-valuetext={localDigits(two(value), lang)} onScroll={onScroll} onKeyDown={onKey}
    >
      {Array.from({ length: repeats * count }, (_, i) => <div key={i} className="wheel-row" onClick={() => roll(i)}>{localDigits(two(i % count), lang)}</div>)}
    </div>
  );
});

export function TimeSheet({ value, onClose, onPick }: { value?: string; onClose: () => void; onPick: (v: string) => void }) {
  const { t, lang } = useSettings();
  const start = value ?? nowTime();
  const [h, setH] = useState(Number(start.slice(0, 2)));
  const [m, setM] = useState(Number(start.slice(3, 5)));
  const now = () => {
    const n = nowTime();
    setH(+n.slice(0, 2));
    setM(+n.slice(3, 5));
  };
  const picked = `${two(h)}:${two(m)}`;
  return (
    <Sheet
      open
      popup
      onClose={onClose}
      title={t('tx.time')}
      action={<button type="button" className="chip" onClick={now}><RotateCcw size={15} aria-hidden="true" /> {t('when.now')}</button>}
      footer={<button type="button" className="btn-primary is-block" onClick={() => onPick(picked)}>{t('when.setTime')} <span className="num">{localDigits(picked, lang)}</span></button>}
    >
      <div className="wheels" dir="ltr">
        <Wheel count={24} value={h} onChange={setH} label={t('when.hour')} />
        <b aria-hidden="true">:</b>
        <Wheel count={60} value={m} onChange={setM} label={t('when.minute')} />
      </div>
    </Sheet>
  );
}
