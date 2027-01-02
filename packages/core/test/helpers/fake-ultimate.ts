/* A made C64 Ultimate for the tests (spec 13.2i): a web server on this computer that answers the routes of the
 * device's REST API as its documentation says (https://1541u-documentation.readthedocs.io, API calls), with a C64's
 * 64 KB of memory, two drives and a log of what was asked of it, and the UDP service that answers the search. It is
 * no emulation: a program sent to it is put in its memory and nothing runs. Also used by the desktop's e2e tests. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ULTIMATE_JOY_INPUTS, ULTIMATE_KEYS } from '../../src/ultimate-input';
import { createSocket, type Socket } from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { ULTIMATE_AUDIO_PORT, ULTIMATE_AUDIO_SAMPLES, ULTIMATE_VIDEO_PORT, ULTIMATE_VIDEO_WIDTH, ultimateAudioPacket, ultimateVideoPacket } from '../../src/ultimate-stream';

export interface FakeUltimateOptions {
  product?: string;
  firmware?: string;
  hostname?: string;
  /** a device that is the whole C64 (it has a core version, and can be powered off) */
  whole?: boolean;
  /** its network password: calls without it get 403 */
  password?: string;
  /** the answer of every call is held back this long (ms) */
  delay?: number;
  /** also answer the search, on a UDP port of its own (`udpPort`) */
  ident?: boolean;
  /** an NTSC machine: frames of 240 lines (PAL's are 272) */
  ntsc?: boolean;
}

export interface FakeCall { verb: string; route: string; query: Record<string, string>; body: Uint8Array }

export interface FakeUltimate {
  /** `127.0.0.1:port`: the address to give Mimir */
  address: string;
  port: number;
  udpPort: number;
  mem: Uint8Array;
  /** every call that got past the password, oldest first */
  calls: FakeCall[];
  /** the routes of the calls, as `PUT machine:reset` */
  routes(): string[];
  drives: Record<'a' | 'b', { enabled: boolean; bus: number; type: string; image: Uint8Array | null; name: string; mode: string }>;
  paused: boolean;
  /** what the last runner got: `run_prg`, `load_prg`, `run_crt`, `sidplay`, `modplay`, with the file */
  ran: { how: string; file: Uint8Array; song?: number } | null;
  /** how many times the C64 was reset (the runners reset it too) */
  resets: number;
  /** the menu is on the C64's screen */
  menu: boolean;
  off: boolean;
  /** called when a key count is written to $C6: the tests' C64 "takes" the keys (the count goes back to 0) and they
   *  are added to `typed`; set `takesKeys` false for a program that never reads the keyboard */
  typed: number[];
  takesKeys: boolean;
  /** a reset ends at READY (the cursor blinking); false: a cartridge's own screen, the cursor never comes */
  comesToReady: boolean;
  config: Record<string, Record<string, string | number>>;
  /** its settings as they were saved last (configs:save_to_flash); null: not since it was turned on */
  flash: Record<string, Record<string, string | number>> | null;
  /** where each data stream is sent (`ip` or `ip:port`, as it was asked for); null: not started. A started video
   *  stream sends a frame every 20 ms: the border in $D020's colour around a screen (320 × 200 from pixel 32, line 36)
   *  in $D021's; the audio stream a 440 Hz tone */
  streams: { video: string | null; audio: string | null };
  /** frames sent since the video stream was last started */
  framesSent: number;
  /** the streams are started and nothing is sent: what a firewall between the device and the computer looks like */
  silent: boolean;
  /** reached over Wi-Fi with no cable in its Ethernet port: a stream's start is answered as a real device does */
  noCable: boolean;
  /** the keys of the C64's keyboard and each port's joystick switches held down now (machine:input), by name */
  held: { keys: string[]; joy: [string[], string[]] };
  /** what was tapped through machine:input, oldest first: `restore`, `joy2:fire` */
  taps: string[];
  /** a firmware from before machine:input: the call is no route of its API */
  noInput: boolean;
  /** the most bytes one read of memory gives (0: as many as asked); a longer one is refused */
  readMost: number;
  /** the device's own files, for a disk image mounted by its path (drives/a:mount?image=…): the bytes of the file at
   *  a path, null when there is none. A test gives the made FTP server's files (fake-ftp.ts) */
  fileAt: ((path: string) => Uint8Array | null) | null;
  close(): Promise<void>;
}

