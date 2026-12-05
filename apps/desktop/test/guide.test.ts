/* The scripting guide (spec 10.3): docs/scripting.md and the API reference docs/scripting-api.md, which is made from
 * what the script editor suggests (lib/guide.ts). The reference must be what apiReference() writes, every link of the
 * two must reach a place in them, every example must run, and Shift+F1 must find the place a word of the code is in. */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkScript, endedWell, JS_TEMPLATES, PY_TEMPLATES, pythonGlobals, runScript, SCRIPT_TEMPLATES, setPython, type ScriptEnv, type UserScript } from '@mimir/core';
import { apiGlobals, apiReference, apiTypes, exampleInfo, guidePrintPage, guideSections, guideTopic, headingId, memberAnchor, renderGuide, searchGuide, TYPE_TITLE, typeAnchor } from '../src/lib/guide';
import { GUIDE_PDF_NAME, guideDate, guidePdfPage } from '../src/lib/guide-pdf';
import { JS_MEMBERS, LIST, type JsType } from '../src/lib/jsmembers';
import { JS_API } from '../src/monaco/providers';

const DOCS = join(__dirname, '..', '..', '..', 'docs');
const guide = readFileSync(join(DOCS, 'scripting.md'), 'utf8').replace(/\r\n/g, '\n');
const api = readFileSync(join(DOCS, 'scripting-api.md'), 'utf8').replace(/\r\n/g, '\n');

/** the ids a page has: its headings' and its anchors' */
const idsOf = (md: string) => {
  const taken = new Map<string, number>(), ids = new Set<string>();
  for (const s of guideSections(md)) ids.add(s.id);
  for (const m of md.matchAll(/<a id="([^"]+)"><\/a>/g)) ids.add(m[1]);
  void taken;
  return ids;
};

