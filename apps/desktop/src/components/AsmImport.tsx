/* Import (the Assembler, spec 10.7): files of the PC's, and the files on a disk or tape image, put in the project's
 * folder as they are or made what a source uses. Each file is read for what it is (a program, a .sid, a picture, sprites,
 * a charset, labels, bytes as text, a disk or tape image) and gets a choice of what it becomes: as it is, raw bytes, a
 * picture converted (or one of the PC's made a bitmap, sprites or a charset), constants, or a program disassembled by the
 * re-assembler's analysis (in the export worker; unpacked by Sindri first when asked). A source can be made with each
 * that loads it, or that has its bytes as .byte lines in its place. Core asm-import.ts reads and plans them. */
import { useEffect, useMemo, useState } from 'react';
import {
  ASM_IMPORT_PICTURES, ASM_SOURCE, asmImportChoices, asmImportDefault, asmImportImageFiles, asmImportInfo, asmImportPlan, asmImportProgramFiles, h4, isDiskImage, notPacked,
  pictureData, rgbCharset, rgbPicture, rgbSprites, type AsmImportContext, type AsmImportedProgram, type AsmImportFile, type AsmImportInfo, type AsmImportItem,
  type AsmImportOut, type AsmImportPick, type AsmImportSrc, type LibraryColors, type LibraryItem, type Rgba, type ScriptLang, type Settings,
} from '@mimir/core';
import { Icon } from '../lib/icons';
import { LIB_COLORS } from '../lib/library';
import { exportWorker } from '../lib/analysis';
import { unpackBuiltIn } from '../lib/unpack';
import { cx, errorText, fmtBytes } from '../lib/util';
import { LibraryThumb } from './LibraryThumb';
import { Modal } from './Modal';

const kr = typeof window !== 'undefined' ? window.kr : undefined;

/** what Import writes: the files, the one to show, the source made the main file, and what was said of them */
/** (`include`: the sources to put in the program, an #import or .include line each at the end of the main file) */
export interface AsmImportResult { files: AsmImportFile[]; open: string | null; main: string | null; notes: string[]; include: string[] }

export interface AsmImportProps {
  lang: ScriptLang;
  /** how a program disassembled writes the hardware registers and KERNAL routines (Settings → Assembler project) */
  hw: Settings['hwInclude'];
  /** the project's folder, its files and folders (paths in it), the main file, the program's names */
  dir: string;
  paths: ReadonlySet<string>;
  folders: readonly string[];
  main: string | null;
  names: ReadonlySet<string>;
  /** the folder to import into at first (Import here… on a folder of the list); none: each file by its kind */
  folder?: string | null;
  onImport: (r: AsmImportResult) => void;
  onClose: () => void;
}

/** a file to import: what it is, what is chosen for it, and (a file of a disk or tape image) the image's row */
interface Row {
  id: number;
  item: AsmImportItem;
  info: AsmImportInfo;
  pick: AsmImportPick;
  /** the address typed for its block */
  atText: string;
  on: boolean;
  parent: number | null;
  /** (a disassembled program) Sindri unpacks it first; its source becomes the main file */
  unpack: boolean;
  main: boolean;
  note?: string;
}
/** a disassembly: at work, done (with what Sindri said), or failed */
type Prog = { busy: true } | { r: AsmImportedProgram; note: string | null } | { error: string };

const BY_KIND = '\u0000';
let nextId = 1;
const extOf = (n: string) => /\.([^.]+)$/.exec(n)?.[1].toLowerCase() ?? '';
const parseAddr = (s: string): number | null => { const t = s.trim().replace(/^\$|^0x/i, ''); return /^[0-9a-f]{1,4}$/i.test(t) ? parseInt(t, 16) : null; };
const progKey = (r: Row, lang: ScriptLang, hw: Settings['hwInclude']) => `${r.id}:${r.unpack}:${lang}:${hw}`;

