/* The Assembler's Templates (spec 10.7), a tab of the output under the code: ready-made code (asm-templates.ts) - a
 * raster IRQ, a stable raster IRQ, a sprite multiplexer, a scroller, music in an IRQ - each with its settings and the
 * file it adds shown as it will be; Add to the project writes the file beside the main file, imports it there and puts
 * the call of its init at the caret. */
import { useMemo, useState } from 'react';
import { ASM_TEMPLATES, asmTemplateSid, asmTemplateText, type AsmTemplateId, type ScriptLang } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

/** a SID the music template can play: of the library or of the project (its bytes, null while not read) */
export interface AsmSidChoice { key: string; label: string; file: string; bytes: Uint8Array | null; from: 'library' | 'project' }

/** a number as the settings take it: $hex, %binary or decimal; NaN when it is none */
const numberOf = (s: string): number => {
  const t = s.trim();
  return /^\$[0-9a-f]+$/i.test(t) ? parseInt(t.slice(1), 16) : /^%[01]+$/.test(t) ? parseInt(t.slice(1), 2) : /^\d+$/.test(t) ? parseInt(t, 10) : NaN;
};

export function TemplatesPane({ lang, sids, taken, onAdd }: { lang: ScriptLang; sids: AsmSidChoice[]; taken: (file: string) => boolean; onAdd: (id: AsmTemplateId, values: Record<string, number | string>, sid: AsmSidChoice | null) => void }) {
  const [id, setId] = useState<AsmTemplateId>('raster');
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const t = ASM_TEMPLATES.find(x => x.id === id)!;
  const own = edits[id] ?? {};
  const raw = (k: string) => own[k] ?? (() => { const s = t.settings.find(x => x.key === k)!; return s.kind === 'number' ? (s.hex ? `$${Number(s.value).toString(16)}` : String(s.value)) : s.kind === 'sid' ? (sids[0]?.key ?? '') : String(s.value); })();
  const set = (k: string, v: string) => setEdits(e => ({ ...e, [id]: { ...(e[id] ?? {}), [k]: v } }));
  // the settings as numbers and texts; what is wrong with them
  const values: Record<string, number | string> = {}, bad: string[] = [];
  for (const s of t.settings) {
    const r = raw(s.key);
    if (s.kind === 'number') {
      const n = numberOf(r);
      if (!Number.isFinite(n) || (s.min != null && n < s.min) || (s.max != null && n > s.max)) bad.push(`${s.label}: ${s.min ?? 0}-${s.max ?? '…'} ($hex, %binary or decimal)`);
      else values[s.key] = n;
    } else values[s.key] = r;
  }
  const sid = id === 'music' ? sids.find(x => x.key === raw('sid')) ?? null : null;
  const info = sid?.bytes ? asmTemplateSid(sid.bytes) : null;
  if (id === 'music' && !sid) bad.push('Choose the SID: the library has none yet, nor the project');
  else if (id === 'music' && sid && !sid.bytes) bad.push(`${sid.file} is being read`);
  else if (id === 'music' && sid?.bytes && !info) bad.push(`${sid.file} is no SID (a PSID or RSID file)`);
  if (taken(t.file)) bad.push(`${t.file} is in the project already: rename or remove it to add the template again`);
  const preview = useMemo(() => {
    try { return asmTemplateText(id, lang, values, sid?.bytes ? { file: sid.file, bytes: sid.bytes } : null); } catch (e) { return `(${e instanceof Error ? e.message : String(e)})`; }
  }, [id, lang, JSON.stringify(values), sid?.key, sid?.bytes]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="scr-pane at-pane" aria-label="Templates">
      <ul className="at-list" role="listbox" aria-label="The templates">
        {ASM_TEMPLATES.map(x => (
          <li key={x.id} role="option" aria-selected={x.id === id} className={cx('at-row', x.id === id && 'on')} onClick={() => setId(x.id)}>
            <span className="at-title">{x.title}</span><span className="muted small mono">{x.file}</span>
          </li>))}
      </ul>
      <div className="at-detail">
        <div className="at-head">
          <h4 className="asm-out-head">{t.title}</h4>
          <span className="grow" />
          <button className="btn primary small" disabled={bad.length > 0} onClick={() => onAdd(id, values, sid)}
            title={`Write ${t.file} beside the main file, import it there, and put jsr ${t.init} at the caret`}><Icon name="plus" size={12} />Add to the project</button>
        </div>
        <p className="small at-about">{t.about}</p>
        <div className="at-settings">
          {t.settings.map(s => (
            <label key={s.key} className="at-setting" title={s.help}>
              <span>{s.label}</span>
              {s.kind === 'sid'
                ? <select aria-label={s.label} value={raw(s.key)} onChange={e => set(s.key, e.target.value)}>
                  {!sids.length && <option value="">(no SID in the library or the project)</option>}
                  {sids.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
                : <input aria-label={s.label} className={cx(s.kind === 'number' && 'mono at-num')} value={raw(s.key)} onChange={e => set(s.key, e.target.value)} spellCheck={false} />}
            </label>))}
          {info && <span className="muted small">{info.name || sid!.file}{info.author ? ` · ${info.author}` : ''} · {info.songs} song{info.songs === 1 ? '' : 's'} · ${info.location.toString(16).padStart(4, '0')}-${(info.location + info.size - 1).toString(16).padStart(4, '0')}</span>}
        </div>
        {bad.length > 0 && <ul className="at-bad small" aria-label="What stops it">{bad.map((b, i) => <li key={i}><Icon name="warn" size={12} />{b}</li>)}</ul>}
        <p className="muted small at-adds">Adds <span className="mono">{t.file}</span>{id === 'music' && sid ? <> (and <span className="mono">{sid.file}</span> beside it)</> : null}, imported by the main file; <span className="mono">jsr {t.init}</span> goes in at the caret{t.frame ? <>; your code goes in <span className="mono">{t.frame}</span></> : null}.</p>
        <pre className="asm-out-pre mono small at-preview" aria-label="The file it adds">{preview}</pre>
      </div>
    </section>
  );
}
