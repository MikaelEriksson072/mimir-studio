/* SidTracker's MCP tools in the real app (spec 13.11): an AI client (the official MCP client) composes a tune: its
 * instruments, patterns and scenes are shown to the user first and made as one step that can be undone; it is measured,
 * played, saved, exported and put in the library; and a client that is to read only changes nothing. The user:
 * "integrera SidTracker med mcp alla grundläggande funktioner. Inklusive skapa music och instrument." */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { readSong } from '@mimir/core';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { stubDialogs, toast, waitForListing } from './helpers';

/** a port nothing listens on */
const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
interface PageApi { mcpStatus(): Promise<McpStatus> }
/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
interface Content { type: string; text?: string }

const TUNE = {
  reason: 'A short tune in D minor, as you asked',
  song: { title: 'Bifrost', author: 'e2e', bpm: 125 },
  instruments: [
    { number: '01', from: 'Bass with kick', name: 'Bass' },
    { number: '02', from: 'Minor chord' },
    { number: '03', name: 'Tune', attack: 1, decay: 8, sustain: 10, release: 9, steps: [{ wave: 'pulse' }], pulse: { points: [[0, 1200], [60, 2800], [120, 1200]], loop: 1 }, vibrato: { speed: 3, depth: 4, delay: 16 } },
  ],
  patterns: [
    { number: 1, name: 'Bass', instrument: '01', notes: '0: D-2 . . . | D-2 . . . | A-2 . . . | D-2 . . .\n16: C-2 . . . | C-2 . . . | G-2 . . . | C-2 . . .' },
    { number: 2, name: 'Chords', instrument: '02', notes: '0: D-4 .*15\n16: C-4 .*15' },
    { number: 3, name: 'Tune', instrument: '03', notes: '0: A-4 . . . | D-5 . . . | F-5 . E-5 . | D-5 . . .\n16: C-5 .*7 | = .*7' },
  ],
  scenes: [{ number: 1, name: 'Intro', voices: [1, 2], rows: 32 }, { number: 2, name: 'Verse', voices: [1, 2, 3] }],
  order: [1, 2, 2],
};