/** a picture of the PC's decoded to RGBA (null: not a picture the browser reads, or larger than 4096 × 4096) */
async function decodePicture(bytes: Uint8Array): Promise<Rgba | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    if (bmp.width > 4096 || bmp.height > 4096) { bmp.close(); return null; }
    const cv = new OffscreenCanvas(bmp.width, bmp.height), ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
    bmp.close();
    return { width: d.width, height: d.height, data: d.data };
  } catch { return null; }
}

/** how a program disassembled writes its registers and KERNAL routines, as the project has chosen */
const HW_TEXT: Record<Settings['hwInclude'], string> = { import: 'by name, from include/c64-hardware.asm', inline: 'by name, defined in its sources', none: 'as addresses ($d020, $ffd2)' };

const SRC_LABEL: Record<AsmImportSrc, string> ={ none: 'None', load: 'One that loads the file', bytes: '.byte lines in place of the file' };

export function AsmImport(p: AsmImportProps) {
  const [rows, setRows] = useState<Row[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [into, setInto] = useState<string>(p.folder ?? BY_KIND);
  const [pickError, setPickError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [progs, setProgs] = useState<Map<string, Prog>>(new Map());
  const byId = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows]);
  /** a row is in the list when it is not a file of an image, or its image's files are imported */
  const listed = (r: Row) => r.parent == null || (!!byId.get(r.parent)?.on && byId.get(r.parent)!.pick.as === 'files');
  const set = (id: number, f: (r: Row) => Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...f(r) } : r)));

  const add = async (image: boolean) => {
    setPickError(null);
    let got;
    try { got = await kr?.assemblerPickImport({ dir: p.dir, image }); } catch (e) { setPickError(errorText(e)); return; }
    if (!got) return;
    setReading(true);
    const made: Row[] = [];
    try {
      for (const f of got.files) {
        const rgba = ASM_IMPORT_PICTURES.includes(extOf(f.name)) ? await decodePicture(f.bytes) : null;
        const item: AsmImportItem = { name: f.name, bytes: f.bytes, rgba, inside: f.inside };
        const info = asmImportInfo(item), pick = asmImportDefault(item, info);
        const row: Row = { id: nextId++, item, info, pick, atText: pick.at != null ? `$${h4(pick.at)}` : '', on: true, parent: null, unpack: false, main: false };
        made.push(row);
        if ((info.kind === 'disk' || info.kind === 'tape') && !info.problem) {
          const l = asmImportImageFiles(item);
          if ('files' in l) for (const x of l.files) {
            const it: AsmImportItem = { name: x.name, bytes: x.bytes, from: f.name };
            const inf = asmImportInfo(it), pk = asmImportDefault(it, inf);
            made.push({ id: nextId++, item: it, info: inf, pick: pk, atText: pk.at != null ? `$${h4(pk.at)}` : '', on: x.bytes.length > 0, parent: row.id, unpack: false, main: false, ...(x.note ? { note: x.note } : {}) });
          }
        }
      }
    } finally { setReading(false); }
    if (got.skipped.length) setPickError(`Not read: ${got.skipped.join(', ')}`);
    setRows(rs => [...rs, ...made]);
    if (made.length) setSel(made[0].id);
  };

  // the programs to disassemble: in the export worker, one at a time as they are asked for (Sindri first when asked)
  useEffect(() => {
    for (const r of rows) {
      if (!r.on || !listed(r) || r.pick.as !== 'source') continue;
      const k = progKey(r, p.lang, p.hw);
      if (progs.has(k)) continue;
      setProgs(m => new Map(m).set(k, { busy: true }));
      void (async () => {
        let prg = r.item.bytes, note: string | null = null, entry: number | null = null;
        if (r.unpack) {
          try {
            const img = r.parent != null ? byId.get(r.parent)?.item.bytes ?? null : null;
            const run = await unpackBuiltIn(prg, img && isDiskImage(img) ? img : null);
            if (run.unpacked && run.saved) {
              prg = run.saved.prg; entry = run.saved.basic ? null : run.saved.entry;
              note = `Sindri unpacked it: ${prg.length - 2} bytes from $${h4(prg[0] | (prg[1] << 8))}, started ${run.saved.basic ? 'with RUN' : `at $${h4(run.saved.entry)}`}`;
            } else note = notPacked(run) ? 'Sindri: it is not packed' : `Sindri unpacked nothing (${run.stop.detail || run.stop.reason}): the file as it is`;
          } catch (e) { note = `Sindri: ${errorText(e)}`; }
        }
        try {
          const res = await exportWorker().importProgram(r.item.name, prg, p.lang, entry, p.hw);
          setProgs(m => new Map(m).set(k, { r: res, note }));
        } catch (e) { setProgs(m => new Map(m).set(k, { error: errorText(e) })); }
      })();
    }
  }, [rows, progs, p.lang, p.hw]); // eslint-disable-line react-hooks/exhaustive-deps

  /** what each file writes, planned in the list's order (a name one takes, the next does not) */
  const plans = useMemo(() => {
    const ctx: AsmImportContext = { lang: p.lang, folder: into === BY_KIND ? null : into, main: p.main, taken: new Set([...p.paths].map(x => x.toLowerCase())), names: new Set(p.names) };
    const out = new Map<number, AsmImportOut | 'busy' | 'files'>();
    for (const r of rows) {
      if (!r.on || !listed(r)) continue;
      if (r.pick.as === 'files') { out.set(r.id, 'files'); continue; }
      if (r.pick.as === 'source') {
        const s = progs.get(progKey(r, p.lang, p.hw));
        if (!s || 'busy' in s) { out.set(r.id, 'busy'); continue; }
        if ('error' in s) { out.set(r.id, { files: [], open: null, problem: s.error, note: null }); continue; }
        const o = asmImportProgramFiles(r.item, s.r, ctx);
        out.set(r.id, { ...o, note: [s.note, o.note].filter(Boolean).join('; ') });
        continue;
      }
      out.set(r.id, asmImportPlan(r.item, r.info, r.pick, ctx));
    }
    return out;
  }, [rows, into, progs, p.lang, p.hw, p.main, p.paths, p.names]); // eslint-disable-line react-hooks/exhaustive-deps

  const planned = [...plans.values()].filter((o): o is AsmImportOut => typeof o === 'object');
  const count = planned.reduce((n, o) => n + o.files.length, 0);
  const busy = [...plans.values()].includes('busy');
  const ready = !busy && count > 0;
  /** the sources the import writes that the main file can import: copied ones and those made to load what is imported
   *  (a disassembled program is a program of its own: its sources are not put in this one) */
  const sources = rows.flatMap(r => {
    const o = plans.get(r.id);
    return r.pick.as === 'source' || !o || typeof o !== 'object' ? [] : o.files.filter(f => f.text != null && ASM_SOURCE.test(f.path) && f.path !== p.main).map(f => f.path);
  });
  const [inMain, setInMain] = useState(true);
  const tass = p.lang === '64tass';
  const go = () => {
    if (!ready) return;
    const files: AsmImportFile[] = [], notes: string[] = [];
    let open: string | null = null, main: string | null = null;
    for (const r of rows) {
      const o = plans.get(r.id);
      if (!o || typeof o !== 'object' || !o.files.length) continue;
      files.push(...o.files);
      open ??= o.open;
      if (r.pick.as === 'source' && r.main) main = o.open;
      if (o.note) notes.push(`${r.item.name}: ${o.note}`);
    }
    p.onImport({ files, open, main, notes, include: inMain && p.main && !main ? sources : [] });
  };

  const cur = sel != null ? byId.get(sel) ?? null : null;
  const shown = rows.filter(listed);
  const folders = useMemo(() => [...p.folders].sort((a, b) => a.localeCompare(b)), [p.folders]);
  const mainDir = p.main && p.main.includes('/') ? p.main.slice(0, p.main.lastIndexOf('/') + 1) : '';

  return (
    <Modal title="Import" onClose={p.onClose} className="asm-import" wide>
      <div className="modal-body">
        <div className="ai-add">
          <button className="btn" onClick={() => void add(false)} disabled={reading}><Icon name="doc" size={13} />Files…</button>
          <button className="btn" onClick={() => void add(true)} disabled={reading}><Icon name="disk" size={13} />A disk or tape image…</button>
          <span className="muted small">{reading ? 'Reading…' : 'Programs, pictures (PNG, Koala …), sprites, charsets, SIDs, labels, bytes as text; the files on a D64, G64, D81, TAP or T64'}</span>
        </div>
        {pickError && <p className="small warn-text" role="alert">{pickError}</p>}
        {shown.length
          ? <div className="ai-list" role="list" aria-label="Files to import">
            {shown.map(r => {
              const o = plans.get(r.id);
              const to = !r.on ? 'not imported' : o === 'busy' ? 'disassembling…' : o === 'files' ? `its files, ${rows.filter(x => x.parent === r.id && x.on).length} of ${rows.filter(x => x.parent === r.id).length} below`
                : !o ? '' : o.problem ? o.problem : o.files.length ? `→ ${o.files[0].path}${o.files.length > 1 ? ` + ${o.files.length - 1}` : ''}` : '';
              return (
                <div key={r.id} role="listitem" aria-label={r.item.name} aria-selected={sel === r.id} className={cx('ai-row', sel === r.id && 'on', r.parent != null && 'child', !r.on && 'skip')} onClick={() => setSel(r.id)}>
                  <input type="checkbox" aria-label={`Import ${r.item.name}`} checked={r.on} onClick={e => e.stopPropagation()} onChange={e => set(r.id, () => ({ on: e.target.checked }))} />
                  <span className="ai-name mono" title={r.item.name}>{r.item.name}</span>
                  <span className="ai-what muted small" title={r.info.what}>{r.info.what}</span>
                  <span className={cx('ai-to small', typeof o === 'object' && o.problem && 'warn-text')} title={to}>{to}</span>
                </div>
              );
            })}
          </div>
          : <p className="muted small ai-empty">Choose files to import: each is read for what it is, and you choose what it becomes in the project.</p>}
        {cur && listed(cur) && <Detail row={cur} plan={plans.get(cur.id)} prog={progs.get(progKey(cur, p.lang, p.hw))} lang={p.lang} hw={p.hw} set={f => set(cur.id, f)} />}
        {p.main && sources.length > 0 && <label className="check ai-inmain">
          <input type="checkbox" checked={inMain} onChange={e => setInMain(e.target.checked)} />
          <span>Put {sources.length === 1 ? 'the source' : `the ${sources.length} sources`} in the program: <span className="mono">{tass ? '.include' : '#import'}</span> {sources.length === 1 ? 'a line' : 'lines'} at the end of <span className="mono">{p.main}</span>
            <small className="muted"> ({sources.map(s => s.replace(/^.*\//, '')).join(', ')}; those it imports already are left out)</small></span>
        </label>}
      </div>
      <div className="modal-foot">
        <label className="ai-into small"><span className="muted">Into</span>
          <select aria-label="Into" value={into} onChange={e => setInto(e.target.value)}>
            <option value={BY_KIND}>Each by its kind: sources beside {p.main ?? 'the main file'}, data/, music/, sprites/ …</option>
            <option value="">The project's folder{mainDir ? '' : ' (beside the main file)'}</option>
            {folders.map(f => <option key={f} value={f}>{f}/</option>)}
          </select>
        </label>
        <span className="grow" />
        <button className="btn" onClick={p.onClose}>Cancel</button>
        <button className="btn primary" disabled={!ready} onClick={go}><Icon name="import" size={13} />{busy ? 'Disassembling…' : `Import${count ? ` ${count} file${count === 1 ? '' : 's'}` : ''}`}</button>
      </div>
    </Modal>
  );
}

/** the chosen file: what it becomes, the source made with it, how it is drawn, where its block goes, and what is written */
function Detail({ row: r, plan, prog, lang, hw, set }: { row: Row; plan: AsmImportOut | 'busy' | 'files' | undefined; prog: Prog | undefined; lang: ScriptLang; hw: Settings['hwInclude']; set: (f: (r: Row) => Partial<Row>) => void }) {
  const choices = useMemo(() => asmImportChoices(r.item, r.info), [r.item, r.info]);
  const choice = choices.find(c => c.as === r.pick.as) ?? choices[0];
  const pick = (as: AsmImportPick['as']) => set(x => {
    const c = choices.find(k => k.as === as)!;
    return { pick: { ...x.pick, as, src: c.srcs.includes(x.pick.src) ? x.pick.src : c.srcs[0] ?? 'none' } };
  });
  const at = parseAddr(r.atText);
  const atBad = r.atText.trim() !== '' && at == null;
  const fixedAt = r.info.kind === 'sid' && r.pick.as === 'copy';
  const text = typeof plan === 'object' ? plan.files.find(f => f.text != null)?.text ?? null : null;
  const lines = text ? text.split('\n') : [];
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (r.info.kind !== 'image') { setImg(null); return; }
    const u = URL.createObjectURL(new Blob([r.item.bytes as Uint8Array<ArrayBuffer>]));
    setImg(u);
    return () => URL.revokeObjectURL(u);
  }, [r.item, r.info.kind]);
  const thumb = useThumb(r);

  return (
    <div className="ai-detail" aria-label="The file chosen">
      <div className="ai-head"><b className="mono">{r.item.name}</b><span className="muted small">{r.info.what}{r.item.from ? ` · on ${r.item.from}` : ''}{r.item.inside ? ` · in the project: ${r.item.inside}` : ''}</span></div>
      {(r.info.problem || r.note) && <p className="small warn-text">{r.note ?? r.info.problem}</p>}
      <div className="ai-grid">
        <label className="field"><span>As</span>
          <select aria-label="As" value={choice.as} onChange={e => pick(e.target.value as AsmImportPick['as'])}>
            {choices.map(c => <option key={c.as} value={c.as}>{c.label}</option>)}
          </select>
        </label>
        {choice.mc && <label className="check ai-mc"><input type="checkbox" checked={!!r.pick.mc} onChange={e => set(x => ({ pick: { ...x.pick, mc: e.target.checked } }))} /><span>Multicolour</span></label>}
      </div>
      {choice.srcs.length > 1 && <div className="ab-row" role="radiogroup" aria-label="A source">
        <span className="ab-head">A source</span>
        {choice.srcs.map(s => <label key={s} className="check"><input type="radio" name={`ai-src-${r.id}`} checked={r.pick.src === s} onChange={() => set(x => ({ pick: { ...x.pick, src: s } }))} /><span>{s === 'load' ? `${SRC_LABEL.load} (${r.info.kind === 'sid' && r.pick.as === 'copy' && lang !== '64tass' ? 'LoadSid' : lang === '64tass' ? '.binary' : '.import binary'})` : SRC_LABEL[s]}</span></label>)}
      </div>}
      {r.pick.src !== 'none' && choice.srcs.length > 0 && (fixedAt
        ? <p className="muted small">Music goes where it is played from: its source puts it there.</p>
        : <div className="ab-row"><span className="ab-head">At</span>
          <input className={cx('mono ab-num', atBad && 'bad')} aria-label="Address" value={r.atText} placeholder="$2000" spellCheck={false}
            onChange={e => { const v = e.target.value, a = parseAddr(v); set(x => ({ atText: v, pick: { ...x.pick, at: v.trim() === '' ? null : a ?? x.pick.at } })); }} />
          <span className="muted small">{r.atText.trim() === '' ? 'empty: where the source is imported (aligned as the VIC needs it)' : atBad ? 'an address, $0000-$ffff' : r.info.data?.start != null && at === r.info.data.start ? 'where it loads' : ''}</span>
        </div>)}
      {r.pick.as === 'source' && <div className="ai-checks">
        <label className="check"><input type="checkbox" checked={r.unpack} onChange={e => set(() => ({ unpack: e.target.checked }))} /><span>Unpack it with Sindri first (a packed program's code is its decruncher)</span></label>
        <label className="check"><input type="checkbox" checked={r.main} onChange={e => set(() => ({ main: e.target.checked }))} /><span>Make its source the project's main file (Run and Build build it)</span></label>
        <p className="muted small ai-hw">Registers and KERNAL routines {HW_TEXT[hw]} (Settings → Assembler project).</p>
        {prog && 'busy' in prog && <p className="muted small" role="status">{r.unpack ? 'Unpacking and disassembling…' : 'Disassembling…'}</p>}
      </div>}
      {(img || thumb) && <div className="ai-pics">
        {img && <img src={img} alt="The picture" className="ai-img" />}
        {thumb && <LibraryThumb item={thumb.item} mc={thumb.mc} colors={thumb.colors} per={thumb.per} count={thumb.count} scale={thumb.scale} max={thumb.max} />}
      </div>}
      {typeof plan === 'object' && plan.note && <p className={cx('small', /does not assemble|not read|Sindri unpacked nothing/.test(plan.note) ? 'warn-text' : 'muted')} role="note">{plan.note}</p>}
      {typeof plan === 'object' && plan.problem && <p className="small warn-text" role="alert">{plan.problem}</p>}
      {typeof plan === 'object' && plan.files.length > 0 && <div className="ai-out" aria-label="Written">
        {plan.files.map(f => <div key={f.path} className="small"><span className="mono">{f.path}</span> <span className="muted">{f.text != null ? `${f.text.split('\n').length - 1} lines` : fmtBytes(f.bytes!.length)}</span></div>)}
      </div>}
      {text && <pre className="ai-preview mono small" aria-label="The source">{lines.slice(0, 16).join('\n')}{lines.length > 17 ? `\n… ${lines.length - 17} more lines` : ''}</pre>}
    </div>
  );
}

/** what the chosen file is drawn as: the picture, the sprites or the chars it becomes */
function useThumb(r: Row): { item: Pick<LibraryItem, 'kind' | 'data'>; mc: boolean; colors: LibraryColors; per: number; count: number; scale: number; max: number } | null {
  return useMemo(() => {
    const a = r.pick.as, rgba = r.item.rgba;
    const bitmap = (data: Uint8Array, mc: boolean) => ({ item: { kind: 'bitmaps' as const, data }, mc, colors: LIB_COLORS, per: 1, count: 1, scale: 1, max: 320 });
    if (r.info.kind === 'image' && rgba) {
      if (a === 'koala' || a === 'hires') { const pic = rgbPicture(rgba, a === 'koala'); return bitmap(pictureData(pic), pic.mc); }
      if (a === 'sprites') { const s = rgbSprites(rgba, !!r.pick.mc); return { item: { kind: 'sprites', data: s.bytes }, mc: !!r.pick.mc, colors: { bg: s.bg, fg: s.bytes[63] & 15, mc1: s.colors[1] ?? 1, mc2: s.colors[2] ?? 1 }, per: 8, count: Math.min(16, s.count), scale: 2, max: 400 }; }
      if (a === 'charset') { const c = rgbCharset(rgba, !!r.pick.mc); return { item: { kind: 'chars', data: c.bytes }, mc: !!r.pick.mc, colors: { bg: c.bg, fg: 1, mc1: c.colors[1] ?? 1, mc2: c.colors[2] ?? 1 }, per: 32, count: Math.min(128, c.count), scale: 2, max: 400 }; }
      return null;
    }
    if (r.info.kind === 'picture' && r.info.picture) return bitmap(pictureData(r.info.picture.pic), r.info.picture.pic.mc);
    if (r.info.kind === 'sprites' && r.info.data) return { item: { kind: 'sprites', data: r.info.data.bytes }, mc: !!r.pick.mc, colors: LIB_COLORS, per: 8, count: 16, scale: 2, max: 400 };
    if (r.info.kind === 'charset' && r.info.data) return { item: { kind: 'chars', data: r.info.data.bytes }, mc: !!r.pick.mc, colors: LIB_COLORS, per: 32, count: 128, scale: 2, max: 400 };
    return null;
  }, [r.item, r.info, r.pick.as, r.pick.mc]);
}
