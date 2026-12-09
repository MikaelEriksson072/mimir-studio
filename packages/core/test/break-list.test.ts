/* The list of a project's breakpoints (spec 13.2e): every stop of the debugger's as a row, the names and the switches
 * kept by the stop's key, and what a debugger stops at (the stops that are on). */
import { describe, expect, it } from 'vitest';
import { accessKey, BREAK_NAME_MAX, breakKey, breakMatches, breakRows, breakSpan, createProject, deserializeProject, driveKey, h4, liveBreaks, serializeProject, tidyBreakInfo, tidyBreakName, watchedStops, watchpoints, withBreakInfo, type Project } from '../src';
import { fromSource } from './helpers/programs';

const prg = fromSource('p.prg', '.pc = $c000\n lda #1\n sta $d020\n rts\n');
const project = (more: Partial<Project> = {}): Project => ({
  ...createProject({ name: 'p', files: [prg] }),
  breakpoints: [0xc005, 0xc000], breakConds: { 0xc000: { when: 'a == 1', every: 4 } },
  accessStops: [{ start: 0xd020, end: 0xd022, on: 'write' }, { start: 0xfb, end: 0xfc, on: 'access' }], driveBreaks: [0x0500],
  breakInfo: { [breakKey(0xc000)]: { name: 'The start' }, [breakKey(0xc005)]: { off: true }, [accessKey({ start: 0xd020, end: 0xd022 })]: { name: 'Border', off: true }, [driveKey(0x0500)]: { name: 'Drive code' } },
  ...more,
});

