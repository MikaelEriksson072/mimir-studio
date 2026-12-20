/* The user manual (docs/manual, lib/manual.ts): every part is there in its order with one title, every link reaches a
 * place (in the manual, in the scripting guide or its API reference), every picture is there and is made by
 * the pictures script (scripts/manual-shots/, a file a part) with as many markers as its legend has numbers, and the page printed as a PDF has a
 * title page, the contents and every part, and loads nothing. */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { guideSections } from '../src/lib/guide';
import { MANUAL_CONTENTS, manualLink, manualParts, manualPrintPage, manualSections, partId, renderManual, shownMarkdown, type ManualPart } from '../src/lib/manual';

const DOCS = join(__dirname, '..', '..', '..', 'docs');
const DIR = join(DOCS, 'manual');
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const files = Object.fromEntries(readdirSync(DIR).filter(f => f.endsWith('.md')).map(f => [`../../docs/manual/${f}`, read(join(DIR, f))]));
const parts = manualParts(files);
const pictures = readdirSync(join(DIR, 'images')).filter(f => f.endsWith('.png'));
const images = Object.fromEntries(pictures.map(f => [f, `data:image/png;base64,${f}`]));
const SHOTS_DIR = join(__dirname, '..', 'scripts', 'manual-shots');
const shotsList = readdirSync(SHOTS_DIR).filter(f => /^\d\d-.*\.ts$/.test(f)).map(f => read(join(SHOTS_DIR, f))).join('\n');

