import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Category, Person } from '../lib/db';
import {
  addDaysISO, isoToJalali, jalaliMonthLength, jalaliToISO, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO, weekdayOf,
} from '../lib/jalali';
import { amountInWords, digitsOnly, formatNumber, localDigits, whole } from '../lib/money';
import { useSettings } from '../lib/settings';
import { addCategory, catName, childrenOf, savePerson } from '../lib/store';
import { notPickable } from '../data/categories';
import { CatIcon, PICKABLE_ICONS } from './CatIcon';
import { FieldError } from './Form';
import { PickField } from './PickField';
import { PromptSheet, Sheet, useToast } from './ui';

// ---------------- Amount ----------------
/**
 * "000" inside every box an amount is typed into (0.19.0, Shahab): adds three zeros to the number as it is shown. Always on
 * the side across from the number. The keyboard stays as it is: a tap here never takes the focus away from the box.
 */
export function ZerosButton({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t, lang } = useSettings();
  const next = (value < 1 ? value : whole(value)) * 1000;
  return (
    <button type="button" className="zeros num" aria-label={t('tx.zeros')} title={t('tx.zeros')} disabled={!value || next >= 1e15} onPointerDown={(e) => e.preventDefault()} onClick={() => onChange(next)}>
      {localDigits('000', lang)}
    </button>
  );
}

/** Amount typed in the display unit (Toman or Rial), with "000" and the amount in words. */
export function AmountInput({
  value,
  onChange,
  tone,
  label,
  big = true,
  error,
}: {
  value: number;
  onChange: (v: number) => void;
  tone?: 'expense' | 'income' | 'transfer';
  label: string;
  big?: boolean;
  error?: string;
}) {
  const { t, lang, unit } = useSettings();
  // Only whole numbers are shown and typed (0.19.0). An amount with rials under a Toman keeps them until it is changed here.
  const shown = value ? formatNumber(whole(value), lang) : '';
  const set = (raw: string) => onChange(Number(digitsOnly(raw.split(/[.٫]/)[0]).slice(0, 15)) || 0);
  return (
    <div className={'amount' + (big ? ' is-big' : '') + (tone ? ' tone-' + tone : '')}>
      <div className="amount-row" style={{ '--n': Math.max(shown.length, 1) } as CSSProperties}>
        <label className="amount-box">
          <span className="sr-only">{label}</span>
          <input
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
        <ZerosButton value={value} onChange={onChange} />
      </div>
      <FieldError text={error} />
      <p className="amount-words">{amountInWords(value, unit, lang)}</p>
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

export function JalaliCalendar({ value, onPick }: { value: string; onPick: (iso: string) => void }) {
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
  // Investment is its own section (0.10.2, Ali): its categories are never picked by hand.
  const pickable = cats.filter((c) => !notPickable(c.id));
  const list = childrenOf(pickable, parentId, kind);
  const title = parent ? catName(parent, lang) : t('tx.pickCategory');

  const tap = (c: Category) => {
    if (childrenOf(pickable, c.id, kind).length) setStack([...stack, c.id]);
    else onPick(c.id);
  };

  return (
    <>
      {/* Back goes up one level first (0.14.1), then closes the list. */}
      <Sheet open={open} onClose={() => (stack.length ? setStack(stack.slice(0, -1)) : onClose())} title={title} full>
        {parent && (
          <div className="picker-top">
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
              {childrenOf(pickable, c.id, kind).length > 0 && <span className="cat-more" aria-hidden="true">›</span>}
            </button>
          ))}
          <button type="button" className="cat-tile is-add" onClick={() => { setIcon(parent?.icon ?? 'Tag'); setAdding(true); }}>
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
        extra={<IconChooser value={icon} onChange={setIcon} />}
        onSubmit={async (name) => {
          const id = await addCategory(parentId, kind, name, icon);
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
  const grid = useRef<HTMLDivElement>(null);
  // The list is long: show the chosen icon when the chooser opens.
  useEffect(() => {
    const on = grid.current?.querySelector<HTMLElement>('.icon-choice.is-on');
    if (on && grid.current) grid.current.scrollTop = on.offsetTop - grid.current.offsetTop - 60;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="field">
      <span className="field-label">{t('cats.icon')}</span>
      <div className="icon-grid" ref={grid}>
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

// ---------------- Person picker (with quick add) ----------------
export function PersonField({ people, value, onChange }: { people: Person[]; value: string; onChange: (id: string) => void }) {
  const { t } = useSettings();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PickField
        label={t('people.pick')}
        placeholder={t('people.pick')}
        value={value}
        onChange={onChange}
        options={people.map((p) => ({ id: p.id, name: p.name, mark: <span className="pick-face" aria-hidden="true">{p.name.trim().slice(0, 1)}</span> }))}
        action={{ label: t('people.add'), icon: <Plus size={18} aria-hidden="true" />, run: () => setAdding(true) }}
      />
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
