/* =====================================================================
 * Tests of the Assembler's routines (spec 10.7): comments in the sources, so nothing of them goes into the program.
 *
 *   // @test "adds the carry" add A=$10 X=$20 C=1 $fb=$01
 *   // @with ptr:w=table
 *   // @expect A=$31 C=0 $fd=$03 cycles<=40
 *
 * `@test` names the routine to call (a name of the program or an address), with an optional name in quotes before it
 * and what to set first; `@with` sets more; each `@expect` line says what must hold when the routine has returned with
 * its RTS. They belong to the `@test` above them in the same file. Mimir runs each test in its 6510 with the program in
 * memory as LOAD leaves it (asmMachine): the registers and memory set, the routine called as with a JSR, and the run
 * stopped where it returns (or after `limit=` instructions, 100 000 to start with).
 *
 * What a line sets or expects, separated by spaces:
 *   A=… X=… Y=…            the registers; C Z N V D I the flags (0 or 1)
 *   $fb=… name=… name+2=…  a byte of memory, or bytes from there (`$0400=1,2,3`, `"TEXT"` PETSCII, `scr"TEXT"`
 *                          screen codes); `:w` a word, low byte first (`ptr:w=$1234`)
 *   cycles<=n              (expect) the routine's cycles to its RTS, its JSR not counted: <, <=, =, >=, >
 * A value is a number ($hex, %binary, decimal, 'c'), a name of the program (its labels and constants), name+n, <name
 * (its low byte), >name (its high byte).
 * ===================================================================== */
import type { Addr, ScriptLang } from './types';
import type { AsmCheck } from './asm-project';
import { petsciiToScreen } from './c64/monitor';

/** a register or flag, a byte or bytes of memory, or the cycles (expect only) */
export type AsmTestTarget = { kind: 'reg'; reg: 'A' | 'X' | 'Y' } | { kind: 'flag'; flag: 'C' | 'Z' | 'N' | 'V' | 'D' | 'I' } | { kind: 'mem'; addr: Addr; word: boolean; text: string } | { kind: 'cycles' };
export interface AsmTestItem { line: number; target: AsmTestTarget; op: '=' | '<' | '<=' | '>' | '>='; bytes: number[]; text: string }

export interface AsmTest {
  file: string;
  /** the @test line, its name (the routine's when it has none), the routine and its address */
  line: number; name: string; routine: string; addr: Addr | null;
  /** what is set first, and what must hold after */
  set: AsmTestItem[]; expect: AsmTestItem[];
  /** the instructions it may run */
  limit: number;
  /** what could not be read (the test fails with it) */
  problems: { line: number; msg: string }[];
}

/** a failed expectation, or why the test could not run */
export interface AsmTestFail { line: number; msg: string }
export interface AsmTestResult {
  test: AsmTest;
  ok: boolean;
  fails: AsmTestFail[];
  /** the routine's cycles and instructions to its RTS (or as far as it got) */
  cycles: number; instructions: number;
}

/** the tests' limit of instructions to start with */
export const ASM_TEST_LIMIT = 100_000;
const FLAG_BITS: Record<'C' | 'Z' | 'I' | 'D' | 'V' | 'N', number> = { C: 0x01, Z: 0x02, I: 0x04, D: 0x08, V: 0x40, N: 0x80 };

/** the comment of a line in the language's syntax (`//` or `;`), not inside a string; null: none */
function commentOf(line: string, lang: ScriptLang): string | null {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') q = !q;
    else if (!q && (lang === '64tass' ? ch === ';' : ch === '/' && line[i + 1] === '/')) return line.slice(i + (lang === '64tass' ? 1 : 2));
  }
  return null;
}

/** The value `s` (a number, a name of the program, name±n, <x, >x, 'c'); a message when it cannot be read. */
function valueOf(s: string, names: ReadonlyMap<string, number>): number | string {
  let t = s.trim(), part: '<' | '>' | null = null;
  if (t[0] === '<' || t[0] === '>') { part = t[0]; t = t.slice(1); }
  const terms = t.match(/[+-]?[^+-]+/g);
  if (!terms) return `"${s}" is no value`;
  let v = 0;
  for (const term of terms) {
    const neg = term[0] === '-', x = term.replace(/^[+-]/, '').trim();
    let n: number;
    if (/^\$[0-9a-f]+$/i.test(x)) n = parseInt(x.slice(1), 16);
    else if (/^%[01]+$/.test(x)) n = parseInt(x.slice(1), 2);
    else if (/^\d+$/.test(x)) n = parseInt(x, 10);
    else if (/^'.'$/.test(x)) n = x.charCodeAt(1);
    else if (/^[A-Za-z_][\w.]*$/.test(x)) { const k = names.get(x); if (k == null) return `${x} is no name of the program`; n = k; }
    else return `"${s}" is no value`;
    v += neg ? -n : n;
  }
  return part === '<' ? v & 0xff : part === '>' ? (v >> 8) & 0xff : v;
}

