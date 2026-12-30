import { useEffect, useMemo, useState } from 'react';
import { Briefcase, CircleCheck, Download, PartyPopper, Pencil, Plus, RotateCcw, Trash2, UserRound } from 'lucide-react';
import { AmountInput, DateField, IconChooser } from '../components/Inputs';
import { TagMark, TAG_COLORS, TAG_DEFAULT_ICON, tagColor } from '../components/TagFields';
import { FieldError, need, useForm } from '../components/Form';
import { Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import type { Entry, Tag, TagKind } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { todayISO } from '../lib/jalali';
import { fromRials, toRials } from '../lib/money';
import { tagBudgetUse, tagTotals } from '../lib/report/build';
import { jalaliText, pctText } from '../lib/report/doc';
import { useKept } from '../lib/back';
import { lookOf } from '../lib/report/screen';
import { useSettings } from '../lib/settings';
import { deleteTag, restoreTag, saveTag, useTags } from '../lib/store';
import { DocView, ExportSheet, PeriodPicker, spanOf, buildReport, useReportCtx, type PeriodSel } from './ReportCenter';

const KIND_KEYS = {
  project: { one: 'tag.project', many: 'tag.projects', add: 'tag.newProject', empty: 'tag.emptyProject' },
  event: { one: 'tag.event', many: 'tag.events', add: 'tag.newEvent', empty: 'tag.emptyEvent' },
  member: { one: 'tag.member', many: 'tag.members', add: 'tag.newMember', empty: 'tag.emptyMember' },
} as const;

export function TagsScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const tags = useTags();
  const ctx = useReportCtx();
  const [kind, setKind] = useKept<TagKind>('tag.kind', 'project');
  const [editing, setEditing] = useState<Partial<Tag> | null>(null);
  const KindMark = { project: Briefcase, event: PartyPopper, member: UserRound }[kind];
  const list = tags.filter((x) => x.kind === kind);
  const open = list.filter((x) => !x.done);
  const done = list.filter((x) => x.done);
  const money = (r: number) => `${formatMoney(r, unit, lang)} ${unitLabel(unit, lang)}`;

  const row = (x: Tag) => {
    const tot = tagTotals(ctx, x.id);
    const use = tagBudgetUse(ctx, x);
    const dates = x.from || x.to ? `${x.from ? jalaliText(x.from, lang) : '…'} – ${x.to ? jalaliText(x.to, lang) : '…'}` : '';
    return (
      <li key={x.id}>
        <button type="button" className="list-row tag-row-item" onClick={() => onOpen(x.id)}>
          <TagMark tag={x} size={20} />
          <span className="list-main">
            <b>{x.name}</b>
            <small>{[dates, `${tot.count ? t('rep.expense') + ' ' + money(tot.expense) : t('tag.noEntries')}`].filter(Boolean).join(' · ')}</small>
            {use && (
              <span className="mini-bar" aria-label={`${pctText(use.spent / use.limit, lang)} ${t('rp.used')}`}>
                <span className={use.spent > use.limit ? 'is-over' : ''} style={{ width: `${Math.min(100, (use.spent / use.limit) * 100)}%`, ['--tag' as string]: tagColor(x) }} />
              </span>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <SubScreen
      title={t('tag.title')}
      onBack={onBack}
      action={
        <button type="button" className="btn-primary is-small" onClick={() => setEditing({ kind })} aria-label={t(KIND_KEYS[kind].add)} title={t(KIND_KEYS[kind].add)}>
          <Plus size={18} /> {t('add')}
        </button>
      }
    >
      <Segmented<TagKind>
        label={t('tag.title')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'project', label: t('tag.projects') },
          { value: 'event', label: t('tag.events') },
          { value: 'member', label: t('tag.members') },
        ]}
      />
      {list.length === 0 ? (
        <div className="empty">
          <KindMark size={28} className="muted" />
          <p>{t(KIND_KEYS[kind].empty)}</p>
          <button type="button" className="btn-primary" onClick={() => setEditing({ kind })}><Plus size={18} /> {t(KIND_KEYS[kind].add)}</button>
        </div>
      ) : (
        <>
          <section className="card list"><ul className="list">{open.map(row)}</ul></section>
          {done.length > 0 && (
            <section className="card list">
              <h2 className="list-title">{t('tag.finished')}</h2>
              <ul className="list">{done.map(row)}</ul>
            </section>
          )}
        </>
      )}
      <TagSheet tag={editing} onClose={() => setEditing(null)} />
    </SubScreen>
  );
}

/** Create or edit a project, event or member. Everything except the name is optional. */
export function TagSheet({ tag, onClose, onDeleted }: { tag: Partial<Tag> | null; onClose: () => void; onDeleted?: () => void }) {
  const { t, unit } = useSettings();
  const toast = useToast();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [color, setColor] = useState('purple');
  const [note, setNote] = useState('');
  const [from, setFrom] = useState<string | undefined>();
  const [to, setTo] = useState<string | undefined>();
  const [budget, setBudget] = useState(0);
  const [done, setDone] = useState(false);
  const [showIcons, setShowIcons] = useState(false);
  const kind = tag?.kind ?? 'project';
  useEffect(() => {
    if (!tag) return;
    setName(tag.name ?? '');
    setIcon(tag.icon ?? '');
    setColor(tag.color ?? 'purple');
    setNote(tag.note ?? '');
    setFrom(tag.from);
    setTo(tag.to);
    setBudget(tag.budget ? fromRials(tag.budget, unit) : 0);
    setDone(!!tag.done);
    setShowIcons(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag?.id, tag?.kind, !!tag]);
  const form = useForm([tag?.id, tag?.kind, !!tag], () => [need(!name.trim(), 'name', t('tag.needName')), need(from && to && from > to, 'dates', t('tag.badDates'))]);
  if (!tag) return null;
  const save = form.save(async () => {
    await saveTag({
      id: tag.id,
      kind,
      name: name.trim(),
      icon: icon || undefined,
      color,
      note: note.trim() || undefined,
      from,
      to,
      budget: budget ? toRials(budget, unit) : undefined,
      done: kind === 'member' ? undefined : done,
    });
    onClose();
    toast({ text: t('tx.saved'), tone: 'ok' });
  });
  const remove = async () => {
    if (!tag.id) return;
    const r = await deleteTag(tag.id);
    onClose();
    onDeleted?.();
    if (r) toast({ text: t('tag.deleted').replace('{n}', String(r.entryIds.length)), action: { label: t('undo'), run: () => restoreTag(r) } });
  };
  const k = KIND_KEYS[kind];
  return (
    <Sheet
      open
      onClose={onClose}
      title={tag.id ? `${t('edit')}: ${tag.name}` : t(k.add)}
      full
      form={form}
      footer={
        <div className="foot-row">
          {tag.id && (
            <button type="button" className="btn-ghost is-danger" onClick={remove} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
          )}
          <button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>
        </div>
      }
    >
      <label className="field">
        <span className="field-label">{t('tag.name')}</span>
        <input className="input" value={name} placeholder={t(kind === 'project' ? 'tag.namePhProject' : kind === 'event' ? 'tag.namePhEvent' : 'tag.namePhMember')} onChange={(e) => setName(e.target.value)} />
        <FieldError text={form.err('name')} />
      </label>
      <div className="field">
        <span className="field-label">{t('tag.look')} <small>({t('optional')})</small></span>
        <div className="tag-look">
          <button type="button" className="tag-icon-btn" onClick={() => setShowIcons(!showIcons)} aria-label={t('cats.icon')} aria-expanded={showIcons}>
            <TagMark tag={{ id: '', kind, name, icon: icon || TAG_DEFAULT_ICON[kind], color, order: 0, createdAt: 0 }} size={20} />
          </button>
          <div className="swatches" role="radiogroup" aria-label={t('tag.color')}>
            {Object.entries(TAG_COLORS).map(([c, hex]) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} className={'swatch' + (color === c ? ' is-on' : '')} style={{ background: hex }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        {showIcons && <IconChooser value={icon || TAG_DEFAULT_ICON[kind]} onChange={(v) => { setIcon(v); setShowIcons(false); }} />}
      </div>
      {kind !== 'member' && (
        <div className="field">
          <span className="field-label">{t('tag.dates')} <small>({t('optional')})</small></span>
          <div className="date-pair">
            <div className="field">
              <span className="field-label">{t('tag.from')}</span>
              {from ? <DateField value={from} onChange={setFrom} /> : <button type="button" className="chip" onClick={() => setFrom(todayISO())}><Plus size={14} /> {t('tag.setDate')}</button>}
              {from && <button type="button" className="link-btn is-tiny" onClick={() => setFrom(undefined)}>{t('tag.clear')}</button>}
            </div>
            <div className="field">
              <span className="field-label">{t('tag.to')}</span>
              {to ? <DateField value={to} onChange={setTo} /> : <button type="button" className="chip" onClick={() => setTo(from ?? todayISO())}><Plus size={14} /> {t('tag.setDate')}</button>}
              {to && <button type="button" className="link-btn is-tiny" onClick={() => setTo(undefined)}>{t('tag.clear')}</button>}
            </div>
          </div>
          <FieldError text={form.err('dates')} />
        </div>
      )}
      <div className="field">
        <span className="field-label">{kind === 'member' ? t('tag.budgetMonthly') : t('tag.budget')} <small>({t('optional')})</small></span>
        <AmountInput value={budget} onChange={setBudget} tone="expense" label={t('tag.budget')} big={false} />
      </div>
      <label className="field">
        <span className="field-label">{t('tag.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {kind !== 'member' && (
        <label className="check-row">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
          <span>{t('tag.markDone')}</span>
        </label>
      )}
    </Sheet>
  );
}

/** One project / event / member: totals, budget, breakdowns, its transactions, export. */
export function TagDetail({ id, onBack, onOpenEntry }: { id: string; onBack: () => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const ctx = useReportCtx();
  const tag = ctx.tags.find((x) => x.id === id);
  const [period, setPeriod] = useKept<PeriodSel>(`tag.period.${id}`, { kind: 'all' });
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const doc = useMemo(() => (tag ? buildReport(ctx, 'tag', period, { tagId: id }) : null), [ctx, period, id, tag]);
  if (!tag || !doc) return <SubScreen title="" onBack={onBack}><p className="muted">{t('tag.gone')}</p></SubScreen>;
  const use = tagBudgetUse(ctx, tag);
  return (
    <SubScreen
      title={tag.name}
      onBack={onBack}
      action={<button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={t('edit')} title={t('edit')}><Pencil size={20} /></button>}
    >
      <div className="tag-head">
        <TagMark tag={tag} size={20} />
        <div>
          <p className="muted small">{t(KIND_KEYS[tag.kind].one)}{tag.kind !== 'member' ? ` · ${tag.done ? t('tag.done') : t('tag.open')}` : ''}</p>
          {(tag.from || tag.to) && <p className="small">{tag.from ? jalaliText(tag.from, lang) : '…'} – {tag.to ? jalaliText(tag.to, lang) : '…'}</p>}
        </div>
        {tag.kind !== 'member' && (
          <button type="button" className="chip" onClick={() => saveTag({ ...tag, done: !tag.done })}>
            {tag.done ? <><RotateCcw size={16} /> {t('tag.reopen')}</> : <><CircleCheck size={16} /> {t('tag.finish')}</>}
          </button>
        )}
      </div>
      {use && (
        <div className="card budget-card">
          <div className="budget-line">
            <span>{tag.kind === 'member' ? t('tag.budgetThisMonth') : t('tag.budget')}</span>
            <b className={use.spent > use.limit ? 'is-out' : undefined}><span className="num">{formatMoney(use.spent, unit, lang)} / {formatMoney(use.limit, unit, lang)}</span> {unitLabel(unit, lang)}</b>
          </div>
          <span className="mini-bar is-big"><span className={use.spent > use.limit ? 'is-over' : ''} style={{ width: `${Math.min(100, (use.spent / use.limit) * 100)}%`, ['--tag' as string]: tagColor(tag) }} /></span>
          {use.spent > use.limit && <p className="hint is-out">{t('tag.overBudget')}</p>}
        </div>
      )}
      <PeriodPicker value={period} onChange={setPeriod} />
      <DocView doc={doc} look={lookOf(ctx, doc, spanOf(period), tag.id)} onOpenEntry={(eid) => { const e = ctx.entries.find((x) => x.id === eid); if (e) onOpenEntry(e); }} />
      <button type="button" className="btn-primary is-block" onClick={() => setExporting(true)}><Download size={18} /> {t('exp.button')}</button>
      <ExportSheet doc={doc} span={spanOf(period)} open={exporting} onClose={() => setExporting(false)} />
      <TagSheet tag={editing ? tag : null} onClose={() => setEditing(false)} onDeleted={onBack} />
    </SubScreen>
  );
}
