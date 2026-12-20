/* =====================================================================
 * run_script, the MCP tool that runs a script an AI client wrote (spec 13.11, step 3): JavaScript or Python with the
 * script API a script of the Scripts tab has (script-js.ts: the program's memory, its names, its own 6510 code called,
 * Sindri, Brokkr, the mounted disk and tape, the loaders, the SID music, the blocks, …), over the project open in the
 * window. One tool in place of one for each of those.
 *
 * Nothing here runs a script: the window does, in the scripts' worker, and gives the run. Here is what the tool
 * takes, what a run comes to in the project (the program's bytes it changed as patches, what it said to mark, name,
 * note and leave out, as a script's run in the Scripts tab is written), and the answer. A run is in safe mode unless
 * the client asks for its changes to be made: it changes nothing and the answer says what it would. A client that is
 * to read only runs no script (the window refuses it, as it does debug and build_run). What a run asks
 * the app to do outside the project (an export written, a build started, a tune played, a disk mounted, the library
 * added to, the project's scripts changed, the Assembler's files written, the debugger started) is never done from
 * here: it is listed, with the tool that does it when there is one.
 * ===================================================================== */
import type { AnalysisResult, Patch, Project, RenderResult, Settings, UserScript } from './types';
import { $, Refused, args, count, intOf, obj, refuse, span, type McpAnswer, type McpTool } from './mcp-base';
import { endedWell, scriptEndText, writeScriptRun, type ScriptRun, type ScriptWriteFailure } from './script';
import { planScriptActions, type ActionsPlan } from './script-actions';
import { assemblerRequestText } from './script-assembler';
import { buildRequestText } from './script-build';
import { cartridgeRequestText } from './script-cartridges';
import { debugRequestText } from './script-debug';
import { diskRequestText } from './script-disks';
import { exportRequestText } from './script-export';
import { libraryRequestText } from './script-library';
import { scriptsRequestText } from './script-scripts';
import { sidRequestText } from './script-sid';
import { snapshotRequestText } from './script-snapshot';
import { tapeRequestText } from './script-tapes';
import { h2 } from './util/hex';

/** the most characters of a script, the seconds a run gets (and the most it may ask for), the characters of what it
 *  printed in an answer, and the changes an answer and the dialog list */
export const MCP_SCRIPT_LIMITS = { code: 200_000, seconds: 30, secondsMax: 300, out: 60_000, listed: 100 } as const;

export const MCP_SCRIPT_TOOLS: readonly McpTool[] = [
  {
    name: 'run_script', title: 'Run a script',
    description: [
      'Run a script you write, in JavaScript or Python, with Mimir\'s script API over the open project, and get what it printed. Use it for what no other tool does: computing over the program\'s bytes, calling the program\'s own 6510 routines, unpacking, crunching, reading the mounted disk or tape, the SID music, the blocks.',
      'The script is the body of a function and gets, among others: mem (the 64 KB with the program loaded; writing it is how the program\'s bytes are changed), addr("name"), word(a), setWord(a, v), hex(v, digits), print(...), cpu.call(where, { a, x, y, c }) to run the program\'s code until it returns, files, blocks, sindri (unpack, a whole C64, disassemble), brokkr (crunch), disk, disks, tapes, loader, sid, library, snapshot, assembler (an Assembler project\'s sources and check), debug (a debugger of the script\'s own), and mark(start, end, "type"), name(a, "name"), note(a, "text"), junk(start, end). The help tool has the API (ask it for a name, for example "sindri unpack" or "cpu.call"). Python has the same names (hex is Python\'s own there: Mimir\'s is mimir.hex(value, digits), after import mimir).',
      'It runs in safe mode: nothing is changed, and the answer lists what the run would change (the program\'s bytes it wrote, and what it marked, named, noted and left out). With apply true those changes are made, as one step the user can undo; the user is asked first unless Mimir is set otherwise, and sees your reason and the script. In an Assembler project the bytes are the sources\' own and are not changed: use asm_write.',
      'What a script asks the app to do beyond that (exporter.write, build.run, sid.play, library.add, a disk\'s mount, scripts.add, assembler.write, debug.open, …) is not done from here, only listed: debug, build_run, asm_write and library_add do it. A script has no windows of its own (gui), no network and no files. Refused when Mimir lets clients read only.',
      `A run is stopped after ${MCP_SCRIPT_LIMITS.seconds} seconds (seconds: up to ${MCP_SCRIPT_LIMITS.secondsMax}). Python is loaded the first time it is used, which takes some seconds.`,
    ].join(' '),
    inputSchema: obj({
      code: { type: 'string', description: `The script: the body of a function in JavaScript, or a Python program. At most ${MCP_SCRIPT_LIMITS.code} characters` },
      language: { type: 'string', enum: ['javascript', 'python'], description: 'What the script is written in (default: javascript)' },
      apply: { type: 'boolean', description: 'true: what the run changes in the project is made (the user may be asked first). Default false: safe mode, nothing is changed' },
      reason: { type: 'string', description: 'With apply: why, in a sentence the user reads when asked' },
      name: { type: 'string', description: 'With apply: what the changes to the program\'s bytes are called in the project\'s list of patches (letters, digits and _; default "mcp")' },
      seconds: { type: 'integer', description: `How long the run may take (default ${MCP_SCRIPT_LIMITS.seconds}, at most ${MCP_SCRIPT_LIMITS.secondsMax})` },
    }, ['code']),
    write: true, act: true,
  },
];