describe('the user manual', () => {
  it('has its parts in their order, each with one title at its top', () => {
    expect(parts.length).toBeGreaterThanOrEqual(15);
    expect(parts.map(p => p.num)).toEqual(parts.map((_p, i) => String(i + 1).padStart(2, '0')));
    for (const p of parts) {
      const md = shownMarkdown(p.md);
      expect(md.trimStart().startsWith('# '), `${p.file} starts with its title`).toBe(true);
      expect(guideSections(md).filter(s => s.level === 1), `${p.file} has one title`).toHaveLength(1);
    }
  });

  it('has the contents the Help menu lists: each part with its title, in their order', () => {
    expect(MANUAL_CONTENTS).toEqual(parts.map(p => ({ num: p.num, title: /^# (.+)$/m.exec(p.md)?.[1] })));
  });

  it('has links that all reach a place: in the manual, the scripting guide and its API reference', () => {
    const pages = renderManual(parts, images);
    const ids = new Set(pages.flatMap(p => [...p.html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])));
    ids.add('manual-contents');
    const guideIds = new Set(['scripting.md', 'scripting-api.md'].flatMap(f => {
      const md = read(join(DOCS, f));
      return [...guideSections(md).map(s => s.id), ...[...md.matchAll(/<a id="([^"]+)"><\/a>/g)].map(m => m[1])];
    }));
    const nums = new Set(parts.map(p => p.num));
    for (const p of parts) {
      for (const m of shownMarkdown(p.md).matchAll(/\]\(([^)\s]+)\)/g)) {
        const href = m[1];
        if (/^images\//.test(href)) continue;
        const to = manualLink(href, p.num, nums);
        expect(to, `${p.file}: ${href} goes somewhere`).not.toBeNull();
        if (to && 'id' in to) expect(ids.has(to.id), `${p.file}: ${href} → #${to.id}`).toBe(true);
        if (to && 'guide' in to && to.anchor) expect(guideIds.has(to.anchor), `${p.file}: ${href}`).toBe(true);
      }
    }
    // (each part's title is its place: a link to the file alone goes there)
    for (const p of parts) expect(ids.has(partId(p.num))).toBe(true);
  });

  it('has every picture it shows, each made by the pictures script, with a marker for each number of its legend', () => {
    const shown = new Set<string>();
    for (const p of parts) {
      const md = p.md;
      for (const m of md.matchAll(/!\[[^\]]*\]\(images\/([^)]+)\)/g)) {
        const name = m[1];
        shown.add(name);
        expect(pictures, `${p.file}: images/${name}`).toContain(name);
        const shot = name.replace(/\.png$/, '');
        expect(shotsList, `${name} is made by scripts/manual-shots/`).toContain(`name: '${shot}'`);
        // (the numbered list right under the picture, and the shot's markers)
        const after = md.slice(m.index! + m[0].length).replace(/^\s*\n/, '');
        const legend = /^(?:\d+\. .*\n(?:(?: {2,}| *\d+\. ).*\n)*)+/.exec(`${after}\n`)?.[0] ?? '';
        const numbers = [...legend.matchAll(/^(\d+)\. /gm)].map(x => Number(x[1]));
        const def = new RegExp(`name: '${shot}',[\\s\\S]*?(?=\\n  \\{\\n    name: |\\n\\];)`).exec(shotsList)?.[0] ?? '';
        const marks = /callouts: \[([\s\S]*?)\n {4}\],/.exec(def)?.[1] ?? '';
        const count = (marks.match(/^ {6}(?:\{ at:|page =>|\w+\()/gm) ?? []).length;
        expect(count, `${name}: the markers of its shot and the numbers under it`).toBe(numbers.length);
        expect(numbers, `${name}: its legend counts from 1`).toEqual(numbers.map((_n, i) => i + 1));
      }
    }
    expect(pictures.filter(f => !shown.has(f)), 'pictures no part shows').toEqual([]);
  });

  it("has its sections with the ids its page gives them", () => {
    const pages = renderManual(parts, images);
    const ids = new Set(pages.flatMap(p => [...p.html.matchAll(/<h[1-4] id="([^"]+)"/g)].map(m => m[1])));
    const sections = manualSections(parts);
    for (const s of sections) expect(ids.has(s.id), s.id).toBe(true);
    expect(sections.filter(s => s.level === 1)).toHaveLength(parts.length);
  });

  it('makes a picture alone a figure with its description, the list under it its legend, and hides the comments', () => {
    const part: ManualPart = { num: '01', file: '01-x.md', md: '# X\n\nText.\n\n<!-- shot: x-y\nsetup: a\n-->\n![Mimir\'s window & "Files"](images/x-y.png)\n\n1. **One** — a.\n2. **Two** — b.\n\nAfter [the debugger](02-y.md#breakpoints), [here](#text), [the guide](../scripting.md#g-overview).\n' };
    const other: ManualPart = { num: '02', file: '02-y.md', md: '# Y\n\n## Breakpoints\n' };
    const [page] = renderManual([part, other], { 'x-y.png': 'data:image/png;base64,AA' });
    expect(page.title).toBe('X');
    expect(page.html).not.toContain('shot:');
    expect(page.html).toContain("<figure class=\"mn-shot\"><img class=\"mn-img\" src=\"data:image/png;base64,AA\" alt=\"Mimir's window &amp; &quot;Files&quot;\" data-name=\"x-y.png\"><figcaption>Mimir's window &amp; &quot;Files&quot;</figcaption></figure>");
    expect(page.html).toContain('<ol class="mn-legend">');
    expect(page.html).toContain('<a href="#m02-breakpoints">the debugger</a>');
    expect(page.html).toContain('<a href="#m01-text">here</a>');
    expect(page.html).toContain('data-guide="guide" data-anchor="g-overview"');
    const [printed] = renderManual([part, other], {}, { print: true });
    expect(printed.html).toContain('href="https://github.com/MikaelEriksson072/mimir-studio/blob/main/docs/scripting.md#g-overview"');
    expect(printed.html).toContain('the picture is not made yet');
  });

  it('prints as one page: a title page, the contents with every part and its chapters, every part, and nothing loaded', () => {
    const page = manualPrintPage(parts, images, '16 December 2026');
    expect(page).toContain('<div class="cover-title">User manual</div>');
    expect(page).toContain('<div class="cover-date"><!--mimir-version-->16 December 2026</div>');
    expect(page).toContain('<h1 id="manual-contents">Contents</h1>');
    for (const p of parts) {
      expect(page).toContain(`<a href="#${partId(p.num)}"><span class="toc-num">${Number(p.num)}</span>`);
      expect(page).toContain(`<h1 id="${partId(p.num)}"><span class="mn-num">Part ${Number(p.num)}</span>`);
    }
    expect(page).toContain("img-src data:");
    expect(page).not.toMatch(/<script|src="(?!data:)/);
  });

  it('has its pictures in the folder the app bundles', () => {
    expect(existsSync(join(DIR, 'images'))).toBe(true);
    expect(pictures.length).toBeGreaterThan(20);
  });
});
