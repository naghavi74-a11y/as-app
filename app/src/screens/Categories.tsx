import { useState } from 'react';
import { ChevronDown, Eye, EyeOff, Pencil, Plus } from 'lucide-react';
import { CatIcon } from '../components/CatIcon';
import { IconChooser } from '../components/Inputs';
import { PromptSheet, Segmented, SubScreen, useToast } from '../components/ui';
import type { Category } from '../lib/db';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';
import { addCategory, catName, childrenOf, renameCategory, setCategoryHidden, useCategories } from '../lib/store';

type Dialog = { mode: 'add'; parent: Category | null } | { mode: 'rename'; cat: Category } | null;

export function CategoriesScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const cats = useCategories();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [icon, setIcon] = useState('Tag');

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  const hide = async (c: Category) => {
    await setCategoryHidden(c.id, !c.archived);
    if (!c.archived) toast({ text: t('cats.hiddenToast'), action: { label: t('undo'), run: () => setCategoryHidden(c.id, false) } });
  };

  const renderLevel = (parentId: string | null, depth: number) => {
    const list = childrenOf(cats, parentId, kind, showHidden);
    return (
      <ul className={'tree' + (depth ? ' is-nested' : '')}>
        {list.map((c) => {
          const kids = childrenOf(cats, c.id, kind, showHidden);
          const isOpen = open.has(c.id);
          return (
            <li key={c.id} className={c.archived ? 'is-hidden' : ''}>
              <div className="tree-row">
                <button type="button" className="tree-main" onClick={() => kids.length && toggle(c.id)} aria-expanded={kids.length ? isOpen : undefined}>
                  <span className="cat-icon is-small"><CatIcon name={c.icon} size={18} /></span>
                  <span className="tree-name">
                    {catName(c, lang)}
                    {c.archived && <small> · {t('cats.hidden')}</small>}
                  </span>
                  {kids.length > 0 && (
                    <span className="tree-count">
                      {formatNumber(kids.length, lang)}
                      <ChevronDown size={16} className={isOpen ? 'rot' : ''} />
                    </span>
                  )}
                </button>
                <button type="button" className="icon-btn is-quiet" onClick={() => setDialog({ mode: 'add', parent: c })} aria-label={t('cats.addSub')} title={t('cats.addSub')}><Plus size={16} /></button>
                <button type="button" className="icon-btn is-quiet" onClick={() => setDialog({ mode: 'rename', cat: c })} aria-label={t('rename')} title={t('rename')}><Pencil size={16} /></button>
                <button type="button" className="icon-btn is-quiet" onClick={() => hide(c)} aria-label={c.archived ? t('unhide') : t('hide')} title={c.archived ? t('unhide') : t('hide')}>
                  {c.archived ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
              {kids.length > 0 && isOpen && renderLevel(c.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <SubScreen
      title={t('cats.title')}
      onBack={onBack}
      action={
        <button type="button" className="btn-primary is-small" onClick={() => { setIcon('Tag'); setDialog({ mode: 'add', parent: null }); }}>
          <Plus size={18} /> {t('add')}
        </button>
      }
    >
      <Segmented<'expense' | 'income'>
        label={t('cats.title')}
        value={kind}
        onChange={setKind}
        tone
        options={[
          { value: 'expense', label: t('kind.expense'), tone: 'expense' },
          { value: 'income', label: t('kind.income'), tone: 'income' },
        ]}
      />
      <section className="card">{renderLevel(null, 0)}</section>
      <label className="check">
        <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
        {t('cats.showHidden')}
      </label>

      <PromptSheet
        open={dialog?.mode === 'add'}
        title={dialog?.mode === 'add' ? (dialog.parent ? `${t('cats.addSub')} · ${catName(dialog.parent, lang)}` : t('cats.addMain')) : ''}
        label={t('cats.newName')}
        onClose={() => setDialog(null)}
        extra={dialog?.mode === 'add' && !dialog.parent ? <IconChooser value={icon} onChange={setIcon} /> : null}
        onSubmit={async (name) => {
          if (dialog?.mode !== 'add') return;
          await addCategory(dialog.parent?.id ?? null, kind, name, dialog.parent ? undefined : icon);
          if (dialog.parent) setOpen(new Set(open).add(dialog.parent.id));
          setDialog(null);
          toast(t('cats.added'));
        }}
      />
      <PromptSheet
        open={dialog?.mode === 'rename'}
        title={t('rename')}
        label={t('cats.newName')}
        initial={dialog?.mode === 'rename' ? catName(dialog.cat, lang) : ''}
        onClose={() => setDialog(null)}
        onSubmit={async (name) => {
          if (dialog?.mode === 'rename') await renameCategory(dialog.cat.id, name);
          setDialog(null);
        }}
      />
    </SubScreen>
  );
}
