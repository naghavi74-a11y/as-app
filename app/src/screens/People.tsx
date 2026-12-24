import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Pencil, Plus, Search, UserRound } from 'lucide-react';
import { FileDown } from 'lucide-react';
import { ReportScreen } from './ReportCenter';
import { formatJalali } from '../components/Inputs';
import type { PersonSheetState } from '../components/PersonOpSheet';
import { FieldError, need, useForm } from '../components/Form';
import { BigAmount, ConfirmPopup, DeleteButton, Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import type { Entry, Person, PersonOp } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { accountTotals, personParts, personShare, statement, type PersonPartKind } from '../lib/ledger';
import { digitsOnly, formatNumber, localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { catName, deletePerson, personUse, savePerson, useCategories, useCheques, useEntries, usePeople, usePlans, useWallets, walletName } from '../lib/store';

function BalanceTag({ value }: { value: number }) {
  const { t, lang, unit } = useSettings();
  if (value === 0) return <span className="tag">{t('people.settled')}</span>;
  return (
    <span className={'tag ' + (value > 0 ? 'is-in' : 'is-out')}>
      {value > 0 ? t('people.receivable') : t('people.payable')}{' '}
      <b className="num">{formatMoney(Math.abs(value), unit, lang)}</b> <small>{unitLabel(unit, lang)}</small>
    </span>
  );
}

// ---------------- list ----------------
export function PeopleScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const people = usePeople();
  const entries = useEntries();
  const totals = useMemo(() => accountTotals(entries), [entries]);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<Person> | null>(null);

  let receivable = 0;
  let payable = 0;
  for (const p of people) {
    const b = totals.get('p:' + p.id) ?? 0;
    if (b > 0) receivable += b;
    else payable -= b;
  }
  const list = people
    .filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Math.abs(totals.get('p:' + b.id) ?? 0) - Math.abs(totals.get('p:' + a.id) ?? 0));
  const money = (r: number) => formatMoney(r, unit, lang);

  return (
    <SubScreen
      title={t('people.title')}
      onBack={onBack}
      action={<button type="button" className="btn-primary is-small" onClick={() => setEditing({})}><Plus size={18} /> {t('add')}</button>}
    >
      <div className="balance-split">
        <div className="stat is-in"><span><small>{t('people.totalReceivable')}</small><b className="num">{money(receivable)}</b></span></div>
        <div className="stat is-out"><span><small>{t('people.totalPayable')}</small><b className="num">{money(payable)}</b></span></div>
      </div>
      {people.length > 0 && (
        <label className="search">
          <Search size={18} aria-hidden="true" />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('people.pick')} placeholder={t('people.pick')} />
        </label>
      )}
      {people.length === 0 ? (
        <div className="empty">
          <UserRound size={40} className="muted" />
          <p>{t('people.empty')}</p>
          <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={18} /> {t('people.add')}</button>
        </div>
      ) : (
        <ul className="card list">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" className="list-row" onClick={() => onOpen(p.id)}>
                <span className="avatar">{p.name.trim().charAt(0)}</span>
                <span className="list-main">
                  <b>{p.name}</b>
                  <small>{t(`people.${p.role}`)}</small>
                </span>
                <BalanceTag value={totals.get('p:' + p.id) ?? 0} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PersonForm person={editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); onOpen(id); }} />
    </SubScreen>
  );
}

