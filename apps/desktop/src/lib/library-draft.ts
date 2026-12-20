/* What goes in the library from the program (spec 10.6), before it has its name: a music block as a .sid, sprites, a
 * charset, a bitmap with the memory its colours are looked for in. Add to library's dialog starts from it, and so does
 * the MCP tool library_add (lib/mcp-library.ts), so both add the same files. Pure, so the tests share it. */
import {
  charsetFile, findBlock, findPictureColors, flatColors, h4, musicSidFile, picture, spaceAddr, spriteFile,
  type Addr, type AnalysisResult, type Block, type C64Picture, type LibraryColors, type LibraryDigi, type LibraryKind, type LibrarySource, type MusicPlayData, type PictureColorsAt, type PictureFormat, type RenderResult,
} from '@mimir/core';
import { blockMc, spritePairColors } from './gfxlines';
import { libraryKindOf } from './library';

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
}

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
