import { useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { Tag, TagKind } from '../lib/db';
import { useSettings } from '../lib/settings';
import { saveTag, useTags } from '../lib/store';
import { CatIcon } from './CatIcon';
import { PromptSheet, Sheet } from './ui';

export const TAG_KINDS: TagKind[] = ['project', 'event', 'member'];
export const TAG_DEFAULT_ICON: Record<TagKind, string> = { project: 'Briefcase', event: 'PartyPopper', member: 'UserRound' };
/** Colours for projects/events/members (chosen for both light and dark backgrounds). */
export const TAG_COLORS: Record<string, string> = {
  purple: '#6d4dff',
  blue: '#2f7de1',
  teal: '#0f9f9a',
  green: '#3c9a3c',
  amber: '#c98a00',
  orange: '#e06a1b',
  pink: '#d63d8c',
  slate: '#6e6a84',
};
export const tagColor = (t?: Pick<Tag, 'color'>) => TAG_COLORS[t?.color ?? ''] ?? TAG_COLORS.purple;

export function TagMark({ tag, size = 18 }: { tag?: Tag; size?: number }) {
  const kind = tag?.kind ?? 'project';
  return (
    <span className="tag-mark" style={{ ['--tag' as string]: tagColor(tag), width: size > 18 ? 40 : 32, height: size > 18 ? 40 : 32 }} aria-hidden="true">
      <CatIcon name={tag?.icon || TAG_DEFAULT_ICON[kind]} size={size} />
    </span>
  );
}

/**
 * The optional "project / event / member" row of the entry forms: at most one of each kind.
 * Suggests an open project/event whose dates include the entry's date.
 */
export function TagFields({ value, onChange, date, label }: { value: string[]; onChange: (ids: string[]) => void; date: string; label?: string }) {
  const { t } = useSettings();
  const tags = useTags();
  const [picking, setPicking] = useState<TagKind | null>(null);
  const byKind = (k: TagKind) => tags.find((x) => x.kind === k && value.includes(x.id));
  const set = (k: TagKind, id: string | null) => {
    const others = value.filter((v) => tags.find((x) => x.id === v)?.kind !== k);
    onChange(id ? [...others, id] : others);
  };
  const suggestions = useMemo(
    () =>
      tags.filter(
        (x) => x.kind !== 'member' && !x.done && (x.from || x.to) && (!x.from || x.from <= date) && (!x.to || x.to >= date) && !value.includes(x.id) && !value.some((v) => tags.find((y) => y.id === v)?.kind === x.kind),
      ),
    [tags, date, value],
  );
  const kindName = (k: TagKind) => (k === 'project' ? t('tag.project') : k === 'event' ? t('tag.event') : t('tag.member'));

  return (
    <div className="field">
      <span className="field-label">{label ?? t('tag.fieldLabel')} <small>({t('optional')})</small></span>
      <div className="tag-row">
        {TAG_KINDS.map((k) => {
          const cur = byKind(k);
          return (
            <span key={k} className={'tag-pill' + (cur ? ' is-on' : '')} style={cur ? { ['--tag' as string]: tagColor(cur) } : undefined}>
              <button type="button" className="tag-pill-main" onClick={() => setPicking(k)} aria-label={`${kindName(k)}: ${cur?.name ?? t('tag.none')}`}>
                <CatIcon name={cur?.icon || TAG_DEFAULT_ICON[k]} size={16} />
                <span>{cur ? cur.name : kindName(k)}</span>
              </button>
              {cur && (
                <button type="button" className="tag-pill-x" onClick={() => set(k, null)} aria-label={`${t('tag.remove')} ${cur.name}`} title={t('tag.remove')}>
                  <X size={14} />
                </button>
              )}
            </span>
          );
        })}
      </div>
      {suggestions.length > 0 && (
        <div className="tag-suggest">
          <small className="muted">{t('tag.suggest')}</small>
          {suggestions.slice(0, 2).map((s) => (
            <button key={s.id} type="button" className="chip" onClick={() => set(s.kind, s.id)}>
              <Plus size={14} /> {s.name}
            </button>
          ))}
        </div>
      )}
      <TagPicker kind={picking} selected={picking ? byKind(picking)?.id : undefined} onClose={() => setPicking(null)} onPick={(id) => { if (picking) set(picking, id); setPicking(null); }} />
    </div>
  );
}

function TagPicker({ kind, selected, onClose, onPick }: { kind: TagKind | null; selected?: string; onClose: () => void; onPick: (id: string | null) => void }) {
  const { t } = useSettings();
  const tags = useTags();
  const [adding, setAdding] = useState(false);
  if (!kind) return null;
  const list = tags.filter((x) => x.kind === kind && (!x.done || x.id === selected));
  const title = kind === 'project' ? t('tag.pickProject') : kind === 'event' ? t('tag.pickEvent') : t('tag.pickMember');
  const newLabel = kind === 'project' ? t('tag.newProject') : kind === 'event' ? t('tag.newEvent') : t('tag.newMember');
  return (
    <>
      <Sheet open={!adding} onClose={onClose} title={title}>
        {/* The new one comes first and the card stands higher (0.34.0, Shahab): at the very bottom of the screen it was hard to reach. */}
        <ul className="list tag-picks">
          <li>
            <button type="button" className="list-row is-add" onClick={() => setAdding(true)}>
              <span className="cat-icon"><Plus size={20} aria-hidden="true" /></span>
              <span className="list-main"><b>{newLabel}</b></span>
            </button>
          </li>
          {(list.length > 0 || selected) && (
            <li>
              <button type="button" className={'list-row' + (!selected ? ' is-on' : '')} onClick={() => onPick(null)}>
                <span className="list-main"><b>{t('tag.none')}</b></span>
                {!selected && <Check size={18} />}
              </button>
            </li>
          )}
          {list.map((x) => (
            <li key={x.id}>
              <button type="button" className={'list-row' + (x.id === selected ? ' is-on' : '')} onClick={() => onPick(x.id)}>
                <TagMark tag={x} />
                <span className="list-main"><b>{x.name}</b>{x.note && <small>{x.note}</small>}</span>
                {x.id === selected && <Check size={18} />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
      <PromptSheet
        open={adding}
        title={newLabel}
        label={t('tag.name')}
        onClose={() => setAdding(false)}
        onSubmit={async (name) => {
          if (!name.trim()) return;
          const id = await saveTag({ kind, name: name.trim() });
          setAdding(false);
          onPick(id);
        }}
      />
    </>
  );
}