function PersonForm({ person, onClose, onSaved }: { person: Partial<Person> | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Person['role']>('other');
  const open = person !== null;
  const key = person?.id ?? 'new';
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (open && lastKey !== key) {
    setLastKey(key);
    setName(person?.name ?? '');
    setPhone(person?.phone ?? '');
    setRole(person?.role ?? 'other');
  }
  if (!open && lastKey !== null) setLastKey(null);

  const form = useForm([key, open], () => [need(!name.trim(), 'name', t('form.needName'))]);
  const save = form.save(async () => {
    const id = await savePerson({ id: person?.id, name: name.trim(), phone: digitsOnly(phone) || undefined, role });
    toast({ text: t('people.saved'), tone: 'ok' });
    onSaved(id);
  });
  return (
    <Sheet open={open} onClose={onClose} title={person?.id ? t('edit') : t('people.add')} form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      <label className="field">
        <span className="field-label">{t('people.name')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <FieldError text={form.err('name')} />
      </label>
      <div className="field">
        <span className="field-label">{t('people.role')}</span>
        <Segmented<Person['role']>
          label={t('people.role')}
          value={role}
          onChange={setRole}
          options={[
            { value: 'customer', label: t('people.customer') },
            { value: 'supplier', label: t('people.supplier') },
            { value: 'lender', label: t('people.lender') },
            { value: 'other', label: t('people.other') },
          ]}
        />
      </div>
      <label className="field">
        <span className="field-label">{t('people.phone')} <small>({t('optional')})</small></span>
        <input className="input num-input" inputMode="tel" value={localDigits(phone, lang)} onChange={(e) => setPhone(digitsOnly(e.target.value).slice(0, 11))} />
      </label>
    </Sheet>
  );
}

// ---------------- statement ----------------
export function PersonDetail({ id, onBack, onRecord, onOpenEntry }: { id: string; onBack: () => void; onRecord: (s: Omit<PersonSheetState, 'open'>) => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const people = usePeople(true);
  const entries = useEntries();
  const wallets = useWallets(true);
  const cats = useCategories();
  const [editing, setEditing] = useState<Partial<Person> | null>(null);
  const [report, setReport] = useState(false);
  const [asking, setAsking] = useState(false);
  const toast = useToast();
  const cheques = useCheques();
  const plans = usePlans();
  const use = useMemo(() => personUse(id, entries, cheques, plans), [id, entries, cheques, plans]);
  const p = people.find((x) => x.id === id);
  const rows = useMemo(() => statement(entries, 'p:' + id), [entries, id]);
  // Goods & services, money and from-before: their sum is the balance (a tester, 20 Dec; Ali: in every report).
  const parts = useMemo(() => {
    const sum: Record<PersonPartKind, number> = { goods: 0, money: 0, opening: 0 };
    for (const r of rows) for (const x of personParts(r.entry, id)) sum[x.kind] += x.dr - x.cr;
    return sum;
  }, [rows, id]);
  if (!p) return null;
  const balance = rows.length ? rows[rows.length - 1].balance : 0;
  const money = (r: number) => formatMoney(r, unit, lang);
  const remove = async (withRecords: boolean) => {
    const undo = await deletePerson(id, withRecords);
    toast({ text: t('people.deleted'), action: { label: t('undo'), run: undo } });
    onBack();
  };
  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const catMap = new Map(cats.map((c) => [c.id, c]));

  /** A line's words: what it was, then its note. Of a combined transaction only this person's part, as in the report they get (0.15.1, Ali). */
  const describe = (e: Entry): [string, string] => {
    const m = e.meta;
    const own = personShare(e, id);
    if (own) {
      const words = [own.cats.map((x) => catName(catMap.get(x), lang)).filter(Boolean).join('، '), ...own.notes, own.cheque ? t('due.addCheque') : ''].filter(Boolean);
      return [words[0] ?? '', words.slice(1).join(' · ')];
    }
    const note = e.note ?? '';
    if (m.form === 'person') {
      const c = m.counter;
      if (c.startsWith('c:')) return [`${catName(catMap.get(c.slice(2)), lang)} · ${t(`op.${m.op}`)}`, note]; // category first
      if (c.startsWith('e:')) return [`${t('rp.part.openingLong')} · ${t(`op.${m.op}`)}`, note];
      return [`${t(`op.${m.op}`)} · ${walletName(walletMap.get(c.slice(2)), lang)}`, note];
    }
    return [note, ''];
  };

  const quick: { op: PersonOp; icon: ReactNode; cls: string }[] = [
    { op: 'pay', icon: <ArrowUpRight size={18} />, cls: 'is-expense' },
    { op: 'receive', icon: <ArrowDownLeft size={18} />, cls: 'is-income' },
  ];

  return (
    <SubScreen
      title={p.name}
      onBack={onBack}
      action={<button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label={t('edit')} title={t('edit')}><Pencil size={18} /></button>}
    >
      <section className="card hero">
        <p className="muted small">{t('people.balance')}</p>
        <BigAmount value={money(Math.abs(balance))} unit={unitLabel(unit, lang)} tone={balance > 0 ? 'is-in' : balance < 0 ? 'is-out' : ''} />
        <BalanceTag value={balance} />
        {(parts.goods !== 0 || parts.opening !== 0) && (
          <dl className="part-sum">
            {(['goods', 'money', 'opening'] as const).filter((k) => k !== 'opening' || parts.opening !== 0).map((k) => (
              <div key={k}>
                <dt>{t(`rp.part.${k}Long`)}</dt>
                <dd className={'num ' + (parts[k] > 0 ? 'is-in' : parts[k] < 0 ? 'is-out' : '')}>{parts[k] < 0 ? '−' : parts[k] > 0 ? '+' : ''}{money(Math.abs(parts[k]))}</dd>
              </div>
            ))}
            <div className="is-total">
              <dt>{t('people.balance')}</dt>
              <dd className={'num ' + (balance > 0 ? 'is-in' : balance < 0 ? 'is-out' : '')}>{balance < 0 ? '−' : balance > 0 ? '+' : ''}{money(Math.abs(balance))}</dd>
            </div>
          </dl>
        )}
      </section>

      <div className="op-grid is-compact">
        {quick.map((q) => (
          <button key={q.op} type="button" className={'op-tile ' + q.cls} onClick={() => onRecord({ personId: id, op: q.op })}>
            <span className="choice-icon">{q.icon}</span>
            <strong>{t(`op.${q.op}`)}</strong>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <h2>{t('people.statement')}</h2>
          <button type="button" className="chip" onClick={() => setReport(true)}><FileDown size={16} /> {t('rp.statementBtn')}</button>
        </div>
        {rows.length === 0 ? (
          <p className="muted">{t('people.noRows')}</p>
        ) : (
          <>
          <ul className="stmt-list stmt-narrow">
            {[...rows].reverse().map((r) => ({ ...r, words: describe(r.entry) })).map((r) => (
              <li key={r.entry.id}>
                <button type="button" className="stmt-row" onClick={() => onOpenEntry(r.entry)}>
                  <span className="list-main">
                    {r.words[0] && <b>{r.words[0]}</b>}
                    <small>{formatJalali(r.entry.date, lang, false, false)}{r.entry.time ? ' · ' + localDigits(r.entry.time, lang) : ''}{r.words[1] && ' · ' + r.words[1]}</small>
                  </span>
                  <span className="stmt-amt">
                    {r.dr > 0 && <span className="tag is-in">{t('people.dr')} <b className="num">{money(r.dr)}</b></span>}
                    {r.cr > 0 && <span className="tag is-out">{t('people.cr')} <b className="num">{money(r.cr)}</b></span>}
                    <small className={'num ' + (r.balance > 0 ? 'is-in' : r.balance < 0 ? 'is-out' : 'muted')}>{t('people.balance')}: {money(Math.abs(r.balance))}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="stmt-wide">
            <table className="stmt">
              <thead>
                <tr>
                  <th>{t('tx.date')}</th>
                  <th>{t('tx.note')}</th>
                  <th className="n">{t('people.dr')}</th>
                  <th className="n">{t('people.cr')}</th>
                  <th className="n">{t('people.balance')}</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => ({ ...r, words: describe(r.entry) })).map((r) => (
                  <tr key={r.entry.id} onClick={() => onOpenEntry(r.entry)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpenEntry(r.entry)}>
                    <td className="nowrap">{formatJalali(r.entry.date, lang, false, false)}</td>
                    <td>{r.words[0]}{r.words[1] && <small className="muted"> · {r.words[1]}</small>}</td>
                    <td className="n num">{r.dr ? money(r.dr) : ''}</td>
                    <td className="n num">{r.cr ? money(r.cr) : ''}</td>
                    <td className={'n num ' + (r.balance > 0 ? 'is-in' : r.balance < 0 ? 'is-out' : '')}>{money(Math.abs(r.balance))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        <p className="hint stmt-wide">{t('people.dr')}: {t('people.receivable')} ↑ · {t('people.cr')}: {t('people.payable')} ↑</p>
      </section>
      <DeleteButton label={t('people.delete')} onClick={() => setAsking(true)} />
      <ConfirmPopup
        open={asking}
        onClose={() => setAsking(false)}
        title={t('deleteAsk').replace('{name}', p.name)}
        text={[use.own.length ? t('people.delText') : '', use.own.length && balance ? t('people.delBalance') : '', use.linked ? t('people.delLinked').replace('{n}', formatNumber(use.linked, lang)) : ''].filter(Boolean).join(' ') || undefined}
        yes={use.own.length
          ? [{ label: t('people.delAll').replace('{n}', formatNumber(use.own.length, lang)), run: () => remove(true) }, { label: t('people.delKeep'), run: () => remove(false) }]
          : [{ label: t('delete'), run: () => remove(false) }]}
      />
      <PersonForm person={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      {report && <ReportScreen id="person" initial={{ personId: id }} initialPeriod={{ kind: 'all' }} onClose={() => setReport(false)} onOpenEntry={onOpenEntry} />}
    </SubScreen>
  );
}
