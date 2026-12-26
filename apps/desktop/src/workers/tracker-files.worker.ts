/* What takes its time of SidTracker's files (spec 10.10, lib/tracker-files.ts), off the window's thread: a song made into
 * a .sid, a program or a source, or into sound; a .sid known as one of the tracker's own, or listened to and written
 * down. A worker does one thing and is ended. */
import { type Roms, trkClock, trkExport, trkFromSid, trkHearInstrument, trkHearScene, trkHearSong, trkImportSid, TrkPlayer, wavFile, type McpTrackerSound, type TrkImportReport, type TrkInstrumentHeard, type TrkPlayTime, type TrkSceneHeard, type TrkSong, type TrkSongHeard, type TrkSound } from '@mimir/core';

export type TrkFilesAsk =
  /** the song as a file of a kind, with its player at an address, and as a .sid too, to be played */
  | { op: 'make'; song: TrkSong; at: number; kind: 'sid' | 'prg' | 'asm' }
  /** `seconds` of the song from its start, faded out over the last `fade` of them; a WAV file */
  | { op: 'sound'; song: TrkSong; seconds: number; fade: number; rate: number }
  /** the song a .sid was made from (null: it is not one of SidTracker's) */
  | { op: 'own'; bytes: Uint8Array }
  /** what a scene, the whole song or an instrument sounds like, in numbers (for an AI client: lib/mcp-tracker.ts) */
  | { op: 'listen'; song: TrkSong; what: 'scene' | 'song'; scene: number } | { op: 'listen'; song: TrkSong; what: 'instrument'; sound: McpTrackerSound }
  /** a .sid listened to; `song` from 1; `roms`: those the SID player plays it with */
  | { op: 'import'; bytes: Uint8Array; song: number; seconds: number; roms: Roms | null };

/** `at` to `end` (the last byte), and where a program calls it (`play` 0: the .sid's own start has it play by itself) */
export interface TrkMade { file: Uint8Array; sid: Uint8Array; source: string; at: number; end: number; size: number; codeSize: number; init: number; play: number; lines: TrkPlayTime; warnings: string[]; samples: boolean }
interface Done { make: TrkMade; sound: Uint8Array; own: { song: TrkSong | null }; import: { song: TrkSong; report: TrkImportReport }; listen: { scene?: TrkSceneHeard; song?: TrkSongHeard; instrument?: TrkInstrumentHeard } }
export type TrkFilesDone<K extends keyof Done> = Done[K];
export type TrkFilesTold = { t: 'part'; part: number } | { t: 'done'; done: Done[keyof Done] } | { t: 'failed'; error: string };

const post = (m: TrkFilesTold) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);

function make(song: TrkSong, at: number, kind: 'sid' | 'prg' | 'asm'): TrkMade {
  const r = trkExport(song, { at, kind }), sid = kind === 'sid' ? r.data : trkExport(song, { at, kind: 'sid' }).data, own = kind === 'sid' && r.rsid;
  return { file: r.data, sid, source: r.source, at: r.load, end: r.end, size: r.size, codeSize: r.codeSize, init: own ? r.start : r.init, play: own ? 0 : r.play, lines: r.rasterLines, warnings: r.warnings, samples: r.rsid };
}

/** the song played into memory a quarter of a second at a time, telling how far it is */
function sound(song: TrkSong, seconds: number, fade: number, rate: number): Uint8Array {
  const p = new TrkPlayer(song, rate), step = trkClock(song) / 4, parts: TrkSound[] = [], n = Math.ceil(seconds * 4);
  p.engine.play();
  let told = 0;
  for (let i = 0; i < n; i++) {
    parts.push(p.run(step));
    const now = performance.now();
    if (now - told > 100) { told = now; post({ t: 'part', part: i / n }); }
  }
  const all = Math.min(Math.round(seconds * rate), parts.reduce((k, x) => k + x.left.length, 0)), left = new Float32Array(all), right = song.sids === 2 ? new Float32Array(all) : left;
  let at = 0;
  for (const x of parts) {
    const k = Math.min(x.left.length, all - at);
    left.set(x.left.subarray(0, k), at); if (right !== left) right.set(x.right.subarray(0, k), at);
    at += k;
  }
  const over = Math.min(all, Math.round(fade * rate));
  for (let i = 0; i < over; i++) { const g = ((over - i) / over) ** 2, k = all - over + i; left[k] *= g; if (right !== left) right[k] *= g; }
  return wavFile({ left, right }, rate, song.sids === 2);
}

self.onmessage = (e: MessageEvent<TrkFilesAsk>) => {
  const d = e.data;
  try {
    post({ t: 'done', done: d.op === 'make' ? make(d.song, d.at, d.kind) : d.op === 'sound' ? sound(d.song, d.seconds, d.fade, d.rate)
      : d.op === 'listen' ? (d.what === 'instrument' ? { instrument: trkHearInstrument(d.sound.instrument, d.sound.note, d.sound.hold, d.song.models[0], d.song.clock) } : d.what === 'scene' ? { scene: trkHearScene(d.song, d.scene) } : { song: trkHearSong(d.song) })
      : d.op === 'own' ? { song: trkFromSid(d.bytes) } : trkImportSid(d.bytes, { song: d.song, seconds: d.seconds, roms: d.roms }) });
  } catch (x) { post({ t: 'failed', error: x instanceof Error ? x.message : String(x) }); }
};