/** what run_script was asked */
export interface McpScriptAsk { code: string; lang: 'js' | 'py'; apply: boolean; reason: string; name: string; seconds: number }

/** what a client asked run_script for, or why it cannot be run as asked */
export function mcpScriptAsk(input: unknown): McpScriptAsk | { error: string } {
  try {
    const a = args(input);
    if (typeof a.code !== 'string' || !a.code.trim()) refuse('code: the script is missing');
    const code = a.code as string;
    if (code.length > MCP_SCRIPT_LIMITS.code) refuse(`code: the script has ${code.length} characters, and one may have ${MCP_SCRIPT_LIMITS.code}`);
    if (a.language != null && a.language !== 'javascript' && a.language !== 'python') refuse('language: "javascript" or "python"');
    const name = a.name == null ? 'mcp' : typeof a.name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(a.name) ? a.name : refuse('name: letters, digits and _, starting with a letter, at most 32');
    return {
      code, lang: a.language === 'python' ? 'py' : 'js', apply: a.apply === true, name,
      reason: typeof a.reason === 'string' ? a.reason.replace(/\s+/g, ' ').trim().slice(0, 500) : '',
      seconds: intOf(a.seconds, MCP_SCRIPT_LIMITS.seconds, MCP_SCRIPT_LIMITS.secondsMax),
    };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

/** the script as the scripts' worker runs it: no scratchpads, nothing set before it (`lang`: what the project's code
 *  is written in, which a script's patches and its assembled code are written in too) */
export const mcpScriptOf = (ask: McpScriptAsk, lang: UserScript['lang']): Pick<UserScript, 'source' | 'lang' | 'code' | 'pads'> => ({ source: ask.code, lang, code: ask.lang, pads: [] });

/** what a run comes to in the project */
export interface McpScriptPlan {
  ask: McpScriptAsk;
  run: Pick<ScriptRun, 'end' | 'at' | 'instructions' | 'cycles' | 'error' | 'js' | 'prints' | 'made' | 'ms' | 'other'>;
  /** the run ended well: only then is anything of it made */
  ok: boolean;
  /** the program's bytes it changed, as the patches they would be; the files and the patches of the project with them */
  written: Patch[];
  files: Project['files'];
  patches: Patch[];
  /** changes of bytes that cannot be patches, and why */
  failed: ScriptWriteFailure[];
  /** an Assembler project: the bytes are its sources' own, and the run's changes to them are not kept (how many) */
  asmBytes: number;
  /** what it said to mark, name, note and leave out (null: nothing) */
  acts: ActionsPlan | null;
  /** what it asked the app to do that is not done from here, a line each */
  asked: string[];
}

/** the id a run's patches are written under while they are planned; taken off them (they are the user's patches once
 *  made: no script of the project is run again to renew them) */
const RUN_ID = 'mcp:run';

/** What a run that ended comes to in the project as it is now: nothing is changed here. */
export function mcpScriptPlan(ctx: { project: Project; A: AnalysisResult; R: RenderResult; S: Settings; asm?: boolean }, ask: McpScriptAsk, run: ScriptRun): McpScriptPlan {
  const ok = endedWell(run.end), { project: p } = ctx;
  const w = ok && !ctx.asm && run.changes.length ? writeScriptRun(ctx.A, ctx.R, { ...p, settings: ctx.S }, { id: RUN_ID, name: ask.name }, run) : null;
  const mine = (x: Patch): Patch => { if (x.script !== RUN_ID) return x; const { script: _script, ...rest } = x; return rest; };
  const acts = ok && !ctx.asm && run.actions?.length ? planScriptActions(ctx.A, ctx.R, p, run.actions) : null;
  const asked: string[] = [];
  const say = (what: string, lines: readonly string[]) => { for (const l of lines) asked.push(`${what}: ${l}`); };
  if (run.exports) say('exporter.write()', exportRequestText(run.exports));
  for (const b of run.builds ?? []) say('build', [buildRequestText(b)]);
  for (const t of run.plays ?? []) say('sid.play()', [sidRequestText(t)]);
  for (const l of run.library ?? []) say('library.add()', [libraryRequestText(l)]);
  if (run.snapshot) say('snapshot.write()', [snapshotRequestText(run.snapshot)]);
  for (const s of run.scripts ?? []) say('scripts', [scriptsRequestText(s)]);
  if (run.disk) say('a disk\'s mount()', [diskRequestText(run.disk)]);
  if (run.tape) say('a tape\'s insert()', [tapeRequestText(run.tape)]);
  if (run.cartridge) say('a cartridge\'s run()', [cartridgeRequestText(run.cartridge)]);
  if (run.assembler) say('assembler', assemblerRequestText(run.assembler));
  if (run.debug) say('debug', debugRequestText(run.debug));
  return {
    ask, ok,
    run: { end: run.end, at: run.at, instructions: run.instructions, cycles: run.cycles, error: run.error, js: run.js, prints: run.prints, made: run.made, ms: run.ms, other: run.other },
    written: (w?.written ?? []).map(mine), files: w?.files ?? p.files, patches: w ? w.patches.map(mine) : p.patches, failed: w?.failed ?? [],
    asmBytes: ok && ctx.asm ? run.changes.reduce((n, c) => n + (c.end - c.start), 0) : 0,
    acts, asked,
  };
}

/** how many changes a plan has to make */
export const mcpScriptCount = (p: McpScriptPlan): number => p.written.length + (p.acts?.done.length ?? 0);

const bytesText = (b: Uint8Array): string => `${[...b.subarray(0, 12)].map(h2).join(' ')}${b.length > 12 ? ' …' : ''}`;
/** a plan's changes, a line each: the bytes (as they were and as the run left them), then what it marked and named */
export function mcpScriptChanges(p: McpScriptPlan): string[] {
  return [
    ...p.written.map(x => `${span(x.start, x.end)} (${count(x.end - x.start, 'byte')}): ${bytesText(x.old)} → ${bytesText(x.bytes)}  (patch "${x.name}"${x.off ? ', switched off' : ''})`),
    ...(p.acts?.done ?? []),
  ];
}
/** and what of it cannot be made, with why */
export function mcpScriptNot(p: McpScriptPlan): string[] {
  return [
    ...p.failed.map(f => `${span(f.start, f.end)}: ${f.error}`),
    ...(p.acts?.failed ?? []).map(f => f.why),
    ...(p.asmBytes ? [`${count(p.asmBytes, 'byte')} of the program changed: in an Assembler project the bytes are what the sources assemble to, so the change is not kept. Change the sources with asm_write`] : []),
  ];
}

const list = (lines: readonly string[]): string[] => [...lines.slice(0, MCP_SCRIPT_LIMITS.listed).map(l => `- ${l}`), ...(lines.length > MCP_SCRIPT_LIMITS.listed ? [`- … and ${lines.length - MCP_SCRIPT_LIMITS.listed} more`] : [])];
const LANG = { js: 'JavaScript', py: 'Python' } as const;

/**
 * run_script's answer once the script has run. `outcome`: `safe`, nothing was to be changed; `applied`, the changes
 * are made; `declined`, `unanswered` and `moved` (the project changed while the script ran or the user was asked),
 * they were asked for and not made.
 */
export function mcpScriptAnswer(p: McpScriptPlan, outcome: 'safe' | 'applied' | 'declined' | 'unanswered' | 'moved'): McpAnswer {
  const { run, ask } = p, out: string[] = [];
  const changes = mcpScriptChanges(p), not = mcpScriptNot(p), n = changes.length;
  out.push(`The ${LANG[ask.lang]} script ran${outcome === 'safe' ? ' in safe mode' : ''} (${run.ms < 1000 ? `${Math.round(run.ms)} ms` : `${(run.ms / 1000).toFixed(1)} s`}). ${scriptEndText(run)}`);
  const printed = run.prints ?? [];
  if (printed.length) {
    let text = printed.join('\n'), cut = false;
    if (text.length > MCP_SCRIPT_LIMITS.out) { text = text.slice(0, MCP_SCRIPT_LIMITS.out); cut = true; }
    out.push('', `It printed (${count(printed.length, 'line')}${cut ? `, the first ${MCP_SCRIPT_LIMITS.out} characters shown: print less` : ''}):`, text);
  } else out.push('', 'It printed nothing: print(...) is what a script answers with.');
  if (run.made?.length) out.push('', `Files it made with save() (${run.made.length}; they are not kept from here: print what is needed of them):`, ...list(run.made.map(f => `${f.name}  ${f.load == null ? 'no load address' : $(f.load)}  ${count(f.bytes.length, 'byte')}`)));
  const made = outcome === 'applied' && n > 0;
  if (n) out.push('', made ? `Made in the project, as one step the user can undo (${count(n, 'change')}):` : `What the run ${p.ok && outcome === 'safe' ? 'would change' : 'was to change'} in the project (${count(n, 'change')}):`, ...list(changes));
  if (not.length) out.push('', `Cannot be made (${not.length}):`, ...list(not));
  if (run.other) out.push('', `${count(run.other, 'byte')} it wrote ${run.other === 1 ? 'is' : 'are'} not the program's (memory no file has, the zero page, the stack): not kept.`);
  if (p.asked.length) out.push('', `Asked of the app and not done from here (${p.asked.length}; the tools debug, build_run, asm_write and library_add do what they cover):`, ...list(p.asked));
  let isError = false;
  const last = (() => {
    if (!p.ok) { isError = true; return `The run did not end well, so nothing of it was ${ask.apply ? 'made' : 'to be made'}.`; }
    switch (outcome) {
      case 'applied': return n ? `Ctrl+Z in Mimir undoes ${n === 1 ? 'the change' : 'them all'}.` : 'The run changed nothing in the project, so there was nothing to make.';
      case 'safe': return n ? `Nothing was changed. Call run_script again with the same code and apply true to have ${n === 1 ? 'the change' : `the ${n} changes`} made.` : 'Nothing was changed.';
      case 'declined': isError = true; return 'The user declined the changes in Mimir: none was made. Do not ask again unless they tell you to.';
      case 'unanswered': isError = true; return 'The user did not answer in Mimir in time: none of the changes was made. Ask them whether to try again.';
      case 'moved': isError = true; return 'The project was changed in Mimir while the changes waited for the user: none was made. Run the script again.';
    }
  })();
  out.push('', last);
  return { text: out.join('\n'), ...(isError ? { isError: true } : {}) };
}

/** run_script's answer when the script did not run to an end: it was stopped, or could not be started */
export function mcpScriptNotRun(ask: McpScriptAsk, why: 'time' | 'stopped' | 'busy' | { error: string }): McpAnswer {
  const text = why === 'time' ? `The script ran longer than ${count(ask.seconds, 'second')} and was stopped: nothing was changed. Does it loop for ever? A run may get up to ${MCP_SCRIPT_LIMITS.secondsMax} seconds (seconds)${ask.lang === 'py' ? '; Python\'s first run of a session takes some seconds to load' : ''}.`
    : why === 'stopped' ? 'The script was stopped in Mimir before it ended: nothing was changed.'
    : why === 'busy' ? 'A script is running in Mimir (one runs at a time): wait for it and call again, or ask the user to stop it in the Scripts tab.'
    : `The script did not run: ${why.error}`;
  return { text, isError: true };
}
