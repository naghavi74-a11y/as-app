import { useMemo, useState } from 'react';
import { COINS, FIAT, coinName, coinSym } from '../lib/crypto/coins';
import { marketList } from '../lib/prices';
import { useSettings } from '../lib/settings';
import { CoinBadge } from './Bank';
import { FieldError } from './Form';

/** Search and pick a coin. `coinsOnly`: no cash or gold (those are assets of their own), and only the search box: coins
 *  are listed once something is typed (Shahab, 0.18.0). */
export function CoinPicker({ value, onChange, coinsOnly = false, error }: { value: string; onChange: (k: string) => void; coinsOnly?: boolean; error?: string }) {
  const { t, lang } = useSettings();
  const [q, setQ] = useState('');
  const options = useMemo(() => {
    const all: { key: string; sym: string; name: string }[] = [
      ...(coinsOnly ? [] : Object.entries(FIAT)).map(([key, d]) => ({ key, sym: d.sym, name: lang === 'fa' ? d.fa : d.en })),
      ...Object.entries(COINS).filter(([, d]) => !d.peg).map(([key, d]) => ({ key, sym: d.sym, name: lang === 'fa' ? d.fa : d.en })),
    ];
    const known = new Set(all.map((o) => o.key));
    for (const code of [...(marketList()?.nobitex ?? []), ...(marketList()?.bitpin ?? [])]) {
      const key = code.toLowerCase().replace(/^(1k|100k|1m|1b)_/, '');
      if (!known.has(key) && /^[a-z0-9]{2,12}$/.test(key)) {
        known.add(key);
        all.push({ key, sym: key.toUpperCase(), name: key.toUpperCase() });
      }
    }
    return all;
  }, [lang, coinsOnly]);
  const ql = q.trim().toLowerCase();
  const shown = (ql
    ? options.filter((o) => o.sym.toLowerCase().includes(ql) || o.name.toLowerCase().includes(ql) || o.key.includes(ql) || coinName(o.key, lang === 'fa' ? 'en' : 'fa').toLowerCase().includes(ql))
    : coinsOnly ? [] : options
  ).slice(0, 40);
  const current = value ? `${coinName(value, lang)} (${coinSym(value)})` : '';
  return (
    <div className="field">
      <span className="field-label">{t(coinsOnly ? 'coin.which' : 'dwa.coin')}{current ? `: ${current}` : ''}</span>
      <input className="input" type="search" value={q} placeholder={t(coinsOnly ? 'coin.search' : 'dwa.coinSearch')} onChange={(e) => setQ(e.target.value)} />
      {(ql || !coinsOnly) && <div className="coin-pick" role="listbox" aria-label={t('dwa.coin')}>
        {shown.map((o) => (
          <button key={o.key} type="button" role="option" aria-selected={o.key === value} className={'chip is-select' + (o.key === value ? ' is-on' : '')} onClick={() => { onChange(o.key); if (coinsOnly) setQ(''); }}>
            <CoinBadge coin={o.key} sym={o.sym} size={22} /> <span dir="ltr">{o.sym}</span>{o.name !== o.sym ? <small> {o.name}</small> : null}
          </button>
        ))}
        {!shown.length && <p className="hint">{t('dwa.noCoin')}</p>}
      </div>}
      <FieldError text={error} />
    </div>
  );
}
