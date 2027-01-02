/* What goes in the library from the program (spec 10.6), before it has its name: a music block as a .sid, sprites, a
 * charset, a bitmap with the memory its colours are looked for in. Add to library's dialog starts from it, and so does
 * the MCP tool library_add (lib/mcp-library.ts), so both add the same files. Pure, so the tests share it. */
import {
  charsetFile, lohiWords, looksLikeColours, asmBlockMarks, asmLineSpans, asmLabel, asmTypeTarget, commentLabelAt, findBlock, findPictureColors, flatColors, h4, musicSidFile, picture, pictureData, spaceAddr, spriteFile,
  type Addr, type AsmScriptBlock, type AsmCheck, type AsmDataAs, type AsmTypeTarget, type ScriptLang, type AnalysisResult, type Block, type C64Picture, type LibraryColors, type LibraryDigi, type LibraryItem, type LibraryKind, type LibrarySource, type MusicPlayData, type PictureColorsAt, type PictureFormat, type RenderResult,
} from '@mimir/core';
import { blockMc, spritePairColors } from './gfxlines';
import { libraryKindOf, libraryTableKindOf } from './library';

/** a bitmap for the library: its bytes, the 64 KB they are in (to take its screen and colour RAM from), where its
 *  colours are found there (multicolour or hires), and the formats Settings picks */
export interface PictureDraft {
  bitmap: Uint8Array;
  /** the bitmap's address, and the memory around it (64 KB, as the C64 has it) */
  at: Addr;
  mem: Uint8Array;
  find: (mc: boolean) => PictureColorsAt;
  formats: { mc: PictureFormat; hires: PictureFormat };
}

/** what is to go in the library: the file's bytes as written (a .sid, raw sprites, a charset with its load address),
 *  the bytes the preview draws (a .sid's whole; sprites and a charset without the load address), its name and source;
 *  a bitmap's file is made from `pic` (draftPicture) */
export interface LibraryDraft {
  kind: LibraryKind;
  bytes: Uint8Array;
  data: Uint8Array;
  name: string;
  from: LibrarySource;
  mc?: boolean;
  colors?: LibraryColors;
  digi?: LibraryDigi;
  busy?: [number, number][];
  pic?: PictureDraft;
  /** a colour table's colours a row, how a table's values are written (what the dialog starts at), and its bytes */
  row?: number;
  as?: AsmDataAs;
  table?: TableDraft;
}

/** a table's bytes, for the dialog to choose from: as the program has them (null: nothing is loaded there), and as the
 *  machine being debugged has them now (null: nothing is debugged) */
export interface TableDraft { file: Uint8Array | null; live: Uint8Array | null; show: 'file' | 'live' }

/** what a draft is made with: the analysis and the source, where bytes were taken from, a music block as it plays
 *  (`dg`: it is a sample player's), the colours the Graphics tab draws in, and the picture formats of the settings */
export interface DraftEnv {
  A: AnalysisResult;
  R: RenderResult;
  source: (start: Addr, end: Addr) => LibrarySource;
  music: (b: Block) => { d: MusicPlayData; name: string; dg?: unknown };
  colors: LibraryColors;
  formats: { mc: PictureFormat; hires: PictureFormat };
}

/** bytes taken as characters, sprites or a bitmap whatever block they are in (a selection the Graphics tab draws, a
 *  range a client names), drawn so; `bitmap`: a bitmap's 8000 bytes when they are not the memory's own (a part of
 *  one); `colorMem`: where the Graphics tab takes a bitmap's colours from */
export interface DraftGfx { start: Addr; end: Addr; kind: 'chars' | 'sprites' | 'bitmap'; mc: boolean; colors: LibraryColors; bitmap?: Uint8Array; colorMem?: { screen: Addr | null; color: Addr | null } }

/** The block at `at` (a music, sprite, charset or bitmap block), or the bytes of `gfx`, as what goes in the library;
 *  null: there is nothing there that does. */