describe('the API reference', () => {
  it('is what the editor suggests: docs/scripting-api.md is apiReference() (pnpm --filter @mimir/desktop docs:api writes it)', () => {
    expect(api, 'docs/scripting-api.md is out of date: run `pnpm --filter @mimir/desktop docs:api`').toBe(apiReference());
  });

  it('has every name a script is given, and every kind of value with a title and its members', () => {
    const ids = idsOf(api);
    for (const g of JS_API) expect(ids.has(`api-g-${g.label.split('.')[0]}`), g.label).toBe(true);
    const types = apiTypes();
    for (const t of Object.keys(JS_MEMBERS) as JsType[]) {
      if (JS_MEMBERS[t] === LIST) continue;
      expect(TYPE_TITLE[t], `a title for ${t}`).toBeTruthy();
      expect(types.some(x => x.type === t), `${t} is reached from a name a script is given`).toBe(true);
      expect(ids.has(typeAnchor(t)), t).toBe(true);
      for (const m of JS_MEMBERS[t]) expect(ids.has(memberAnchor(t, m.label)), `${t}.${m.label}`).toBe(true);
    }
    // a member's signature and what it is, apart: disks.create, and what it gives linked
    expect(api).toContain('| <a id="api-t-disks-create"></a>`create("d64" or "d81", { name, id })` | a new, formatted disk');
    expect(api).toMatch(/api-t-disks-create.*\[disk image\]\(#api-t-diskImage\)/);
    // the globals are in the reference's order, the functions with their signatures
    expect(apiGlobals().slice(0, 4).map(g => g.name)).toEqual(['mem', 'files', 'addr', 'pad']);
    expect(api).toContain('| <a id="api-g-addr"></a>`addr("name")` | the address of a label, a variable or a scratchpad |');
  });

  it('lists the templates with their settings, and the limits as core has them', () => {
    for (const t of [...SCRIPT_TEMPLATES, ...JS_TEMPLATES, ...PY_TEMPLATES]) expect(api).toContain(`| \`${t.name}\` |`);
    expect(api).toContain('| `xor_js` | Every byte EORed with one key byte');
    expect(api).toMatch(/\| `xor_js` \|.*\| `source`, `length`, `key`, `dest` \|/);
    expect(api).toContain('| An assembler script\'s run in memory | 200,000,000 instructions');
    expect(api).toContain('| One `cpu.call` (`cpu.limit`) | 50,000,000 instructions |');
  });
});

describe('the guide', () => {
  it('has a heading id GitHub would give it, or the anchor in it', () => {
    const taken = new Map<string, number>();
    expect(headingId('What a run changes', taken)).toBe('what-a-run-changes');
    expect(headingId('What a run changes', taken)).toBe('what-a-run-changes-1');
    expect(headingId('Mimir\'s directives: .mark, .name, .note and .junk', taken)).toBe('mimirs-directives-mark-name-note-and-junk');
    expect(headingId('<a id="g-safe-mode"></a>Safe mode', taken)).toBe('g-safe-mode');
  });

  it('links only to places the guide and the reference have', () => {
    const own = { 'scripting.md': idsOf(guide), 'scripting-api.md': idsOf(api) };
    const check = (md: string, self: keyof typeof own) => {
      for (const m of md.matchAll(/\]\(([^)\s]*)\)/g)) {
        const href = m[1];
        if (/^https?:/.test(href)) continue;
        const [file, hash] = href.split('#');
        const doc = (file || self) as keyof typeof own;
        expect(Object.keys(own), `${self}: ${href} is a file of the guide`).toContain(doc);
        if (hash) expect(own[doc].has(hash), `${self}: ${href} reaches a place`).toBe(true);
      }
    };
    check(guide, 'scripting.md');
    check(api, 'scripting-api.md');
  });

  it('names the anchors Shift+F1 goes to', () => {
    const ids = idsOf(guide);
    for (const id of ['g-directives', 'g-asm-language', 'g-names', 'g-scratchpads', 'g-run-asm', 'g-run-js', 'g-c64-screen', 'g-settings', 'g-requests', 'g-init', 'g-script-libraries', 'g-python', 'g-python-libraries']) expect(ids.has(id), id).toBe(true);
  });

  it('renders with an id on every heading and a bar on every example', () => {
    const { html, examples } = renderGuide(guide);
    expect(html).toContain('<h2 id="g-overview">What a script is</h2>');
    expect(html).toContain('<h3 id="your-first-assembler-script">');
    expect(examples.length).toBeGreaterThan(15);
    expect(html.match(/class="gd-code-bar"/g)).toHaveLength(examples.length);
    expect(html).toContain('data-act="new" data-x="0"');
    // an example that is no script (a table of values) can be copied, not added
    const table = examples.findIndex(x => x.code.startsWith('source, length, key'));
    expect(examples[table].lang).toBe('');
    expect(html).not.toContain(`data-act="new" data-x="${table}"`);
    expect(exampleInfo('js pads=result:1024,log:256 norun')).toEqual({ lang: 'js', pads: [{ name: 'result', size: 1024 }, { name: 'log', size: 256 }], norun: true });
    expect(exampleInfo('asm')).toEqual({ lang: 'asm', pads: [] });
  });

  it('is searched by its words, a heading with them first', () => {
    const all = [...guideSections(guide), ...guideSections(api)];
    expect(searchGuide(all, 'safe mode')[0].id).toBe('g-safe-mode');
    expect(searchGuide(all, 'create("d64"').some(s => s.id === 'api-t-disks-create')).toBe(true);
    expect(searchGuide(all, 'mimir-script').some(s => s.id === 'g-library-file')).toBe(true);
    expect(searchGuide(all, 'no such words anywhere')).toEqual([]);
  });
});

