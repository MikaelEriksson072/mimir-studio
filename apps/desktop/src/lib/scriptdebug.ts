/* What a JavaScript script asked of a debugger that is on (spec 10.3, debug.live): its commands done one after the
 * other, each when the one before it has stopped. The re-assembler's debugger (App) and the Assembler's (AssemblerView)
 * both run them through here. */
import { debugCommandText, type ScriptDebugCommand } from '@mimir/core';

export interface DebugDriver {
  /** debugging now; running on (or being started) */
  on: () => boolean;
  busy: () => boolean;
  pause: () => void;
  /** one command done, the debugger on and stopped; a string: why it was not (said, and the rest is left) */
  run: (c: Exclude<ScriptDebugCommand, { do: 'pause' }>) => string | void;
}

/** how long a command waits for the run before it to stop */
export const DEBUG_COMMAND_WAIT = 30_000;

const tick = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms));

/**
 * The commands done in order; how many were. A command waits until the debugger has stopped (`wait` ms at most:
 * a Continue with no breakpoint goes on for ever, and pause() is what stops it); `alive` false ends it (a newer
 * request took over). What could not be done is said with `warn`, once, and the rest is left.
 */
export async function runDebugCommands(by: string, cmds: readonly ScriptDebugCommand[], g: DebugDriver, warn: (msg: string) => void, alive: () => boolean = () => true, wait = DEBUG_COMMAND_WAIT): Promise<number> {
  const left = (i: number) => { const n = cmds.length - i - 1; return n > 0 ? ` (and ${n} more)` : ''; };
  const stopped = async (ms: number) => { const t0 = Date.now(); while (g.busy()) { if (Date.now() - t0 >= ms || !alive()) return false; await tick(15); } return true; };
  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i];
    if (!alive()) return i;
    if (!g.on()) { warn(`"${by}": the debugger is not on, so "${debugCommandText(c)}"${left(i)} was not done: debug.open() starts it`); return i; }
    if (c.do === 'pause') { g.pause(); await stopped(2000); continue; }
    if (c.do !== 'stop' && !(await stopped(wait))) {
      if (alive()) warn(`"${by}": the debugger was still running after ${Math.round(wait / 1000)} seconds, so "${debugCommandText(c)}"${left(i)} was not done: debug.live.pause() stops a run first`);
      return i;
    }
    if (!g.on()) { warn(`"${by}": the debugger stopped debugging, so "${debugCommandText(c)}"${left(i)} was not done`); return i; }
    const why = g.run(c);
    if (typeof why === 'string') { warn(`"${by}": ${why}${left(i)}`); return i; }
    // (the window draws what the command did before the next one)
    await tick(0);
  }
  return cmds.length;
}
