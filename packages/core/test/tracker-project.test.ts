/* A SidTracker project in its project file (spec 10.11), and what the MCP tools say of one. */
import { describe, expect, it } from 'vitest';
import { analyze, createProject, deserializeProject, mcpAnnotatePlan, mcpRead, render, serializeProject, trackerInfo, type McpContext, type TrackerProjectInfo } from '../src';

const tracker: TrackerProjectInfo = { song: 'intro.mtrk', settings: { octave: 3, view: 'live' }, songs: { 'intro.mtrk': { ranges: { 0: { from: 4, to: 8 } }, muted: 2, armed: 0, transpose: 0 }, 'menu.mtrk': { muted: 0 } } };

describe('a SidTracker project', () => {
  it('goes through its project file, with nothing in it that says nothing', () => {
    const p = createProject({ name: 'music', files: [], tracker }), q = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(q.tracker).toEqual({ song: 'intro.mtrk', settings: { octave: 3, view: 'live' }, songs: { 'intro.mtrk': { ranges: { 0: { from: 4, to: 8 } }, muted: 2 } } });
    expect(trackerInfo({ song: null, settings: {}, songs: {} })).toEqual({});
  });
  it('is one with nothing said of it too, and another project is none', () => {
    const round = (t?: TrackerProjectInfo) => deserializeProject(JSON.parse(JSON.stringify(serializeProject(createProject({ files: [], ...(t ? { tracker: t } : {}) })))));
    expect(round({}).tracker).toEqual({}); expect(round().tracker ?? null).toBeNull();
  });
  it('is said to be one to an AI client, which has nothing to annotate in it', () => {
    const project = createProject({ name: 'music', files: [], tracker }), A = analyze(project), ctx: McpContext = { project, A, R: render(A, project), S: A.S, home: { dir: 'C:\\music', file: 'C:\\music\\music.mimir', name: 'music' } };
    expect(mcpRead(ctx, 'project_overview', {}).text).toMatch(/Kind: a SidTracker project[^]*Song that is open: intro\.mtrk/);
    expect(mcpAnnotatePlan(ctx, { changes: [{}] })).toMatchObject({ error: expect.stringContaining('SidTracker project') });
  });
});
