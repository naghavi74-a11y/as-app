import { useEffect, useRef, type ReactNode } from 'react';
import { useSettings } from '../lib/settings';
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, TransferIcon } from './Icons';

export function AddSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: () => void }) {
  const { t } = useSettings();
  const sheetRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    sheetRef.current?.querySelector<HTMLButtonElement>('.choice')?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && sheetRef.current) {
        const items = sheetRef.current.querySelectorAll<HTMLElement>('button');
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      returnTo.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const choice = (cls: string, icon: ReactNode, label: string, hint: string) => (
    <button type="button" className={'choice ' + cls} onClick={onPick}>
      <span className="choice-icon">{icon}</span>
      <span className="choice-text">
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
    </button>
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id="add-title">{t('add.title')}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')} title={t('close')}>
            <CloseIcon />
          </button>
        </div>
        <div className="choices">
          {choice('is-expense', <ArrowUpIcon />, t('add.expense'), t('add.expenseHint'))}
          {choice('is-income', <ArrowDownIcon />, t('add.income'), t('add.incomeHint'))}
          {choice('is-transfer', <TransferIcon />, t('add.transfer'), t('add.transferHint'))}
        </div>
      </div>
    </div>
  );
}
