import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  // @mimir/core and @mimir/sindri ship TypeScript sources: bundle them into the executable; and the MCP SDK with its
  // zod (mimir mcp), so that an AI client can start dist/index.js from anywhere
  noExternal: ['@mimir/core', '@mimir/sindri', /^@modelcontextprotocol\//, 'zod'],
  banner: { js: '#!/usr/bin/env node' },
  clean: true,
});
