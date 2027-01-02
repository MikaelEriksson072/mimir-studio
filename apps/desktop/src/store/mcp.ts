/* The MCP server as the window knows it (spec 13.11): how it stands (the main process says), the calls AI clients
 * made, and the changes that wait for the user's yes. The calls are answered in lib/mcp-host.ts; this is what is
 * shown of them: the title bar's chip, the activity window and the dialog that asks. */
import { create } from 'zustand';
import type { McpAnnotatePlan, McpAsmWritePlan, McpBlockPlan, McpLibraryPlan, McpPaintPlan, McpScriptPlan, McpTrackerPlan, Rgba } from '@mimir/core';
import type { McpStatus } from '../../shared/mcp';

/** how a call stands: being answered, waiting for the user, answered, answered with an error (the tool could not do
 *  it), declined by the user, or given up by the client */
export type McpCallState = 'running' | 'asking' | 'done' | 'error' | 'declined' | 'gone';
/** a call in the activity list */
export interface McpCall { id: number; at: number; client: string; tool: string; text: string; state: McpCallState; /** the first line of its answer */ note: string; ms: number | null }
/** what a client asks of SidTracker's song (`song`: what it is called): a change to it (`plan`), or something of its files
 *  (`text`: what, after "asks to"; `yes`: what the button that does it says) */
export interface McpTrackerAsk { song: string; reason: string; plan?: McpTrackerPlan; text?: string; yes?: string }
/** the picture in Paint before and after a change: its frames that are another, each shown for `ms`; `part`: of a small change, where
 *  in the picture it is, which is shown larger; `where`: which frames, in words ('': there is one) */
export interface McpPaintShown { before: Rgba[]; after: Rgba[]; ms: number[]; part: { x: number; y: number; w: number; h: number } | null; where: string }
/** what a client asks of Paint's picture (`picture`: what it is called): a change to it (`plan`, `shown`), or something of its files
 *  (`text`: what, after "asks to"; `yes`: what the button that does it says) */
export interface McpPaintAsk { picture: string; reason: string; plan?: McpPaintPlan; shown?: McpPaintShown | null; text?: string; yes?: string }
/** changes that wait for the user's yes: `answer` says it (true: apply them). `plan`: annotate's, changes to the
 *  project; `write`: asm_write's, changes to an Assembler project's files; `script`: run_script's, what a script's
 *  run changes in the project; `library`: library_add's, the files the library would get; `block`: script_block's,
 *  the lines a script block's run would write; `tracker`: SidTracker's; `paint`: Paint's (one of the seven) */
export interface McpAsk { id: number; client: string; plan?: McpAnnotatePlan; write?: McpAsmWritePlan; script?: McpScriptPlan; library?: McpLibraryPlan; block?: McpBlockPlan; tracker?: McpTrackerAsk; paint?: McpPaintAsk; answer: (apply: boolean) => void }

/** the calls kept in the list */
export const MCP_LOG_MAX = 200;

interface McpState {
  status: McpStatus | null;
  calls: McpCall[];
  asks: McpAsk[];
  /** the activity window is open */
  open: boolean;
  set: (patch: Partial<Pick<McpState, 'status' | 'open'>>) => void;
  began: (c: Pick<McpCall, 'id' | 'client' | 'tool' | 'text'>) => void;
  /** a call's state changes; an answered one gets its time */
  moved: (id: number, state: McpCallState, note?: string) => void;
  ask: (a: McpAsk) => void;
  /** a question is over (answered, or its client gave up) */
  asked: (id: number) => void;
  clear: () => void;
}

export const useMcp = create<McpState>((set) => ({
  status: null, calls: [], asks: [], open: false,
  set: patch => set(patch),
  began: c => set(s => ({ calls: [...s.calls.slice(-(MCP_LOG_MAX - 1)), { ...c, at: Date.now(), state: 'running', note: '', ms: null }] })),
  moved: (id, state, note) => set(s => ({ calls: s.calls.map(c => (c.id !== id ? c : { ...c, state, note: note ?? c.note, ms: state === 'running' || state === 'asking' ? null : Date.now() - c.at })) })),
  ask: a => set(s => ({ asks: [...s.asks, a] })),
  asked: id => set(s => ({ asks: s.asks.filter(a => a.id !== id) })),
  clear: () => set(s => ({ calls: s.calls.filter(c => c.state === 'running' || c.state === 'asking') })),
}));

/** the status asked of the main process and kept (after the settings are saved, a new key, the app's start) */
export async function refreshMcp(): Promise<McpStatus | null> {
  const kr = typeof window !== 'undefined' ? window.kr : undefined;
  if (!kr) return null;
  try { const status = await kr.mcpStatus(); useMcp.getState().set({ status }); return status; } catch { return null; }
}
