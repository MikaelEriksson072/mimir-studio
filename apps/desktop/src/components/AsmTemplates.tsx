/* The Assembler's templates (spec 10.8), a tab of Macros and code beside Macros, Code and Re-assembler: ready-made code
 * (asm-templates.ts) - a raster IRQ, a stable raster IRQ, a sprite multiplexer, a scroller, music in an IRQ, a macro that plays a .sid, one that plays
 * an animation of sprites exported from Paint, and a viewer
 * for the pictures of each graphics mode (those Convert picture in Files writes) - each a row as the libraries' items
 * are. A click opens one: what it does, its settings, what stops it, the file it adds as it will be; Add to the project
 * (or a double-click on its row) writes the file beside the main file, imports it there and puts the call of its init at
 * the caret. */
import { useEffect, useMemo, useRef } from 'react';
import { ASM_TEMPLATES, asmTemplateFile, asmTemplateSid, CONV_FORMATS, CONV_MODES, convRgba, LANG_TITLE, pictureFileMode, pictureFilesOf, readPictureFile, readSpriteAnim, type ConvPicture, type AsmTemplate, type AsmTemplateFile, type AsmTemplateId, type ScriptLang } from '@mimir/core';
import { animText } from '../lib/anim-text';
import { tuneSidsText } from '../lib/c64-sids';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { useAsmLink, type AsmInputChoice } from '../store/asmlink';
import { useCodeLib } from '../store/codelib';

/** a number as the settings take it: $hex, %binary or decimal; NaN when it is none */
const numberOf = (s: string): number => {
  const t = s.trim();
  return /^\$[0-9a-f]+$/i.test(t) ? parseInt(t.slice(1), 16) : /^%[01]+$/.test(t) ? parseInt(t.slice(1), 2) : /^\d+$/.test(t) ? parseInt(t, 10) : NaN;
};

/** what a template can take in: the SIDs for the music, the animations for the macro that plays one, for a viewer the pictures
 *  of its mode; null: it takes no file */
export const inputsOf = (t: AsmTemplate, sids: readonly AsmInputChoice[], pictures: readonly AsmInputChoice[], anims: readonly AsmInputChoice[]): readonly AsmInputChoice[] | null =>
  (t.picture ? pictures.filter(p => pictureFileMode(p.file, p.bytes) === t.picture) : t.settings.some(s => s.kind === 'sid') ? sids : t.settings.some(s => s.kind === 'anim') ? anims : null);

/** a template's settings as typed (`own`; missing: its own values) read: the text of each, the values, the file chosen
 *  (`inputs`: what it can take in) and what it is, whether the project has the template already (`there`), what stops
 *  it being added */
export function templateState(t: AsmTemplate, own: Readonly<Record<string, string>>, inputs: readonly AsmInputChoice[] | null, taken: readonly string[]) {
  const isFile = (k: string) => k === 'sid' || k === 'picture' || k === 'anim';
  const first = (k: string) => { const s = t.settings.find(x => x.key === k)!; return s.kind === 'number' ? (s.hex ? `$${Number(s.value).toString(16)}` : String(s.value)) : isFile(s.kind) ? (inputs?.[0]?.key ?? '') : String(s.value); };
  // (a file chosen that is there no more, a picture of the project's removed: the first)
  const raw = (k: string) => (own[k] != null && !(isFile(k) && inputs && !inputs.some(x => x.key === own[k])) ? own[k] : first(k));
  const values: Record<string, number | string> = {}, bad: string[] = [];
  for (const s of t.settings) {
    const r = raw(s.key);
    if (s.kind === 'number') {
      const n = numberOf(r);
      if (!Number.isFinite(n) || (s.min != null && n < s.min) || (s.max != null && n > s.max)) bad.push(`${s.label}: ${s.min ?? 0}-${s.max ?? '…'} ($hex, %binary or decimal)`);
      else values[s.key] = n;
    } else values[s.key] = r;
  }
  const moves = t.id === 'spriteanim', music = !t.picture && !moves && !!inputs, there = taken.includes(t.file);
  const input = inputs?.find(x => x.key === raw(moves ? 'anim' : music ? 'sid' : 'picture')) ?? null;
  const info = music && input?.bytes ? asmTemplateSid(input.bytes) : null;
  const pic = t.picture && input?.bytes ? readPictureFile(input.file, input.bytes) : null;
  const anim = moves && input?.bytes ? readSpriteAnim(input.bytes) : null;
  if (music && !input) bad.push('Choose the SID: the library has none yet, nor the project');
  else if (moves && !input) bad.push('No animation yet: draw one in Paint and save it with Export… → Sprite animation, or choose a file (.msan)');
  else if (t.picture && !input) bad.push(`No ${CONV_MODES[t.picture].label} picture yet: convert one in Files (Convert picture…), or choose a file: ${pictureFilesOf(t.picture)}`);
  else if (input && !input.bytes) bad.push(`${input.file} is being read`);
  else if (music && !info) bad.push(`${input!.file} is no SID (a PSID or RSID file)`);
  else if (pic && 'problem' in pic) bad.push(pic.problem);
  else if (moves && !anim) bad.push(`${input!.file} is no sprite animation: Paint makes one with Export… → Sprite animation`);
  // (a viewer's file is written anew with another picture: the pictures are looked at one after another)
  if (there && !t.picture) bad.push(`${t.file} is in the project already: rename or remove it to add the template again`);
  return { raw, values, input, info, anim, pic: pic && !('problem' in pic) ? pic : null, there, bad };
}

