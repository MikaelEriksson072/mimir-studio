/* The window a script is chosen in (spec 10.7, Skriptväljaren): in place of the long pull-down lists of the script
 * block's dialog and of the Inspector's Script, which had every script and every template in one list. Two tabs, Your
 * scripts (the project's and the library's) and Templates (ready ones, in JavaScript or Python: a copy goes in the
 * project); in each the scripts are divided into Sprites, Chars, Bitmaps, Screens and Other, by what each script does
 * (core's scriptCategory reads that from the script, a script of one's own too). A search over all of it, the row
 * picked described beside the list (what it does, why it is sorted where it is, its inputs and outputs), and a
 * double-click, Enter or Choose takes it. ScriptPickButton is the button that stands where the pull-down stood: it
 * says the script chosen and opens the window. lib/scriptpick.ts has the lists. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SCRIPT_CATEGORIES, SCRIPT_CATEGORY_LABEL, type ScriptCategory } from '@mimir/core';
import { Icon, type IconName } from '../lib/icons';
import { PICK_TAB_LABEL, codeWord, pickCategoryLabel, pickList, pickOneKind, pickStart, type PickCategory, type PickTab, type PickView, type ScriptPick } from '../lib/scriptpick';
import { cx } from '../lib/util';

const CATEGORY_ICON: Readonly<Record<ScriptCategory, IconName>> = { sprite: 'sprite', char: 'grid', bitmap: 'image', screen: 'screen', other: 'script' };
const TABS: readonly PickTab[] = ['own', 'template'];
const CATEGORIES: readonly PickCategory[] = ['all', ...SCRIPT_CATEGORIES];
/** where the window was left: the tab, the templates' language and the category (kept over a restart) */
const KEY = 'kr.scriptPick';
const lastView = (): Pick<PickView, 'tab' | 'code' | 'category'> => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PickView> | null;
    return { tab: v?.tab === 'own' ? 'own' : 'template', code: v?.code === 'py' ? 'py' : 'js', category: CATEGORIES.includes(v?.category as PickCategory) ? v!.category as PickCategory : 'all' };
  } catch { return { tab: 'template', code: 'js', category: 'all' }; }
};
const keepView = (v: PickView) => { try { localStorage.setItem(KEY, JSON.stringify({ tab: v.tab, code: v.code, category: v.category })); } catch { /* (not kept) */ } };
const where = (p: ScriptPick) => (p.from === 'template' ? `template ${p.name}` : p.from === 'project' ? 'in the project' : 'in the script library');

export interface ScriptPickerProps {
  /** what is chosen: the window's name (Script, Then another, A script between a and b) */
  title: string;
  /** a line under it: what the script chosen is for here */
  hint?: ReactNode;
  items: readonly ScriptPick[];
  /** the row chosen now (its key) */
  current?: string | null;
  /** what the tab Your scripts says when it has none (which scripts would be there) */
  noOwn?: ReactNode;
  /** more to choose than a script, as buttons at its foot (a new script to start from) */
  actions?: readonly { label: string; title?: string; onClick: () => void }[];
  onPick: (p: ScriptPick) => void;
  onClose: () => void;
}