test('MCP: an AI client composes in SidTracker: shown first, made in one step, measured, played, saved and exported', async ({ app, page, userData }) => {
  test.setTimeout(180_000);
  await waitForListing(page);
  const port = await freePort();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const access = async (to: 'read' | 'ask' | 'write', on = false) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'MCP', exact: true }).click();
    if (on) { await settings.getByLabel('Let AI clients on this computer connect (MCP server)').check(); await settings.getByLabel('Port').fill(String(port)); }
    await settings.getByLabel('What clients may do').selectOption(to);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  await access('ask', true);
  await expect(page.getByRole('button', { name: 'MCP server', exact: true })).toHaveAttribute('data-state', 'on');
  const status = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }), content = (r.content ?? []) as Content[];
    return { text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'), isError: !!r.isError };
  };
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the song in SidTracker' });
  const bar = page.getByRole('toolbar', { name: 'The song' }), title = bar.getByRole('button', { name: /^Song info: / });
  const stop = bar.getByRole('button', { name: 'Stop', exact: true }), start = bar.getByRole('button', { name: 'Play', exact: true });

  await test.step('the six tools are listed, and the song and the sounds are read though the tab was never shown', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).slice(20, 26)).toEqual(['tracker_song', 'tracker_sounds', 'tracker_edit', 'tracker_listen', 'tracker_play', 'tracker_file']);
    expect(tools.filter(t => t.name.startsWith('tracker_') && t.annotations?.readOnlyHint).map(t => t.name)).toEqual(['tracker_song', 'tracker_sounds', 'tracker_listen']);
    const r = await call('tracker_song');
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('A song with no title. It has no file.');
    expect(r.text).toContain('Scenes (1), in the order they play:\n1 "Scene 1": 64 rows, patterns 1  -  -');
    expect((await call('tracker_sounds')).text).toContain('- Bass with kick: ');
    await expect(bar).toBeHidden();
  });

  await test.step('what is wrong in a call is all said, and the user is not asked', async () => {
    const r = await call('tracker_edit', { ...TUNE, order: [1, 9], instruments: [{ number: '01', from: 'Tuba' }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^Nothing was changed: \d+ things are wrong in the call/);
    expect(r.text).toContain('there is no ready-made sound called "Tuba"');
    expect(r.text).toContain('order: there is no scene 9');
    await expect(approve).toBeHidden();
    // (what the schema does not know is refused before Mimir has it)
    expect((await call('tracker_edit', { tempo: 5 }).catch((e: Error) => ({ text: e.message, isError: true }))).isError).toBe(true);
  });

  await test.step('declined, nothing is made', async () => {
    const asked = call('tracker_edit', TUNE);
    await expect(approve).toBeVisible();
    await expect(approve).toContainText('e2e-client 1.0 asks to change the song in SidTracker');
    await expect(approve.locator('q')).toHaveText('A short tune in D minor, as you asked');
    const rows = approve.getByRole('list', { name: 'Changes' }).getByRole('listitem');
    await expect(rows).toHaveCount(10);
    await expect(rows.nth(0)).toHaveText('Song: title "Bifrost", author "e2e"');
    await expect(rows.nth(2)).toContainText('Instrument 02: new, "Minor chord", the ready-made Minor chord');
    await expect(rows.nth(9)).toHaveText('The scenes in this order: 1, 2, 2');
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    await shot(page, 'mcp-tracker-approve');
    await page.keyboard.press('Escape');
    const r = await asked;
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^The user declined it in Mimir: nothing was changed\./);
    expect((await call('tracker_song')).text).toContain('A song with no title');
  });

  await test.step('applied, the tune is in SidTracker, and is one step to undo', async () => {
    const asked = call('tracker_edit', TUNE);
    await approve.getByRole('button', { name: 'Apply' }).click();
    const r = await asked;
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('- Pattern 3: new "Tune", 32 rows with 6 notes');
    expect(r.text).toContain('instruments 01 Bass, 02 Minor chord, 03 Tune; patterns 1 to 3; scenes 1 Intro, 2 Verse, 3 Verse 2');
    await expect(toast(page, /^e2e-client 1\.0 made 10 changes to the song in SidTracker over MCP/)).toBeVisible();
    await expect(title).toHaveAccessibleName(/^Song info: Bifrost/);
    await expect(page.getByRole('group', { name: /^Scene 1, 32 rows/ })).toContainText('D-2 01');
    await shot(page, 'mcp-tracker-made');
    await page.keyboard.press('Control+z');
    await expect(title).not.toHaveAccessibleName(/^Song info: Bifrost/);
    await page.keyboard.press('Control+y');
    await expect(title).toHaveAccessibleName(/^Song info: Bifrost/);
    const song = (await call('tracker_song', { scene: 2, instruments: ['03'] })).text;
    expect(song).toContain('What sounds at each beat (voice 1, voice 2, voice 3):\n 0: D-2  D-4  A-4\n 4: D-2  D-4  D-5');
    expect(song).toContain('"vibrato": {"speed":3,"depth":4,"delay":16}');
  });

  await test.step('it is measured, which the user does not hear', async () => {
    const r = await call('tracker_listen', { scene: 2 });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toMatch(/^Scene 2 "Verse" played by itself: 3\.8 s, -\d+ dB in all/);
    expect(r.text).toMatch(/- voice 3, pattern 3: 6 notes, -\d+ dB/);
    expect(r.text).not.toContain('as good as silent');
    expect((await call('tracker_listen', { instrument: '03', note: 'A-4' })).text).toMatch(/^Instrument 03 "Tune" at A-4, held 500 ms: at its loudest -\d+ dB/);
    expect((await call('tracker_listen')).text).toContain('3 "Verse 2": 3.8 s, -');
    expect((await call('tracker_listen', { scene: 9 })).text).toBe('There is no scene 9: the song has 1 to 3.');
    await expect(start).toBeVisible();
  });

  await test.step('it plays to the user, a scene round and round with one voice, and is stopped', async () => {
    const r = await call('tracker_play', { do: 'loop', scene: 2, voices: [3] });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('Scene 2 of Bifrost plays to the user round and round, only voice 3');
    await expect(stop).toBeVisible();
    expect((await call('tracker_song')).text).toContain('Playing: one scene round and round, now in scene 2');
    expect((await call('tracker_play', { do: 'stop' })).text).toBe('Stopped: one scene round and round was playing, in scene 2.');
    await expect(start).toBeVisible();
    expect((await call('tracker_play', { do: 'song' })).text).toBe('Bifrost plays to the user from its start: 0:11 in all, then on from scene 1 until it is stopped ("stop").');
    await call('tracker_play', { do: 'stop' });
    expect((await call('tracker_play', { do: 'note', sound: 'Kick' })).text).toBe('Played Kick to the user, for 600 ms.');
    expect((await call('tracker_play', { do: 'song', voices: [5] })).isError).toBe(true);
  });

  const mtrk = join(userData, 'Bifrost.mtrk'), sid = join(userData, 'Bifrost.sid');
  await test.step('it is saved where the user says, and over its file when they allow it', async () => {
    await stubDialogs(app, { save: mtrk });
    const first = await call('tracker_file', { do: 'save' });
    expect(first.text).toContain('Saved Bifrost in ');
    expect(readSong(readFileSync(mtrk, 'utf8')).scenes.map(s => s.name)).toEqual(['Intro', 'Verse', 'Verse 2']);
    expect((await call('tracker_file', { do: 'save' })).text).toContain('Bifrost is saved already');
    const louder = call('tracker_edit', { instruments: [{ number: '03', sustain: 12 }] });
    await expect(approve.getByRole('listitem')).toHaveText(['Instrument 03 "Tune": ADSR 1 8 12 9 (1 8 10 9 before)']);
    await approve.getByRole('button', { name: 'Apply' }).click();
    expect((await louder).isError).toBe(false);
    const again = call('tracker_file', { do: 'save', reason: 'The tune is louder' });
    await expect(approve).toContainText('asks to save "Bifrost" over its file');
    await shot(page, 'mcp-tracker-save');
    await approve.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await again).isError).toBe(false);
    expect(readSong(readFileSync(mtrk, 'utf8')).instruments[2].sr).toBe(0xc9);
  });

  await test.step('it is exported as a .sid, and put in the library', async () => {
    await stubDialogs(app, { save: sid });
    const r = await call('tracker_file', { do: 'export' });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('Exported ');
    const head = readFileSync(sid);
    expect(head.subarray(0, 4).toString('latin1')).toBe('PSID');
    expect(head.subarray(0x16, 0x16 + 7).toString('latin1')).toBe('Bifrost');
    const asked = call('tracker_file', { do: 'library' });
    await expect(approve).toContainText('asks to add "Bifrost" to your library in Mimir');
    await approve.getByRole('button', { name: 'Add', exact: true }).click();
    expect((await asked).text).toMatch(/^Added to the library: /);
    const lib = join(userData, 'library', 'SIDs');
    expect(existsSync(lib) ? readdirSync(lib) : []).toHaveLength(1);
  });

  await test.step('a client that may change without asking does so at once, but a song that is not saved is asked about', async () => {
    await access('write');
    const r = await call('tracker_edit', { patterns: [{ number: 3, at: 24, notes: 'G-5:03 . . .' }] });
    expect(r.isError, r.text).toBe(false);
    await expect(approve).toBeHidden();
    const asked = call('tracker_file', { do: 'new' });
    const save = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Bifrost' });
    await expect(save).toBeVisible();
    await shot(page, 'mcp-tracker-new');
    await save.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(await asked).toEqual({ isError: true, text: 'The user kept the song that is open, "Bifrost": nothing was changed.' });
    await expect(title).toHaveAccessibleName(/^Song info: Bifrost/);
  });

  await test.step('a set the user records live is not stopped or played over, and is theirs to end', async () => {
    const live = page.getByRole('region', { name: 'Live', exact: true });
    await page.keyboard.press('Shift+F3');
    await page.keyboard.press('F4');
    await expect(live.getByRole('button', { name: 'Stop recording the set' })).toBeVisible();
    await page.keyboard.press('Space');
    for (const [tool, args] of [['tracker_play', { do: 'song' }], ['tracker_play', { do: 'stop' }], ['tracker_play', { do: 'note', sound: 'Kick' }], ['tracker_file', { do: 'demo' }]] as const) {
      const r = await call(tool, args);
      expect(r.isError).toBe(true); expect(r.text).toMatch(/^The user is recording a set in SidTracker/);
    }
    await page.keyboard.press('F4');
    await expect(live.getByRole('button', { name: 'Record the set' })).toBeVisible();
    // (the music goes on after it: it is not played over, but a client may be asked to stop it)
    expect((await call('tracker_play', { do: 'song' })).text).toMatch(/^The user is playing live in SidTracker/);
    expect((await call('tracker_play', { do: 'stop' })).text).toMatch(/^Stopped: clips, live was playing/);
    await expect(live.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press('F3');
  });

  await test.step('a client that is to read only reads and measures, and does nothing', async () => {
    await access('read');
    for (const [tool, args] of [['tracker_edit', { song: { title: 'Other' } }], ['tracker_play', { do: 'song' }], ['tracker_file', { do: 'new' }]] as const) {
      const r = await call(tool, args);
      expect(r.isError, tool).toBe(true); expect(r.text, tool).toContain('Mimir is set to let MCP clients read only');
    }
    await expect(title).toHaveAccessibleName(/^Song info: Bifrost/);
    await expect(start).toBeVisible();
    expect((await call('tracker_song')).isError).toBe(false);
    expect((await call('tracker_listen', { sound: 'Kick' })).isError).toBe(false);
  });
  await client.close();
});
