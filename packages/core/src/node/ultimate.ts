/* Node-only: the calls to a C64 Ultimate on the network (spec 13.2i). Its REST API (http://<address>/v1/…, firmware
 * 3.11 and later; the network password, where one is set, in the header X-Password) and the search for devices on
 * the local network (a UDP datagram to port 64, answered by each device with what it is). The pure part (the
 * address, the answers, the keys of a typed text) is ../ultimate.ts.
 *
 * The device's web server is a small one: one call at a time is sent to a device (the calls of an address wait for
 * each other), every call has its own connection, and Node's http is used with its lenient parser. A file is sent
 * as the body of a POST as it is (application/octet-stream); what kind of file it is the route or its `type` says. */
import { request } from 'node:http';
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import {
  CURSOR_OFF, KEY_BUFFER, KEY_BUFFER_SIZE, KEY_COUNT, ultimateBase, ultimateDrivesOf, ultimateFoundOf, ultimateHex, ultimateInfoOf,
  ultimateKeys, ultimateReadParts,
  type UltimateDiskType, type UltimateDrive, type UltimateFail, type UltimateFound, type UltimateInfo,
  type UltimateMachine, type UltimateMountMode, type UltimateStart,
} from '../ultimate';

export class UltimateError extends Error {
  constructor(public kind: UltimateFail, message: string, public status?: number) { super(message); this.name = 'UltimateError'; }
}

export interface UltimateAt {
  /** the address as typed (ultimateBase) */
  host: string;
  /** the device's network password, where it has one */
  password?: string | null;
  /** how long an answer is waited for (ms): 5000, and four times that for a call that sends a file */
  timeout?: number;
}

interface Answer { status: number; type: string; body: Buffer }

/** the calls going on, by base URL: the next call to a device starts when the one before it has ended */
const queues = new Map<string, Promise<unknown>>();

function inTurn<T>(base: string, fn: () => Promise<T>): Promise<T> {
  const before = queues.get(base) ?? Promise.resolve();
  const mine = before.then(fn, fn);
  const tail = mine.catch(() => undefined);
  queues.set(base, tail);
  void tail.then(() => { if (queues.get(base) === tail) queues.delete(base); });
  return mine;
}

const seconds = (ms: number) => `${Math.round(ms / 100) / 10} s`;

function send(base: string, shown: string, verb: string, path: string, headers: Record<string, string>, body: Uint8Array | null, timeout: number): Promise<Answer> {
  return new Promise<Answer>((resolve, reject) => {
    let done = false;
    const fail = (e: UltimateError) => { if (!done) { done = true; reject(e); } };
    const req = request(`${base}${path}`, {
      method: verb, agent: false, insecureHTTPParser: true,
      headers: { Connection: 'close', Accept: '*/*', ...headers, ...(body ? { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length) } : {}) },
    }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => { if (!done) { done = true; clearTimeout(timer); resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(parts) }); } });
      res.on('error', (e) => { clearTimeout(timer); fail(new UltimateError('answer', `The C64 Ultimate at ${shown} broke off its answer (${e.message})`)); });
    });
    const timer = setTimeout(() => {
      fail(new UltimateError('timeout', `No C64 Ultimate answers at ${shown}: nothing came in ${seconds(timeout)}. Is it switched on, and on the same network as this computer?`));
      req.destroy();
    }, timeout);
    req.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      const why = e.code === 'ECONNREFUSED' ? 'the connection was refused: is its web remote control switched on (Network settings)?'
        : e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'the name is not known on this network'
        : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' || e.code === 'ETIMEDOUT' ? 'the address cannot be reached from this computer: is it on the same network?'
        : e.message;
      fail(new UltimateError('unreachable', `No C64 Ultimate answers at ${shown}: ${why}`));
    });
    if (body) req.write(body);
    req.end();
  });
}

/** `drives/a:mount`, `configs/Drive A Settings/Drive Type`: every part of the path encoded by itself */
const routePath = (route: string): string => {
  const colon = route.lastIndexOf(':');
  const [path, cmd] = colon < 0 ? [route, ''] : [route.slice(0, colon), route.slice(colon)];
  return path.split('/').map(encodeURIComponent).join('/') + cmd;
};