describe('the guide as a PDF (Save as PDF…)', () => {
  const page = guidePrintPage(guide, api, '30 November 2026');
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);

  it('is one page with a title page, the contents, the guide and then the reference, and nothing that loads or runs', () => {
    expect(page.startsWith('<!doctype html>')).toBe(true);
    expect(page).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
    expect(page).not.toMatch(/<script|<button|data-act=|<img|<link|<iframe/i);
    expect(page).toContain('<div class="cover-title">Scripting guide</div>');
    expect(page).toContain('<div class="cover-date">30 November 2026</div>');
    const at = (s: string) => page.indexOf(s);
    expect(at('id="contents"')).toBeGreaterThan(0);
    expect(at('id="part-guide"')).toBeGreaterThan(at('id="contents"'));
    expect(at('id="part-api"')).toBeGreaterThan(at('id="part-guide"'));
    // the guide's and the reference's own first headings start their parts
    expect(page).toMatch(/id="part-guide">\s*<h1 id="scripting-mimir">Scripting Mimir<\/h1>/);
    expect(page).toMatch(/id="part-api">\s*<h1 id="script-api-reference">Script API reference<\/h1>/);
    // the examples say their language, without Copy and New script
    expect(page).toContain('<div class="gd-code"><div class="gd-code-bar"><span class="gd-code-lang">JavaScript</span></div><pre><code>');
    expect(page).toContain('<span class="gd-code-lang">Kick Assembler</span></div><pre>');
  });

  it('has every id once, and every link goes to a place in it or to a web page', () => {
    expect(ids.length).toBeGreaterThan(500);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), 'ids twice').toEqual([]);
    const has = new Set(ids);
    for (const m of page.matchAll(/<a href="([^"]*)"/g)) {
      if (/^https?:/.test(m[1])) continue;
      expect(m[1], 'a link inside the page').toMatch(/^#/);
      expect(has.has(decodeURIComponent(m[1].slice(1))), `${m[1]} reaches a place`).toBe(true);
    }
    // a link from the guide to the reference, and from the reference to the guide, in the page
    expect(guide).toContain('](scripting-api.md#api-g-disks)');
    expect(page).toContain('<a href="#api-g-disks">');
    expect(page).toContain('<a href="#part-guide">scripting guide</a>');
    // an id the reference has as the guide does is the reference's with api-- (its links follow)
    for (const id of ids.filter(i => i.startsWith('api--'))) expect(has.has(id.slice(5))).toBe(true);
  });

  it('lists each chapter of the guide (with its sections) and of the reference in its contents', () => {
    const toc = page.slice(page.indexOf('<nav class="toc">'), page.indexOf('</nav>'));
    const level = (md: string, n: number) => guideSections(md).filter(s => s.level === n).length;
    expect(level(guide, 2)).toBeGreaterThan(10);
    // the guide's chapters with their sections, the reference's chapters
    expect((toc.match(/<li>/g) ?? []).length).toBe(level(guide, 2) + level(guide, 3) + level(api, 2));
    expect(toc).toMatch(/<li><a href="#g-changes">What a run changes<\/a><ol>.*<li><a href="#g-safe-mode">Safe mode<\/a><\/li>.*<\/ol><\/li>/);
    expect(toc).toContain('<li><a href="#api-g-disks">');
  });

  it("is made from the guide's two files, dated as the title page says it, and named as the save dialog suggests", () => {
    expect(guideDate(new Date(2026, 10, 30))).toBe('30 November 2026');
    const made = guidePdfPage(new Date(2026, 10, 30));
    expect(made).toContain('<div class="cover-date">30 November 2026</div>');
    expect(made).toContain('id="g-safe-mode"');
    expect(made).toContain('id="api-t-diskImage-add"');
    expect(GUIDE_PDF_NAME).toMatch(/\.pdf$/);
  });
});