/** a text's bytes: PETSCII (its lower-case letters as the C64's capitals), or screen codes */
const textBytes = (s: string, screen: boolean): number[] => [...s].map(ch => {
  let p = ch.charCodeAt(0);
  if (p >= 0x61 && p <= 0x7a) p -= 0x20;
  return screen ? petsciiToScreen(p) ?? 0x20 : p & 0xff;
});

/** the items of a @test, @with or @expect line after its keyword */
function itemsOf(rest: string, line: number, names: ReadonlyMap<string, number>, expect: boolean, problems: { line: number; msg: string }[], extra?: (key: string, value: string) => boolean): AsmTestItem[] {
  const out: AsmTestItem[] = [];
  let s = rest.trim();
  while (s) {
    const m = /^([A-Za-z_$%0-9][\w$.]*(?:[+-](?:\$[0-9a-f]+|%[01]+|\d+))?)(:w)?\s*(<=|>=|=|<|>)\s*/i.exec(s);
    if (!m) { problems.push({ line, msg: `"${s.split(/\s+/)[0]}" is not what=value` }); break; }
    s = s.slice(m[0].length);
    // the values: comma separated, a text in quotes whole
    const values: string[] = [];
    for (;;) {
      const v = /^(scr)?"((?:[^"\\]|\\.)*)"/.exec(s) ?? /^[^\s,]+/.exec(s);
      if (!v) break;
      values.push(v[0]); s = s.slice(v[0].length).replace(/^\s*/, '');
      if (s[0] !== ',') break;
      s = s.slice(1).replace(/^\s*/, '');
    }
    s = s.trim();
    const key = m[1], op = m[3] as AsmTestItem['op'], text = `${key}${m[2] ?? ''}${op}${values.join(',')}`;
    if (!values.length) { problems.push({ line, msg: `${key}${op} has no value` }); continue; }
    if (extra?.(key, values[0])) continue;
    const up = key.toUpperCase();
    let target: AsmTestTarget;
    if (up === 'CYCLES') {
      if (!expect) { problems.push({ line, msg: 'cycles are for @expect: the cycles the routine took' }); continue; }
      target = { kind: 'cycles' };
    } else if (up === 'A' || up === 'X' || up === 'Y') target = { kind: 'reg', reg: up };
    else if (up in FLAG_BITS) target = { kind: 'flag', flag: up as keyof typeof FLAG_BITS };
    else {
      const a = valueOf(key, names);
      if (typeof a === 'string') { problems.push({ line, msg: a }); continue; }
      target = { kind: 'mem', addr: a & 0xffff, word: !!m[2], text: key };
    }
    if (op !== '=' && target.kind !== 'cycles') { problems.push({ line, msg: `${op} is for cycles: ${key} is set or expected with =` }); continue; }
    const bytes: number[] = [];
    let bad = false;
    for (const v of values) {
      const str = /^(scr)?"((?:[^"\\]|\\.)*)"$/.exec(v);
      if (str) { bytes.push(...textBytes(str[2].replace(/\\(.)/g, '$1'), !!str[1])); continue; }
      const n = valueOf(v, names);
      if (typeof n === 'string') { problems.push({ line, msg: n }); bad = true; break; }
      if (target.kind === 'mem' && target.word) bytes.push(n & 0xff, (n >> 8) & 0xff);
      else bytes.push(target.kind === 'cycles' ? n : n & 0xff);
    }
    if (bad) continue;
    if (target.kind !== 'mem' && bytes.length > 1) { problems.push({ line, msg: `${key} takes one value` }); continue; }
    if (target.kind === 'flag' && bytes[0] > 1) { problems.push({ line, msg: `the flag ${key} is 0 or 1` }); continue; }
    out.push({ line, target, op, bytes, text });
  }
  return out;
}

