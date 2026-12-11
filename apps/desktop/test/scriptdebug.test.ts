/* What a JavaScript script asked of a debugger that is on (spec 10.3, debug.live): the commands done in order, each
 * when the run before it has stopped. */
import { describe, expect, it } from 'vitest';
import type { ScriptDebugCommand } from '@mimir/core';
import { runDebugCommands, type DebugDriver } from '../src/lib/scriptdebug';

/** a debugger that runs on for `ms` after a command that runs (continue, over …) */
function fake(ms = 0) {
  const s = { on: true, busy: false, did: [] as string[], warned: [] as string[] };
  const g: DebugDriver = {
    on: () => s.on, busy: () => s.busy, pause: () => { s.did.push('pause'); s.busy = false; },
    run: c => {
      s.did.push(c.do === 'step' ? `step ${c.n}` : c.do === 'snapshot' || c.do === 'toSnapshot' ? `${c.do} ${c.name ?? ''}`.trim() : c.do);
      if (c.do === 'stop') { s.on = false; return; }
      if (c.do === 'freeze') return 'there is no freeze button';
      if (ms && (c.do === 'continue' || c.do === 'over')) { s.busy = true; if (ms < 1e6) setTimeout(() => { s.busy = false; }, ms); }
    },
  };
  return { s, g, warn: (m: string) => { s.warned.push(m); } };
}
const cmds = (...names: string[]): ScriptDebugCommand[] => names.map(n => (n === 'step' ? { do: 'step', n: 1 } : { do: n } as ScriptDebugCommand));

describe('a script\'s commands to the debugger', () => {
  it('are done in order, each after the run before it has stopped', async () => {
    const { s, g, warn } = fake(40);
    expect(await runDebugCommands('s', cmds('step', 'over', 'step', 'continue', 'resetProfile'), g, warn)).toBe(5);
    expect([s.did, s.warned, s.busy]).toEqual([['step 1', 'over', 'step 1', 'continue', 'resetProfile'], [], false]);
  });

  it('a run that goes on is left to pause(); a command after it waits no longer than it is given', async () => {
    const a = fake(1e9);
    expect(await runDebugCommands('s', cmds('continue', 'pause', 'step'), a.g, a.warn)).toBe(3);
    expect([a.s.did, a.s.warned]).toEqual([['continue', 'pause', 'step 1'], []]);
    const b = fake(1e9);
    expect(await runDebugCommands('demo', cmds('continue', 'step', 'out'), b.g, b.warn, () => true, 60)).toBe(1);
    expect([b.s.did, b.s.warned]).toEqual([['continue'], ['"demo": the debugger was still running after 0 seconds, so "step" (and 1 more) was not done: debug.live.pause() stops a run first']]);
    // a Continue that is the last thing asked is left running
    const c = fake(1e9);
    expect([await runDebugCommands('s', cmds('step', 'continue'), c.g, c.warn), c.s.busy, c.s.warned]).toEqual([2, true, []]);
  });

  it('says what was not done: no debugger, one that stopped debugging, a command that cannot be done; a newer request ends it', async () => {
    const a = fake(); a.s.on = false;
    expect(await runDebugCommands('s', cmds('step', 'over'), a.g, a.warn)).toBe(0);
    expect(a.s.warned).toEqual(['"s": the debugger is not on, so "step" (and 1 more) was not done: debug.open() starts it']);
    const b = fake();
    expect(await runDebugCommands('s', cmds('stop', 'step'), b.g, b.warn)).toBe(1);
    expect([b.s.did, b.s.warned]).toEqual([['stop'], ['"s": the debugger is not on, so "step" was not done: debug.open() starts it']]);
    const c = fake();
    expect(await runDebugCommands('s', cmds('freeze', 'step'), c.g, c.warn)).toBe(0);
    expect(c.s.warned).toEqual(['"s": there is no freeze button (and 1 more)']);
    const d = fake();
    let alive = true;
    expect(await runDebugCommands('s', cmds('step', 'step', 'step'), { ...d.g, run: x => { d.g.run(x); alive = false; } }, d.warn, () => alive)).toBe(1);
    expect([d.s.did, d.s.warned]).toEqual([['step 1'], []]);
  });

  it('the snapshots: taken of and gone to in a run that goes on, after a run the commands started has stopped, and with the debugger off where it can be', async () => {
    const snap = (name?: string): ScriptDebugCommand => ({ do: 'snapshot', ...(name ? { name } : {}) }), to = (name?: string): ScriptDebugCommand => ({ do: 'toSnapshot', ...(name ? { name } : {}) });
    // the debugger runs on when the script's commands come: a snapshot is taken at once, and the C64 set back to one
    const a = fake(1e9); a.s.busy = true;
    expect(await runDebugCommands('s', [snap('now'), to('now'), { do: 'nameSnapshot', name: 'now', to: 'then' }, { do: 'dropSnapshot', name: 'then' }, { do: 'clearSnapshots' }], a.g, a.warn, () => true, 60)).toBe(5);
    expect([a.s.did, a.s.warned, a.s.busy]).toEqual([['snapshot now', 'toSnapshot now', 'nameSnapshot', 'dropSnapshot', 'clearSnapshots'], [], true]);
    // after a command that set the machine going, a snapshot waits for it to stop: it is of where the run got to
    const b = fake(40);
    let busyAtSnap: boolean | null = null;
    expect(await runDebugCommands('s', [...cmds('over'), snap('after'), ...cmds('continue'), to('after')], { ...b.g, run: c => { if (c.do === 'snapshot') busyAtSnap = b.s.busy; return b.g.run(c); } }, b.warn)).toBe(4);
    expect([b.s.did, b.s.warned, busyAtSnap]).toEqual([['over', 'snapshot after', 'continue', 'toSnapshot after'], [], false]);
    // one that goes on for ever: the snapshot after it is not taken, and that is said; a name is given all the same
    const c = fake(1e9);
    expect(await runDebugCommands('demo', [...cmds('continue'), { do: 'nameSnapshot', name: 'a', to: 'b' }, snap()], c.g, c.warn, () => true, 60)).toBe(2);
    expect([c.s.did, c.s.warned]).toEqual([['continue', 'nameSnapshot'], ['"demo": the debugger was still running after 0 seconds, so "take a snapshot" was not done: debug.live.pause() stops a run first']]);
    // Debug started by the same request (debug.open()): the snapshot waits for its run
    const e = fake(); e.s.busy = true; setTimeout(() => { e.s.busy = false; }, 40);
    let busyThen: boolean | null = null;
    expect(await runDebugCommands('s', [snap()], { ...e.g, started: true, run: x => { busyThen = e.s.busy; return e.g.run(x); } }, e.warn)).toBe(1);
    expect(busyThen).toBe(false);
    // the debugger off: only what its host says can be done then (the re-assembler's snapshots outlive Stop)
    const off = fake(); off.s.on = false;
    expect(await runDebugCommands('s', [to('kept'), snap()], { ...off.g, off: x => x.do === 'toSnapshot' }, off.warn)).toBe(1);
    expect([off.s.did, off.s.warned]).toEqual([['toSnapshot kept'], ['"s": the debugger is not on, so "take a snapshot" was not done: debug.open() starts it']]);
    const none = fake(); none.s.on = false;
    expect(await runDebugCommands('s', [to()], none.g, none.warn)).toBe(0);
    expect(none.s.warned).toEqual(['"s": the debugger is not on, so "set the C64 back to the snapshot taken last" was not done: debug.open() starts it']);
  });
});
