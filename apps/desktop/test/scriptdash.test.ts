import { describe, expect, it } from 'vitest';
import { JS_TEMPLATES, newScript, PY_TEMPLATES, SCRIPT_TEMPLATES, type Patch, type ScriptRun } from '@mimir/core';
import { ABOUT_MAX, byName, dashList, dashMatch, libFavKey, scriptAbout, scriptLibHit, scriptStatus, type RunSeen } from '../src/lib/scriptdash';

describe('what a script is for, read from the comment its code starts with (the dashboard\'s rows)', () => {
  it('reads line comments of each language, up to the first empty line or the code', () => {
    expect(scriptAbout('// Decrypts the level data\n// with the key at $0810.\n\n// (more)\nlda #1\n')).toBe('Decrypts the level data with the key at $0810.');
    expect(scriptAbout('; Clears the screen.\n        lda #$20\n')).toBe('Clears the screen.');
    expect(scriptAbout('\n\n# Lists the files of the disk.\nprint(disk.files)\n')).toBe('Lists the files of the disk.');
    expect(scriptAbout('/* Finds the texts\n * of the program. */\nconst a = 1;\n')).toBe('Finds the texts of the program.');
    expect(scriptAbout('/* One line. */ const a = 1;')).toBe('One line.');
  });

  it('is empty when the code starts with code', () => {
    expect(scriptAbout('        lda #0 // not a head comment\n        rts\n')).toBe('');
    expect(scriptAbout('')).toBe('');
  });

  it('leaves out a box\'s frame, the library\'s head line and a template\'s mark, and puts a colon after a heading', () => {
    expect(scriptAbout('// mimir-script {"name":"x"}\n// =====\n//  XOR with a key byte        Mimir template\n// -----\n//  Every byte is EORed.\n//\n//  Seen in:\n')).toBe('XOR with a key byte: Every byte is EORed.');
  });

  it('says something of every template and of a new script, in one line of a card\'s length at most', () => {
    for (const t of [...SCRIPT_TEMPLATES, ...JS_TEMPLATES, ...PY_TEMPLATES]) {
      const text = scriptAbout(t.source);
      expect(text, t.name).not.toBe('');
      expect(text, t.name).not.toMatch(/\n|Mimir template|={3,}/);
      expect(text.length, t.name).toBeLessThanOrEqual(ABOUT_MAX);
    }
    for (const code of [undefined, 'js', 'py'] as const) expect(scriptAbout(newScript([], [], 'id', 'kickass', code).source)).toMatch(/^script: .*runs in Mimir/);
    expect(scriptAbout(newScript([], [], 'id', '64tass').source)).toMatch(/^script: /);
  });
});

describe('a script\'s status on its card', () => {
  const sc = { id: 's1' };
  const ok = { ok: true, problems: [] };
  const run = (over: Partial<ScriptRun> = {}): RunSeen['run'] => ({ end: 'rts', at: 0xc010, instructions: 12, cycles: 40, ...over });
  const patch = (script: string, n: number, off = false): Patch => ({ id: `p${n}`, name: 'script', start: 0x900, end: 0x900 + n, bytes: new Uint8Array(n), source: '', script, ...(off ? { off: true } : {}) } as Patch);

  it('is ready before a run, and says safe mode', () => {
    expect(scriptStatus(sc, ok, undefined, [], false)).toEqual({ text: 'ready to run', tone: 'ready' });
    expect(scriptStatus({ ...sc, safe: true }, ok, undefined, [], false)).toEqual({ text: 'safe mode · ready to run', tone: 'ready' });
  });

  it('says running before anything else', () => {
    expect(scriptStatus(sc, { ok: false, problems: [{ level: 'error', msg: 'x', line: 1 }] }, undefined, [], true)).toEqual({ text: 'running…', tone: 'running' });
  });

  it('says the first error of a check that fails, with its line', () => {
    const check = { ok: false, problems: [{ level: 'warning' as const, msg: 'w' }, { level: 'error' as const, msg: 'Unknown symbol "x"', line: 3 }] };
    expect(scriptStatus(sc, check, { run: run() }, [patch('s1', 4)], false)).toEqual({ text: 'Line 3: Unknown symbol "x"', tone: 'bad' });
  });

  it('says how a run that ended badly ended', () => {
    const st = scriptStatus(sc, ok, { run: run({ end: 'jam', at: 0x1000 }) }, [], false);
    expect(st.tone).toBe('bad');
    expect(st.text).toContain('jammed at $1000');
    const err = scriptStatus(sc, ok, { run: run({ end: 'error', error: { msg: 'x is not defined', line: 2 }, js: true }) }, [], false);
    expect(err).toEqual({ text: 'Stopped with an error on line 2: x is not defined', tone: 'bad' });
  });

  it('counts the bytes of its changes that are on, and only its own', () => {
    expect(scriptStatus(sc, ok, { run: run() }, [patch('s1', 4), patch('s1', 2, true), patch('other', 9)], false)).toEqual({ text: '4 bytes changed in the program', tone: 'changed' });
    expect(scriptStatus(sc, ok, undefined, [patch('s1', 1)], false).text).toBe('1 byte changed in the program');
    expect(scriptStatus(sc, ok, { run: run() }, [patch('other', 9)], false)).toEqual({ text: 'ran: it changed none of the program\'s bytes', tone: 'ran' });
  });

  it('says what a run in safe mode would change', () => {
    expect(scriptStatus({ ...sc, safe: true }, ok, { run: run(), safe: true, would: [patch('s1', 4)] }, [], false)).toEqual({ text: 'safe mode: 4 bytes would change', tone: 'ran' });
    expect(scriptStatus(sc, ok, { run: run(), safe: true, would: [] }, [], false).text).toBe('ran in safe mode: it would change none of the program\'s bytes');
  });
});