describe('Shift+F1 on a word of the code', () => {
  const at = (line: string, word: string) => line.indexOf(word) + 1;
  it('finds a member after a dot by what the value before it is', () => {
    const src = 'const d = disks.create("d64", { name: "X" });\nd.add("A", mem.slice(0, 2));\nfor (const f of d.files) print(f.name);';
    expect(guideTopic('const d = disks.create("d64");', at('const d = disks.create("d64");', 'create'), src, 'js')).toEqual({ anchor: 'api-t-disks-create' });
    expect(guideTopic('d.add("A", x);', at('d.add("A", x);', 'add'), src, 'js')).toEqual({ anchor: 'api-t-diskImage-add' });
    expect(guideTopic('print(f.name);', at('print(f.name);', 'name'), src, 'js')).toEqual({ anchor: 'api-t-diskEntry-name' });
    expect(guideTopic('const r = cpu.call("x");', at('const r = cpu.call("x");', 'call'), src, 'js')).toEqual({ anchor: 'api-t-cpu-call' });
    expect(guideTopic('mem.fill(0);', at('mem.fill(0);', 'fill'), src, 'js')).toEqual({ anchor: 'api-t-bytes-fill' });
    expect(guideTopic('d.files.map(f => f.name);', at('d.files.map(f => f.name);', 'map'), src, 'js')).toEqual({ anchor: 'api-t-list-map' });
  });

  it('finds the names a script is given and the functions', () => {
    expect(guideTopic('const u = sindri.unpack();', 2 + 'const u = '.length, '', 'js')).toEqual({ anchor: 'api-g-sindri' });
    expect(guideTopic('const a = addr("x");', at('const a = addr("x");', 'addr'), '', 'js')).toEqual({ anchor: 'api-g-addr' });
    expect(guideTopic('mem[0] = 1;', 1, '', 'js')).toEqual({ anchor: 'api-g-mem' });
    expect(guideTopic('return { sum };', 1, '', 'js')).toEqual({ anchor: 'g-script-libraries' });
    expect(guideTopic('const key = 0x5a;', 1, '', 'js')).toEqual({ anchor: 'g-settings' });
    // a word the guide has no place for is searched for; no word, nothing
    expect(guideTopic('const total = 0;', at('const total = 0;', 'total'), '', 'js')).toEqual({ search: 'total' });
    expect(guideTopic('   ', 1, '', 'js')).toBeNull();
  });

  it('finds the same in a Python script, read as Python writes it, and what Python has of its own', () => {
    const src = 'd = disks.create("d64", name="X")\nd.add("A", mem[0:2])\nfor f in d.files:\n    print(f.name)\nr = cpu.call("x", a=1)';
    expect(guideTopic('d = disks.create("d64", name="X")', at('d = disks.create("d64", name="X")', 'create'), src, 'py')).toEqual({ anchor: 'api-t-disks-create' });
    expect(guideTopic('d.add("A", mem[0:2])', at('d.add("A", mem[0:2])', 'add'), src, 'py')).toEqual({ anchor: 'api-t-diskImage-add' });
    expect(guideTopic('    print(f.name)', at('    print(f.name)', 'name'), src, 'py')).toEqual({ anchor: 'api-t-diskEntry-name' });
    expect(guideTopic('x = addr("x")', at('x = addr("x")', 'addr'), '', 'py')).toEqual({ anchor: 'api-g-addr' });
    expect(guideTopic('set_word(a, 1)', 1, '', 'py')).toEqual({ anchor: 'api-g-setWord' });
    expect(guideTopic('print(mimir.hex(a))', at('print(mimir.hex(a))', 'hex'), '', 'py')).toEqual({ anchor: 'api-g-hex' });
    expect(guideTopic('import mimir', at('import mimir', 'mimir'), '', 'py')).toEqual({ anchor: 'g-python' });
    expect(guideTopic('print(py(r))', at('print(py(r))', 'py'), '', 'py')).toEqual({ anchor: 'g-python' });
    expect(guideTopic('KEY = 0x5a   # the key', 1, '', 'py')).toEqual({ anchor: 'g-settings' });
    expect(guideTopic('return {"total": total}', 1, '', 'py')).toEqual({ anchor: 'g-python-libraries' });
    expect(guideTopic('total = 0', 1, '', 'py')).toEqual({ search: 'total' });
  });

  it('finds Mimir\'s directives, the assembler\'s, the scratchpads and the names of an assembler script', () => {
    expect(guideTopic('  .mark data, data + 16, "text"', 4, '', 'asm')).toEqual({ anchor: 'g-directives' });
    expect(guideTopic('  .for (var i = 0; i < 4; i++) {', 4, '', 'asm')).toEqual({ anchor: 'g-asm-language' });
    expect(guideTopic('  sta result,x', at('  sta result,x', 'result'), '', 'asm', ['result'])).toEqual({ anchor: 'g-scratchpads' });
    expect(guideTopic('  cpx #pad1_end-pad1', at('  cpx #pad1_end-pad1', 'pad1_end'), '', 'asm', ['pad1'])).toEqual({ anchor: 'g-scratchpads' });
    expect(guideTopic('start: lda #0', 1, '', 'asm')).toEqual({ anchor: 'g-run-asm' });
    expect(guideTopic('  jsr music.play', at('  jsr music.play', 'music'), '', 'asm')).toEqual({ anchor: 'g-names' });
    expect(guideTopic('  lda #0', at('  lda #0', 'lda'), '', 'asm')).toEqual({ search: 'lda' });
  });
});

