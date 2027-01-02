/* A C64 Ultimate on the network (spec 13.2i): the window's requests made into calls to the device. The address and
 * the network password are the app's settings, never the window's to give, except for `info` and `find`, which
 * Settings uses to try an address before it is saved. The device's web server sends no CORS headers (and the
 * window's content policy lets it ask no other host), so every call goes from here. Nothing is thrown: a call that
 * did not go through answers with why, in words.
 *
 * Its picture and sound (spec 13.2j, `watch`): the device's video and audio streams are UDP datagrams to this
 * computer, received here (core UltimateStreams) and sent on to the window that asked, a frame and a block of sound
 * at a time (`ultimate:stream`). One window watches at a time; the streams are stopped at the device when the
 * watching ends, when the window goes away and before the app quits (a device that is not told goes on sending).
 *
 * The picture from memory (`watch` with `memory`): the streams leave through the device's Ethernet port only, so a
 * device on Wi-Fi alone has none to send. Its screen is then drawn from the C64's memory (core Ultimate.picture), a
 * few times a second, and sent to the window as the same `frame` events; there is no sound that way. */
import type { WebContents } from 'electron';
import { findUltimates, FtpClient, FtpError, Ultimate, UltimateError, UltimatePictures, ultimateSetPalette, UltimateStreams } from '@mimir/core/node';
import type { ToolchainSettings, UltimateInputEvent } from '@mimir/core';
import { CHANNELS, type UltimateRequest, type UltimateResult, type UltimateStreamEvent } from '../../shared/ipc';
import { ftpHost, ftpPort } from './files';

type Nav = (...args: unknown[]) => void;
interface Watching { streams: { close(): Promise<void> } | null; to: WebContents; quiet: ReturnType<typeof setTimeout> | null; gone: () => void; nav: Nav }
let watching: Watching | null = null;
let closing: Promise<void> = Promise.resolve();
/** devices being told to stop sending now */
let stopping = 0;
/** one watch request at a time: a stop that comes while a start is still telling the device waits for it, so the
 *  device hears start and stop in the order the window asked */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(fn: () => Promise<T>): Promise<T> { const p = turn.then(fn, fn); turn = p.catch(() => undefined); return p; }

const tell = (to: WebContents, e: UltimateStreamEvent) => { try { if (!to.isDestroyed()) to.send(CHANNELS.ultimateStream, e); } catch { /* the window is gone */ } };

/** the watching ended: the streams stopped at the device, the sockets closed. `said`: what the window is told */
function endWatch(said?: UltimateStreamEvent): Promise<void> {
  const w = watching;
  if (!w) return closing;
  watching = null;
  if (w.quiet) clearTimeout(w.quiet);
  try { if (!w.to.isDestroyed()) { w.to.removeListener('destroyed', w.gone); w.to.removeListener('did-start-navigation', w.nav as never); } } catch { /* gone */ }
  if (said) tell(w.to, said);
  const streams = w.streams;
  if (streams) { stopping++; closing = closing.then(() => streams.close()).catch(() => undefined).then(() => { stopping--; }); }
  return closing;
}

/** is a device's picture watched now, or a device still being told to stop (the app's quit waits for that) */
export const ultimateWatched = (): boolean => watching != null || stopping > 0;
/** the streams stopped at the device, at most `wait` ms waited for its answer; for the app's quit */
export function ultimateStopWatching(wait = 1500): Promise<void> {
  const done = endWatch();
  return Promise.race([done, new Promise<void>((r) => setTimeout(r, wait))]);
}

async function watch(u: Ultimate, video: boolean, audio: boolean, to: WebContents, memory?: { rate: number; chars?: Uint8Array }): Promise<UltimateResult> {
  // another window's watching, or this one's before: over first, so that the ports are free and the device is told once
  await endWatch(watching && watching.to !== to ? { kind: 'end', error: 'Another window shows the C64 Ultimate\'s picture now' } : undefined);
  if (!video && !audio && !memory) return { ok: true, at: u.shown, watching: { video: null, audio: null } };
  const gone = () => { void endWatch(); };
  // a page loaded anew (Ctrl+R) has no listener for what was asked before it
  const nav: Nav = (e, _url, inPlace, main) => {
    const d = e as { isMainFrame?: boolean; isSameDocument?: boolean } | null;
    if ((d?.isMainFrame ?? main) && !(d?.isSameDocument ?? inPlace)) gone();
  };
  const mine: Watching = { streams: null, to, quiet: null, gone, nav };
  watching = mine;
  to.once('destroyed', gone);
  to.on('did-start-navigation', nav as never);
  if (memory) {
    // the first picture within the request, so that what is wrong (the password, the address) is its answer
    // (the pictures keep what they read: most are two reads, every fourth a whole one)
    const pictures = new UltimatePictures(u, memory.chars ?? null), every = memory.rate > 0 ? 1000 / memory.rate : 0;
    let on = true, number = 0;
    const show = async () => {
      const p = await pictures.next();
      if (on && watching === mine) tell(to, { kind: 'frame', number: number++, width: p.width, height: p.height, pixels: p.pixels, lost: 0, ...(p.hidden ? { hidden: true } : {}) });
    };
    mine.streams = { close: () => { on = false; return Promise.resolve(); } };
    try { await show(); } catch (e) {
      if (watching === mine) void endWatch();
      throw e;
    }
    if (watching !== mine) return { ok: false, kind: 'refused', error: 'The window went away before the C64\'s memory was read' };
    // (rate 0: the one picture, and no more until the window asks again. A read halts the C64's CPU while its bytes
    // are copied, which a program that counts cycles does not survive: this is the way to look at such a one)
    if (every > 0) void (async () => {
      // a read that fails now and then (the device busy with a file) is waited out; three in a row end it
      for (let failed = 0; on && watching === mine;) {
        const t0 = Date.now();
        try { await show(); failed = 0; } catch (e) {
          if (++failed >= 3) { if (watching === mine) void endWatch({ kind: 'end', error: e instanceof Error ? e.message : String(e) }); return; }
        }
        await new Promise((r) => setTimeout(r, Math.max(2, every - (Date.now() - t0))));
      }
    })();
    return { ok: true, at: u.shown, watching: { video: null, audio: null } };
  }
  let streams: UltimateStreams;
  try {
    streams = await UltimateStreams.open(u, {
      video, audio,
      onFrame: (f) => { if (watching === mine) tell(to, { kind: 'frame', number: f.number, width: f.width, height: f.height, pixels: f.pixels, lost: f.lost }); },
      onSound: (samples, rate) => { if (watching === mine) tell(to, { kind: 'sound', samples, rate }); },
    });
  } catch (e) {
    if (watching === mine) void endWatch();
    throw e;
  }
  // the window went away, or asked again, while the device was being told
  if (watching !== mine) { await streams.close(); return { ok: false, kind: 'refused', error: 'The window went away before the C64 Ultimate had started sending' }; }
  mine.streams = streams;
  // nothing at all after three seconds: the device said yes, so what it sends does not get here
  mine.quiet = setTimeout(() => {
    mine.quiet = null;
    if (watching !== mine) return;
    const s = streams.stats();
    if (s.video + s.audio > 0) return;
    const where = [streams.to.video, streams.to.audio].filter(Boolean).join(' and ');
    tell(to, { kind: 'note', text: `Nothing comes from the C64 Ultimate at ${u.shown} yet, though it said it sends to ${where} (UDP). A firewall on this computer may be holding it back: let Mimir Studio receive from private networks (Windows asks the first time), then show the screen again` });
  }, 3000);
  return { ok: true, at: u.shown, watching: { ...streams.to } };
}

