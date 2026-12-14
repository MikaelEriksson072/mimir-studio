/* A C64 Ultimate on the network (spec 13.2i), the window's side: every call goes through the main process
 * (kr.ultimate), which asks the device at the address in the settings. Here: the call with its answer in one shape
 * whether or not the app is the desktop one, what the device is and has in its drives as the app last heard it (the
 * store useUltimate, for the title bar's button, the C64 Ultimate window and the menus), and Send a file. */
import { create } from 'zustand';
import { ultimateDiskType, ultimateDriveName, ultimateDriveOff, ultimateFileKind, ultimateTitle, type UltimateDrive, type UltimateInfo } from '@mimir/core';
import type { UltimateRequest, UltimateResult } from '../../shared/ipc';
import type { ToastKind } from './types';
import { errorText } from './util';

type Toast = (msg: string, kind?: ToastKind) => void;

interface UltimateState {
  /** the address in the settings (trimmed; empty: none is set), kept here by the app for the views that have no
   *  settings of their own, and how many times the C64 Ultimate window was asked for by one of them */
  host: string;
  wanted: number;
  /** the address the answers below came from, as Mimir names it; null: nothing has answered yet */
  at: string | null;
  info: UltimateInfo | null;
  drives: UltimateDrive[];
  /** why the last call did not go through */
  error: string | null;
  /** what is asked of the device now (`Reading memory`): one thing at a time */
  busy: string | null;
  /** the image Mimir last put in the device's drive A (the bytes of a disk mounted in Mimir), for the disks'
   *  buttons; null: none, or the drive was emptied, or another device is asked now */
  diskIn: Uint8Array | null;
  /** the window with the device's picture and sound (spec 13.2j): open or not, where it is, and whether the sound is heard */
  screen: UltimateScreenWin;
  setScreen: (p: Partial<UltimateScreenWin>) => void;
  set: (p: Partial<UltimateState>) => void;
}

export interface UltimateScreenWin {
  open: boolean; x: number | null; y: number | null; width: number; height: number; sound: boolean;
  /** where the picture comes from: the device's streams (picture and sound; they need a network cable in the
   *  device), or the C64's memory read `rate` times a second and drawn (no sound; also over Wi-Fi) */
  from: 'stream' | 'memory'; rate: number;
  /** the joystick the PC's keys are with the picture in focus (0: none, the keys are the keyboard's only; 13.2k) */
  joy: 0 | 1 | 2;
}
/** how often the picture can be drawn from memory, times a second; 0: only when it is asked for (a read halts the
 *  C64's CPU while its bytes are copied, which a demo or a fast loader may not survive) */
export const ULTIMATE_MEMORY_RATES = [0, 1, 2, 5, 10, 25] as const;

/** the screen window's size and its sound, kept with the user's preferences (not that it was open) */
const SCREEN_KEY = 'kr.ultScreen';
function keptScreen(): UltimateScreenWin {
  const win: UltimateScreenWin = { open: false, x: null, y: null, width: 792, height: 632, sound: true, from: 'stream', rate: 2, joy: 0 };
  try {
    const k = JSON.parse(globalThis.localStorage?.getItem(SCREEN_KEY) ?? 'null') as Partial<UltimateScreenWin> | null;
    if (k && typeof k === 'object') {
      if (typeof k.width === 'number' && k.width >= 240) win.width = Math.round(k.width);
      if (typeof k.height === 'number' && k.height >= 200) win.height = Math.round(k.height);
      if (typeof k.sound === 'boolean') win.sound = k.sound;
      if (k.from === 'memory' || k.from === 'stream') win.from = k.from;
      if (k.joy === 1 || k.joy === 2) win.joy = k.joy;
      if ((ULTIMATE_MEMORY_RATES as readonly number[]).includes(k.rate as number)) win.rate = k.rate as number;
    }
  } catch { /* nothing kept */ }
  return win;
}

