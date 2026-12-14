/* A C64 Ultimate on the network (spec 13.2i): the pure part, shared by the app's window and its main process. The
 * device (a 1541 Ultimate-II+ in a C64's cartridge port, an Ultimate 64, a Commodore 64 Ultimate) has a web server
 * with a REST API under /v1 (firmware 3.11 and later): programs, cartridges and SID tunes are sent to it and started,
 * disk images put in its drives, the C64's memory read and written through DMA, the machine reset and paused. Here:
 * the address as typed made into a base URL, the device's JSON answers made into what Mimir shows, what a file is to
 * the device (by its name), the keys of a text typed into the C64's keyboard buffer, and the memory read from it as
 * a file. The calls themselves are Node's (node/ultimate.ts): the device's web server sends no CORS headers, so the
 * window cannot ask it. */
import type { StartIo } from '@mimir/sindri';
import { startCode } from './c64/debugger-start';
import { coversReadyScreen, overwritesSystemArea, READY_SCREEN, START_STUB, SYSTEM_AREA } from './c64/prg';

/** why a call did not go through: the address is no address; nothing answers there; it answered too late; it wants
 *  the network password (or another); the device said no (its `errors`); the answer was not what the API gives */
export type UltimateFail = 'address' | 'unreachable' | 'timeout' | 'password' | 'refused' | 'answer'
  /** its streams asked for, and the device has no network cable to send them through (13.2j) */
  | 'cable'
  /** keys or a joystick sent, and the device has no call for them (its firmware, or it is no whole C64; 13.2k) */
  | 'input';

export interface UltimateInfo {
  /** `Ultimate 64 Elite`, `Ultimate-II+`, `C64 Ultimate` … as the device names itself */
  product: string;
  firmware: string;
  fpga: string;
  /** the C64 core's version: only a device that is the C64 itself has one */
  core: string | null;
  hostname: string;
  /** its unique id, when it gives one (Network settings) */
  id: string | null;
  /** the REST API's version (`0.1`) */
  api: string;
  /** the device is the whole C64 (an Ultimate 64, a C64 Ultimate), not a cartridge in one: it has a core version.
   *  Only such a device can be powered off and has the data streams */
  whole: boolean;
}

export interface UltimateDrive {
  /** `a`, `b` or `softiec`: the name in the drive routes */
  id: string;
  enabled: boolean;
  /** its device number on the serial bus (8, 9 …) */
  bus: number;
  /** `1541`, `1571`, `1581`, `DOS emulation` */
  type: string;
  rom: string | null;
  /** the image in it: the file's name and the folder on the device it is in; both null with no disk in it. An image
   *  sent to it has a name the device made up (a temporary file) */
  image: string | null;
  path: string | null;
}

/** a device that answered the search on the local network (UDP port 64) */
export interface UltimateFound {
  address: string;
  product: string;
  firmware: string;
  hostname: string;
  id: string | null;
  /** it has a network password: its API then answers only with it */
  password: boolean;
}

export type UltimateMachine = 'reset' | 'reboot' | 'pause' | 'resume' | 'menu_button' | 'poweroff';
export type UltimateDiskType = 'd64' | 'g64' | 'd71' | 'g71' | 'd81';
/** how an image sent to a drive is in it: `readwrite` and `unlinked` can be written to (an image that was sent is a
 *  copy on the device either way, the file on this computer is never changed), `readonly` is write protected */
export type UltimateMountMode = 'readwrite' | 'readonly' | 'unlinked';

/** What Build & Run on the device does, in this order (Ultimate.start): a disk image put in a drive; then a cartridge
 *  started (the C64 reset with it in the port), or a program put in memory through DMA after a reset (`run`: started
 *  with RUN by the device itself, when nothing else is to be written or typed), or with neither a plain reset; then
 *  `more` written to memory (a program's other files, where they load); then `type` typed at READY (`sys2061`, or
 *  `load"*",8,1` for a disk that is started by loading from it). */
export interface UltimateStart {
  disk?: { bytes: Uint8Array; type: UltimateDiskType; drive?: 'a' | 'b'; name?: string } | null;
  crt?: Uint8Array | null;
  prg?: Uint8Array | null;
  run?: boolean;
  more?: { address: number; bytes: Uint8Array }[];
  type?: string | null;
}

