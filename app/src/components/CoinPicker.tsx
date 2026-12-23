import { useMemo, useState } from 'react';
import { COINS, FIAT, coinName, coinSym } from '../lib/crypto/coins';
import { marketList } from '../lib/prices';
import { useSettings } from '../lib/settings';
import { CoinBadge } from './Bank';
import { FieldError } from './Form';
import { HitList, PickedCard, SearchBox } from './Picked';

/** Search and pick a coin, like a stock (0.18.3). Coins are listed once something is typed (Shahab, 0.18.0).
 *  `coinsOnly`: no cash or gold (those are assets of their own). `price`: today's, for the card of the picked coin. */
export function CoinPicker({ value, onChange, coinsOnly = false, fixed = false, error, price }: { value: string; onChange: (k: string) => void; coinsOnly?: boolean; /** It can't be another coin (an address shows it). */ fixed?: boolean; error?: string; price?: { rials: number; change24?: number } | null }) {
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
  const fits = (o: (typeof options)[number]) => o.sym.toLowerCase().includes(ql) || o.name.toLowerCase().includes(ql) || o.key.includes(ql) || coinName(o.key, lang === 'fa' ? 'en' : 'fa').toLowerCase().includes(ql);
  // What starts with the typed text first ("ETH" before "stETH").
  const rank = (o: (typeof options)[number]) => (o.sym.toLowerCase() === ql ? 0 : o.sym.toLowerCase().startsWith(ql) || o.name.toLowerCase().startsWith(ql) ? 1 : 2);
  const shown = ql ? options.filter(fits).sort((a, b) => rank(a) - rank(b)).slice(0, 30) : [];
  const name = value ? coinName(value, lang) : '';
  const sym = value ? coinSym(value) : '';
  return (
    <div className="field">
      <span className="field-label">{t(coinsOnly ? 'coin.which' : 'dwa.coin')}</span>
      {value ? (
        <PickedCard mark={<CoinBadge coin={value} sym={sym} size={44} />} name={name} sub={name === sym ? undefined : sym} price={price?.rials} change={price?.change24} per={sym} again={t('coin.other')} onAgain={fixed ? undefined : () => { onChange(''); setQ(''); }} />
      ) : (
        <>
          <SearchBox value={q} onChange={setQ} placeholder={t(coinsOnly ? 'coin.search' : 'dwa.coinSearch')} />
          <HitList label={t('dwa.coin')} hits={shown.map((o) => ({ key: o.key, mark: <CoinBadge coin={o.key} sym={o.sym} size={36} />, name: o.name, sub: o.name === o.sym ? undefined : o.sym, pick: () => { onChange(o.key); setQ(''); } }))} />
          <FieldError text={error} />
          {ql && !shown.length && <p className="hint">{t('dwa.noCoin')}</p>}
        </>
      )}
    </div>
  );
}
