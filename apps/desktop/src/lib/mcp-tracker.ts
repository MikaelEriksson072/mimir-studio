/* SidTracker's MCP tools in the window (spec 13.11): core (mcp-tracker.ts) reads what a client asks for, makes the song
 * it comes to and writes the answers; here the song is the one that is open in the tracker, a change is one step of its
 * Undo, what is heard is its own player's, and files go through the same dialogs as the tab's buttons. The song is there
 * whether the tab is shown or not. The workspace (App.tsx) hands a call here with what it has of the window (`TrkMcp`).
 *
 * A client is never given a place to write or read: where a file is, is the user's to say in Windows' dialog, and a
 * song that is not saved goes only when they have answered SidTracker's own question about it. */
import {
  mcpHeardInstrument, mcpHeardScene, mcpHeardSong, MCP_READ_ONLY, mcpTrackerAnswer, mcpTrackerNot, mcpTrackerPlan, mcpTrackerSong, mcpTrackerSound, mcpTrackerSounds, mcpTrackerWrong, newSong, trkChannels, trkVoices,
  type McpAnswer, type McpHeard, type McpTrackerExport, type McpTrackerFile,
} from '@mimir/core';
import type { McpCallEvent } from '../../shared/mcp';
import type { McpTrackerAsk } from '../store/mcp';
import { do_, edit, loadKept, playSong, setMuted, stopSong, trk, useTrkNow } from '../store/tracker';
import { mcpHear, mcpWhenGone } from './mcp-host';
import { songName, songSeconds, timeText } from './tracker-bar';
import { trySound } from './tracker-bring';
import { atWork } from './tracker-clips';
import { addTrkToLibrary, exportTrkFile, newTrk, openTrk, openTrkDemo, saveTrk, saveTrkAs, trkWork, useTrkFiles } from './tracker-files';
import { isQuiet } from './tracker-typing';
import { trkUi } from './tracker-ui';

/** what the tools use of the window */
export interface TrkMcp {
  access: 'read' | 'ask' | 'write';
  /** SidTracker's tab shown; `must`: though the client's own terminal is in view, which the tab has no room for */
  show: (must?: boolean) => void;
  /** the user asked in the dialog (McpApprove); false: they declined, or the client gave up */
  yes: (a: McpTrackerAsk) => Promise<boolean>;
}
const no = (text: string): McpAnswer => ({ text, isError: true });
const wait = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms); });
/** what the tracker said in its notices while `f` ran: how a file went is said there */
async function hearing<T>(f: () => Promise<T>): Promise<{ got: T; said: McpHeard[] }> {
  const heard = mcpHear();
  let said: McpHeard[] = [];
  try { const got = await f(); said = heard(); return { got, said }; } finally { heard(); }
}
const words = (said: readonly McpHeard[], kind?: string): string => said.filter(m => !kind || m.kind === kind).map(m => m.msg).join('. ');

/** what plays now, for tracker_song */
function playing(): { what: string; scene: number; row: number } | null {
  const n = useTrkNow.getState();
  if (!atWork(n)) return null;
  return { what: n.mode === 'live' ? 'clips, live' : n.loop ? 'one scene round and round' : 'the song', scene: Math.max(0, n.mode === 'live' ? n.liveScene : n.scene), row: n.row };
}

/** Why a client is not to play, stop or open another song now: the user plays live, and it would be heard in what they
 *  play or record. Null: nothing is in the way. */
function onStage(): string | null {
  const n = useTrkNow.getState();
  if (n.taken >= 0) return 'The user is recording a set in SidTracker: nothing was done, so that it is not spoiled. Ask them to say when it is ended.';
  return n.mode === 'live' && atWork(n) ? 'The user is playing live in SidTracker: nothing was done, so that it is not cut off. Ask them to stop it first, or whether you may ("stop").' : null;
}

