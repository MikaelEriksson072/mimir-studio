/* The file Mimir writes for a program in a cartridge (spec 10.7, Cartridge): what everything in the cartridge is called,
 * and the macros that bring another bank in, call a routine there and load a file to RAM, for Kick Assembler and 64tass.
 * It has no bytes of its own, so it is imported first in every source of the cartridge.
 *
 * The bank a thing is in, its address and its size are names of the thing's own (LEVEL1_BANK, LEVEL1_AT …), and so is a
 * label of a source that is assembled by itself (LEVEL1_init is init in level1.asm). Those are written as they are used:
 * the file is not written anew with every line that moves a label nobody else asks for. */
import type { Addr, ScriptLang } from '../types';
import { langIs } from '../code-lang';
import { h2, h4 } from '../util/hex';
import type { CartProfile, CartProfileKey } from './profiles';
import { cartFileName, cartIsSource, cartResourceId, type CartPlan, type CartProject, type CartRoutinesAt } from './project';
import { cartCopy, cartOffCode, CART_SET_UP, CART_ZP_BYTES, KERNAL_RTI, NMI_DONE } from './runtime';

/** what a macro is for: a program that runs in the cartridge, one with more banks than one, one that loads files, a
 *  cartridge that can be switched off */
export type CartMacroNeed = 'rom' | 'banks' | 'loads' | 'off';
export interface CartMacro {
  name: string; args: readonly { name: string; text: string }[]; needs: CartMacroNeed;
  /** what it does, in a line; and more of it, for the one who has not used it */
  title: string; text: string;
  /** Kick Assembler's lines; `{name}` is an argument, a line that ends with `:` a label of its own */
  code: (r: CartRoutinesAt | null, key: CartProfileKey) => readonly string[];
}

const bank = { name: 'bank', text: 'its bank, …_BANK' }, id = { name: 'id', text: 'the resource, …_ID' };
export const CART_MACROS: readonly CartMacro[] = [
  { name: 'CartHeader', args: [{ name: 'start', text: 'where the program starts' }], needs: 'rom', title: 'What the C64 looks for in a cartridge',
    text: 'First of all in bank 0, at $8000: the address the C64 goes to when it is turned on or reset, the one for RESTORE (which does nothing), and CBM80, by which the KERNAL knows that there is a cartridge.',
    code: () => [`.word {start}, $${h4(NMI_DONE)}`, '.byte $c3, $c2, $cd, $38, $30'] },
  { name: 'CartStart', args: [], needs: 'rom', title: 'Sets up the C64 and the cartridge',
    text: 'The first thing the program does: the I/O, the KERNAL\'s own memory, its vectors and the screen, as the KERNAL itself does it when there is no cartridge, and Mimir\'s routines copied to RAM. After it the KERNAL works as usual, its interrupt is on, and RESTORE does nothing.',
    code: r => [...CART_SET_UP, `lda #$${h2(KERNAL_RTI & 0xff)}`, 'sta $0318', `lda #$${h2(KERNAL_RTI >> 8)}`, 'sta $0319', ...(r ? cartCopy('CART_ROM', 'CART_RAM', r.size) : []), 'cli'] },
  { name: 'CartCall', args: [bank, { name: 'routine', text: 'the routine\'s label there' }], needs: 'banks', title: 'Calls a routine in another bank',
    text: 'The bank is brought in, the routine is called, and when it returns (rts) the bank that was in is back. A routine called so may call others. It gets nothing in A, X and Y, which the call itself uses; what it returns in them, and in the flags, is kept.',
    code: () => ['lda #{bank}', 'ldx #<({routine})', 'ldy #>({routine})', 'jsr CART_CALL'] },
  { name: 'CartBank', args: [bank], needs: 'banks', title: 'Brings another bank in, from code in RAM',
    text: 'For code that is in RAM: what is at $8000 after this is the other bank, so a program that lies in the cartridge would take itself away. From there, CartCall. A is changed.',
    code: () => ['lda #{bank}', 'jsr CART_SET_BANK'] },
  { name: 'CartLoad', args: [id], needs: 'loads', title: 'Loads a resource to RAM',
    text: 'Copies it to where it belongs in RAM, unpacked if it is packed, from as many banks as it is in, and returns with the bank that was in. Interrupts go on meanwhile, as long as their routine is in RAM or is the KERNAL\'s. A, X and Y are changed.',
    code: () => ['ldx #{id}', 'jsr CART_LOAD'] },
  { name: 'CartLoadTo', args: [id, { name: 'address', text: 'where in RAM it is put' }], needs: 'loads', title: 'Loads a resource to another address',
    text: 'As CartLoad, to the address given here and not the one the resource has.',
    code: () => ['ldx #{id}', 'lda #<({address})', 'ldy #>({address})', 'jsr CART_LOAD_TO'] },
  { name: 'CartOff', args: [], needs: 'off', title: 'Takes the cartridge out of memory, from code in RAM',
    text: 'For code that is in RAM: the C64 is as without a cartridge, with RAM at $8000 and BASIC at $A000, until CartOn. A is changed.',
    code: (_, key) => cartOffCode(key) },
  { name: 'CartOn', args: [], needs: 'off', title: 'Brings the cartridge back, from code in RAM',
    text: 'After CartOff, from code that is in RAM: the bank that was in is there again. A is changed.',
    code: (_, key) => (key === 'easyflash' ? ['lda #$87', 'sta $de02'] : ['lda CART_NOW', 'sta $de00']) },
];

