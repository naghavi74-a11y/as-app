import type { ReactNode } from 'react';
import { CalendarClock, Tags, Gauge, Gem, ListTree, MessageSquareText, ShieldCheck, Sparkles, Users, Wallet } from 'lucide-react';
import { LoginCard } from '../components/Account';
import { LogoHorizontal } from '../components/Logo';
import { Segmented, useToast } from '../components/ui';
import { PickField } from '../components/PickField';
import { PushSetting, usePush } from '../components/Push';
import type { Lang } from '../lib/i18n';
import { localDigits } from '../lib/money';
import { setReminder } from '../lib/phone';
import { pushOn } from '../lib/push';
import { isAndroidApp } from '../lib/sms-native';
import { useSettings, type Theme, type Unit } from '../lib/settings';

export function More({ onWallets, onCategories, onPeople, onBudgets, onTags, onDue, onSms, onSecurity, onAssets, onGuide }: { onGuide: () => void; onAssets: () => void; onWallets: () => void; onCategories: () => void; onPeople: () => void; onBudgets: () => void; onTags: () => void; onDue: () => void; onSms: () => void; onSecurity: () => void }) {
  const { t, lang, unit, theme, monthStart, evening, set } = useSettings();
  const toast = useToast();
  const push = usePush();
  const n = (v: number) => localDigits(String(v), lang);
  const groups: { title: string; items: { label: string; icon: ReactNode; go: () => void }[] }[] = [
    { title: t('ui.groupMoney'), items: [
      { label: t('wallets.title'), icon: <Wallet size={20} />, go: onWallets },
      { label: t('as.title'), icon: <Gem size={20} />, go: onAssets },
      { label: t('people.title'), icon: <Users size={20} />, go: onPeople },
    ] },
    { title: t('ui.groupPlan'), items: [
      { label: t('due.title'), icon: <CalendarClock size={20} />, go: onDue },
      { label: t('bud.title'), icon: <Gauge size={20} />, go: onBudgets },
      { label: t('tag.title'), icon: <Tags size={20} />, go: onTags },
    ] },
    { title: t('ui.groupPhone'), items: [
      { label: t('cats.title'), icon: <ListTree size={20} />, go: onCategories },
      { label: t('sms.title'), icon: <MessageSquareText size={20} />, go: onSms },
      { label: t('sec.title'), icon: <ShieldCheck size={20} />, go: onSecurity },
    ] },
  ];

  return (
    <div className="screen">
      <h1 className="screen-title">{t('more.title')}</h1>

      <LoginCard />

      {/* Part 7: the tools in three small groups of tiles, so each one is found at a glance. */}
      {groups.map((g) => (
        <section key={g.title} className="more-group" aria-label={g.title}>
          <h2>{g.title}</h2>
          <div className="more-grid">
            {g.items.map((it) => (
              <button key={it.label} type="button" className="more-tile" onClick={it.go}>
                <span className="list-icon">{it.icon}</span>
                {it.label}
              </button>
            ))}
          </div>
        </section>
      ))}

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
        </div>
        {/* The financial month (Shahab, 22 Dec): from the day the salary comes; months, budgets and reports follow it. */}
        <div className="setting">
          <span className="setting-label">{t('more.monthStart')}</span>
          <PickField
            label={t('more.monthStart')}
            placeholder={t('cmb.pick')}
            value={String(monthStart)}
            onChange={(v) => set({ monthStart: Number(v) })}
            options={Array.from({ length: 31 }, (_, i) => ({ id: String(i + 1), name: t('more.monthDay').replace('{d}', n(i + 1)) }))}
          />
        </div>
        <PushSetting push={push} />
        {(isAndroidApp() || pushOn()) && (
          <div className="setting">
            <span className="setting-label">{t('more.evening')}</span>
            <Segmented<'on' | 'off'>
              label={t('more.evening')}
              value={evening ? 'on' : 'off'}
              onChange={async (v) => {
                const ok = await setReminder(v === 'on', lang, t);
                if (!ok) toast({ text: t('ph.refused'), tone: 'warn' });
              }}
              options={[{ value: 'on', label: t('more.on') }, { value: 'off', label: t('more.off') }]}
            />
          </div>
        )}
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
        <LogoHorizontal height={44} />
        <p className="muted">{t('more.version')}</p>
        <button type="button" className="link-btn more-guide" onClick={onGuide}><Sparkles size={16} /> {t('guide.open')}</button>
      </section>
    </div>
  );
}