const json = (res: ServerResponse, status: number, body: object) => {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
};
const ok = (res: ServerResponse, more: object = {}) => json(res, 200, { ...more, errors: [] });
const no = (res: ServerResponse, status: number, ...errors: string[]) => json(res, status, { errors });

export async function fakeUltimate(o: FakeUltimateOptions = {}): Promise<FakeUltimate> {
  const product = o.product ?? 'Ultimate 64 Elite', firmware = o.firmware ?? '3.14d', hostname = o.hostname ?? 'fake-u64';
  const u: FakeUltimate = {
    address: '', port: 0, udpPort: 0, mem: new Uint8Array(0x10000), calls: [], routes: () => u.calls.map((c) => `${c.verb} ${c.route}`),
    drives: {
      a: { enabled: true, bus: 8, type: '1541', image: null, name: '', mode: '' },
      b: { enabled: false, bus: 9, type: '1581', image: null, name: '', mode: '' },
    },
    paused: false, ran: null, resets: 0, menu: false, off: false, typed: [], takesKeys: true, comesToReady: true,
    streams: { video: null, audio: null }, framesSent: 0, silent: false, noCable: false, held: { keys: [], joy: [[], []] }, taps: [], noInput: false, readMost: 0, fileAt: null,
    config: { 'Drive A Settings': { Drive: 'Enabled', 'Drive Type': '1541', 'Drive Bus ID': 8 }, 'Audio Mixer': { 'Vol UltiSid 1': '0 dB' } }, flash: null,
    close: async () => undefined,
  };

  /** the C64 after a reset: the keyboard buffer empty, and at READY the cursor on with its countdown going */
  const reset = () => { u.held = { keys: [], joy: [[], []] }; u.resets++; u.paused = false; u.mem[0xc6] = 0; u.mem[0xcc] = u.comesToReady ? 0 : 0x0c; u.mem[0xcd] = u.comesToReady ? 0x0c : 0; };

  const handle = (req: IncomingMessage, res: ServerResponse, body: Uint8Array) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const query = Object.fromEntries(url.searchParams.entries());
    const m = /^\/v1\/(.*)$/.exec(decodeURIComponent(url.pathname));
    if (!m) { res.writeHead(404); res.end('Not found'); return; }
    if (o.password && req.headers['x-password'] !== o.password) return no(res, 403, 'Forbidden');
    const route = m[1], verb = req.method ?? 'GET';
    u.calls.push({ verb, route, query, body });
    const is = (v: string, r: string) => verb === v && route === r;

    if (is('GET', 'version')) return ok(res, { version: '0.1' });
    if (is('GET', 'info')) return ok(res, { product, firmware_version: firmware, fpga_version: '122', ...(o.whole === false ? {} : { core_version: '1.49' }), hostname, unique_id: 'C89085' });

    const runner = /^runners:(run_prg|load_prg|run_crt|sidplay|modplay)$/.exec(route);
    if (runner) {
      if (verb !== 'POST' || !body.length) return no(res, 400, 'No file attached');
      reset();
      if (runner[1] === 'run_prg' || runner[1] === 'load_prg') {
        if (body.length < 3) return no(res, 400, 'File too short');
        u.mem.set(body.subarray(2, 2 + Math.min(body.length - 2, 0x10000 - (body[0] | (body[1] << 8)))), body[0] | (body[1] << 8));
      }
      u.ran = { how: runner[1], file: body, ...(query.songnr ? { song: +query.songnr } : {}) };
      return ok(res);
    }

    const machine = /^machine:(\w+)$/.exec(route);
    if (machine) {
      const cmd = machine[1];
      if (verb === 'PUT' && cmd === 'reset') { reset(); return ok(res); }
      if (verb === 'PUT' && cmd === 'reboot') { reset(); return ok(res); }
      if (verb === 'PUT' && cmd === 'pause') { u.paused = true; return ok(res); }
      if (verb === 'PUT' && cmd === 'resume') { u.paused = false; return ok(res); }
      if (verb === 'PUT' && cmd === 'menu_button') { u.menu = !u.menu; return ok(res); }
      if (verb === 'PUT' && cmd === 'poweroff') { if (o.whole === false) return no(res, 404, 'Not available on this product'); u.off = true; return ok(res); }
      if (verb === 'GET' && cmd === 'readmem') {
        const at = parseInt(query.address ?? '', 16), n = query.length ? +query.length : 256;
        if (!Number.isFinite(at) || at < 0 || at > 0xffff) return no(res, 400, 'Invalid address');
        if (!(n >= 1) || at + n > 0x10000) return no(res, 400, 'Memory read may not exceed $FFFF');
        if (u.readMost && n > u.readMost) return no(res, 400, 'Length too large');
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': n });
        res.end(Buffer.from(u.mem.subarray(at, at + n)));
        return;
      }
      if (cmd === 'writemem' && (verb === 'PUT' || verb === 'POST')) {
        const at = parseInt(query.address ?? '', 16);
        if (!Number.isFinite(at) || at < 0 || at > 0xffff) return no(res, 400, 'Invalid address');
        const data = verb === 'PUT' ? Uint8Array.from(Buffer.from(query.data ?? '', 'hex')) : body;
        if (verb === 'PUT' && (data.length > 128 || data.length * 2 !== (query.data ?? '').length)) return no(res, 400, 'Maximum length of 128 bytes exceeded. Consider using POST method with attachment.');
        if (!data.length || at + data.length > 0x10000) return no(res, 400, 'Memory write exceeds location $FFFF');
        u.mem.set(data, at);
        if (at <= 0xc6 && at + data.length > 0xc6 && u.takesKeys && u.mem[0xc6]) {
          for (let i = 0; i < u.mem[0xc6]; i++) u.typed.push(u.mem[0x277 + i]);
          u.mem[0xc6] = 0;
        }
        return ok(res, { address: (query.address ?? '').toUpperCase() });
      }
    }

    if (is('GET', 'drives')) {
      const d = (k: 'a' | 'b') => ({ enabled: u.drives[k].enabled, bus_id: u.drives[k].bus, type: u.drives[k].type, rom: `${u.drives[k].type}.rom`, image_file: u.drives[k].name, image_path: u.drives[k].image ? '/Temp' : '' });
      return ok(res, { drives: [{ a: d('a') }, { b: d('b') }, { softiec: { enabled: false, bus_id: 11, type: 'DOS emulation', last_error: '73,U64IEC ULTIMATE DOS V1.1,00,00', partitions: [{ id: 0, path: '/Temp/' }] } }] });
    }
    const drive = /^drives\/(\w+):(\w+)$/.exec(route);
    if (drive) {
      const d = drive[1] === 'a' || drive[1] === 'b' ? u.drives[drive[1]] : null;
      if (!d) return no(res, 404, `Drive '${drive[1]}' not found`);
      const cmd = drive[2];
      if (cmd === 'mount' && verb === 'POST') {
        if (!body.length) return no(res, 400, 'No file attached');
        if (!/^(d64|g64|d71|g71|d81)$/.test(query.type ?? '')) return no(res, 400, 'Invalid image type');
        if (query.mode && !/^(readwrite|readonly|unlinked)$/.test(query.mode)) return no(res, 400, 'Invalid mode');
        d.image = body; d.name = `temp${u.calls.length}.${query.type}`; d.mode = query.mode ?? 'readwrite';
        return ok(res);
      }
      if (cmd === 'mount' && verb === 'PUT') {
        if (!query.image) return no(res, 400, 'No image given');
        const file = u.fileAt?.(query.image) ?? null;
        if (!file) return no(res, 404, `File '${query.image}' not found`);
        d.image = file; d.name = query.image; d.mode = query.mode ?? 'readwrite';
        return ok(res);
      }
      if (verb === 'PUT' && cmd === 'remove') { d.image = null; d.name = ''; return ok(res); }
      if (verb === 'PUT' && cmd === 'reset') return ok(res);
      if (verb === 'PUT' && cmd === 'on') { d.enabled = true; return ok(res); }
      if (verb === 'PUT' && cmd === 'off') { d.enabled = false; return ok(res); }
      if (verb === 'PUT' && cmd === 'set_mode') {
        if (!/^(1541|1571|1581)$/.test(query.mode ?? '')) return no(res, 400, 'Invalid drive mode');
        d.type = query.mode; return ok(res);
      }
    }

    const stream = /^streams\/(\w+):(start|stop)$/.exec(route);
    if (stream && verb === 'PUT') {
      if (o.whole === false) return no(res, 404, 'Not available on this product');
      const name = stream[1];
      if (name !== 'video' && name !== 'audio') return no(res, name === 'debug' ? 501 : 404, `Stream '${name}' not available`);
      if (stream[2] === 'stop') { u.streams[name] = null; return ok(res); }
      if (u.noCable) return no(res, 500, 'No Operational Network Interface');
      if (!/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(query.ip ?? '')) return no(res, 400, 'Invalid IP address');
      if (name === 'video') u.framesSent = 0;
      u.streams[name] = query.ip;
      return ok(res);
    }

    if (is('GET', 'configs')) return ok(res, { categories: Object.keys(u.config) });
    if (is('PUT', 'configs:save_to_flash')) { u.flash = structuredClone(u.config); return ok(res); }
    const cfg = /^configs\/([^/]+)(?:\/(.+))?$/.exec(route);
    if (cfg) {
      const cat = u.config[cfg[1]];
      if (!cat) return no(res, 404, `Category '${cfg[1]}' not found`);
      if (verb === 'GET' && !cfg[2]) return ok(res, { [cfg[1]]: cat });
      if (verb === 'PUT' && cfg[2]) {
        if (!(cfg[2] in cat)) return no(res, 404, `Item '${cfg[2]}' not found`);
        if (query.value == null) return no(res, 400, 'Missing value');
        cat[cfg[2]] = typeof cat[cfg[2]] === 'number' ? +query.value : query.value;
        return ok(res);
      }
    }
    if (route === 'machine:input' && !u.noInput && (verb === 'POST' || verb === 'GET')) {
      // (as the firmware's route_input.cc: all the events or none)
      if (o.whole === false) return no(res, 501, 'Keyboard and joystick injection require Ultimate 64-class hardware.');
      const state = () => ({ keyboard: { inputs: u.held.keys }, joysticks: [{ port: 1, inputs: u.held.joy[0] }, { port: 2, inputs: u.held.joy[1] }], mouse: { attached: false, inputs: [], pending: 0 } });
      if (verb === 'GET') return json(res, 200, state());
      if (String(req.headers['content-type'] ?? '').toLowerCase() !== 'application/json') return no(res, 400, "Content type should be 'application/json'");
      let events: unknown;
      try { events = (JSON.parse(Buffer.from(body).toString('utf8')) as { events?: unknown }).events; } catch { return no(res, 400, 'Invalid JSON'); }
      if (!Array.isArray(events) || events.length < 1 || events.length > 64) return no(res, 400, '`events` must be an array of 1 to 64 events.');
      const keys = new Set(u.held.keys), joy = [new Set(u.held.joy[0]), new Set(u.held.joy[1])], taps: string[] = [];
      for (const [i, e] of (events as Record<string, unknown>[]).entries()) {
        const bad = (why: string) => no(res, 400, `events[${i}]: ${why}`);
        if (e.kind === 'release_all') { keys.clear(); joy[0].clear(); joy[1].clear(); continue; }
        if (e.kind !== 'keyboard' && e.kind !== 'joystick') return bad('`kind` must be one of `keyboard`, `joystick`, `mouse`, or `release_all`.');
        const inputs = e.inputs as unknown, t = e.transition;
        if (t !== 'press' && t !== 'release' && t !== 'tap') return bad('`transition` must be one of `press`, `release`, or `tap`.');
        const most = e.kind === 'keyboard' ? 8 : 7, known = e.kind === 'keyboard' ? ULTIMATE_KEYS : ULTIMATE_JOY_INPUTS;
        if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > most) return bad(`\`inputs\` must hold 1 to ${most} names.`);
        for (const n of inputs as unknown[]) if (typeof n !== 'string' || !known.includes(n)) return bad(`\`${String(n)}\` is not a valid ${e.kind} input.`);
        if (e.kind === 'keyboard' && (inputs as string[]).includes('restore') && t !== 'tap') return bad('`restore` is only valid with transition `tap`.');
        if (e.kind === 'joystick' && e.port !== 1 && e.port !== 2) return bad('`port` must be 1 or 2.');
        const set = e.kind === 'keyboard' ? keys : joy[(e.port as number) - 1];
        for (const n of inputs as string[]) {
          if (t === 'press') set.add(n); else if (t === 'release') set.delete(n); else taps.push(e.kind === 'keyboard' ? n : `joy${e.port as number}:${n}`);
        }
      }
      u.held = { keys: [...keys], joy: [[...joy[0]], [...joy[1]]] };
      u.taps.push(...taps);
      return json(res, 200, state());
    }
    return no(res, 404, `Unknown route or command: ${verb} ${route}`);
  };

  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const body = new Uint8Array(Buffer.concat(parts));
      if (o.delay) setTimeout(() => handle(req, res, body), o.delay); else handle(req, res, body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  u.port = (server.address() as AddressInfo).port;
  u.address = `127.0.0.1:${u.port}`;

  let udp: Socket | null = null;
  if (o.ident) {
    udp = createSocket('udp4');
    udp.on('message', (msg, from) => {
      const text = msg.toString('ascii');
      const answer = text.startsWith('json')
        ? JSON.stringify({ product, firmware_version: firmware, fpga_version: '122', hostname, menu_header: `*** ${product} ***`, your_string: text.slice(4, 36), unique_id: 'C89085', ...(o.password ? { password_protected: true } : {}) })
        : `${text},${hostname},*** ${product} ***`;
      udp!.send(answer, from.port, from.address);
    });
    await new Promise<void>((r) => udp!.bind(0, '127.0.0.1', r));
    u.udpPort = udp.address().port;
  }

  // the data streams: every 20 ms a frame of the picture and 20 ms of sound, to where each was asked for
  const out = createSocket('udp4');
  out.on('error', () => undefined);
  const lines = o.ntsc ? 240 : 272;
  let vseq = 0, aseq = 0, frame = 0, phase = 0;
  const where = (to: string, own: number): [number, string] => { const [ip, port] = to.split(':'); return [port ? +port : own, ip]; };
  const tick = setInterval(() => {
    if (u.off || u.silent) return;
    if (u.streams.video) {
      const [port, ip] = where(u.streams.video, ULTIMATE_VIDEO_PORT);
      const border = u.mem[0xd020] & 15, back = u.mem[0xd021] & 15;
      const edge = new Uint8Array(ULTIMATE_VIDEO_WIDTH).fill(border), mid = edge.slice();
      mid.fill(back, 32, 352);
      for (let l = 0; l < lines; l += 4) {
        const rows = [0, 1, 2, 3].map((i) => (l + i >= 36 && l + i < 236 ? mid : edge));
        out.send(ultimateVideoPacket(vseq++ & 0xffff, frame & 0xffff, l, l + 4 >= lines, rows), port, ip);
      }
      frame++;
      u.framesSent++;
    }
    if (u.streams.audio) {
      const [port, ip] = where(u.streams.audio, ULTIMATE_AUDIO_PORT);
      for (let k = 0; k < 5; k++) {
        const s16 = new Int16Array(ULTIMATE_AUDIO_SAMPLES * 2);
        for (let i = 0; i < ULTIMATE_AUDIO_SAMPLES; i++) { const v = Math.round(Math.sin(phase) * 8000); phase += (2 * Math.PI * 440) / 47983; s16[i * 2] = v; s16[i * 2 + 1] = v; }
        out.send(ultimateAudioPacket(aseq++ & 0xffff, s16), port, ip);
      }
    }
  }, 20);

  u.close = () => new Promise<void>((r) => { clearInterval(tick); try { out.close(); } catch { /* closed */ } udp?.close(); server.closeAllConnections?.(); server.close(() => r()); });
  return u;
}
