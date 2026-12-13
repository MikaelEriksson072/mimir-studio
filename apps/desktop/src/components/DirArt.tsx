/* Directory art (spec 13.5u): a disk's directory as a C64 lists it, drawn in. The entries are moved up and down,
 * lines with no file behind them (a DEL of no blocks) are put between them, a name's 16 bytes are typed or picked
 * from the PETSCII characters, and the disk's own name and ID are changed the same way. The picture on the left is
 * what LOAD"$",8 and LIST show (core's listing emulation), so a name with a control code in it looks as it will.
 * Nothing is written until Save: the directory then goes to the disk image as it stands here (kr.files, setdir). */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  C64_BACKGROUND, C64_BORDER, C64_TEXT, CONTAINER_KINDS, DIR_ART_LINES, DIR_TYPES, dirArtBytes, dirArtCode, dirArtEnd, dirArtIsLine, dirArtKept, dirArtLine, dirArtLines, dirArtLost, dirArtRow, dirArtScreen, dirArtSpaced, dirArtTwin,
  petsciiToScreen, type ContainerKind, type DirArtRow,
} from '@mimir/core';
import type { FmPlace, FmRequest, FmResult } from '../../shared/ipc';
import { charRom } from '../lib/charrom';
import { builtinFont } from '../lib/gfxview';
import { Icon } from '../lib/icons';
import { C64, hexRgb } from '../lib/palette';
import type { ToastKind } from '../lib/types';
import { cx, errorText } from '../lib/util';
import { builtinLower } from './C64Screen';

interface Dir { name: Uint8Array; id: Uint8Array; rows: DirArtRow[] }
type Target = 'name' | 'id' | number;

async function ask(req: FmRequest): Promise<FmResult> {
  const kr = window.kr;
  if (!kr) return { ok: false, error: 'The file manager works in the desktop app only' };
  try { return await kr.files(req); } catch (e) { return { ok: false, error: errorText(e) }; }
}

/** the screen code a name's byte is drawn with in a listing: a control code as the reversed character quote mode shows */
const cellCode = (b: number): number => petsciiToScreen(b) ?? (b < 0x20 ? b | 0x80 : (b - 0x40) | 0x80);
/** the PETSCII codes that are characters, for the palette, 16 a row: $20-$5f and $a0-$df ($60-$7f and $e0-$ff are
 *  drawn as $c0-$df and $a0-$bf are, so they are left out) */
const PALETTE: number[] = [...Array.from({ length: 0x40 }, (_, i) => 0x20 + i), ...Array.from({ length: 0x40 }, (_, i) => 0xa0 + i)];
/** how many of the screen's 40 columns the picture shows: a listing's 28, or as far as a name's control codes print */
const COLS_MIN = 29;
const hex2 = (n: number) => n.toString(16).padStart(2, '0');
/** what the listing shows of a byte after the name's end, in words: the byte with bit 7 cleared */
const listedAs = (b: number): string => {
  const c = b & 0x7f;
  return c < 0x20 ? 'a control code' : c === 0x20 ? 'a space' : c < 0x5b ? String.fromCharCode(c) : c < 0x60 ? '[£]↑←'[c - 0x5b] : `the character $${hex2(c)}`;
};
const typeText = (r: DirArtRow): string => `${r.closed ? '' : '*'}${DIR_TYPES[r.type] ?? '???'}${r.locked ? '<' : ''}`;
const sameDir = (a: Dir, b: Dir): boolean => a.rows.length === b.rows.length && a.name.every((v, i) => v === b.name[i]) && a.id.every((v, i) => v === b.id[i])
  && a.rows.every((r, i) => dirArtBytes(r).every((v, k) => v === dirArtBytes(b.rows[i])[k]));

/** VICE's character ROM where it is found, else Mimir's own letters: the upper case set or the lower case one */
function useGlyphs(lower: boolean): { glyphs: Uint8Array; rom: boolean | null } {
  const [rom, setRom] = useState<{ bytes: Uint8Array | null; asked: boolean }>({ bytes: null, asked: false });
  useEffect(() => { let on = true; void charRom().then((r) => { if (on) setRom({ bytes: r?.found ? r.bytes : null, asked: true }); }); return () => { on = false; }; }, []);
  const glyphs = useMemo(() => (rom.bytes ? rom.bytes.subarray(lower ? 0x800 : 0, lower ? 0x1000 : 0x800) : lower ? builtinLower() : builtinFont()), [rom.bytes, lower]);
  return { glyphs, rom: rom.asked ? !!rom.bytes : null };
}

