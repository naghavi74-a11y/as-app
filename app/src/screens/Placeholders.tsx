import { Mascot } from '../components/Mascot';
import { PlusIcon } from '../components/Icons';
import { useSettings } from '../lib/settings';

export function Transactions({ onAdd }: { onAdd: () => void }) {
  const { t } = useSettings();
  return (
    <div className="screen">
      <h1 className="screen-title">{t('tx.title')}</h1>
      <div className="empty">
        <Mascot size={120} mood="hopeful" />
        <h2>{t('tx.emptyTitle')}</h2>
        <p>{t('tx.emptyBody')}</p>
        <button type="button" className="btn-primary" onClick={onAdd}>
          <PlusIcon size={20} />
          {t('tx.emptyCta')}
        </button>
      </div>
    </div>
  );
}

export function Reports() {
  const { t } = useSettings();
  return (
    <div className="screen">
      <h1 className="screen-title">{t('reports.title')}</h1>
      <div className="empty">
        <svg className="donut-ghost" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--line)" strokeWidth="18" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--mint)" strokeWidth="18" strokeDasharray="110 400" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--purple)" strokeWidth="18" strokeDasharray="70 400" strokeDashoffset="-114" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="44" fill="none" stroke="var(--sun)" strokeWidth="18" strokeDasharray="45 400" strokeDashoffset="-188" transform="rotate(-90 60 60)" />
        </svg>
        <h2>{t('reports.soonTitle')}</h2>
        <p>{t('reports.soonBody')}</p>
      </div>
    </div>
  );
}
