/* The MCP server (spec 13.11): AI clients on this computer (Claude Code, Codex, any MCP client) connect to
 * http://127.0.0.1:<port>/mcp and call Mimir's tools (core's MCP_TOOLS). The protocol is the official SDK's
 * (@modelcontextprotocol/server: the 2026-07-28 revision, and the 2025 ones for older clients, statelessly); this
 * file is what stands in front of it and behind it:
 *
 *  - in front: it listens on 127.0.0.1 only, takes /mcp only, refuses a Host or an Origin that is not this
 *    computer's (a web page in a browser cannot reach it: DNS rebinding), and asks for the key
 *    (`Authorization: Bearer <key>`), which is made here and kept in mcp.json in the user data folder;
 *  - behind: a tool call is handed to the window (which has the project and its analysis) and its answer waited
 *    for. The main process reads no project and changes none.
 *
 * It is off until Settings → MCP switches it on. Nothing of Electron is used here (the tests run it in Node).
 * ===================================================================== */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { CLIENT_INFO_META_KEY, createMcpHandler, fromJsonSchema, hostHeaderValidationResponse, localhostAllowedHostnames, localhostAllowedOrigins, McpServer, originValidationResponse, type McpHttpHandler } from '@modelcontextprotocol/server';
import { MCP_INSTRUCTIONS, MCP_TOOLS, type ToolchainSettings } from '@mimir/core';
import { MCP_ANSWER_MAX, MCP_IMAGE_MAX, type McpCallEvent, type McpResultRequest, type McpStatus } from '../../shared/mcp';
import { writeFileSafeSync } from './safe-write';

/** a call's answer as the window gave it: its text, and a picture with it (a PNG in base64) */
interface Answer { text: string; isError?: boolean; image?: string }
/** where a client connects */
export const MCP_PATH = '/mcp';
/** the most a client may send in one request */
const BODY_MAX = 1024 * 1024;
/** how long the window has to say it took a call, and to answer it (a change waits for the user) */
const ACK_MS = 5000, ANSWER_MS = 10 * 60 * 1000;
/** the calls waited for at once: more are refused until one is answered */
const CALLS_MAX = 16;

export interface McpDeps {
  /** the user data folder (mcp.json, the key) */
  dir: string;
  /** the app's version, as the server says it */
  version: string;
  settings: () => Pick<ToolchainSettings, 'mcpOn' | 'mcpAccess' | 'mcpPort'>;
  /** a call handed to the app's window; false: there is no window to hand it to */
  send: (e: McpCallEvent) => boolean;
  /** the window told that a call is given up */
  cancel: (id: number) => void;
  /** the times, for the tests: how long the window has to take a call and to answer it */
  ackMs?: number; answerMs?: number;
}

/** the SDK's own diagnostics are not written anywhere: what goes wrong is said to the client */
const QUIET = { debug() {}, warn() {} };

const newToken = (): string => randomBytes(32).toString('base64url');
/** whether two keys are the same, in the same time whatever differs */
const sameKey = (a: string, b: string): boolean => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
/** a client's name as it is shown: one line, no control characters, not long */
// eslint-disable-next-line no-control-regex
const tidy = (s: string): string => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60);

const json = (res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void => {
  const body = JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
};

/** a Node request's body, or null when it is longer than `max` */
function readBody(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (c: Buffer) => { size += c.length; if (size > max) over = true; else parts.push(c); });
    req.on('end', () => done(over ? null : Buffer.concat(parts)));
    req.on('error', fail);
  });
}

export class McpService {
  private server: Server | null = null;
  private handler: McpHttpHandler | null = null;
  /** the port it listens on, and why it does not though it is on */
  private port = 0;
  private error: string | null = null;
  private token: string;
  private readonly file: string;
  private nextId = 1;
  private readonly waiting = new Map<number, { done: (a: Answer) => void; ack: NodeJS.Timeout; answer: NodeJS.Timeout }>();
  /** one change of the settings carried out at a time */
  private applying: Promise<void> = Promise.resolve();
  /** the tools' schemas as the SDK takes them (made once: each request gets a server of its own) */
  private readonly schemas = MCP_TOOLS.map(t => fromJsonSchema(t.inputSchema as Parameters<typeof fromJsonSchema>[0]));

