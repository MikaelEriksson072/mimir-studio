/* =====================================================================
 * The tools of an AI client (MCP, spec 13.11) that run the program and work on an Assembler project's files:
 *
 *   debugger_state   the app's debugger as it stands (read)
 *   debug            what the debugger is asked to do: start, step, run on, breakpoints, step back (act)
 *   screen           the C64's screen as the debugger has it: its picture and its 25 lines of text (read)
 *   asm_read         an Assembler project's files and their lines (read)
 *   asm_check        whether its sources assemble, and what is wrong (read)
 *   asm_write        its text files changed: lines replaced, lines put in, a whole file (write)
 *   build_run        the project built and started in Mimir's C64 (act)
 *
 * As the tools of mcp.ts, nothing here talks to a client, runs a debugger or writes a file. The debugger is the one
 * a JavaScript script is given (debug.live, script-debug-live.ts): what a client asks of it is planned here as the
 * requests a script's run leaves (ScriptDebugRequest), and the window carries them out as it does a script's. An
 * Assembler project is read as a script reads it (ScriptAssemblerData), and a change comes back as a plan the window
 * writes once the user has said yes.
 * ===================================================================== */
import type { Addr } from './types';
import { $, ADDRESS, MCP_LIMITS, Refused, addressOf, args, count, hexRows, intOf, obj, refuse, span, type McpAnswer, type McpNames, type McpTool } from './mcp-base';
import { asmLint } from './asm-lint';
import { isProjectFile } from './project';
import { ASM_SOURCE, ASM_TEXT, checkAsm, type AsmCheck } from './asm-project';
import { condText, tidyCond } from './break-cond';
import { breakKey } from './break-list';
import { shotPng } from './c64/screen-shot';
import { OPC } from './cpu/opcodes';
import { disassembleBytes } from './script';
import { ASSEMBLER_FILE_MAX, type ScriptAssemblerData } from './script-assembler';
import type { ScriptDebugMarks, ScriptDebugRequest } from './script-debug';
import { debugCommandText, type ScriptDebugCommand, type ScriptDebugLive } from './script-debug-live';
import { traceLine, traceRows } from './script-debug-tools';
import { C64_COLOR_NAMES } from './script-screen';
import { h2, h4 } from './util/hex';

const FILE = { type: 'string', maxLength: 200, description: 'A file of the Assembler project, by its path in the project\'s folder, as "main.asm" or "lib/irq.asm"' };
const ACTIONS = ['start', 'stop', 'step', 'over', 'out', 'continue', 'pause', 'run_to', 'run_to_raster', 'back', 'back_over', 'back_out', 'set', 'poke', 'breakpoint'] as const;

export const MCP_LIVE_TOOLS: readonly McpTool[] = [
  { name: 'debugger_state', title: 'Debugger state',
    description: 'Mimir\'s debugger as it stands: whether it is on, running or stopped, where (the address, its name, the line of an Assembler project\'s source), the registers and flags, the instruction that runs next, the raster beam and $01 (the whole C64), the calls it is in, and the breakpoints with how often each was reached. Optionally the code from the PC on and the last instructions that ran. The machine\'s memory is read with memory and "live".',
    inputSchema: obj({
      code: { type: 'integer', minimum: 0, maximum: MCP_LIMITS.code, description: 'How many instructions from the PC on to disassemble (8 when not given, 0: none)' },
      trace: { type: 'integer', minimum: 0, maximum: MCP_LIMITS.trace, description: 'How many of the last instructions that ran to list, each with the registers it ran with (none when not given)' },
      stack: { type: 'boolean', description: 'true: the bytes of the stack too' },
    }) },
  { name: 'debug', title: 'Debug', act: true,
    description: 'Run the program in Mimir\'s debugger: start it, step, run on to a breakpoint or an address, pause, step back, set a register or bytes of memory, put a breakpoint in or take one away. The actions are done in order, each when the one before it has stopped; the answer says how the debugger stands then. Nothing of the project is changed but its breakpoints. Refused when the user has set Mimir to read only.',
    inputSchema: obj({
      actions: { type: 'array', minItems: 1, maxItems: MCP_LIMITS.actions, description: 'What the debugger is to do, in this order',
        items: obj({
          do: { type: 'string', enum: [...ACTIONS], description: 'start: Debug from the program\'s start, stopped there (or running on with "go"); stop: stop debugging; step: one instruction (or "count"); over: over a JSR\'s routine; out: out of the routine; continue: run on (to a breakpoint, if one is met); pause: stop a run that goes on; run_to: on to an address (or a file\'s line); run_to_raster: on to a raster line; back, back_over, back_out: steps back in the run (the whole C64, with its past kept); set: a register; poke: bytes of memory; breakpoint: one put in, or taken away with "on" false' },
          machine: { type: 'string', enum: ['c64', 'memory'], description: 'start: the whole C64 ("c64": its screen, raster, interrupts, disk drive) or the 6510 with the program\'s memory only ("memory"). Not given: what the user has Debug set to' },
          from: { ...ADDRESS, description: 'start: at this address instead of the program\'s start (a re-assembled program)' },
          go: { type: 'boolean', description: 'start: true runs on at once, to the first breakpoint' },
          address: { ...ADDRESS, description: 'run_to, poke and breakpoint: the address (a breakpoint and run_to: an instruction\'s first byte, as listing shows it)' },
          file: { ...FILE, description: 'An Assembler project: the file of run_to\'s or breakpoint\'s line (in place of an address)' },
          line: { type: 'integer', minimum: 1, description: 'An Assembler project: the line of that file, from 1' },
          count: { type: 'integer', minimum: 1, maximum: 100000, description: 'step and back: how many instructions (1 when not given)' },
          raster: { type: 'integer', minimum: 0, maximum: 311, description: 'run_to_raster: the raster line' },
          register: { type: 'string', enum: ['pc', 'a', 'x', 'y', 'sp', 'p'], description: 'set: the register' },
          value: { ...ADDRESS, description: 'set: the register\'s value (a byte; for pc an address or a name)' },
          bytes: { type: 'array', minItems: 1, maxItems: 256, items: { type: 'integer', minimum: 0, maximum: 255 }, description: 'poke: the bytes written from the address on' },
          on: { type: 'boolean', description: 'breakpoint: false takes it away (true when not given)' },
        }, ['do']) },
      wait: { type: 'integer', minimum: 0, maximum: MCP_LIMITS.wait, description: 'How many seconds to wait for a run to stop before answering (5 when not given). A run that still goes on then is answered as running: the action pause stops it' },
    }, ['actions']) },
  { name: 'screen', title: 'C64 screen',
    description: 'The screen of Mimir\'s C64 as the debugger has it now: its picture (a PNG of 384 × 272 pixels, the border included) and the 25 lines of its text screen. It needs the debugger on in the whole C64: debug with the action start and machine "c64", or build_run.',
    inputSchema: obj({ picture: { type: 'boolean', description: 'false: the text only (the picture comes along when not given)' } }) },
  { name: 'asm_read', title: 'Assembler project: read',
    description: `An Assembler project's files. Without "file": the files of the project's folder with their sizes, the main file and the assembler. With "file": its lines with their numbers, as the editor has them now (what is not saved yet too), at most ${MCP_LIMITS.lines} lines an answer; the answer says where the next part starts.`,
    inputSchema: obj({
      file: FILE,
      from: { type: 'integer', minimum: 1, description: 'The first line wanted (1 when not given)' },
      lines: { type: 'integer', minimum: 1, maximum: MCP_LIMITS.lines, description: 'How many lines at most (200 when not given)' },
    }) },
  { name: 'asm_check', title: 'Assembler project: check',
    description: 'Whether an Assembler project\'s sources assemble as they are now, checked with Mimir\'s own assembler: the errors by file and line, the warnings and likely mistakes, where the program starts, the memory it fills and what it printed.',
    inputSchema: obj({}) },
  { name: 'asm_write', title: 'Assembler project: write', write: true,
    description: 'Change an Assembler project\'s text files (sources, includes, notes; not batch files, shell scripts, makefiles or scripts, which run on the user\'s computer): replace lines, put lines in, or write a whole file (one that is not there is made). The line numbers of every edit of a call are those asm_read gives now. Unless the user has allowed changes without asking, Mimir shows them the changes first and they apply or decline them. The answer says what was written and whether the sources assemble then.',
    inputSchema: obj({
      edits: { type: 'array', minItems: 1, maxItems: MCP_LIMITS.edits, description: 'The edits. With "from" and "to": those lines are replaced by the text. With "from" alone: the text is put in before that line (the line after the last: at the end). With neither: the whole file is the text',
        items: obj({
          file: FILE,
          from: { type: 'integer', minimum: 1, description: 'The first line replaced, or the line the text is put in before' },
          to: { type: 'integer', minimum: 1, description: 'The last line replaced' },
          text: { type: 'string', maxLength: MCP_LIMITS.fileText, description: 'The new lines ("" with "from" and "to" takes the lines away)' },
        }, ['file', 'text']) },
      reason: { type: 'string', maxLength: 500, description: 'A line for the user saying why, shown with the changes' },
    }, ['edits']) },
  { name: 'build_run', title: 'Build and run', act: true,
    description: 'Build the project and start the program in Mimir\'s C64 with the debugger on and running (screen then shows its picture, the action pause of debug stops it). A re-assembled program is built with Mimir\'s own assembler and verified to be byte for byte the original first; an Assembler project is built with the assembler the user has set up (Kick Assembler or 64tass), what is not saved written first. With "run" false it is built only. The answer says how the build went. Refused when the user has set Mimir to read only.',
    inputSchema: obj({
      run: { type: 'boolean', description: 'false: build (and verify) only, start nothing' },
      wait: { type: 'integer', minimum: 0, maximum: MCP_LIMITS.wait, description: 'How many seconds the program runs before the answer says how it stands (2 when not given)' },
    }) },
];

