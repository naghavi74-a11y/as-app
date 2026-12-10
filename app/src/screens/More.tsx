import { formatMoney, unitLabel } from '../lib/format';
import { useSettings, type Theme, type Unit } from '../lib/settings';
import type { Lang } from '../lib/i18n';

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'is-on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function More() {
  const { t, lang, unit, theme, set } = useSettings();

  return (
    <div className="screen">
      <h1 className="screen-title">{t('more.title')}</h1>

      <section className="card settings">
        <h2>{t('more.settings')}</h2>

        <div className="setting">
          <span className="setting-label">{t('more.language')}</span>
          <Segmented<Lang>
            label={t('more.language')}
            value={lang}
            onChange={(v) => set({ lang: v })}
            options={[
              { value: 'fa', label: 'فارسی' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>

        <div className="setting">
          <span className="setting-label">{t('more.unit')}</span>
          <Segmented<Unit>
            label={t('more.unit')}
            value={unit}
            onChange={(v) => set({ unit: v })}
            options={[
              { value: 'toman', label: t('unit.toman') },
              { value: 'rial', label: t('unit.rial') },
            ]}
          />
          <p className="setting-hint">
            {t('more.unitHint')} {t('more.preview')}:{' '}
            <b>
              <span className="num">{formatMoney(1_250_000, unit, lang)}</span> {unitLabel(unit, lang)}
            </b>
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
