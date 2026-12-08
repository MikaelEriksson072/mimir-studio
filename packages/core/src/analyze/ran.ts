/* 8.11j the analysis seeded from a run: the project's runs (Project.ran) taken in, and what came of them */
import { RAN_READ, RAN_START, type Addr, type RanInfo } from '../types';
import { runSeedText } from '../runseed';
import { $4 } from '../util/hex';
import type { Ctx } from './context';

/** What of the seed was taken: the starts, those left out, the bytes only read. */
export interface RanTaken { starts: number; left: number; read: number }

/**
 * The project's runs into `ctx.ranAt` (after the files are loaded and the user's overrides applied): a start where the
 * byte is the opcode that ran, in a file and not where the user marked anything but code; a byte only read where a
 * file has it and the user marked nothing (the user's code is the user's word). Null without a seed.
 */
export function seedRun(ctx: Ctx): RanTaken | null {
  const seed = ctx.project.ran;
  if (!seed || (!seed.starts.length && !seed.read.length)) return null;
  const { mem, ov, loaded, forcedData } = ctx, at = new Uint8Array(0x10000);
  const taken: RanTaken = { starts: 0, left: 0, read: 0 };
  for (const v of seed.starts) {
    const a = v >> 8;
    if (a > 0xffff || !loaded(a) || mem[a] !== (v & 0xff) || forcedData(a)) { taken.left++; continue; }
    at[a] = RAN_START; taken.starts++;
  }
  for (const [s, e] of seed.read) for (let a = s; a < e && a < 0x10000; a++) if (loaded(a) && !ov[a] && !at[a]) { at[a] = RAN_READ; taken.read++; }
  ctx.ranAt = at;
  return taken;
}

/** What came of the seed (AnalysisResult.ran), and a line in the log that says it. */
export function ranResult(ctx: Ctx, taken: RanTaken | null): RanInfo | null {
  const at = ctx.ranAt;
  if (!at || !taken) return null;
  const { insLen, entryKind, L } = ctx;
  let ran = 0;
  for (let a = 0; a < 0x10000; a++) if (at[a] & RAN_START && insLen[a]) ran++;
  const roots = [...entryKind].filter(([a, k]) => k === 'ran' && insLen[a]).map(([a]) => a).sort((x, y) => x - y);
  const list = (xs: Addr[]) => `${xs.slice(0, 6).map($4).join(', ')}${xs.length > 6 ? ', …' : ''}`;
  const stops = [...new Set(ctx.ranStops)].sort((x, y) => x - y);
  const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const who = runSeedText(ctx.project.ran!);
  L('info', `Taken from ${who}: ${ran} of the ${s(taken.starts, 'instruction start')} that ran ${ran === 1 ? 'is' : 'are'} code`
    + `${roots.length ? ` (${roots.length} where nothing traced leads: ${list(roots)})` : ''}`
    + `${taken.read ? `, and ${s(taken.read, 'byte')} it only read stay data${stops.length ? `: ${s(stops.length, 'code path')} stopped before them (${list(stops)})` : ''}` : ''}`
    + `${taken.left ? `. ${s(taken.left, 'start')} left out: the bytes there are not the ones that ran any more, or you marked them` : ''}`, roots[0] ?? null, 'run');
  return { who, at, starts: taken.starts, left: taken.left, read: taken.read, roots, ran };
}
