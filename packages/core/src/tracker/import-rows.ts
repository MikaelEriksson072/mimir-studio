/* The rows of a tune that is listened to (spec 10.10): where each row of the tracker starts, found from the frames the
 * notes start in. A row may last 3 to 63 frames. Most tunes have rows of one length; some swing, a long row and a short
 * one in turn, or go round after three; some change on the way. So the lengths that fit parts of the tune are gathered
 * first, and then the way through the whole of it is taken that leaves the fewest notes beside a row, with few changes
 * and no more rows than needed. Last a tempo that is taken up or down little by little, a frame less every few rows, is
 * looked for where the notes are beside the rows for a while. */
import { SPEED_MAX, SPEED_MIN } from './song';

export interface TrkRowGrid {
  /** the frame each row starts in, and last the frame after the last row */
  rows: number[];
  /** the lengths of an even and of an odd row where the tune goes its usual way */
  speed: [number, number];
  /** the share of the notes that start with a row */
  onGrid: number;
  /** how often the lengths change on the way */
  changes: number;
}

/** what a row costs, what a change of the lengths costs, what a frame more in one row costs (a player that now and then
 *  leaves out a frame does that), and what rows of different lengths cost: in notes beside their row */
const ROW = 0.04, CHANGE = 5, HOLD = 4, SWING = 0.012;
/** the lengths of rows that go round: one, two, three or four */
type Lengths = readonly number[];
const sum = (l: Lengths): number => l.reduce((a, b) => a + b, 0);
/** what a row of these lengths costs */
const rowCost = (l: Lengths): number => ROW + SWING * (l.length - 1);

/** The rows from the first note to `end`. `starts`: the frames notes start in, one entry for each note. */
export function trkRowGrid(starts: readonly number[], end: number): TrkRowGrid {
  const at = [...starts].sort((a, b) => a - b), from = at[0] ?? 0, n = Math.max(1, end - from);
  const hits = new Uint8Array(n);
  for (const s of at) if (s < end) hits[s - from]++;
  const ways = candidates(hits, n), kinds = ways.length;
  // the way through: a state is a way to go and the frame within it
  const first: number[] = [];
  let states = 0;
  for (const l of ways) { first.push(states); states += sum(l); }
  // of each state: the row that starts there (its number and one, 0: none), and whether another way may be taken after it
  const edge = new Uint8Array(states), ok = new Uint8Array(states), kind = new Uint8Array(states);
  ways.forEach((l, k) => { let p = first[k]; l.forEach((d, i) => { edge[p] = i + 1; for (let j = 0; j < d; j++) { kind[p + j] = k; ok[p + j] = j >= SPEED_MIN - 1 ? 1 : 0; } p += d; }); });
  // (the last frame of a row: the number of the row after it and one)
  const ends = new Uint8Array(states);
  ways.forEach((l, k) => { const len = sum(l); for (let p = 0; p < len; p++) ends[first[k] + p] = edge[first[k] + (p + 1) % len]; });
  const turned = new Uint8Array(n * kinds), stayed = new Uint8Array(n * kinds), came = new Uint16Array(n);
  // (and of a row's last frame what it costs to be there without a frame more: a row has one more at most)
  let v = new Float64Array(states), w = new Float64Array(states), u = new Float64Array(states).fill(Infinity), x = u.slice();
  for (let t = 0; t < n; t++) {
    let best = Infinity, who = 0;
    if (t) for (let s = 0; s < states; s++) if (ok[s] && v[s] < best) { best = v[s]; who = s; }
    came[t] = who;
    const h = hits[t];
    for (let k = 0; k < kinds; k++) {
      const o = first[k], len = sum(ways[k]), row = rowCost(ways[k]);
      for (let p = 0; p < len; p++) {
        const e = edge[o + p];
        let c = t ? v[o + (p ? p - 1 : len - 1)] : e ? 0 : Infinity;
        if (e) {
          if (t && best + CHANGE < c) { c = best + CHANGE; turned[t * kinds + k] |= 1 << e; }
          c += row;
        } else {
          if (ends[o + p]) {
            x[o + p] = c + h;
            if (t && u[o + p] + HOLD < c) { c = u[o + p] + HOLD; stayed[t * kinds + k] |= 1 << ends[o + p]; }
          }
          c += h;
        }
        w[o + p] = c;
      }
    }
    [v, w] = [w, v]; [u, x] = [x, u];
  }
  let s = 0;
  for (let i = 1; i < states; i++) if (v[i] < v[s]) s = i;
  const rows: number[] = [], used = new Map<number, number>();
  let changes = 0, more = false;
  for (let t = n - 1; t >= 0; t--) {
    const k = kind[s], e = edge[s];
    used.set(k, (used.get(k) ?? 0) + 1);
    if (e) {
      rows.push(t + from);
      if (t && turned[t * kinds + k] & (1 << e)) { s = came[t]; changes++; continue; }
    } else if (ends[s] && !more && stayed[t * kinds + k] & (1 << ends[s])) { changes++; more = true; continue; }
    more = false;
    s = s > first[k] ? s - 1 : first[k] + sum(ways[k]) - 1;
  }
  rows.reverse();
  changes += bends(rows, at, end);
  // the lengths most of the tune goes by, in the order its first two rows have
  const [k] = [...used].sort((x, y) => y[1] - x[1])[0] ?? [0], l = ways[k], speed: [number, number] = l.length === 2 ? [l[0], l[1]] : [Math.max(...l), Math.max(...l)];
  if (rows.length > 2 && speed[0] !== speed[1] && rows[1] - rows[0] === speed[1] && rows[2] - rows[1] === speed[0]) speed.reverse();
  // (the last row as long as the others are; none longer than a row can be)
  rows.push(Math.max(end, rows[rows.length - 1] + speed[(rows.length + 1) & 1]));
  const out: number[] = [];
  for (let i = 0; i < rows.length; i++) { out.push(rows[i]); while (i + 1 < rows.length && rows[i + 1] - out[out.length - 1] > SPEED_MAX) out.push(out[out.length - 1] + 30); }
  const set = new Set(out);
  return { rows: out, speed, onGrid: at.length ? at.filter(x => set.has(x)).length / at.length : 1, changes };
}

