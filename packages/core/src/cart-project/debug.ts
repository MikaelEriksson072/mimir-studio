/* A cartridge project in Mimir's whole C64 (spec 10.7, Cartridge): turned on with the cartridge in, as a C64 is, with the
 * lines and names of all its sources. The banks are at the same addresses, so which source an address is of depends on
 * the bank that is in. What a run keeps of what it did (where its time went, the calls on the stack, what wrote to the
 * VIC) is of a bank that may not be in any longer: there each bank that a source runs in has an address space of its own
 * (CartSpaces), as the re-assembler's listing of a cartridge has. */
import { Cart } from '@mimir/sindri';
import type { Addr } from '../types';
import type { AsmCheck, AsmKeptAt } from '../asm-project';
import type { ProfiledProgram } from '../asm-profile';
import { AsmC64, type AsmC64Options } from '../asm-c64';
import { attachCart } from '../attach-cart';
import { spindleIsHere } from '../spindle/debug';
import type { CartPlan } from './project';

/** a source that is assembled by itself, and where its bytes are when the program runs: a bank of the cartridge, or RAM
 *  (null) */
export interface CartPart { check: AsmCheck; bank: number | null }

/** the sources in the cartridge with where each is; `checkOf`: what a path assembles to (null: no source) */
export function cartParts(plan: Pick<CartPlan, 'placements' | 'resources' | 'inRam'>, p: { placements: readonly { path: string; role: string }[]; resources: readonly { path: string }[] }, checkOf: (path: string) => AsmCheck | null): CartPart[] {
  const out: CartPart[] = [], seen = new Set<AsmCheck>();
  const add = (path: string, bank: number | null) => { const check = checkOf(path); if (check?.ok && !seen.has(check)) { seen.add(check); out.push({ check, bank }); } };
  // (the program first: the others' lines are added to its)
  p.placements.forEach((x, i) => { if (x.role === 'boot') add(x.path, plan.inRam ? null : plan.placements[i].bank ?? 0); });
  p.placements.forEach((x, i) => { if (x.role !== 'boot' && plan.placements[i].bank != null) add(x.path, plan.placements[i].bank); });
  p.resources.forEach(x => add(x.path, null));
  return out;
}

/** the C64 has this source's code at `pc` now */
export function cartIsHere(p: CartPart, m: AsmC64, pc: Addr): boolean {
  const bank = m.romBank(pc);
  return p.bank != null ? bank === p.bank && !!p.check.asm.written[m.here(pc) & 0xffff] : bank == null && spindleIsHere(p.check, a => m.peek(a), pc);
}
/** the source whose code is at `pc`; null: none of them (the KERNAL, Mimir's routines) */
export const cartFront = (parts: readonly CartPart[], m: AsmC64, pc: Addr): AsmCheck | null => parts.find(p => cartIsHere(p, m, pc))?.check ?? null;

/** Mimir's routines in RAM, between a source and one in another bank: a step that goes into them goes on through them */
export const cartBetween = (plan: Pick<CartPlan, 'routines'>, pc: Addr): boolean => { const r = plan.routines; return !!r && pc >= r.ram && pc < r.ram + r.size; };

/** The sources by the addresses a run keeps: RAM's are the CPU's, and a bank's have the CPU's in the low 16 bits and the
 *  bank's space over them ($18000 the first byte of the first of the banks that have a source, $28000 the second's). */
export interface CartSpaces {
  /** where each of those banks is (AsmC64's cart.bases) */
  bases: Map<number, { lo: number; hi: number; ultimax?: number }>;
  /** the bytes that are the sources' */
  written: Uint8Array;
  /** with their lines and names, for the profile. `c`: the sources as one (spindleCheck), whose lines RAM's addresses
   *  have: of two that are brought to the same place there, the one that it has in front */
  program(c: AsmCheck): ProfiledProgram;
  /** the source that has an address, and the CPU's address there; null: the address is RAM's */
  at(a: Addr): AsmKeptAt | null;
}
export function cartSpaces(parts: readonly CartPart[], bankSize: number): CartSpaces {
  const banks = [...new Set(parts.flatMap(p => (p.bank == null ? [] : [p.bank])))], N = (banks.length + 1) * 0x10000;
  const space = (p: CartPart): number => (p.bank == null ? 0 : (banks.indexOf(p.bank) + 1) * 0x10000);
  const written = new Uint8Array(N), made = new WeakMap<AsmCheck, ProfiledProgram>();
  for (const p of parts) { const at = space(p), own = p.check.asm.written; for (let a = 0; a < 0x10000; a++) if (own[a]) written[at + a] = 1; }
  const program = (whole: AsmCheck): ProfiledProgram => {
    let was = made.get(whole);
    if (was) return was;
    const lines = new Int32Array(N), fileOf = new Uint16Array(N), files: string[] = [], labels = new Map<Addr, string>();
    const add = (c: AsmCheck, at: number) => {
      const to = c.files.map(f => { let i = files.indexOf(f); if (i < 0) i = files.push(f) - 1; return i + 1; });
      for (let a = 0; a < 0x10000; a++) if (c.asm.written[a] && written[at + a]) { lines[at + a] = c.asm.lines[a]; fileOf[at + a] = c.fileOf[a] ? to[c.fileOf[a] - 1] : 0; }
      for (const [a, n] of c.check.labels) if (c.asm.written[a] && written[at + a]) labels.set(at + a, n);
    };
    add(whole, 0);
    for (const p of parts) if (p.bank != null) add(p.check, space(p));
    made.set(whole, was = { files, fileOf, asm: { written, lines }, check: { labels } });
    return was;
  };
  return {
    bases: new Map(banks.map((b, i) => {
      const sp = (i + 1) * 0x10000, lo = sp + 0x8000;
      return [b, { lo, hi: bankSize === 0x4000 ? lo + 0x2000 : lo, ...(bankSize === 0x4000 ? { ultimax: sp + 0xe000 } : {}) }];
    })),
    written, program,
    at: a => {
      if (a < 0x10000) return null;
      const cpu = a & 0xffff, here = parts.filter(p => p.bank != null && space(p) === a - cpu);
      return { c: (here.find(p => p.check.asm.written[cpu]) ?? here[0])?.check ?? null, a: cpu };
    },
  };
}

/** The C64 turned on with the cartridge, at the first instruction that it runs in the cartridge. `c`: all of the sources as
 *  one (spindleCheck). */
export function cartC64(c: AsmCheck, crt: Uint8Array, plan: Pick<CartPlan, 'profile'>, parts: readonly CartPart[], o: Pick<AsmC64Options, 'roms' | 'sids' | 'disk'>, spaces: CartSpaces = cartSpaces(parts, plan.profile.bankSize)): AsmC64 {
  const { image } = attachCart(crt, 'cartridge.crt'), ram = new Uint8Array(0x10000);
  for (const p of parts) if (p.bank == null) for (let a = 0; a < 0x10000; a++) if (p.check.asm.written[a]) ram[a] = 1;
  // (nothing of the program is in memory: the cartridge has it, and brings to RAM what is to be there)
  return new AsmC64({ ok: true, entry: c.entry ?? 0x8000, entryFrom: 'first', asm: { ...c.asm, prg: null, written: spaces.written }, check: c.check }, {
    ...o, cart: { image, bases: new Map([...spaces.bases].map(([b, at]) => [Cart.bankOf(image.hw, b), at])), ram },
  });
}
