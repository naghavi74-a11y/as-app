import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, FileDown, HandCoins, Pencil, Plus, Search, UserRound } from 'lucide-react';
import { ReportScreen } from './ReportCenter';
import { formatJalali } from '../components/Inputs';
import type { PersonSheetState } from '../components/PersonOpSheet';
import { FieldError, need, useForm } from '../components/Form';
import { SumCard } from '../components/SumCard';
import { ActRow, BigAmount, ConfirmPopup, DeleteButton, Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import type { Entry, Person, PersonOp } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { accountTotals, personParts, personShare, statement, type PersonPartKind, type StatementRow } from '../lib/ledger';
import { useLongPress } from '../lib/long-press';
import { digitsOnly, formatNumber, localDigits } from '../lib/money';
import { settleAll, settleRow, type Settlement } from '../lib/settle';
import { useSettings } from '../lib/settings';
import { catName, deletePerson, personUse, savePerson, useCategories, useCheques, useEntries, usePeople, usePlans, useWallets, walletName } from '../lib/store';

type OnRecord = (s: Omit<PersonSheetState, 'open'>) => void;

/** Which side I am on (Shahab, 0.27.0): paid them more = I am the creditor (green), received more = the debtor (red). Words only: the amount stands beside it. */
function SideTag({ balance }: { balance: number }) {
  const { t } = useSettings();
  return <span className={'tag' + (balance > 0 ? ' is-in' : balance < 0 ? ' is-out' : '')}>{t(balance > 0 ? 'people.imCreditor' : balance < 0 ? 'people.imDebtor' : 'people.settled')}</span>;
}

// ---------------- list ----------------
type Side = 'in' | 'out' | 'even';
const sideOf = (balance: number): Side => (balance > 0 ? 'in' : balance < 0 ? 'out' : 'even');

export function PeopleScreen({ onBack, onOpen, onRecord }: { onBack: () => void; onOpen: (id: string) => void; onRecord: OnRecord }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const people = usePeople();
  const entries = useEntries();
  const totals = useMemo(() => accountTotals(entries), [entries]);
  const [q, setQ] = useState('');
  const [side, setSide] = useState<'all' | 'in' | 'out'>('all');
  const [editing, setEditing] = useState<Partial<Person> | null>(null);
  const balanceOf = (p: Person) => totals.get('p:' + p.id) ?? 0;

  /** The last day anything was recorded with each person. */
  const last = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of entries) for (const a of e.accts) if (a.startsWith('p:') && (m.get(a) ?? '') < e.date) m.set(a, e.date);
    return m;
  }, [entries]);

  const total = (s: Side) => people.reduce((n, p) => (sideOf(balanceOf(p)) === s ? n + Math.abs(balanceOf(p)) : n), 0);
  const owed = total('in');
  const owe = total('out');
  const found = people
    .filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Math.abs(balanceOf(b)) - Math.abs(balanceOf(a)));
  const groups = (['in', 'out', 'even'] as const)
    .filter((s) => side === 'all' || side === s)
    .map((s) => ({ s, list: found.filter((p) => sideOf(balanceOf(p)) === s) }))
    .filter((g) => g.list.length > 0);
  const net = owed - owe;

  // A long press on a person settles their account (Shahab, 0.27.0).
  const press = useLongPress<Person>((p) => {
    const s = settleAll(balanceOf(p));
    if (!s) return toast(t('people.settledNow').replace('{name}', p.name));
    onRecord({ personId: p.id, op: s.op, settle: s.amount });
  });

  return (
    <SubScreen
      title={t('people.title')}
      onBack={onBack}
      action={<button type="button" className="btn-primary is-small" onClick={() => setEditing({})}><Plus size={18} /> {t('add')}</button>}
    >
      {people.length === 0 ? (
        <div className="empty">
          <UserRound size={40} className="muted" />
          <p>{t('people.empty')}</p>
          <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={18} /> {t('people.add')}</button>
        </div>
      ) : (
        <>
          <SumCard
            into={{ label: t('people.receivable'), value: owed }}
            out={{ label: t('people.payable'), value: owe }}
            net={t(net > 0 ? 'people.imCreditor' : net < 0 ? 'people.imDebtor' : 'people.settled')}
            signed={false}
          />
          <label className="search">
            <Search size={18} aria-hidden="true" />
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('people.pick')} placeholder={t('people.pick')} />
          </label>
          <Segmented<'all' | 'in' | 'out'>
            label={t('people.title')}
            value={side}
            onChange={setSide}
            tone
            options={[
              { value: 'all', label: t('all') },
              { value: 'in', label: t('people.receivable'), tone: 'income' },
              { value: 'out', label: t('people.payable'), tone: 'expense' },
            ]}
          />
          {groups.length === 0 && <p className="muted center">{t('people.noMatch')}</p>}
          {groups.map(({ s, list }) => (
            <section key={s} className="card day">
              <div className="day-head"><b>{t(s === 'in' ? 'people.receivable' : s === 'out' ? 'people.payable' : 'people.settled')}</b><small>{formatNumber(list.length, lang)}</small></div>
              <ul className="tx-list">
                {list.map((p) => {
                  const text = formatMoney(balanceOf(p), unit, lang);
                  const day = last.get('p:' + p.id);
                  return (
                    <li key={p.id}>
                      <button type="button" className="tx-row person-row" onClick={() => onOpen(p.id)} {...press(p)}>
                        <span className={'avatar is-' + s} aria-hidden="true">{p.name.trim().charAt(0)}</span>
                        <span className="tx-main">
                          <b>{p.name}</b>
                          <small>{[t(`people.${p.role}`), day && formatJalali(day, lang, false, false)].filter(Boolean).join(' · ')}</small>
                        </span>
                        {s !== 'even' && (
                          <span className={'tx-amount person-sum is-' + s} style={{ '--n': text.length } as CSSProperties}>
                            <span className="num">{text}</span>
                            <small>{unitLabel(unit, lang)}</small>
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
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
/** A line of the statement, ready to be shown. */
interface Line extends StatementRow {
  title: string;
  more: string;
  when: string;
  /** I gave (true) or got. */
  paid: boolean;
  /** Usually one amount; two when a purchase and its payment are one line. */
  sums: { value: number; tone: 'in' | 'out' }[];
}

export function PersonDetail({ id, onBack, onRecord, onOpenEntry }: { id: string; onBack: () => void; onRecord: OnRecord; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const people = usePeople(true);
  const entries = useEntries();
  const wallets = useWallets(true);
  const cats = useCategories();
  const [editing, setEditing] = useState<Partial<Person> | null>(null);
  const [report, setReport] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The line that was tapped: edit it, or settle it (Shahab, 0.27.0). */
  const [tapped, setTapped] = useState<Line | null>(null);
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
      return [words[0] ?? t('cmb.title'), words.slice(1).join(' · ')]; // never a line without a title (Shahab, 0.27.0)
    }
    const note = e.note ?? '';
    if (m.form === 'person') {
      const c = m.counter;
      if (c.startsWith('c:')) return [catName(catMap.get(c.slice(2)), lang), [t('op.viaCategory'), note].filter(Boolean).join(' · ')];
      if (c.startsWith('e:')) return [t('rp.part.openingLong'), note];
      return [walletName(walletMap.get(c.slice(2)), lang), note];
    }
    return [note, ''];
  };

  // "Received" or "Paid" (Shahab, 0.27.0), then what it was. The colour is the one of the same entry in Transactions: money out red, money in
  // green; with no money moved (on credit, from before) what I took is red and what I gave is green.
  const lines: Line[] = rows.map((r) => {
    const kinds = personParts(r.entry, id);
    const cash = (k: 'dr' | 'cr') => kinds.find((x) => x[k] > 0)?.kind === 'money';
    const sums: Line['sums'] = [];
    if (r.dr > 0) sums.push({ value: r.dr, tone: cash('dr') ? 'out' : 'in' });
    if (r.cr > 0) sums.push({ value: r.cr, tone: cash('cr') ? 'in' : 'out' });
    const [title, more] = describe(r.entry);
    const what = t(r.dr > 0 && r.cr > 0 ? 'people.paidReceived' : r.dr > 0 ? 'people.paid' : 'people.received');
    return { ...r, title: [what, title].filter(Boolean).join(' · '), more, sums, paid: r.dr > 0, when: `${formatJalali(r.entry.date, lang, false, false)}${r.entry.time ? ' · ' + localDigits(r.entry.time, lang) : ''}` };
  });
  // Only one kind = the balance itself, which already stands on top (Shahab, 0.27.0: the balance once).
  const kinds = (['goods', 'money', 'opening'] as const).filter((k) => parts[k] !== 0);
  const paid = rows.reduce((n, r) => n + r.dr, 0);
  const received = rows.reduce((n, r) => n + r.cr, 0);

  const quick: { op: PersonOp; icon: ReactNode; cls: string }[] = [
    { op: 'pay', icon: <ArrowUpRight size={18} />, cls: 'is-expense' },
    { op: 'receive', icon: <ArrowDownLeft size={18} />, cls: 'is-income' },
  ];
  const all = settleAll(balance);
  const settle = (s: Settlement) => onRecord({ personId: id, op: s.op, settle: s.amount });
  /** What settling will record: "Receive 600,000 Toman". */
  const settleText = (s: Settlement) => `${t(`op.${s.op}`)} ${money(s.amount)} ${unitLabel(unit, lang)}`;
  const ofTapped = tapped ? settleRow(tapped, balance) : undefined;
  const then = (f: () => void) => { setTapped(null); f(); };

  return (
    <SubScreen
      title={p.name}
      onBack={onBack}
      action={<button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label={t('edit')} title={t('edit')}><Pencil size={18} /></button>}
    >
      <section className="card hero">
        <div className="person-top">
          <span className="muted small">{[t(`people.${p.role}`), p.phone && localDigits(p.phone, lang)].filter(Boolean).join(' · ')}</span>
          <SideTag balance={balance} />
        </div>
        <BigAmount value={money(Math.abs(balance))} unit={unitLabel(unit, lang)} tone={balance > 0 ? 'is-in' : balance < 0 ? 'is-out' : ''} />
        {rows.length > 0 && (
          <dl className="part-sum">
            <div><dt>{t('people.paid')}</dt><dd className="num">{money(paid)}</dd></div>
            <div><dt>{t('people.received')}</dt><dd className="num">{money(received)}</dd></div>
          </dl>
        )}
        {kinds.length > 1 && (
          <dl className="part-sum">
            {kinds.map((k) => (
              <div key={k}>
                <dt>{t(`rp.part.${k}Long`)}</dt>
                <dd className={'num ' + (parts[k] > 0 ? 'is-in' : 'is-out')}>{parts[k] < 0 ? '−' : '+'}{money(Math.abs(parts[k]))}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <div className="person-acts">
        <div className="op-grid is-compact">
          {quick.map((q) => (
            <button key={q.op} type="button" className={'op-tile ' + q.cls} onClick={() => onRecord({ personId: id, op: q.op })}>
              <span className="choice-icon">{q.icon}</span>
              <strong>{t(`op.${q.op}`)}</strong>
            </button>
          ))}
        </div>
        {all && (
          <div className="act-list">
            <ActRow icon={<HandCoins size={18} />} label={t('people.settle')} sub={settleText(all)} onClick={() => settle(all)} />
          </div>
        )}
      </div>

      <section className="card">
        <div className="card-head">
          <h2>{t('people.statement')}</h2>
          <button type="button" className="chip" onClick={() => setReport(true)}><FileDown size={16} /> {t('rp.statementBtn')}</button>
        </div>
        {lines.length === 0 ? (
          <p className="muted">{t('people.noRows')}</p>
        ) : (
          <ul className="tx-list">
            {[...lines].reverse().map((r) => (
              <li key={r.entry.id}>
                <button type="button" className="tx-row person-line" aria-haspopup="dialog" onClick={() => setTapped(r)}>
                  <span className={'tx-icon ' + (r.sums[0]?.tone === 'in' ? 'kind-income' : 'kind-expense')} aria-hidden="true">{r.paid ? <ArrowUpRight size={20} /> : <ArrowDownLeft size={20} />}</span>
                  <span className="tx-main">
                    <b>{r.title}</b>
                    <small>{r.when}</small>
                    {r.more && <small>{r.more}</small>}
                  </span>
                  <span className="tx-amount person-sum" style={{ '--n': Math.max(...r.sums.map((x) => money(x.value).length)) } as CSSProperties}>
                    {r.sums.map((x, i) => <span key={i} className={'num is-' + x.tone}>{money(x.value)}</span>)}
                    <small>{t('people.balance')} <span className={'num ' + (r.balance > 0 ? 'is-in' : r.balance < 0 ? 'is-out' : '')}>{money(r.balance)}</span></small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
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
      {tapped && (
        <Sheet open popup onClose={() => setTapped(null)} title={tapped.title}>
          <p className="muted small line-facts">{tapped.when} · <span className="num">{money(tapped.sums[0]?.value ?? 0)}</span> {unitLabel(unit, lang)}</p>
          <div className="act-list">
            <ActRow icon={<Pencil size={18} />} label={t('edit')} onClick={() => then(() => onOpenEntry(tapped.entry))} />
            <ActRow icon={<HandCoins size={18} />} label={t('people.settleRow')} sub={ofTapped ? settleText(ofTapped) : t('people.nothingLeft')} off={!ofTapped} onClick={() => ofTapped && then(() => settle(ofTapped))} />
          </div>
        </Sheet>
      )}
      <PersonForm person={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      {report && <ReportScreen id="person" initial={{ personId: id }} initialPeriod={{ kind: 'all' }} onClose={() => setReport(false)} onOpenEntry={onOpenEntry} />}
    </SubScreen>
  );
}
