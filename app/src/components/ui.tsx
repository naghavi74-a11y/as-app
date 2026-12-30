import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';
import { openWindows, useBackClose } from '../lib/back';
import { introOver } from '../lib/intro';
import { useSettings } from '../lib/settings';
import { failure, FieldError, FormAlert, isDataError, need, useForm, type FormState } from './Form';

// ---------------- Toast with optional action (e.g. Undo) ----------------
interface ToastMsg {
  text: string;
  /** 'ok' shows the turquoise tick (a save worked); 'warn' is red. */
  tone?: 'warn' | 'ok';
  action?: { label: string; run: () => void };
}
const ToastCtx = createContext<(m: ToastMsg | string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useSettings();
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<number>(undefined);
  const show = useCallback((m: ToastMsg | string) => {
    const next = typeof m === 'string' ? { text: m } : m;
    setMsg(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), next.action || next.tone === 'warn' ? 5000 : 2400);
  }, []);
  // A delete, a skip, a switch … that could not be written: never silent (0.15.0, Ali). Forms show their own message.
  useEffect(() => {
    const on = (e: PromiseRejectionEvent) => {
      if (!isDataError(e.reason)) return;
      const { key } = failure(e.reason);
      show({ text: t(key === 'form.cantSave' ? 'form.cantDo' : key), tone: 'warn' });
    };
    window.addEventListener('unhandledrejection', on);
    return () => window.removeEventListener('unhandledrejection', on);
  }, [show, t]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={'toast' + (msg ? ' is-on' : '') + (msg?.tone ? ' is-' + msg.tone : '')} role="status" aria-live="polite">
        <span>{msg?.text}</span>
        {msg?.action && (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              msg.action!.run();
              setMsg(null);
            }}
          >
            {msg.action.label}
          </button>
        )}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------- Sheet / dialog ----------------
/** A box the keyboard types into (focusing it opens the phone keyboard). */
const isTextField = (el: Element) =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(el.type));

