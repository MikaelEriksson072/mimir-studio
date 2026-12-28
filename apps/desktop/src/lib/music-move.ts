/* Where a tune is moved to (spec 10.7, Flytta musiken): the choice of a place in the C64's memory, for the dialog that
 * moves a block of music and for Insert block (components/AsmMusicPlace.tsx draws it). What a place is worth is worked
 * out here; the tune is played in a worker. */
import { useEffect, useMemo, useState } from 'react';
import { asmFreePlaces, asmMusicFit, h4, parsePsid, sidMoveProblem, type Addr, type AsmFreePlace, type AsmMemoryPart, type SidMoveMap, type SidSpan } from '@mimir/core';
import type { MovedMusic, MusicMoveAsk, MusicMoveDone, MusicMoveTold } from '../workers/music-move.worker';
import { errorText, fmtBytes } from './util';

/** Something of the worker: `told` how far it is (0-1); `stop` ends it at once, and what was waited for never comes. */
function work<A extends MusicMoveAsk>(ask: A, stop: AbortSignal, told: (part: number) => void): Promise<MusicMoveDone<A['op']>> {
  return new Promise((done, no) => {
    const w = new Worker(new URL('../workers/music-move.worker.ts', import.meta.url), { type: 'module', name: 'mimir-music-move' });
    const over = () => w.terminate();
    stop.addEventListener('abort', over, { once: true });
    w.onmessage = (e: MessageEvent<MusicMoveTold>) => {
      const m = e.data;
      if (m.t === 'part') { told(m.part); return; }
      stop.removeEventListener('abort', over); over();
      if (m.t === 'done') done(m.done as MusicMoveDone<A['op']>); else no(new Error(m.error));
    };
    w.onerror = e => { over(); no(new Error(e.message || 'the worker stopped')); };
    w.postMessage(ask);
  });
}

/** the last tunes looked into: the same one is not played through again */
const known: { sid: Uint8Array; map: SidMoveMap }[] = [];
const mapOf = (sid: Uint8Array) => known.find(k => k.sid.length === sid.length && k.sid.every((v, i) => v === sid[i]))?.map ?? null;

/* ---- what a place is worth ---- */
export const KIND_SAID: Record<AsmMemoryPart['kind'], string> = {
  code: 'code', data: 'data', words: 'words', text: 'text', table: 'a table', lohi: 'a low/high table', sprite: 'sprites', charset: 'a charset', bitmap: 'a bitmap', screen: 'a screen',
  music: 'music', fill: 'a fill', basic: 'BASIC', reloc: 'code that is moved', used: 'memory the code uses as it runs',
};
export const spanText = (s: SidSpan): string => `$${h4(s.start)}–$${h4(s.end - 1)}`;
/** a part of memory in words: its name, what it is, where */
export const partText = (p: AsmMemoryPart): string => `${p.name ? `${p.name}, ` : ''}${KIND_SAID[p.kind]}: ${spanText(p)}, ${fmtBytes(p.end - p.start)}`;

export interface MusicSpot {
  /** what the tune takes there: its bytes and the workings after them */
  area: SidSpan;
  /** why it cannot be there (null: it can) */
  problem: string | null;
  /** what is to be known about the place, though it can be there */
  notes: string[];
}
const over = (a: SidSpan, s: number, e: number) => a.start < e && a.end > s;
/** The tune with its first byte at `to`, among what is in memory. */
export function musicSpot(map: Pick<SidMoveMap, 'image' | 'area' | 'outside'>, to: Addr, parts: readonly AsmMemoryPart[]): MusicSpot {
  const by = to - map.image.start, area = { start: map.area.start + by, end: map.area.end + by }, notes: string[] = [];
  let problem = sidMoveProblem(map as SidMoveMap, to);
  const hit = parts.filter(p => over(area, p.start, p.end)), solid = hit.filter(p => p.kind !== 'used'), used = hit.filter(p => p.kind === 'used');
  if (!problem && solid.length) problem = `It would lie over ${partText(solid[0])}${solid.length > 1 ? `, and ${solid.length - 1} more` : ''}`;
  if (used.length) notes.push(`The code reads or writes ${spanText(used[0])}${used.length > 1 ? ` and ${used.length - 1} more place${used.length > 2 ? 's' : ''}` : ''} in there as it runs: the music is lost if it writes there while it plays.`);
  if (area.start < 0x0800) notes.push('The KERNAL\'s workspace and the screen are there ($0200–$07ff): the program has to do without them.');
  if (over(area, 0xa000, 0xc000)) notes.push('It is under BASIC\'s ROM: the program has to have that switched out ($01 = $36 or $35) when it calls the music.');
  if (over(area, 0xe000, 0x10000)) notes.push('It is under the KERNAL\'s ROM: the program has to have that switched out ($01 = $35) when it calls the music, with an interrupt vector of its own at $fffe.');
  return { area, problem, notes };
}
/** a free place, and where the tune begins in it (null: it does not fit there) */
export interface MusicRoom extends AsmFreePlace { to: Addr | null }
export const musicRooms = (map: Pick<SidMoveMap, 'image' | 'area'>, parts: readonly AsmMemoryPart[]): MusicRoom[] => asmFreePlaces(parts, 0x40).map(f => ({ ...f, to: asmMusicFit(f, map) }));

