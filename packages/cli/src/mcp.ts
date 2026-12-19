/* mimir mcp: an MCP server over stdio for the files the command was given (spec 13.11, step 3). An AI client starts
 * the command and gets the tools that read a program as Mimir analyses it (core MCP_FILE_TOOLS: project_overview,
 * listing, blocks, xrefs, memory, search, problems), with no Mimir Studio window open. Nothing is changed, built or
 * run. The protocol is the official SDK's, as the app's server (apps/desktop/electron/main/mcp.ts); standard output
 * carries the protocol and nothing else, so what the command says goes to standard error. */
import { statSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { analyze, MCP_FILE_INSTRUCTIONS, MCP_FILE_TOOLS, mcpRead, render, type McpContext, type Project } from '@mimir/core';

export interface McpServeOptions {
  /** the project of the files given, read from disk (it throws when a file cannot be read) */
  load: () => Project;
  /** the files it is read from: changed on disk, the project is read and analysed again */
  paths: string[];
  /** a project file's name and folder, as project_overview says them (null: files with no project) */
  home: { name: string; dir: string } | null;
  version: string;
  /** what the command says (standard error) */
  err: (s: string) => void;
  /** the streams of the protocol (the process's own when not given) */
  stdin?: Readable;
  stdout?: Writable;
}

/** the server run until the client closes its end; the command's exit code */
export function serveMcp(o: McpServeOptions): Promise<number> {
  const stampOf = () => o.paths.map(p => { try { const s = statSync(p); return `${s.mtimeMs}:${s.size}`; } catch { return 'gone'; } }).join('|');
  // (read now, so that a file that cannot be read stops the command; analysed when first asked for)
  let project = o.load(), stamp = stampOf(), ctx: McpContext | null = null;
  const context = (): McpContext => {
    const now = stampOf();
    if (now !== stamp) { project = o.load(); stamp = now; ctx = null; }
    if (!ctx) { const A = analyze(project); ctx = { project, A, R: render(A, project), S: A.S, home: o.home }; }
    return ctx;
  };
  const schemas = MCP_FILE_TOOLS.map(t => fromJsonSchema(t.inputSchema as Parameters<typeof fromJsonSchema>[0]));
  const quiet = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
  const server = () => {
    const s = new McpServer({ name: 'mimir', title: 'Mimir Studio (command line)', version: o.version }, { instructions: MCP_FILE_INSTRUCTIONS, logger: quiet });
    MCP_FILE_TOOLS.forEach((t, i) => {
      s.registerTool(t.name, { title: t.title, description: t.description, inputSchema: schemas[i], annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }, args => {
        let a: { text: string; isError?: boolean };
        try { a = mcpRead(context(), t.name, args); } catch (e) { a = { text: `The files could not be read: ${e instanceof Error ? e.message : String(e)}`, isError: true }; }
        return { content: [{ type: 'text' as const, text: a.text }], ...(a.isError ? { isError: true } : {}) };
      });
    });
    return s;
  };
  const stdin = o.stdin ?? process.stdin, stdout = o.stdout ?? process.stdout;
  return new Promise<number>(done => {
    const handle = serveStdio(server, { transport: new StdioServerTransport(stdin, stdout), onerror: e => o.err(`mimir mcp: ${e.message}`) });
    o.err(`mimir mcp: serving ${o.paths.length === 1 ? o.paths[0] : `${o.paths.length} files`} over stdio (${MCP_FILE_TOOLS.length} tools that read; nothing is changed). It ends when the client closes it.`);
    let ended = false;
    const end = () => { if (ended) return; ended = true; void handle.close().catch(() => undefined).then(() => done(0)); };
    stdin.once('end', end);
    stdin.once('close', end);
  });
}
