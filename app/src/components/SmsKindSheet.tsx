/**
 * "What was this?" (0.13.0, Ali 22 Dec): the first step for every bank SMS, pasted or read by the phone. The user picks
 * the kind (expense / income, transfer, a person, an asset, combined) and that form opens, filled in from the SMS.
 * What the SMS may already be (typed by hand, a cheque, an instalment, a repeating payment) is offered on top, so nothing counts twice.
 */
import { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Landmark, MessageSquareText, Repeat2, ScrollText, Trash2 } from 'lucide-react';
import type { Entry, SmsPart } from '../lib/db';
import { billName, instalmentLabel } from '../lib/due-text';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { acceptMatch, flipSms, fromSms, kindOf, smsCore, smsKinds, smsMatches, type SmsKind, type SmsMatch } from '../lib/sms-kind';
import { deleteEntry, restoreEntry, useCategories, usePeople, useWallets, walletName } from '../lib/store';
import { WalletMark } from './Bank';
import { formatJalali } from './Inputs';
import { ADD_KINDS, KindPicker, type AddKind } from './KindPicker';
import { TxRow, type Lookups } from './TxRow';
import { Sheet, useToast } from './ui';

/** The SMS an entry came from, folded, for the top of any form. `parts`: the several SMS of a combined transaction (0.21.0). */
export function SmsSource({ entry, parts }: { entry?: Entry; parts?: SmsPart[] }) {
  const { t, lang } = useSettings();
  const texts = parts ? parts.flatMap((p) => p.text ?? []) : fromSms(entry) && entry!.src!.text ? [entry!.src!.text] : [];
  if (!texts.length) return null;
  return (
    <details className="sms-source">
      <summary><MessageSquareText size={16} /> {t('sms.fromSms')}{texts.length > 1 ? ` (${localDigits(String(texts.length), lang)})` : ''}{entry?.src?.act === 'todo' ? ` · ${t('sms.needDetails')}` : ''}</summary>
      {texts.map((x, i) => <pre key={i} dir="rtl">{x}</pre>)}
    </details>
  );
}

/** In a form opened from an SMS: the kinds it can be, to change one's mind. Nothing for other entries. */
export function SmsKindRow({ entry, value, onKind }: { entry?: Entry; /** The form shown, when the entry can't tell (an SMS about to become a buy or sale). */ value?: SmsKind; onKind: (id: string, k: SmsKind) => void }) {
  const core = entry ? smsCore(entry) : undefined;
  if (!entry || !core) return null;
  return <KindPicker value={value ?? kindOf(entry)} only={smsKinds(core.dir)} onPick={(k) => onKind(entry.id, k)} />;
}

export function SmsKindSheet({ entry, onClose, onPick, onFlipped }: { entry?: Entry; onClose: () => void; onPick: (e: Entry, k: AddKind) => void; onFlipped: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets(true);
  const cats = useCategories();
  const people = usePeople(true);
  const [matches, setMatches] = useState<SmsMatch[]>([]);
  useEffect(() => {
    setMatches([]);
    let stop = false;
    if (entry) smsMatches(entry).then((m) => !stop && setMatches(m));
    return () => {
      stop = true;
    };
  }, [entry]);

  const core = entry ? smsCore(entry) : undefined;
  if (!entry || !core) return null;
  const w = wallets.find((x) => x.id === core.walletId);
  const look: Lookups = { cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((x) => [x.id, x])), people: new Map(people.map((p) => [p.id, p])) };
  const u = unitLabel(unit, lang);

  const accept = async (m: SmsMatch) => {
    await acceptMatch(entry, m, m.kind === 'cheque' ? t('sms.ask.chequeNote') : m.kind === 'plan' ? instalmentLabel(m.row.n, m.plan.rows.length, t, lang) : '', (row, plan) => instalmentLabel(row.n, plan.rows.length, t, lang));
    toast(t('sms.ask.linked'));
    onClose();
  };
  const flip = async () => {
    const next = await flipSms(entry);
    if (next) onFlipped(next);
  };
  const remove = async () => {
    const old = await deleteEntry(entry.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  return (
    <Sheet open onClose={onClose} title={t('sms.ask.title')} full>
      <section className="sms-ask">
        <p className={'sms-ask-amount ' + (core.dir === 'out' ? 'is-out' : 'is-in')}>
          <bdi className="num" dir="ltr">{core.dir === 'out' ? '−' : '+'}{formatMoney(core.amount, unit, lang)}</bdi> <small>{u}</small>
        </p>
        <p className="sms-ask-line">
          {w && <><WalletMark w={w} size={22} /> <b>{walletName(w, lang)}</b> · </>}
          {formatJalali(entry.date, lang)}{entry.time ? ` · ${localDigits(entry.time, lang)}` : ''}
          {core.fee ? ` · ${t('tx.fee')} ${formatMoney(core.fee, unit, lang)}` : ''}
        </p>
        {entry.note && <p className="muted small">{entry.note}</p>}
      </section>
      <SmsSource entry={{ ...entry, src: { ...entry.src!, act: undefined } }} />

      {matches.length > 0 && (
        <section className="card sms-ask-match">
          <h3>{t('sms.ask.maybe')}</h3>
          <ul className="list">
            {matches.map((m, i) => (
              <li key={i}>
                {m.kind === 'entry' ? (
                  <ul className="tx-list"><TxRow entry={m.entry} look={look} onOpen={() => accept(m)} showDate /></ul>
                ) : (
                  <p className="sms-ask-due">
                    {m.kind === 'cheque' ? <ScrollText size={18} /> : m.kind === 'plan' || m.kind === 'bill' ? <Landmark size={18} /> : <Repeat2 size={18} />}
                    <span>
                      <b>{m.kind === 'cheque' ? `${t(m.cheque.dir === 'out' ? 'sms.ask.chequeOut' : 'sms.ask.chequeIn')}${m.cheque.personId ? ` · ${look.people.get(m.cheque.personId)?.name ?? ''}` : ''}` : m.kind === 'bill' ? billName(m.parts[0].plan, { t, lang, people: look.people }, m.parts.length) : m.kind === 'plan' ? `${m.plan.name} · ${instalmentLabel(m.row.n, m.plan.rows.length, t, lang)}` : `${t('sms.ask.recurring')}${m.item.note ? ` · ${m.item.note}` : ''}`}</b>
                      <small className="muted">{t('sms.ask.due')} {formatJalali(m.kind === 'cheque' ? m.cheque.due : m.kind === 'plan' ? m.row.due : m.kind === 'bill' ? m.parts[0].row.due : m.item.next, lang)}</small>
                    </span>
                  </p>
                )}
                <button type="button" className="chip" onClick={() => accept(m)}><CheckCircle2 size={16} /> {t('sms.ask.same')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="choices" role="group" aria-label={t('sms.ask.title')}>
        {smsKinds(core.dir).map((k) => (
          <button key={k} type="button" className={`choice sms-kind is-${k}`} onClick={() => onPick(entry, k)}>
            <span className="choice-icon">{ADD_KINDS.find((x) => x.k === k)!.icon}</span>
            <span className="choice-text"><strong>{t(`sms.ask.${core.dir}.${k}` as Key)}</strong></span>
          </button>
        ))}
      </div>

      <div className="sms-ask-more">
        <button type="button" className="link-btn" onClick={flip}><ArrowLeftRight size={16} /> {t(core.dir === 'out' ? 'sms.ask.wasIn' : 'sms.ask.wasOut')}</button>
        <button type="button" className="link-btn is-danger" onClick={remove}><Trash2 size={16} /> {t('sms.ask.delete')}</button>
      </div>
    </Sheet>
  );
}
