/* library_add (spec 13.11): what a client asked to have added to the library, made into the files it would get. Each
 * is made as Add to library's dialog makes it (lib/library-draft.ts), with what the client said in place of what the
 * user would type there: nothing is added here. Pure, so the tests share it. */
import {
  findBlock, h4, libraryExt, libraryHash, librarySourceText, PICTURE_INFO, pictureData, sidWithTexts, writePicture,
  type Addr, type LibraryItem, type LibraryKind, type McpLibraryAdd, type McpLibraryAsk, type McpLibraryPlan, type McpLibraryWant,
} from '@mimir/core';
import { vicMc } from './gfxlines';
import { LIB_COLORS, LIB_KIND, itemWhat, libraryKindOf, sameInLibrary } from './library';
import { draftPicture, libraryDraft, type DraftEnv, type LibraryDraft } from './library-draft';

/** what the plan is made with: what a draft is, and the library's files as they are */
export interface McpLibraryEnv extends DraftEnv { items: readonly LibraryItem[] }

const BLOCK = { sprites: 'sprite', chars: 'charset', bitmap: 'bitmap' } as const;

/** an item cannot be added as asked: the answer says why */
class Refused extends Error {}
const refuse = (why: string): never => { throw new Refused(why); };
const $ = (a: Addr) => `$${h4(a)}`;
const span = (s: Addr, e: Addr) => (e - s > 1 ? `${$(s)}-${$(e - 1)}` : $(s));

/** the bytes a client named as what goes in the library (nothing has its name yet) */
function draftOf(env: McpLibraryEnv, w: McpLibraryWant): LibraryDraft {
  const { A } = env;
  if (w.range) {
    const { kind, end } = w.range;
    for (let a = w.at; a < end; a++) if (!(A.owner[a] >= 0)) refuse(`${span(w.at, end)}: no file of the program has a byte at ${$(a)}, so there is nothing to take there`);
    const mc = w.mc ?? (kind === 'bitmap' && w.format ? PICTURE_INFO[w.format].mc : vicMc(A, BLOCK[kind], w.at, end));
    return libraryDraft(env, null, { start: w.at, end, kind, mc, colors: { ...env.colors, ...w.colors } }) ?? refuse('Mimir could not take the bytes');
  }
  const b = findBlock(A.blocks, w.at);
  if (!b) return refuse(`${$(w.at)} is in no block of the program: nothing is loaded there`);
  if (!libraryKindOf(b.type)) return refuse(`${$(w.at)} is in a ${b.type} block (${span(b.start, b.end)}): only a music, sprite, charset or bitmap block goes in the library as it is. Give kind and end to take graphics from any bytes, or mark the bytes first with annotate`);
  return libraryDraft(env, b.start) ?? refuse('Mimir could not take the block');
}

/** a draft with what the client said of it, as the file the library would get */
function addOf(w: McpLibraryWant, d: LibraryDraft): McpLibraryAdd {
  const name = w.name ?? d.name, fromText = w.from ?? librarySourceText(d.from);
  const from = { ...d.from, ...(fromText ? { text: fromText } : {}) };
  const where = d.from.start != null && d.from.end != null ? `, ${span(d.from.start, d.from.end)}` : '';
  const line = (kind: LibraryKind, what: string, more = '') => `${LIB_KIND[kind].folder}: ${name} (${what}${where}${more})`;
  if (d.kind === 'sid') {
    const bytes = sidWithTexts(d.bytes, { name, author: w.author || '<?>', released: fromText });
    return { line: w.line, kind: d.kind, name, bytes, data: bytes, from, ...(d.digi ? { digi: d.digi } : {}), ...(d.busy ? { busy: d.busy } : {}), text: line(d.kind, itemWhat({ kind: d.kind, data: bytes })) };
  }
  if (d.kind === 'bitmaps' && d.pic) {
    const p = d.pic, mc = w.mc ?? (w.format ? PICTURE_INFO[w.format].mc : !!d.mc), format = w.format ?? (mc ? p.formats.mc : p.formats.hires);
    if (PICTURE_INFO[format].mc !== mc) refuse(`format: ${PICTURE_INFO[format].label} keeps a ${PICTURE_INFO[format].mc ? 'multicolour' : 'hires'} picture, and multicolor is ${mc}`);
    if (!mc && w.colorRam != null) refuse('color_ram: a hires bitmap has no colour RAM (multicolor: true takes it as multicolour)');
    const f = p.find(mc), c = { ...(d.colors ?? LIB_COLORS), ...w.colors };
    const screen = w.screen ?? f.screen, color = mc ? w.colorRam ?? f.color : null, bg = w.background ?? f.bg ?? c.bg;
    const pic = draftPicture(p, { mc, screen, color, bg, fg: c.fg, mc1: c.mc1, mc2: c.mc2 });
    const data = pictureData(pic);
    const found = w.screen != null || w.colorRam != null || !f.by || f.by === 'set' ? '' : f.by === 'vic' ? ', as the VIC shows it' : `, as ${PICTURE_INFO[f.by].label} has them beside the bitmap`;
    const colours = `; ${screen != null ? `the screen at ${$(screen)}` : 'no screen matrix (one set of colours)'}${mc ? (color != null ? `, colour RAM at ${$(color)}` : ', no colour RAM (one colour)') : ''}, background ${bg}${found}`;
    return { line: w.line, kind: d.kind, name, bytes: writePicture(format, pic), data, format, from, mc, text: line(d.kind, itemWhat({ kind: d.kind, data, mc, file: `x.${libraryExt(d.kind, format)}` }), colours) };
  }
  if (w.format || w.screen != null || w.colorRam != null || w.background != null) refuse(`format, screen, color_ram and background are a bitmap's: this is ${LIB_KIND[d.kind].one === 'charset' ? 'a charset' : 'sprites'}`);
  const mc = w.mc ?? d.mc, colors = { ...(d.colors ?? LIB_COLORS), ...w.colors };
  return { line: w.line, kind: d.kind, name, bytes: d.bytes, data: d.data, from, ...(mc != null ? { mc } : {}), colors, text: line(d.kind, `${itemWhat({ kind: d.kind, data: d.data })}${mc ? ', multicolour' : ''}`) };
}

/** What a call of library_add comes to with the program and the library as they are: the files to add, what the
 *  library has already (and two of the call's own items with the same bytes), and what cannot be added with why. */
export function mcpLibraryPlan(env: McpLibraryEnv, ask: McpLibraryAsk): McpLibraryPlan {
  const plan: McpLibraryPlan = { reason: ask.reason, adds: [], there: [], refused: [...ask.refused] };
  const key = (a: McpLibraryAdd) => `${a.kind}:${libraryHash(a.data)}`, seen = new Map<string, number>();
  for (const w of ask.wants) {
    try {
      const add = addOf(w, draftOf(env, w));
      const same = w.again ? null : sameInLibrary(env.items, add.kind, add.data);
      if (same) { plan.there.push({ line: w.line, text: add.text, file: `${LIB_KIND[add.kind].folder}\\${same.file}` }); continue; }
      const twin = seen.get(key(add));
      if (twin != null && !w.again) refuse(`the same bytes as item ${twin} of this call (again: true adds them twice)`);
      seen.set(key(add), w.line);
      plan.adds.push(add);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      plan.refused.push({ line: w.line, why: e.message });
    }
  }
  plan.refused.sort((x, y) => x.line - y.line);
  return plan;
}