/** the longest row of a tempo that changes little by little, and what such a change costs there: a frame more or less, and more */
const BEND_MAX = 24, STEP = 0.7, LEAP = 2;
/** Where a good many notes in a row are beside the rows: rows whose length changes little by little, when they have nearly
 *  all of those. The rows are put right where they are; says how many changes that took. */
function bends(rows: number[], starts: readonly number[], end: number): number {
  const on = new Set(rows), off = starts.filter(s => !on.has(s) && s < end);
  let changes = 0;
  for (let i = 0; i < off.length;) {
    // a stretch of them: no more than two notes that are on a row between two that are not, and no long rest
    let j = i;
    while (j + 1 < off.length && off[j + 1] - off[j] <= 48 && starts.filter(s => s > off[j] && s < off[j + 1]).length <= 2) j++;
    const few = off.slice(i, j + 1);
    i = j + 1;
    if (few.length < 10 || new Set(few).size < 8) continue;
    // from the last row before it that has a note to the first one after it
    const known = new Set(starts);
    let a = rows.findIndex(r => r > few[0]) - 1, b = rows.findIndex(r => r > few[few.length - 1]);
    while (a > 0 && !known.has(rows[a])) a--;
    while (b > 0 && b < rows.length - 1 && !known.has(rows[b])) b++;
    if (a < 1 || b < 0 || b >= rows.length - 1 || rows[b] - rows[a] > 1500) continue;
    const from = rows[a], n = rows[b] - from, before = rows[a] - rows[a - 1], after = rows[b + 1] - rows[b], here = starts.filter(s => s > from && s < rows[b]);
    const sums = new Uint16Array(n + 1);
    for (const s of here) sums[s - from]++;
    for (let t = 1; t <= n; t++) sums[t] += sums[t - 1];
    const turn = (x: number, y: number) => (x === y ? 0 : Math.abs(x - y) === 1 ? STEP : LEAP), W = BEND_MAX + 1;
    const cost = new Float64Array((n + 1) * W).fill(Infinity), was = new Uint8Array((n + 1) * W);
    for (let t = SPEED_MIN; t <= n; t++) for (let d = SPEED_MIN; d <= Math.min(BEND_MAX, t); d++) {
      const p = t - d, beside = ROW + sums[t - 1] - sums[p];
      if (!p) { cost[t * W + d] = beside + turn(before, d); continue; }
      for (let e = SPEED_MIN; e <= BEND_MAX; e++) { const c = cost[p * W + e] + turn(e, d) + beside; if (c < cost[t * W + d]) { cost[t * W + d] = c; was[t * W + d] = e; } }
    }
    let d = 0, best = Infinity;
    for (let e = SPEED_MIN; e <= BEND_MAX; e++) { const c = cost[n * W + e] + turn(e, after); if (c < best) { best = c; d = e; } }
    if (!d) continue;
    const way: number[] = [], set = new Set<number>();
    let t = n, turns = 0;
    while (t > 0) { const e = was[t * W + d]; t -= d; if (e && e !== d) turns++; way.push(t + from); set.add(t + from); d = e || d; }
    if (here.filter(s => !set.has(s)).length * 10 > here.length || turns * 3 > few.length) continue;
    rows.splice(a, b - a, ...way.reverse()); changes += turns;
  }
  return changes;
}