/** A C64 Ultimate at an address. Every method is one call to the device (or a few), and throws an UltimateError in
 *  words when it did not go through. */
export class Ultimate {
  readonly base: string;
  /** the address as Mimir names it */
  readonly shown: string;
  private readonly password: string;
  private readonly timeout: number;

  constructor(at: UltimateAt) {
    const b = ultimateBase(at.host);
    if ('error' in b) throw new UltimateError('address', b.error);
    this.base = b.base;
    this.shown = b.shown;
    this.password = at.password ?? '';
    this.timeout = Math.max(500, at.timeout ?? 5000);
  }

  private async call(verb: 'GET' | 'PUT' | 'POST', route: string, query: Record<string, string | number | undefined> = {}, body: Uint8Array | null = null): Promise<Answer> {
    const qs = Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
    const path = `/v1/${routePath(route)}${qs ? `?${qs}` : ''}`;
    const headers: Record<string, string> = this.password ? { 'X-Password': this.password } : {};
    const a = await inTurn(this.base, () => send(this.base, this.shown, verb, path, headers, body, body ? this.timeout * 4 : this.timeout));
    if (a.status === 403) {
      throw new UltimateError('password', this.password
        ? `The C64 Ultimate at ${this.shown} does not take the network password set in Mimir (Settings → Toolchain → C64 Ultimate)`
        : `The C64 Ultimate at ${this.shown} has a network password: set it in Settings → Toolchain → C64 Ultimate`, 403);
    }
    const said = errorsOf(a);
    if (a.status >= 400 || said.length) {
      const what = said.length ? said.join('; ') : `HTTP ${a.status}`;
      throw new UltimateError(a.status === 404 && !said.length ? 'answer' : 'refused',
        a.status === 404 && !said.length
          ? `What answers at ${this.shown} has no ${route.replace(/\/.*:|.*:/, '') || route} in its API (HTTP 404): is it a C64 Ultimate with firmware 3.11 or later?`
          : `The C64 Ultimate at ${this.shown} said no: ${what}`, a.status);
    }
    return a;
  }

  private async json(verb: 'GET' | 'PUT' | 'POST', route: string, query?: Record<string, string | number | undefined>, body: Uint8Array | null = null): Promise<unknown> {
    const a = await this.call(verb, route, query, body);
    if (!a.body.length) return {};
    try { return JSON.parse(a.body.toString('utf8')) as unknown; } catch {
      throw new UltimateError('answer', `What answers at ${this.shown} is not a C64 Ultimate's API: its answer to ${route} is not JSON`);
    }
  }

  /** what the device is: asked with every connection, and what shows that the address is a C64 Ultimate's */
  async info(): Promise<UltimateInfo> {
    const version = await this.json('GET', 'version');
    const info = ultimateInfoOf(await this.json('GET', 'info'), version);
    if (!info) throw new UltimateError('answer', `What answers at ${this.shown} is not a C64 Ultimate's API: it does not say what product it is`);
    return info;
  }

  async drives(): Promise<UltimateDrive[]> { return ultimateDrivesOf(await this.json('GET', 'drives')); }

  /** reset (the C64's reset line), reboot (the device's cartridge set up anew, then a reset), pause and resume (the
   *  CPU held with DMA; timers go on), menu_button (the Ultimate's menu on the C64's screen, or away), poweroff (a
   *  device that is the whole C64 only; its answer may not come) */
  async machine(cmd: UltimateMachine): Promise<void> {
    try { await this.json('PUT', `machine:${cmd}`); } catch (e) {
      if (cmd === 'poweroff' && e instanceof UltimateError && (e.kind === 'timeout' || e.kind === 'unreachable' || e.kind === 'answer')) return;
      throw e;
    }
  }

