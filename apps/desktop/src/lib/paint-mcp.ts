/* The AI client beside the picture (spec 10.12, 13.11): whether the MCP terminal stands at the right in Paint, opened with MCP
 * in the bar. It is the terminal of the MCP tabs (lib/terminal.ts), drawn here while it is open here. */
import { create } from 'zustand';
import { pntKeys } from './paint-ui';

/** `on`: open, until it is closed or Mimir is (it starts a program, so it is not opened by itself the next time). `asked`: just
 *  opened by hand: the keys go to it. `room`: what it and Paint have together, in px. `kept`: the colours and layers are to be there
 *  though there is little room */
export const usePntMcp = create<{ on: boolean; asked: boolean; room: number; kept: boolean }>(() => ({ on: false, asked: false, room: 0, kept: false }));
export const MCP_WIDTH_MIN = 320;
/** the room that Paint keeps beside it */
export const MCP_REST_MIN = 480;
export function showPntMcp(on = !usePntMcp.getState().on): void {
  usePntMcp.setState({ on, asked: on, ...(on ? {} : { room: 0, kept: false }) });
  // (closed: the keys are Paint's again, once the terminal is gone)
  if (!on) requestAnimationFrame(pntKeys);
}
/** what the tools, the picture and the terminal are to have, with the edges between them */
const WORK = 78 + 300 + 380 + 8;
/** whether there is too little room beside them for the column at the right, `side` wide, which is folded then until it is asked for */
export const pntTight = (side: number, { on, room } = usePntMcp.getState()): boolean => on && !!room && room < WORK + side;
/** the keys are typed in it */
export const inTerminal = (at: EventTarget | null = document.activeElement): boolean => at instanceof Element && !!at.closest('.mcp-term-host');