/** Bottom sheet on phones, centred dialog on wide screens. Traps focus and closes with Escape. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  full = false,
  popup = false,
  ask = false,
  footer,
  form,
  action,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** The whole screen, with a back arrow (a report, a list to pick from). */
  full?: boolean;
  /** A small box in the middle of the screen (picking a time). */
  popup?: boolean;
  /** A question that needs an answer (ConfirmPopup): no header, `title` is only read out. */
  ask?: boolean;
  footer?: ReactNode;
  /** The form in this sheet: its message comes just above the footer's button, always in view. */
  form?: FormState;
  /** A small button in the header, across from the title. */
  action?: ReactNode;
}) {
  const { t, dir } = useSettings();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // The phone's or browser's Back closes the sheet, never the screen under it (Shahab, 0.14.1).
  useBackClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement as HTMLElement | null;
    // Focus goes to the sheet itself, never to a field: the keyboard opens only when the user taps a field (Ali, 22 Dec).
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const sheets = document.querySelectorAll('.sheet');
      if (sheets[sheets.length - 1] !== ref.current) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>('button, input, textarea, select, [tabindex="0"]')].filter((el) => !el.hasAttribute('disabled'));
        if (!items.length) return;
        const a = items[0];
        const b = items[items.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      // Another sheet may still be open under this one.
      if (!openWindows()) document.body.style.overflow = '';
      // Back to what opened the sheet, unless it is a text field (that would open the keyboard by itself).
      if (returnTo && !isTextField(returnTo)) returnTo.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  // Rendered at the top of the page so a sheet opened from inside another sheet always sits on top of it.
  return createPortal(
    <div className={'sheet-backdrop' + (popup ? ' is-popup' : '')} onClick={onClose}>
      <div
        ref={ref}
        className={'sheet' + (full ? ' is-full' : '') + (popup ? ' is-popup' : '')}
        role={ask ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {ask ? null : full ? (
          <div className="sheet-head is-screen">
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('back')} title={t('back')}>
              {dir === 'rtl' ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
            </button>
            <h2>{title}</h2>
            {action}
          </div>
        ) : (
          <div className="sheet-head">
            <h2>{title}</h2>
            {action}
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')} title={t('close')}>
              <X size={20} />
            </button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{form && <FormAlert form={form} />}{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------- Delete: the button at the end of a page, and its question ----------------
/** The delete button of a page (Shahab, 24 Dec): the last thing on it, full width, says what it deletes. Never a lone icon. */
export function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="btn-ghost is-danger is-block page-delete" onClick={onClick}><Trash2 size={18} aria-hidden="true" /> {label}</button>;
}

/**
 * The things a page lets you start (0.35.0): two or three equal buttons side by side, each its icon in the colour of what it does and one or two words.
 * Never filled: the one filled button of a page is the one that finishes something. `tone`: 'out' = pay (red), 'in' = receive or sell (green), 'buy' (violet).
 */
export function Acts({ children }: { children: ReactNode }) {
  return <div className="acts">{children}</div>;
}
export function ActBtn({ icon, label, tone, disabled, onClick }: { icon: ReactNode; label: string; tone?: 'in' | 'out' | 'buy'; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className={'act-btn' + (tone ? ' is-' + tone : '')} disabled={disabled} onClick={onClick}><span aria-hidden="true">{icon}</span><b>{label}</b></button>;
}

/**
 * One thing to do in a list of things to do (0.20.0, Shahab): an icon on a soft disc, words, and an arrow when it opens
 * something. `danger` = red words; `off` = can't be done now, with the reason in `sub`. `onFile`: the row picks a file.
 */
export function ActRow({ icon, label, sub, danger, off, plain, end, onClick, onFile, accept }: {
  icon: ReactNode; label: string; sub?: ReactNode; danger?: boolean; off?: boolean; /** No arrow: it happens at once. */ plain?: boolean; end?: ReactNode;
  onClick?: () => void; onFile?: (file: File | undefined) => void; accept?: string;
}) {
  const { dir } = useSettings();
  const Go = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const cls = 'act-row' + (danger ? ' is-danger' : '') + (off ? ' is-off' : '');
  const inside = (
    <>
      <span className="act-icon" aria-hidden="true">{icon}</span>
      <span className="act-text">{label}{sub && <small>{sub}</small>}</span>
      {end ?? (!plain && !off && !danger && <Go size={18} className="act-go" aria-hidden="true" />)}
    </>
  );
  if (onFile) {
    return (
      <label className={cls}>
        {inside}
        <input type="file" className="sr-only" accept={accept} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    );
  }
  return onClick ? <button type="button" className={cls} disabled={off} onClick={onClick}>{inside}</button> : <div className={cls}>{inside}</div>;
}

/**
 * "Delete this?" in a small box in the middle of the screen (Shahab, 24 Dec): the one way the app asks before deleting.
 * `yes`: the answers that delete (usually one); `safe` = an answer that deletes nothing, so it is not red. Back, Escape and a tap outside mean no.
 */
export function ConfirmPopup({ open, title, text, yes, onClose }: { open: boolean; title: string; text?: string; yes: { label: string; run: () => unknown; safe?: boolean }[]; onClose: () => void }) {
  const { t } = useSettings();
  return (
    <Sheet open={open} onClose={onClose} title={title} popup ask>
      <div className="confirm">
        <span className="confirm-icon" aria-hidden="true"><Trash2 size={24} /></span>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
        <div className={'confirm-acts' + (yes.length > 1 ? ' is-stack' : '')}>
          {yes.map((y) => <button key={y.label} type="button" className={'btn-primary' + (y.safe ? '' : ' tone-expense')} onClick={() => { onClose(); y.run(); }}>{y.label}</button>)}
          <button type="button" className="btn-ghost" onClick={onClose}>{t('cancel')}</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------------- Small text prompt (replaces window.prompt) ----------------
export function PromptSheet({
  open,
  title,
  label,
  initial = '',
  onSubmit,
  onClose,
  extra,
  check,
}: {
  open: boolean;
  title: string;
  label: string;
  initial?: string;
  onSubmit: (value: string) => unknown;
  onClose: () => void;
  extra?: ReactNode;
  /** What is wrong with this text (default: a name is needed). */
  check?: (value: string) => string | false | undefined;
}) {
  const { t } = useSettings();
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial, open]);
  const v = value.trim();
  const problem = check ? check(v) : !v && t('form.needName');
  const form = useForm([initial, open], () => [need(problem, 'value', problem || '')]);
  const submit = form.save(() => onSubmit(v));
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      form={form}
      footer={
        <button type="button" className="btn-primary is-block" onClick={submit}>
          {t('save')}
        </button>
      }
    >
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <FieldError text={form.err('value')} />
      </label>
      {extra}
    </Sheet>
  );
}

// ---------------- Segmented control ----------------
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tone,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; tone?: string }[];
  onChange: (v: T) => void;
  tone?: boolean;
}) {
  // The thumb behind the picked option slides to it (styles.css: --i, --n, data-tone).
  const i = options.findIndex((o) => o.value === value);
  const style = i >= 0 ? ({ '--i': i, '--n': options.length } as CSSProperties) : undefined;
  return (
    <div className={'segmented' + (tone ? ' is-toned' : '')} role="radiogroup" aria-label={label} style={style} data-tone={tone && i >= 0 ? options[i].tone : undefined}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={(value === o.value ? 'is-on ' : '') + (o.tone ? 'tone-' + o.tone : '')}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** On/off, saved at once (settings). `label` is read out; the text next to it is part of the row. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' is-on' : '')} disabled={disabled} onClick={() => onChange(!on)}><span /></button>;
}

/**
 * Home's account and asset cards (Shahab, 22 Dec): one row that is swiped sideways, so Home never gets longer with more
 * accounts. The only two places in the app where something scrolls sideways; the next card always peeks in, which says
 * there is more.
 */
export function SwipeRow({ label, children }: { label: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  /** With a mouse the row is pulled like with a finger (0.28.0: a computer shows the phone's app); touch scrolls it by itself. */
  const pull = (e: ReactPointerEvent) => {
    const el = row.current;
    if (!el || e.pointerType !== 'mouse' || e.button !== 0) return;
    const { clientX } = e;
    const { scrollLeft } = el;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - clientX) < 6) return;
      moved = true;
      el.classList.add('is-dragged');
      el.scrollLeft = scrollLeft - (ev.clientX - clientX);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      el.classList.remove('is-dragged');
      if (!moved) return;
      // Letting go over a card is not a click on it.
      const stop = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, true));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  return <div ref={row} className="swipe-row" role="group" aria-label={label} onPointerDown={pull} onDragStart={(e) => e.preventDefault()}>{children}</div>;
}