export const useUltimate = create<UltimateState>(set => ({ host: '', wanted: 0, at: null, info: null, drives: [], error: null, busy: null, diskIn: null, screen: keptScreen(),
  setScreen: p => set(s => {
    const screen = { ...s.screen, ...p };
    try { globalThis.localStorage?.setItem(SCREEN_KEY, JSON.stringify({ width: screen.width, height: screen.height, sound: screen.sound, from: screen.from, rate: screen.rate, joy: screen.joy })); } catch { /* not kept */ }
    return { screen };
  }),
  set: p => set(p) }));

/** the window with the device's picture and sound opened; with no address set, the C64 Ultimate window, which asks for it */
export function ultimateScreen(): void {
  const s = useUltimate.getState();
  if (!s.host) { ultimateWindow(); return; }
  s.setScreen({ open: true });
}

/** the C64 Ultimate window opened (the app shows it), with why in a message: no address is set yet */
export function ultimateWindow(): void { const s = useUltimate.getState(); s.set({ wanted: s.wanted + 1 }); }

/** a call to the device: its answer, or why there is none (outside the desktop app there is no way to it) */
export async function ultimateAsk(req: UltimateRequest): Promise<UltimateResult> {
  const kr = window.kr;
  if (!kr) return { ok: false, kind: 'unreachable', error: 'A C64 Ultimate is reached from the desktop app only' };
  try { return await kr.ultimate(req); } catch (e) { return { ok: false, kind: 'answer', error: errorText(e) }; }
}

/** A call with the store kept: `busy` says `what` while it goes on, an answer with the drives in it takes their
 *  place, and a call that did not go through is in `error`. */
export async function ultimateDo(what: string, req: UltimateRequest): Promise<UltimateResult> {
  const s = useUltimate.getState();
  if (s.busy) return { ok: false, kind: 'refused', error: `The C64 Ultimate is busy (${s.busy}): wait for it` };
  s.set({ busy: what });
  const r = await ultimateAsk(req);
  if (r.ok) useUltimate.getState().set({ busy: null, error: null, ...(r.at ? { at: r.at } : {}), ...(r.info ? { info: r.info } : {}), ...(r.drives ? { drives: r.drives } : {}) });
  else useUltimate.getState().set({ busy: null, error: r.error, ...(r.kind === 'unreachable' || r.kind === 'timeout' || r.kind === 'address' ? { info: null, drives: [] } : {}) });
  return r;
}

/** what it is and what is in its drives, asked anew */
export const ultimateRefresh = (): Promise<UltimateResult> => ultimateDo('Asking what it is', { op: 'info' });

/** `the Ultimate 64 Elite "den" at 192.168.2.64`, or `the C64 Ultimate at …` before it has said what it is */
export function ultimateName(host: string): string {
  const s = useUltimate.getState();
  return `the ${s.info ? ultimateTitle({ product: s.info.product, hostname: s.info.hostname, firmware: '' }) : 'C64 Ultimate'} at ${s.at ?? host.trim()}`;
}

/** The drive a disk went in, as the messages after it name it: `drive A (device 8)` (`name`), from the device's answer
 *  (`drives`; without one, what the app last heard), and `off`, what is said after it when the drive is switched off
 *  on the device (null: it is on, or that is not known) */
export function ultimateDriveSaid(id: 'a' | 'b', drives?: readonly UltimateDrive[] | null): { name: string; off: string | null } {
  const d = ultimateDriveName(id, drives?.length ? drives : useUltimate.getState().drives);
  return { name: d.name, off: d.off ? `${ultimateDriveOff(id)} until it is switched on (the C64 Ultimate window)` : null };
}

/** A disk image into one of the device's drives (a copy on the device), said in a toast (`lead`: before the name,
 *  as `Disk 2 of 3: `). `mounted`: the bytes as a disk mounted in Mimir has them, kept as the disk in drive A.
 *  False: it did not go in (said). */