/** The lengths of rows that fit some part of the tune, the best few. */
function candidates(hits: Uint8Array, n: number): Lengths[] {
  const votes = new Map<string, number>(), WINDOW = 400, all: number[][] = [];
  for (let len = SPEED_MIN * 2; len <= 48; len++) for (let a = SPEED_MIN; a * 2 <= len; a++) if (len - a < 2 * a) all.push([a, len - a]);
  // (a row twice the other is left out: the short one alone says the same)
  for (let len = 10; len <= 26; len++) if (len % 3) { const a = Math.floor(len / 3); all.push(len % 3 === 1 ? [a, a, a + 1] : [a, a + 1, a + 1]); }
  // (of four one is a frame longer or shorter than the others: a tempo of 5.25 frames, or 5.75)
  for (let len = 13; len <= 35; len += 2) { const a = Math.floor(len / 4), b = len % 4 === 1 ? a : a + 1; all.push([a, b, b, a + 1]); }
  for (let from = 0; from === 0 || from + WINDOW / 2 < n; from += WINDOW / 2) {
    const ev: number[] = [];
    let notes = 0;
    for (let t = from; t < Math.min(n, from + WINDOW); t++) if (hits[t]) { ev.push(t - from); notes += hits[t]; }
    if (ev.length < 4) continue;
    const found = new Map<number, { key: string; score: number }>();
    let h = new Float64Array(0), was = 0;
    for (const l of all) {
      const len = sum(l), same = l.length === 2 && l[0] === l[1];
      if (len !== was) { h = new Float64Array(len); for (const t of ev) h[t % len] += hits[from + t]; was = len; }
      const cost = l.length * WINDOW / len * (same ? ROW : rowCost(l)) + (same ? 0 : 0.5 * (l.length - 1));
      for (let p = 0; p < len; p++) {
        let s = -cost, at = p;
        for (const d of l) { s += h[at % len]; at += d; }
        s /= notes;
        const id = len + (l.length > 2 ? l.length * 100 : 0), f = found.get(id);
        if (!f || s > f.score) found.set(id, { key: (same ? [l[0]] : l).join(' '), score: s });
      }
    }
    [...found.values()].sort((x, y) => y.score - x.score).slice(0, 3).forEach((f, i) => { if (f.score > 0.3) votes.set(f.key, (votes.get(f.key) ?? 0) + f.score * [1, 0.4, 0.2][i]); });
  }
  // a row as long as two or three of a tracker's is cut: its notes may start on those too, and an editor has its beats
  const out: Lengths[] = [], add = (l: Lengths) => { if (!out.some(x => x.join() === l.join())) out.push(l); };
  for (const [key] of [...votes].sort((x, y) => y[1] - x[1]).slice(0, 14)) {
    const l = key.split(' ').map(Number);
    let x = l[0];
    if (l.length === 1) { for (const d of [2, 3, 2]) if (x > 10 && x % d === 0 && x / d >= 4) x /= d; add([x]); continue; }
    // (two of the tracker's rows and three: again the short one says it)
    let g = l[0], r = l[1];
    while (r) [g, r] = [r, g % r];
    add(l.length === 2 && g >= 4 ? [g] : l);
  }
  if (!out.length) add([6]);
  add([SPEED_MIN]);
  return out;
}