/** The start of a program on the device, as Build & Run starts it elsewhere: with no start address RUN (the device's
 *  own, after its DMA load); with one, the program is put in memory and `sys <start>` typed at READY; with $01 or
 *  the I/O the program started in (Unpack's start), a routine that sets them and jumps there is written to memory
 *  beside the program (at $02a7, or in the stack page where the program is there) and `sys` goes to it. `how` says
 *  it for the log; `warn`: what cannot work on a C64 started from READY. */
export function ultimateProgramStart(prg: Uint8Array, o: { start?: number | null; port?: number | null; io?: StartIo | null } = {}): { start: Pick<UltimateStart, 'prg' | 'run' | 'more' | 'type'>; how: string; warn: string | null } {
  const load = prg[0] | (prg[1] << 8), len = prg.length - 2, end = load + len;
  const over = overwritesSystemArea(load, len);
  const h = (a: number) => ultimateHex(a).toLowerCase();
  const overText = `the program is put over BASIC's work area ($${h(SYSTEM_AREA.start)}-$${h(SYSTEM_AREA.end - 1)}) while the C64 stands at READY, which a C64 does not survive: only an emulator can start it`;
  if (o.start == null) return { start: { prg, run: true }, how: 'started with RUN', warn: over ? overText : null };
  const start = o.start & 0xffff, port = o.port != null && (o.port & 0xff) !== 0x37 ? o.port & 0xff : null, io = o.io && o.io.steps.length ? o.io : null;
  const screen = coversReadyScreen(load, len) ? `the program covers the screen at READY ($${h(READY_SCREEN.start)}-$${h(READY_SCREEN.end - 1)}), where the typed sys is written: those bytes are not the program's when it starts` : null;
  if (port == null && !io) return { start: { prg, run: false, type: `sys${start}\n` }, how: `started with sys ${start} ($${h(start)})`, warn: over ? overText : screen };
  const free = (a: number, n: number) => end <= a || load >= a + n;
  let code = startCode(START_STUB, { start, port, io });
  let at: number | null = code.length <= 0x0300 - START_STUB && free(START_STUB, code.length) ? START_STUB : null;
  if (at == null) { code = startCode(0x0100, { start, port, io }); at = code.length <= 0xc0 && free(0x0100, code.length) ? 0x0100 : null; }
  const what = [port != null ? `$01 = $${port.toString(16).padStart(2, '0')}` : '', io ? 'the I/O it started in' : ''].filter(Boolean).join(' and ');
  if (at == null) return { start: { prg, run: false, type: `sys${start}\n` }, how: `started with sys ${start} ($${h(start)})`, warn: `there is no room beside the program for the routine that sets ${what} before the jump: it starts with BASIC's memory map` };
  return { start: { prg, run: false, more: [{ address: at, bytes: code }], type: `sys${at}\n` }, how: `started at $${h(start)} with ${what} (a routine written at $${h(at)} sets it and jumps there; sys ${at})`, warn: over ? overText : screen };
}

/** the cursor's switch ($CC: 0 while the KERNAL waits for a key with the cursor blinking) and its countdown ($CD:
 *  never 0 once the screen editor is set up): both read to tell that the C64 stands at READY (Ultimate.atReady) */
export const CURSOR_OFF = 0x00cc;

/** The address as typed, made into the base of the device's URLs: `192.168.2.64`, `c64u.local`, `192.168.2.64:8080`,
 *  also with `http://` before it and a path after it (left out). `shown` is the host as Mimir names it. An address
 *  with a user name, another scheme than http or nothing in it is refused in words. */
export function ultimateBase(typed: string): { base: string; shown: string } | { error: string } {
  const t = typed.trim();
  if (!t) return { error: 'No address of a C64 Ultimate is set (Settings → Toolchain → C64 Ultimate)' };
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/?#\s]+)(?:[/?#]\S*)?$/i.exec(t);
  if (!m) return { error: `"${typed}" is not an address: give the C64 Ultimate's IP address or host name, as 192.168.1.64` };
  if (m[1] && m[1].toLowerCase() !== 'http') return { error: `The C64 Ultimate's web server answers http only, not ${m[1].toLowerCase()}: give its IP address or host name, as 192.168.1.64` };
  const host = m[2];
  if (host.includes('@')) return { error: `"${typed}" has a user name in it: give only the C64 Ultimate's IP address or host name` };
  const hp = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::(\d{1,5}))?$/i.exec(host);
  if (!hp || (hp[2] != null && (+hp[2] < 1 || +hp[2] > 65535))) return { error: `"${typed}" is not an address: give the C64 Ultimate's IP address or host name, as 192.168.1.64` };
  const shown = hp[2] === '80' ? hp[1] : host;
  return { base: `http://${shown}`, shown };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** /v1/info's answer (with /v1/version's) as Mimir keeps it; null when it is not the device's answer */
