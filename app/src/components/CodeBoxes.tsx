/**
 * The login code in five boxes (0.34.0, Shahab). There is one real field lying over the boxes, not five: the keyboard's suggestion,
 * pasting, deleting and screen readers work as in any field, and the boxes only draw what is in it. Once the server has accepted the
 * code, the boxes light up one after another, come together and become a check mark (`CODE_OK_MS`).
 */
import { useSettings } from '../lib/settings';
import { localDigits } from '../lib/money';
import { CODE_LENGTH, codeDigits } from '../lib/otp';

/** How long the check mark is seen before the window goes on. */
export const CODE_OK_MS = 1350;

export function CodeBoxes({ value, state, onChange, onFull }: { value: string; state: 'typing' | 'checking' | 'wrong' | 'ok'; onChange: (code: string) => void; onFull: (code: string) => void }) {
  const { t, lang } = useSettings();
  const type = (raw: string) => {
    if (state === 'checking' || state === 'ok') return;
    let code = codeDigits(raw);
    // After a wrong code the next digit starts a new one.
    if (state === 'wrong' && code.length > CODE_LENGTH) code = code.slice(CODE_LENGTH);
    code = code.slice(0, CODE_LENGTH);
    if (code === value) return;
    onChange(code);
    if (code.length === CODE_LENGTH) onFull(code);
  };
  /** The writing place is always after the last digit: the digits themselves can't be seen in the field. */
  const toEnd = (el: HTMLInputElement) => {
    const n = el.value.length;
    if (el.selectionStart !== n || el.selectionEnd !== n) el.setSelectionRange(n, n);
  };
  return (
    <div className={`code-boxes is-${state}`} dir="ltr">
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <span
          key={i}
          className={`code-box${value[i] ? ' is-full' : ''}${i === Math.min(value.length, CODE_LENGTH - 1) ? ' is-next' : ''}`}
          style={{ '--i': i } as React.CSSProperties}
          aria-hidden="true"
        >
          {value[i] && <b>{localDigits(value[i], lang)}</b>}
        </span>
      ))}
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={t('lg.codeLabel')}
        aria-invalid={state === 'wrong'}
        value={value}
        onChange={(e) => type(e.target.value)}
        onSelect={(e) => toEnd(e.currentTarget)}
      />
      {state === 'ok' && (
        <span className="code-done" role="status">
          <svg viewBox="0 0 52 52" aria-hidden="true"><path d="M15 27.5l7.5 7.5L37.5 19" pathLength={1} /></svg>
          <span className="sr-only">{t('lg.codeOk')}</span>
        </span>
      )}
    </div>
  );
}
