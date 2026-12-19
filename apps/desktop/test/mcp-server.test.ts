/* The MCP server (spec 13.11) as a client meets it: the real HTTP server on 127.0.0.1 and the official client, in
 * the 2026-07-28 revision and as an older client (initialize). What stands in front of the protocol is tested with
 * plain requests: the key, the Host and the Origin, the path, the size. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MCP_TOOLS, type McpAccess } from '@mimir/core';
import { McpService, type McpDeps } from '../electron/main/mcp';
import type { McpCallEvent } from '../shared/mcp';

const made: { service: McpService; dir: string }[] = [];
afterEach(async () => {
  for (const m of made.splice(0)) { await m.service.close(); rmSync(m.dir, { recursive: true, force: true }); }
});

interface Rig { service: McpService; calls: McpCallEvent[]; cancelled: number[]; set: { mcpOn: boolean; mcpAccess: McpAccess; mcpPort: number }; dir: string }
/** a server on a free port whose window answers each call with `answer` (null: it takes the call and says nothing) */
function rig(answer: ((e: McpCallEvent) => { text: string; isError?: boolean; image?: string } | null) | 'none' = e => ({ text: `${e.tool} ${JSON.stringify(e.args)}` }), deps: Partial<McpDeps> = {}): Rig {
  const dir = mkdtempSync(join(tmpdir(), 'mimir-mcp-test-'));
  const r: Rig = { calls: [], cancelled: [], set: { mcpOn: true, mcpAccess: 'ask', mcpPort: 0 }, dir, service: null as unknown as McpService };
  r.service = new McpService({
    dir, version: '1.2.3', settings: () => r.set,
    send: e => {
      if (answer === 'none') return false;
      r.calls.push(e);
      queueMicrotask(() => { r.service.result({ id: e.id, ack: true }); const a = answer(e); if (a) r.service.result({ id: e.id, ...a }); });
      return true;
    },
    cancel: id => { r.cancelled.push(id); },
    ...deps,
  });
  made.push({ service: r.service, dir });
  return r;
}