export function libraryDraft(env: DraftEnv, at: Addr | null | undefined, gfx?: DraftGfx): LibraryDraft | null {
  const { A, R } = env;
  const b = gfx ? null : at != null ? findBlock(A.blocks, at) : null;
  const kind: LibraryKind | null = gfx ? (gfx.kind === 'bitmap' ? 'bitmaps' : gfx.kind) : b ? libraryKindOf(b.type) : null;
  if (!kind || (!b && !gfx)) return null;
  const start = gfx ? gfx.start : b!.start, end = gfx ? gfx.end : b!.end;
  const from = env.source(start, end);
  if (kind === 'bitmaps') {
    // the 64 KB the bitmap is in (a cartridge bank's own), its screen and colour RAM looked for there: bytes loaded
    // that are no code
    const base = start - spaceAddr(start), at64 = spaceAddr(start);
    const mem = A.mem.subarray(base, base + 0x10000);
    const ok = (s: Addr, e: Addr) => { for (let a = s; a < e; a++) { const w = base + a; if (A.owner[w] < 0 || findBlock(A.blocks, w)?.type === 'code') return false; } return true; };
    const screens = A.blocks.filter(x => x.type === 'screen' && x.start >= base && x.start < base + 0x10000).map(x => x.start - base);
    // (a part of a bitmap drawn in the Graphics tab: its 8000 bytes with only that part's)
    const bitmap = gfx?.bitmap ?? A.mem.slice(start, Math.min(end, start + 8000));
    const label = R.labels.get(start)?.name ?? `bitmap_${h4(at64)}`;
    const mc = gfx ? gfx.mc : blockMc(A, b!);
    // the Graphics tab's colours from memory (14.5, Färgerna i minnet), in the bitmap's 64 KB, for the mode it draws in:
    // the picture has them, as it is drawn there
    const in64 = (a: Addr | null | undefined) => (a != null && a >= base && a + 1000 <= base + 0x10000 ? a - base : null);
    const set = gfx?.colorMem ? { screen: in64(gfx.colorMem.screen), color: in64(gfx.colorMem.color) } : null;
    const setFor = (m: boolean) => (set && m === gfx!.mc && (set.screen != null || (m && set.color != null)) ? { screen: set.screen, color: m ? set.color : null, bg: null, by: 'set' as const } : null);
    return { kind, bytes: bitmap, data: bitmap, name: label, from, mc, colors: gfx ? gfx.colors : { ...env.colors },
      pic: { bitmap, at: at64, mem, find: m => setFor(m) ?? findPictureColors(mem, at64, m, ok, screens, (A.vic.colorRam ?? []).filter(c => c >= base && c < base + 0x10000).map(c => c - base)), formats: env.formats } };
  }
  if (kind === 'sid') {
    const { d, name, dg } = env.music(b!);
    const sid = musicSidFile(d, name);
    return { kind, bytes: sid, data: sid, name, from, ...(dg && d.digi && d.play === 0 ? { digi: d.digi, ...(d.busy?.length ? { busy: d.busy.map(([s, e]): [number, number] => [s, e]) } : {}) } : {}) };
  }
  const raw = A.mem.slice(start, end);
  const bytes = kind === 'chars' ? charsetFile(raw, spaceAddr(start)) : spriteFile(raw);
  const label = R.labels.get(start)?.name ?? `${kind === 'chars' ? 'charset' : 'sprites'}_${h4(spaceAddr(start))}`;
  const mc = gfx ? gfx.mc : blockMc(A, b!);
  // sprites in the colours given them in the inspector, else (and a charset) the Graphics tab's
  const own = !gfx && b!.type === 'sprite' ? b!.props.colors : undefined;
  return { kind, bytes, data: kind === 'chars' ? raw : bytes, name: label, from, mc, colors: gfx ? gfx.colors : own ? spritePairColors(own, mc) : { ...env.colors } };
}

/** how a bitmap's picture is made: multicolour or hires, where its screen matrix and (multicolour) colour RAM are in
 *  the draft's memory (null: nowhere, one colour), the background, and the colours used where there is none */
export interface PictureSet extends LibraryColors { mc: boolean; screen: Addr | null; color: Addr | null }

/** a bitmap's picture as the library keeps it: its screen and colour RAM from memory, or one set of colours */
export function draftPicture(p: PictureDraft, s: PictureSet): C64Picture {
  const flat = flatColors(s.mc, s), col = s.mc ? s.color : null;
  return picture({ mc: s.mc, bitmap: p.bitmap, screen: s.screen != null ? p.mem.subarray(s.screen, s.screen + 1000) : flat.screen, color: col != null ? p.mem.subarray(col, col + 1000) : flat.color, bg: s.bg });
}

