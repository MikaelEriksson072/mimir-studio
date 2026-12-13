/* Node-only: an FTP client for a C64 Ultimate's file system (spec 13.5u). The device has an FTP server (port 21) with
 * what is on its USB sticks, its SD card and its flash: folders listed, files fetched and sent, removed, renamed,
 * folders made. Written against the firmware's own server (software/network/ftpd.cc of GideonZ/1541ultimate), whose
 * ways are these:
 *   - any user name is taken; the password is the device's network password (none set: any password is taken), and a
 *     wrong one is answered `530` after a second
 *   - passive mode only here (PASV: the device listens on a port of 51000-60999; it has no EPSV), the data
 *     connection made to the address the control connection has, whatever address the answer names
 *   - MLSD where FEAT lists it (type, size and the time a file was changed, exactly), else LIST as `ls -l` writes it
 *   - four sessions at most (`421`), and one that says nothing for five minutes is closed without a word: a client
 *     that finds its connection gone is made anew by whoever uses it
 *   - an upload's file is made when its first bytes come, so a file of no bytes cannot be sent
 * One command at a time (the commands of a client wait for each other). Names are sent and read as Latin-1 bytes.
 * Every method throws an FtpError in words when it did not go through. */
import { connect, type Socket } from 'node:net';

/** why it did not go through: nothing answers; it answered too late; the password; the server said no; what came
 *  is not FTP; the session limit */
export type FtpFail = 'unreachable' | 'timeout' | 'password' | 'refused' | 'answer' | 'busy';
export class FtpError extends Error {
  constructor(public kind: FtpFail, message: string, public code?: number) { super(message); this.name = 'FtpError'; }
}

export interface FtpEntry {
  name: string;
  dir: boolean;
  /** a file's bytes */
  size: number;
  /** when it was changed, as the device's clock had it (ms since 1970, taken as this computer's local time); null: not said */
  modified: number | null;
}

export interface FtpAt {
  host: string;
  port?: number;
  user?: string;
  password?: string | null;
  /** how long an answer is waited for (ms): 8000; a transfer may stand still twice as long */
  timeout?: number;
  /** what the server is called in what is said: `The C64 Ultimate at 192.168.1.64` */
  shown?: string;
}

interface Reply { code: number; text: string; lines: string[] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A line of MLSD: `type=file;size=174848;modify=20261213101500; GAME.D64`. null: this and the parent folder. */
export function ftpMlsdEntry(line: string): FtpEntry | null {
  const sp = line.indexOf(' ');
  if (sp < 0) return null;
  const facts = new Map<string, string>();
  for (const f of line.slice(0, sp).split(';')) { const eq = f.indexOf('='); if (eq > 0) facts.set(f.slice(0, eq).toLowerCase(), f.slice(eq + 1)); }
  const name = line.slice(sp + 1), type = (facts.get('type') ?? 'file').toLowerCase();
  if (!name || name === '.' || name === '..' || type === 'cdir' || type === 'pdir') return null;
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(facts.get('modify') ?? '');
  const modified = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
  return { name, dir: type === 'dir', size: Number.parseInt(facts.get('size') ?? '0', 10) || 0, modified: modified != null && Number.isFinite(modified) ? modified : null };
}

/** A line of LIST as `ls -l` writes it: `-rw-rw-rw-   1 user     ftp       174848 Dec 13 10:15 GAME.D64` (a year
 *  in the time's place for a file of another year). `year`: the year a line with a time is of. null: no such line. */
export function ftpListEntry(line: string, year = new Date().getFullYear()): FtpEntry | null {
  const m = /^([a-z-])[a-z-]{9}\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,2}):(\d\d)\s(.+)$/.exec(line)
    ?? /^([a-z-])[a-z-]{9}\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})()\s(.+)$/.exec(line);
  if (!m) return null;
  const name = m[1] === 'l' ? m[7].replace(/ -> .*$/, '') : m[7];
  if (name === '.' || name === '..') return null;
  const month = MONTHS.indexOf(m[3].toLowerCase());
  const when = month < 0 ? null : m[6] === '' ? new Date(+m[5], month, +m[4]).getTime() : new Date(year, month, +m[4], +m[5], +m[6]).getTime();
  return { name, dir: m[1] === 'd', size: Number.parseInt(m[2], 10) || 0, modified: when != null && Number.isFinite(when) ? when : null };
}