/** what a tool that acts (debug, build_run) answers when the user has set Mimir to read only */
export const MCP_READ_ONLY = 'Mimir is set to let MCP clients read only (Settings → MCP → What clients may do): nothing was done. The user can change the setting.';

// ---- the debugger --------------------------------------------------------------------------------------------

/** a breakpoint as the tools show it: at an address (the re-assembler's) or on a file's line (the Assembler's) */
export interface McpBreakpoint { at?: Addr; file?: string; line?: number; off?: boolean; cond?: string }

/** The app's debugger as the tools read it: whose it is, what Debug is set to run in, how it stands (null: it is not
 *  debugging), the program's names, its breakpoints, and (the Assembler's) the line of an address. */
export interface McpDebugInfo {
  in: 'reassembler' | 'assembler';
  machine: 'memory' | 'c64';
  live: ScriptDebugLive | null;
  names: McpNames;
  breakpoints: McpBreakpoint[];
  /** the names code is shown with, when they are more than the program's own (the KERNAL's, the chips') */
  labels?: ReadonlyMap<Addr, string>;
  lineAt?: (a: Addr) => { file: string; line: number } | null;
}

/** the re-assembler's breakpoints as the tools show them */
export function mcpBreakpointsOf(m: ScriptDebugMarks): McpBreakpoint[] {
  const off = new Set(m.off ?? []);
  return [...m.breakpoints].sort((a, b) => a - b).map(at => { const c = tidyCond(m.conds[at]); return { at, ...(off.has(breakKey(at)) ? { off: true } : {}), ...(c ? { cond: condText(c) } : {}) }; });
}

const WHOSE = { reassembler: 'the re-assembler\'s', assembler: 'the Assembler\'s' } as const;
const MACHINE = { c64: 'the whole C64', memory: 'memory only (the 6510 and the program\'s memory: no screen, raster or interrupts)' } as const;
const FLAGS = 'NV-BDIZC';
const flags = (p: number): string => [...FLAGS].map((f, i) => (f === '-' ? '-' : p & (0x80 >> i) ? f : f.toLowerCase())).join('');
const named = (names: McpNames, a: Addr): string => `${$(a)}${names.of(a) ? ` ${names.of(a)}` : ''}`;
/** the names code is shown with: the program's own, and the others the tools know by name (the KERNAL's, the chips') */
const labelsOf = (names: McpNames): ReadonlyMap<Addr, string> => { const m = new Map<Addr, string>(); for (const [n, a] of names.byName) if (!m.has(a)) m.set(a, names.of(a) ?? n); return m; };

function breakpointsText(info: McpDebugInfo): string {
  const hits = new Map(info.live?.hits ?? []);
  if (!info.breakpoints.length) return 'Breakpoints: none';
  const one = (b: McpBreakpoint) => `${b.at != null ? named(info.names, b.at) : `${b.file} line ${b.line}`}${b.cond ? ` when ${b.cond}` : ''}${b.off ? ' (switched off)' : ''}${b.at != null && hits.get(b.at) ? ` (reached ${count(hits.get(b.at)!, 'time')})` : ''}`;
  return `Breakpoints (${info.breakpoints.length}): ${info.breakpoints.slice(0, 40).map(one).join(', ')}${info.breakpoints.length > 40 ? ` and ${info.breakpoints.length - 40} more` : ''}`;
}

