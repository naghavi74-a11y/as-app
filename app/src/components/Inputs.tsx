import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Clock, Plus, X } from 'lucide-react';
import type { Category, Person, Wallet } from '../lib/db';
import {
  addDaysISO, isoToJalali, jalaliMonthLength, jalaliToISO, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO, weekdayOf,
} from '../lib/jalali';
import { amountInWords, digitsOnly, formatNumber, localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { addCategory, catName, childrenOf, savePerson, walletName } from '../lib/store';
import { CardTail, WalletMark } from './Bank';
import { CatIcon, PICKABLE_ICONS } from './CatIcon';
import { PromptSheet, Sheet, useToast } from './ui';

// ---------------- Amount ----------------
/** Amount typed in the display unit (Toman or Rial), with quick zero buttons and the amount in words. */
export function AmountInput({
  value,
  onChange,
  tone,
  label,
  big = true,
}: {
  value: number;
  onChange: (v: number) => void;
  tone?: 'expense' | 'income' | 'transfer';
  label: string;
  big?: boolean;
}) {
  const { t, lang, unit } = useSettings();
  const shown = value ? formatNumber(value, lang) : '';
  const set = (raw: string) => {
    const d = digitsOnly(raw).slice(0, 15);
    onChange(d ? Number(d) : 0);
  };
  const times = (z: number) => onChange(value ? value * z : z);
  return (
    <div className={'amount' + (big ? ' is-big' : '') + (tone ? ' tone-' + tone : '')}>
      <label className="amount-row">
        <span className="sr-only">{label}</span>
        <input
          data-autofocus={big ? '' : undefined}
          className="amount-input num"
          inputMode="numeric"
          autoComplete="off"
          placeholder={formatNumber(0, lang)}
          value={shown}
          onChange={(e) => set(e.target.value)}
          aria-label={label}
        />
        <span className="amount-unit">{t(unit === 'toman' ? 'unit.toman' : 'unit.rial')}</span>
      </label>
      <div className="amount-tools">
        <button type="button" className="chip" onClick={() => times(1000)}>
          {t('tx.thousand')}
        </button>
        <button type="button" className="chip" onClick={() => times(1_000_000)}>
          {t('tx.million')}
        </button>
        {value > 0 && (
          <button type="button" className="chip is-quiet" onClick={() => onChange(0)}>
            {t('tx.clear')}
          </button>
        )}
      </div>
      <p className="amount-words">{amountInWords(value, unit, lang)}</p>
    </div>
  );
}

// ---------------- Wallet chips ----------------
export function WalletChips({
  wallets,
  value,
  onChange,
  label,
  exclude,
}: {
  wallets: Wallet[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  exclude?: string;
}) {
  const { lang } = useSettings();
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {wallets
        .filter((w) => w.type !== 'digital' && w.id !== exclude)
        .map((w) => (
          <button
            key={w.id}
            type="button"
            role="radio"
            aria-checked={value === w.id}
            className={'chip is-select has-mark' + (value === w.id ? ' is-on' : '')}
            onClick={() => onChange(w.id)}
          >
            <WalletMark w={w} size={26} />
            {walletName(w, lang)}
            <CardTail w={w} />
          </button>
        ))}
    </div>
  );
}

// ---------------- Date ----------------
export function DateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const { t, lang } = useSettings();
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const yesterday = addDaysISO(today, -1);
  const isOther = value !== today && value !== yesterday;
  return (
    <>
      <div className="chips">
        <button type="button" className={'chip is-select' + (value === today ? ' is-on' : '')} onClick={() => onChange(today)}>
          {t('today')}
        </button>
        <button type="button" className={'chip is-select' + (value === yesterday ? ' is-on' : '')} onClick={() => onChange(yesterday)}>
          {t('yesterday')}
        </button>
        <button type="button" className={'chip is-select' + (isOther ? ' is-on' : '')} onClick={() => setOpen(true)}>
          {isOther ? formatJalali(value, lang) : t('pickDate')}
        </button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('tx.date')}>
        <JalaliCalendar
          value={value}
          onPick={(iso) => {
            onChange(iso);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

export function formatJalali(iso: string, lang: 'fa' | 'en', withWeekday = false, withYear = true): string {
  const [y, m, d] = isoToJalali(iso);
  const month = (lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN)[m - 1];
  const parts = [withWeekday ? weekdayOf(iso, lang) : '', formatNumber(d, lang).replace(/٬|,/g, ''), month, withYear ? String(y) : '']
    .filter(Boolean)
    .join(' ');
  return lang === 'fa' ? parts.replace(/\d/g, (c) => '۰۱۲۳۴۵۶۷۸۹'[+c]) : parts;
}

function JalaliCalendar({ value, onPick }: { value: string; onPick: (iso: string) => void }) {
  const { lang, dir } = useSettings();
  const [vy, vm] = isoToJalali(value || todayISO());
  const [y, setY] = useState(vy);
  const [m, setM] = useState(vm);
  const today = todayISO();
  const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const weekHead = lang === 'fa' ? ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] : ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'];

  const cells = useMemo(() => {
    const first = jalaliToISO(y, m, 1);
    const [gy, gm, gd] = first.split('-').map(Number);
    const wd = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay(); // 0 = Sunday
    const lead = (wd + 1) % 7; // weeks start on Saturday in Iran
    const len = jalaliMonthLength(y, m);
    return [...Array(lead).fill(null), ...Array.from({ length: len }, (_, i) => i + 1)] as (number | null)[];
  }, [y, m]);

  const step = (n: number) => {
    let mm = m + n;
    let yy = y;
    if (mm < 1) { mm = 12; yy--; }
    if (mm > 12) { mm = 1; yy++; }
    setM(mm);
    setY(yy);
  };
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const n = (v: number) => formatNumber(v, lang).replace(/٬|,/g, '');

  return (
    <div className="cal">
      <div className="cal-head">
        <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="previous month">
          <Prev size={20} />
        </button>
        <b>
          {months[m - 1]} {n(y)}
        </b>
        <button type="button" className="icon-btn" onClick={() => step(1)} aria-label="next month">
          <Next size={20} />
        </button>
      </div>
      <div className="cal-grid">
        {weekHead.map((w) => (
          <span key={w} className="cal-wd">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={'e' + i} />;
          const iso = jalaliToISO(y, m, d);
          return (
            <button
              key={iso}
              type="button"
              className={'cal-day' + (iso === value ? ' is-on' : '') + (iso === today ? ' is-today' : '')}
              onClick={() => onPick(iso)}
            >
              {n(d)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- Category picker ----------------
export function CategoryField({
  cats,
  kind,
  value,
  onChange,
  path,
}: {
  cats: Category[];
  kind: 'expense' | 'income';
  value?: string;
  onChange: (id: string) => void;
  path: string;
}) {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const icon = cats.find((c) => c.id === value)?.icon;
  return (
    <>
      <button type="button" className={'picker-btn' + (value ? '' : ' is-empty')} onClick={() => setOpen(true)}>
        <span className="cat-icon">
          <CatIcon name={value ? icon : 'Shapes'} />
        </span>
        <span>{value ? path : t('tx.pickCategory')}</span>
      </button>
      <CategoryPicker
        open={open}
        onClose={() => setOpen(false)}
        cats={cats}
        kind={kind}
        onPick={(id) => {
          onChange(id);
          setOpen(false);
        }}
      />
    </>
  );
}

/** Drill-down picker: main categories, then their sub-categories, at any depth. New categories can be added at every level. */
export function CategoryPicker({
  open,
  onClose,
  cats,
  kind,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  cats: Category[];
  kind: 'expense' | 'income';
  onPick: (id: string) => void;
}) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [stack, setStack] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [icon, setIcon] = useState('Tag');
  useEffect(() => {
    if (open) setStack([]);
  }, [open]);

  const parentId = stack.length ? stack[stack.length - 1] : null;
  const parent = cats.find((c) => c.id === parentId);
  const list = childrenOf(cats, parentId, kind);
  const title = parent ? catName(parent, lang) : t('tx.pickCategory');

  const tap = (c: Category) => {
    if (childrenOf(cats, c.id, kind).length) setStack([...stack, c.id]);
    else onPick(c.id);
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title={title} full>
        {parent && (
          <div className="picker-top">
            <button type="button" className="chip" onClick={() => setStack(stack.slice(0, -1))}>
              {t('back')}
            </button>
            <button type="button" className="chip is-select is-on" onClick={() => onPick(parent.id)}>
              <Check size={16} /> {t('cats.this')}
            </button>
          </div>
        )}
        <div className={parent ? 'cat-list' : 'cat-grid'}>
          {list.map((c) => (
            <button key={c.id} type="button" className="cat-tile" onClick={() => tap(c)}>
              <span className="cat-icon">
                <CatIcon name={c.icon} />
              </span>
              <span className="cat-name">{catName(c, lang)}</span>
              {childrenOf(cats, c.id, kind).length > 0 && <span className="cat-more" aria-hidden="true">›</span>}
            </button>
          ))}
          <button type="button" className="cat-tile is-add" onClick={() => setAdding(true)}>
            <span className="cat-icon">
              <Plus size={20} />
            </span>
            <span className="cat-name">{parent ? t('cats.addSub') : t('cats.addMain')}</span>
          </button>
        </div>
      </Sheet>
      <PromptSheet
        open={adding}
        title={parent ? `${t('cats.addSub')} · ${catName(parent, lang)}` : t('cats.addMain')}
        label={t('cats.newName')}
        onClose={() => setAdding(false)}
        extra={!parent ? <IconChooser value={icon} onChange={setIcon} /> : null}
        onSubmit={async (name) => {
          const id = await addCategory(parentId, kind, name, parent ? undefined : icon);
          setAdding(false);
          toast(t('cats.added'));
          onPick(id);
        }}
      />
    </>
  );
}

export function IconChooser({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useSettings();
  return (
    <div className="field">
      <span className="field-label">{t('cats.icon')}</span>
      <div className="icon-grid">
        {PICKABLE_ICONS.map((name) => (
          <button
            key={name}
            type="button"
            className={'icon-choice' + (value === name ? ' is-on' : '')}
            onClick={() => onChange(name)}
            aria-label={name}
            aria-pressed={value === name}
          >
            <CatIcon name={name} />
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------- Time (optional) ----------------
export function TimeField({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const { t } = useSettings();
  if (!value) {
    const now = () => {
      const d = new Date();
      onChange(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    };
    return (
      <div className="chips">
        <button type="button" className="chip" onClick={now}>
          <Clock size={16} /> {t('tx.addTime')}
        </button>
      </div>
    );
  }
  return (
    <div className="time-row">
      <input type="time" className="input time-input" value={value} onChange={(e) => onChange(e.target.value || undefined)} aria-label={t('tx.time')} />
      <button type="button" className="icon-btn" onClick={() => onChange(undefined)} aria-label={t('tx.removeTime')} title={t('tx.removeTime')}>
        <X size={18} />
      </button>
    </div>
  );
}

// ---------------- Person picker (with quick add) ----------------
export function PersonField({ people, value, onChange }: { people: Person[]; value: string; onChange: (id: string) => void }) {
  const { t } = useSettings();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="select-row">
        <select className="input" value={value} onChange={(e) => (e.target.value === '__new' ? setAdding(true) : onChange(e.target.value))} aria-label={t('people.pick')}>
          <option value="">{t('people.pick')}</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          <option value="__new">+ {t('people.add')}</option>
        </select>
      </div>
      <PromptSheet
        open={adding}
        title={t('people.add')}
        label={t('people.name')}
        onClose={() => setAdding(false)}
        onSubmit={async (name) => {
          const id = await savePerson({ name });
          setAdding(false);
          onChange(id);
        }}
      />
    </>
  );
}

/** Native select of money accounts (cash and bank), used in rows where chips would not fit. */
export function WalletSelect({ wallets, value, onChange }: { wallets: Wallet[]; value: string; onChange: (id: string) => void }) {
  const { t, lang } = useSettings();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('cmb.typeWallet')}>
      <option value="">{t('cmb.pick')}</option>
      {wallets
        .filter((w) => w.type !== 'digital')
        .map((w) => {
          const tail = w.cardNumber?.slice(-4) ?? w.cardLast4;
          return (
            <option key={w.id} value={w.id}>
              {walletName(w, lang)}{tail ? ` **${localDigits(tail, lang)}` : ''}
            </option>
          );
        })}
    </select>
  );
}