/** screen codes drawn on a canvas, `cols` a row, in the C64's colours */
function Chars({ codes, cols, glyphs, colors, fg = C64_TEXT, bg = C64_BACKGROUND, className, label }: { codes: ArrayLike<number>; cols: number; glyphs: Uint8Array; colors?: ArrayLike<number>; fg?: number; bg?: number; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), rows = Math.max(1, Math.ceil(codes.length / cols));
  useEffect(() => {
    const cv = ref.current, ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const img = ctx.createImageData(cols * 8, rows * 8), px = img.data, rgb = C64.map(hexRgb), back = rgb[bg & 15];
    for (let i = 0; i < cols * rows; i++) {
      const code = i < codes.length ? codes[i] : 0x20, ink = rgb[(colors ? colors[i] : fg) & 15], g = (code & 0x7f) * 8, inv = code >= 0x80, cx0 = (i % cols) * 8, cy0 = Math.floor(i / cols) * 8;
      for (let line = 0; line < 8; line++) {
        const bits = glyphs[g + line] ^ (inv ? 0xff : 0);
        for (let x = 0; x < 8; x++) {
          const [r, gg, b] = (bits >> (7 - x)) & 1 ? ink : back, o = ((cy0 + line) * cols * 8 + cx0 + x) * 4;
          px[o] = r; px[o + 1] = gg; px[o + 2] = b; px[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [codes, cols, rows, glyphs, colors, fg, bg]);
  return <canvas ref={ref} className={className} width={cols * 8} height={rows * 8} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export function DirArt({ at, name: fileName, toast, onClose }: { at: FmPlace; name: string; toast: (msg: string, kind?: ToastKind) => void; onClose: (changed: boolean) => void }) {
  const [dir, setDir] = useState<Dir | null>(null), [disk, setDisk] = useState<Dir | null>(null);
  const [meta, setMeta] = useState<{ free: number; room: number; kind: ContainerKind } | null>(null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [cur, setCur] = useState<Target>('name'), [caret, setCaret] = useState(0);
  const [lower, setLower] = useState(false), [text, setText] = useState(''), [centre, setCentre] = useState(true), [leaving, setLeaving] = useState(false);
  const hist = useRef<Dir[]>([]), saved = useRef(false), cells = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const { glyphs, rom } = useGlyphs(lower);

  const read = useCallback(async () => {
    setBusy(true);
    const r = await ask({ op: 'dir', at });
    setBusy(false);
    if (!r.ok || !r.dir) { setError(r.ok ? 'The directory was not read' : r.error); return; }
    const d: Dir = { name: r.dir.name, id: r.dir.id, rows: r.dir.rows.map(dirArtRow) };
    setError(null); setDir(d); setDisk(d); setMeta({ free: r.dir.free, room: r.dir.room, kind: r.dir.kind });
    hist.current = [];
    setCur(c => (typeof c === 'number' && c >= d.rows.length ? 'name' : c));
  }, [at]);
  useEffect(() => { void read(); }, [read]);

  const dirty = !!dir && !!disk && !sameDir(dir, disk);
  /** the directory changed: what it was is kept for Undo */
  const change = (fn: (d: Dir) => Dir) => setDir((d) => { if (!d) return d; hist.current.push(d); if (hist.current.length > 200) hist.current.shift(); return fn(d); });
  const undo = () => { const d = hist.current.pop(); if (d) { setDir(d); setCur(c => (typeof c === 'number' && c >= d.rows.length ? 'name' : c)); } };
  const setRow = (i: number, p: Partial<DirArtRow>) => change(d => ({ ...d, rows: d.rows.map((r, k) => (k === i ? { ...r, ...p } : r)) }));

  /* ---- the bytes of the name, the ID or an entry's name ---- */
  const bytesOf = (d: Dir, t: Target): Uint8Array => (t === 'name' ? d.name : t === 'id' ? d.id : d.rows[t]?.raw ?? new Uint8Array(16));
  const len = cur === 'id' ? 5 : 16;
  const setBytes = (t: Target, b: Uint8Array) => change(d => (t === 'name' ? { ...d, name: b } : t === 'id' ? { ...d, id: b } : { ...d, rows: d.rows.map((r, k) => (k === t ? { ...r, raw: b } : r)) }));
  const put = (code: number) => {
    if (!dir) return;
    const b = bytesOf(dir, cur).slice(), i = Math.min(caret, len - 1);
    b[i] = code;
    // (after the name's end, and in the ID, the listing shows only a byte with no bit 7 as it is: the character's twin
    // from $60-$7f, which is drawn the same, is written in its place)
    if (cur !== 'name' && dirArtLost(b, cur === 'id').includes(i)) b[i] = dirArtTwin(code) ?? code;
    setBytes(cur, b);
    setCaret(c => Math.min(len - 1, c + 1));
  };
  const cut = (from: number) => {
    if (!dir || from < 0) return;
    const b = bytesOf(dir, cur).slice();
    b.copyWithin(from, from + 1);
    b[len - 1] = 0xa0;
    setBytes(cur, b);
  };
  const onCells = (e: KeyboardEvent<HTMLDivElement>) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Tab' || e.key === 'Escape') return;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (ctrl || e.altKey) return;
    e.stopPropagation();
    if (e.key === 'ArrowLeft') { e.preventDefault(); setCaret(c => Math.max(0, c - 1)); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); setCaret(c => Math.min(len - 1, c + 1)); return; }
    if (e.key === 'Home') { e.preventDefault(); setCaret(0); return; }
    if (e.key === 'End') { e.preventDefault(); setCaret(len - 1); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Backspace') { e.preventDefault(); if (caret > 0) { cut(caret - 1); setCaret(c => c - 1); } return; }
    if (e.key === 'Delete') { e.preventDefault(); cut(caret); return; }
    // (Shift+Space is the shifted space a name is padded with: where it stands the listing's name ends)
    const code = e.key === ' ' ? (e.shiftKey ? 0xa0 : 0x20) : dirArtCode(e.key);
    if (code != null) { e.preventDefault(); put(code); }
  };

  /* ---- the entries ---- */
  const step = (by: number) => setCur((c) => {
    const n = dir?.rows.length ?? 0, order: Target[] = ['name', 'id', ...Array.from({ length: n }, (_, i) => i)];
    return order[Math.max(0, Math.min(order.length - 1, order.indexOf(c) + by))];
  });
  const room = meta ? meta.room - (dir?.rows.length ?? 0) : 0;
  const addRows = (rows: DirArtRow[]) => {
    if (!dir || !rows.length) return;
    if (rows.length > room) { toast(`The directory has room for ${meta?.room} entries: ${room} more fit`, 'warn'); return; }
    const after = typeof cur === 'number' ? cur + 1 : 0;
    change(d => ({ ...d, rows: [...d.rows.slice(0, after), ...rows, ...d.rows.slice(after)] }));
    setCur(after + rows.length - 1); setCaret(0);
  };
  const moveRow = (by: number) => {
    if (!dir || typeof cur !== 'number') return;
    const to = cur + by;
    if (to < 0 || to >= dir.rows.length) return;
    change((d) => { const rows = d.rows.slice(); [rows[cur], rows[to]] = [rows[to], rows[cur]]; return { ...d, rows }; });
    setCur(to);
  };
  const removeRow = () => {
    if (!dir || typeof cur !== 'number') return;
    if (!dirArtIsLine(dir.rows[cur])) { toast('A file is behind this entry: remove the file in the file manager (F8), which also gives its blocks back', 'info'); return; }
    change(d => ({ ...d, rows: d.rows.filter((_r, k) => k !== cur) }));
    setCur(c => (typeof c === 'number' ? (dir.rows.length <= 1 ? 'name' : Math.min(c, dir.rows.length - 2)) : c));
  };
  const onList = (e: KeyboardEvent<HTMLDivElement>) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); if (e.altKey) moveRow(e.key === 'ArrowDown' ? 1 : -1); else step(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); removeRow(); return; }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); cells.current?.focus(); }
  };
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); setCaret(c => Math.min(c, cur === 'id' ? 4 : 15)); }, [cur]);

  /* ---- the disk ---- */
  const save = async () => {
    if (!dir || !dirty) return;
    setBusy(true);
    const r = await ask({ op: 'setdir', at, name: dir.name, id: dir.id, rows: dir.rows.map(dirArtBytes) });
    setBusy(false);
    if (!r.ok) { toast(r.error, 'err'); return; }
    saved.current = true;
    toast(`The directory of ${fileName} is written: ${dir.rows.length} entr${dir.rows.length === 1 ? 'y' : 'ies'}`, 'ok');
    await read();
  };
  const validate = async () => {
    if (dirty) { toast('Save or revert the changes first: the disk is validated as it is in its file', 'info'); return; }
    setBusy(true);
    const r = await ask({ op: 'validate', at });
    setBusy(false);
    if (!r.ok) { toast(r.error, 'err'); return; }
    saved.current = true;
    toast(`${fileName} validated: ${(r.did ?? []).slice(0, 4).join('; ')}${(r.did?.length ?? 0) > 4 ? `; and ${r.did!.length - 4} more` : ''}`, 'ok');
    await read();
  };
  const leave = useCallback(() => { if (dirty && !leaving) setLeaving(true); else onClose(saved.current); }, [dirty, leaving, onClose]);
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); if (leaving) setLeaving(false); else leave(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [leave, leaving]);

  const screen = useMemo(() => (dir && meta ? dirArtScreen({ name: dir.name, id: dir.id, rows: dir.rows, free: meta.free }) : null), [dir, meta]);
  const flat = useMemo(() => {
    if (!screen) return null;
    let cols = COLS_MIN;
    for (const r of screen.rows) for (let c = 39; c >= cols; c--) if (r.codes[c] !== 0x20) { cols = c + 1; break; }
    const codes = new Uint8Array(screen.rows.length * cols), colors = new Uint8Array(screen.rows.length * cols);
    screen.rows.forEach((r, y) => { codes.set(r.codes.subarray(0, cols), y * cols); colors.set(r.colors.subarray(0, cols), y * cols); });
    return { codes, colors, cols };
  }, [screen]);
  /** what a row of the picture is: the disk's name, an entry, nothing to pick */
  const targetOf = (y: number): Target | null => {
    const p = screen?.parts[screen.rows[y].part];
    return !p ? null : p.kind === 'header' ? 'name' : p.kind === 'entry' && p.file != null ? p.file : null;
  };

  if (error != null && !dir) {
    return (
      <div className="da-error" role="alert"><p>{error}</p>
        <div><button className="btn small" onClick={() => void read()}>Try again</button> <button className="btn small" onClick={() => onClose(saved.current)}>Back to the files</button></div></div>
    );
  }
  if (!dir || !meta || !screen || !flat) return <p className="fm-note">Reading the directory of {fileName}…</p>;
  const bytes = bytesOf(dir, cur), row = typeof cur === 'number' ? dir.rows[cur] : null;
  // what the listing shows as other characters than the ones written here: after the name's end, and in the ID
  const lost = cur === 'name' ? [] : dirArtLost(bytes, cur === 'id'), end = typeof cur === 'number' ? dirArtEnd(bytes) : len;
  const canKeep = lost.some(i => dirArtTwin(bytes[i]) != null), canSpace = typeof cur === 'number' && bytes[end] === 0xa0;
  const lostText = `${lost.slice(0, 4).map(i => `cell ${i + 1} ($${hex2(bytes[i])})${cur === 'id' ? '' : ` as ${listedAs(bytes[i])}`}`).join(', ')}${lost.length > 4 ? ` and ${lost.length - 4} more` : ''}`;
  const what = cur === 'name' ? 'The disk\'s name' : cur === 'id' ? 'The disk\'s ID and DOS type' : `Entry ${cur + 1}: ${row && dirArtIsLine(row) ? 'a line, no file behind it' : 'a file'}`;
  return (
    <div className="da" aria-label={`The directory of ${fileName}`}>
      <div className="da-head">
        <button className="btn small" onClick={leave} title="Back to the files (Esc)"><Icon name="left" size={13} /> Files</button>
        <b>{fileName}</b><span className="da-sub">{CONTAINER_KINDS[meta.kind].what} · {dir.rows.length} of {meta.room} entries · {meta.free} blocks free</span>
        <span className="grow" />
        <label className="da-check" title="The picture and the characters in the lower case character set (Commodore+Shift on a C64): the same bytes, other shapes"><input type="checkbox" checked={lower} onChange={e => setLower(e.target.checked)} /> Lower case set</label>
        <button className="btn small" disabled={!hist.current.length} onClick={undo} title="Undo the last change (Ctrl+Z)"><Icon name="undo" size={13} /> Undo</button>
        <button className="btn small" disabled={!dirty || busy} onClick={() => { if (disk) { hist.current.push(dir); setDir(disk); setCur('name'); } }} title="The directory as it is on the disk">Revert</button>
        <button className="btn small" disabled={busy} onClick={() => void validate()} title="The disk's BAM worked out again from its files, as the drive's V command: sectors no file has are freed, a file never closed is taken out of the directory. Lines with no file behind them stay">Validate</button>
        <button className="btn small primary" disabled={!dirty || busy} onClick={() => void save()} title="Write the directory to the disk image as it stands here">Save to the disk</button>
      </div>
      {leaving && <div className="da-leave" role="alertdialog" aria-label="Changes not saved">The directory has changes that are not on the disk.
        <button className="btn small primary" onClick={() => void save().then(() => onClose(true))}>Save and go back</button>
        <button className="btn small danger" onClick={() => onClose(saved.current)}>Discard them</button>
        <button className="btn small ghost" onClick={() => setLeaving(false)}>Keep editing</button></div>}
      <div className="da-body">
        <div className="da-screen-col">
          <h4>As a C64 lists it</h4>
          <div className="da-screen" style={{ background: C64[C64_BORDER] }}>
            <div className="da-paper">
              <Chars codes={flat.codes} colors={flat.colors} cols={flat.cols} glyphs={glyphs} label={`The directory of ${fileName} as LOAD"$",8 and LIST show it`} />
              <div className="da-rows">
                {screen.rows.map((_r, y) => { const t = targetOf(y); return <div key={y} className={cx('da-hit', t != null && 'can', t != null && t === cur && 'on')} style={{ height: `${100 / screen.rows.length}%` }} onClick={() => { if (t != null) { setCur(t); cells.current?.focus(); } }} />; })}
              </div>
            </div>
          </div>
          {rom === false && <p className="side-hint">Letters and digits from Mimir's own font, without the graphics characters: VICE's character ROM was not found (Settings → Toolchain → VICE).</p>}
          <p className="side-hint">LOAD"$",8 and LIST: every entry is a line, with its blocks, its name and its type. A line with no file behind it is a DEL of 0 blocks.</p>
        </div>
        <div className="da-list-col">
          <div className="da-tools" role="toolbar" aria-label="Entries">
            <button className="btn tiny" disabled={typeof cur !== 'number' || cur === 0} onClick={() => moveRow(-1)} title="Move the entry up (Alt+↑)">▲ Up</button>
            <button className="btn tiny" disabled={typeof cur !== 'number' || cur >= dir.rows.length - 1} onClick={() => moveRow(1)} title="Move the entry down (Alt+↓)">▼ Down</button>
            <select className="da-add" aria-label="Add a line" value="" disabled={room < 1} onChange={(e) => { const l = DIR_ART_LINES.find(x => x.id === e.target.value); if (l) addRows([dirArtLine(l.raw)]); }}
              title="A new line under the entry chosen: a DEL of 0 blocks with no file behind it">
              <option value="">+ Line…</option>
              {DIR_ART_LINES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <button className="btn tiny" disabled={typeof cur !== 'number' || room < 1} onClick={() => { if (row) addRows([{ ...dirArtLine(row.raw), type: dirArtIsLine(row) ? row.type : 0, closed: dirArtIsLine(row) ? row.closed : true, locked: dirArtIsLine(row) && row.locked, blocks: dirArtIsLine(row) ? row.blocks : 0 }]); }} title="A line with the same name under this one (never a second entry for the same file)">Duplicate</button>
            <button className="btn tiny danger" disabled={!row || !dirArtIsLine(row)} onClick={removeRow} title={row && !dirArtIsLine(row) ? 'A file is behind this entry: remove the file in the file manager (F8)' : 'Remove the line (Delete)'}>Remove</button>
          </div>
          <div className="da-list" role="listbox" aria-label="The directory's entries" tabIndex={0} ref={list} onKeyDown={onList}>
            <div className={cx('da-row head', cur === 'name' && 'on')} role="option" aria-selected={cur === 'name'} aria-label="The disk's name" onClick={() => setCur('name')}>
              <span className="da-n">0</span><Chars codes={Array.from(dir.name, cellCode)} cols={16} glyphs={glyphs} className="da-name" /><span className="da-type">name</span></div>
            <div className={cx('da-row head', cur === 'id' && 'on')} role="option" aria-selected={cur === 'id'} aria-label="The disk's ID" onClick={() => setCur('id')}>
              <span className="da-n" /><Chars codes={Array.from(dir.id, cellCode)} cols={16} glyphs={glyphs} className="da-name" /><span className="da-type">ID</span></div>
            {dir.rows.map((r, i) => (
              <div key={i} className={cx('da-row', cur === i && 'on', dirArtIsLine(r) && 'line', dirArtLost(r.raw).length > 0 && 'lost')} role="option" aria-selected={cur === i} aria-label={`Entry ${i + 1}`} onClick={() => setCur(i)} onDoubleClick={() => cells.current?.focus()}
                title={`${dirArtIsLine(r) ? 'A line: no file behind it' : `A file, from track ${r.track} sector ${r.sector}`}${dirArtLost(r.raw).length ? '. Some of its characters are listed as others: see the picture' : ''}`}>
                <span className="da-n">{r.blocks}</span><Chars codes={Array.from(r.raw, cellCode)} cols={16} glyphs={glyphs} className="da-name" /><span className="da-type">{typeText(r)}</span>
                {!dirArtIsLine(r) && <Icon name="doc" size={11} className="da-file" />}
              </div>
            ))}
          </div>
          <div className="da-text">
            <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={'Text to add as lines,\n16 characters each'} aria-label="Text to add as lines" spellCheck={false} onKeyDown={e => e.stopPropagation()} />
            <div><label className="da-check"><input type="checkbox" checked={centre} onChange={e => setCentre(e.target.checked)} /> Centred</label>
              <button className="btn tiny" disabled={!text.trim() || room < 1} onClick={() => { addRows(dirArtLines(text, centre)); setText(''); }} title="Each line of the text becomes a line of the directory, under the entry chosen">Add as lines</button></div>
          </div>
        </div>
        <div className="da-edit-col">
          <h4>{what}</h4>
          <div className="da-cells" tabIndex={0} ref={cells} onKeyDown={onCells} role="group" aria-label={`${what}: its ${len} bytes`}>
            {Array.from({ length: len }, (_, i) => (
              <button key={i} tabIndex={-1} className={cx('da-cell', i === caret && 'on', bytes[i] === 0xa0 && 'pad', lost.includes(i) && 'lost', i === end && 'end')} onMouseDown={(e) => { e.preventDefault(); setCaret(i); cells.current?.focus(); }}
                title={`Byte ${i + 1}: $${hex2(bytes[i])}${lost.includes(i) ? (cur === 'id' ? ', listed as a BASIC word' : `, listed as ${listedAs(bytes[i])}`) : i === end ? ': the name ends here, and the listing has its closing quote in this place' : ''}`}>
                <Chars codes={[cellCode(bytes[i])]} cols={1} glyphs={glyphs} /><span>{hex2(bytes[i])}</span></button>
            ))}
          </div>
          {lost.length > 0 && (
            <div className="da-lost" role="note" aria-label="Listed as other characters">
              <p>{cur === 'id'
                ? `The ID stands outside the quotes, where LIST takes a byte with bit 7 for a BASIC word: ${lostText} ${lost.length === 1 ? 'is' : 'are'} not listed as drawn here.`
                : `The name ends at cell ${end + 1} (its first ${bytes[end] === 0x22 ? 'quote' : 'shifted space, $a0'}), and a 1541 lists what stands after it with bit 7 cleared: ${lostText}.`}</p>
              <div>
                <button className="btn tiny" disabled={!canKeep} onClick={() => setBytes(cur, dirArtKept(bytes, cur === 'id'))}
                  title={canKeep ? `The same shapes from $60-$7f, which have no bit 7 and are listed as they are ($c2 becomes $62)${cur === 'id' ? '' : '. The name ends where it does'}` : 'These characters have no twin without bit 7: only $c0-$df have one'}>Keep the shapes</button>
                {cur !== 'id' && <button className="btn tiny" disabled={!canSpace} onClick={() => setBytes(cur, dirArtSpaced(bytes))}
                  title={canSpace ? `The shifted spaces before the last character become spaces ($20), so the name is all that is written and nothing stands after its end${row && !dirArtIsLine(row) ? '. LOAD then wants the whole name, or its start and a *' : ''}` : 'The name ends at a quote: nothing after a quote is part of the name'}>Spaces in place of $a0</button>}
              </div>
            </div>
          )}
          <p className="side-hint">Click the cells and type: a letter is its capital, with Shift the graphics character of that key. Shift+Space is the shifted space ($a0) a name ends at; a graphics character typed after it is written as its twin from $60-$7f, since the drive lists what stands there with bit 7 cleared. Or click a character below.</p>
          <div className="da-cell-btns">
            <button className="btn tiny" onClick={() => { const n = [...bytes].reduce((m, b, i) => (b !== 0xa0 ? i + 1 : m), 0), lead = Math.floor((len - n) / 2); if (cur !== 'id' && n < len) { const b = new Uint8Array(len).fill(0xa0); b.fill(0x20, 0, lead); b.set(bytes.subarray(0, n), lead); setBytes(cur, b); } }} disabled={cur === 'id'} title="The name put in the middle of its 16 characters, with spaces before it">Centre</button>
            <button className="btn tiny" onClick={() => { setBytes(cur, new Uint8Array(len).fill(0xa0)); setCaret(0); }} title="All its bytes the shifted space: an empty name">Clear</button>
            <button className="btn tiny" onClick={() => { const b = bytes.slice(); b.fill(bytes[Math.min(caret, len - 1)], caret); setBytes(cur, b); }} title="The character under the caret repeated to the end">Fill to the end</button>
          </div>
          <div className="da-palette" role="group" aria-label="PETSCII characters">
            {PALETTE.map(c => (
              <button key={c} className="da-pal" onMouseDown={(e) => { e.preventDefault(); put(c); cells.current?.focus(); }} title={`$${hex2(c)}`} aria-label={`Character $${hex2(c)}`}><Chars codes={[cellCode(c)]} cols={1} glyphs={glyphs} /></button>
            ))}
          </div>
          {row && typeof cur === 'number' && (
            <div className="da-props">
              <label>Type <select value={row.type} onChange={e => setRow(cur, { type: Number(e.target.value) })} aria-label="The entry's type">
                {DIR_TYPES.map((t, k) => (k < 5 || meta.kind === 'd81' || row.type === 5) && <option key={t} value={k}>{t}</option>)}</select></label>
              <label title="What the listing shows as its blocks: the directory's own number, whatever the file takes">Blocks <input type="number" min={0} max={65535} value={row.blocks} onChange={e => setRow(cur, { blocks: Math.max(0, Math.min(65535, Math.round(Number(e.target.value) || 0))) })} onKeyDown={e => e.stopPropagation()} aria-label="The blocks the listing shows" /></label>
              <label className="da-check" title="A locked file (<) is not scratched by the drive"><input type="checkbox" checked={row.locked} onChange={e => setRow(cur, { locked: e.target.checked })} /> Locked &lt;</label>
              <label className="da-check" title="A file never closed is listed with * and taken out of the directory by Validate"><input type="checkbox" checked={row.closed} onChange={e => setRow(cur, { closed: e.target.checked })} /> Closed</label>
              {!dirArtIsLine(row) && <p className="side-hint">A file is behind this entry (track {row.track}, sector {row.sector}): its name, type and blocks here are what the listing shows. The file's bytes are not touched; LOAD finds it by the name as it is written here.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