/** the instructions from `at` on, as the memory has them */
function codeFrom(mem: Uint8Array, at: Addr, n: number, labels: ReadonlyMap<Addr, string>, info: McpDebugInfo): string[] {
  const out: string[] = [];
  let p = at;
  for (let i = 0; i < n && p < 0x10000; i++) {
    const len = OPC[mem[p]].len, ins = disassembleBytes(mem.subarray(p, Math.min(0x10000, p + len)), p, labels)[0];
    if (!ins) break;
    const l = info.lineAt?.(p), name = labels.get(p);
    if (name) out.push(`${''.padEnd(16)}${name}:`);
    out.push(`${h4(p)}  ${Array.from(mem.subarray(p, p + ins.n), h2).join(' ').padEnd(8)}  ${l ? `${ins.text.padEnd(24)} ; ${l.file} line ${l.line}` : ins.text}`);
    p += ins.n;
  }
  return out;
}

/** the debugger as it stands, in words (debugger_state, and what debug and build_run end their answers with) */
export function mcpDebuggerText(info: McpDebugInfo, input: unknown = {}): string {
  const a = args(input), d = info.live, out: string[] = [];
  if (!d) {
    out.push(`The debugger is not on (${WHOSE[info.in]}; Debug is set to run in ${info.machine === 'c64' ? 'the whole C64' : 'memory only'}).`);
    out.push('debug with the action start starts it, stopped at the program\'s start; build_run builds the project and runs it in Mimir\'s C64.');
    out.push(breakpointsText(info));
    return out.join('\n');
  }
  const r = d.regs, mem = d.mem, labels = info.labels ?? labelsOf(info.names);
  out.push(`${WHOSE[d.in][0].toUpperCase()}${WHOSE[d.in].slice(1)} debugger, ${MACHINE[d.machine]}: ${d.running ? 'running (what is read here is as of this moment; the action pause of debug stops it)' : `stopped at ${d.where}`}${d.ended ? `. The run has ended: ${d.ended}` : ''}`);
  out.push(`PC ${$(r.pc)}  A $${h2(r.a)}  X $${h2(r.x)}  Y $${h2(r.y)}  SP $${h2(r.s)}  P $${h2(r.p)} ${flags(r.p)}`);
  const next = disassembleBytes(mem.subarray(r.pc, Math.min(0x10000, r.pc + 3)), r.pc, labels)[0];
  if (next) out.push(`Next: ${h4(r.pc)}  ${Array.from(mem.subarray(r.pc, r.pc + next.n), h2).join(' ').padEnd(8)}  ${next.text}`);
  out.push(`Ran: ${count(d.instructions, 'instruction')}, ${count(d.cycles, 'cycle')}${d.seconds != null ? ` (${d.seconds.toFixed(2)} s of the C64's time)` : ''}`);
  if (d.beam) out.push(`Raster: line ${d.beam.line}, cycle ${d.beam.cycle}${d.beam.compare != null ? `; the raster interrupt is set for line ${d.beam.compare}${d.beam.irq ? ' and is on' : ' (not switched on)'}` : ''}${d.port != null ? `; $01 = $${h2(d.port)}` : ''}`);
  if (d.typed) out.push(`Started by: ${d.typed} typed at READY`);
  if (d.has.length) out.push(`The C64 has: ${d.has.join(', ')}`);
  // (the stack is listed from its bottom, $01ff, down: the innermost call is the last)
  const calls = d.stack.filter(e => e.ret && e.ret.by !== 'start').reverse();
  if (calls.length) {
    out.push(`In ${count(calls.length, 'call')}, the innermost first:`);
    for (const e of calls.slice(0, 16)) {
      const to = e.ret!.to;
      if (e.ret!.by === 'interrupt') { out.push(`  an interrupt, which came before ${named(info.names, to)}`); continue; }
      const from = (to - 3) & 0xffff, dest = mem[from] === 0x20 ? mem[(from + 1) & 0xffff] | (mem[(from + 2) & 0xffff] << 8) : null;
      out.push(`  ${dest != null ? named(info.names, dest) : 'a routine'}, called from ${$(from)} (returns to ${$(to)})`);
    }
    if (calls.length > 16) out.push(`  … and ${calls.length - 16} more`);
  }
  if (a.stack === true) out.push(`Stack, from the top ($01${h2((r.s + 1) & 0xff)}): ${d.stack.length ? d.stack.slice(-64).reverse().map(e => h2(e.value)).join(' ') : 'empty'}${d.stack.length > 64 ? ' …' : ''}`);
  if (d.loads.length) out.push(`KERNAL loads so far (${d.loads.length}): ${d.loads.slice(-6).map(c => `${c.kind} "${c.name}" from device ${c.device}${c.start != null && c.end != null ? ` to ${span(c.start, c.end)}` : ''}${c.error != null ? ` (error ${c.error})` : ''}`).join('; ')}`);
  if (d.canFreeze) out.push('The cartridge in the port has a freeze button that works now.');
  out.push(breakpointsText(info));
  if (!d.running && d.machine === 'c64') out.push(d.canBack ? 'A step back can be taken (the run\'s past is kept).' : 'No step back can be taken: the run\'s past is not kept (Rewind in the C64 screen\'s Views keeps it).');
  const code = intOf(a.code, 8, MCP_LIMITS.code, 0), trace = intOf(a.trace, 0, MCP_LIMITS.trace, 0);
  if (code) out.push('', `Code from the PC (address, bytes, instruction):`, ...codeFrom(mem, r.pc, code, labels, info));
  if (trace) {
    const rows = traceRows(d.trace.slice(-trace), labels);
    out.push('', rows.length ? `The last ${count(rows.length, 'instruction')} that ran, the latest last (each with the registers it ran with):` : 'No trace of the instructions that ran is kept in this run.', ...rows.map(traceLine));
  }
  return out.join('\n');
}

/** what debug's actions come to: the requests to the app's debugger, in order (each a script's request: breakpoints
 *  as they are to be, then Debug started, then commands), what each is in words, and how long to wait at the end */
export interface McpDebugPlan { steps: { request: ScriptDebugRequest; text: string[] }[]; wait: number; /** the last action stops debugging or leaves a run going on */ ends: 'stop' | 'run' | null }

/** what the plan is made from: whose debugger, the program's names, and the breakpoints as they are (the
 *  re-assembler's marks, the Assembler's lines with the files it has) */
export interface McpDebugCtx {
  in: 'reassembler' | 'assembler';
  names: McpNames;
  marks?: ScriptDebugMarks;
  lines?: readonly { file: string; line: number }[];
  files?: readonly string[];
}

const REGS: Readonly<Record<string, 'pc' | 'a' | 'x' | 'y' | 's' | 'p'>> = { pc: 'pc', a: 'a', x: 'x', y: 'y', sp: 's', s: 's', p: 'p' };

/** debug's actions as a plan (nothing is done); or why there is none */
export function mcpDebugPlan(ctx: McpDebugCtx, input: unknown): McpDebugPlan | { error: string } {
  const a = args(input), list = Array.isArray(a.actions) ? a.actions : null;
  if (!list?.length) return { error: 'actions: give at least one action, as {"do": "start"} or {"do": "step", "count": 3}' };
  if (list.length > MCP_LIMITS.actions) return { error: `actions: at most ${MCP_LIMITS.actions} in one call (${list.length} given)` };
  const asm = ctx.in === 'assembler';
  // the breakpoints as they stand through the call
  const marks: ScriptDebugMarks | null = ctx.marks ? { breakpoints: [...ctx.marks.breakpoints], conds: { ...ctx.marks.conds }, accessStops: ctx.marks.accessStops.map(s => ({ ...s })), watches: [...ctx.marks.watches] } : null;
  let lines = (ctx.lines ?? []).map(l => ({ ...l }));
  const fileOf = (v: unknown, what: string): string => {
    const p = typeof v === 'string' ? v.trim().replace(/\\/g, '/') : '';
    if (!p) return refuse(`${what}: the file is missing`);
    const have = (ctx.files ?? []).find(f => f === p) ?? (ctx.files ?? []).find(f => f.toLowerCase() === p.toLowerCase());
    return have ?? refuse(`${what}: the project has no file "${p.slice(0, 80)}" (asm_read lists its files)`);
  };
  const lineOf = (v: unknown, what: string): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v < 1_000_000 ? v : refuse(`${what}: the line is missing (a number from 1)`));
  const steps: McpDebugPlan['steps'] = [];
  let cur: { request: ScriptDebugRequest; text: string[]; phase: number } | null = null;
  /** the request the next action of `phase` goes into: a new one when the one being made is past that */
  const at = (phase: number) => { if (!cur || cur.phase > phase || (phase === 1 && cur.phase === 1)) { cur = { request: {}, text: [], phase }; steps.push(cur); } cur.phase = phase; return cur; };
  const cmd = (c: ScriptDebugCommand) => { const s = at(2); (s.request.commands ??= []).push(c); s.text.push(debugCommandText(c)); };
  let ends: McpDebugPlan['ends'] = null;
  try {
    list.forEach((raw, i) => {
      const c = args(raw), what = `action ${i + 1} (${String(c.do).slice(0, 16)})`;
      ends = null;
      switch (c.do) {
        case 'breakpoint': {
          const on = c.on !== false;
          if (asm) {
            if (c.file == null) return refuse(`${what}: an Assembler project's breakpoint is on a file's line: give file and line`);
            const file = fileOf(c.file, what), line = lineOf(c.line, what);
            lines = lines.filter(l => !(l.file === file && l.line === line));
            if (on) lines.push({ file, line });
            const s = at(0); s.request.breakpoints = lines.map(l => ({ ...l })); s.text.push(`${on ? 'a breakpoint on' : 'no breakpoint on'} ${file} line ${line}`);
          } else {
            if (!marks) return refuse(`${what}: the project's breakpoints are not known`);
            const addr = addressOf(c.address, ctx.names, `${what}: address`);
            marks.breakpoints = marks.breakpoints.filter(x => x !== addr);
            if (on) marks.breakpoints.push(addr); else delete marks.conds[addr];
            const s = at(0); s.request.marks = { ...marks, breakpoints: [...marks.breakpoints], conds: { ...marks.conds } }; s.text.push(`${on ? 'a breakpoint at' : 'no breakpoint at'} ${named(ctx.names, addr)}`);
          }
          return undefined;
        }
        case 'start': {
          const machine = c.machine === 'c64' || c.machine === 'memory' ? c.machine : undefined, go = c.go === true;
          if (c.from != null && asm) return refuse(`${what}: an Assembler project's Debug starts at the program's start (run_to goes on to a line)`);
          const from = c.from != null ? addressOf(c.from, ctx.names, `${what}: from`) : undefined;
          const s = at(1); s.request.open = { go, ...(machine ? { machine } : {}), ...(from != null ? { from } : {}) };
          s.text.push(`Debug started${machine === 'c64' ? ' in the whole C64' : machine === 'memory' ? ' in memory only' : ''}${from != null ? ` from ${named(ctx.names, from)}` : ''}${go ? ', running on' : ''}`);
          if (go) ends = 'run';
          return undefined;
        }
        case 'step': cmd({ do: 'step', n: intOf(c.count, 1, 100_000) }); break;
        case 'over': cmd({ do: 'over' }); break;
        case 'out': cmd({ do: 'out' }); break;
        case 'continue': cmd({ do: 'continue' }); ends = 'run'; break;
        case 'pause': cmd({ do: 'pause' }); break;
        case 'stop': cmd({ do: 'stop' }); ends = 'stop'; break;
        case 'back': cmd({ do: 'back', n: intOf(c.count, 1, 100_000_000) }); break;
        case 'back_over': cmd({ do: 'backOver' }); break;
        case 'back_out': cmd({ do: 'backOut' }); break;
        case 'run_to':
          if (c.file != null) { if (!asm) return refuse(`${what}: a file and a line are an Assembler project's: this program's debugger runs to an address or a name`); cmd({ do: 'runToLine', file: fileOf(c.file, what), line: lineOf(c.line, what) }); }
          else cmd({ do: 'runTo', at: addressOf(c.address, ctx.names, `${what}: address`) });
          ends = 'run'; break;
        case 'run_to_raster': {
          const l = c.raster;
          if (typeof l !== 'number' || !Number.isInteger(l) || l < 0 || l > 311) return refuse(`${what}: raster: a raster line is 0 to 311`);
          cmd({ do: 'runToRaster', line: l }); ends = 'run'; break;
        }
        case 'set': {
          const reg = REGS[String(c.register ?? '').toLowerCase()];
          if (!reg) return refuse(`${what}: register: one of pc, a, x, y, sp, p`);
          const v = reg === 'pc' ? addressOf(c.value, ctx.names, `${what}: value`) : addressOf(c.value, { byName: new Map(), of: () => null }, `${what}: value`, 0xff);
          cmd({ do: 'set', reg, value: v }); break;
        }
        case 'poke': {
          const addr = addressOf(c.address, ctx.names, `${what}: address`);
          const bytes = Array.isArray(c.bytes) ? c.bytes : c.value != null ? [addressOf(c.value, { byName: new Map(), of: () => null }, `${what}: value`, 0xff)] : null;
          if (!bytes?.length || bytes.length > 256 || !bytes.every(b => typeof b === 'number' && Number.isInteger(b) && b >= 0 && b <= 255)) return refuse(`${what}: bytes: 1 to 256 bytes, each 0 to 255`);
          if (addr + bytes.length > 0x10000) return refuse(`${what}: ${count(bytes.length, 'byte')} from ${$(addr)} are not in memory`);
          cmd({ do: 'poke', at: addr, bytes: bytes as number[] }); break;
        }
        default: return refuse(`action ${i + 1}: do: "${String(c.do).slice(0, 32)}" is none of ${ACTIONS.join(', ')}`);
      }
      return undefined;
    });
  } catch (e) {
    if (e instanceof Refused) return { error: `${e.message}. None of the actions was done.` };
    throw e;
  }
  return { steps, wait: intOf(a.wait, 5, MCP_LIMITS.wait, 0), ends };
}

/** what a tool that acted heard the app say meanwhile (its notices): the reason something was not done is there */
export interface McpHeard { msg: string; kind: string }
const heardText = (heard: readonly McpHeard[]): string[] => (heard.length ? ['Mimir said meanwhile:', ...heard.slice(-12).map(h => `- ${h.kind === 'err' ? 'error: ' : h.kind === 'warn' ? 'warning: ' : ''}${h.msg.replace(/\s+/g, ' ').slice(0, 600)}`)] : []);

/** debug's answer: what was asked, what the app said meanwhile, and the debugger as it stands then */
export function mcpDebugAnswer(info: McpDebugInfo, plan: McpDebugPlan, heard: readonly McpHeard[]): McpAnswer {
  const asked = plan.steps.flatMap(s => s.text);
  const out = [`Asked of the debugger, in order: ${asked.join('; ')}.`, ...heardText(heard), ''];
  if (!info.live && plan.ends !== 'stop') out.push('The debugger is not on now: it did not start, or the run ended (what Mimir said above says why).');
  out.push(mcpDebuggerText(info));
  return { text: out.join('\n'), ...(!info.live && plan.ends !== 'stop' ? { isError: true } : {}) };
}

// ---- the C64's screen ------------------------------------------------------------------------------------------

/** the screen of the C64 the debugger runs: its 25 lines of text, and its picture as a PNG */
export function mcpScreen(live: ScriptDebugLive | null, input: unknown = {}): McpAnswer {
  const a = args(input);
  if (!live) return { text: 'The debugger is not on, so there is no C64 whose screen is shown: debug with the action start and machine "c64" starts one, build_run builds the project and runs it.', isError: true };
  if (live.machine !== 'c64' || !live.screen) return { text: 'The debugger runs in memory only (the 6510 and the program\'s memory): that has no screen. Start it in the whole C64: debug with the action start and machine "c64".', isError: true };
  const vic = live.io?.vic, out: string[] = [];
  out.push(`The C64's screen, ${live.running ? 'running (as of this moment)' : `stopped at ${live.where}`}${live.seconds != null ? `, ${live.seconds.toFixed(2)} s into the run` : ''}.`);
  if (vic) {
    const bitmap = !!(vic[0x11] & 0x20), mc = !!(vic[0x16] & 0x10), ecm = !!(vic[0x11] & 0x40), off = !(vic[0x11] & 0x10);
    out.push(`Border ${C64_COLOR_NAMES[vic[0x20] & 15]} (${vic[0x20] & 15}), background ${C64_COLOR_NAMES[vic[0x21] & 15]} (${vic[0x21] & 15}); the VIC shows ${off ? 'nothing (the screen is switched off: the border\'s colour all over)' : `${bitmap ? `a ${mc ? 'multicolour ' : ''}bitmap` : `${ecm ? 'extended colour ' : mc ? 'multicolour ' : ''}text`}`}${vic[0x15] ? `, sprites ${[...Array(8).keys()].filter(i => vic[0x15] & (1 << i)).join(' ')} on` : ''}.`);
    if (bitmap && !off) out.push('(A bitmap is shown: the lines below are what its screen memory holds read as text, which is the bitmap\'s colours, not text.)');
  }
  out.push('The text screen, 25 lines of 40 characters (spaces at a line\'s end cut):');
  live.screen.forEach((l, i) => out.push(`${String(i + 1).padStart(2)} |${l}`));
  const png = a.picture !== false && live.picture ? shotPng(live.picture) : null;
  if (png) out.push('', `The picture follows (${live.picture!.width} × ${live.picture!.height} pixels, the border included).`);
  return { text: out.join('\n'), ...(png ? { image: png } : {}) };
}

// ---- an Assembler project's files -----------------------------------------------------------------------------

const NOT_ASM = 'This is not an Assembler project: a re-assembled program\'s source is its listing (listing reads it, annotate names and comments it). project_overview says what is open.';
const NO_FOLDER = 'The Assembler project\'s folder is not read yet: try again in a moment.';
const TOOL = { kickass: 'Kick Assembler', '64tass': '64tass' } as const;

/** the files as a tool is given them: null with no Assembler project (`asm` false), or its folder not read yet */
const filesOf = (data: ScriptAssemblerData | null, asm: boolean): ScriptAssemblerData => (!asm ? refuse(NOT_ASM) : data ?? refuse(NO_FOLDER));

/** a file's path as a tool gives it, as the project has it (`mayBeNew`: one it does not have is taken as written) */
function pathOf(data: ScriptAssemblerData, v: unknown, what: string, mayBeNew = false): string {
  if (typeof v !== 'string' || !v.trim()) return refuse(`${what}: the file is missing: a path in the project's folder, as "main.asm"`);
  const p = v.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const have = data.paths.find(f => f.path === p) ?? data.paths.find(f => f.path.toLowerCase() === p.toLowerCase());
  if (have) return have.path;
  if (!mayBeNew) return refuse(`${what}: the project has no file "${p.slice(0, 120)}". Its files: ${data.paths.slice(0, 40).map(f => f.path).join(', ') || 'none'}${data.paths.length > 40 ? ' …' : ''}`);
  if (/^([A-Za-z]:|\/)/.test(p) || p.split('/').some(s => s === '..' || s === '.' || !s) || /[<>:"|?*\u0000-\u001f]/.test(p) || p.length > 200) return refuse(`${what}: "${p.slice(0, 120)}" is not a path in the project's folder (no drive, no .., none of <>:"|?*)`);
  if (/(^|\/)\.git(\/|$)/i.test(p) || isProjectFile(p)) return refuse(`${what}: "${p}" is not a client's to write (the project's own file, git's folder)`);
  return p;
}

/** files that run on the user's computer when they start them (a batch file, a shell or PowerShell script, a makefile,
 *  a script): the Assembler edits them as text, and a client does not write them */
const RUNS = /(\.(bat|cmd|sh|ps1|make|mk|mak|js|py|lua)|(^|\/)(gnu)?makefile(\.[a-z0-9]+)?)$/i;

const linesOf = (text: string): string[] => { const l = text.split(/\r?\n/); if (l.length > 1 && l[l.length - 1] === '') l.pop(); return l; };

export function mcpAsmRead(data: ScriptAssemblerData | null, asm: boolean, input: unknown = {}): McpAnswer {
  const a = args(input);
  try {
    const d = filesOf(data, asm);
    if (a.file == null) {
      const out = [`Assembler project ${d.name || 'unnamed'}, written for ${TOOL[d.lang]}. Main file: ${d.main ?? 'none yet (the project has no source)'}.`, `Files of its folder (${d.paths.length}):`];
      const w = Math.min(48, Math.max(8, ...d.paths.slice(0, 300).map(f => f.path.length)));
      for (const f of d.paths.slice(0, 300)) {
        const t = d.files[f.path];
        out.push(`  ${f.path.padEnd(w)}  ${typeof t === 'string' ? `${count(linesOf(t).length, 'line')}`.padStart(11) : ''.padStart(11)}  ${`${f.size.toLocaleString('en-US')} bytes`.padStart(15)}${f.path === d.main ? '  (the main file)' : typeof t === 'string' ? '' : '  (data)'}`);
      }
      if (d.paths.length > 300) out.push(`  … and ${d.paths.length - 300} more`);
      const outside = Object.keys(d.outside);
      if (outside.length) out.push(`Imported from outside the folder (not the project's to change): ${outside.slice(0, 20).join(', ')}${outside.length > 20 ? ' …' : ''}`);
      out.push('asm_read with "file" reads one; asm_check says whether the sources assemble.');
      return { text: out.join('\n') };
    }
    const path = pathOf(d, a.file, 'file'), t = d.files[path];
    if (typeof t !== 'string') return { text: `${path} is a data file (${(d.paths.find(f => f.path === path)?.size ?? (t as Uint8Array | undefined)?.length ?? 0).toLocaleString('en-US')} bytes), not text${t instanceof Uint8Array && t.length ? `. Its first bytes:\n${hexRows(0, Math.min(64, t.length), x => t[x]).join('\n')}` : ''}`, ...(t instanceof Uint8Array ? {} : { isError: true }) };
    const all = linesOf(t), from = intOf(a.from, 1, 10_000_000), max = intOf(a.lines, 200, MCP_LIMITS.lines);
    if (from > all.length && all.length) return refuse(`from: ${path} has ${count(all.length, 'line')}`);
    const part = all.slice(from - 1, from - 1 + max), w = String(from - 1 + part.length).length, end = from - 1 + part.length;
    return { text: [`${path}${path === d.main ? ' (the main file)' : ''}: lines ${from}-${end} of ${all.length}`, ...part.map((l, i) => `${String(from + i).padStart(w)}  ${l}`), ...(end < all.length ? [`… more follows: call asm_read with from ${end + 1}`] : [])].join('\n') };
  } catch (e) {
    if (e instanceof Refused) return { text: e.message, isError: true };
    throw e;
  }
}

/** the sources of a project checked with Mimir's own assembler as they are (null: it has no main file); `more`: files
 *  in the place of the project's (what asm_write would write) */
function checkOf(d: ScriptAssemblerData, more: Record<string, string> = {}): AsmCheck | null {
  if (!d.main || typeof ({ ...d.files, ...more })[d.main] !== 'string') return null;
  try { return checkAsm({ ...d.outside, ...d.files, ...more }, d.main, d.lang, { args: d.args }); } catch { return null; }
}
const problemLine = (p: { file: string; line: number; msg: string }): string => `  ${p.file ? `${p.file}:${p.line}` : '(no file)'}  ${p.msg.replace(/\s+/g, ' ').slice(0, 400)}`;

export function mcpAsmCheck(data: ScriptAssemblerData | null, asm: boolean): McpAnswer {
  try {
    const d = filesOf(data, asm);
    if (!d.main) return { text: 'The project has no main file yet, so there is nothing to assemble: asm_write makes a source (a file ending in .asm with code is found as the main file).', isError: true };
    const c = checkOf(d);
    if (!c) return { text: `${d.main}, the main file, could not be checked.`, isError: true };
    const out: string[] = [];
    if (c.ok) {
      out.push(`The sources assemble (${d.main} with Mimir's own assembler, as ${TOOL[d.lang]}): ${count(c.bytes, 'byte')} in ${c.ranges.map(r => span(r.start, r.end)).slice(0, 12).join(', ')}${c.ranges.length > 12 ? ' …' : ''}${c.entry != null ? `; the program starts at ${$(c.entry)}${c.entryFrom === 'basic' ? ' (the SYS of its BASIC line)' : c.entryFrom === 'label' ? ' (its start label)' : ' (its first byte)'}` : ''}.`);
    } else {
      out.push(`The sources do not assemble (${d.main} with Mimir's own assembler, as ${TOOL[d.lang]}): ${count(c.problems.length, 'error')}${c.problems.length > 60 ? ', the first 60 shown' : ''}.`);
      out.push(...c.problems.slice(0, 60).map(problemLine));
    }
    if (c.warnings.length) out.push(`Warnings (${c.warnings.length}):`, ...c.warnings.slice(0, 40).map(problemLine));
    if (c.ok) {
      const files = Object.entries(d.files).filter((e): e is [string, string] => ASM_SOURCE.test(e[0]) && typeof e[1] === 'string').map(([path, text]) => ({ path, text }));
      let lint: ReturnType<typeof asmLint> = [];
      try { lint = asmLint(c, files, d.lang); } catch { /* the check stands without them */ }
      if (lint.length) out.push(`Likely mistakes (${lint.length}; each assembles, and \`@ok\` in the line's comment says it is meant):`, ...lint.slice(0, 40).map(problemLine));
    }
    if (c.missing.length) out.push(`Files the sources name that were not found: ${c.missing.slice(0, 20).join(', ')}`);
    if (c.cpus.length) out.push(`Written for another processor than the 6502 (${c.cpus.join(', ')}): Mimir's C64 does not run that code.`);
    if (c.prints.length) out.push(`Printed by the sources (${c.prints.length}):`, ...c.prints.slice(0, 20).map(p => `  ${p.slice(0, 300)}`));
    return { text: out.join('\n') };
  } catch (e) {
    if (e instanceof Refused) return { text: e.message, isError: true };
    throw e;
  }
}

/** what asm_write's edits come to: the files as they are to be, the changes as the user is shown them, the client's
 *  reason, and how the sources check with them */
export interface McpAsmWritePlan {
  writes: { path: string; text: string; isNew: boolean }[];
  /** a file's changes: where its lines are taken away (`del`) and put in (`add`), `at` the first line's number */
  shown: { path: string; isNew: boolean; added: number; removed: number; hunks: { at: number; del: string[]; add: string[] }[] }[];
  /** the files' texts the plan was made from (the window writes only while they are still these) */
  before: Record<string, string | null>;
  reason: string;
  asked: number;
  /** the sources checked as they are and as they would be (null: there is no main file to check) */
  check: { was: boolean; ok: boolean; errors: string[] } | null;
}

/** asm_write's edits as a plan (nothing is written); or why there is none: an edit that cannot be made refuses all */
export function mcpAsmWritePlan(data: ScriptAssemblerData | null, asm: boolean, input: unknown): McpAsmWritePlan | { error: string } {
  const a = args(input), list = Array.isArray(a.edits) ? a.edits : null;
  try {
    const d = filesOf(data, asm);
    if (!list?.length) return { error: 'edits: give at least one edit, as {"file": "main.asm", "from": 12, "to": 12, "text": "    lda #0"}' };
    if (list.length > MCP_LIMITS.edits) return { error: `edits: at most ${MCP_LIMITS.edits} in one call (${list.length} given)` };
    // the edits by file, with the lines of the file as it is
    const byFile = new Map<string, { whole: string | null; parts: { n: number; from: number; to: number; add: string[] }[] }>();
    list.forEach((raw, i) => {
      const e = args(raw), what = `edit ${i + 1}`;
      const path = pathOf(d, e.file, `${what}: file`, true);
      if (!ASM_TEXT.test(path)) return refuse(`${what}: ${path} is not a text file the Assembler edits (sources as .asm and .inc, notes as .txt and .md): data files are not written with asm_write`);
      if (RUNS.test(path)) return refuse(`${what}: ${path} is a file that runs on the user's computer (a batch file, shell script, makefile or script): a client does not write those, the user does`);
      const has = d.paths.some(f => f.path === path), was = d.files[path];
      if (has && typeof was !== 'string') return refuse(`${what}: ${path} is a data file, not text: asm_write does not write it`);
      if (typeof e.text !== 'string') return refuse(`${what}: text: the new lines are missing ("" with from and to takes lines away)`);
      if (e.text.length > MCP_LIMITS.fileText) return refuse(`${what}: text: at most ${MCP_LIMITS.fileText.toLocaleString('en-US')} characters`);
      const text = e.text.replace(/\r\n?/g, '\n'), f = byFile.get(path) ?? { whole: null, parts: [] };
      byFile.set(path, f);
      if (e.from == null) {
        if (e.to != null) return refuse(`${what}: to: give from too (the first line replaced)`);
        if (f.whole != null || f.parts.length) return refuse(`${what}: ${path} has another edit in this call: a whole file is written by one edit alone`);
        f.whole = text; return undefined;
      }
      if (f.whole != null) return refuse(`${what}: ${path} is written whole by another edit of this call`);
      if (typeof was !== 'string') return refuse(`${what}: ${path} is not there yet: a new file is written whole (no from and to)`);
      const n = linesOf(was).length, from = e.from, to = e.to;
      if (typeof from !== 'number' || !Number.isInteger(from) || from < 1 || from > n + 1) return refuse(`${what}: from: ${path} has ${count(n, 'line')}: a line is 1 to ${n} (${n + 1} puts the text at the end)`);
      if (to != null && (typeof to !== 'number' || !Number.isInteger(to) || to < from || to > n)) return refuse(`${what}: to: the last line replaced is ${from} to ${n} (${path} has ${count(n, 'line')})`);
      // (lines put in: a text's last line break is the line's own)
      const add = text === '' ? [] : linesOf(text.endsWith('\n') ? text : `${text}\n`);
      if (to == null && !add.length) return refuse(`${what}: text: the lines to put in before line ${from} are missing`);
      f.parts.push({ n: i + 1, from, to: to == null ? from - 1 : to, add });
      return undefined;
    });
    if (byFile.size > MCP_LIMITS.files) return { error: `edits: at most ${MCP_LIMITS.files} files in one call (${byFile.size} named)` };
    const writes: McpAsmWritePlan['writes'] = [], shown: McpAsmWritePlan['shown'] = [], before: McpAsmWritePlan['before'] = {};
    for (const [path, f] of byFile) {
      const was = d.files[path], isNew = typeof was !== 'string', old = isNew ? [] : linesOf(was as string);
      const eol = !isNew && /\r\n/.test(was as string) ? '\r\n' : '\n';
      let next: string[], hunks: McpAsmWritePlan['shown'][number]['hunks'];
      if (f.whole != null) {
        next = linesOf(f.whole);
        // (what the two have in common at the start and the end is not a change)
        let s = 0; while (s < old.length && s < next.length && old[s] === next[s]) s++;
        let e = 0; while (e < old.length - s && e < next.length - s && old[old.length - 1 - e] === next[next.length - 1 - e]) e++;
        hunks = old.length - s - e || next.length - s - e ? [{ at: s + 1, del: old.slice(s, old.length - e), add: next.slice(s, next.length - e) }] : [];
      } else {
        const parts = [...f.parts].sort((x, y) => x.from - y.from || x.to - y.to);
        for (let i = 1; i < parts.length; i++) if (parts[i].from <= parts[i - 1].to || (parts[i].from === parts[i - 1].from)) return refuse(`edit ${parts[i].n}: its lines of ${path} are another edit's of this call too (edit ${parts[i - 1].n}): give each line once`);
        next = [...old]; hunks = [];
        for (const p of [...parts].reverse()) {
          const del = old.slice(p.from - 1, p.to);
          if (del.length === p.add.length && del.every((l, i) => l === p.add[i])) continue;
          next.splice(p.from - 1, p.to - p.from + 1, ...p.add);
          hunks.unshift({ at: p.from, del, add: p.add });
        }
      }
      if (!hunks.length) continue;
      const text = next.length ? next.join(eol) + eol : '';
      if (text.length > ASSEMBLER_FILE_MAX) return refuse(`${path} would be ${text.length.toLocaleString('en-US')} characters: more than a file the Assembler writes`);
      before[path] = isNew ? null : was as string;
      writes.push({ path, text, isNew });
      shown.push({ path, isNew, added: hunks.reduce((n, h) => n + h.add.length, 0), removed: hunks.reduce((n, h) => n + h.del.length, 0), hunks });
    }
    if (!writes.length) return { error: 'Nothing to write: the files have these lines already.' };
    const was = checkOf(d), now = checkOf(d, Object.fromEntries(writes.map(w => [w.path, w.text])));
    return { writes, shown, before, reason: typeof a.reason === 'string' ? a.reason.replace(/\s+/g, ' ').trim().slice(0, 500) : '', asked: list.length,
      check: now ? { was: !!was?.ok, ok: now.ok, errors: now.ok ? [] : now.problems.slice(0, 8).map(p => `${p.file}:${p.line} ${p.msg.replace(/\s+/g, ' ').slice(0, 300)}`) } : null };
  } catch (e) {
    if (e instanceof Refused) return { error: `${e.message}. Nothing was written.` };
    throw e;
  }
}

/** a file's changes of a plan in a line: `main.asm: 3 lines put in, 1 taken away` */
export const mcpWriteLine = (s: McpAsmWritePlan['shown'][number]): string =>
  `${s.path}: ${s.isNew ? `a new file of ${count(s.added, 'line')}` : [s.added ? `${count(s.added, 'line')} put in` : '', s.removed ? `${s.removed} taken away` : ''].filter(Boolean).join(', ')}`;

/** how the sources check with a plan's changes, in a line (null: there is nothing to check) */
export const mcpWriteCheck = (p: McpAsmWritePlan): string | null => (!p.check ? null
  : p.check.ok ? `With the changes the sources assemble${p.check.was ? '' : ' (they did not before)'}.`
  : `With the changes the sources do not assemble${p.check.was ? ' (they did before)' : ' (they did not before either)'}: ${p.check.errors.join('; ')}`);

/** asm_write's answer once its plan is written (`done`), or was not */
export function mcpAsmWriteAnswer(p: McpAsmWritePlan, outcome: 'done' | 'declined' | 'readonly' | 'unanswered' | 'debugging' | 'changed', heard: readonly McpHeard[] = []): McpAnswer {
  const lines = p.shown.map(s => `- ${mcpWriteLine(s)}`);
  if (outcome !== 'done') {
    const why = outcome === 'declined' ? 'The user declined the changes in Mimir: nothing was written. Do not ask again unless they tell you to.'
      : outcome === 'unanswered' ? 'The user did not answer in Mimir in time: nothing was written. Ask them whether to try again.'
      : outcome === 'debugging' ? 'The Assembler is debugging the program, and its sources cannot change meanwhile: nothing was written. Stop it first (debug with the action stop), then write.'
      : outcome === 'changed' ? 'The files were changed in Mimir while the changes waited for the user: nothing was written. Read them again (asm_read) and ask anew.'
      : `${MCP_READ_ONLY.replace('nothing was done', 'nothing was written')}`;
    return { text: [why, 'What was asked for:', ...lines].join('\n'), isError: true };
  }
  const bad = heard.filter(h => h.kind === 'err');
  const check = mcpWriteCheck(p);
  return { text: [`Wrote ${count(p.writes.length, 'file')} of the Assembler project (the user can undo each in its editor with Ctrl+Z; a file that was not open in an editor is written as it is):`, ...lines, ...(check ? [check] : []), ...(bad.length ? heardText(bad) : [])].join('\n'), ...(bad.length ? { isError: true } : {}) };
}

// ---- build and run ---------------------------------------------------------------------------------------------

/** how a build went, as the window says it: whose (the re-assembler's verify, or the Assembler's assembler), whether
 *  it was built (null: it did not get that far), the end of what it logged, its problems, and whether the program
 *  was to be started and was */
export interface McpBuildResult {
  in: 'reassembler' | 'assembler';
  tool: string;
  ok: boolean | null;
  log: string;
  problems: { file: string; line: number; msg: string }[];
  run: boolean;
  started: boolean;
}

/** build_run's answer: the build, what the app said meanwhile, and (started) the debugger as it stands */
export function mcpBuildAnswer(r: McpBuildResult, info: McpDebugInfo, heard: readonly McpHeard[]): McpAnswer {
  const out: string[] = [];
  const tail = r.log.replace(/\r/g, '').split('\n').filter(l => l.trim()).slice(-30).map(l => `  ${l.slice(0, 300)}`);
  if (r.ok == null) out.push(`The project was not built (${r.tool}).`);
  else if (r.ok) out.push(r.in === 'reassembler' ? `Built and verified (${r.tool}): the source assembles to the original bytes.` : `Built with ${r.tool}.`);
  else out.push(r.in === 'reassembler' ? `The build failed its verification (${r.tool}): what the source assembles to is not the original bytes${r.run ? ', so the program was not started' : ''}.` : `The build with ${r.tool} failed${r.run ? ', so the program was not started' : ''}.`);
  if (r.problems.length) out.push(`Problems (${r.problems.length}):`, ...r.problems.slice(0, 40).map(problemLine));
  if (tail.length && (!r.ok || !r.run)) out.push('The end of the build\'s log:', ...tail);
  out.push(...heardText(heard));
  if (r.run && r.ok) out.push('', r.started ? 'Mimir\'s C64 runs the program with the debugger on (screen shows its picture; the action pause of debug stops it):' : 'The program was not started in Mimir\'s C64 (what Mimir said above says why).', ...(r.started ? [mcpDebuggerText(info, { code: 0 })] : []));
  return { text: out.join('\n'), ...(r.ok !== true || (r.run && !r.started) ? { isError: true } : {}) };
}
