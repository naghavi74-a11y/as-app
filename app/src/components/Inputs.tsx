import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { catColor } from '../lib/cat-color';
import type { Category, Person } from '../lib/db';
import {
  addDaysISO, isoToJalali, jalaliMonthLength, jalaliToISO, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO, weekdayOf,
} from '../lib/jalali';
import { amountInWords, digitsOnly, formatNumber, localDigits, whole } from '../lib/money';
import { findCategories } from '../lib/find-category';
import { useSettings } from '../lib/settings';
import { addCategory, catName, childrenOf, savePerson } from '../lib/store';
import { CatBadge, CatIcon, PICKABLE_ICONS } from './CatIcon';
import { FieldError } from './Form';
import { PickField } from './PickField';
import { SearchBox } from './Picked';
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
        {value ? <CatBadge name={icon} color={catColor(cats, value)} /> : <span className="cat-icon"><CatIcon name="Shapes" /></span>}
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

/**
 * The categories in rows (0.34.0, Shahab): only the main ones at first; one with sub-categories has an arrow, and a tap shows them in rows right
 * under it. A main category itself is the first of those rows. New ones can be added at every level. The search box on top (0.37.0, Shahab)
 * answers with a flat list: main and sub-categories, each picked with one tap.
 */
export function CategoryPicker({ open, onClose, cats, kind, onPick }: { open: boolean; onClose: () => void; cats: Category[]; kind: 'expense' | 'income'; onPick: (id: string) => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [shown, setShown] = useState<string[]>([]);
  /** Where a new one goes: under this one, or (null) among the main ones. */
  const [adding, setAdding] = useState<Category | null | undefined>();
  const [icon, setIcon] = useState('Tag');
  const [q, setQ] = useState('');
  const typed = q.trim();
  const found = useMemo(() => (typed ? findCategories(cats, kind, typed, lang) : []), [cats, kind, typed, lang]);
  useEffect(() => {
    if (open) { setShown([]); setQ(''); }
  }, [open]);
  const add = (parent: Category | null) => { setIcon(parent?.icon ?? 'Tag'); setAdding(parent); };
  // What was just opened is brought into view, its sub-categories too.
  const list = useRef<HTMLUListElement>(null);
  const last = shown[shown.length - 1];
  useEffect(() => {
    if (last) list.current?.querySelector('[data-kids="' + CSS.escape(last) + '"]')?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [last]);

  // Everything that stands in the category settings can be picked here, hidden ones aside (Shahab, 0.28.0).
  const rows = (parent: Category | null) => childrenOf(cats, parent?.id ?? null, kind).map((c) => {
    const kids = childrenOf(cats, c.id, kind).length > 0;
    const isOpen = shown.includes(c.id);
    return (
      <li key={c.id}>
        <button type="button" className="cat-row" aria-expanded={kids ? isOpen : undefined} onClick={() => (kids ? setShown(isOpen ? shown.filter((x) => x !== c.id) : [...shown, c.id]) : onPick(c.id))}>
          <CatBadge name={c.icon} color={catColor(cats, c.id)} small={!!parent} />
          <span className="cat-name">{catName(c, lang)}</span>
          {kids && <ChevronDown size={20} className="cat-arrow" aria-hidden="true" />}
        </button>
        {kids && isOpen && (
          <ul className="cat-rows is-sub" data-kids={c.id} style={{ '--hue': catColor(cats, c.id) } as CSSProperties}>
            <li><button type="button" className="cat-row" onClick={() => onPick(c.id)}><span className="cat-icon is-small is-hue"><Check size={18} aria-hidden="true" /></span><span className="cat-name">{t('cats.this')}</span></button></li>
            {rows(c)}
            <li><button type="button" className="cat-row is-add" onClick={() => add(c)}><span className="cat-icon is-small"><Plus size={18} aria-hidden="true" /></span><span className="cat-name">{t('cats.newSub')}</span></button></li>
          </ul>
        )}
      </li>
    );
  });

  return (
    <>
      <Sheet open={open} onClose={onClose} title={t('tx.pickCategory')} full>
        <div className="search-top"><SearchBox value={q} onChange={setQ} placeholder={t('cats.search')} /></div>
        {typed && !found.length && <p className="muted" role="status">{t('cats.noHit')}</p>}
        <ul className="cat-rows" ref={list}>
          {typed ? found.map(({ cat, above }) => (
            <li key={cat.id}>
              <button type="button" className="cat-row" onClick={() => onPick(cat.id)}>
                <CatBadge name={cat.icon} color={catColor(cats, cat.id)} />
                <span className="cat-name">{catName(cat, lang)}{above.length > 0 && <small>{above.map((c) => catName(c, lang)).join(' › ')}</small>}</span>
              </button>
            </li>
          )) : rows(null)}
          {!found.length && <li><button type="button" className="cat-row is-add" onClick={() => add(null)}><span className="cat-icon"><Plus size={20} aria-hidden="true" /></span><span className="cat-name">{typed ? t('cats.addNamed').replace('{name}', typed) : t('cats.addMain')}</span></button></li>}
        </ul>
      </Sheet>
      <PromptSheet
        open={adding !== undefined}
        title={adding ? `${t('cats.addSub')} · ${catName(adding, lang)}` : t('cats.addMain')}
        label={t('cats.newName')}
        initial={adding ? '' : typed}
        onClose={() => setAdding(undefined)}
        extra={<IconField value={icon} onChange={setIcon} />}
        onSubmit={async (name) => {
          const id = await addCategory(adding?.id ?? null, kind, name, icon);
          setAdding(undefined);
          toast(t('cats.added'));
          onPick(id);
        }}
      />
    </>
  );
}

/** The icon in one row; a tap opens all of them in a window of their own. No scrolling box inside a form: it hid the rows under it (0.37.0). */
export function IconField({ value, onChange, color = 'var(--brand)' }: { value: string; onChange: (v: string) => void; color?: string }) {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span className="field-label">{t('cats.icon')}</span>
      <button type="button" className="picker-btn" aria-haspopup="dialog" aria-label={t('cats.icon')} onClick={() => setOpen(true)}>
        <CatBadge name={value} color={color} small />
        <span className="pick-name">{t('cats.changeIcon')}</span>
        <ChevronDown size={18} className="pick-arrow" aria-hidden="true" />
      </button>
      <IconSheet open={open} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </div>
  );
}

export function IconSheet({ open, value, onPick, onClose }: { open: boolean; value: string; onPick: (v: string) => void; onClose: () => void }) {
  const { t } = useSettings();
  const grid = useRef<HTMLDivElement>(null);
  // The list is long: the chosen icon is in view when it opens.
  useEffect(() => { if (open) grid.current?.querySelector('.is-on')?.scrollIntoView({ block: 'center' }); }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={t('cats.icon')} full>
      <div className="icon-grid" ref={grid}>
        {PICKABLE_ICONS.map((name) => (
          <button key={name} type="button" className={'icon-choice' + (value === name ? ' is-on' : '')} onClick={() => { onPick(name); onClose(); }} aria-label={name} aria-pressed={value === name}>
            <CatIcon name={name} />
          </button>
        ))}
      </div>
    </Sheet>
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
