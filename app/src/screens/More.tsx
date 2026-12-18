import { CalendarClock, ChevronLeft, ChevronRight, FolderKanban, Gauge, Gem, ListTree, MessageSquareText, ShieldCheck, Users, Wallet } from 'lucide-react';
import { Segmented } from '../components/ui';
import { formatMoney, unitLabel } from '../lib/format';
import type { Lang } from '../lib/i18n';
import { useSettings, type Theme, type Unit } from '../lib/settings';

export function More({ onWallets, onCategories, onPeople, onBudgets, onTags, onDue, onSms, onSecurity, onAssets }: { onAssets: () => void; onWallets: () => void; onCategories: () => void; onPeople: () => void; onBudgets: () => void; onTags: () => void; onDue: () => void; onSms: () => void; onSecurity: () => void }) {
  const { t, lang, unit, theme, set, dir } = useSettings();
  const Go = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <div className="screen">
      <h1 className="screen-title">{t('more.title')}</h1>

      <section className="card list">
        <h2 className="list-title">{t('more.manage')}</h2>
        <button type="button" className="list-row" onClick={onWallets}>
          <span className="list-icon"><Wallet size={20} /></span>
          <span className="list-main"><b>{t('wallets.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onAssets}>
          <span className="list-icon"><Gem size={20} /></span>
          <span className="list-main"><b>{t('as.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onPeople}>
          <span className="list-icon"><Users size={20} /></span>
          <span className="list-main"><b>{t('people.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onDue}>
          <span className="list-icon"><CalendarClock size={20} /></span>
          <span className="list-main"><b>{t('due.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onSecurity}>
          <span className="list-icon"><ShieldCheck size={20} /></span>
          <span className="list-main"><b>{t('sec.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onSms}>
          <span className="list-icon"><MessageSquareText size={20} /></span>
          <span className="list-main"><b>{t('sms.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onTags}>
          <span className="list-icon"><FolderKanban size={20} /></span>
          <span className="list-main"><b>{t('tag.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onBudgets}>
          <span className="list-icon"><Gauge size={20} /></span>
          <span className="list-main"><b>{t('bud.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
        <button type="button" className="list-row" onClick={onCategories}>
          <span className="list-icon"><ListTree size={20} /></span>
          <span className="list-main"><b>{t('cats.title')}</b></span>
          <Go size={18} className="muted" />
        </button>
      </section>

      <section className="card settings">
        <h2>{t('more.settings')}</h2>
        <div className="setting">
          <span className="setting-label">{t('more.language')}</span>
          <Segmented<Lang>
            label={t('more.language')}
            value={lang}
            onChange={(v) => set({ lang: v })}
            options={[{ value: 'fa', label: 'فارسی' }, { value: 'en', label: 'English' }]}
          />
        </div>
        <div className="setting">
          <span className="setting-label">{t('more.unit')}</span>
          <Segmented<Unit>
            label={t('more.unit')}
            value={unit}
            onChange={(v) => set({ unit: v })}
            options={[{ value: 'toman', label: t('unit.toman') }, { value: 'rial', label: t('unit.rial') }]}
          />
          <p className="setting-hint">
            {t('more.unitHint')} {t('more.preview')}:{' '}
            <b><span className="num">{formatMoney(1_250_000, unit, lang)}</span> {unitLabel(unit, lang)}</b>
          </p>
        </div>
        <div className="setting">
          <span className="setting-label">{t('more.theme')}</span>
          <Segmented<Theme>
            label={t('more.theme')}
            value={theme}
            onChange={(v) => set({ theme: v })}
            options={[
              { value: 'auto', label: t('more.themeAuto') },
              { value: 'light', label: t('more.themeLight') },
              { value: 'dark', label: t('more.themeDark') },
            ]}
          />
        </div>
      </section>

      <section className="card">
        <h2>{t('more.about')}</h2>
        <p className="muted">{t('more.version')}</p>
      </section>
    </div>
  );
}
