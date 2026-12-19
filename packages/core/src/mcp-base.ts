/* =====================================================================
 * What every tool Mimir gives an AI client over MCP (spec 13.11) is made of: what a tool is, what an answer is, how
 * an address is read, and the text helpers of the answers. The tools that read the project are in mcp.ts, the ones
 * that run the debugger, read and write an Assembler project's files and build are in mcp-live.ts.
 * ===================================================================== */
import type { Addr } from './types';
import { h2, h4 } from './util/hex';

/** a tool as tools/list gives it; `write`: it changes the project or its files (shown to the user first, unless they
 *  allowed changes without asking); `act`: it does something in the app that changes nothing of the project (runs the
 *  debugger, builds), which a client may not do when it is to read only. The others only read */
export interface McpTool { name: string; title: string; description: string; inputSchema: Record<string, unknown>; write?: boolean; act?: boolean }

/** a tool's answer; `isError`: the tool could not do what was asked, and the text says why; `image`: a picture with
 *  it, a PNG's bytes (the C64's screen) */
export interface McpAnswer { text: string; isError?: boolean; image?: Uint8Array }

export const ADDRESS = { type: ['string', 'integer'], description: 'An address: "$c000", "0xc000", a decimal number, or a name of the program (a label or a zero-page variable, as "irq_top")' };
export const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

/** the most lines, rows and bytes one answer has, and the most one call asks for */
export const MCP_LIMITS = {
  lines: 400, rows: 500, bytes: 2048, hits: 200, changes: 200, text: 2000,
  /** debug: the actions of a call, the seconds it waits for a run to stop; debugger_state: instructions, trace rows */
  actions: 32, wait: 30, code: 60, trace: 200,
  /** asm_write: the edits of a call, the files they are in, the characters of one edit's text */
  edits: 50, files: 20, fileText: 400_000,
} as const;

/** what was asked cannot be done as asked: the answer is an error that says how to ask */
export class Refused extends Error {}
export const refuse = (why: string): never => { throw new Refused(why); };

/** a program's names: the address of each, and the name an address has (null: none) */
export interface McpNames { byName: ReadonlyMap<string, Addr>; of: (a: Addr) => string | null }

/** an address as a tool takes it; `top`: the highest it may be ($10000 for an end) */
export function addressOf(v: unknown, names: McpNames, what: string, top = 0xffff): Addr {
  let a: number | undefined;
  if (typeof v === 'number') a = v;
  else if (typeof v === 'string') {
    const t = v.trim();
    if (/^\$[0-9a-f]{1,5}$/i.test(t)) a = parseInt(t.slice(1), 16);
    else if (/^0x[0-9a-f]{1,5}$/i.test(t)) a = parseInt(t.slice(2), 16);
    else if (/^\d{1,6}$/.test(t)) a = parseInt(t, 10);
    else {
      a = names.byName.get(t);
      if (a == null) refuse(`${what}: the program has no name "${t.slice(0, 64)}". An address is "$c000", "0xc000", a decimal number or a name (search finds names)`);
    }
  }
  if (a == null || !Number.isInteger(a)) return refuse(`${what}: an address is missing`);
  if (a < 0 || a > top) return refuse(`${what}: $${a.toString(16)} is outside $0000-$${top.toString(16)}`);
  return a;
}
export const intOf = (v: unknown, def: number, max: number, min = 1): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : def);
export const args = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

export const $ = (a: Addr) => `$${h4(a)}`;
export const span = (s: Addr, e: Addr) => (e - s > 1 ? `${$(s)}-${$(e - 1)}` : $(s));
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** a byte as the text column shows it: PETSCII's letters, digits and signs, a dot for the rest */
export const petChar = (v: number): string => (v >= 0x20 && v <= 0x5f ? String.fromCharCode(v === 0x5c ? 0x2e : v) : v >= 0xc1 && v <= 0xda ? String.fromCharCode(v - 0x80) : v >= 0x01 && v <= 0x1a ? String.fromCharCode(v + 0x60) : '.');

/** bytes as rows of a hex dump with the text they spell, 16 a row; `byteAt` null: no byte is known there (`--`) */
export function hexRows(at: Addr, n: number, byteAt: (a: Addr) => number | null): string[] {
  const out: string[] = [];
  for (let row = at; row < at + n; row += 16) {
    let hex = '', txt = '';
    for (let i = 0; i < 16 && row + i < at + n; i++) { const v = byteAt(row + i); hex += `${i === 8 ? '  ' : i ? ' ' : ''}${v != null ? h2(v) : '--'}`; txt += v != null ? petChar(v) : ' '; }
    out.push(`${h4(row)}  ${hex.padEnd(49)}  ${txt}`);
  }
  return out;
}