/* ---- every example of the guide runs, in a program that has the names the guide's examples use ---- */

const program = (() => {
  const bytes = new Uint8Array(0x0a20 - 0x0810);
  const put = (a: number, b: number[]) => bytes.set(b, a - 0x0810);
  // decrypt: ldx #0 / loop: lda data,x / eor #$5a / sta data,x / inx / cpx #$10 / bne loop / rts
  put(0x0810, [0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x10, 0xd0, 0xf3, 0x60]);
  // a JSR to CHROUT, for the search
  put(0x0820, [0x20, 0xd2, 0xff, 0x60]);
  put(0x0840, [...'HELLO, SCRIPTS!!'].map(c => c.charCodeAt(0) ^ 0x5a));
  put(0x0900, [1, 2, 3, 4]);
  return { name: 'guide.prg', load: 0x0810, bytes };
})();
const env: ScriptEnv = { files: [program], names: new Map([['decrypt', 0x0810], ['data', 0x0840], ['my_table', 0x0900], ['VIC_BORDER', 0xd020]]) };

describe('the guide\'s examples', () => {
  const { examples } = renderGuide(guide);
  const scripts = examples.filter(x => x.lang);
  // (Python for the examples written in it: loaded here as the app's worker loads it)
  beforeAll(async () => { const { loadPyodide } = await import('pyodide'); setPython(await loadPyodide({ jsglobals: pythonGlobals() })); });
  it('are many, in every language', () => {
    expect(scripts.filter(x => x.lang === 'js').length).toBeGreaterThan(10);
    expect(scripts.filter(x => x.lang === 'py').length).toBeGreaterThanOrEqual(8);
    expect(scripts.filter(x => x.lang === 'asm').length).toBeGreaterThanOrEqual(4);
  });
  for (const [i, x] of scripts.entries()) {
    if (x.norun) continue;
    it(`${x.lang} example ${i + 1} runs: ${x.code.split('\n')[0].slice(0, 60)}`, () => {
      let at = 0xc000;
      const pads = x.pads.map(p => { const s = { name: p.name, start: at, size: p.size }; at += p.size; return s; });
      const s: UserScript = { id: 'x', name: 'example', lang: 'kickass', ...(x.lang === 'js' || x.lang === 'py' ? { code: x.lang } : {}), source: x.code, pads };
      const c = checkScript(env, s);
      expect(c.problems.filter(p => p.level === 'error'), 'it checks out').toEqual([]);
      const run = runScript(env, s, c);
      expect(run.error, 'it throws nothing').toBeUndefined();
      expect(endedWell(run.end), `it ends well (${run.end})`).toBe(true);
    });
  }
});