/** the product's name without the versions a Commodore 64 Ultimate puts in it: its `C64 Ultimate (V1.49) 1.1.0` (the
 *  core's version in brackets, then the firmware's) is `C64 Ultimate`; the versions have fields of their own */
export function ultimateProduct(product: string, firmware: string): string {
  let p = product.trim();
  if (firmware && p.endsWith(' ' + firmware)) p = p.slice(0, -firmware.length).trim();
  return p.replace(/\s*\(V[\w.]+\)$/, '').trim() || product.trim();
}

export function ultimateInfoOf(info: unknown, version: unknown): UltimateInfo | null {
  if (!info || typeof info !== 'object') return null;
  const o = info as Record<string, unknown>;
  if (typeof o.product !== 'string' || typeof o.firmware_version !== 'string') return null;
  const core = str(o.core_version) || null;
  return {
    product: ultimateProduct(o.product, o.firmware_version), firmware: o.firmware_version, fpga: str(o.fpga_version), core, hostname: str(o.hostname),
    id: str(o.unique_id) || null, api: str((version as Record<string, unknown> | null)?.version) || '?', whole: core != null,
  };
}

/** /v1/drives' answer: `{ drives: [ { a: {…} }, { b: {…} }, { softiec: {…} } ] }` */
export function ultimateDrivesOf(json: unknown): UltimateDrive[] {
  const list = (json as { drives?: unknown } | null)?.drives;
  if (!Array.isArray(list)) return [];
  const out: UltimateDrive[] = [];
  for (const one of list) {
    if (!one || typeof one !== 'object') continue;
    for (const [id, v] of Object.entries(one as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const d = v as Record<string, unknown>;
      out.push({
        id, enabled: d.enabled === true, bus: typeof d.bus_id === 'number' ? d.bus_id : 0, type: str(d.type),
        rom: str(d.rom) || null, image: str(d.image_file) || null, path: str(d.image_path) || null,
      });
    }
  }
  return out;
}

/** an answer to the search (UDP port 64, asked with `json`); null for anything else */
export function ultimateFoundOf(text: string, address: string): UltimateFound | null {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text) as Record<string, unknown>; } catch { return null; }
  if (!o || typeof o !== 'object' || typeof o.product !== 'string') return null;
  return { address, product: ultimateProduct(o.product, str(o.firmware_version)), firmware: str(o.firmware_version), hostname: str(o.hostname), id: str(o.unique_id) || null, password: o.password_protected === true };
}

/** `Ultimate 64 Elite "c64u-den", firmware 3.14d` */
export function ultimateTitle(i: Pick<UltimateInfo, 'product' | 'hostname' | 'firmware'>): string {
  return `${i.product || 'C64 Ultimate'}${i.hostname ? ` "${i.hostname}"` : ''}${i.firmware ? `, firmware ${i.firmware}` : ''}`;
}

/** `Drive A (device 8, 1541): GAME.D64`, `Drive B (device 9, 1581, off): no disk` */
export function ultimateDriveText(d: UltimateDrive): string {
  const name = d.id === 'softiec' ? 'Software IEC' : `Drive ${d.id.toUpperCase()}`;
  const what = [d.bus ? `device ${d.bus}` : '', d.type, d.enabled ? '' : 'off'].filter(Boolean).join(', ');
  return `${name}${what ? ` (${what})` : ''}${d.id === 'softiec' ? '' : `: ${d.image ?? 'no disk'}`}`;
}

/** A drive as the messages after a disk went in name it: `drive A (device 8)`, with the number it has on the device's
 *  serial bus from what the device said of its drives (`drive A` alone when that is not known); `off`: the drive is
 *  switched off on the device, so the C64 does not see the disk in it */
