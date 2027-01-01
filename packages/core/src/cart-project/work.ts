/* A cartridge project worked out from its sources (spec 10.7, Cartridge). The file with the names and the sources say
 * things of each other: the program calls a routine in another bank by a name that is in the file, and the file has the
 * name's address from that bank's source, which imports the file. So they are assembled, and the file is written, until
 * nothing changes any more. */
import { crunchFast } from '@mimir/brokkr';
import type { ScriptLang, Vfs } from '../types';
import { ASM_SOURCE, checkAsm, type AsmCheck } from '../asm-project';
import { programSids } from '../c64/program-sids';
import { cartInclude, cartNamesIn, cartUses } from './include';
import { cartOutputFile, cartPaths, cartPlan, cartStems, CART_PROGRAM, type CartBytes, type CartPack, type CartPlan, type CartProject } from './project';

/** packs in Brokkr's fast format, which the routines in the cartridge unpack; what was packed before is kept */
export function cartPacker(most = 200): CartPack {
  const kept = new Map<string, Uint8Array>();
  return bytes => {
    // (two 32-bit FNV-1a sums from different starts, and the length)
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 0x01000193); b = Math.imul(b ^ bytes[i], 0x01000193) ^ (b >>> 15); }
    const key = `${bytes.length}:${a >>> 0}:${b >>> 0}`, was = kept.get(key);
    if (was) { kept.delete(key); kept.set(key, was); return was; }
    const stream = crunchFast(bytes).stream;
    kept.set(key, stream);
    if (kept.size > most) kept.delete(kept.keys().next().value!);
    return stream;
  };
}

/** what a source that was assembled gives the cartridge */
export function cartBytesOf(c: AsmCheck, what = 'it'): CartBytes {
  if (c.ok && c.asm.prg) return { bytes: c.asm.prg, prg: true, entry: c.entry, spans: c.ranges.map(r => [r.start, r.end] as const), sids: programSids(c.asm) };
  const p = c.problems[0];
  return { problem: `${what} does not assemble${p ? ` (${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg})` : ''}` };
}
/** the labels a source has: names of places it has bytes at, without those the file with the names gave it */
export function cartLabels(c: AsmCheck, given: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [n, v] of c.names) if (/^[A-Za-z_]\w*$/.test(n) && !given.has(n) && v >= 0 && v <= 0xffff && c.asm.written[v]) out.set(n, v);
  return out;
}

/** The labels of each thing in the cartridge, by its name: of a source that is assembled by itself those it has, of a tune
 *  its init and its play. `given`: those the file with the names gave; `boot`: the program's too; `unsure`: gets the
 *  sources with something wrong in them. */
export function cartLabelsOf(p: CartProject, plan: Pick<CartPlan, 'placements' | 'resources'>, checkOf: (path: string) => AsmCheck | null | undefined, given: ReadonlyMap<string, number>, o: { boot?: boolean; unsure?: Set<string> } = {}): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>(), stems = cartStems(p);
  const add = (stem: string, path: string, tune: { init: number; play: number } | undefined) => {
    if (tune) { out.set(stem, new Map([['init', tune.init], ...(tune.play ? [['play', tune.play] as const] : [])])); return; }
    const c = checkOf(path);
    if (!c) return;
    out.set(stem, cartLabels(c, given));
    if (!c.ok) o.unsure?.add(stem);
  };
  p.placements.forEach((x, i) => { if (o.boot !== false || x.role !== 'boot') add(stems.placements[i], x.path, plan.placements[i]?.tune); });
  p.resources.forEach((x, i) => add(stems.resources[i], x.path, plan.resources[i]?.tune));
  return out;
}

/** The text of the file with the names, as the sources are now. `checkOf`: what a source was last assembled to (CART_PROGRAM:
 *  the program); `uses`: the names the sources use (cartUses); `was`: the file as it is. */
export function cartFileText(p: CartProject, plan: CartPlan, o: { checkOf: (path: string) => AsmCheck | null | undefined; uses: ReadonlySet<string>; was: string; lang: ScriptLang }): string {
  const last = cartNamesIn(o.was), unsure = new Set<string>(), labels = cartLabelsOf(p, plan, o.checkOf, last, { unsure });
  return cartInclude(p, plan, { labels, uses: o.uses, last, unsure }, o.lang);
}

export interface CartSettled { plan: CartPlan; /** the file's text */ include: string; checks: Map<string, AsmCheck>; /** nothing changed in the last round */ settled: boolean }

/** `vfs`: the folder's files. Assembled with Mimir's own assembler. */
export function cartSettle(p: CartProject, o: { vfs: Vfs; main: string; lang: ScriptLang; args?: readonly string[]; pack?: CartPack; rounds?: number }): CartSettled {
  const pack = o.pack ?? cartPacker(), stems = cartStems(p), bytesAs = new Map<string, Uint8Array>();
  const sources = cartPaths(p).filter(x => ASM_SOURCE.test(x));
  const texts = Object.entries(o.vfs).filter(([f, t]) => typeof t === 'string' && ASM_SOURCE.test(f) && f !== p.file).map(([, t]) => t as string);
  const uses = cartUses(texts, [...stems.placements, ...stems.resources]);
  let include = typeof o.vfs[p.file] === 'string' ? o.vfs[p.file] as string : '', checks = new Map<string, AsmCheck>(), plan: CartPlan | null = null;
  for (let i = 0; i < (o.rounds ?? 8); i++) {
    // (the first time there is no such file: it is written from what does not assemble yet)
    const vfs: Vfs = { ...o.vfs, [p.file]: include };
    // (a place of a source's own is not called by the name the cartridge has for what lies there in another bank)
    const there = vfs[p.file], others = typeof there === 'string' ? cartNamesIn(there) : undefined;
    checks = new Map([o.main, ...sources].filter(f => f in vfs).map(f => [f, checkAsm(vfs, f, o.lang, { args: o.args, others })]));
    const main = checks.get(o.main);
    const read = (path: string): CartBytes => {
      if (path === CART_PROGRAM) return main ? cartBytesOf(main) : { problem: 'there is no main source' };
      const name = cartOutputFile(path);
      if (name != null) { const f = main?.asm.files?.find(x => x.name === name); return f?.bytes ? { bytes: f.bytes, prg: f.type === 'prg' } : { problem: 'the sources write no such file' }; }
      const c = checks.get(path);
      if (c) return cartBytesOf(c);
      const v = o.vfs[path];
      if (v === undefined) return { problem: 'it is not in the project\'s folder' };
      return { bytes: typeof v !== 'string' ? v : bytesAs.get(path) ?? (bytesAs.set(path, new TextEncoder().encode(v)), bytesAs.get(path)!) };
    };
    plan = cartPlan(p, read, pack);
    const text = cartFileText(p, plan, { checkOf: path => (path === CART_PROGRAM ? main : checks.get(path)), uses, was: include, lang: o.lang });
    if (text === include) return { plan, include, checks, settled: true };
    include = text;
  }
  return { plan: plan!, include, checks, settled: false };
}
