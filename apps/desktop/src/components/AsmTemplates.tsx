/* The Assembler's templates (spec 10.8), a tab of Macros and code beside Macros, Code and Re-assembler: ready-made code
 * (asm-templates.ts) - a raster IRQ, a stable raster IRQ, a sprite multiplexer, a scroller, music in an IRQ - each a row
 * as the libraries' items are. A click opens one: what it does, its settings, what stops it, the file it adds as it will
 * be; Add to the project (or a double-click on its row) writes the file beside the main file, imports it there and puts
 * the call of its init at the caret. */
import { useMemo } from 'react';
import { ASM_TEMPLATES, asmTemplateFile, asmTemplateSid, LANG_TITLE, type AsmTemplate, type AsmTemplateFile, type AsmTemplateId, type ScriptLang } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { useAsmLink, type AsmSidChoice } from '../store/asmlink';
import { useCodeLib } from '../store/codelib';

/** a number as the settings take it: $hex, %binary or decimal; NaN when it is none */
const numberOf = (s: string): number => {
  const t = s.trim();
  return /^\$[0-9a-f]+$/i.test(t) ? parseInt(t.slice(1), 16) : /^%[01]+$/.test(t) ? parseInt(t.slice(1), 2) : /^\d+$/.test(t) ? parseInt(t, 10) : NaN;
};

/** a template's settings as typed (`own`; missing: its own values) read: the text of each, the values, the SID chosen
 *  and what it is, what stops it being added */
export function templateState(t: AsmTemplate, own: Readonly<Record<string, string>>, sids: readonly AsmSidChoice[], taken: readonly string[]) {
  const raw = (k: string) => own[k] ?? (() => { const s = t.settings.find(x => x.key === k)!; return s.kind === 'number' ? (s.hex ? `$${Number(s.value).toString(16)}` : String(s.value)) : s.kind === 'sid' ? (sids[0]?.key ?? '') : String(s.value); })();
  const values: Record<string, number | string> = {}, bad: string[] = [];
  for (const s of t.settings) {
    const r = raw(s.key);
    if (s.kind === 'number') {
      const n = numberOf(r);
      if (!Number.isFinite(n) || (s.min != null && n < s.min) || (s.max != null && n > s.max)) bad.push(`${s.label}: ${s.min ?? 0}-${s.max ?? '…'} ($hex, %binary or decimal)`);
      else values[s.key] = n;
    } else values[s.key] = r;
  }
  const music = t.settings.some(s => s.kind === 'sid');
  const sid = music ? sids.find(x => x.key === raw('sid')) ?? null : null;
  const info = sid?.bytes ? asmTemplateSid(sid.bytes) : null;
  if (music && !sid) bad.push('Choose the SID: the library has none yet, nor the project');
  else if (music && sid && !sid.bytes) bad.push(`${sid.file} is being read`);
  else if (music && sid?.bytes && !info) bad.push(`${sid.file} is no SID (a PSID or RSID file)`);
  if (taken.includes(t.file)) bad.push(`${t.file} is in the project already: rename or remove it to add the template again`);
  return { raw, values, sid, info, bad };
}

/** the templates the search finds (in the title, what it does, its file, its routines) */
export function templatesMatching(q: string): AsmTemplate[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return ASM_TEMPLATES.filter(t => { const s = `${t.title} ${t.about} ${t.file} ${t.init} ${t.frame ?? ''}`.toLowerCase(); return words.every(w => s.includes(w)); });
}

/** the Templates in the list of Macros and code (its rows: the list is the view's): a row each, the one open with its
 *  settings and its file */
export function TemplateList({ lang, q, onAdd, onCopy }: { lang: ScriptLang; q: string;
  /** a template added to the project (its settings, the SID chosen: its key) */
  onAdd: (id: AsmTemplateId, values: Record<string, number | string>, sid: string | null) => void;
  onCopy: (text: string, what: string) => void }) {
  const { tplOpen: open, tplEdits: edits, set } = useCodeLib();
  const sids = useAsmLink(s => s.tplSids), taken = useAsmLink(s => s.tplTaken);
  const shown = useMemo(() => templatesMatching(q), [q]);
  const add = (t: AsmTemplate) => {
    const st = templateState(t, edits[t.id] ?? {}, sids, taken);
    if (st.bad.length) { set({ tplOpen: t.id }); return; }
    onAdd(t.id, st.values, st.sid?.key ?? null);
  };
  return (
    <>
      {shown.map(t => {
        const on = open === t.id, first = t.about.split(/(?<=\.)\s/)[0];
        return (
          <div key={t.id} role="listitem" className={cx('cl-item at-item', on && 'open')}>
            <button className="cl-row" aria-expanded={on} title={`${t.title}: ${t.file}\n${first}\nClick to see it and its settings, double-click to add it to the project`}
              onClick={e => { if (e.detail < 2) set({ tplOpen: on ? null : t.id }); }} onDoubleClick={() => add(t)}>
              <span className="cl-name-row"><span className="cl-name">{t.title}</span><span className="cl-in mono" title={`It adds ${t.file}`}>{t.file}</span></span>
              <span className="cl-desc">{first}</span>
            </button>
            {on && <TemplateBody t={t} lang={lang} sids={sids} taken={taken} own={edits[t.id] ?? {}}
              onSet={(k, v) => set({ tplEdits: { ...edits, [t.id]: { ...(edits[t.id] ?? {}), [k]: v } } })}
              onAdd={(values, sid) => onAdd(t.id, values, sid)} onCopy={text => onCopy(text, `Copied ${t.file}`)} />}
          </div>);
      })}
      {!shown.length && <p className="side-hint">No template matches “{q.trim()}”.</p>}
    </>
  );
}

