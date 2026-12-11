/* A comment block (Insert block → Comment in the Assembler; spec 10.7, Kommentarsblock): a framed comment put in the
 * source above the caret's line, made from a template. The pane lists the templates (the built-in ones and the user's
 * own), fills the chosen one's fields (the date, the file's name, the project's and the user's name by themselves, the
 * title from the label the block is for) and shows the lines as they go in. Design… opens the template's frame and
 * fields: the lines at its top, under its title and at its bottom, what each line starts and ends with, its width,
 * `//` lines or a block comment, the fields' labels and what fills them; saved as a template of the user's own (a
 * built-in one is copied), kept by the app (useUi.commentBlocks). Core comment-blocks.ts makes the lines. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COMMENT_DATE_FORMATS, COMMENT_FIELD_KINDS, COMMENT_LIMITS, COMMENT_TEMPLATES, commentBlockText, commentFieldValue, commentTemplate, commentTemplateOwn, commentTitleValue, type CommentContext, type CommentField, type CommentFieldKind, type CommentPrefs, type CommentRule, type CommentTemplate, type ScriptLang } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, uid } from '../lib/util';
import { useUi } from '../store/ui';

/** what the block is made in: the assembler, the source (its path in the folder), the project's name, the label the
 *  block is for (the caret's line's, or the next one below it) */
export interface AsmCommentHost { lang: ScriptLang; file: string; project: string; label: string }

const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
/** what a typed value is kept by: a field's kind and label (another template's field of the same gets it too) */
const fieldKey = (f: CommentField) => `${f.kind}:${f.label.trim().toLowerCase()}`;
const titleKey = (t: CommentTemplate) => `#title:${t.titleFrom === 'typed' ? t.id : t.titleFrom}`;
const TITLE_NAME: Record<CommentTemplate['titleFrom'], string> = { label: 'Name', file: 'File', typed: 'Title' };
const RULES: { key: 'top' | 'divider' | 'bottom'; label: string; title: string }[] = [
  { key: 'top', label: 'At the top', title: 'The line the frame starts with' },
  { key: 'divider', label: 'Under the title', title: 'The line between the title and the fields (when there are fields)' },
  { key: 'bottom', label: 'At the bottom', title: 'The line the frame ends with' },
];

