/* Writes docs/scripting-api.md, the reference of what a JavaScript script is given, from what the script editor
 * suggests (src/lib/guide.ts apiReference). `pnpm --filter @mimir/desktop docs:api`; test/guide.test.ts says when it
 * is out of date. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apiReference } from '../src/lib/guide';

const file = join(__dirname, '..', '..', '..', 'docs', 'scripting-api.md');
writeFileSync(file, apiReference());
console.log(`wrote ${file}`);
