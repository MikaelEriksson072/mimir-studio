/* The window's end of the MCP server (spec 13.11): a tool an AI client called comes from the main process, is
 * answered from the project open in the window, and its answer goes back. The window says at once that it has the
 * call (the main process gives one up that no window takes); the answer comes when it is ready, which for a change
 * may be when the user has said yes.
 *
 * The workspace gives the tools (setMcpHost) while a project's window is shown; with none (the start screen) a call
 * is answered that no project is open. The manual's search (help) is answered here: it needs no project. */
import { mcpCallText, mcpTool, type McpAnswer, type McpHeard } from '@mimir/core';
import { MCP_ANSWER_MAX, MCP_IMAGE_MAX, type McpCallEvent } from '../../shared/mcp';
import { searchGuide, searchSnippet, guideSections, type GuideSection } from './guide';
import { refreshMcp, useMcp } from '../store/mcp';
import { useScripts } from '../store/scripts';
import { stopScript } from './scriptrun';

/** the workspace's answer to a call (every tool but help) */
export type McpHost = (e: McpCallEvent) => Promise<McpAnswer>;
let host: McpHost | null = null;
/** the workspace takes the calls (null: it is gone) */
export const setMcpHost = (h: McpHost | null): void => { host = h; };

/** What the app says in its notices while a tool that acts is carried out (debug, build_run, asm_write): the reason
 *  something was not done is said there (the debugger's "… was not done", a build's "VICE did not start"), and the
 *  client is told it. The app's toast gives each notice to `mcpSaid`; `mcpHear` starts listening and gives what
 *  ends it, with what was heard. */
const ears = new Set<McpHeard[]>();
export const mcpSaid = (msg: string, kind: string): void => { for (const e of ears) if (e.length < 40) e.push({ msg, kind }); };
export function mcpHear(): () => McpHeard[] {
  const e: McpHeard[] = [];
  ears.add(e);
  return () => { ears.delete(e); return e; };
}

