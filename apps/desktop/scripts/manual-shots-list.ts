/* The user manual's pictures: one file a part in scripts/manual-shots/, named as its part in docs/manual
 * (scripts/manual-shots.ts makes them). */
import type { Shot } from './manual-shots';
import { SHOTS as p01 } from './manual-shots/01-getting-started';
import { SHOTS as p02 } from './manual-shots/02-opening-files';
import { SHOTS as p03 } from './manual-shots/03-listing';
import { SHOTS as p04 } from './manual-shots/04-side-panel-inspector';
import { SHOTS as p05 } from './manual-shots/05-graphics-memory-library';
import { SHOTS as p06 } from './manual-shots/06-unpack-pack';
import { SHOTS as p07 } from './manual-shots/07-export-build';
import { SHOTS as p08 } from './manual-shots/08-debugger';
import { SHOTS as p09 } from './manual-shots/09-cheats';
import { SHOTS as p10 } from './manual-shots/10-assembler';
import { SHOTS as p11 } from './manual-shots/11-screen-editor';
import { SHOTS as p12 } from './manual-shots/12-file-manager';
import { SHOTS as p13 } from './manual-shots/13-c64-ultimate';
import { SHOTS as p14 } from './manual-shots/14-scripts';
import { SHOTS as p16 } from './manual-shots/16-ai-clients';
import { SHOTS as p17 } from './manual-shots/17-sidtracker';
import { SHOTS as p18 } from './manual-shots/18-paint';

export const SHOTS: Shot[] = [...p01, ...p02, ...p03, ...p04, ...p05, ...p06, ...p07, ...p08, ...p09, ...p10, ...p11, ...p12, ...p13, ...p14, ...p16, ...p17, ...p18];
