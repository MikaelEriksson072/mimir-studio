/* The notes played by hand put into a take of SidTracker's live view (spec 10.10). The engine writes down what the clips
 * played, a row at a time, and nothing of a channel whose key is held; the worker notes the keys beside it, and here the
 * two are made one before the take is handed over. Pure. */
import { isEmptyRow, NOTE_MAX, NOTE_OFF, RESTART_FRAMES, trkShared, type TrkHand, type TrkRow, type TrkTaken } from '@mimir/core';

/** The row of the take a key pressed now belongs to: the one that sounds, or the next when it is nearer. */
export function takeRow(e: { count: number; rowFrames: number }, rows: number): number {
  // (two frames before a row the engine has read it: the take's last is then the one that comes)
  const sounds = e.count < RESTART_FRAMES ? rows - 2 : rows - 1;
  return Math.max(0, e.count * 2 > e.rowFrames ? sounds : sounds + 1);
}

/** The take with the notes of the hand in it, on the rows they were played nearest to. */
export function withHand(take: readonly (readonly TrkTaken[])[], hand: readonly TrkHand[]): TrkTaken[][] {
  const out = take.map(r => r.slice()), n = out.length;
  // (the samples' channel is a row's last, also when the song had another number of SIDs then)
  const of = (h: TrkHand): number => (h.digi || (n > 0 && h.ch === out[0].length - 1) ? -1 : h.ch);
  for (const key of new Set(hand.map(of))) {
    const digi = key < 0, chAt = (row: number): number => (digi ? out[row].length - 1 : key), offs = new Set<number>();
    const at = (row: number): TrkTaken | undefined => out[row][chAt(row)];
    const put = (row: number, played: TrkRow) => { out[row][chAt(row)] = { ...at(row)!, played, quiet: false }; };
    let down: { row: number; ins: number } | null = null;
    /** a key held up to a row: what the pattern has there was not heard */
    const holds = (to: number) => {
      if (!down) return;
      for (let r = down.row + 1; r < Math.min(n, to); r++) {
        const x = at(r);
        if (x && (offs.delete(r) || isEmptyRow(x.played))) put(r, { note: 0, ins: 0, cmd: 0, arg: 0 });
      }
    };
    for (const h of hand) {
      if (of(h) !== key || (h.row >= n && h.note !== NOTE_OFF)) continue;
      if (h.note > 0 && h.note <= NOTE_MAX) {
        const x = at(h.row);
        if (!x) continue;
        holds(h.row);
        offs.delete(h.row);
        // (the row's own speed, volume or filter was given all the same)
        const all = trkShared(x.played.cmd);
        put(h.row, { note: Math.max(1, Math.min(NOTE_MAX, h.note - (digi ? 0 : x.cell?.transpose ?? 0))), ins: h.ins, cmd: all ? x.played.cmd : 0, arg: all ? x.played.arg : 0 });
        down = { row: h.row, ins: h.ins };
      } else if (down) {
        // (a key that was only touched sounds for a row)
        const to: number = Math.max(h.row, down.row + 1);
        holds(to);
        const x = h.note === NOTE_OFF && to < n ? at(to) : undefined;
        if (x && !x.played.note) { put(to, { ...x.played, note: NOTE_OFF }); offs.add(to); }
        down = null;
      }
    }
    holds(n);
  }
  return out;
}