/** a template opened: what it does, its settings, what stops it, the file it adds as it will be, Add to the project */
function TemplateBody({ t, lang, sids, taken, own, onSet, onAdd, onCopy }: { t: AsmTemplate; lang: ScriptLang; sids: readonly AsmSidChoice[]; taken: readonly string[]; own: Record<string, string>;
  onSet: (key: string, value: string) => void; onAdd: (values: Record<string, number | string>, sid: string | null) => void; onCopy: (text: string) => void }) {
  const { raw, values, sid, info, bad } = templateState(t, own, sids, taken);
  // (its registers and KERNAL routines as the project writes them, none the program has defined again)
  const hw = useAsmLink(s => s.tplHw), names = useAsmLink(s => s.check?.names);
  const file = useMemo((): AsmTemplateFile | string => {
    try { return asmTemplateFile(t.id, lang, values, sid?.bytes ? { file: sid.file, bytes: sid.bytes } : null, { hw, have: n => names?.get(n) != null }); } catch (e) { return `(${e instanceof Error ? e.message : String(e)})`; }
  }, [t.id, lang, JSON.stringify(values), sid?.key, sid?.bytes, hw, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = typeof file === 'string' ? file : file.text;
  const named = typeof file === 'string' || hw === 'none' ? null : file.include ? 'by name from include/c64-hardware.asm, which the main file imports'
    : file.defined.length ? `by name, defined in it${file.clash ? ` (not from include/c64-hardware.asm: the program defines ${file.clash} itself)` : ''}` : 'by the names the program has';
  return (
    <div className="cl-body at-body">
      <div className="cl-text at-about">{t.about}</div>
      <div className="at-settings" role="group" aria-label={`The settings of ${t.title}`}>
        {t.settings.map(s => (
          <label key={s.key} className="at-setting">
            <span title={s.help}>{s.label}</span>
            {s.kind === 'sid'
              ? <select aria-label={s.label} title={s.help} value={raw(s.key)} onChange={e => onSet(s.key, e.target.value)}>
                {!sids.length && <option value="">(no SID in the library or the project)</option>}
                {sids.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              : <input aria-label={s.label} title={s.help} className={cx(s.kind === 'number' && 'mono at-num')} value={raw(s.key)} onChange={e => onSet(s.key, e.target.value)} spellCheck={false} />}
          </label>))}
        {info && <span className="muted small at-sid">{info.name || sid!.file}{info.author ? ` · ${info.author}` : ''} · {info.songs} song{info.songs === 1 ? '' : 's'} · ${info.location.toString(16).padStart(4, '0')}-${(info.location + info.size - 1).toString(16).padStart(4, '0')}</span>}
      </div>
      {bad.length > 0 && <ul className="at-bad small" aria-label="What stops it">{bad.map((b, i) => <li key={i}><Icon name="warn" size={12} />{b}</li>)}</ul>}
      <p className="muted small at-adds">Adds <span className="mono">{t.file}</span>{sid ? <> (and <span className="mono">{sid.file}</span> beside it)</> : null}, imported by the main file; <span className="mono">jsr {t.init}</span> goes in at the caret{t.frame ? <>; your code goes in <span className="mono">{t.frame}</span></> : null}.
        {' '}Registers and KERNAL routines {named ?? 'as addresses ($d020, $ea31)'} (Settings → Assembler project).</p>
      <pre className="cl-code mono at-preview" aria-label="The file it adds">{preview}</pre>
      <div className="cl-meta small muted"><span>{LANG_TITLE[lang]}, as the project is · {t.file}</span></div>
      <div className="bm-actions">
        <button className="btn small primary" disabled={bad.length > 0} onClick={() => onAdd(values, sid?.key ?? null)}
          title={`Write ${t.file} beside the main file, import it there, and put jsr ${t.init} at the caret`}><Icon name="plus" size={12} />Add to the project</button>
        <button className="btn small" onClick={() => onCopy(preview)} title="Copy the file as it will be"><Icon name="copy" size={12} />Copy</button>
      </div>
    </div>
  );
}
