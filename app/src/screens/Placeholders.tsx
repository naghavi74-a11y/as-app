import { useSettings } from '../lib/settings';

export function Reports() {
  const { t } = useSettings();
  return (
    <div className="screen">
      <h1 className="screen-title">{t('reports.title')}</h1>
      <div className="empty">
        <svg className="donut-ghost" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--line)" strokeWidth="16" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--mint)" strokeWidth="16" strokeDasharray="110 400" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--red)" strokeWidth="16" strokeDasharray="70 400" strokeDashoffset="-114" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--purple)" strokeWidth="16" strokeDasharray="45 400" strokeDashoffset="-188" transform="rotate(-90 60 60)" />
        </svg>
        <h2>{t('reports.soonTitle')}</h2>
        <p>{t('reports.soonBody')}</p>
      </div>
    </div>
  );
}
