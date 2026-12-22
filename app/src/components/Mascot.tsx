import { useEffect, useRef, useState } from 'react';

type Mood = 'happy' | 'wink' | 'hopeful';

/** "Coin" (سکه), the placeholder mascot. A final character can replace it in Part 7. */
export function Mascot({ size = 96, mood = 'happy', bob = true }: { size?: number; mood?: Mood; bob?: boolean }) {
  const ink = '#0d2422';
  return (
    <svg
      className={bob ? 'mascot mascot-bob' : 'mascot'}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label="Coin"
    >
      <defs>
        <radialGradient id="coin-face" cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#c9fff6" />
          <stop offset="60%" stopColor="#4fe3d4" />
          <stop offset="100%" stopColor="#16b3a6" />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="110" rx="30" ry="5" fill="#000" opacity="0.12" />
      <circle cx="60" cy="56" r="46" fill="url(#coin-face)" stroke="#0d8f85" strokeWidth="3" />
      <circle cx="60" cy="56" r="38" fill="none" stroke="#0fa297" strokeWidth="2" strokeDasharray="3 4" opacity="0.8" />
      <path d="M30 40 A34 34 0 0 1 52 22" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.55" />
      {/* eyes */}
      <ellipse cx="47" cy="52" rx="4.2" ry="5.6" fill={ink} />
      <circle cx="48.4" cy="50" r="1.5" fill="#fff" />
      {mood === 'wink' ? (
        <path d="M68 53 Q73 48 78 53" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      ) : (
        <>
          <ellipse cx="73" cy="52" rx="4.2" ry="5.6" fill={ink} />
          <circle cx="74.4" cy="50" r="1.5" fill="#fff" />
        </>
      )}
      {/* cheeks */}
      <ellipse cx="39" cy="64" rx="6" ry="3.5" fill="#ff8fa3" opacity="0.6" />
      <ellipse cx="81" cy="64" rx="6" ry="3.5" fill="#ff8fa3" opacity="0.6" />
      {/* mouth */}
      {mood === 'hopeful' ? (
        <path d="M53 69 Q60 73 67 69" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      ) : (
        <path d="M49 65 Q60 79 71 65 Z" fill={ink} stroke={ink} strokeWidth="2" strokeLinejoin="round" />
      )}
      {mood !== 'hopeful' && <path d="M54 71 Q60 75 66 71" fill="#ff6b81" />}
      {/* sparkle */}
      <path d="M98 18 l2.4 6 6 2.4 -6 2.4 -2.4 6 -2.4 -6 -6 -2.4 6 -2.4 z" fill="var(--brand)" />
    </svg>
  );
}

/**
 * The coin at the top of Home: tapping it shows its line in a small pop-up bubble (Shahab, 18 Dec: instead of a box
 * that was always on the screen). Closes on a second tap, a tap elsewhere, Escape, or after a few seconds.
 */
export function CoinTip({ mood, text }: { mood: Mood; text: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const timer = window.setTimeout(() => setOpen(false), 6000);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="coin-tip" ref={box}>
      <button type="button" className="coin-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Coin">
        <Mascot size={56} mood={mood} />
      </button>
      {open && (
        <p className="coin-pop" role="status">
          {text}
        </p>
      )}
    </div>
  );
}
