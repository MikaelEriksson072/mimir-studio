/* =====================================================================
 * The list of a project's breakpoints (spec 13.2e): every place Mimir's debugger stops at, in one list. Three kinds:
 * a breakpoint on an instruction (Project.breakpoints, with its condition), memory whose access stops the run
 * (Project.accessStops), and a breakpoint in the 1541's code (Project.driveBreaks).
 *
 * Each can have a name of the user's and be switched off without being removed (Project.breakInfo, by the stop's key):
 * one that is off stays in the list and in the listing, and no debugger stops at it.
 * ===================================================================== */
import type { BreakCond } from './break-cond';
import { tidyCond } from './break-cond';
import type { AccessStop, Addr, Project } from './types';

/** What the user said of one stop: its name, and that it is switched off. Missing: no name, on. */
export interface BreakInfo { name?: string; off?: boolean }

export type BreakKind = 'code' | 'access' | 'drive';

/** the longest name a stop is kept with */
export const BREAK_NAME_MAX = 60;

/** the key of a breakpoint on an instruction (its address, as breakConds has it) */
export const breakKey = (a: Addr): string => String(a);
/** the key of memory whose access stops the run */
export const accessKey = (s: Pick<AccessStop, 'start' | 'end'>): string => `a${s.start}-${s.end}`;
/** the key of a breakpoint in the drive's code */
export const driveKey = (a: number): string => `d${a}`;

/** One row of the list. `end` is exclusive (a breakpoint's is its address + 1). */
export interface BreakRow {
  key: string; kind: BreakKind; addr: number; end: number;
  /** memory whose access stops the run: which access */
  on?: AccessStop['on'];
  /** the user's name ('' when it has none), and whether it is switched off */
  name: string; off: boolean;
  /** a breakpoint's condition (null: it stops every time) */
  cond: BreakCond | null;
}

type Stops = Pick<Project, 'breakpoints' | 'accessStops' | 'driveBreaks' | 'breakConds' | 'breakInfo'>;

/** The project's stops in the list's order: the breakpoints by address, then the stops on access, then the drive's. */
export function breakRows(p: Stops): BreakRow[] {
  const info = p.breakInfo ?? {};
  const of = (key: string) => ({ name: info[key]?.name ?? '', off: !!info[key]?.off });
  return [
    ...[...(p.breakpoints ?? [])].sort((a, b) => a - b).map((a): BreakRow => ({ key: breakKey(a), kind: 'code', addr: a, end: a + 1, ...of(breakKey(a)), cond: tidyCond(p.breakConds?.[a]) })),
    ...[...(p.accessStops ?? [])].sort((a, b) => a.start - b.start || a.end - b.end).map((s): BreakRow => ({ key: accessKey(s), kind: 'access', addr: s.start, end: s.end, on: s.on, ...of(accessKey(s)), cond: null })),
    ...[...(p.driveBreaks ?? [])].sort((a, b) => a - b).map((a): BreakRow => ({ key: driveKey(a), kind: 'drive', addr: a, end: a + 1, ...of(driveKey(a)), cond: null })),
  ];
}

/** The stops a debugger stops at: the project's without those switched off. */
export function liveBreaks(p: Stops): { breakpoints: Addr[]; accessStops: AccessStop[]; driveBreaks: number[] } {
  const info = p.breakInfo ?? {}, on = (key: string) => !info[key]?.off;
  return {
    breakpoints: (p.breakpoints ?? []).filter(a => on(breakKey(a))),
    accessStops: (p.accessStops ?? []).filter(s => on(accessKey(s))),
    driveBreaks: (p.driveBreaks ?? []).filter(a => on(driveKey(a))),
  };
}

/** a name as it is kept: one line, trimmed, no longer than BREAK_NAME_MAX */
export const tidyBreakName = (name: string | null | undefined): string => (name ?? '').replace(/\s+/g, ' ').trim().slice(0, BREAK_NAME_MAX);

/**
 * What is kept of `info` for the stops the project has: a stop that is gone takes its name with it, and an entry with
 * nothing in it is none. Undefined: nothing to keep.
 */
export function tidyBreakInfo(p: Stops, info: Readonly<Record<string, BreakInfo>> | undefined = p.breakInfo): Record<string, BreakInfo> | undefined {
  if (!info) return undefined;
  const out: Record<string, BreakInfo> = {};
  const keep = (key: string) => {
    const i = info[key]; if (!i || typeof i !== 'object') return;
    const name = tidyBreakName(typeof i.name === 'string' ? i.name : ''), off = i.off === true;
    if (name || off) out[key] = { ...(name ? { name } : {}), ...(off ? { off } : {}) };
  };
  for (const a of p.breakpoints ?? []) keep(breakKey(a));
  for (const s of p.accessStops ?? []) keep(accessKey(s));
  for (const a of p.driveBreaks ?? []) keep(driveKey(a));
  return Object.keys(out).length ? out : undefined;
}

/** `info` with the stop `key` changed (a name of '' is none; `off` false is on). Undefined: nothing left. */
export function withBreakInfo(info: Readonly<Record<string, BreakInfo>> | undefined, key: string, change: BreakInfo): Record<string, BreakInfo> | undefined {
  const was = info?.[key] ?? {};
  const name = 'name' in change ? tidyBreakName(change.name) : was.name ?? '', off = 'off' in change ? !!change.off : !!was.off;
  const { [key]: _, ...rest } = info ?? {};
  const out = name || off ? { ...rest, [key]: { ...(name ? { name } : {}), ...(off ? { off } : {}) } } : rest;
  return Object.keys(out).length ? out : undefined;
}

/** a row's place as text: `$0810`, a range `$d020-$d021`, a drive's `$0500` */
export const breakSpan = (r: Pick<BreakRow, 'addr' | 'end'>, hex: (a: number) => string): string => `$${hex(r.addr)}${r.end - r.addr > 1 ? `-$${hex(r.end - 1)}` : ''}`;

/**
 * Whether a row matches what is typed in the list's filter: every word of it is in the row's name, its address (with
 * or without the $), its place in words (`where`: the label, the instruction), its condition or its kind.
 */
export function breakMatches(r: BreakRow, q: string, where = ''): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hex = r.addr.toString(16).padStart(4, '0');
  const kind = r.kind === 'code' ? 'breakpoint code' : r.kind === 'drive' ? 'drive 1541' : `access ${r.on === 'access' ? 'read write' : 'write'}`;
  const text = `${r.name} $${hex} ${where} ${r.cond?.when ?? ''} ${r.cond?.every ? `every ${r.cond.every}` : ''} ${kind} ${r.off ? 'off' : 'on'}`.toLowerCase();
  return words.every(w => text.includes(w));
}
