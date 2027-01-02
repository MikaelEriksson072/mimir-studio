/* run_script, the MCP tool that runs a client's script (spec 13.11, step 3): what it takes and refuses, what a run
 * over the showcase comes to in the project (its bytes as patches, what it marked and named), the plan made in a
 * project, and each answer. The scripts are run here as the window's worker runs them (runJs). */
import { describe, expect, it } from 'vitest';
import {
  analyze, applyScriptPlan, MCP_SCRIPT_LIMITS, MCP_SCRIPT_TOOLS, MCP_TOOLS, mcpCallText, mcpScriptAnswer, mcpScriptAsk, mcpScriptChanges, mcpScriptCount, mcpScriptNot, mcpScriptNotRun,
  mcpScriptOf, mcpScriptPlan, render, runJs, scriptEnv, showcaseProject,
  type McpScriptAsk, type Project, type ScriptRun,
} from '../src';

const ctxOf = (project: Project, asm = false) => { const A = analyze(project); return { project, A, R: render(A, project), S: A.S, asm }; };
const ctx = ctxOf(showcaseProject());
const asked = (input: unknown): McpScriptAsk => { const a = mcpScriptAsk(input); if ('error' in a) throw new Error(a.error); return a; };
const refused = (input: unknown): string => { const a = mcpScriptAsk(input); if (!('error' in a)) throw new Error('taken'); return a.error; };
/** a script run over the showcase as the worker runs it */
const ran = (code: string, more: Record<string, unknown> = {}, c = ctx): { ask: McpScriptAsk; run: ScriptRun } => {
  const ask = asked({ code, ...more });
  const env = scriptEnv(c.project, c.R, c.S, c.A.blocks, c.A.music);
  return { ask, run: runJs(env, mcpScriptOf(ask, 'kickass')) };
};
const planOf = (code: string, more: Record<string, unknown> = {}, c = ctx) => { const { ask, run } = ran(code, more, c); return mcpScriptPlan(c, ask, run); };