/** a picture's bytes in base64, as an answer carries it */
function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** the manual and the scripting guide as their searches read them, loaded when first asked for */
let docs: Promise<{ where: string; s: GuideSection }[]> | null = null;
const loadDocs = () => docs ??= (async () => {
  const [{ MANUAL_PARTS }, { manualSections }, guide, api] = await Promise.all([import('./manual-docs'), import('./manual'), import('../../../../docs/scripting.md?raw'), import('../../../../docs/scripting-api.md?raw')]);
  const title = new Map(MANUAL_PARTS.map(p => [p.num, /^#\s+(.+)$/m.exec(p.md)?.[1]?.trim() ?? p.file]));
  return [
    ...manualSections(MANUAL_PARTS).map(s => ({ where: `User manual, part ${+s.num}: ${title.get(s.num) ?? ''}`, s })),
    ...guideSections(guide.default).map(s => ({ where: 'Scripting guide', s })),
    ...guideSections(api.default).map(s => ({ where: 'Script API reference', s })),
  ];
})();

/** the help tool: the sections of the manual and the scripting guide that have every word asked for */
export async function mcpHelp(input: unknown): Promise<McpAnswer> {
  const a = (input && typeof input === 'object' ? input : {}) as { query?: unknown; limit?: unknown };
  const query = typeof a.query === 'string' ? a.query.trim().slice(0, 200) : '';
  if (query.length < 2) return { text: 'query: give the words to look for', isError: true };
  const max = typeof a.limit === 'number' && a.limit >= 1 ? Math.min(20, Math.floor(a.limit)) : 5;
  const all = await loadDocs(), by = new Map(all.map(d => [d.s, d.where]));
  let found = searchGuide(all.map(d => d.s), query, max);
  // (no section has every word: those with any of them, the ones with most first)
  let some = false;
  if (!found.length) {
    const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    const scored = all.map(d => ({ d, n: words.filter(w => `${d.s.title} ${d.s.text}`.toLowerCase().includes(w)).length })).filter(x => x.n > 0).sort((x, y) => y.n - x.n);
    found = scored.slice(0, max).map(x => x.d.s); some = found.length > 0;
  }
  if (!found.length) return { text: `Mimir's manual and scripting guide have nothing on "${query}". Try other words, or fewer.` };
  const out = [`${found.length} ${found.length === 1 ? 'section' : 'sections'} of Mimir's manual and scripting guide ${some ? `with some of the words of "${query}" (none has them all)` : `on "${query}"`}:`];
  for (const s of found) out.push('', `## ${s.title}  (${by.get(s) ?? ''})`, s.text.length > 1800 ? searchSnippet(s, query, 1800) : s.text);
  return { text: out.join('\n') };
}

const firstLine = (t: string): string => { const l = t.split('\n', 1)[0]; return l.length > 160 ? `${l.slice(0, 159)}…` : l; };

/** the calls being answered: one a client gave up is not answered */
const gone = new Set<number>();
/** what is told when a call is given up while it is carried out (run_script stops its run) */
const whenGone = new Map<number, () => void>();
export function mcpWhenGone(id: number, then: () => void): () => void {
  whenGone.set(id, then);
  return () => { whenGone.delete(id); };
}

/** the script a client's run_script runs is the running one under this id (no script of the project has it) */
export const MCP_RUN_ID = 'mcp:run';
/** the client's script that is running is stopped (the activity window's Stop); another script's run is left */
export function stopMcpScript(): void { if (useScripts.getState().running === MCP_RUN_ID) stopScript(); }

async function answer(e: McpCallEvent): Promise<McpAnswer> {
  if (!mcpTool(e.tool)) return { text: `Mimir has no tool "${e.tool.slice(0, 64)}"`, isError: true };
  if (e.tool === 'help') return mcpHelp(e.args);
  // (these need no project, and are in the window once one of them is opened)
  const own = e.tool.startsWith('tracker_') ? 'SidTracker' : e.tool.startsWith('paint_') ? 'Paint' : null;
  if (!host && own) return { text: `Mimir shows its start screen, where ${own} is not open. Ask the user to press ${own} there (it needs no project), or to open a project, then call again.`, isError: true };
  if (!host) return { text: 'No project is open in Mimir: its start screen is shown. Ask the user to open or create a project there (or to open a file), then call again.', isError: true };
  return host(e);
}

/** the window starts taking the calls; gives what ends it */
export function startMcp(): () => void {
  const kr = typeof window !== 'undefined' ? window.kr : undefined;
  if (!kr?.onMcpCall) return () => undefined;
  void refreshMcp();
  const offCall = kr.onMcpCall(e => {
    void kr.mcpResult({ id: e.id, ack: true }).catch(() => undefined);
    const log = useMcp.getState();
    log.began({ id: e.id, client: e.client, tool: e.tool, text: mcpCallText(e.tool, e.args) });
    void answer(e).catch((err: unknown): McpAnswer => ({ text: `Mimir could not answer: ${err instanceof Error ? err.message : String(err)}`, isError: true })).then(a => {
      if (gone.delete(e.id)) return;
      // (the state a change left: declined stays declined)
      const now = useMcp.getState().calls.find(c => c.id === e.id)?.state;
      useMcp.getState().moved(e.id, now === 'declined' ? 'declined' : a.isError ? 'error' : 'done', firstLine(a.text));
      const image = a.image ? base64(a.image) : '';
      void kr.mcpResult({ id: e.id, text: a.text.length > MCP_ANSWER_MAX ? `${a.text.slice(0, MCP_ANSWER_MAX - 80)}\n… (cut: the answer was longer than Mimir sends)` : a.text, ...(a.isError ? { isError: true } : {}), ...(image && image.length <= MCP_IMAGE_MAX ? { image } : {}) }).catch(() => undefined);
    });
  });
  const offCancel = kr.onMcpCancel(({ id }) => {
    const s = useMcp.getState(), c = s.calls.find(x => x.id === id);
    if (!c || (c.state !== 'running' && c.state !== 'asking')) return;
    gone.add(id);
    s.moved(id, 'gone', 'The client gave the call up');
    whenGone.get(id)?.();
    // a question to the user about it goes: nothing is changed
    s.asks.find(a => a.id === id)?.answer(false);
    s.asked(id);
  });
  return () => { offCall(); offCancel(); };
}
