import type { ReactNode } from 'react';
import { Mascot } from '../components/Mascot';
import { ArrowDownIcon, ArrowUpIcon, CarIcon, FoodIcon, SalaryIcon } from '../components/Icons';
import { formatMoney, todayJalali, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { useSettings } from '../lib/settings';

// Sample figures in rials, only to show the look. Part 1 replaces them with real data.
const SAMPLE = { balance: 1_245_000_000, income: 450_000_000, expense: 186_300_000 };
const SAMPLE_ROWS: { title: Key; cat: Key; when: Key; rials: number; kind: 'in' | 'out'; tone: string; icon: ReactNode }[] = [
  { title: 'sample.lunch', cat: 'sample.lunchCat', when: 'sample.today', rials: 4_850_000, kind: 'out', tone: 'coral', icon: <FoodIcon /> },
  { title: 'sample.taxi', cat: 'sample.taxiCat', when: 'sample.today', rials: 1_800_000, kind: 'out', tone: 'purple', icon: <CarIcon /> },
  { title: 'sample.salary', cat: 'sample.salaryCat', when: 'sample.yesterday', rials: 450_000_000, kind: 'in', tone: 'mint', icon: <SalaryIcon /> },
];

export function Home({ onSeeAll }: { onSeeAll: () => void }) {
  const { t, lang, unit } = useSettings();
  const money = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);

  return (
    <div className="screen">
      <header className="home-head">
        <div>
          <h1 className="hello">{t('home.greeting')}</h1>
          <p className="date">{todayJalali(lang)}</p>
        </div>
        <span className="sample-badge">{t('sample')}</span>
      </header>

      <section className="mascot-row">
        <Mascot size={84} mood="wink" />
        <p className="bubble">{t('home.mascotLine')}</p>
      </section>

      <section className="balance-card" aria-label={t('home.totalBalance')}>
        <p className="balance-label">{t('home.totalBalance')}</p>
        <p className="balance-value">
          <span className="num">{money(SAMPLE.balance)}</span> <span className="unit">{u}</span>
        </p>
        <div className="balance-split">
          <div className="pill pill-in">
            <span className="pill-icon">
              <ArrowDownIcon />
            </span>
            <span>
              <small>{t('home.income')}</small>
              <b className="num">{money(SAMPLE.income)}</b>
            </span>
          </div>
          <div className="pill pill-out">
            <span className="pill-icon">
              <ArrowUpIcon />
            </span>
            <span>
              <small>{t('home.expense')}</small>
              <b className="num">{money(SAMPLE.expense)}</b>
            </span>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{t('home.recent')}</h2>
          <button type="button" className="link-btn" onClick={onSeeAll}>
            {t('home.seeAll')}
          </button>
        </div>
        <ul className="tx-list">
          {SAMPLE_ROWS.map((r) => (
            <li key={r.title} className="tx-row">
              <span className={'tx-icon tone-' + r.tone}>{r.icon}</span>
              <span className="tx-main">
                <b>{t(r.title)}</b>
                <small>
                  {t(r.cat)} · {t(r.when)}
                </small>
              </span>
              <span className={'tx-amount ' + (r.kind === 'in' ? 'is-in' : 'is-out')}>
                <span className="num">
                  {r.kind === 'in' ? '+' : '−'}
                  {money(r.rials)}
                </span>
                <small>{u}</small>
              </span>
            </li>
          ))}
        </ul>
        <p className="note">{t('home.sampleNote')}</p>
      </section>
    </div>
  );
}