export async function ultimateMountDisk(host: string, toast: Toast, drive: 'a' | 'b', name: string, bytes: Uint8Array, lead = '', mounted: Uint8Array | null = bytes): Promise<boolean> {
  const type = ultimateDiskType(name) ?? (bytes.length >= 8 && String.fromCharCode(...bytes.subarray(0, 8)) === 'GCR-1541' ? 'g64' : bytes.length === 174848 || bytes.length === 175531 || bytes.length === 196608 || bytes.length === 197376 ? 'd64' : null);
  if (!type) { toast(`${name} is not a disk image the device's drives take: a .d64, .g64, .d71, .g71 or .d81 is`, 'warn'); return false; }
  const r = await ultimateDo(`Sending ${name}`, { op: 'mount', drive, image: bytes, type });
  if (r.ok && drive === 'a') useUltimate.getState().set({ diskIn: mounted });
  if (!r.ok) { toast(r.error, 'err'); return false; }
  const at = ultimateDriveSaid(drive, r.drives);
  toast(`${lead}${name} is in ${at.name} of ${ultimateName(host)}: a copy on the device, so this computer's file is not written to${at.off ? `. But ${at.off}` : ''}`, at.off ? 'warn' : 'ok');
  return true;
}

/** Send a file…: picked in a dialog and sent by what its name says it is: a program is loaded and run, a cartridge
 *  started, a disk image put in drive A, a SID tune or a module played. Says what was done. */
export async function ultimateSendFile(host: string, toast: Toast): Promise<void> {
  const kr = window.kr;
  if (!kr) return;
  let picked;
  try {
    picked = await kr.pickFiles({ title: 'Send a file to the C64 Ultimate', from: 'ultimate', filters: [{ name: 'Programs, cartridges, disks, music', extensions: ['prg', 'p00', 'crt', 'd64', 'g64', 'd71', 'g71', 'd81', 'sid', 'mod'] }, { name: 'All files', extensions: ['*'] }] });
  } catch (e) { toast(errorText(e), 'err'); return; }
  const f = picked?.files[0];
  if (!f) { if (picked?.skipped.length) toast(`Not read: ${picked.skipped.join('; ')}`, 'warn'); return; }
  const kind = ultimateFileKind(f.name), to = ultimateName(host);
  if (!kind) { toast(`${f.name} is nothing a C64 Ultimate takes over the network: a .prg, .crt, .d64, .g64, .d71, .d81, .sid or .mod is`, 'warn'); return; }
  // (a .p00 is a PRG behind a header of 26 bytes)
  const bytes = /\.p00$/i.test(f.name) && f.bytes.length > 28 ? f.bytes.slice(26) : f.bytes;
  const r = kind === 'prg' ? await ultimateDo(`Sending ${f.name}`, { op: 'start', start: { prg: bytes, run: true } })
    : kind === 'crt' ? await ultimateDo(`Sending ${f.name}`, { op: 'start', start: { crt: bytes } })
    : kind === 'disk' ? await ultimateDo(`Sending ${f.name}`, { op: 'mount', drive: 'a', image: bytes, type: ultimateDiskType(f.name)! })
    : await ultimateDo(`Sending ${f.name}`, { op: 'play', kind, file: bytes });
  if (!r.ok) { toast(r.error, 'err'); return; }
  const at = kind === 'disk' ? ultimateDriveSaid('a', r.drives) : null;
  toast(kind === 'prg' ? `${f.name} runs on ${to}: the C64 was reset, the program put in memory and started with RUN`
    : kind === 'crt' ? `${f.name} is started on ${to}: the C64 was reset with the cartridge in its port`
    : at ? `${f.name} is in ${at.name} of ${to} (a copy on the device)${at.off ? `. But ${at.off}` : ''}`
    : `${f.name} plays on ${to}`, at?.off ? 'warn' : 'ok');
}

export { typedAddress, typedBytes } from './ultimate-typed';