  /** the C64 is reset, the PRG put in its memory through DMA and started with RUN */
  async runPrg(prg: Uint8Array): Promise<void> { await this.json('POST', 'runners:run_prg', {}, prg); }
  /** the same, not started: the C64 stands at READY with the program in memory */
  async loadPrg(prg: Uint8Array): Promise<void> { await this.json('POST', 'runners:load_prg', {}, prg); }
  /** the C64 is reset with the cartridge image in its port (the device's own setting of its cartridge is not changed) */
  async runCrt(crt: Uint8Array): Promise<void> { await this.json('POST', 'runners:run_crt', {}, crt); }
  /** a .sid file played by the device's SID player; `song` from 1, else the tune's own first song */
  async playSid(sid: Uint8Array, song?: number | null): Promise<void> { await this.json('POST', 'runners:sidplay', { songnr: song ?? undefined }, sid); }
  /** an Amiga module played by the device's player */
  async playMod(mod: Uint8Array): Promise<void> { await this.json('POST', 'runners:modplay', {}, mod); }

  /** a disk image put in drive `a` or `b`: a copy on the device, so the file on this computer is not written to */
  async mount(drive: string, image: Uint8Array, type: UltimateDiskType, mode: UltimateMountMode = 'readwrite'): Promise<void> {
    await this.json('POST', `drives/${drive}:mount`, { type, mode }, image);
  }
  /** the disk taken out of the drive */
  async eject(drive: string): Promise<void> { await this.json('PUT', `drives/${drive}:remove`); }
  /** `reset` the drive, switch it `on` (a drive that is on is reset) or `off` (not on the serial bus) */
  async drive(drive: string, cmd: 'reset' | 'on' | 'off'): Promise<void> { await this.json('PUT', `drives/${drive}:${cmd}`); }
  /** the drive made a 1541, 1571 or 1581 (with that drive's ROM) */
  async driveMode(drive: string, mode: '1541' | '1571' | '1581'): Promise<void> { await this.json('PUT', `drives/${drive}:set_mode`, { mode }); }

  /** `length` bytes of the C64's memory from `address`, read through DMA: what the bus shows there, so ROM and I/O
   *  where the program has them banked in. The read does not go past $FFFF */
  async readMem(address: number, length: number): Promise<Uint8Array> {
    const n = Math.max(1, Math.min(length, 0x10000 - (address & 0xffff)));
    const a = await this.call('GET', 'machine:readmem', { address: ultimateHex(address), length: n });
    if (a.body.length !== n) throw new UltimateError('answer', `The C64 Ultimate at ${this.shown} gave ${a.body.length} bytes of memory where ${n} were asked for at $${ultimateHex(address)}`);
    return new Uint8Array(a.body);
  }

  /** The C64's memory from `from` to `to` (both in it), read in parts with the registers a read would change left
   *  alone (ULTIMATE_NO_READ, given as 0). With `pause` the CPU is held while the parts are read, so that they are
   *  of one moment, and let go afterwards also when a part failed. */
  async readRange(from: number, to: number, pause = true): Promise<Uint8Array> {
    const lo = Math.max(0, Math.min(from, to)) & 0xffff, hi = Math.min(0xffff, Math.max(from, to));
    const out = new Uint8Array(hi - lo + 1);
    if (pause) await this.machine('pause');
    try {
      for (const p of ultimateReadParts(lo, hi)) out.set(await this.readMem(p.at, p.length), p.at - lo);
    } finally {
      if (pause) await this.machine('resume').catch(() => undefined);
    }
    return out;
  }

  /** bytes written to the C64's memory through DMA from `address`, in the memory map the program has: RAM, and the
   *  I/O registers where I/O is banked in ($00/$01, the processor's own port, cannot be written this way) */
  async writeMem(address: number, bytes: Uint8Array): Promise<void> {
    if (!bytes.length) return;
    if ((address & 0xffff) + bytes.length > 0x10000) throw new UltimateError('refused', `${bytes.length} bytes from $${ultimateHex(address)} go past $FFFF: nothing was written`);
    if (bytes.length <= 128) {
      await this.json('PUT', 'machine:writemem', { address: ultimateHex(address), data: Buffer.from(bytes).toString('hex').toUpperCase() });
    } else await this.json('POST', 'machine:writemem', { address: ultimateHex(address) }, bytes);
  }