/** an address as it is typed ($2000, 2000 or 0x2000), null: it is none */
export function placeOf(text: string): Addr | null {
  const m = /^\s*(?:\$|0x)?([0-9a-f]{1,4})\s*$/i.exec(text);
  return m ? parseInt(m[1], 16) : null;
}
/** A tune's first address when the page `page` is clicked: as low in its page as it is now. Kept inside of memory. */
export function placeAt(map: Pick<SidMoveMap, 'image' | 'area'>, page: number): Addr {
  const before = map.image.start - map.area.start, size = map.area.end - map.area.start, low = map.image.start & 0xff;
  let to = (page << 8) + low;
  while (to - before + size > 0x10000) to -= 0x100;
  while (to - before < 0x0200) to += 0x100;
  return to;
}

/* ---- the choice, for the dialogs ---- */
export interface MusicPlace {
  /** the tune's first address where it is now */
  from: Addr;
  /** null: it is being looked into (`part`, 0-1), or it could not be (`problem`) */
  map: SidMoveMap | null;
  text: string;
  /** the place that is chosen (null: what is typed is no address) */
  to: Addr | null;
  spot: MusicSpot | null;
  /** the tune there, when it has been played there */
  moved: MovedMusic | null;
  /** how far the worker is with what it does now (null: nothing) */
  part: number | null;
  problem: string | null;
  rooms: MusicRoom[];
  put: (to: Addr) => void;
  type: (text: string) => void;
}
/** Where `sid` is to be, among `parts`. `on` false: nothing is asked yet, and the tune is not played. */
export function useMusicPlace(sid: Uint8Array | null, parts: readonly AsmMemoryPart[], on = true): MusicPlace | null {
  const from = useMemo(() => { try { return sid ? parsePsid(sid).location : null; } catch { return null; } }, [sid]);
  const [map, setMap] = useState<SidMoveMap | null>(null), [part, setPart] = useState<number | null>(null), [problem, setProblem] = useState<string | null>(null);
  const [text, setText] = useState(''), [moved, setMoved] = useState<{ to: Addr; map: SidMoveMap; m: MovedMusic } | null>(null);
  useEffect(() => { setText(from == null ? '' : `$${h4(from)}`); setMoved(null); }, [from, sid]);
  useEffect(() => {
    setProblem(null); setPart(null);
    const had = sid && on ? mapOf(sid) : null;
    setMap(had);
    if (had?.problem) setProblem(had.problem);
    if (!sid || !on || had) return;
    const stop = new AbortController();
    setPart(0);
    work({ op: 'map', sid }, stop.signal, setPart).then(m => {
      if (stop.signal.aborted) return;
      known.unshift({ sid, map: m }); known.length = Math.min(known.length, 4);
      setPart(null); setMap(m); setProblem(m.problem);
    }, e => { if (!stop.signal.aborted) { setPart(null); setProblem(errorText(e)); } });
    return () => stop.abort();
  }, [sid, on]);
  const to = placeOf(text), spot = useMemo(() => (map && !map.problem && to != null ? musicSpot(map, to, parts) : null), [map, to, parts]);
  const can = !!spot && !spot.problem && to !== from;
  // (a moment after the last key or step of the pointer)
  useEffect(() => {
    if (!can || !sid || !map || to == null) return;
    const stop = new AbortController(), t = setTimeout(() => {
      setPart(0);
      work({ op: 'move', sid, map, to }, stop.signal, setPart).then(m => { if (!stop.signal.aborted) { setPart(null); setMoved({ to, map, m }); } }, e => { if (!stop.signal.aborted) { setPart(null); setProblem(errorText(e)); } });
    }, 200);
    return () => { clearTimeout(t); stop.abort(); setPart(null); };
  }, [can, sid, map, to]);
  const rooms = useMemo(() => (map && !map.problem ? musicRooms(map, parts) : []), [map, parts]);
  if (from == null) return null;
  return { from, map, text, to, spot, moved: can && moved && moved.to === to && moved.map === map ? moved.m : null, part, problem, rooms, put: a => setText(`$${h4(a)}`), type: setText };
}
/** Whether the tune can be left where it was played (one that stops at once cannot; one with a note or two that differ
 *  can, when the user says so). */
export const canMove = (m: MovedMusic | null): boolean => !!m && (m.check.same || m.check.stops == null || m.check.stops >= 5);
/** how it plays where it is moved to, in a sentence */
export function movedText(m: MovedMusic, songs: number): string {
  const c = m.check, secs = Math.max(1, Math.round(c.seconds)), clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  if (c.same) return `It plays exactly the same there: ${songs > 1 ? `its ${songs} songs were` : 'it was'} played and compared, ${clock} ${c.whole ? 'until it goes round' : 'of it'}.`;
  const what = c.problem ?? 'It does not play the same';
  if (c.stops != null) return `${what[0].toUpperCase()}${what.slice(1)}${c.stops ? ` (after ${Math.floor(c.stops / 60)}:${String(c.stops % 60).padStart(2, '0')})` : ''}.`;
  const share = c.differs * 100;
  return `${what[0].toUpperCase()}${what.slice(1)}: ${share < 0.1 ? 'less than 0.1' : share < 10 ? share.toFixed(1) : Math.round(share)} % of its frames differ. A byte in it is an address and a sound at once.`;
}