/** what the Graphics tab gives of a selection, as bytes of the analysis; `g`: an address of the bank it shows as the analysis has it */
export const gfxDraft = (g: (a: Addr) => Addr, r: { start: Addr; end: Addr }, kind: DraftGfx['kind'], mc: boolean, colors: LibraryColors, bitmap?: Uint8Array, mem?: NonNullable<DraftGfx['colorMem']>): DraftGfx => ({
  start: g(r.start), end: g(r.end), kind, mc, colors: { ...colors }, ...(bitmap ? { bitmap } : {}), ...(mem ? { colorMem: { screen: mem.screen != null ? g(mem.screen) : null, color: mem.color != null ? g(mem.color) : null } } : {}),
});
/** a draft as Paint opens it (spec 10.12): a bitmap in the colours the dialog begins with (null: it is no picture) */
export function draftThing(d: LibraryDraft): Pick<LibraryItem, 'kind' | 'name' | 'data' | 'mc' | 'colors'> | null {
  if (d.kind !== 'bitmaps' && d.kind !== 'chars' && d.kind !== 'sprites') return null;
  const mc = !!d.mc, c = d.colors ?? { bg: 0, fg: 1, mc1: 11, mc2: 12 };
  if (!d.pic) return { kind: d.kind, name: d.name, data: d.data, mc, colors: c };
  const f = d.pic.find(mc);
  return { kind: d.kind, name: d.name, data: pictureData(draftPicture(d.pic, { ...c, mc, screen: f.screen, color: f.color, bg: f.bg ?? c.bg })), mc };
}

/** the draft of a table: its bytes from the program or the machine (`show`), what it is taken as when nothing says it
 *  (colours when every byte is one, else values) */
function tableOf(t: TableDraft, kind: 'colours' | 'tables' | null, o: { name: string; from: LibrarySource; row?: number; as?: AsmDataAs }): LibraryDraft | null {
  const data = (t.show === 'live' ? t.live ?? t.file : t.file ?? t.live);
  if (!data?.length) return null;
  const k = kind ?? (looksLikeColours(data) ? 'colours' : 'tables');
  return { kind: k, bytes: data, data, name: o.name, from: o.from, ...(o.row && o.row < data.length ? { row: o.row } : {}), ...(o.as && o.as !== 'bytes' ? { as: o.as } : {}), table: t };
}

/** Bytes as a table for the library (spec 10.6, Färgtabeller och tabeller), from the re-assembler's listing or the Memory
 *  tab: a block of values whole (a low/high table with its other half, as words), or the bytes `start`-`end`. `live`: reads
 *  the memory of the machine being debugged at the addresses the analysis has (null: not that memory); `show`: the bytes the dialog starts at.
 *  Null: there are no bytes. */
export function tableDraft(env: Pick<DraftEnv, 'A' | 'R' | 'source'>, r: { start: Addr; end: Addr }, o: { live?: ((a: Addr, n: number) => Uint8Array | null) | null; show?: 'file' | 'live' } = {}): LibraryDraft | null {
  const { A, R } = env, { start, end } = r;
  if (end <= start) return null;
  const b = findBlock(A.blocks, start), inside = !!b && start >= b.start && end <= b.end, kind = inside ? libraryTableKindOf(b) : null;
  const lt = inside && b!.type === 'lohi' ? A.lohiTabs.get(b!.start) : undefined;
  let loaded = false;
  for (let a = start; a < end && !loaded; a++) loaded = A.owner[a] >= 0;
  const take = (read: (a: Addr, n: number) => Uint8Array | null): Uint8Array | null => {
    const n = end - start;
    if (!lt) return read(start, n);
    const lo = read(lt.lo + (start - b!.start), n), hi = read(lt.hi + (start - b!.start), n);
    return lo && hi ? lohiWords(lo, hi) : null;
  };
  const live = o.live ? take(o.live) : null;
  const t: TableDraft = { file: loaded ? take((a, n) => A.mem.slice(a, a + n)) : null, live, show: live && (o.show === 'live' || !loaded) ? 'live' : 'file' };
  const as: AsmDataAs = lt ? 'lohi' : inside && b!.type === 'words' ? 'words' : 'bytes';
  const name = R.labels.get(lt ? lt.lo + (start - b!.start) : start)?.name ?? `${kind === 'colours' ? 'colours' : 'table'}_${h4(spaceAddr(start))}`;
  // (the name of a pair of tables: without the half it was read from)
  return tableOf(t, kind, { name: lt ? name.replace(/_(?:lo|hi|low|high)$/i, '') || name : name, from: env.source(start, end), as, ...(inside && b!.props.row ? { row: b!.props.row } : {}) });
}

/** The lines `t` of an Assembler source as a table for the library: the bytes they write as the check has them, and as
 *  the debugged machine has them (`live`); `text`: the source, for the name the lines have and to see words. Null: the
 *  lines write nothing, or write in more than one place. */
