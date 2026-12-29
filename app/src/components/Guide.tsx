/**
 * Getting started (0.30.0, Shahab: at least 7 slides, a step-by-step guide to the main features; before, three short cards).
 * Shown once after the login page, and again from More → Getting started. One slide = one part of the app: a picture made of
 * the app's own pieces, and three steps. Texts: lib/i18n-guide.ts. Next / Previous, a swipe, Back = the slide before,
 * "Skip" ends it at any time. Kept in `as.guide.v1`: who has seen the older guide isn't shown this one by itself.
 */
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { BellRing, Check, CloudCheck, EyeOff, FileText, Fingerprint, Landmark, X } from 'lucide-react';
import { useBackClose } from '../lib/back';
import { relDays } from '../lib/due-text';
import type { Key, Lang } from '../lib/i18n';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { isAndroidApp } from '../lib/sms-native';
import { BankBadge, CoinBadge, VenueBadge } from './Bank';
import { Ring, Spark } from './Charts';
import { ADD_KINDS } from './KindPicker';
import { Mascot } from './Mascot';

const DONE = 'as.guide.v1';
export const guideDone = () => !!localStorage.getItem(DONE);

/** A step with the real names of the buttons and pages in it. */
export const guideText = (text: string, t: (k: Key) => string) => text.replace(/\{([\w.]+)\}/g, (_, k) => t(k as Key));

/** `points`: things to know, not steps to follow. */
interface Slide { id: string; steps: Key[]; points?: boolean; art: ReactNode }

const chips = (...list: ReactNode[]) => <div className="guide-chips">{list.map((x, i) => <span key={i} className="guide-chip">{x}</span>)}</div>;

function slides(t: (k: Key) => string, lang: Lang): Slide[] {
  const abc = (id: string) => ['a', 'b', 'c'].map((x) => `guide.${id}.${x}` as Key);
  return [
    { id: 'welcome', steps: abc('welcome'), points: true, art: <Mascot size={96} /> },
    {
      id: 'accounts', steps: abc('accounts'),
      art: chips(<BankBadge code="mellat" size={34} />, <BankBadge code="melli" size={34} />, <VenueBadge code="nobitex" size={34} />, <CoinBadge coin="btc" sym="BTC" size={34} />),
    },
    {
      id: 'add', steps: abc('add'),
      art: <div className="guide-kinds">{ADD_KINDS.map(({ k, label, icon }) => <span key={k} className={`kind-opt is-${k}`}><span className="kind-ico">{icon}</span><span>{t(k === 'person' ? 'people.short' : label)}</span></span>)}</div>,
    },
    {
      id: 'sms', steps: isAndroidApp() ? abc('sms') : ['guide.sms.webA', 'guide.sms.webB', 'guide.sms.webC'],
      art: (
        <div className="guide-rows">
          <span className="guide-row"><BankBadge code="mellat" size={28} /> {t('kind.expense')}<Check size={20} color="var(--red)" /></span>
          <span className="guide-row"><BankBadge code="melli" size={28} /> {t('kind.income')}<Check size={20} color="var(--mint)" /></span>
        </div>
      ),
    },
    {
      id: 'due', steps: isAndroidApp() ? abc('due') : ['guide.due.webA', 'guide.due.c', 'guide.due.webC'],
      art: (
        <div className="guide-rows">
          <span className="guide-row"><Landmark size={22} color="var(--brand)" /> {t('due.kindLoan')}<span>{relDays(0, t, lang)}</span></span>
          <span className="guide-row"><FileText size={22} color="var(--brand)" /> {t('due.addCheque')}<span>{relDays(3, t, lang)}</span></span>
        </div>
      ),
    },
    {
      id: 'people', steps: abc('people'),
      art: (
        <div className="guide-rows">
          <span className="guide-row is-in">{t('people.receivable')}<b>+</b></span>
          <span className="guide-row is-out">{t('people.payable')}<b>−</b></span>
        </div>
      ),
    },
    {
      id: 'assets', steps: abc('assets'),
      art: chips(<CoinBadge coin="paxg" sym="PAXG" size={34} />, <CoinBadge coin="btc" sym="BTC" size={34} />, <CoinBadge coin="usdt" sym="USDT" size={34} />, <VenueBadge code="b_mofid" size={34} />),
    },
    {
      id: 'reports', steps: abc('reports'),
      art: <div className="guide-chips guide-row"><Ring value={0.85} color="var(--red)" size={84} /><Spark values={[4, 6, 5, 8, 7, 9]} color="var(--c1)" /><BellRing size={26} color="var(--red)" /></div>,
    },
    { id: 'safe', steps: abc('safe'), art: chips(<Fingerprint size={28} />, <CloudCheck size={28} />, <EyeOff size={26} />) },
  ];
}

/** Shorter than this (px), or more down than sideways, is not a swipe. */
const SWIPE = 48;

export function Guide({ onClose }: { onClose: () => void }) {
  const { t, lang, dir } = useSettings();
  const [step, setStep] = useState(0);
  const main = useRef<HTMLButtonElement>(null);
  const finish = () => {
    localStorage.setItem(DONE, String(Date.now()));
    onClose();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const list = slides(t, lang);
  const s = list[step];
  const last = step === list.length - 1;
  const next = () => (last ? finish() : setStep(step + 1));
  const prev = () => step && setStep(step - 1);
  // Back = the slide before; on the first one it ends the guide.
  useBackClose(true, () => (step ? prev() : finish()));

  useEffect(() => {
    main.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && finishRef.current();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const from = useRef({ x: 0, y: 0 });
  const touch = (e: TouchEvent) => ({ x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY });
  const onTouchEnd = (e: TouchEvent) => {
    const at = touch(e);
    const x = at.x - from.current.x;
    if (Math.abs(x) < SWIPE || Math.abs(x) < Math.abs(at.y - from.current.y) * 1.5) return;
    // The next slide comes from the side the text runs to. A swipe never ends the guide.
    if (x < 0 !== (dir === 'rtl')) !last && next();
    else prev();
  };

  const num = (n: number) => localDigits(String(n), lang);
  return (
    <div className="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <div className="guide-card" onTouchStart={(e) => { from.current = touch(e); }} onTouchEnd={onTouchEnd}>
        <div className="guide-top">
          <span>{t('guide.step').replace('{n}', num(step + 1)).replace('{all}', num(list.length))}</span>
          {!last && <button type="button" className="link-btn" onClick={finish}>{t('guide.skip')}<X size={16} aria-hidden="true" /></button>}
        </div>
        {/* key: the picture plays its small entrance again on every slide */}
        <div key={s.id} className="guide-art" aria-hidden="true">{s.art}</div>
        <div key={s.id + '-text'} className="guide-body" aria-live="polite">
          <h2 id="guide-title">{t(`guide.${s.id}.title` as Key)}</h2>
          <ol className="guide-steps">
            {s.steps.map((k, i) => (
              <li key={k}><span aria-hidden="true">{s.points ? <Check size={15} /> : num(i + 1)}</span><span>{guideText(t(k), t)}</span></li>
            ))}
          </ol>
        </div>
        <div className="guide-dots" aria-hidden="true">{list.map((x, i) => <span key={x.id} className={i === step ? 'is-on' : ''} />)}</div>
        <div className="guide-foot">
          {step > 0 && <button type="button" className="btn-ghost" onClick={prev}>{t('guide.prev')}</button>}
          <button ref={main} type="button" className="btn-primary" onClick={next}>{last ? t('guide.start') : t('guide.next')}</button>
        </div>
      </div>
    </div>
  );
}