export async function ultimateCall(req: UltimateRequest, settings: ToolchainSettings, from?: WebContents): Promise<UltimateResult> {
  try {
    if (req.op === 'find') return { ok: true, found: await findUltimates(1500, settings.ultimateHost.trim() ? [settings.ultimateHost.trim().replace(/^https?:\/\//i, '').replace(/[:/].*$/, '')] : []) };
    // (stopping needs no device that answers: an address taken away meanwhile still ends the watching)
    if (req.op === 'watch' && !req.video && !req.audio && !req.memory) { await inTurn(() => endWatch()); return { ok: true, watching: { video: null, audio: null } }; }
    const u = req.op === 'info' && req.host != null
      ? new Ultimate({ host: req.host, password: req.password ?? '' })
      : new Ultimate({ host: settings.ultimateHost, password: settings.ultimatePassword });
    switch (req.op) {
      case 'info': {
        const info = await u.info();
        return { ok: true, at: u.shown, info, drives: await u.drives().catch(() => []) };
      }
      case 'machine': await u.machine(req.cmd); return { ok: true, at: u.shown };
      // (with a disk, the drives as the device said them after it went in: the app names the drive with its number)
      case 'start': { const did = await u.start(req.start); return { ok: true, at: u.shown, did, ...(u.lastDrives ? { drives: u.lastDrives } : {}) }; }
      case 'play': if (req.kind === 'sid') await u.playSid(req.file, req.song); else await u.playMod(req.file); return { ok: true, at: u.shown };
      case 'mount': await u.mount(req.drive, req.image, req.type, req.mode); return { ok: true, at: u.shown, drives: await u.drives().catch(() => []) };
      case 'mountPath': await u.mountPath(req.drive, req.path, undefined, req.mode); return { ok: true, at: u.shown, drives: await u.drives().catch(() => []) };
      case 'drive':
        if (req.cmd === 'eject') await u.eject(req.drive); else await u.drive(req.drive, req.cmd);
        return { ok: true, at: u.shown, drives: await u.drives().catch(() => []) };
      case 'read': return { ok: true, at: u.shown, bytes: await u.readRange(req.from, req.to, req.pause !== false) };
      case 'write': {
        for (const p of req.parts) await u.writeMem(p.address, p.bytes);
        return { ok: true, at: u.shown };
      }
      case 'type': return { ok: true, at: u.shown, typed: await u.type(req.text) };
      case 'input': return { ok: true, at: u.shown, input: await u.input(req.events as UltimateInputEvent[]) };
      // (a key at a time, typed by hand: a program that does not take it is said after half a second, not three)
      case 'key': return { ok: true, at: u.shown, typed: await u.typeCodes(req.codes, 500) };
      // (Paint's palette: over FTP, as its files go, and then chosen in the device's settings)
      case 'palette': {
        const host = ftpHost(settings), ftp = await FtpClient.connect({ host, port: ftpPort(), password: settings.ultimatePassword, shown: `The C64 Ultimate at ${host}` });
        try { return { ok: true, at: u.shown, palette: await ultimateSetPalette(u, ftp, req.file, req.bytes, req.keep) }; } finally { ftp.close(); }
      }
      case 'watch':
        if (!from) return { ok: false, kind: 'refused', error: 'No window to show the picture in' };
        return await inTurn(() => watch(u, req.video, req.audio, from, req.memory));
    }
  } catch (e) {
    if (e instanceof UltimateError) return { ok: false, kind: e.kind, error: e.message };
    if (e instanceof FtpError) return { ok: false, kind: e.kind === 'password' || e.kind === 'timeout' || e.kind === 'unreachable' ? e.kind : 'refused', error: e.message };
    return { ok: false, kind: 'answer', error: e instanceof Error ? e.message : String(e) };
  }
}