function editSong(e: McpCallEvent, app: TrkMcp): Promise<McpAnswer> | McpAnswer {
  const before = trk().song, plan = mcpTrackerPlan(before, e.args);
  if ('problems' in plan) return mcpTrackerWrong(plan.problems);
  const n = plan.lines.length;
  if (!n) return mcpTrackerAnswer(plan, 'done');
  if (app.access === 'read') return mcpTrackerAnswer(plan, 'readonly');
  const make = (): McpAnswer => {
    edit(`MCP: ${n} change${n === 1 ? '' : 's'} by ${e.client}`, () => plan.song);
    // (what was made is seen: the scene it is in, or the sound)
    const { cursor } = trk();
    trk().set({ mark: null, ...(plan.scene !== null ? { scene: plan.scene, cursor: { ...cursor, row: 0 } } : {}), ...(plan.instrument !== null ? { ins: plan.instrument + 1, shows: 'instrument' as const } : {}) });
    app.show();
    trkUi.toast(`${e.client} made ${n} change${n === 1 ? '' : 's'} to the song in SidTracker over MCP: Ctrl+Z there undoes ${n === 1 ? 'it' : 'them'}`, 'ok');
    return mcpTrackerAnswer(plan, 'done');
  };
  if (app.access === 'write') return make();
  return app.yes({ reason: plan.reason, plan, song: songName(before, trk().name) }).then(yes => (!yes ? mcpTrackerAnswer(plan, 'declined') : trk().song !== before ? mcpTrackerAnswer(plan, 'changed') : make()));
}

/** tracker_listen: played into memory in the files' worker, which ends when the client gives up */
async function listen(e: McpCallEvent): Promise<McpAnswer> {
  const { song } = trk(), a = (e.args ?? {}) as { scene?: number }, sound = mcpTrackerSound(song, e.args);
  if (sound && 'error' in sound) return no(sound.error);
  if (sound && a.scene !== undefined) return no('Give a scene, or an instrument or sound, not both.');
  if (a.scene !== undefined && !song.scenes[a.scene - 1]) return no(`There is no scene ${a.scene}: the song has 1 to ${song.scenes.length}.`);
  const stop = new AbortController(), over = new Promise<null>(done => { stop.signal.addEventListener('abort', () => done(null), { once: true }); }), off = mcpWhenGone(e.id, () => stop.abort());
  try {
    if (sound) { const r = await Promise.race([over, trkWork({ op: 'listen', song, what: 'instrument', sound }, undefined, stop.signal)]); return r?.instrument ? mcpHeardInstrument(sound, r.instrument) : no('Nothing was measured.'); }
    const r = await Promise.race([over, trkWork({ op: 'listen', song, what: a.scene === undefined ? 'song' : 'scene', scene: (a.scene ?? 1) - 1 }, undefined, stop.signal)]);
    return r?.scene ? mcpHeardScene(song, r.scene) : r?.song ? mcpHeardSong(song, r.song) : no('Nothing was measured.');
  } finally { off(); }
}