  constructor(private readonly deps: McpDeps) {
    this.file = join(deps.dir, 'mcp.json');
    let token = '';
    try { if (existsSync(this.file)) { const v = (JSON.parse(readFileSync(this.file, 'utf8')) as { token?: unknown }).token; if (typeof v === 'string' && /^[\w-]{32,128}$/.test(v)) token = v; } } catch { /* a new key */ }
    this.token = token;
  }

  /** the key, made the first time it is needed (so an app whose server is never on writes no file) */
  private key(): string {
    if (!this.token) { this.token = newToken(); this.keep(); }
    return this.token;
  }
  private keep(): void {
    try { mkdirSync(this.deps.dir, { recursive: true }); writeFileSafeSync(this.file, JSON.stringify({ token: this.token }, null, 2)); } catch { /* it lasts this run */ }
  }

  status(): McpStatus {
    const s = this.deps.settings(), port = this.server ? this.port : s.mcpPort;
    return { on: s.mcpOn, running: !!this.server, port, url: `http://127.0.0.1:${port}${MCP_PATH}`, token: s.mcpOn ? this.key() : this.token, access: s.mcpAccess, error: this.error };
  }

  /** the server as the settings say: started, stopped, or moved to another port. Never rejects: what went wrong is in
   *  the status */
  apply(): Promise<McpStatus> {
    this.applying = this.applying.then(async () => {
      const s = this.deps.settings();
      if (this.server && (!s.mcpOn || s.mcpPort !== this.port)) await this.stop();
      if (!s.mcpOn) { this.error = null; return; }
      if (!this.server) await this.start(s.mcpPort);
    }).catch(e => { this.error = e instanceof Error ? e.message : String(e); });
    return this.applying.then(() => this.status());
  }

  /** another key: the clients set up with the old one are refused from now on */
  newKey(): McpStatus {
    this.token = newToken();
    this.keep();
    return this.status();
  }

  /** what the window says of a call: that it took it, or its answer */
  result(r: McpResultRequest): void {
    const w = this.waiting.get(r.id);
    if (!w) return;
    clearTimeout(w.ack);
    if (r.ack) return;
    w.done({ text: (r.text ?? '').slice(0, MCP_ANSWER_MAX) || 'Mimir gave no answer', ...(r.isError ? { isError: true } : {}), ...(r.image && r.image.length <= MCP_IMAGE_MAX ? { image: r.image } : {}) });
  }

  async close(): Promise<void> {
    await this.applying.catch(() => undefined);
    await this.stop();
  }