/** A screen that slides over the tabs, with a back button. */
export function SubScreen({ title, onBack, children, action }: { title: string; onBack: () => void; children: ReactNode; action?: ReactNode }) {
  const { t, dir } = useSettings();
  return (
    <div className="screen">
      <header className="sub-head">
        <button type="button" className="icon-btn" onClick={onBack} aria-label={t('back')} title={t('back')}>
          {dir === 'rtl' ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
        </button>
        <h1 className="screen-title">{title}</h1>
        <div className="sub-action">{action}</div>
      </header>
      {children}
    </div>
  );
}

/** After a save: warn about any budget the save pushed over its limit, otherwise confirm. */
export function useSavedToast() {
  const toast = useToast();
  const { t, lang } = useSettings();
  return async (res: { newlyOver: string[] }, okText: string) => {
    if (!res.newlyOver.length) return toast({ text: okText, tone: 'ok' });
    const [{ db }, { catName }] = await Promise.all([import('../lib/db'), import('../lib/store')]);
    const names: string[] = [];
    for (const id of res.newlyOver) {
      if (id === 'total') names.push(t('bud.totalName'));
      else {
        const c = await db.categories.get(id.slice(2));
        names.push('«' + catName(c, lang) + '»');
      }
    }
    toast({ text: t('bud.overToast').replace('{name}', names.join('، ')), tone: 'warn' });
  };
}

/**
 * The big amount on top of a page (Shahab, 0.18.3): the number and its unit always share one line; a longer number is
 * written smaller. `--n` = how many characters there are (styles.css).
 */
export function BigAmount({ value, unit, tone = '' }: { value: string; unit?: string; tone?: string }) {
  return (
    <p className={'balance-value is-fit ' + tone} style={{ '--n': value.length + (unit ? unit.length + 2 : 0) } as CSSProperties}>
      <span className="num">{value}</span>{unit && <> <span className="unit">{unit}</span></>}
    </p>
  );
}

/**
 * A number that rolls to its new value (Part 7): from 0 on first show, then from the old value when it changes.
 * Off when the user asked for less motion.
 */
export function useCountUp(target: number, ms = 900): number {
  const [shown, setShown] = useState(() => (reducedMotion() ? target : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (reducedMotion()) {
      setShown(target);
      from.current = target;
      return;
    }
    let start = 0;
    const a = from.current;
    let raf = 0;
    let left = false;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(a + (target - a) * eased);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    // Not behind the start-up motion, where nobody sees it (0.25.1).
    introOver().then(() => {
      if (left) return;
      start = performance.now();
      raf = requestAnimationFrame(step);
    });
    return () => { left = true; cancelAnimationFrame(raf); };
  }, [target, ms]);
  return shown;
}
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