/** the channels a client wants heard, as those that are not, a bit each; or what is wrong with them */
function mutes(v: unknown): number | string {
  const { song } = trk(), voices = trkVoices(song), all = (1 << trkChannels(song)) - 1;
  if (v === undefined || v === null) return 0;
  let on = 0;
  for (const x of Array.isArray(v) ? v as unknown[] : [v]) {
    const n = x === 'samples' ? voices : typeof x === 'number' || (typeof x === 'string' && /^\d$/.test(x)) ? Number(x) - 1 : -1;
    if (n < 0 || n > voices || (n === voices && x !== 'samples')) return `voices: 1 to ${voices}, and "samples" (${String(x).slice(0, 16)} given)`;
    on |= 1 << n;
  }
  return on ? all & ~on : 'voices: at least one is to be heard';
}
async function play(e: McpCallEvent, app: TrkMcp): Promise<McpAnswer> {
  const a = (e.args ?? {}) as { do?: string; scene?: number; voices?: unknown }, { song } = trk();
  const stage = onStage();
  // (what they play live a client may stop, for that they can ask it to; a set that is recorded is theirs to end)
  if (stage && (a.do !== 'stop' || useTrkNow.getState().taken >= 0)) return no(stage);
  if (a.do === 'stop') { const was = playing(); stopSong(); do_({ t: 'untry' }); return { text: was ? `Stopped: ${was.what} was playing, in scene ${was.scene + 1}.` : 'Nothing was playing.' }; }
  if (a.do === 'note') {
    const s = mcpTrackerSound(song, e.args, 600);
    if (!s) return no('note: give instrument (its number, "01") or sound (a ready-made one\'s name).');
    if ('error' in s) return no(s.error);
    trySound({ instrument: s.instrument }, s.note, s.hold);
    return { text: `Played ${s.name} to the user, for ${s.hold} ms.` };
  }
  if (a.do !== 'song' && a.do !== 'loop') return no('do: "song", "loop", "note" or "stop"');
  if (a.scene !== undefined && !song.scenes[a.scene - 1]) return no(`There is no scene ${a.scene}: the song has 1 to ${song.scenes.length}.`);
  const mask = mutes(a.voices);
  if (typeof mask === 'string') return no(mask);
  if (isQuiet(song)) return no('The song has no notes yet: there is nothing to play.');
  if (a.scene !== undefined && a.scene - 1 !== trk().scene) trk().set({ scene: a.scene - 1, mark: null });
  if (mask !== trk().muted) setMuted(mask);
  app.show();
  playSong(a.do === 'loop' ? 'loop' : a.scene === undefined ? 'start' : 'scene', false);
  // (the sound is opened the first time something is played: whether it could be is known then)
  const t0 = performance.now(), before = trk().problem;
  while (!atWork(useTrkNow.getState()) && trk().problem === before && performance.now() - t0 < 3000) await wait(50);
  const { problem } = trk(), scene = trk().scene;
  if (!atWork(useTrkNow.getState())) return no(`It does not play: ${problem ?? 'Mimir\'s sound did not start'}.`);
  const name = songName(song, trk().name), on = mask ? `, ${Array.isArray(a.voices) ? `only ${a.voices.map(v => (v === 'samples' ? 'the samples' : `voice ${String(v)}`)).join(' and ')}` : ''}` : '';
  return { text: a.do === 'loop' ? `Scene ${scene + 1} of ${name} plays to the user round and round${on}, until it is stopped ("stop").` : `${name} plays to the user from ${a.scene === undefined ? 'its start' : `scene ${a.scene}`}${on}: ${timeText(songSeconds(song))} in all, then ${song.loop < 0 ? 'it ends' : `on from scene ${song.loop + 1} until it is stopped ("stop")`}.` };
}