describe('run_script', () => {
  it('is the seventeenth of the tools, one that changes and acts, and takes a script', () => {
    expect(MCP_SCRIPT_TOOLS.map(t => t.name)).toEqual(['run_script']);
    expect(MCP_TOOLS).toHaveLength(33);
    expect(MCP_TOOLS[16]).toBe(MCP_SCRIPT_TOOLS[0]);
    const t = MCP_SCRIPT_TOOLS[0];
    expect(t).toMatchObject({ write: true, act: true });
    expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false, required: ['code'] });
    expect(Object.keys((t.inputSchema as { properties: object }).properties)).toEqual(['code', 'language', 'apply', 'reason', 'name', 'seconds']);
    expect(t.description).toContain('safe mode');
    expect(mcpCallText('run_script', { code: 'print(1)\nprint(2)' })).toBe('run_script: JavaScript, 2 lines, safe mode');
    expect(mcpCallText('run_script', { code: 'print(1)', language: 'python', apply: true })).toBe('run_script: Python, 1 line, its changes made');
  });

  it('reads what is asked, with its defaults, and says what it cannot take', () => {
    expect(asked({ code: 'print(1)' })).toEqual({ code: 'print(1)', lang: 'js', apply: false, reason: '', name: 'mcp', seconds: MCP_SCRIPT_LIMITS.seconds });
    expect(asked({ code: 'print(1)', language: 'python', apply: true, reason: '  decrypt \n the text ', name: 'decrypt_1', seconds: 9999 }))
      .toEqual({ code: 'print(1)', lang: 'py', apply: true, reason: 'decrypt the text', name: 'decrypt_1', seconds: MCP_SCRIPT_LIMITS.secondsMax });
    // (apply is asked for with true only)
    expect(asked({ code: 'x', apply: 'yes' }).apply).toBe(false);
    expect(refused({})).toBe('code: the script is missing');
    expect(refused({ code: '   ' })).toBe('code: the script is missing');
    expect(refused({ code: 'x'.repeat(MCP_SCRIPT_LIMITS.code + 1) })).toMatch(/^code: the script has 200001 characters/);
    expect(refused({ code: 'x', language: 'lua' })).toBe('language: "javascript" or "python"');
    expect(refused({ code: 'x', name: '../evil' })).toMatch(/^name: letters, digits and _/);
    expect(mcpScriptOf(asked({ code: 'print(1)', language: 'python' }), '64tass')).toEqual({ source: 'print(1)', lang: '64tass', code: 'py', pads: [] });
  });

  it('answers a run that only reads with what it printed, and changes nothing', () => {
    const p = planOf('print(hex(addr("start"), 4));\nprint(files.length, hex(mem[0x0810], 2));');
    expect(p.ok).toBe(true);
    expect(mcpScriptCount(p)).toBe(0);
    expect(p.files).toBe(ctx.project.files);
    expect(p.patches).toBe(ctx.project.patches);
    const a = mcpScriptAnswer(p, 'safe');
    expect(a.isError).toBeFalsy();
    expect(a.text).toMatch(/^The JavaScript script ran in safe mode \(\d+ ms\)\. Ran to its end\./);
    expect(a.text).toContain('It printed (2 lines):\n$0810\n1 $');
    expect(a.text).toMatch(/\n\nNothing was changed\.$/);
    // nothing printed is said: print is the answer
    expect(mcpScriptAnswer(planOf('const x = 1;'), 'safe').text).toContain('It printed nothing: print(...) is what a script answers with.');
  });

  it('works out what a run would change: the bytes as patches, and what it marked, named and noted', () => {
    const at = ctx.A.blocks.find(b => b.type === 'code')!.start;
    const p = planOf(`mem[addr("start")] = 0xea; mem[addr("start") + 1] = 0xea; mem[addr("start") + 2] = 0xea;\nname(0x0862, "wait_key"); note(0x0865, "space?");\nprint("done");`, { name: 'nops' });
    expect(at).toBe(0x0810);
    expect(p.ok).toBe(true);
    expect(p.written.map(x => [x.name, x.start, x.end, [...x.bytes]])).toEqual([['nops', 0x0810, 0x0813, [0xea, 0xea, 0xea]]]);
    // (the patches are the user's own once made: no script's)
    expect(p.written[0].script).toBeUndefined();
    expect(p.patches.every(x => x.script === undefined)).toBe(true);
    expect(mcpScriptCount(p)).toBe(3);
    expect(mcpScriptChanges(p)).toEqual([
      expect.stringMatching(/^\$0810-\$0812 \(3 bytes\): [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} → ea ea ea {2}\(patch "nops"\)$/),
      '$0862 named wait_key', '$0865 commented: space?',
    ]);
    expect(mcpScriptNot(p)).toEqual([]);
    // safe: said, not made
    const safe = mcpScriptAnswer(p, 'safe');
    expect(safe.isError).toBeFalsy();
    expect(safe.text).toContain('What the run would change in the project (3 changes):\n- $0810-$0812 (3 bytes)');
    expect(safe.text).toMatch(/Nothing was changed\. Call run_script again with the same code and apply true to have the 3 changes made\.$/);
    // made in a project: the file's bytes, the patch, the name and the comment, and the project given is untouched
    const before = ctx.project.files[0].bytes.slice();
    const made = structuredClone(ctx.project);
    applyScriptPlan(made, p);
    const A2 = analyze(made);
    expect([...A2.mem.subarray(0x0810, 0x0813)]).toEqual([0xea, 0xea, 0xea]);
    expect(made.patches.map(x => x.name)).toEqual(['nops']);
    expect(made.labels[0x0862]).toBe('wait_key');
    expect(made.comments[0x0865]).toBe('space?');
    expect(ctx.project.files[0].bytes).toEqual(before);
    const applied = mcpScriptAnswer(p, 'applied');
    expect(applied.isError).toBeFalsy();
    expect(applied.text).toMatch(/^The JavaScript script ran \(/);
    expect(applied.text).toContain('Made in the project, as one step the user can undo (3 changes):');
    expect(applied.text).toMatch(/Ctrl\+Z in Mimir undoes them all\.$/);
    // asked for and not made
    for (const [outcome, says] of [['declined', 'The user declined the changes in Mimir'], ['unanswered', 'The user did not answer in Mimir in time'], ['moved', 'The project was changed in Mimir while the changes waited']] as const) {
      const a = mcpScriptAnswer(p, outcome);
      expect(a.isError, outcome).toBe(true);
      expect(a.text, outcome).toContain(says);
      expect(a.text, outcome).toContain('What the run was to change in the project (3 changes):');
      expect(a.text, outcome).toContain('It printed (1 line):\ndone');
    }
  });

  it('says what cannot be made, and what is not the program\'s', () => {
    // a name another address has, and bytes written where no file is
    const p = planOf('name(0x0862, "start"); mem[0xc000] = 1; mem[0x0002] = 7;');
    expect(mcpScriptCount(p)).toBe(0);
    expect(mcpScriptNot(p)).toEqual(['the name start is already at $0810']);
    expect(p.run.other).toBeGreaterThan(0);
    const a = mcpScriptAnswer(p, 'applied');
    expect(a.text).toContain('Cannot be made (1):');
    expect(a.text).toMatch(/\d+ bytes? it wrote (is|are) not the program's/);
    expect(a.text).toMatch(/The run changed nothing in the project, so there was nothing to make\.$/);
  });

  it('makes nothing of a run that ended with an error, and says the error with its line', () => {
    const p = planOf('mem[addr("start")] = 0xea;\nprint("before");\nthrow new Error("gave up");', { apply: true });
    expect(p.ok).toBe(false);
    expect(mcpScriptCount(p)).toBe(0);
    expect(p.files).toBe(ctx.project.files);
    const a = mcpScriptAnswer(p, 'applied');
    expect(a.isError).toBe(true);
    expect(a.text).toMatch(/Stopped with an error on line 3: .*gave up/);
    expect(a.text).toContain('It printed (1 line):\nbefore');
    expect(a.text).toMatch(/The run did not end well, so nothing of it was made\.$/);
    expect(a.text).not.toContain('Made in the project');
    // (a syntax error is the run's too)
    expect(mcpScriptAnswer(planOf('this is not ( javascript'), 'safe')).toMatchObject({ isError: true, text: expect.stringContaining('Stopped with an error') });
  });

  it('lists what a run asks the app to do, which is never done from here, and the files it made', () => {
    const p = planOf('const d = disks.create("d64", { name: "WORK" }); d.add("PART", new Uint8Array([1, 8, 0x60])); d.mount();\nsave("part.prg", new Uint8Array([0x60]), 0xc000);\nmem[addr("start")] = 0xea;');
    expect(p.asked).toHaveLength(1);
    expect(p.asked[0]).toMatch(/^a disk's mount\(\): .* mounted \(a D64, 1 file, \d+ blocks free\)$/);
    const a = mcpScriptAnswer(p, 'safe');
    expect(a.text).toContain('Files it made with save() (1; they are not kept from here: print what is needed of them):\n- part.prg  $c000  1 byte');
    expect(a.text).toContain('Asked of the app and not done from here (1; the tools debug, build_run, asm_write and library_add do what they cover):\n- a disk\'s mount(): ');
    // (what it changed in the program is still what apply makes)
    expect(mcpScriptCount(p)).toBe(1);
  });

  it('keeps no change of bytes in an Assembler project, and says why', () => {
    const asm = ctxOf(showcaseProject(), true);
    const p = planOf('mem[addr("start")] = 0xea; name(0x0862, "wait_key"); print("ok");', {}, asm);
    expect(p.ok).toBe(true);
    expect(mcpScriptCount(p)).toBe(0);
    expect(p.asmBytes).toBe(1);
    expect(mcpScriptNot(p)).toEqual([expect.stringMatching(/^1 byte of the program changed: in an Assembler project .* Change the sources with asm_write$/)]);
    expect(p.files).toBe(asm.project.files);
  });

  it('cuts what is printed, and counts the changes it does not list', () => {
    const long = planOf(`for (let i = 0; i < 1500; i++) print("${'x'.repeat(60)}");`);
    const a = mcpScriptAnswer(long, 'safe');
    expect(a.text).toContain(`It printed (1500 lines, the first ${MCP_SCRIPT_LIMITS.out} characters shown: print less):`);
    expect(a.text.length).toBeLessThan(MCP_SCRIPT_LIMITS.out + 600);
    const many = planOf('for (let i = 0; i < 130; i++) note(0x0810 + i, "n" + i);');
    const n = mcpScriptCount(many);
    expect(n).toBeGreaterThan(MCP_SCRIPT_LIMITS.listed);
    expect(mcpScriptAnswer(many, 'safe').text).toContain(`- … and ${n - MCP_SCRIPT_LIMITS.listed} more`);
  });

  it('says why a script did not run to an end', () => {
    const ask = asked({ code: 'while (true) {}', seconds: 5 }), py = asked({ code: 'while True: pass', language: 'python' });
    expect(mcpScriptNotRun(ask, 'time')).toEqual({ isError: true, text: expect.stringMatching(/^The script ran longer than 5 seconds and was stopped: nothing was changed\. .*up to 300 seconds \(seconds\)\.$/) });
    expect(mcpScriptNotRun(py, 'time').text).toContain('Python\'s first run of a session takes some seconds to load');
    expect(mcpScriptNotRun(ask, 'stopped').text).toBe('The script was stopped in Mimir before it ended: nothing was changed.');
    expect(mcpScriptNotRun(ask, 'busy').text).toMatch(/^A script is running in Mimir \(one runs at a time\)/);
    expect(mcpScriptNotRun(ask, { error: 'Python could not be loaded' })).toEqual({ isError: true, text: 'The script did not run: Python could not be loaded' });
  });
});
