/* mimir mcp (spec 13.11, step 3): the command started as an AI client starts it, by the official MCP client over
 * stdio, serving a file: the tools that read, each answered from the file as analysed; nothing that changes or runs;
 * the file read again when it changes; and what the command says when it has no file. */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { makeDemo, MCP_FILE_TOOLS, MCP_TOOLS } from '@mimir/core';
import { main } from '../src/cli';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'mimir-cli-mcp-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const textOf = (r: unknown): string => ((r as { content?: { text?: string }[] }).content ?? []).map(c => c.text ?? '').join('\n');

/** the command started with `args` as a client starts it (the sources run through tsx), and a client connected */
async function start(args: string[], modern: boolean): Promise<Client> {
  const client = new Client({ name: 'test-client', version: '9.9' }, modern ? { versionNegotiation: { mode: { pin: '2026-07-28' } } } : undefined);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', join(pkg, 'src', 'index.ts'), 'mcp', ...args], cwd: pkg, stderr: 'ignore' }));
  return client;
}

describe('mimir mcp', () => {
  const prg = join(dir, 'demo.prg');
  writeFileSync(prg, makeDemo().prg);

  it('has the tools that read, none that changes or runs, and no "live" memory', () => {
    expect(MCP_FILE_TOOLS.map(t => t.name)).toEqual(['project_overview', 'listing', 'blocks', 'xrefs', 'memory', 'search', 'problems']);
    expect(MCP_FILE_TOOLS.some(t => t.write || t.act)).toBe(false);
    const memory = MCP_FILE_TOOLS.find(t => t.name === 'memory')!;
    expect(Object.keys((memory.inputSchema as { properties: object }).properties)).toEqual(['address', 'length']);
    expect(memory.inputSchema).toMatchObject({ additionalProperties: false, required: ['address'] });
    // (the app's own tool keeps it)
    expect(Object.keys((MCP_TOOLS.find(t => t.name === 'memory')!.inputSchema as { properties: object }).properties)).toContain('live');
  });

  for (const modern of [true, false]) {
    it(`serves a file over stdio to ${modern ? 'a client of the 2026-07-28 revision' : 'an older client (initialize)'}`, async () => {
      const client = await start([prg], modern);
      try {
        expect(client.getServerVersion()).toMatchObject({ name: 'mimir', version: '1.0.0' });
        expect(client.getInstructions()).toContain('Nothing is changed, built or run here');
        const { tools } = await client.listTools();
        expect(tools.map(t => t.name)).toEqual(MCP_FILE_TOOLS.map(t => t.name));
        expect(tools.every(t => t.annotations?.readOnlyHint === true)).toBe(true);

        const overview = await client.callTool({ name: 'project_overview', arguments: {} });
        expect(overview.isError).toBeFalsy();
        expect(textOf(overview)).toContain('demo.prg  $0801-$37ff  12287 bytes');
        expect(textOf(overview)).toContain('Program start: $0810');
        expect(textOf(await client.callTool({ name: 'listing', arguments: { from: '$0810', lines: 3 } }))).toMatch(/\n0810 {2}20 44 e5 +jsr CLRSCR/);
        expect(textOf(await client.callTool({ name: 'memory', arguments: { address: '$0801', length: 4 } }))).toMatch(/\n0801 {2}0b 08 0a 00/);
        expect(textOf(await client.callTool({ name: 'search', arguments: { bytes: '20 44 e5' } }))).toContain('$0810');
        // asked wrongly: the tool says how; a tool the command does not have, and an argument memory does not have here
        const bad = await client.callTool({ name: 'listing', arguments: { from: 'no_such_name' } });
        expect(bad.isError).toBe(true);
        expect(textOf(bad)).toContain('no name "no_such_name"');
        for (const [name, args] of [['annotate', { changes: [{ op: 'name', address: '$0810', name: 'x' }] }], ['debug', { actions: [{ do: 'start' }] }], ['memory', { address: '$0801', live: true }]] as const) {
          const none = await client.callTool({ name, arguments: args }).then(x => (x.isError ? textOf(x) : 'taken'), e => String(e));
          expect(none, name).not.toBe('taken');
        }
      } finally { await client.close(); }
    }, 60_000);
  }

  it('reads the file again when it changes on disk', async () => {
    const file = join(dir, 'changing.prg');
    // (lda #1 / rts at $c000; then the same with another byte, and longer)
    writeFileSync(file, new Uint8Array([0x00, 0xc0, 0xa9, 0x01, 0x60]));
    const client = await start([file], true);
    try {
      expect(textOf(await client.callTool({ name: 'memory', arguments: { address: '$c000', length: 3 } }))).toMatch(/\nc000 {2}a9 01 60/);
      writeFileSync(file, new Uint8Array([0x00, 0xc0, 0xa9, 0x02, 0xea, 0x60]));
      expect(textOf(await client.callTool({ name: 'memory', arguments: { address: '$c000', length: 4 } }))).toMatch(/\nc000 {2}a9 02 ea 60/);
      // a file that is gone is said, and the server goes on
      rmSync(file);
      const gone = await client.callTool({ name: 'project_overview', arguments: {} });
      expect(gone.isError).toBe(true);
      expect(textOf(gone)).toContain('The files could not be read');
      writeFileSync(file, new Uint8Array([0x00, 0xc0, 0x60]));
      expect(textOf(await client.callTool({ name: 'memory', arguments: { address: '$c000', length: 1 } }))).toMatch(/\nc000 {2}60/);
    } finally { await client.close(); }
  }, 60_000);

  it('needs a file, and says so on standard error', async () => {
    const lines: string[] = [];
    const io = { out: (s: string) => lines.push(s), err: (s: string) => lines.push(`ERR ${s}`), cwd: dir };
    expect(await main(['mcp'], io)).toBe(2);
    expect(lines).toEqual(['ERR mcp needs a file: mimir mcp <file.prg | cartridge.crt | project.mimir.json>']);
    lines.length = 0;
    expect(await main(['mcp', 'missing.prg'], io)).toBe(2);
    expect(lines.join('\n')).toMatch(/^ERR mimir: .*missing\.prg/);
    // the usage has the command
    lines.length = 0;
    await main(['help'], io);
    expect(lines.join('\n')).toContain('mimir mcp     <file.prg | cartridge.crt | project.mimir.json>...');
  });
});