export function asmTableDraft(check: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, t: Pick<AsmTypeTarget, 'file' | 'from' | 'to' | 'kind' | 'colours'>, o: { text: string; lang: ScriptLang; project?: string | null; live?: Uint8Array | null }): LibraryDraft | null {
  const spans = asmLineSpans(check).get(t.file), lines = o.text.replace(/\r\n?/g, '\n').split('\n');
  let start = Infinity, end = -1, bytes = 0, words = true, first = 0;
  for (let l = t.from; l <= t.to; l++) {
    const s = spans?.get(l);
    if (!s || s.end <= s.start) continue;
    first ||= l;
    start = Math.min(start, s.start); end = Math.max(end, s.end); bytes += s.end - s.start;
    if (!/(?:^|\s)\.(?:word|wo|fillword|sint|addr)\b/i.test(lines[l - 1] ?? '')) words = false;
  }
  if (end <= start || bytes !== end - start) return null;
  const take = (mem: Uint8Array) => mem.slice(start, end);
  // (the label over the lines, or on their first one)
  const label = commentLabelAt(o.text, t.from, o.lang);
  const name = label && lines.slice(t.from - 1, first).some(x => x.includes(label)) ? label : `table_${h4(start)}`;
  const kind = t.colours ? 'colours' : t.kind === 'table' || words ? 'tables' : null;
  return tableOf({ file: take(check.asm.mem), live: o.live ? take(o.live) : null, show: 'file' }, kind, {
    name: asmLabel(name), from: { ...(o.project ? { project: o.project } : {}), file: t.file, start, end }, as: words ? 'words' : 'bytes', ...(t.colours?.row ? { row: t.colours.row } : {}),
  });
}

/** the graphics of a script block as the caller makes a draft of them: their addresses, what they are, and how their mark
 *  says they are drawn (null: it does not) */
export interface AsmGfxPart { start: Addr; end: Addr; kind: 'sprites' | 'chars' | 'bitmaps'; mc: boolean | null }

/** What a script block of an Assembler source has written, each output that is something the library keeps (spec 10.7,
 *  Skriptblock → Till biblioteket): sprites, chars and bitmaps (`gfx` makes those), tables and colours; low and high
 *  bytes in two tables are one, as words. Screens, texts, code and numbers have no place in the library. `text`: the
 *  block's source as the check has read it. */
export function asmScriptDrafts(check: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, b: Pick<AsmScriptBlock, 'file' | 'line' | 'last'>, o: { text: string; lang: ScriptLang; project?: string | null; live?: Uint8Array | null; gfx: (p: AsmGfxPart) => LibraryDraft | null }): LibraryDraft[] {
  const marks = asmBlockMarks([{ path: b.file, text: o.text }]).marks, spans = asmLineSpans(check).get(b.file), lines = o.text.split(/\r?\n/);
  const out: LibraryDraft[] = [];
  for (const m of marks) {
    if (m.line <= b.line || m.end > b.last) continue;
    const labels: { name: string; line: number }[] = [];
    for (let l = m.line + 1; l < m.end; l++) { const x = /^([A-Za-z_][\w.]*):?\s*(?:(?:\/\/|;).*)?$/.exec(lines[l - 1]); if (x) labels.push({ name: x[1], line: l }); }
    if (m.kind === 'sprite' || m.kind === 'charset' || m.kind === 'bitmap') {
      let start = Infinity, end = -1;
      for (let l = m.line; l <= m.end; l++) { const s = spans?.get(l); if (s && s.end > s.start) { start = Math.min(start, s.start); end = Math.max(end, s.end); } }
      const d = end > start ? o.gfx({ start, end, kind: m.kind === 'sprite' ? 'sprites' : m.kind === 'charset' ? 'chars' : 'bitmaps', mc: m.props.mc ?? null }) : null;
      if (d) out.push({ ...d, name: labels[0]?.name ?? d.name, from: { ...(o.project ? { project: o.project } : {}), file: b.file, start, end } });
      continue;
    }
    if (m.kind !== 'table' && m.kind !== 'data' && m.kind !== 'words') continue;
    const t = asmTypeTarget(o.text, b.file, m.line, null, marks);
    if (!t) continue;
    const [lo, hi] = labels, stem = labels.length === 2 && lo.name.endsWith('_lo') && hi.name === `${lo.name.slice(0, -2)}hi` ? lo.name.slice(0, -3) : '';
    if (stem) {
      const half = (from: number, to: number) => asmTableDraft(check, { ...t, from, to }, o), l = half(lo.line, hi.line - 1), h = half(hi.line, m.end);
      if (l?.table?.file && h?.table?.file && l.data.length === h.data.length) {
        const d = tableOf({ file: lohiWords(l.table.file, h.table.file), live: l.table.live && h.table.live ? lohiWords(l.table.live, h.table.live) : null, show: 'file' }, 'tables', { name: stem, from: { ...l.from, end: h.from.end }, as: 'lohi' });
        if (d) out.push(d);
        continue;
      }
    }
    const d = asmTableDraft(check, t, o);
    if (d) out.push({ ...d, name: labels[0]?.name ?? d.name });
  }
  return out;
}
