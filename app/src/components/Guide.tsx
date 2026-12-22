/**
 * Part 7: the short guide for new users (Shahab, 15 Dec: "whoever builds Part 7 must include it").
 * Three cards, shown once after the welcome screen; "Skip" ends it at any time. It can be opened again from
 * More → Getting started. Kept in `as.guide.v1`.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ChartPie, CheckCheck, MessageSquareText, Minus, Plus } from 'lucide-react';
import { useBackClose } from '../lib/back';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';
import { Mascot } from './Mascot';

const DONE = 'as.guide.v1';
export const guideDone = () => !!localStorage.getItem(DONE);

export function Guide({ onClose }: { onClose: () => void }) {
  const { t, lang } = useSettings();
  const [step, setStep] = useState(0);
  const main = useRef<HTMLButtonElement>(null);
  const finish = () => {
    localStorage.setItem(DONE, String(Date.now()));
    onClose();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  // Back = the card before; on the first one it ends the guide.
  useBackClose(true, () => (step ? setStep(step - 1) : finish()));

  useEffect(() => {
    main.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && finishRef.current();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const steps = [
    {
      title: t('ui.guide1Title'),
      text: t('ui.guide1Text'),
      art: (
        <div className="guide-chips">
          <span className="guide-chip quick-btn is-expense"><span className="quick-ico"><Minus size={22} strokeWidth={2.4} /></span></span>
          <span className="guide-chip quick-btn is-income"><span className="quick-ico"><Plus size={22} strokeWidth={2.4} /></span></span>
          <span className="guide-chip quick-btn is-transfer"><span className="quick-ico"><ArrowLeftRight size={21} /></span></span>
        </div>
      ),
    },
    {
      title: t('ui.guide2Title'),
      text: t('ui.guide2Text'),
      art: (
        <div className="guide-chips">
          <span className="guide-chip"><MessageSquareText size={26} color="var(--brand)" /></span>
          <span className="guide-chip"><CheckCheck size={26} color="var(--mint)" /></span>
        </div>
      ),
    },
    {
      title: t('ui.guide3Title'),
      text: t('ui.guide3Text'),
      art: (
        <div className="guide-chips">
          <Mascot size={92} mood="wink" />
          <span className="guide-chip"><ChartPie size={26} color="var(--brand)" /></span>
        </div>
      ),
    },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;

  return (
    <div className="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <div className="guide-card">
        {/* key: the picture plays its small entrance again on every step */}
        <div key={step} className={'guide-art is-' + (step + 1)} aria-hidden="true">{s.art}</div>
        <p className="muted small">{t('ui.guideStep').replace('{n}', formatNumber(step + 1, lang)).replace('{all}', formatNumber(steps.length, lang))}</p>
        <h2 id="guide-title">{s.title}</h2>
        <p>{s.text}</p>
        <div className="guide-dots" aria-hidden="true">
          {steps.map((_, i) => <span key={i} className={i === step ? 'is-on' : ''} />)}
        </div>
        <div className="guide-foot">
          <button type="button" className="btn-ghost" onClick={finish}>{t('ui.guideSkip')}</button>
          <button ref={main} type="button" className="btn-primary" onClick={() => (last ? finish() : setStep(step + 1))}>
            {last ? t('ui.guideStart') : t('ui.guideNext')}
          </button>
        </div>
      </div>
    </div>
  );
}