async function connect(r: Rig, modern: boolean, token?: string): Promise<Client> {
  const s = await r.service.apply();
  expect(s.error).toBeNull();
  const client = new Client({ name: 'test-client', version: '9.9' }, modern ? { versionNegotiation: { mode: { pin: '2026-07-28' } } } : {});
  await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${token ?? s.token}` } } }));
  return client;
}
const textOf = (r: unknown): string => ((r as { content: { type: string; text: string }[] }).content ?? []).map(c => c.text).join('\n');

/** a plain request, with the headers as given (fetch may not set Host) */
function plain(port: number, o: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, path: o.path ?? '/mcp', method: o.method ?? 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...o.headers } }, res => {
      let body = '';
      res.setEncoding('utf8'); res.on('data', c => { body += c; }); res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', fail);
    req.end(o.body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  });
}

describe('the MCP server', () => {
  for (const modern of [true, false]) {
    const era = modern ? 'the 2026-07-28 revision' : 'an older client (initialize)';
    it(`lists Mimir's tools and hands a call to the window: ${era}`, async () => {
      const r = rig();
      const client = await connect(r, modern);
      expect(client.getServerVersion()).toMatchObject({ name: 'mimir-studio', version: '1.2.3' });
      expect(client.getInstructions()).toContain('Start with project_overview');

      const { tools } = await client.listTools();
      expect(tools.map(t => t.name)).toEqual(MCP_TOOLS.map(t => t.name));
      const listing = tools.find(t => t.name === 'listing')!;
      expect(listing.inputSchema).toMatchObject({ type: 'object', properties: { lines: { type: 'integer', maximum: 400 } } });
      expect(listing.annotations).toMatchObject({ readOnlyHint: true });
      expect(tools.find(t => t.name === 'annotate')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
      // the tools of step 2: those that run the program or write files are not read-only
      const readOnly = (name: string) => tools.find(t => t.name === name)!.annotations?.readOnlyHint;
      expect(['debugger_state', 'screen', 'asm_read', 'asm_check'].map(readOnly)).toEqual([true, true, true, true]);
      expect(['debug', 'asm_write', 'build_run'].map(readOnly)).toEqual([false, false, false]);
      // and the one of step 3, which runs a client's script
      expect(readOnly('run_script')).toBe(false);

      const res = await client.callTool({ name: 'listing', arguments: { from: '$0810', lines: 5 } });
      expect(textOf(res)).toBe('listing {"from":"$0810","lines":5}');
      expect(res.isError).toBeFalsy();
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]).toMatchObject({ tool: 'listing', args: { from: '$0810', lines: 5 } });
      // who called: a client of the new revision says its name with each request
      if (modern) expect(r.calls[0].client).toBe('test-client 9.9');
      await client.close();
    });

    it(`says what the window answered as an error, and refuses what a tool does not take: ${era}`, async () => {
      const r = rig(() => ({ text: 'No project is open', isError: true }));
      const client = await connect(r, modern);
      const res = await client.callTool({ name: 'memory', arguments: { address: '$c000' } });
      expect(res.isError).toBe(true);
      expect(textOf(res)).toBe('No project is open');
      // arguments that are not the tool's never reach the window
      const bad = await client.callTool({ name: 'memory', arguments: { address: '$c000', lenght: 3 } }).then(x => (x.isError ? textOf(x) : 'taken'), e => String(e));
      expect(bad).not.toBe('taken');
      const none = await client.callTool({ name: 'format_disk', arguments: {} }).then(x => (x.isError ? textOf(x) : 'taken'), e => String(e));
      expect(none).not.toBe('taken');
      expect(r.calls.map(c => c.tool)).toEqual(['memory']);
      await client.close();
    });
  }

  it('sends a picture with an answer as an image, and takes a nested action or edit as the tool names it', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
    const r = rig(e => (e.tool === 'screen' ? { text: 'The C64\'s screen', image: png } : { text: JSON.stringify(e.args) }));
    const client = await connect(r, true);
    const res = await client.callTool({ name: 'screen', arguments: {} });
    expect(res.content).toEqual([{ type: 'text', text: 'The C64\'s screen' }, { type: 'image', data: png, mimeType: 'image/png' }]);
    // an answer with no picture is its text alone
    const plain = await client.callTool({ name: 'debug', arguments: { actions: [{ do: 'step', count: 2 }], wait: 1 } });
    expect(plain.content).toEqual([{ type: 'text', text: '{"actions":[{"do":"step","count":2}],"wait":1}' }]);
    // what an action or an edit does not name never reaches the window
    for (const [name, args] of [['debug', { actions: [{ do: 'step', times: 2 }] }], ['debug', { actions: [{ do: 'fly' }] }], ['asm_write', { edits: [{ file: 'main.asm', text: 'x', mode: 'append' }] }], ['asm_write', { edits: [{ file: 'main.asm' }] }]] as const) {
      const bad = await client.callTool({ name, arguments: args }).then(x => (x.isError ? textOf(x) : 'taken'), e => String(e));
      expect(bad, JSON.stringify(args)).not.toBe('taken');
    }
    expect(r.calls.map(c => c.tool)).toEqual(['screen', 'debug']);
    await client.close();
  });

  it('answers that there is no window, and that the window did not take or answer a call in time', async () => {
    const none = rig('none');
    const a = await connect(none, true);
    expect(textOf(await a.callTool({ name: 'project_overview', arguments: {} }))).toBe('Mimir has no window open to answer');
    await a.close();

    // a window that never says it has the call
    const deaf = rig(() => null, { send: () => true, ackMs: 40 });
    const b = await connect(deaf, true);
    const res = await b.callTool({ name: 'project_overview', arguments: {} });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toContain('did not take the call');
    expect(deaf.cancelled).toHaveLength(1);
    await b.close();

    // one that took it and never answers (the user did not say yes or no)
    const slow = rig(() => null, { answerMs: 60 });
    const c = await connect(slow, true);
    const late = await c.callTool({ name: 'annotate', arguments: { changes: [{ op: 'name', address: 1, name: 'x' }] } });
    expect(late.isError).toBe(true);
    expect(textOf(late)).toContain('did not answer in time');
    expect(slow.cancelled).toEqual([slow.calls[0].id]);
    await c.close();
  });

  it('gives a call up when the client hangs up, and tells the window', async () => {
    const r = rig(() => null);
    const s = await r.service.apply();
    const ac = new AbortController();
    const body = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'annotate', arguments: { changes: [{ op: 'junk', address: 2, length: 1 }] }, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'raw', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } });
    const pending = fetch(s.url, { method: 'POST', signal: ac.signal, body, headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': 'annotate' } }).catch(e => String(e));
    await expect.poll(() => r.calls.length).toBe(1);
    ac.abort();
    await pending;
    await expect.poll(() => r.cancelled).toEqual([r.calls[0].id]);
    // an answer that comes after is dropped
    r.service.result({ id: r.calls[0].id, text: 'late' });
  });

  it('asks for the key, and takes only this computer\'s Host and Origin and its own path', async () => {
    const r = rig();
    const s = await r.service.apply(), ok = { Authorization: `Bearer ${s.token}` };
    expect(s).toMatchObject({ on: true, running: true, access: 'ask' });
    expect(s.url).toBe(`http://127.0.0.1:${s.port}/mcp`);
    expect(s.token).toMatch(/^[\w-]{43}$/);

    const noKey = await plain(s.port);
    expect(noKey.status).toBe(401);
    expect(noKey.headers['www-authenticate']).toContain('Bearer');
    expect((await plain(s.port, { headers: { Authorization: 'Bearer wrong' } })).status).toBe(401);
    expect((await plain(s.port, { headers: { Authorization: `Bearer ${s.token}x` } })).status).toBe(401);
    expect((await plain(s.port, { headers: { Authorization: `Basic ${s.token}` } })).status).toBe(401);
    // a web page that reached this computer by another name, or from another site (also with the key)
    expect((await plain(s.port, { headers: { ...ok, Host: 'evil.example' } })).status).toBe(403);
    expect((await plain(s.port, { headers: { ...ok, Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await plain(s.port, { headers: { ...ok, Host: `localhost:${s.port}`, Origin: `http://localhost:${s.port}` } })).status).not.toBe(403);
    expect((await plain(s.port, { path: '/', headers: ok })).status).toBe(404);
    expect((await plain(s.port, { path: '/mcp/other', headers: ok })).status).toBe(404);
    expect((await plain(s.port, { headers: ok, body: `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"pad":"${'x'.repeat(1100 * 1024)}"}}` })).status).toBe(413);
    expect(r.calls).toHaveLength(0);
  });

  it('keeps its key in mcp.json, and a new key refuses the old one', async () => {
    const r = rig();
    const s = await r.service.apply();
    expect(JSON.parse(readFileSync(join(r.dir, 'mcp.json'), 'utf8'))).toEqual({ token: s.token });
    // the next run has the same key
    const again = new McpService({ dir: r.dir, version: '1', settings: () => ({ ...r.set, mcpOn: false }), send: () => false, cancel: () => undefined });
    expect(again.status()).toMatchObject({ on: false, running: false, token: s.token });

    const next = r.service.newKey();
    expect(next.token).not.toBe(s.token);
    expect(next.port).toBe(s.port);
    expect((await plain(s.port, { headers: { Authorization: `Bearer ${s.token}` } })).status).toBe(401);
    const client = await connect(r, true, next.token);
    expect((await client.listTools()).tools).toHaveLength(MCP_TOOLS.length);
    await client.close();
  });

  it('is off until the settings switch it on, stops when they switch it off, and says when its port is taken', async () => {
    const r = rig();
    r.set.mcpOn = false;
    const off = await r.service.apply();
    expect(off).toMatchObject({ on: false, running: false, error: null, token: '' });
    r.set.mcpOn = true;
    const on = await r.service.apply();
    expect(on.running).toBe(true);
    expect((await plain(on.port, { headers: { Authorization: `Bearer ${on.token}` } })).status).toBe(200);

    // a second Mimir on the same port
    const other = rig();
    other.set.mcpPort = on.port;
    const taken = await other.service.apply();
    expect(taken).toMatchObject({ on: true, running: false });
    expect(taken.error).toContain(`Port ${on.port} is taken`);

    r.set.mcpOn = false;
    expect(await r.service.apply()).toMatchObject({ on: false, running: false });
    await expect(plain(on.port)).rejects.toThrow();
    // the port is free now: the other one starts when asked again
    expect(await other.service.apply()).toMatchObject({ running: true, error: null, port: on.port });
  });
});