/** The tests in the sources (`files` in order; `names` the program's names), in each file's order. */
export function asmTests(files: readonly { path: string; text: string }[], lang: ScriptLang, names: ReadonlyMap<string, number>): AsmTest[] {
  const out: AsmTest[] = [];
  for (const f of files) {
    let cur: AsmTest | null = null;
    f.text.split(/\r?\n/).forEach((text, i) => {
      const c = commentOf(text, lang), line = i + 1;
      const m = c != null ? /^\s*@(test|with|expect)\b(.*)$/i.exec(c) : null;
      if (!m) return;
      const kw = m[1].toLowerCase(), rest = m[2];
      if (kw === 'test') {
        const problems: { line: number; msg: string }[] = [];
        const nm = /^\s*"((?:[^"\\]|\\.)*)"/.exec(rest);
        let r = nm ? rest.slice(nm[0].length) : rest;
        const rt = /^\s*([^\s=]+)(?=\s|$)/.exec(r);
        if (!rt) problems.push({ line, msg: '@test names the routine to call: @test name A=… (a name of the program or an address)' });
        r = rt ? r.slice(rt[0].length) : r;
        const routine = rt?.[1] ?? '';
        const a = routine ? valueOf(routine, names) : null;
        if (typeof a === 'string') problems.push({ line, msg: a });
        cur = { file: f.path, line, name: nm ? nm[1] : routine || `line ${line}`, routine, addr: typeof a === 'number' ? a & 0xffff : null, set: [], expect: [], limit: ASM_TEST_LIMIT, problems };
        const t = cur;
        t.set.push(...itemsOf(r, line, names, false, problems, (k, v) => {
          if (k.toLowerCase() !== 'limit') return false;
          const n = valueOf(v, names);
          if (typeof n === 'number' && n > 0) t.limit = n; else problems.push({ line, msg: `limit= is the instructions the test may run: ${v}` });
          return true;
        }));
        out.push(t);
        return;
      }
      if (!cur) { out.push({ file: f.path, line, name: `line ${line}`, routine: '', addr: null, set: [], expect: [], limit: ASM_TEST_LIMIT, problems: [{ line, msg: `@${kw} belongs to a @test above it` }] }); return; }
      const t: AsmTest = cur;
      if (kw === 'with') t.set.push(...itemsOf(rest, line, names, false, t.problems));
      else t.expect.push(...itemsOf(rest, line, names, true, t.problems));
    });
  }
  return out;
}

/** a machine the tests run in: the program in memory, a routine called (asmMachine's) */
export interface AsmTestMachine {
  cpu: { a: number; x: number; y: number; p: number; pc: number; s: number };
  mem: Uint8Array; own: Uint8Array; mine: Uint8Array;
  inScript: boolean;
  cycles: number; instructions: number;
  /** the address of the instruction run last, and how the run ended (null: it goes on) */
  at: number;
  end: string | null;
  runUntil(stop: null, max?: number): 'stopped' | 'ended' | 'more';
}

const hex2 = (n: number) => `$${(n & 0xff).toString(16).padStart(2, '0')}`;
const hexA = (n: number) => `$${(n & 0xffff).toString(16).padStart(4, '0')}`;