/** a path's parts put together: `/Usb0/games` + `a.d64` */
export const ftpJoin = (dir: string, name: string): string => `${dir.replace(/\/+$/, '')}/${name}`;

const latin1 = (s: string): string => [...s].map(c => (c.charCodeAt(0) < 256 && c >= ' ' ? c : '_')).join('');

export class FtpClient {
  /** what the server is called in what is said */
  readonly shown: string;
  /** the server's greeting (`220 …`), what FEAT listed, and whether MLSD is among it */
  greeting = '';
  private mlsd = false;
  private sock: Socket | null = null;
  private buffer = '';
  private replies: Reply[] = [];
  private waiting: ((r: Reply | FtpError) => void) | null = null;
  private broken: FtpError | null = null;
  private turn: Promise<unknown> = Promise.resolve();
  private readonly timeout: number;
  private readonly host: string;
  private readonly port: number;

  private constructor(at: FtpAt) {
    this.host = at.host; this.port = at.port ?? 21;
    this.timeout = Math.max(500, at.timeout ?? 8000);
    this.shown = at.shown ?? `The FTP server at ${at.host}${this.port === 21 ? '' : `:${this.port}`}`;
  }

  /** the connection is there to be used (it has not been closed, by either side) */
  get alive(): boolean { return this.sock != null && !this.broken; }

  /** Connected and logged in. */
  static async connect(at: FtpAt): Promise<FtpClient> {
    const c = new FtpClient(at);
    await c.open();
    try {
      const hello = await c.reply();
      if (hello.code === 421) throw new FtpError('busy', `${c.shown} has no room for another FTP session (it has four at most): close another program that is connected to it, or wait a moment`, 421);
      if (hello.code !== 220) throw new FtpError('answer', `${c.shown} did not greet as an FTP server does (it said: ${hello.text})`, hello.code);
      c.greeting = hello.text;
      const user = await c.send(`USER ${at.user || 'mimir'}`);
      if (user.code === 331 || user.code === 332) {
        const pass = await c.send(`PASS ${at.password ?? ''}`);
        if (pass.code === 530 || pass.code === 430) {
          throw new FtpError('password', at.password
            ? `${c.shown} does not take the network password set in Mimir (Settings → Toolchain → C64 Ultimate)`
            : `${c.shown} has a network password: set it in Settings → Toolchain → C64 Ultimate`, pass.code);
        }
        if (pass.code >= 300) throw new FtpError('refused', `${c.shown} did not let Mimir in (it said: ${pass.text})`, pass.code);
      } else if (user.code >= 300) throw new FtpError('refused', `${c.shown} did not let Mimir in (it said: ${user.text})`, user.code);
      const feat = await c.send('FEAT');
      c.mlsd = feat.code === 211 && feat.lines.some(l => /^\s*MLSD\b/i.test(l));
      await c.send('TYPE I');
      return c;
    } catch (e) { c.close(); throw e; }
  }