export interface CartCan { profile: Pick<CartProfile, 'banking' | 'off'>; inRam: boolean | null; resources: readonly unknown[]; /** a program in RAM and nothing else: Mimir's routines are gone when it runs */ alone?: boolean }
/** the macros a cartridge has a use for */
export const cartMacros = (c: CartCan): CartMacro[] =>
  (c.alone ? [] : CART_MACROS.filter(m => (m.needs === 'rom' ? !c.inRam : m.needs === 'banks' ? c.profile.banking != null : m.needs === 'loads' ? c.resources.length > 0 : c.profile.off)));
/** the macros of a project's cartridge */
export const cartMacrosOf = (p: CartProject, plan: Pick<CartPlan, 'profile' | 'inRam'>): CartMacro[] => cartMacros({ profile: plan.profile, inRam: plan.inRam, resources: p.resources, alone: !!plan.inRam && p.placements.length === 1 && !p.resources.length });

export const CART_FILE_MARK = 'written by Mimir from the Cartridge tab';
/** a call of a macro as the sources have it */
export const cartCall = (name: string, args: readonly string[], lang: ScriptLang): string => (langIs(lang) === '64tass' ? `#${name}${args.length ? ` ${args.join(', ')}` : ''}` : `${name}(${args.join(', ')})`);
/** the line that imports the file */
export const cartImport = (file: string, lang: ScriptLang): string => (langIs(lang) === '64tass' ? `.include "${file}"` : `#import "${file}"`);

/* ---- the names ---- */

/** the names a file of Mimir's has, and their values: what they were when they are not known now */
export function cartNamesIn(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of text.matchAll(/^(?:\.(?:label|const) )?([A-Za-z_]\w*) = (\$[0-9a-f]+|\d+)/gim)) out.set(m[1], m[2][0] === '$' ? parseInt(m[2].slice(1), 16) : Number(m[2]));
  return out;
}
/** the names in the sources that begin with the name of something in the cartridge (`stems`) */
export function cartUses(texts: Iterable<string>, stems: readonly string[]): Set<string> {
  const out = new Set<string>();
  if (stems.length) {
    const re = new RegExp(`(?<![\\w.])(?:${[...stems].sort((a, b) => b.length - a.length).join('|')})_\\w+`, 'g');
    for (const t of texts) for (const m of t.matchAll(re)) out.add(m[0]);
  }
  return out;
}

export interface CartIncludeIn {
  /** the labels of the sources that are assembled by themselves, and the program's, by the name of what they are in */
  labels: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** the names the sources use (cartUses) */
  uses: ReadonlySet<string>;
  /** what the names were (cartNamesIn): for what does not assemble now */
  last?: ReadonlyMap<string, number>;
  /** the sources with something wrong in them: their labels are where they were */
  unsure?: ReadonlySet<string>;
}