/** Run the test `t` in the machine `make` gives (asmMachine of the program, its limit the test's). */
export function runAsmTest(t: AsmTest, make: (limit: number) => AsmTestMachine): AsmTestResult {
  const fail = (fails: AsmTestFail[]): AsmTestResult => ({ test: t, ok: false, fails, cycles: 0, instructions: 0 });
  if (t.problems.length) return fail(t.problems);
  if (t.addr == null) return fail([{ line: t.line, msg: `${t.routine} has no address` }]);
  if (!t.expect.length) return fail([{ line: t.line, msg: 'The test expects nothing: an @expect line under it says what must hold after the routine (A=… $fb=… cycles<=…)' }]);
  let m: AsmTestMachine;
  try { m = make(t.limit); } catch (e) { return fail([{ line: t.line, msg: e instanceof Error ? e.message : String(e) }]); }
  const peek = (a: number) => (m.mine[a & 0xffff] ? m.own[a & 0xffff] : m.mem[a & 0xffff]);
  const poke = (a: number, v: number) => { if (m.mine[a & 0xffff]) m.own[a & 0xffff] = v & 0xff; else m.mem[a & 0xffff] = v & 0xff; };
  // the routine called as with a JSR (its RTS ends the run), from the start's registers: A, X and Y 0, interrupts off
  const cpu = m.cpu;
  cpu.pc = t.addr; cpu.a = 0; cpu.x = 0; cpu.y = 0;
  for (const it of t.set) {
    const v = it.bytes[0];
    if (it.target.kind === 'reg') cpu[it.target.reg.toLowerCase() as 'a' | 'x' | 'y'] = v;
    else if (it.target.kind === 'flag') cpu.p = v ? cpu.p | FLAG_BITS[it.target.flag] : cpu.p & ~FLAG_BITS[it.target.flag];
    else if (it.target.kind === 'mem') it.bytes.forEach((b, k) => poke(it.target.kind === 'mem' ? it.target.addr + k : 0, b));
  }
  m.inScript = !!m.mine[t.addr];
  const c0 = m.cycles, i0 = m.instructions;
  m.runUntil(null);
  const cycles = m.cycles - c0, instructions = m.instructions - i0;
  const fails: AsmTestFail[] = [];
  if (m.end !== 'rts') {
    const why = m.end === 'limit' ? `did not return within ${t.limit.toLocaleString('en-US')} instructions (a loop that never ends? limit= on the @test line gives it more)`
      : m.end === 'brk' ? `stopped at ${hexA(m.at)} on a BRK, or a call into the ROMs (a run in memory only has none, only the KERNAL's printing routines)`
        : m.end === 'jam' ? `jammed the CPU at ${hexA(m.at)}: did it run into data?` : `did not return with its RTS (${m.end ?? 'it stopped'})`;
    return { test: t, ok: false, fails: [{ line: t.line, msg: `${t.routine} ${why}` }], cycles, instructions };
  }
  for (const it of t.expect) {
    const want = it.bytes;
    if (it.target.kind === 'cycles') {
      const n = want[0], okc = it.op === '=' ? cycles === n : it.op === '<' ? cycles < n : it.op === '<=' ? cycles <= n : it.op === '>' ? cycles > n : cycles >= n;
      if (!okc) fails.push({ line: it.line, msg: `cycles${it.op}${n}: it took ${cycles}` });
    } else if (it.target.kind === 'reg') {
      const got = cpu[it.target.reg.toLowerCase() as 'a' | 'x' | 'y'];
      if (got !== want[0]) fails.push({ line: it.line, msg: `${it.target.reg}: expected ${hex2(want[0])} (${want[0]}), got ${hex2(got)} (${got})` });
    } else if (it.target.kind === 'flag') {
      const got = cpu.p & FLAG_BITS[it.target.flag] ? 1 : 0;
      if (got !== want[0]) fails.push({ line: it.line, msg: `the flag ${it.target.flag}: expected ${want[0]}, got ${got}` });
    } else {
      const tg = it.target, got = want.map((_, k) => peek(tg.addr + k));
      if (got.some((g, k) => g !== want[k])) {
        const at = tg.text.startsWith('$') ? hexA(tg.addr) : `${tg.text} (${hexA(tg.addr)})`;
        fails.push({ line: it.line, msg: tg.word ? `${at}: expected the word ${hexA(want[0] | (want[1] << 8))}, got ${hexA(got[0] | (got[1] << 8))}` : `${at}: expected ${want.map(hex2).join(' ')}, got ${got.map(hex2).join(' ')}` });
      }
    }
  }
  return { test: t, ok: !fails.length, fails, cycles, instructions };
}

/** The routine a new test is for: the label of the line `line` of `lines` (1-based), else the nearest above it that is a
 *  name of the program (`names`); its line, or null when there is none. */
export function asmRoutineAt(lines: readonly string[], line: number, names: ReadonlyMap<string, number>): { name: string; line: number } | null {
  for (let l = Math.min(line, lines.length); l >= 1; l--) {
    const id = /^\s*([A-Za-z_][\w.]*)\s*:?(?=\s|$|:)/.exec(lines[l - 1])?.[1];
    if (id && names.has(id)) return { name: id, line: l };
  }
  return null;
}

/** A new test's lines for the routine `routine` (in the language's comments): what to set and what to expect, to fill in. */
export function asmTestLines(routine: string, lang: ScriptLang): string[] {
  const c = lang === '64tass' ? ';' : '//';
  return [`${c} @test "${routine}" ${routine} A=$00`, `${c} @expect A=$00`];
}

/** The tests of the program `c` in the sources `files`, each run (`make`: the machine, a fresh one each). */
export function runAsmTests(c: Pick<AsmCheck, 'names'>, files: readonly { path: string; text: string }[], lang: ScriptLang, make: (limit: number) => AsmTestMachine): AsmTestResult[] {
  return asmTests(files, lang, c.names).map(t => runAsmTest(t, make));
}