  private open(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const sock = connect({ host: this.host, port: this.port });
      const timer = setTimeout(() => {
        if (done) return;
        done = true; sock.destroy();
        reject(new FtpError('timeout', `${this.shown} does not answer: nothing came in ${Math.round(this.timeout / 100) / 10} s. Is it switched on, on the same network, and is its FTP service on (Network settings)?`));
      }, this.timeout);
      sock.setNoDelay(true);
      sock.once('connect', () => { if (done) return; done = true; clearTimeout(timer); this.sock = sock; resolve(); });
      sock.on('data', (d: Buffer) => this.feed(d.toString('latin1')));
      sock.on('error', (e: NodeJS.ErrnoException) => {
        const why = e.code === 'ECONNREFUSED' ? 'the connection was refused: is its FTP service switched on (Network settings)?'
          : e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'the name is not known on this network'
          : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' || e.code === 'ETIMEDOUT' ? 'the address cannot be reached from this computer: is it on the same network?'
          : e.code === 'ECONNRESET' ? 'it closed the connection' : e.message;
        const err = new FtpError('unreachable', `${this.shown} does not answer: ${why}`);
        if (!done) { done = true; clearTimeout(timer); reject(err); }
        this.fail(err);
      });
      sock.on('close', () => this.fail(new FtpError('unreachable', `${this.shown} closed the FTP connection`)));
    });
  }

  private fail(e: FtpError): void {
    if (!this.broken) this.broken = e;
    const w = this.waiting;
    this.waiting = null;
    w?.(e);
  }

  /** what came on the control connection: whole replies are taken out of it (`211-…` lines up to `211 …`) */
  private feed(text: string): void {
    this.buffer += text;
    for (;;) {
      const lines: string[] = [];
      let at = 0, code = -1, done = false;
      while (!done) {
        const nl = this.buffer.indexOf('\n', at);
        if (nl < 0) break;
        const line = this.buffer.slice(at, nl).replace(/\r$/, '');
        at = nl + 1;
        const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
        if (code < 0) {
          if (!m) continue;
          code = +m[1]; lines.push(m[3]);
          if (m[2] !== '-') done = true;
        } else if (m && +m[1] === code && m[2] !== '-') { lines.push(m[3]); done = true; } else lines.push(line);
      }
      if (!done) return;
      this.buffer = this.buffer.slice(at);
      const r: Reply = { code, text: lines.join(' ').trim(), lines };
      const w = this.waiting;
      if (w) { this.waiting = null; w(r); } else this.replies.push(r);
    }
  }

  private reply(wait = this.timeout): Promise<Reply> {
    const have = this.replies.shift();
    if (have) return Promise.resolve(have);
    if (this.broken) return Promise.reject(this.broken);
    return new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waiting !== got) return;
        this.waiting = null;
        const e = new FtpError('timeout', `${this.shown} did not answer in ${Math.round(wait / 100) / 10} s`);
        // (an answer that comes later would be taken for the next command's: the connection is given up)
        this.broken = e; this.sock?.destroy();
        reject(e);
      }, wait);
      const got = (r: Reply | FtpError) => { clearTimeout(timer); if (r instanceof FtpError) reject(r); else resolve(r); };
      this.waiting = got;
    });
  }

  private async send(line: string, wait?: number): Promise<Reply> {
    if (this.broken || !this.sock) throw this.broken ?? new FtpError('unreachable', `${this.shown} is not connected`);
    this.sock.write(`${latin1(line)}\r\n`, 'latin1');
    return this.reply(wait);
  }

  private inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.turn.then(fn, fn);
    this.turn = p.catch(() => undefined);
    return p;
  }

  private no(what: string, r: Reply): FtpError {
    return new FtpError('refused', `${this.shown} did not ${what} (it said: ${r.code} ${r.text})`, r.code);
  }

  /** a command whose answer is a yes (2xx) or a no */
  private async plain(line: string, what: string): Promise<Reply> {
    const r = await this.send(line);
    if (r.code < 200 || r.code >= 300) throw this.no(what, r);
    return r;
  }

  /** the data connection of the next transfer: the device listens (PASV), this computer connects */
  private async passive(): Promise<Socket> {
    const r = await this.send('PASV');
    const m = r.code === 227 ? /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec(r.text) : null;
    if (!m) throw this.no('open a data connection', r);
    const port = (+m[5] << 8) | +m[6];
    return new Promise<Socket>((resolve, reject) => {
      const s = connect({ host: this.host, port });
      const timer = setTimeout(() => { s.destroy(); reject(new FtpError('timeout', `${this.shown} did not take the data connection (port ${port}): a firewall between this computer and it may hold it back`)); }, this.timeout);
      s.once('connect', () => { clearTimeout(timer); resolve(s); });
      s.once('error', (e) => { clearTimeout(timer); reject(new FtpError('unreachable', `${this.shown} did not take the data connection (port ${port}): ${e.message}`)); });
    });
  }

  /** a transfer that fetches: the command, then what the data connection gives up to its end */
  private async fetch(cmd: string, what: string, progress?: (bytes: number) => void): Promise<Buffer> {
    const data = await this.passive();
    const parts: Buffer[] = [];
    let got = 0;
    const all = new Promise<void>((resolve, reject) => {
      const stall = () => { data.destroy(); reject(new FtpError('timeout', `${this.shown} stopped sending (${what}): nothing came for ${Math.round(this.timeout / 500)} s`)); };
      let idle = setTimeout(stall, this.timeout * 2);
      data.on('data', (d: Buffer) => { parts.push(d); got += d.length; progress?.(got); clearTimeout(idle); idle = setTimeout(stall, this.timeout * 2); });
      data.on('end', () => { clearTimeout(idle); resolve(); });
      data.on('close', () => { clearTimeout(idle); resolve(); });
      data.on('error', (e) => { clearTimeout(idle); reject(new FtpError('unreachable', `The data connection of ${this.shown} broke (${what}): ${e.message}`)); });
    });
    all.catch(() => undefined);
    let first: Reply;
    try { first = await this.send(cmd); } catch (e) { data.destroy(); throw e; }
    if (first.code >= 300) { data.destroy(); throw this.no(what, first); }
    await all;
    // (a 1xx is followed by the transfer's end; a server that answers 226 at once has said it already)
    const last = first.code < 200 ? await this.reply(this.timeout * 2) : first;
    if (last.code >= 300) throw this.no(what, last);
    return Buffer.concat(parts);
  }

  /** What a folder holds: folders first, each kind by name. */
  list(dir: string): Promise<FtpEntry[]> {
    return this.inTurn(async () => {
      const path = dir || '/', what = `list ${path}`;
      const text = (await this.fetch(`${this.mlsd ? 'MLSD' : 'LIST'} ${path}`, what)).toString('latin1');
      const out: FtpEntry[] = [];
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const e = this.mlsd ? ftpMlsdEntry(line) : ftpListEntry(line);
        if (e) out.push(e);
      }
      return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    });
  }

  /** A file's bytes. `progress`: how many have come. */
  read(path: string, progress?: (bytes: number) => void): Promise<Uint8Array> {
    return this.inTurn(async () => new Uint8Array(await this.fetch(`RETR ${path}`, `send ${path}`, progress)));
  }

  /** A file written (one that is there is written over). `progress`: how many bytes went. */
  write(path: string, bytes: Uint8Array, progress?: (bytes: number) => void): Promise<void> {
    return this.inTurn(async () => {
      if (!bytes.length) throw new FtpError('refused', `${path} has no bytes: ${this.shown} makes a file when its first bytes come, so an empty one cannot be sent`);
      const data = await this.passive(), what = `take ${path}`;
      let first: Reply;
      try { first = await this.send(`STOR ${path}`); } catch (e) { data.destroy(); throw e; }
      if (first.code >= 300) { data.destroy(); throw this.no(what, first); }
      await new Promise<void>((resolve, reject) => {
        let sent = 0;
        data.on('error', (e) => reject(new FtpError('unreachable', `The data connection of ${this.shown} broke (${what}): ${e.message}`)));
        const next = () => {
          if (sent >= bytes.length) { data.end(() => resolve()); return; }
          const part = bytes.subarray(sent, sent + 16384);
          sent += part.length;
          data.write(part, (e) => { if (e) return; progress?.(sent); next(); });
        };
        next();
      });
      const last = first.code < 200 ? await this.reply(this.timeout * 3) : first;
      if (last.code >= 300) throw this.no(what, last);
    });
  }

  /** a file removed */
  remove(path: string): Promise<void> { return this.inTurn(async () => { await this.plain(`DELE ${path}`, `remove ${path}`); }); }
  /** a folder removed (an empty one) */
  rmdir(path: string): Promise<void> { return this.inTurn(async () => { await this.plain(`RMD ${path}`, `remove the folder ${path}`); }); }
  /** a folder made */
  mkdir(path: string): Promise<void> { return this.inTurn(async () => { await this.plain(`MKD ${path}`, `make the folder ${path}`); }); }
  /** a file or a folder given another name, or moved to another folder of the same device */
  rename(from: string, to: string): Promise<void> {
    return this.inTurn(async () => {
      const r = await this.send(`RNFR ${from}`);
      if (r.code !== 350) throw this.no(`rename ${from}`, r);
      await this.plain(`RNTO ${to}`, `rename ${from} to ${to}`);
    });
  }
  /** a file's size in bytes; null: there is no such file (or the server has no SIZE) */
  size(path: string): Promise<number | null> {
    return this.inTurn(async () => {
      const r = await this.send(`SIZE ${path}`);
      const n = r.code === 213 ? Number.parseInt(r.text, 10) : NaN;
      return Number.isFinite(n) ? n : null;
    });
  }
  /** the connection kept from its five minutes of silence */
  noop(): Promise<void> { return this.inTurn(async () => { await this.send('NOOP'); }); }

  /** the connection closed (QUIT is said, its answer not waited for) */
  close(): void {
    const s = this.sock;
    this.sock = null;
    if (!this.broken) this.broken = new FtpError('unreachable', `${this.shown} is not connected`);
    if (s && !s.destroyed) { try { s.end('QUIT\r\n'); } catch { /* gone */ } setTimeout(() => s.destroy(), 300).unref(); }
  }
}