export function ScriptPicker({ title, hint, items, current, noOwn, actions, onPick, onClose }: ScriptPickerProps) {
  const [view, setViewState] = useState<PickView>(() => pickStart(items, current, lastView()));
  const setView = (c: Partial<PickView>) => setViewState(v => { const n = { ...v, ...c }; keepView(n); return n; });
  const list = useMemo(() => pickList(items, view), [items, view]);
  // (all of one kind, as for a block of sprites: no categories to choose from, and no heading that says the same)
  const oneKind = useMemo(() => pickOneKind(items), [items]);
  const [sel, setSel] = useState<string | null>(current ?? null);
  // (the row picked is one of those shown: else the first)
  const picked = list.rows.find(p => p.key === sel) ?? list.rows[0] ?? null;
  const body = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null);
  // Escape closes this window alone (the dialog under it has its own Escape), and the focus goes back where it was
  // (what had the focus is read before the search takes it: at the first drawing, not in the effect after it)
  const close = useRef(onClose); close.current = onClose;
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close.current(); } };
    window.addEventListener('keydown', k, true);
    return () => { window.removeEventListener('keydown', k, true); if (before?.isConnected) before.focus(); };
  }, []);
  useEffect(() => { body.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [picked?.key, view.tab, view.category, view.code]);
  const move = (by: number) => {
    if (!list.rows.length) return;
    const i = picked ? list.rows.indexOf(picked) : -1;
    setSel(list.rows[Math.max(0, Math.min(list.rows.length - 1, i + by))].key);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement, field = t === search.current;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); move(8); }
    else if (e.key === 'PageUp') { e.preventDefault(); move(-8); }
    else if (e.key === 'Enter' && picked && (field || t.getAttribute('role') === 'listbox' || t.getAttribute('role') === 'option')) { e.preventDefault(); onPick(picked); }
  };
  const n = (k: number) => <span className="spk-n" aria-hidden>{k}</span>;
  const lang = view.tab === 'template' ? ` in ${codeWord(view.code)}` : '';
  return createPortal(
    <div className="modal-back spk-back" onMouseDown={e => { e.stopPropagation(); onClose(); }}>
      <div className="modal script-picker" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => e.stopPropagation()} onKeyDown={onKey}>
        <div className="modal-head"><span>{title}</span><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        {hint && <p className="muted small spk-hint">{hint}</p>}
        <div className="spk-top">
          <div className="spk-tabs" role="tablist" aria-label="Scripts to choose from">
            {TABS.map(t => <button key={t} type="button" role="tab" aria-selected={view.tab === t} className={cx(view.tab === t && 'on')} onClick={() => setView({ tab: t, category: 'all' })}
              title={t === 'own' ? 'The scripts of the project and of the script library' : 'Ready scripts to start from: a copy of the one chosen goes in the project\'s scripts'}>
              <Icon name={t === 'own' ? 'script' : 'film'} size={13} />{PICK_TAB_LABEL[t]}{n(list.tabs[t])}</button>)}
          </div>
          {view.tab === 'template' && <div className="seg" role="radiogroup" aria-label="Templates in">
            {(['js', 'py'] as const).map(c => <button key={c} type="button" role="radio" aria-checked={view.code === c} className={cx(view.code === c && 'on')} onClick={() => setView({ code: c })}>{codeWord(c)}</button>)}
          </div>}
          <input ref={search} autoFocus type="search" className="spk-search" aria-label="Search the scripts" placeholder="Search: a name, what it does" spellCheck={false} value={view.query}
            onChange={e => setViewState(v => ({ ...v, query: e.target.value }))} />
        </div>
        <div className={cx('spk-main', oneKind && 'one-kind')}>
          {!oneKind && <div className="spk-cats" role="radiogroup" aria-label="Category">
            {CATEGORIES.map(c => <button key={c} type="button" role="radio" aria-checked={view.category === c} disabled={c !== 'all' && !list.counts[c]} className={cx(view.category === c && 'on')} onClick={() => setView({ category: c })}
              title={c === 'all' ? 'Every category, one under the other' : c === 'other' ? 'Scripts that make no graphics: tables, colours, records, texts, code' : `Scripts that make, change or read ${SCRIPT_CATEGORY_LABEL[c].toLowerCase()}`}>
              <Icon name={c === 'all' ? 'blocks' : CATEGORY_ICON[c]} size={13} /><span>{pickCategoryLabel(c)}</span>{n(list.counts[c])}</button>)}
          </div>}
          <div className="spk-list" role="listbox" tabIndex={0} aria-label={`${PICK_TAB_LABEL[view.tab]}${lang}`} ref={body}>
            {list.groups.map(g => (
              <div key={g.category} role="group" aria-label={SCRIPT_CATEGORY_LABEL[g.category]}>
                {!oneKind && <div className="spk-head"><Icon name={CATEGORY_ICON[g.category]} size={12} />{SCRIPT_CATEGORY_LABEL[g.category]}<span className="spk-n">{g.rows.length}</span></div>}
                {g.rows.map(p => (
                  <div key={p.key} role="option" aria-selected={picked?.key === p.key} className={cx('spk-row', picked?.key === p.key && 'on', current === p.key && 'now')} data-key={p.key} data-name={p.name} data-label={p.label} data-code={p.code}
                    onClick={() => setSel(p.key)} onDoubleClick={() => onPick(p)}>
                    <div className="spk-row-top"><span className="spk-row-name">{p.title}</span><span className="spk-tag">{p.sort.tag}</span>{current === p.key && <span className="spk-tag now">chosen now</span>}
                      <span className="muted small mono spk-row-from">{p.from === 'template' ? p.name : `${codeWord(p.code)} · ${p.from}`}</span></div>
                    {(p.note || p.about) && <div className={cx('small spk-row-about', p.note ? 'warn-text' : 'muted')}>{p.note ?? p.about}</div>}
                  </div>
                ))}
              </div>
            ))}
            {!list.rows.length && <p className="muted small spk-none" role="status">{view.query.trim() ? <>Nothing {view.tab === 'own' ? 'of your scripts' : `among the templates${lang}`}{view.category === 'all' ? '' : ` under ${pickCategoryLabel(view.category)}`} matches “{view.query.trim()}”.</>
              : view.tab === 'own' ? noOwn ?? <>No script of the project or the library fits here yet. The tab Templates has ready ones: a copy of the one chosen goes in the project's scripts.</>
              : <>No template{lang} fits here.</>}</p>}
          </div>
          <div className="spk-detail" role="region" aria-label="The script picked">
            {picked ? <>
              <div className="spk-d-name">{picked.title}</div>
              <div className="muted small">{codeWord(picked.code)} · {where(picked)}</div>
              {picked.about && <p className="small">{picked.about.replace(/\.?$/, '.')}</p>}
              {picked.note && <p className="small warn-text">{picked.note}</p>}
              <div className="spk-d-sort small" aria-label="How it is sorted"><Icon name={CATEGORY_ICON[picked.sort.category]} size={13} />
                <span><b>{SCRIPT_CATEGORY_LABEL[picked.sort.category]}</b> · {picked.sort.tag}<span className="muted">: {picked.sort.why}</span></span></div>
              {picked.sort.problem && <p className="small warn-text">{picked.sort.problem}</p>}
              {picked.takes.length > 0 && <div className="spk-d-ports"><div className="muted small">Inputs</div>{picked.takes.map(x => <div key={x} className="mono small">{x}</div>)}</div>}
              {picked.gives.length > 0 && <div className="spk-d-ports"><div className="muted small">Outputs</div>{picked.gives.map(x => <div key={x} className="mono small">{x}</div>)}</div>}
              {picked.tab === 'template' && <p className="muted small">A copy of it goes in the project's scripts, yours to change.</p>}
              {picked.tab === 'own' && !picked.sort.given && <p className="muted small">The category is read from what the script declares. A line <span className="mono">{picked.code === 'py' ? '#' : '//'} @category {picked.sort.category}</span> in it says it outright.</p>}
            </> : <p className="muted small">Pick a script in the list to see what it does.</p>}
          </div>
        </div>
        <div className="modal-foot">
          {actions?.map(a => <button key={a.label} type="button" className="btn" title={a.title} onClick={a.onClick}><Icon name="script" size={13} />{a.label}</button>)}
          <span className="muted small grow">A double-click or Enter chooses; ↑ ↓ move.</span>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={!picked} onClick={() => { if (picked) onPick(picked); }}>Choose</button>
        </div>
      </div>
    </div>, document.body);
}

/** The button that stands where a pull-down list of scripts stood: it says the script chosen (`text`, and `sub` after
 *  it: its language, what is wrong with it), or what there is to choose, and opens the window. `value`: the script's
 *  name, as the list's value was. */
export function ScriptPickButton({ label, value, text, sub, title, disabled, bad, className, onOpen }: {
  label: string; value?: string | null; text: ReactNode; sub?: ReactNode; title?: string; disabled?: boolean; bad?: boolean; className?: string; onOpen: () => void;
}) {
  return (
    <button type="button" className={cx('spk-btn', !value && 'none', bad && 'bad', className)} aria-label={label} aria-haspopup="dialog" data-value={value ?? ''} disabled={disabled} title={title} onClick={onOpen}>
      <Icon name="script" size={13} /><span className="spk-btn-text">{text}</span>{sub ? <span className="muted small spk-btn-sub">{sub}</span> : null}<span className="spk-btn-caret" aria-hidden>▾</span>
    </button>
  );
}