export function AsmCommentPane({ host, kinds, onInsert, onClose }: { host: AsmCommentHost; kinds: ReactNode; onInsert: (text: string, what: string) => void; onClose: () => void }) {
  const prefs = useUi(s => s.commentBlocks);
  const setPrefs = (p: Partial<CommentPrefs>) => useUi.getState().set({ commentBlocks: { ...useUi.getState().commentBlocks, ...p } });
  const all = useMemo(() => [...COMMENT_TEMPLATES, ...prefs.own], [prefs.own]);
  const [selId, setSelId] = useState(() => (all.some(t => t.id === prefs.last) ? prefs.last : COMMENT_TEMPLATES[0].id));
  const sel = all.find(t => t.id === selId) ?? COMMENT_TEMPLATES[0];
  /** the template being designed (a copy: nothing is kept until it is saved) */
  const [draft, setDraft] = useState<CommentTemplate | null>(null);
  const t = draft ?? sel;
  const own = commentTemplateOwn(sel);
  // (the chosen template in view in the list: one saved goes at its end)
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel.id]);
  const [now] = useState(() => new Date());
  const ctx: CommentContext = { now, file: baseName(host.file), project: host.project, author: prefs.author, label: host.label };
  /** what was typed in the fields and the titles (by fieldKey and titleKey) */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const type = (k: string, v: string) => setTyped(x => ({ ...x, [k]: v }));
  const title = typed[titleKey(t)] ?? commentTitleValue(t, ctx);
  const values = t.fields.map(f => typed[fieldKey(f)] ?? commentFieldValue(f, t, ctx));
  const made = useMemo(() => commentBlockText(t, { title, values }, host.lang), [t, title, values.join('\u0000'), host.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = 'text' in made ? made : null;
  const tass = host.lang === '64tass';

  const insert = () => {
    if (!ok) return;
    const author = t.fields.find(f => f.kind === 'author'), name = author ? typed[fieldKey(author)] : undefined;
    setPrefs({ last: sel.id, ...(name != null ? { author: name.trim() } : {}) });
    onInsert(ok.text, `comment block (${t.name})`);
  };

  /* ---- designing ---- */
  const edit = (p: Partial<CommentTemplate>) => setDraft(d => (d ? { ...d, ...p } : d));
  const editRule = (key: 'top' | 'divider' | 'bottom', p: Partial<CommentRule> | null) =>
    setDraft(d => (d ? { ...d, [key]: p === null ? null : { ...(d[key] ?? { start: '', fill: '-', end: '' }), ...p } } : d));
  const editField = (i: number, p: Partial<CommentField>) => setDraft(d => (d ? { ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) } : d));
  const moveField = (i: number, by: number) => setDraft(d => {
    if (!d || i + by < 0 || i + by >= d.fields.length) return d;
    const fs = [...d.fields]; [fs[i], fs[i + by]] = [fs[i + by], fs[i]];
    return { ...d, fields: fs };
  });
  /** what keeps the design from being saved: a name, and a frame that leaves room for its text */
  const designProblem = useMemo(() => {
    if (!draft) return null;
    if (!draft.name.trim()) return 'give the template a name';
    const sample = commentBlockText(draft, { title: 'x', values: draft.fields.map(() => 'x') }, host.lang);
    return 'problem' in sample && !/^nothing to write/.test(sample.problem) ? sample.problem : null;
  }, [draft, host.lang]);
  const saveNew = () => {
    if (!draft || designProblem) return;
    if (prefs.own.length >= COMMENT_LIMITS.own) return;
    const names = new Set(all.map(x => x.name.toLowerCase()));
    let name = draft.name.trim(), n = 2;
    while (names.has(name.toLowerCase())) name = `${draft.name.trim()} ${n++}`;
    const made = commentTemplate({ ...draft, id: `own-${uid()}`, name });
    if (!made) return;
    setPrefs({ own: [...prefs.own, made], last: made.id });
    setSelId(made.id); setDraft(null);
  };
  const save = () => {
    if (!draft || designProblem || !own) return;
    const made = commentTemplate({ ...draft, id: sel.id });
    if (!made) return;
    setPrefs({ own: prefs.own.map(x => (x.id === sel.id ? made : x)) });
    setDraft(null);
  };
  const remove = () => {
    if (!own) return;
    setPrefs({ own: prefs.own.filter(x => x.id !== sel.id), ...(prefs.last === sel.id ? { last: '' } : {}) });
    setSelId(COMMENT_TEMPLATES[0].id); setDraft(null);
  };
  // (a built-in one is copied: its name and about say where it came from, as its frame is the user's to change)
  const design = () => setDraft({ ...sel, fields: sel.fields.map(f => ({ ...f })), ...(own ? {} : { name: `${sel.name} (mine)`, about: `Made from the template ${sel.name}` }) });

  const list = (
    <div ref={listRef} className="cmb-list" role="listbox" aria-label="Templates">
      {all.map((x, i) => (
        <div key={x.id} role="option" aria-selected={x.id === sel.id} className={cx('lib-row cmb-item', x.id === sel.id && 'on', i === COMMENT_TEMPLATES.length && 'cmb-first-own')}
          onClick={() => { if (x.id !== sel.id) { setSelId(x.id); setDraft(null); } }} title={x.about}>
          <div className="lib-row-meta">
            <div className="lib-row-name">{x.name}{commentTemplateOwn(x) && <span className="cmb-own muted small"> · yours</span>}</div>
            <div className="muted small cmb-about">{x.about || (x.comment === 'block' ? 'a block comment' : 'comment lines')}</div>
          </div>
        </div>
      ))}
    </div>
  );

  const fill = (
    <div className="cmb-fields" role="group" aria-label="Fields">
      {t.title !== 'none' && <label className="cmb-field"><span className="cmb-label">{TITLE_NAME[t.titleFrom]}</span>
        <input className="mono" aria-label={TITLE_NAME[t.titleFrom]} value={title} spellCheck={false} autoFocus
          placeholder={t.titleFrom === 'label' ? 'the routine, macro or table it is for' : ''} onChange={e => type(titleKey(t), e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') insert(); }} /></label>}
      {t.fields.map((f, i) => {
        const kind = COMMENT_FIELD_KINDS.find(k => k.id === f.kind);
        const name = f.label || 'Text';
        return (
          <label key={i} className="cmb-field"><span className="cmb-label">{name}{kind?.auto && <span className="muted small cmb-auto" title="Filled in by itself: it can be changed here"> · {f.kind === 'author' ? 'kept' : 'by itself'}</span>}</span>
            {f.kind === 'lines'
              ? <textarea className="mono" aria-label={name} rows={2} value={values[i]} spellCheck={false} onChange={e => type(fieldKey(f), e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) insert(); }} />
              : <input className="mono" aria-label={name} value={values[i]} spellCheck={false} placeholder={f.kind === 'author' ? 'your name: kept for the next block' : ''}
                onChange={e => type(fieldKey(f), e.target.value)} onKeyDown={e => { if (e.key === 'Enter') insert(); }} />}
          </label>
        );
      })}
      {!t.fields.length && t.title === 'none' && <p className="muted small">The template has no title and no fields: Design… gives it some.</p>}
    </div>
  );

  const rule = (key: 'top' | 'divider' | 'bottom', label: string, tip: string) => {
    const r = draft?.[key] ?? null;
    return (
      <div key={key} className="cmb-rule" role="group" aria-label={`Line ${label.toLowerCase()}`}>
        <label className="check" title={tip}><input type="checkbox" checked={!!r} onChange={e => editRule(key, e.target.checked ? {} : null)} /><span>{label}</span></label>
        <input className="mono cmb-part" aria-label={`${label}: starts with`} title="What the line starts with" disabled={!r} value={r?.start ?? ''} maxLength={COMMENT_LIMITS.frame} spellCheck={false} onChange={e => editRule(key, { start: e.target.value })} />
        <input className="mono cmb-part" aria-label={`${label}: filled with`} title="The characters repeated to the frame's width (empty: the line is only its start and end)" disabled={!r} value={r?.fill ?? ''} maxLength={COMMENT_LIMITS.frame} spellCheck={false} onChange={e => editRule(key, { fill: e.target.value })} />
        <input className="mono cmb-part" aria-label={`${label}: ends with`} title="What the line ends with, at the frame's right edge" disabled={!r} value={r?.end ?? ''} maxLength={COMMENT_LIMITS.frame} spellCheck={false} onChange={e => editRule(key, { end: e.target.value })} />
      </div>
    );
  };

  const designer = draft && (
    <div className="cmb-design" role="group" aria-label="Design">
      <div className="cmb-row">
        <label className="cmb-field grow"><span className="cmb-label">Name</span><input aria-label="Template name" value={draft.name} maxLength={COMMENT_LIMITS.name} onChange={e => edit({ name: e.target.value })} /></label>
        <label className="cmb-field grow"><span className="cmb-label">About</span><input aria-label="About" value={draft.about} maxLength={COMMENT_LIMITS.about} onChange={e => edit({ about: e.target.value })} /></label>
      </div>
      <div className="cmb-row" role="radiogroup" aria-label="Comment as">
        <span className="cmb-head">Comment as</span>
        <label className="check"><input type="radio" name="cmb-as" checked={draft.comment === 'line'} onChange={() => edit({ comment: 'line' })} /><span className="mono">{tass ? ';' : '//'}</span><span>on each line</span></label>
        <label className="check" title={tass ? '64tass: .comment … .endc' : 'Kick Assembler: /* … */'}><input type="radio" name="cmb-as" checked={draft.comment === 'block'} onChange={() => edit({ comment: 'block' })} /><span>a block comment,</span><span className="mono">{tass ? '.comment … .endc' : '/* … */'}</span></label>
        <label className="cmb-inline" title="The lines' width in columns, the comment's marks counted; 0: as wide as the text">Width
          <input className="mono cmb-num" aria-label="Width" value={String(draft.width)} onChange={e => { const n = Number(e.target.value.replace(/[^\d]/g, '') || 0); edit({ width: Math.min(COMMENT_LIMITS.maxWidth, n) }); }} /></label>
      </div>
      <div className="cmb-rules">
        <div className="cmb-rule cmb-rule-head muted small"><span>Lines of the frame</span><span>starts with</span><span>filled with</span><span>ends with</span></div>
        {RULES.map(r => rule(r.key, r.label, r.title))}
        <div className="cmb-rule" role="group" aria-label="Each line of text">
          <span className="small">Each line of text</span>
          <input className="mono cmb-part" aria-label="Each line starts with" title="What each line of text starts with (after the comment's mark)" value={draft.left} maxLength={COMMENT_LIMITS.frame} spellCheck={false} onChange={e => edit({ left: e.target.value })} />
          <span className="muted small cmb-text-mark">text</span>
          <input className="mono cmb-part" aria-label="Each line ends with" title="What each line of text ends with, at the frame's right edge (empty: nothing after the text)" value={draft.right} maxLength={COMMENT_LIMITS.frame} spellCheck={false} onChange={e => edit({ right: e.target.value })} />
        </div>
      </div>
      <div className="cmb-row">
        <span className="cmb-head">Title</span>
        <select aria-label="Title" value={draft.title} onChange={e => edit({ title: e.target.value as CommentTemplate['title'] })}>
          <option value="left">On the left</option><option value="center">In the middle</option><option value="none">None</option>
        </select>
        {draft.title !== 'none' && <>
          <span className="muted small">at first</span>
          <select aria-label="Title at first" value={draft.titleFrom} onChange={e => edit({ titleFrom: e.target.value as CommentTemplate['titleFrom'] })}>
            <option value="label">the label it is for</option><option value="file">the file's name</option><option value="typed">this text:</option>
          </select>
          {draft.titleFrom === 'typed' && <input className="cmb-title-text" aria-label="Title text" value={draft.titleText ?? ''} maxLength={80} onChange={e => edit({ titleText: e.target.value })} />}
        </>}
      </div>
      <div className="cmb-design-fields" role="table" aria-label="Template fields">
        <div className="cmb-dfield cmb-rule-head muted small" role="row"><span>Field</span><span>Filled with</span><span>At first</span><span /></div>
        {draft.fields.map((f, i) => (
          <div key={i} className="cmb-dfield" role="row">
            <input aria-label={`Field ${i + 1} label`} value={f.label} maxLength={COMMENT_LIMITS.label} placeholder="(no label)" onChange={e => editField(i, { label: e.target.value })} />
            <select aria-label={`Field ${i + 1} filled with`} value={f.kind} onChange={e => editField(i, { kind: e.target.value as CommentFieldKind })}>
              {COMMENT_FIELD_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            {f.kind === 'text' || f.kind === 'lines'
              ? <input aria-label={`Field ${i + 1} at first`} className="mono" value={f.value ?? ''} placeholder="empty" onChange={e => editField(i, { value: e.target.value })} />
              : <span className="muted small mono cmb-auto-sample">{commentFieldValue(f, draft, ctx) || '—'}</span>}
            <span className="cmb-dfield-tools">
              <button className="btn small icon" aria-label={`Move field ${i + 1} up`} title="Up" disabled={!i} onClick={() => moveField(i, -1)}>↑</button>
              <button className="btn small icon" aria-label={`Move field ${i + 1} down`} title="Down" disabled={i === draft.fields.length - 1} onClick={() => moveField(i, 1)}>↓</button>
              <button className="btn small icon" aria-label={`Remove field ${i + 1}`} title="Remove" onClick={() => edit({ fields: draft.fields.filter((_, j) => j !== i) })}><Icon name="x" size={12} /></button>
            </span>
          </div>
        ))}
        <div className="cmb-row">
          <button className="btn small" disabled={draft.fields.length >= COMMENT_LIMITS.fields} onClick={() => edit({ fields: [...draft.fields, { label: 'Notes', kind: 'lines' }] })}>Add a field</button>
          <span className="cmb-head">An empty field</span>
          <select aria-label="An empty field" value={draft.empty} onChange={e => edit({ empty: e.target.value as CommentTemplate['empty'] })}>
            <option value="keep">keeps its line, to fill in later</option><option value="skip">is left out</option>
          </select>
          <span className="cmb-head">Dates</span>
          <select aria-label="Dates" value={draft.dateFormat} onChange={e => edit({ dateFormat: e.target.value as CommentTemplate['dateFormat'] })}>
            {COMMENT_DATE_FORMATS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </div>
      </div>
      <div className="cmb-row cmb-design-foot">
        {own && <button className="btn small primary" disabled={!!designProblem} onClick={save}>Save</button>}
        <button className={cx('btn small', !own && 'primary')} disabled={!!designProblem || prefs.own.length >= COMMENT_LIMITS.own} onClick={saveNew}
          title={prefs.own.length >= COMMENT_LIMITS.own ? `${COMMENT_LIMITS.own} templates of your own at most: remove one first` : 'Kept as a template of your own, for every project'}>Save as a new template</button>
        {own && <button className="btn small danger" onClick={remove}>Delete the template</button>}
        <button className="btn small" onClick={() => setDraft(null)} title="Back to the fields, the template as it was">Close the design</button>
        {designProblem && <span className="small warn-text" role="alert">{designProblem}</span>}
      </div>
    </div>
  );

  return (
    <>
      <div className="modal-body">
        {kinds}
        <div className="cmb-grid">
          <div className="cmb-side">
            {list}
            {!draft && <button className="btn small" onClick={design} title={own ? 'Change its frame and fields' : 'A copy of it, its frame and fields to change, kept as a template of your own'}>
              <Icon name="sliders" size={13} />Design…</button>}
          </div>
          <div className="cmb-main">
            {draft ? designer : <>
              {t.about && <p className="small cmb-about-line">{t.about}</p>}
              {fill}
            </>}
            <div className="ab-preview">
              <div className="muted small">{ok ? `${ok.lines} line${ok.lines === 1 ? '' : 's'} go in ${host.file} above the caret's line${tass && t.comment === 'block' ? ' (64tass: .comment … .endc)' : ''}:` : 'The lines:'}</div>
              <pre className="mono small" aria-label="The lines">{ok ? ok.text.replace(/\n$/, '') : ''}</pre>
            </div>
            {'problem' in made && <p className="small warn-text" role="alert">{made.problem}</p>}
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <span className="muted small grow">A comment: the program does not change. Your own templates are kept for every project.</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!ok} onClick={insert}>Insert</button>
      </div>
    </>
  );
}
