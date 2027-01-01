/* A made FTP server for the tests (spec 13.5u): it answers as the C64 Ultimate's own does (the firmware's
 * software/network/ftpd.cc: its commands, its answers word for word, its LIST and MLSD lines, passive mode only
 * here), with files kept in memory and a log of what was asked. Also used by the desktop's e2e tests. */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

export interface FakeFtpOptions {
  /** the device's network password: another one is answered 530 */
  password?: string;
  /** a firmware from before MLSD: FEAT and MLSD are no commands, a folder is listed with LIST */
  noMlsd?: boolean;
  /** how many sessions it takes at once (the device: 4) */
  sessions?: number;
  /** a fixed port to listen on (0: any free one) */
  port?: number;
  /** the year its clock has (not said: the computer's): a file of that year is listed with its time, another with
   *  its year */
  year?: number;
}

export interface FakeFtp {
  port: number;
  /** the files by their path (`/Usb0/games/a.d64`), and the folders (`/Usb0/games`); the root is always there */
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
  /** when a file was changed (ms), for the listing; one not in it: the start of 2026 */
  times: Map<string, number>;
  /** every command that came, oldest first (`RETR /Usb0/a.prg`; a password as `PASS ***`) */
  log: string[];
  /** sessions open now */
  open: number;
  /** every session is closed, as after the device's five minutes of silence */
  drop(): void;
  /** the file at a path, whatever its letters' case; null: none */
  fileAt(path: string): Uint8Array | null;
  close(): Promise<void>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');

export async function fakeFtp(o: FakeFtpOptions = {}): Promise<FakeFtp> {
  const year = o.year ?? new Date().getFullYear();
  const sockets = new Set<Socket>(), listeners = new Set<Server>();
  const f: FakeFtp = {
    port: 0, files: new Map(), dirs: new Set(['/Flash', '/Temp', '/Usb0']), times: new Map(), log: [], open: 0,
    drop: () => { for (const s of sockets) s.destroy(); },
    fileAt: (path) => { const k = keyOf(path, f.files.keys()); return k ? f.files.get(k) ?? null : null; },
    close: async () => undefined,
  };
  /** the path as it is kept: the one that differs in its letters' case only (the device's FAT) */
  function keyOf(path: string, keys: Iterable<string>): string | null {
    const low = path.toLowerCase();
    for (const k of keys) if (k.toLowerCase() === low) return k;
    return null;
  }
  const isDir = (p: string) => p === '/' || keyOf(p, f.dirs) != null;
  const norm = (cwd: string, arg: string): string => {
    const parts: string[] = [];
    for (const part of (arg.startsWith('/') ? arg : `${cwd}/${arg}`).split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop(); else parts.push(part);
    }
    return `/${parts.join('/')}`;
  };
  const parent = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/';
  const children = (dir: string): { name: string; dir: boolean; size: number; when: Date }[] => {
    const out: { name: string; dir: boolean; size: number; when: Date }[] = [], base = dir === '/' ? '/' : `${keyOf(dir, f.dirs) ?? dir}/`;
    const under = (p: string) => p.toLowerCase().startsWith(base.toLowerCase()) && !p.slice(base.length).includes('/') && p.length > base.length;
    const when = (p: string) => new Date(f.times.get(p) ?? new Date(2026, 0, 1, 12, 0, 0).getTime());
    for (const d of f.dirs) if (under(d)) out.push({ name: d.slice(base.length), dir: true, size: 0, when: when(d) });
    for (const [p, b] of f.files) if (under(p)) out.push({ name: p.slice(base.length), dir: false, size: b.length, when: when(p) });
    return out;
  };

  const server = createServer((sock) => {
    if (f.open >= (o.sessions ?? 4)) { sock.on('error', () => undefined); sock.end('421 Too many FTP connections, try again later.\r\n', () => sock.destroy()); return; }
    f.open++; sockets.add(sock);
    let cwd = '/', logged = false, renameFrom: string | null = null, buffer = '';
    let pasv: Server | null = null, data: Promise<Socket> | null = null;
    const say = (line: string) => { if (!sock.destroyed) sock.write(`${line}\r\n`, 'latin1'); };
    sock.on('error', () => undefined);
    sock.on('close', () => { f.open--; sockets.delete(sock); if (pasv) { pasv.close(); listeners.delete(pasv); } });
    const addr = sock.localAddress?.replace(/^::ffff:/, '') ?? '127.0.0.1';
    say(`220 Ultimate 64 Elite FTP: IP = ${addr}. Hello ${sock.remoteAddress?.replace(/^::ffff:/, '')}:${sock.remotePort}`);

    /** the data connection PASV made ready, taken (5 s at most, as the device waits) */
    const taken = async (): Promise<Socket | null> => {
      const d = data;
      data = null;
      if (!d) return null;
      return Promise.race([d, new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
    };

    const run = async (line: string): Promise<void> => {
      const m = /^([A-Za-z]{1,4})[A-Za-z]*(?: ?(.*))?$/.exec(line);
      if (!m) return;
      const cmd = m[1].toUpperCase(), arg = m[2] ?? '';
      f.log.push(cmd === 'PASS' ? 'PASS ***' : arg ? `${cmd} ${arg}` : cmd);
      if (cmd === 'USER') return say('331 User name okay, need password.');
      if (cmd === 'PASS') {
        if (!o.password || arg === o.password) { logged = true; return say('230 User logged in, proceed.'); }
        await new Promise((r) => setTimeout(r, 30));
        return say('530 Not logged in.');
      }
      if (cmd === 'QUIT') { say('221 Goodbye.'); sock.end(); return; }
      if (!logged) return say('530 Not logged in.');
      switch (cmd) {
        case 'NOOP': case 'TYPE': return say('200 Command okay.');
        case 'SYST': return say('214 UNIX system type.');
        case 'FEAT': return o.noMlsd ? say('502 Command not implemented.') : say('211-Features:\r\n MLST size*;type*;modify*\r\n MLSD\r\n211 End');
        case 'PWD': case 'XPWD': return say(`257 "${cwd}" is current directory.`);
        case 'CWD': { const p = norm(cwd, arg); if (!isDir(p)) return say('550 Requested action not taken.'); cwd = p === '/' ? '/' : keyOf(p, f.dirs)!; return say('250 Requested file action okay, completed.'); }
        case 'CDUP': cwd = parent(cwd); return say('250 Requested file action okay, completed.');
        case 'PASV': {
          if (pasv) { pasv.close(); listeners.delete(pasv); }
          const srv = createServer();
          pasv = srv; listeners.add(srv);
          data = new Promise<Socket>((resolve) => srv.once('connection', (s) => { s.on('error', () => undefined); resolve(s); }));
          await new Promise<void>((r) => srv.listen(0, addr, r));
          const port = (srv.address() as AddressInfo).port;
          return say(`227 Entering Passive Mode (${addr.split('.').join(',')},${port >> 8},${port & 255}).`);
        }
        case 'LIST': case 'NLST': case 'MLSD': {
          if (cmd === 'MLSD' && o.noMlsd) return say('502 Command not implemented.');
          // (options are skipped up to the first space, which stays, as the device does)
          let a = arg;
          while (a.startsWith('-')) { const sp = a.indexOf(' '); a = sp < 0 ? '' : a.slice(sp); }
          const dir = norm(cwd, a.trim() ? a.replace(/^ /, '') : '.');
          if (!isDir(dir)) return say('451 Requested action aborted: local error in processing.');
          if (!data) return say("425 Can't open data connection, use PORT or PASV first.");
          say('150 File status okay; about to open data connection.');
          const d = await taken();
          if (!d) return say("425 Can't open data connection, use PORT or PASV first.");
          const lines = children(dir).map((e) => {
            const w = e.when;
            if (cmd === 'NLST') return e.name;
            if (cmd === 'MLSD') return `type=${e.dir ? 'dir' : 'file'};size=${e.size};modify=${w.getFullYear()}${p2(w.getMonth() + 1)}${p2(w.getDate())}${p2(w.getHours())}${p2(w.getMinutes())}${p2(w.getSeconds())}; ${e.name}`;
            const when = w.getFullYear() === year ? `${p2(w.getHours())}:${p2(w.getMinutes())}` : String(w.getFullYear()).padStart(5);
            return `${e.dir ? 'd' : '-'}rw-rw-rw-   1 user     ftp  ${String(e.size).padStart(11)} ${MONTHS[w.getMonth()]} ${p2(w.getDate())} ${when} ${e.name}`;
          });
          d.end(lines.map((l) => `${l}\r\n`).join(''), 'latin1', () => say('226 Closing data connection.'));
          return;
        }
        case 'RETR': {
          const p = keyOf(norm(cwd, arg), f.files.keys());
          if (!p) return say('550 Requested action not taken.');
          if (!data) return say("425 Can't open data connection, use PORT or PASV first.");
          const bytes = f.files.get(p)!;
          say(`150 Opening BINARY mode data connection for ${arg} (${bytes.length} bytes).`);
          const d = await taken();
          if (!d) return say("425 Can't open data connection, use PORT or PASV first.");
          d.end(Buffer.from(bytes), () => say('226 Closing data connection.'));
          return;
        }
        case 'STOR': {
          const p = norm(cwd, arg);
          if (!data) return say("425 Can't open data connection, use PORT or PASV first.");
          say(`150 Opening BINARY mode data connection for ${arg}.`);
          const d = await taken();
          if (!d) return say("425 Can't open data connection, use PORT or PASV first.");
          const parts: Buffer[] = [];
          d.on('data', (c: Buffer) => parts.push(c));
          await new Promise<void>((r) => { d.on('end', () => r()); d.on('close', () => r()); });
          // (the file is made when the first bytes come: no bytes, no file; a folder that is not there, or one of the name: 452)
          if (parts.length) {
            if (!isDir(parent(p)) || isDir(p)) return say('452 Requested action not taken.');
            const old = keyOf(p, f.files.keys());
            if (old) f.files.delete(old);
            f.files.set(p, new Uint8Array(Buffer.concat(parts)));
            f.times.set(p, Date.now());
          }
          return say('226 Closing data connection.');
        }
        case 'SIZE': { const p = keyOf(norm(cwd, arg), f.files.keys()); return p ? say(`213 ${f.files.get(p)!.length}`) : say('550 Requested action not taken.'); }
        case 'DELE': { const p = keyOf(norm(cwd, arg), f.files.keys()); if (!p) return say('550 Requested action not taken.'); f.files.delete(p); return say('250 Requested file action okay, completed.'); }
        case 'RMD': case 'XRMD': {
          const p = keyOf(norm(cwd, arg), f.dirs);
          if (!p || children(p).length) return say('550 Requested action not taken.');
          f.dirs.delete(p);
          return say('250 Requested file action okay, completed.');
        }
        case 'MKD': case 'XMKD': {
          if (!arg) return say('501 Syntax error in parameters or arguments.');
          const p = norm(cwd, arg);
          if (isDir(p) || keyOf(p, f.files.keys()) || !isDir(parent(p))) return say('553 Requested action not taken.');
          f.dirs.add(p);
          return say(`257 "${cwd}/${arg}" created.`);
        }
        case 'RNFR': if (!arg) return say('501 Syntax error in parameters or arguments.'); renameFrom = norm(cwd, arg); return say('350 Requested file action pending further information.');
        case 'RNTO': {
          if (!renameFrom) return say('503 Bad sequence of commands.');
          const from = renameFrom, to = norm(cwd, arg);
          renameFrom = null;
          const file = keyOf(from, f.files.keys()), dir = keyOf(from, f.dirs);
          const there = keyOf(to, f.files.keys()) ?? keyOf(to, f.dirs);
          if ((!file && !dir) || !isDir(parent(to)) || (there && there.toLowerCase() !== from.toLowerCase())) return say('450 Requested file action not taken.');
          if (file) { const b = f.files.get(file)!; f.files.delete(file); f.files.set(to, b); }
          if (dir) {
            f.dirs.delete(dir); f.dirs.add(to);
            for (const d of [...f.dirs]) if (d.toLowerCase().startsWith(`${dir.toLowerCase()}/`)) { f.dirs.delete(d); f.dirs.add(to + d.slice(dir.length)); }
            for (const [p, b] of [...f.files]) if (p.toLowerCase().startsWith(`${dir.toLowerCase()}/`)) { f.files.delete(p); f.files.set(to + p.slice(dir.length), b); }
          }
          return say('250 Requested file action okay, completed.');
        }
        default: return say('502 Command not implemented.');
      }
    };

    let chain: Promise<void> = Promise.resolve();
    sock.on('data', (d: Buffer) => {
      buffer += d.toString('latin1');
      for (;;) {
        const nl = buffer.search(/[\r\n]/);
        if (nl < 0) break;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line) chain = chain.then(() => run(line)).catch(() => undefined);
      }
    });
  });
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', r));
  f.port = (server.address() as AddressInfo).port;
  f.close = () => new Promise<void>((r) => {
    for (const s of sockets) s.destroy();
    for (const l of listeners) l.close();
    server.close(() => r());
  });
  return f;
}