/** The file's text. */
export function cartInclude(p: CartProject, plan: CartPlan, o: CartIncludeIn, lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass', c = tass ? ';' : '//', out: string[] = [], last = o.last ?? new Map<string, number>();
  const taken = new Set<string>();
  // (a name that is no place in this program's memory is a constant in Kick Assembler: it is not among the labels that the
  // build gives VICE)
  const def = (n: string, v: number, as: 'address' | 'there' | 'number', say = '') => {
    if (taken.has(n)) return;
    taken.add(n);
    const value = as === 'number' ? String(v) : `$${h4(v)}`;
    out.push(`${(tass ? `${n} = ${value}` : `.${as === 'address' ? 'label' : 'const'} ${n} = ${value}`).padEnd(say ? 40 : 0)}${say ? ` ${c} ${say}` : ''}`);
  };
  out.push(`${c} The cartridge: its names and macros, ${CART_FILE_MARK}.`, `${c} It is written again when the cartridge changes: what is changed here by hand is lost.`);
  if (!tass) out.push('#importonce');

  const r = plan.routines;
  if (r && (r.stays || !plan.inRam)) {
    out.push('', `${c} Mimir's routines, in RAM ${plan.inRam ? 'as the program starts' : 'after CartStart'}`);
    if (!plan.inRam) def('CART_ROM', (plan.missing ? last.get('CART_ROM') : null) ?? r.rom, 'address', 'where the cartridge has them');
    def('CART_RAM', r.ram, 'address', `${r.size} bytes from here on are theirs`);
    def('CART_NOW', r.now, 'address', 'the number of the bank that is in');
    if (r.bank != null) def('CART_SET_BANK', r.bank, 'address', 'A: the bank');
    if (r.call != null) def('CART_CALL', r.call, 'address', 'A: the bank, X and Y: the routine\'s address, low and high');
    if (r.load != null) {
      def('CART_LOAD', r.load, 'address', 'X: the resource');
      def('CART_LOAD_TO', r.loadTo!, 'address', 'X: the resource, A and Y: where to, low and high');
      def('CART_ZP', p.zp, 'address', `${CART_ZP_BYTES} bytes used while it loads, free in between`);
    }
  }

  const named = (path: string, name: string) => (name && name !== cartFileName(path) ? `${name.replace(/[^\x20-\x7e]/g, '?')}: ` : '');
  /** the labels of a source of its own that the others use, those longest names first (PART_2_x is no label 2_x of PART) */
  const stems = [...plan.placements, ...plan.resources].map(x => x.stem).sort((a, b) => b.length - a.length);
  const owner = (n: string) => stems.find(s => n.startsWith(`${s}_`));
  const labelsOf = (stem: string, as: 'address' | 'there') => {
    const at = o.labels.get(stem);
    for (const n of [...o.uses].sort()) {
      if (taken.has(n) || owner(n) !== stem) continue;
      const now = at?.get(n.slice(stem.length + 1)), was = /_(BANK|AT|SIZE|ID)$/.test(n) ? undefined : last.get(n), v = !at || o.unsure?.has(stem) ? was ?? now : now;
      if (v != null && v >= 0 && v <= 0xffff) def(n, v, as);
    }
  };
  p.placements.forEach((x, i) => {
    const q = plan.placements[i], n = q.stem, boot = x.role === 'boot';
    const before = out.length;
    if (!boot || [...o.uses].some(u => owner(u) === n)) out.push('', `${c} ${named(x.path, x.name)}${cartFileName(x.path)}`);
    const head = out.length;
    // (the place Mimir finds for a thing is another one while a source of the others does not assemble)
    const was = (name: string, mine: boolean) => (plan.missing && mine ? last.get(name) : undefined);
    if (!boot || o.uses.has(`${n}_BANK`)) def(`${n}_BANK`, was(`${n}_BANK`, x.bank == null) ?? q.bank ?? last.get(`${n}_BANK`) ?? x.bank ?? 0, 'number');
    if (!boot) def(`${n}_AT`, was(`${n}_AT`, x.bank == null || x.offset == null) ?? q.at ?? last.get(`${n}_AT`) ?? 0x8000, 'there', 'where it is when its bank is in');
    if (!boot && (!cartIsSource(x.path) || o.uses.has(`${n}_SIZE`))) def(`${n}_SIZE`, q.size || last.get(`${n}_SIZE`) || 0, 'number', 'bytes');
    if (cartIsSource(x.path)) labelsOf(n, 'there');
    if (out.length === head) out.length = before;
  });
  p.resources.forEach((x, i) => {
    const q = plan.resources[i], n = q.stem;
    out.push('', `${c} ${named(x.path, x.name)}${cartFileName(x.path)}, which ${cartCall('CartLoad', [`${n}_ID`], lang)} brings to RAM`);
    def(`${n}_ID`, cartResourceId(p, i), 'number');
    def(`${n}_AT`, q.ram?.at ?? last.get(`${n}_AT`) ?? x.at ?? 0x2000, 'address', 'where it is then');
    if (!cartIsSource(x.path) || o.uses.has(`${n}_SIZE`)) def(`${n}_SIZE`, q.ram?.size || last.get(`${n}_SIZE`) || 0, 'number', 'bytes');
    if (cartIsSource(x.path) || q.tune) labelsOf(n, 'address');
  });

  for (const m of cartMacrosOf(p, plan)) {
    const args = m.args.map(a => a.name);
    out.push('', `${c} ${m.title}`, tass ? `${m.name} .macro${args.length ? ` ${args.join(', ')}` : ''}` : `.macro ${m.name}(${args.join(', ')}) {`);
    for (const l of m.code(r, p.profile)) out.push(l.endsWith(':') ? (tass ? l.slice(0, -1) : l) : `        ${l.replace(/\{(\w+)\}/g, tass ? '\\$1' : '$1')}`);
    out.push(tass ? '        .endmacro' : '}');
  }
  return `${out.join('\n')}\n`;
}

