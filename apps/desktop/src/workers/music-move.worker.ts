/* A tune moved in memory (spec 10.7, Flytta musiken), off the window's thread: it is played through to find which of its
 * bytes are addresses, and played again where it is moved to, to hear that it does the same. A worker does one thing and
 * is ended (lib/music-move.ts). */
import { checkMovedSid, moveSid, sidMoveMap, type Addr, type SidMoveCheck, type SidMoveMap } from '@mimir/core';

export type MusicMoveAsk = { op: 'map'; sid: Uint8Array } | { op: 'move'; sid: Uint8Array; map: SidMoveMap; to: Addr };
export interface MovedMusic { sid: Uint8Array; check: SidMoveCheck }
interface Done { map: SidMoveMap; move: MovedMusic }
export type MusicMoveDone<K extends keyof Done> = Done[K];
export type MusicMoveTold = { t: 'part'; part: number } | { t: 'done'; done: Done[keyof Done] } | { t: 'failed'; error: string };

const post = (m: MusicMoveTold) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
let last = 0;
const told = (part: number) => { const now = performance.now(); if (now - last > 100) { last = now; post({ t: 'part', part }); } };

self.onmessage = (e: MessageEvent<MusicMoveAsk>) => {
  const d = e.data;
  try {
    if (d.op === 'map') { post({ t: 'done', done: sidMoveMap(d.sid, { told }) }); return; }
    const sid = moveSid(d.sid, d.map, d.to);
    post({ t: 'done', done: { sid, check: checkMovedSid(sid, d.map, { told }) } });
  } catch (x) { post({ t: 'failed', error: x instanceof Error ? x.message : String(x) }); }
};