describe('the list of breakpoints', () => {
  it('has a row for every stop: the breakpoints by address, then the stops on access, then the drive\'s', () => {
    const rows = breakRows(project());
    expect(rows.map(r => [r.kind, r.key, breakSpan(r, h4), r.name, r.off])).toEqual([
      ['code', '49152', '$c000', 'The start', false],
      ['code', '49157', '$c005', '', true],
      ['access', 'a251-252', '$00fb', '', false],
      ['access', 'a53280-53282', '$d020-$d021', 'Border', true],
      ['drive', 'd1280', '$0500', 'Drive code', false],
    ]);
    expect(rows[0].cond).toEqual({ when: 'a == 1', every: 4 });
    expect(rows[1].cond).toBeNull();
    expect(rows[3].on).toBe('write');
    expect(breakRows({})).toEqual([]);
  });

  it('gives a debugger the stops that are on', () => {
    expect(liveBreaks(project())).toEqual({ breakpoints: [0xc000], accessStops: [{ start: 0xfb, end: 0xfc, on: 'access' }], driveBreaks: [0x0500] });
    // (with none switched off: every one, as the project has them)
    const p = project({ breakInfo: undefined });
    expect(liveBreaks(p)).toEqual({ breakpoints: p.breakpoints, accessStops: p.accessStops, driveBreaks: p.driveBreaks });
  });

  it('changes a stop\'s name and its switch, and keeps nothing for a stop with neither', () => {
    let info = withBreakInfo(undefined, '49152', { name: '  The   start \n' });
    expect(info).toEqual({ 49152: { name: 'The start' } });
    info = withBreakInfo(info, '49152', { off: true });
    expect(info).toEqual({ 49152: { name: 'The start', off: true } });
    info = withBreakInfo(info, '49152', { name: '' });
    expect(info).toEqual({ 49152: { off: true } });
    expect(withBreakInfo(info, '49152', { off: false })).toBeUndefined();
    expect(tidyBreakName('x'.repeat(200))).toHaveLength(BREAK_NAME_MAX);
  });

  it('lets a stop that is removed take its name with it', () => {
    const p = project();
    expect(tidyBreakInfo({ ...p, breakpoints: [0xc000], driveBreaks: undefined })).toEqual({ 49152: { name: 'The start' }, 'a53280-53282': { name: 'Border', off: true } });
    expect(tidyBreakInfo({ ...p, breakpoints: undefined, accessStops: undefined, driveBreaks: undefined })).toBeUndefined();
    // (what a hand wrote into the file: no stop has it, or it says nothing)
    expect(tidyBreakInfo({ breakpoints: [1, 2], breakInfo: { 1: { name: '   ' }, 2: { off: false }, 3: { name: 'gone' } } })).toBeUndefined();
  });

  it('has the watchpoints as rows: what stops at each, its condition, and the bytes of the watch list that have none', () => {
    const p = project({
      accessStops: [{ start: 0xd020, end: 0xd022, on: 'change', when: 'value == 5', every: 2 }, { start: 0xfb, end: 0xfc, on: 'read' }, { start: 0x0400, end: 0x0428, on: 'none' }],
      watches: [0xfb, 0xfd],
      breakInfo: { [accessKey({ start: 0xfd, end: 0xfe })]: { name: 'Pointer high', off: true }, [accessKey({ start: 0xfb, end: 0xfc })]: { off: true } },
    });
    expect(watchpoints(p)).toEqual([{ start: 0xfb, end: 0xfc, on: 'read' }, { start: 0xfd, end: 0xfe, on: 'none' }, { start: 0x0400, end: 0x0428, on: 'none' }, { start: 0xd020, end: 0xd022, on: 'change', when: 'value == 5', every: 2 }]);
    const rows = breakRows(p).filter(r => r.kind === 'access');
    expect(rows.map(r => [breakSpan(r, h4), r.on, r.off, r.name, r.cond, !!r.listed])).toEqual([
      ['$00fb', 'read', true, '', null, true],
      // (one that never stops has nothing to switch off: the watch list's byte with no stop of its own, and a range)
      ['$00fd', 'none', false, 'Pointer high', null, true],
      ['$0400-$0427', 'none', false, '', null, false],
      ['$d020-$d021', 'change', false, '', { when: 'value == 5', every: 2 }, false],
    ]);
    // what a debugger stops at: the ones that are on and stop
    expect(liveBreaks(p).accessStops).toEqual([{ start: 0xd020, end: 0xd022, on: 'change', when: 'value == 5', every: 2 }]);
    // what a run follows: all of them, the one that is off as one that never stops
    expect(watchedStops(p).map(s => [s.start, s.on])).toEqual([[0xfb, 'none'], [0xfd, 'none'], [0x0400, 'none'], [0xd020, 'change']]);
    // a watched byte's name stays while the byte is watched, and goes with it
    expect(tidyBreakInfo(p)).toMatchObject({ 'a253-254': { name: 'Pointer high', off: true } });
    expect(tidyBreakInfo({ ...p, watches: [0xfb] })).toEqual({ 'a251-252': { off: true } });
    expect(breakMatches(rows[1], 'watched only')).toBe(true);
    expect(breakMatches(rows[1], 'off')).toBe(false);
    expect(breakMatches(rows[3], 'watchpoint change value == 5')).toBe(true);
  });

  it('filters by name, address, place, condition and kind', () => {
    const [start, second, zp, border, drive] = breakRows(project());
    expect(breakMatches(start, '')).toBe(true);
    expect(breakMatches(start, 'the START')).toBe(true);
    expect(breakMatches(start, '$c000')).toBe(true);
    expect(breakMatches(start, 'c000')).toBe(true);
    expect(breakMatches(second, 'c000')).toBe(false);
    expect(breakMatches(second, 'init', 'init+5 sta $d020')).toBe(true);
    expect(breakMatches(start, 'a == 1')).toBe(true);
    expect(breakMatches(second, 'off')).toBe(true);
    expect(breakMatches(zp, 'access read')).toBe(true);
    expect(breakMatches(border, 'border write')).toBe(true);
    expect(breakMatches(drive, '1541')).toBe(true);
    expect(breakMatches(drive, 'border')).toBe(false);
  });

  it('is kept in the project file, without what no stop has', () => {
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(project({ breakInfo: { ...project().breakInfo, 4096: { name: 'no such breakpoint' } } })))));
    expect(back.breakInfo).toEqual(project().breakInfo);
    expect(breakRows(back)).toEqual(breakRows(project()));
    expect(serializeProject(createProject({ name: 'p', files: [prg] }))).not.toHaveProperty('breakInfo');
  });
});