/** the templates the search finds (in the title, what it does, its file, its routines) */
export function templatesMatching(q: string): AsmTemplate[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return ASM_TEMPLATES.filter(t => { const s = `${t.title} ${t.about} ${t.file} ${t.init} ${t.frame ?? ''} ${t.each ?? ''}`.toLowerCase(); return words.every(w => s.includes(w)); });
}

/** the Templates in the list of Macros and code (its rows: the list is the view's): a row each, the one open with its
 *  settings and its file */
export function TemplateList({ lang, q, onAdd, onCopy }: { lang: ScriptLang; q: string;
  /** a template added to the project (its settings, the file chosen: its key) */
  onAdd: (id: AsmTemplateId, values: Record<string, number | string>, input: string | null) => void;
  onCopy: (text: string, what: string) => void }) {
  const { tplOpen: open, tplEdits: edits, set } = useCodeLib();
  const sids = useAsmLink(s => s.tplSids), pictures = useAsmLink(s => s.tplPictures), anims = useAsmLink(s => s.tplAnims), taken = useAsmLink(s => s.tplTaken);
  const shown = useMemo(() => templatesMatching(q), [q]);
  const add = (t: AsmTemplate) => {
    const st = templateState(t, edits[t.id] ?? {}, inputsOf(t, sids, pictures, anims), taken);
    if (st.bad.length) { set({ tplOpen: t.id }); return; }
    onAdd(t.id, st.values, st.input?.key ?? null);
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
            {on && <TemplateBody t={t} lang={lang} inputs={inputsOf(t, sids, pictures, anims)} taken={taken} own={edits[t.id] ?? {}}
              onSet={(k, v) => set({ tplEdits: { ...edits, [t.id]: { ...(edits[t.id] ?? {}), [k]: v } } })}
              onAdd={(values, input) => onAdd(t.id, values, input)} onCopy={text => onCopy(text, `Copied ${t.file}`)} />}
          </div>);
      })}
      {!shown.length && <p className="side-hint">No template matches “{q.trim()}”.</p>}
    </>
  );
}

/** the picture chosen, as the C64 shows it (two frames blended) */
function Shown({ picture, label }: { picture: ConvPicture; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const img = convRgba(picture);
    ref.current?.getContext('2d')?.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  }, [picture]);
  return <canvas ref={ref} className="at-picture" width={320} height={200} role="img" aria-label={label} />;
}