const EXPORTS: Record<McpTrackerExport, string> = { sid: 'a .sid', prg: 'a C64 program', asm: 'assembler source', wav: 'a .wav' };
async function file(e: McpCallEvent, app: TrkMcp): Promise<McpAnswer> {
  if (app.access === 'read') return no(mcpTrackerNot('readonly'));
  const a = (e.args ?? {}) as { do?: McpTrackerFile; format?: McpTrackerExport; reason?: unknown }, { song, name, path, dirty } = trk(), what = songName(song, name), quiet = isQuiet(song);
  const stage = a.do === 'new' || a.do === 'demo' || a.do === 'open' ? onStage() : null;
  if (stage) return no(stage);
  const reason = typeof a.reason === 'string' ? a.reason.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  /** asked first in the dialog, where nothing else asks the user */
  const ask = async (text: string, yes: string): Promise<boolean> => app.access === 'write' || app.yes({ reason, text, yes, song: what });
  const offGone = mcpWhenGone(e.id, () => { useTrkFiles.getState().ask?.answer('cancel'); });
  try {
    switch (a.do) {
      case 'new': case 'demo': {
        const other = a.do === 'new' ? 'a new, empty song' : 'the demo song';
        // (a song that is not saved: SidTracker asks about it itself, and that is the question)
        if (dirty) trkUi.toast(`${e.client} asks for ${other} in SidTracker`, 'info');
        else if (!await ask(`open ${other} in SidTracker. "${what}", which is open there now, ${path ? `is saved in ${path}` : 'has nothing that is not saved'}.`, 'Open it')) return no(mcpTrackerNot('declined'));
        app.show(dirty);
        if (!await (a.do === 'new' ? newTrk() : openTrkDemo())) return no(`The user kept the song that is open, "${what}": nothing was changed.`);
        return { text: a.do === 'new' ? 'A new song is open: instrument 01 "Lead", an empty pattern 1 of 64 rows, and scene 1 with it on voice 1. tracker_edit fills it.' : 'The demo song is open: tracker_song shows it.' };
      }
      case 'open': {
        app.show(true);
        trkUi.toast(`${e.client} asks you to choose the song to open`, 'info');
        const { got, said } = await hearing(openTrk);
        if (got) return { text: `The user opened ${songName(trk().song, trk().name)}: tracker_song shows it.` };
        if (useTrkFiles.getState().dialog === 'import') return { text: 'The user picked a .sid that was not made with SidTracker: its import dialog is open, where Mimir listens to the tune and the user opens what it made of it. Ask them to say when it is done.' };
        return no(`No song was opened: ${words(said, 'err') || 'the user chose none'}. "${what}" is open still.`);
      }
      case 'save': case 'save_as': {
        const there = a.do === 'save' ? path : null;
        if (there && !dirty) return { text: `${what} is saved already, in ${there}.` };
        if (there) { if (!await ask(`save "${what}" over its file, ${there}.`, 'Save')) return no(mcpTrackerNot('declined')); } else trkUi.toast(`${e.client} asks you to choose where the song is saved`, 'info');
        const { got, said } = await hearing(a.do === 'save' ? saveTrk : saveTrkAs);
        return got ? { text: `Saved ${what}${trk().path ? ` in ${trk().path}` : ''}.` } : no(`The song was not saved: ${words(said, 'err') || 'the user chose no place for it'}.`);
      }
      case 'export': {
        const kind = a.format ?? 'sid';
        if (quiet) return no('The song has no notes yet: there is nothing to export.');
        trkUi.toast(`${e.client} asks you to choose where the song is exported, as ${EXPORTS[kind]}`, 'info');
        const { got, said } = await hearing(() => exportTrkFile(kind));
        return got ? { text: `${words(said, 'ok') || 'Exported'}.${got.warnings.length ? ` Worth knowing: ${got.warnings.join('. ')}.` : ''}` } : no(`The song was not exported: ${words(said, 'err') || 'the user chose no place for it'}.`);
      }
      case 'library': {
        if (quiet) return no('The song has no notes yet: there is nothing to add to the library.');
        if (!await ask(`add "${what}" to your library in Mimir, as a .sid file. It can be removed again in the Library tab.`, 'Add')) return no(mcpTrackerNot('declined'));
        const { said } = await hearing(addTrkToLibrary), bad = words(said, 'err');
        return bad ? no(`${bad}.`) : { text: `${words(said) || 'Added to the library'}.` };
      }
    }
    return no('do: "new", "demo", "open", "save", "save_as", "export" or "library"');
  } finally { offGone(); }
}

/** a tool of SidTracker's an AI client called, answered */
export async function mcpTracker(e: McpCallEvent, app: TrkMcp): Promise<McpAnswer> {
  if (e.tool === 'tracker_sounds') return mcpTrackerSounds(e.args);
  // (the song that was open the last time is looked for first: it is the one the client is to see)
  await loadKept(newSong);
  switch (e.tool) {
    case 'tracker_song': { const { song, name, path, dirty } = trk(); return mcpTrackerSong(song, { file: path ?? name, dirty, playing: playing() }, e.args); }
    case 'tracker_edit': return editSong(e, app);
    case 'tracker_listen': return listen(e);
    case 'tracker_play': return app.access === 'read' ? no(MCP_READ_ONLY) : play(e, app);
    case 'tracker_file': return file(e, app);
  }
  return no(`Mimir has no tool "${e.tool.slice(0, 64)}"`);
}