/** a name the sources can use: its value, and what it is in words; `label`: a label of the source of its own that `stem`
 *  is the name of */
export interface CartName { value: number; text: string; stem: string; label: string | null }
/** every name a source of the cartridge can use, for the editor to suggest: those of the file, and the labels of the
 *  sources that are assembled by themselves, which are written in it when they are used */
export function cartNames(p: CartProject, plan: Pick<CartPlan, 'placements' | 'resources'>, labels: CartIncludeIn['labels']): Map<string, CartName> {
  const out = new Map<string, CartName>();
  const add = (stem: string, as: string, value: number | null | undefined, text: string, label = false) => { const n = `${stem}_${as}`; if (value != null && !out.has(n)) out.set(n, { value, text, stem, label: label ? as : null }); };
  const ofLabels = (stem: string, file: string, where: string) => { for (const [n, v] of labels.get(stem) ?? []) add(stem, n, v, `${n} in ${file}, ${where}`, true); };
  p.placements.forEach((x, i) => {
    const q = plan.placements[i], file = cartFileName(x.path);
    if (!q) return;
    const where = x.role === 'boot' && q.ram ? 'in RAM' : q.bank != null ? `in bank ${q.bank} of the cartridge` : 'in the cartridge';
    add(q.stem, 'BANK', q.bank, `the bank ${file} is in`); add(q.stem, 'AT', q.at, `where ${file} is when its bank is in`); add(q.stem, 'SIZE', q.size || null, `how many bytes ${file} is`);
    ofLabels(q.stem, file, where);
  });
  p.resources.forEach((x, i) => {
    const q = plan.resources[i], file = cartFileName(x.path);
    if (!q) return;
    add(q.stem, 'ID', cartResourceId(p, i), `what CartLoad loads ${file} by`); add(q.stem, 'AT', q.ram?.at, `where ${file} is in RAM once it is loaded`); add(q.stem, 'SIZE', q.ram?.size, `how many bytes ${file} is in RAM`);
    ofLabels(q.stem, file, 'in RAM once it is loaded');
  });
  return out;
}
