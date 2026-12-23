/**
 * Errors in forms (0.15.0, Ali: "a message for every necessary field and every other error"). One way for every form:
 *  - the Save button is never switched off; tapping it checks everything (`useForm`),
 *  - every field that needs something is marked red with its own message under it (`FieldError`),
 *  - the form moves to the first one, and one line above Save always says what is missing (`FormAlert`, shown by `Sheet`),
 *    on every tap, also when nothing changed since the last one,
 *  - a message goes away by itself as soon as its field is right,
 *  - a save that fails says so and why; what was typed stays.
 * The keyboard is never opened by code (Ali, 0.11.3), so the first field is shown, not focused.
 */
import { Component, useEffect, useId, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import { translate, type Key } from '../lib/i18n';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';

export interface Problem {
  /** The field's name inside its form. */
  at: string;
  text: string;
}
type Maybe = Problem | undefined;
/** One line of a form's check: `need(!amount, 'amount', t('tx.needAmount'))`. */
export const need = (bad: unknown, at: string, text: string): Maybe => (bad ? { at, text } : undefined);

export interface FormState {
  list: Problem[];
  fail?: { key: Key; details: string };
  /** Counts the taps on Save that found something: each one shows the message again. */
  nudge: number;
  /** This field's message. */
  err: (at: string) => string | undefined;
  /** The Save button's handler: `work` runs only when nothing is missing. */
  save: (work: () => unknown) => () => Promise<void>;
  /** A problem found while saving (a wrong password): shown at its field until `clear()` or the next tap on Save. */
  show: (at: string, text: string) => void;
  clear: () => void;
  /** Starts again with no messages (another kind of entry was chosen). */
  reset: () => void;
}

/** `opened`: what makes this a fresh form (open, the entry edited): no messages then. `check`: every problem now, in the order of the screen. */
export function useForm(opened: unknown[], check: () => Maybe[]): FormState {
  const [tried, setTried] = useState(false);
  const [extra, setExtra] = useState<Problem>();
  const [fail, setFail] = useState<FormState['fail']>();
  const [nudge, setNudge] = useState(0);
  const busy = useRef(false);
  const reset = () => {
    setTried(false);
    setExtra(undefined);
    setFail(undefined);
    setNudge(0);
  };
  useEffect(reset, opened); // eslint-disable-line react-hooks/exhaustive-deps
  const now = () => check().filter((p): p is Problem => !!p);
  const list = [...(tried ? now() : []), ...(extra ? [extra] : [])];
  const show = (at: string, text: string) => {
    setExtra({ at, text });
    setNudge((n) => n + 1);
  };
  return {
    list,
    fail,
    nudge,
    err: (at) => list.find((p) => p.at === at)?.text,
    save: (work) => async () => {
      if (busy.current) return;
      setExtra(undefined);
      setFail(undefined);
      if (now().length) {
        setTried(true);
        setNudge((n) => n + 1);
        return;
      }
      busy.current = true;
      try {
        await work();
      } catch (e) {
        console.error(e);
        setFail(failure(e));
        setNudge((n) => n + 1);
      } finally {
        busy.current = false;
      }
    },
    show,
    clear: () => {
      setExtra(undefined);
      setFail(undefined);
    },
    reset,
  };
}

/** The message under a field: put it inside the field's box, after its control (which gets the red line). */
export function FieldError({ text }: { text?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const on = !!text;
  useEffect(() => {
    if (!on) return;
    // Its control: the nearest one before the message.
    const kinds = 'input, textarea, .picker-btn, .when-btn, .link-accounts, [role=radiogroup]';
    let el: Element | null | undefined;
    for (let box = ref.current?.previousElementSibling; box && !el; box = box.previousElementSibling) el = box.matches(kinds) ? box : box.querySelector(kinds);
    el?.setAttribute('aria-invalid', 'true');
    el?.setAttribute('aria-describedby', id);
    return () => {
      el?.removeAttribute('aria-invalid');
      el?.removeAttribute('aria-describedby');
    };
  }, [on, id]);
  return text ? <p className="field-error" id={id} ref={ref}><CircleAlert size={15} aria-hidden="true" /> <span>{text}</span></p> : null;
}

/**
 * The line above Save. Tapping it goes to the first field that needs something. `inline`: a small box whose fields sit right
 * above the button, so a message that is already under its field is not said twice (`own`: messages with no field).
 */
export function FormAlert({ form, inline, own = [] }: { form: FormState; inline?: boolean; own?: string[] }) {
  const { t, lang } = useSettings();
  const ref = useRef<HTMLDivElement>(null);
  const { list, fail, nudge } = form;
  const go = () => {
    const first = ref.current?.closest('.action-card, .sheet, .screen')?.querySelector('.field-error');
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    first?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    // Tapped again with the same thing missing: the message moves a little, so the tap is never without an answer.
    if (!calm) first?.animate?.([0, -4, 4, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 360);
  };
  useEffect(() => {
    if (nudge) go();
  }, [nudge]);
  if (!list.length && !fail) return null;
  const first = inline ? list.find((p) => own.includes(p.at)) : list[0];
  const more = inline ? 0 : list.length - 1;
  if (!first && !fail) return <div ref={ref} key={nudge} hidden />;
  return (
    // A new key on every tap: the little shake plays again and a screen reader reads the message again.
    <div className="form-alert" role="alert" ref={ref} key={nudge}>
      <CircleAlert size={18} aria-hidden="true" />
      {fail ? (
        <>
          <span>{t(fail.key)}</span>
          <CopyDetails details={fail.details} />
        </>
      ) : (
        <button type="button" onClick={go}>
          {more ? first!.text.replace(/\.$/, '') : first!.text}
          {more > 0 && <small> {t('form.more').replace('{n}', formatNumber(more, lang))}</small>}
        </button>
      )}
    </div>
  );
}

function CopyDetails({ details }: { details: string }) {
  const { t } = useSettings();
  const [done, setDone] = useState(false);
  if (!navigator.clipboard?.writeText) return null;
  return <button type="button" className="is-copy" onClick={() => navigator.clipboard.writeText(details).then(() => setDone(true), () => undefined)}>{done ? t('wallets.copied') : t('form.copyError')}</button>;
}

const nameOf = (e: unknown) => (e as { name?: string } | undefined)?.name ?? '';
const innerOf = (e: unknown) => nameOf((e as { inner?: unknown } | undefined)?.inner);
/** Why a save failed, in words the user can act on; the technical part is only for "Copy error details". */
export function failure(e: unknown): { key: Key; details: string } {
  const names = [nameOf(e), innerOf(e)];
  const key: Key = names.includes('QuotaExceededError') ? 'form.full' : names.some((n) => ['DatabaseClosedError', 'InvalidStateError', 'OpenFailedError', 'VersionError', 'UnknownError'].includes(n)) ? 'form.closed' : 'form.cantSave';
  return { key, details: [translate('en', 'more.version'), location.hash.split(/[:?=]/)[0], names.filter(Boolean).join(' / '), String((e as Error | undefined)?.message ?? e).split('\n')[0].slice(0, 300)].filter(Boolean).join(' · ') };
}
const DATA_ERRORS = new Set(['QuotaExceededError', 'DatabaseClosedError', 'InvalidStateError', 'OpenFailedError', 'VersionError', 'UnknownError', 'ConstraintError', 'TransactionInactiveError', 'ReadOnlyError', 'DataError', 'DataCloneError', 'ModifyError', 'BulkError']);
/** Errors of our own database or books (not a price site that can't be reached). */
export const isDataError = (e: unknown) => DATA_ERRORS.has(nameOf(e)) || DATA_ERRORS.has(innerOf(e)) || (e as Error | undefined)?.message === 'Unbalanced entry';

/** A screen that breaks shows this instead of an empty page. */
class Catcher extends Component<{ children: ReactNode; view: (details: string) => ReactNode }, { details?: string }> {
  state: { details?: string } = {};
  static getDerivedStateFromError = (e: unknown) => ({ details: failure(e).details });
  componentDidCatch(e: Error, info: ErrorInfo) {
    console.error(e, info.componentStack);
  }
  render() {
    return this.state.details === undefined ? this.props.children : this.props.view(this.state.details);
  }
}
export function CrashGuard({ children }: { children: ReactNode }) {
  const { t } = useSettings();
  return (
    <Catcher
      view={(details) => (
        <div className="crash" role="alert">
          <CircleAlert size={40} aria-hidden="true" />
          <h1>{t('form.crash')}</h1>
          <p>{t('form.crashText')}</p>
          <button type="button" className="btn-primary" onClick={() => { location.hash = ''; location.reload(); }}>{t('form.reload')}</button>
          <CopyDetails details={details} />
        </div>
      )}
    >
      {children}
    </Catcher>
  );
}
