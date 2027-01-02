/* The picture as a program (spec 10.12, Program): which of its frames the program shows, the program or its source made on the
 * worker, and a look at it on a C64 at once: F5 in VICE, Alt+F5 on the C64 Ultimate, as a program of one's own is run. */
import { playOrder, safeFileName, type PaintDoc } from '@mimir/core';
import { framesOfClip, loadPaint, paint, settlePaint, shownFrame } from '../store/paint';
import { framesOnly, paintWork } from './paint-adjust';
import { busyWith, onlyLooking, leaveDock, pntUi } from './paint-ui';
import { ultimateDo, ultimateName, ultimateWindow, useUltimate } from './ultimate';
import { errorText } from './util';

export type ShowOut = 'prg' | 'kickass' | '64tass';
export const SHOW_OUTS: readonly ShowOut[] = ['prg', 'kickass', '64tass'];
export const isShowOut = (id: string): id is ShowOut => (SHOW_OUTS as readonly string[]).includes(id);
export interface ShowOrder { frames: number[]; loop: boolean; /** all the frames in memory (core's ShowHow) */ fast?: boolean }
export interface ShowMade { bytes: Uint8Array; notes: string[] }

/** what is played: the frames that are marked, else the clip as it goes, else all of them round and round */
export function playedNow(): ShowOrder {
  const st = paint(), { doc, marked } = st;
  if (marked) { const a = Math.min(...marked), b = Math.max(...marked); return { frames: Array.from({ length: b - a + 1 }, (_, i) => a + i), loop: true }; }
  const [a] = framesOfClip(st), o = playOrder(doc, doc.clips[st.clip] ?? null);
  return o.frames.length ? o : { frames: [a], loop: true };
}
/** The program that shows these frames, or its source. What a C64 cannot show is an error, in words. */
export async function makeShow(d: PaintDoc, o: ShowOrder, out: ShowOut): Promise<ShowMade> {
  // (the thread is sent the frames that are used, each once)
  const used = [...new Set(o.frames)].sort((a, b) => a - b), r = await paintWork().show(framesOnly(d, used), { frames: o.frames.map(f => used.indexOf(f)), loop: o.loop, fast: o.fast }, out);
  if ('problem' in r) throw new Error(r.problem);
  return r;
}

/** the picture, or its animation, shown on a C64 */
export async function showNow(where: 'vice' | 'ultimate', order?: ShowOrder): Promise<void> {
  const kr = window.kr;
  if (!kr) { pntUi.toast('Only the desktop app starts a C64', 'info'); return; }
  await loadPaint();
  if (onlyLooking()) leaveDock();
  settlePaint();
  const { host } = useUltimate.getState();
  if (where === 'ultimate' && !host.trim()) { ultimateWindow(); pntUi.toast('No C64 Ultimate is set yet: give its address here (or find it on the network), then show the picture on it', 'info'); return; }
  const d = paint().doc, o = order ?? (d.frames.length > 1 ? playedNow() : { frames: [shownFrame()], loop: true });
  try {
    const made = await busyWith('Making the program…', () => makeShow(d, o, 'prg')), what = `${d.name}${o.frames.length > 1 ? `, ${new Set(o.frames).size} frames` : ''}`;
    if (where === 'ultimate') {
      const r = await ultimateDo(`Sending ${d.name}`, { op: 'start', start: { prg: made.bytes, run: true } });
      if (!r.ok) { pntUi.toast(r.error, 'err'); return; }
      pntUi.toast(`${what} is shown on ${ultimateName(host)}. A key on it ends it`, 'ok');
    } else {
      const file = `${(safeFileName(d.name) || 'picture').replace(/[^A-Za-z0-9_.-]+/g, '_')}.prg`, w = await kr.writeExport({ target: 'temp', name: 'paint', files: { [file]: made.bytes } });
      if (!w) return;
      await kr.run({ prgPath: `${w.dir}/${file}` });
      pntUi.toast(`VICE shows ${what}. A key in it ends it, and RUN shows it again`, 'ok');
    }
    for (const n of made.notes) pntUi.toast(n, 'info');
  } catch (e) { pntUi.toast(`${d.name} was not shown: ${errorText(e)}`, 'err'); }
}
