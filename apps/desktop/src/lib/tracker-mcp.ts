/* The AI client beside the song (spec 10.10, 13.11): whether the MCP terminal stands at the right in SidTracker, opened
 * with MCP in the bar. It is the terminal of the MCP tabs (lib/terminal.ts), drawn here while it is open here. */
import { create } from 'zustand';
import { giveKeys } from './tracker-ui';

/** a list at the tracker's side: the instruments, or the scenes */
type Side = 'ins' | 'arrange';
/** `on`: open, until it is closed or Mimir is (it starts a program, so it is not opened by itself the next time).
 *  `width`: the room it takes from the tracker, and `rest` what it leaves, in px. `asked`: just opened by hand: the keys
 *  go to it. `kept`: the lists that were asked for though there is little room */
export const useTrkMcp = create<{ on: boolean; width: number; rest: number; asked: boolean; kept: Record<Side, boolean> }>(() => ({ on: false, width: 0, rest: 0, asked: false, kept: { ins: false, arrange: false } }));
export const MCP_WIDTH_MIN = 320;
/** the room the tracker keeps beside it */
export const MCP_REST_MIN = 480;
export function showTrkMcp(on = !useTrkMcp.getState().on): void {
  useTrkMcp.setState({ on, asked: on, ...(on ? {} : { width: 0, rest: 0, kept: { ins: false, arrange: false } }) });
  // (closed: what is typed is the tracker's again, once the terminal is gone)
  if (!on) requestAnimationFrame(giveKeys);
}
/** the window's width without it: what the tracker has room for */
export const trkRoom = (): number => window.innerWidth - useTrkMcp.getState().width;
/** what the patterns, the notes or the pads are to have */
const WORK = 370;
/** Whether the terminal leaves too little room for a list at the side: it is folded then until it is asked for, the
 *  instruments before the scenes, and is as it was when the terminal is closed. */
export function trkTight(side: Side, { view, sizes }: { view: string; sizes: Record<string, number> }): boolean {
  const { on, rest, kept } = useTrkMcp.getState();
  if (!on || !rest || kept[side]) return false;
  const scenes = view === 'live' ? 0 : sizes.arrange ?? 276;
  return rest < WORK + scenes + (side === 'ins' ? sizes.ins ?? 236 : 30);
}
/** a list folded or shown by hand (where there is little room for it, that is not for later too) */
export const keepSide = (side: Side, shown: boolean): void => { const { on, kept } = useTrkMcp.getState(); if (on) useTrkMcp.setState({ kept: { ...kept, [side]: shown } }); };
