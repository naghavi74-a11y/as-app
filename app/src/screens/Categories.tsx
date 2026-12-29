import { useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { CatBadge } from '../components/CatIcon';
import { IconChooser } from '../components/Inputs';
import { ActRow, ConfirmPopup, PromptSheet, Segmented, SubScreen, useToast } from '../components/ui';
import { isAppCategory, TRANSFER_FEE_CATEGORY } from '../data/categories';
import { catColor } from '../lib/cat-color';
import type { Category } from '../lib/db';
import { formatNumber } from '../lib/money';
import { useKept } from '../lib/back';
import { useSettings } from '../lib/settings';
import { addCategory, catName, childrenOf, deleteCategory, orderCategories, renameCategory, restoreCategories, setCategoryHidden, setCategoryIcon, subtreeIds, useCategories, useUsedCategoryIds } from '../lib/store';

/** A category being dragged: its level's ids as shown, where it started and where it would land. */
interface Drag { id: string; ids: string[]; from: number; to: number; dy: number; heights: number[] }

type Dialog = { mode: 'add'; parent: Category | null } | { mode: 'edit'; cat: Category } | null;

export function CategoriesScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const cats = useCategories();
  const [kind, setKind] = useKept<'expense' | 'income'>('cat.kind', 'expense');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [icon, setIcon] = useState('Tag');
  /** The category the user is asked about before it is deleted. */
  const [ask, setAsk] = useState<Category | null>(null);
  const askSubs = ask ? subtreeIds(cats, ask.id).length - 1 : 0;
  const used = useUsedCategoryIds();
  /** Why a category can't be deleted (it, or a sub-category, has entries; or the app needs it), or null. */
  const blockReason = (c: Category) => {
    const ids = subtreeIds(cats, c.id);
    if (ids.some((id) => id === TRANSFER_FEE_CATEGORY || isAppCategory(id))) return t('cats.cantDeleteSystem');
    if (ids.some((id) => used.has(id))) return t('cats.cantDeleteUsed');
    return null;
  };
  const remove = async (c: Category) => {
    const subs = subtreeIds(cats, c.id).length - 1;
    const removed = await deleteCategory(c.id);
    setDialog(null);
    toast({
      text: subs ? t('cats.deletedWithSubs').replace('{n}', formatNumber(subs, lang)) : t('cats.deleted'),
      action: { label: t('undo'), run: () => restoreCategories(removed) },
    });
  };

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

  const [drag, setDrag] = useState<Drag | null>(null);
  const live = useRef<Drag | null>(null);
  const setLive = (d: Drag | null) => { live.current = d; setDrag(d); };
  /** Drag by the handle: the row follows the finger, the others make room, the page scrolls near its edges. */
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, c: Category, list: Category[]) => {
    if (e.button) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const rows = [...handle.closest('ul')!.children] as HTMLElement[];
    const from = list.findIndex((x) => x.id === c.id);
    const startY = e.clientY + window.scrollY;
    let y = e.clientY;
    let raf = 0;
    const update = () => {
      const d = live.current!;
      const dy = y + window.scrollY - startY;
      // It lands past every neighbour whose middle it has crossed.
      let to = from;
      let edge = 0;
      if (dy > 0) while (to < d.ids.length - 1 && dy > edge + d.heights[to + 1] / 2) edge += d.heights[++to];
      else while (to > 0 && -dy > edge + d.heights[to - 1] / 2) edge += d.heights[--to];
      if (to !== d.to || dy !== d.dy) setLive({ ...d, to, dy });
    };
    const scroll = () => {
      const by = y < 110 ? -8 : y > window.innerHeight - 130 ? 8 : 0;
      if (by) { window.scrollBy(0, by); update(); }
      raf = requestAnimationFrame(scroll);
    };
    const move = (ev: PointerEvent) => { y = ev.clientY; update(); };
    const end = async (ev: PointerEvent) => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      const d = live.current!;
      if (ev.type === 'pointerup' && d.to !== d.from) await orderCategories(moved(d.ids, d.from, d.to));
      setLive(null);
    };
    setLive({ id: c.id, ids: list.map((x) => x.id), from, to: from, dy: 0, heights: rows.map((r) => r.getBoundingClientRect().height) });
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    raf = requestAnimationFrame(scroll);
  };
  const moved = (ids: string[], from: number, to: number) => {
    const next = ids.filter((_, i) => i !== from);
    next.splice(to, 0, ids[from]);
    return next;
  };
  const shift = (i: number, id: string) => {
    if (!drag || !drag.ids.includes(id)) return undefined;
    if (id === drag.id) return { transform: `translateY(${drag.dy}px)` };
    const h = drag.heights[drag.from];
    return { transform: `translateY(${i > drag.from && i <= drag.to ? -h : i < drag.from && i >= drag.to ? h : 0}px)` };
  };

  const renderLevel = (parentId: string | null, depth: number) => {
    const list = childrenOf(cats, parentId, kind, showHidden);
    return (
      <ul className={'tree' + (depth ? ' is-nested' : '')}>
        {list.map((c, i) => {
          const kids = childrenOf(cats, c.id, kind, showHidden);
          const isOpen = open.has(c.id);
          return (
            <li key={c.id} className={(c.archived ? 'is-hidden' : '') + (drag?.ids.includes(c.id) ? (drag.id === c.id ? ' is-dragged' : ' is-moving') : '')} style={shift(i, c.id)}>
              <div className="tree-row">
                {list.length > 1 && (
                  <button
                    type="button" className="icon-btn is-quiet tree-grip" aria-label={`${t('cats.move')}: ${catName(c, lang)}`} title={t('cats.move')} onPointerDown={(e) => startDrag(e, c, list)}
                    onKeyDown={(e) => {
                      const to = i + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
                      if (to === i) return;
                      e.preventDefault();
                      if (to >= 0 && to < list.length) orderCategories(moved(list.map((x) => x.id), i, to));
                    }}
                  ><GripVertical size={18} /></button>
                )}
                <button type="button" className="tree-main" onClick={() => kids.length && toggle(c.id)} aria-expanded={kids.length ? isOpen : undefined}>
                  <CatBadge name={c.icon} color={catColor(cats, c.id)} small />
                  <span className="tree-name">
                    {catName(c, lang)}
                    {c.archived && <small> · {t('cats.hidden')}</small>}
                  </span>
                  {kids.length > 0 && (
                    <span className="tree-count">
                      {formatNumber(kids.length, lang)}
                      <ChevronDown size={20} className={isOpen ? 'rot' : ''} />
                    </span>
                  )}
                </button>
                <button type="button" className="icon-btn is-quiet" onClick={() => { setIcon(c.icon || 'Tag'); setDialog({ mode: 'add', parent: c }); }} aria-label={t('cats.addSub')} title={t('cats.addSub')}><Plus size={16} /></button>
                <button type="button" className="icon-btn is-quiet" onClick={() => { setIcon(c.icon || 'Tag'); setDialog({ mode: 'edit', cat: c }); }} aria-label={t('edit')} title={t('edit')}><Pencil size={16} /></button>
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
        <span>{t('cats.showHidden')}</span>
      </label>

      <PromptSheet
        open={dialog?.mode === 'add'}
        title={dialog?.mode === 'add' ? (dialog.parent ? `${t('cats.addSub')} · ${catName(dialog.parent, lang)}` : t('cats.addMain')) : ''}
        label={t('cats.newName')}
        onClose={() => setDialog(null)}
        extra={dialog?.mode === 'add' ? <IconChooser value={icon} onChange={setIcon} /> : null}
        onSubmit={async (name) => {
          if (dialog?.mode !== 'add') return;
          await addCategory(dialog.parent?.id ?? null, kind, name, icon);
          if (dialog.parent) setOpen(new Set(open).add(dialog.parent.id));
          setDialog(null);
          toast(t('cats.added'));
        }}
      />
      <PromptSheet
        open={dialog?.mode === 'edit'}
        title={t('cats.edit')}
        label={t('cats.newName')}
        initial={dialog?.mode === 'edit' ? catName(dialog.cat, lang) : ''}
        onClose={() => setDialog(null)}
        extra={
          dialog?.mode === 'edit' ? (
            <>
              <IconChooser value={icon} onChange={setIcon} />
              <div className="act-list">
                <ActRow icon={dialog.cat.archived ? <Eye size={20} /> : <EyeOff size={20} />} label={t(dialog.cat.archived ? 'cats.unhide' : 'cats.hide')} plain onClick={async () => { await hide(dialog.cat); setDialog(null); }} />
                <ActRow icon={<Trash2 size={20} />} label={t('cats.del')} danger off={!!blockReason(dialog.cat)} sub={blockReason(dialog.cat) ?? undefined} onClick={() => setAsk(dialog.cat)} />
              </div>
            </>
          ) : null
        }
        onSubmit={async (name) => {
          if (dialog?.mode !== 'edit') return;
          // Renaming a built-in category keeps its id, so its entries and budgets stay linked.
          if (name !== catName(dialog.cat, lang)) await renameCategory(dialog.cat.id, name);
          if (icon !== dialog.cat.icon) await setCategoryIcon(dialog.cat.id, icon);
          setDialog(null);
        }}
      />
      <ConfirmPopup
        open={!!ask}
        title={ask ? t('cats.delQ').replace('{name}', catName(ask, lang)) : ''}
        text={askSubs ? t('cats.delSubs').replace('{n}', formatNumber(askSubs, lang)) : undefined}
        yes={[{ label: t('delete'), run: () => ask && remove(ask) }]}
        onClose={() => setAsk(null)}
      />
    </SubScreen>
  );
}