/** a template opened: what it does, its settings, what stops it, the file it adds as it will be, Add to the project */
function TemplateBody({ t, lang, inputs, taken, own, onSet, onAdd, onCopy }: { t: AsmTemplate; lang: ScriptLang; inputs: readonly AsmInputChoice[] | null; taken: readonly string[]; own: Record<string, string>;
  onSet: (key: string, value: string) => void; onAdd: (values: Record<string, number | string>, input: string | null) => void; onCopy: (text: string) => void }) {
  const { raw, values, input, info, anim, pic, there, bad } = templateState(t, own, inputs, taken);
  // (drawn again only for another picture)
  const picture = useMemo(() => pic?.picture ?? null, [input?.file, input?.bytes]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (kind: 'picture' | 'anim') => { const key = await useAsmLink.getState().tplPick(kind); if (key) onSet(kind, key); };
  // (its registers and KERNAL routines as the project writes them, none the program has defined again)
  const hw = useAsmLink(s => s.tplHw), names = useAsmLink(s => s.check?.names);
  const file = useMemo((): AsmTemplateFile | string => {
    try { return asmTemplateFile(t.id, lang, values, input?.bytes ? { file: input.file, bytes: input.bytes } : null, { hw, have: n => names?.get(n) != null }); } catch (e) { return `(${e instanceof Error ? e.message : String(e)})`; }
  }, [t.id, lang, JSON.stringify(values), input?.key, input?.bytes, hw, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = typeof file === 'string' ? file : file.text;
  // (an animation's numbers that do not go together: where its graphics would lie, more sprites than there are)
  const stops = anim && !bad.length && typeof file === 'string' ? [file.slice(1, -1)] : bad;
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
                {!inputs?.length && <option value="">(no SID in the library or the project)</option>}
                {inputs?.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              : s.kind === 'picture' || s.kind === 'anim'
              ? <span className="at-file">
                <select aria-label={s.label} title={s.help} value={raw(s.key)} onChange={e => onSet(s.key, e.target.value)}>
                  {!inputs?.length && <option value="">{s.kind === 'anim' ? '(none exported from Paint yet, nor in the project)' : '(none converted yet, nor in the project or the library)'}</option>}
                  {inputs?.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
                <button type="button" className="btn small" title={s.kind === 'anim' ? 'Choose an animation\'s file (.msan)' : `Choose a picture's file: ${pictureFilesOf(t.picture!)}`} onClick={e => { e.preventDefault(); void pick(s.kind as 'picture' | 'anim'); }}>File…</button>
              </span>
              : <input aria-label={s.label} title={s.help} className={cx(s.kind === 'number' && 'mono at-num')} value={raw(s.key)} onChange={e => onSet(s.key, e.target.value)} spellCheck={false} />}
          </label>))}
        {info && <span className="muted small at-sid">{info.name || input!.file}{info.author ? ` · ${info.author}` : ''} · {info.songs} song{info.songs === 1 ? '' : 's'} · ${info.location.toString(16).padStart(4, '0')}-${(info.location + info.size - 1).toString(16).padStart(4, '0')}{info.sids.length > 1 ? ` · ${tuneSidsText(info.sids)}` : ''}</span>}
        {anim && <span className="muted small at-sid">{animText(anim)}</span>}
        {pic && picture && <span className="at-shown"><Shown picture={picture} label={`${input!.file} as a C64 shows it`} />
          <span className="muted small">{CONV_FORMATS[pic.format].label} · {CONV_MODES[picture.mode].what}</span></span>}
      </div>
      {stops.length > 0 && <ul className="at-bad small" aria-label="What stops it">{stops.map((b, i) => <li key={i}><Icon name="warn" size={12} />{b}</li>)}</ul>}
      <p className="muted small at-adds">{t.picture && there ? <>Writes <span className="mono">{t.file}</span> anew, for this picture: changes you have made in it go; its call stays where it is</> : <>Adds <span className="mono">{t.file}</span>{input ? <> (and <span className="mono">{input.file}</span>{t.picture || anim ? '' : ' beside it'})</> : null}, imported by the main file; <span className="mono">jsr {t.init}</span> goes in at the caret</>}{t.frame ? <>; your code goes in <span className="mono">{t.frame}</span></> : null}{t.each ? <>; <span className="mono">jsr {t.each}</span> once a frame plays it</> : null}.
        {' '}Registers and KERNAL routines {named ?? 'as addresses ($d020, $ea31)'} (Settings → Assembler project).</p>
      <pre className="cl-code mono at-preview" aria-label="The file it adds">{preview}</pre>
      <div className="cl-meta small muted"><span>{LANG_TITLE[lang]}, as the project is · {t.file}</span></div>
      <div className="bm-actions">
        <button className="btn small primary" disabled={stops.length > 0} onClick={() => onAdd(values, input?.key ?? null)}
          title={t.picture && there ? `Write ${t.file} anew, with this picture in place of the one it shows` : `Write ${t.file} beside the main file, import it there, and put jsr ${t.init} at the caret`}><Icon name={t.picture && there ? 'image' : 'plus'} size={12} />{t.picture && there ? 'Show this picture instead' : 'Add to the project'}</button>
        <button className="btn small" onClick={() => onCopy(preview)} title="Copy the file as it will be"><Icon name="copy" size={12} />Copy</button>
      </div>
    </div>
  );
}