  /** A text typed on the C64: its keys are put in the KERNAL's keyboard buffer ($0277, the count in $C6), ten at a
   *  time, the next ten when the C64 has taken the ones before (at most `wait` ms are waited for that: a program
   *  that does not read the keyboard through the KERNAL never takes them). Returns the number of keys typed. */
  async type(text: string, wait = 3000): Promise<number> {
    const { keys, not } = ultimateKeys(text);
    if (not != null) throw new UltimateError('refused', `"${not}" is not on the C64's keyboard: nothing was typed`);
    for (let i = 0; i < keys.length; i += KEY_BUFFER_SIZE) {
      const until = Date.now() + wait;
      while ((await this.readMem(KEY_COUNT, 1))[0] !== 0) {
        if (Date.now() > until) throw new UltimateError('refused', `The C64 does not take the keys typed (${i} of ${keys.length} went in): the program running does not read the keyboard through the KERNAL`);
        await new Promise((r) => setTimeout(r, 40));
      }
      const part = keys.slice(i, i + KEY_BUFFER_SIZE);
      await this.writeMem(KEY_BUFFER, Uint8Array.from(part));
      await this.writeMem(KEY_COUNT, Uint8Array.of(part.length));
    }
    return keys.length;
  }

  /** The C64 stands at READY: the KERNAL waits for a key with the cursor blinking ($CC is 0 and the cursor's
   *  countdown $CD is not: during the reset's RAM test both are 0, while BASIC prints its start-up lines $CC is
   *  not). Asked every 100 ms for at most `wait` ms; false when it never came there (a cartridge with a screen of
   *  its own, a program running). */
  async atReady(wait = 6000): Promise<boolean> {
    const until = Date.now() + wait;
    for (;;) {
      const [off, count] = await this.readMem(CURSOR_OFF, 2);
      if (off === 0 && count !== 0) return true;
      if (Date.now() >= until) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  /** Build & Run on the device (UltimateStart says the order). Returns what was done, a line for each step, for
   *  the build's log. A step that fails ends it with the device's words; what was done before it stays done. */
  async start(s: UltimateStart): Promise<string[]> {
    const did: string[] = [];
    const more = (s.more ?? []).filter((m) => m.bytes.length);
    if (s.disk) {
      const drive = s.disk.drive ?? 'a';
      await this.mount(drive, s.disk.bytes, s.disk.type);
      did.push(`${s.disk.name ?? 'the disk'} is in drive ${drive.toUpperCase()} (a copy on the device: this computer's file is not written to)`);
    }
    const typed = s.type ?? '';
    if (s.crt) {
      await this.runCrt(s.crt);
      did.push('the C64 is reset with the cartridge in its port');
    } else if (s.prg) {
      const load = s.prg[0] | (s.prg[1] << 8);
      if (s.run && !more.length && !typed) {
        await this.runPrg(s.prg);
        did.push(`the C64 is reset, the program put in memory at $${ultimateHex(load).toLowerCase()} and started with RUN`);
      } else {
        await this.loadPrg(s.prg);
        did.push(`the C64 is reset and the program put in memory at $${ultimateHex(load).toLowerCase()}`);
      }
    } else {
      await this.machine('reset');
      did.push('the C64 is reset');
    }
    if (!s.crt && (more.length || typed)) {
      const ready = await this.atReady();
      if (!ready) throw new UltimateError('refused', `${did.join('; ')}; but the C64 did not come to READY in 6 s (a cartridge with a start menu of its own in the device?), so ${typed ? `${typed.trim().replace(/\n/g, ', ')} was not typed` : 'the rest was not written'}`);
      for (const m of more) {
        await this.writeMem(m.address, m.bytes);
        did.push(`${m.bytes.length} bytes written at $${ultimateHex(m.address).toLowerCase()}`);
      }
      const keys = typed || (s.prg && s.run ? 'run\n' : '');
      if (keys) {
        await this.type(keys);
        did.push(`${keys.trim().replace(/\n/g, ', ').toUpperCase()} typed at READY`);
      }
    }
    return did;
  }

  /** the device's categories of settings (`Drive A Settings`, `Audio Mixer` …) */
  async configCategories(): Promise<string[]> {
    const j = (await this.json('GET', 'configs')) as { categories?: unknown };
    return Array.isArray(j.categories) ? j.categories.filter((c): c is string => typeof c === 'string') : [];
  }
  /** a category's settings with their values now */
  async config(category: string): Promise<Record<string, string | number>> {
    const j = (await this.json('GET', `configs/${category}`)) as Record<string, unknown>;
    const c = j[category] ?? Object.entries(j).find(([k]) => k !== 'errors')?.[1];
    const out: Record<string, string | number> = {};
    if (c && typeof c === 'object') for (const [k, v] of Object.entries(c as Record<string, unknown>)) if (typeof v === 'string' || typeof v === 'number') out[k] = v;
    return out;
  }
  /** a setting changed for now: it is the device's until it is switched off, not saved to its flash */
  async setConfig(category: string, item: string, value: string | number): Promise<void> {
    await this.json('PUT', `configs/${category}/${item}`, { value });
  }
}

function errorsOf(a: Answer): string[] {
  if (!a.body.length || a.body[0] !== 0x7b) return [];
  try {
    const j = JSON.parse(a.body.toString('utf8')) as { errors?: unknown };
    return Array.isArray(j.errors) ? j.errors.filter((e): e is string => typeof e === 'string' && e.trim() !== '') : [];
  } catch { return []; }
}

/** the broadcast addresses of this computer's networks: the datagram to 255.255.255.255 leaves through one network
 *  only where a computer has several */
function broadcasts(): string[] {
  const out = new Set<string>(['255.255.255.255']);
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list ?? []) {
      if (n.family !== 'IPv4' || n.internal) continue;
      const ip = n.address.split('.').map(Number), mask = n.netmask.split('.').map(Number);
      if (ip.length === 4 && mask.length === 4) out.add(ip.map((b, i) => (b | (~mask[i] & 0xff)) & 0xff).join('.'));
    }
  }
  return [...out];
}

