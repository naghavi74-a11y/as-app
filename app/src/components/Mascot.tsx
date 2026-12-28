import { useEffect, useId, useRef, useState } from 'react';

type Mood = 'happy' | 'wink' | 'hopeful';

const INK = '#0c2b2a';

/**
 * "Coin" (سکه), the app's character. 0.29.0 (Shahab: "cute, minimal, modern, AI-style, simple eyes and a mouth"): a soft turquoise
 * drop with two eyes and a small smile, nothing else. It breathes, blinks and looks around (styles.css).
 */
export function Mascot({ size = 96, mood = 'happy', bob = true }: { size?: number; mood?: Mood; bob?: boolean }) {
  const id = useId();
  const eye = (x: number) => <rect x={x} y={mood === 'hopeful' ? 41 : 44} width="12" height="24" rx="6" fill={INK} />;
  return (
    <svg className={bob ? 'mascot mascot-bob' : 'mascot'} width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Coin">
      <defs>
        <radialGradient id={id} cx="34%" cy="20%" r="92%">
          <stop offset="0%" stopColor="#e6fffb" />
          <stop offset="45%" stopColor="#5eeadb" />
          <stop offset="100%" stopColor="#12aa9d" />
        </radialGradient>
      </defs>
      <path className="mascot-body" d="M60 10C91 10 110 30 110 60C110 91 91 110 60 110C29 110 10 91 10 60C10 30 29 10 60 10Z" fill={`url(#${id})`} />
      <g className="mascot-face">
        <g className="mascot-eyes">
          {eye(36)}
          {mood === 'wink' ? <path d="M71 59Q78 51 85 59" fill="none" stroke={INK} strokeWidth="5.5" strokeLinecap="round" /> : eye(72)}
        </g>
        <path d={mood === 'hopeful' ? 'M54 77Q60 81 66 77' : 'M49 76Q60 87 71 76'} fill="none" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
      </g>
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
        {/* It winks while it talks. */}
        <Mascot size={56} mood={open ? 'wink' : mood} />
      </button>
      {open && (
        <p className="coin-pop" role="status">
          {text}
        </p>
      )}
    </div>
  );
}