describe('the dashboard\'s search', () => {
  it('wants each word in one of the row\'s texts, whatever the case', () => {
    expect(dashMatch('', 'a')).toBe(true);
    expect(dashMatch('  ', undefined)).toBe(true);
    expect(dashMatch('xor key', 'XOR key byte', 'Every byte EORed')).toBe(true);
    expect(dashMatch('xor python', 'XOR key byte', undefined, 'Python')).toBe(true);
    expect(dashMatch('xor disk', 'XOR key byte', 'Every byte EORed')).toBe(false);
  });
});

describe('the search of the library\'s list', () => {
  it('finds a script by its name and what it is for, else by its code too, and says which', () => {
    const texts = ['decrypt_xor', 'Decrypt a block XORed with one key byte', 'JavaScript'], code = 'for (let a = 0x0840; a < 0x0860; a++) mem[a] ^= 0x5a;';
    expect(scriptLibHit('', texts, code)).toBe('text');
    expect(scriptLibHit('XOR key', texts, code)).toBe('text');
    expect(scriptLibHit('javascript', texts, code)).toBe('text');
    expect(scriptLibHit('0x5a', texts, code)).toBe('code');
    // (each word in one of them: a word of the name with one of the code)
    expect(scriptLibHit('decrypt 0x0840', texts, code)).toBe('code');
    expect(scriptLibHit('0x5b', texts, code)).toBeNull();
  });
});

describe('the order of the dashboard\'s lists', () => {
  const names = (q: string, list: string[], about: Record<string, string> = {}) => dashList(list, q, n => n, n => [about[n]]);
  it('is the alphabet\'s, capitals and small letters together and numbers by their value', () => {
    expect(names('', ['xor_key', 'Decrypt', 'add_key', 'part10', 'part2', 'Zap', 'find texts'])).toEqual(['add_key', 'Decrypt', 'find texts', 'part2', 'part10', 'xor_key', 'Zap']);
    expect(['b', 'A', 'a2', 'a10'].sort(byName)).toEqual(['A', 'a2', 'a10', 'b']);
    // the templates of each language, by their titles
    expect(dashList(SCRIPT_TEMPLATES, '', t => t.title).map(t => t.title)).toEqual(['Add/subtract', 'Several steps', 'XOR chain', 'XOR key byte', 'XOR key string', 'XOR rolling']);
  });
  it('puts the names that start with what is typed first, then those that have it in them, then the rest that match', () => {
    const about = { steps: 'add, subtract, xor, rotate', 'my xor': '', 'xor chain': '', 'XOR key': '', loader: 'reads the disk' };
    expect(names('xor', Object.keys(about), about)).toEqual(['xor chain', 'XOR key', 'my xor', 'steps']);
    expect(names('  XOR K', Object.keys(about), about)).toEqual(['XOR key']);
    expect(names('disk', Object.keys(about), about)).toEqual(['loader']);
    expect(names('nothing', Object.keys(about), about)).toEqual([]);
    // each word typed is looked for, the whole of it for the start of a name
    expect(names('key xor', Object.keys(about), about)).toEqual(['XOR key']);
  });
  it('leaves the list it is given as it was', () => {
    const list = ['b', 'a'];
    expect(dashList(list, '', n => n)).toEqual(['a', 'b']);
    expect(list).toEqual(['b', 'a']);
  });
});

describe('the favourites the app keeps', () => {
  it('names a library script by its name, whatever the case', () => {
    expect(libFavKey('Find Texts')).toBe('l:find texts');
    expect(libFavKey('find texts')).toBe(libFavKey('FIND TEXTS'));
    // (a template has no star; its name is one template in its language, which its row is known by)
    for (const list of [SCRIPT_TEMPLATES, JS_TEMPLATES, PY_TEMPLATES]) expect(new Set(list.map(t => t.name)).size).toBe(list.length);
  });
});