/** The C64 Ultimates on the local network: a datagram `json` + a word of this search goes to UDP port 64 of every
 *  network this computer is on (and of `also`, addresses asked by themselves: a device in another network does not
 *  hear a broadcast), and each device answers with what it is (firmware 3.11 and later; the service can be switched
 *  off in the device's Network settings). Answers are waited for `wait` ms. A device on both cable and Wi-Fi
 *  answers twice: one row per unique id, else per address. `port` is for the tests. */
export function findUltimates(wait = 1500, also: string[] = [], port = 64): Promise<UltimateFound[]> {
  return new Promise<UltimateFound[]>((resolve) => {
    const found = new Map<string, UltimateFound>();
    const token = Math.random().toString(36).slice(2, 10);
    const sock = createSocket({ type: 'udp4', reuseAddr: true });
    let over = false;
    const end = () => { if (over) return; over = true; try { sock.close(); } catch { /* closed */ } resolve([...found.values()].sort((a, b) => a.address.localeCompare(b.address, undefined, { numeric: true }))); };
    sock.on('error', end);
    sock.on('message', (msg, from) => {
      const f = ultimateFoundOf(msg.toString('utf8'), from.address);
      if (!f || !msg.toString('utf8').includes(token)) return;
      const key = f.id ?? f.address;
      if (!found.has(key)) found.set(key, f);
    });
    sock.bind(0, () => {
      try { sock.setBroadcast(true); } catch { /* no broadcast: the addresses asked by themselves still go */ }
      const ask = Buffer.from(`json${token}`, 'ascii');
      for (const to of [...broadcasts(), ...also]) sock.send(ask, port, to, () => undefined);
      setTimeout(end, wait);
    });
  });
}
