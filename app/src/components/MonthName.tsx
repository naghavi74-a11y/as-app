import { finMonthRange, finYearRange, getMonthStart, JALALI_MONTHS_EN, JALALI_MONTHS_FA } from '../lib/jalali';
import { jalaliText } from '../lib/report/doc';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';

/** A month (or, without `m`, a year) by name; when the financial month starts on another day, its dates too (0.13.1). */
export function MonthName({ y, m }: { y: number; m?: number }) {
  const { lang } = useSettings();
  const year = localDigits(String(y), lang);
  const [from, to] = m ? finMonthRange(y, m) : finYearRange(y);
  return (
    <span className="month-name">
      <b>{m ? `${(lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN)[m - 1]} ${year}` : year}</b>
      {getMonthStart() > 1 && <small className="muted">{jalaliText(from, lang)} – {jalaliText(to, lang)}</small>}
    </span>
  );
}