export function ultimateDriveName(id: string, drives: readonly UltimateDrive[] | null | undefined): { name: string; off: boolean } {
  const d = drives?.find((x) => x.id === id.toLowerCase());
  return { name: `drive ${id.toUpperCase()}${d?.bus ? ` (device ${d.bus})` : ''}`, off: !!d && !d.enabled };
}

/** what is said after a disk went in a drive that is switched off on the device */
export function ultimateDriveOff(id: string): string {
  return `drive ${id.toUpperCase()} is switched off on the device: the C64 does not see the disk in it`;
}

/** the kind of disk image a file is to the device's drives, by its name; null for what they do not take */
export function ultimateDiskType(name: string): UltimateDiskType | null {
  const m = /\.(d64|g64|d71|g71|d81)$/i.exec(name);
  return m ? (m[1].toLowerCase() as UltimateDiskType) : null;
}

/** what a file is to the device, by its name: a program it loads and runs, a cartridge it starts, a disk image for a
 *  drive, a SID tune or an Amiga module it plays; null for what it has no use for (a tape image: its tape player is
 *  not in the API) */
export function ultimateFileKind(name: string): 'prg' | 'crt' | 'disk' | 'sid' | 'mod' | null {
  if (/\.(prg|p00)$/i.test(name)) return 'prg';
  if (/\.crt$/i.test(name)) return 'crt';
  if (ultimateDiskType(name)) return 'disk';
  if (/\.sid$/i.test(name)) return 'sid';
  if (/\.mod$/i.test(name)) return 'mod';
  return null;
}

/** The key codes of a text typed on the C64 (the KERNAL's keyboard buffer takes PETSCII): letters of either case are
 *  the unshifted letter keys (upper case on the screen as the C64 starts), a line end is RETURN, the rest of ASCII's
 *  printable characters are themselves where PETSCII has them ({ } | ~ ` \ _ ^ are not on the keyboard: null says
 *  which character could not be typed). */
export function ultimateKeys(text: string): { keys: number[]; not: string | null } {
  const keys: number[] = [];
  for (const ch of text.replace(/\r\n?/g, '\n')) {
    const c = ch.codePointAt(0)!;
    if (ch === '\n') keys.push(13);
    else if (c >= 0x61 && c <= 0x7a) keys.push(c - 0x20);
    else if (c >= 0x20 && c <= 0x5d && c !== 0x5c) keys.push(c);
    else if (ch === '£') keys.push(0x5c);
    else if (ch === '↑') keys.push(0x5e);
    else if (ch === '←') keys.push(0x5f);
    else if (ch === 'π') keys.push(0xff);
    else return { keys, not: ch };
  }
  return { keys, not: null };
}

/** the KERNAL's keyboard buffer and the count of keys in it */
export const KEY_BUFFER = 0x0277, KEY_COUNT = 0x00c6, KEY_BUFFER_SIZE = 10;

/** The addresses a read of the C64's memory leaves alone (their bytes are given as 0): a read through DMA is a read
 *  on the bus, and reading these registers changes the machine: the two CIAs' interrupt registers (a read takes the
 *  waiting interrupt away) and the VIC-II's two collision registers (a read empties them). */
export const ULTIMATE_NO_READ: readonly number[] = [0xd01e, 0xd01f, 0xdc0d, 0xdd0d];

/** the parts of [from, to] a read asks for, at most `step` bytes each, with ULTIMATE_NO_READ's addresses left out */
export function ultimateReadParts(from: number, to: number, step = 0x1000): { at: number; length: number }[] {
  const parts: { at: number; length: number }[] = [];
  const stops = ULTIMATE_NO_READ.filter((a) => a >= from && a <= to);
  let a = from;
  while (a <= to) {
    if (stops.includes(a)) { a++; continue; }
    const next = stops.find((s) => s > a) ?? to + 1;
    const length = Math.min(step, to + 1 - a, next - a, 0x10000 - a);
    parts.push({ at: a, length });
    a += length;
  }
  return parts;
}

/** `a` as the API takes an address: four hex digits */
export const ultimateHex = (a: number): string => (a & 0xffff).toString(16).toUpperCase().padStart(4, '0');

/** the name of the file a read of [from, to] is opened as: `ultimate-0801-cfff.prg` */
export function ultimateDumpName(from: number, to: number): string {
  return `ultimate-${ultimateHex(from).toLowerCase()}-${ultimateHex(to).toLowerCase()}.prg`;
}