  private start(port: number): Promise<void> {
    this.handler = createMcpHandler(() => this.mcpServer(), { responseMode: 'json', maxRequestBodySize: BODY_MAX, onerror: () => { /* said to the client */ }, logger: QUIET });
    const server = createServer((req, res) => { void this.handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, 'Mimir could not answer'); else res.destroy(); }); });
    return new Promise<void>((done, fail) => {
      server.once('error', (e: NodeJS.ErrnoException) => {
        this.handler = null;
        fail(new Error(e.code === 'EADDRINUSE' ? `Port ${port} is taken (by another program, or by another Mimir Studio that is running): choose another port` : e.code === 'EACCES' ? `Port ${port} may not be used on this computer: choose another port` : `The server did not start: ${e.message}`));
      });
      // this computer only: nothing on the network reaches it
      server.listen(port, '127.0.0.1', () => {
        const at = server.address();
        this.server = server; this.port = typeof at === 'object' && at ? at.port : port; this.error = null;
        done();
      });
    });
  }

  private async stop(): Promise<void> {
    const server = this.server, handler = this.handler;
    this.server = null; this.handler = null;
    for (const [id, w] of this.waiting) { clearTimeout(w.ack); clearTimeout(w.answer); this.deps.cancel(id); w.done({ text: 'Mimir\'s MCP server was switched off', isError: true }); }
    this.waiting.clear();
    if (handler) await handler.close().catch(() => undefined);
    if (server) await new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); });
  }

  /** a server for one request, with Mimir's tools: each hands its call to the window */
  private mcpServer(): McpServer {
    const s = new McpServer({ name: 'mimir-studio', title: 'Mimir Studio', version: this.deps.version }, { instructions: MCP_INSTRUCTIONS, maxToolInputElements: 4000, logger: QUIET });
    MCP_TOOLS.forEach((t, i) => {
      s.registerTool(t.name, { title: t.title, description: t.description, inputSchema: this.schemas[i], annotations: { readOnlyHint: !t.write && !t.act, destructiveHint: false, idempotentHint: !t.write && !t.act, openWorldHint: false } }, async (args, ctx) => {
        const info = (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[CLIENT_INFO_META_KEY] as { name?: unknown; version?: unknown } | undefined;
        const client = tidy(typeof info?.name === 'string' ? `${info.name}${typeof info.version === 'string' ? ` ${info.version}` : ''}` : ctx.http?.req?.headers.get('user-agent') ?? '') || 'An MCP client';
        const a = await this.call(t.name, args, client, ctx.mcpReq.signal);
        return { content: [{ type: 'text' as const, text: a.text }, ...(a.image ? [{ type: 'image' as const, data: a.image, mimeType: 'image/png' }] : [])], ...(a.isError ? { isError: true } : {}) };
      });
    });
    return s;
  }

  /** a tool call handed to the window, and its answer; an answer saying why when there is none */
  private call(tool: string, args: unknown, client: string, signal: AbortSignal): Promise<Answer> {
    if (this.waiting.size >= CALLS_MAX) return Promise.resolve({ text: `Mimir is answering ${CALLS_MAX} calls already: wait for one of them`, isError: true });
    const id = this.nextId++;
    return new Promise<Answer>(resolve => {
      const done = (a: Answer) => {
        const w = this.waiting.get(id);
        if (!w) return;
        clearTimeout(w.ack); clearTimeout(w.answer); this.waiting.delete(id);
        signal.removeEventListener('abort', gone);
        resolve(a);
      };
      const give = (text: string) => { this.deps.cancel(id); done({ text, isError: true }); };
      const gone = () => give('The client gave the call up');
      this.waiting.set(id, {
        done,
        ack: setTimeout(() => give('Mimir\'s window did not take the call (it may be starting, or busy): try again in a moment'), this.deps.ackMs ?? ACK_MS),
        answer: setTimeout(() => give('Mimir did not answer in time (a change waits for the user to say yes in Mimir): nothing was done'), this.deps.answerMs ?? ANSWER_MS),
      });
      if (signal.aborted) { gone(); return; }
      signal.addEventListener('abort', gone, { once: true });
      if (!this.deps.send({ id, tool, args, client })) done({ text: 'Mimir has no window open to answer', isError: true });
    });
  }

  /** one HTTP request: what is not for the server is refused here, the rest is the SDK's */
  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const handler = this.handler;
    if (!handler) { json(res, 503, 'Mimir\'s MCP server is switched off'); return; }
    const path = (req.url ?? '').split('?')[0];
    if (path !== MCP_PATH) { json(res, 404, `Mimir's MCP server is at ${MCP_PATH}`); return; }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) { if (Array.isArray(v)) for (const x of v) headers.append(k, x); else if (v != null) headers.set(k, v); }
    const method = req.method ?? 'GET', url = `http://127.0.0.1:${this.port}${req.url ?? MCP_PATH}`;
    // a web page in a browser, whatever name it reached this computer by, is refused (DNS rebinding)
    const probe = new Request(url, { method: 'GET', headers });
    const refused = hostHeaderValidationResponse(probe, localhostAllowedHostnames()) ?? originValidationResponse(probe, localhostAllowedOrigins());
    if (refused) { await this.write(res, refused); return; }
    const auth = /^Bearer\s+(\S+)$/i.exec(headers.get('authorization') ?? '');
    if (!auth || !sameKey(auth[1], this.key())) { req.resume(); json(res, 401, 'Mimir asks for its key: Authorization: Bearer <the key in Settings → MCP>', { 'WWW-Authenticate': 'Bearer realm="Mimir Studio"' }); return; }
    let body: Buffer | null = null;
    if (method === 'POST') {
      body = await readBody(req, BODY_MAX);
      if (!body) { json(res, 413, `A request to Mimir is at most ${BODY_MAX} bytes`); return; }
    }
    // the client hanging up gives its call up (the window's question to the user goes)
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableFinished) ac.abort(); });
    const request = new Request(url, { method, headers, signal: ac.signal, ...(body?.length ? { body } : {}) });
    await this.write(res, await handler.fetch(request));
  }

  private async write(res: ServerResponse, r: Response): Promise<void> {
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => { headers[k] = v; });
    res.writeHead(r.status, headers);
    if (!r.body) { res.end(); return; }
    const reader = r.body.getReader();
    res.on('close', () => { void reader.cancel().catch(() => undefined); });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
    res.end();
  }
}
