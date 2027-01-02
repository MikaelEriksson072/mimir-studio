/* The user manual (docs/manual): one markdown file a part (01-getting-started.md …), with pictures of the app in
 * docs/manual/images made by scripts/manual-shots.ts. In Mimir it is a tab of its own (components/Manual.tsx), every
 * part one after the other on one page, and Save as PDF… prints the same page with a title page and the contents
 * (electron/main/print-pdf.ts). On GitHub each file is read alone, so its links are a file's and a heading's GitHub
 * slug (`08-debugger.md#breakpoints`); here every id is given the part's number (`m08-breakpoints`), so that two
 * parts may have headings of the same name.
 *
 * Under a picture, a numbered list says what its numbered markers are: that list is its legend. A comment before a
 * picture (`<!-- shot: … -->`) says how the picture is made and is not shown. */
import { Marked } from 'marked';
import { guideSections, headingId, type GuideSection } from './guide';

/** a part: its number ('01'), its file ('01-getting-started.md') and its markdown */
export interface ManualPart { num: string; file: string; md: string }
/** a part rendered: its title (its `#` heading) and its HTML */
export interface ManualPage extends ManualPart { title: string; html: string }
/** a place of the manual: a heading's id (`m08-breakpoints`), level (1: a part's title), title, the words under it
 *  and the part it is in */
export interface ManualSection extends GuideSection { num: string }

/** where the scripting guide is on GitHub (a link to it in the PDF) */
export const GUIDE_URL = 'https://github.com/MikaelEriksson072/mimir-studio/blob/main/docs/';

/** the parts in their order, from the files' contents by name ('…/docs/manual/03-listing.md': its markdown) */
export function manualParts(files: Record<string, string>): ManualPart[] {
  return Object.entries(files).flatMap(([path, md]) => {
    const file = path.split('/').pop() ?? path, m = /^(\d\d)-[\w-]+\.md$/.exec(file);
    return m ? [{ num: m[1], file, md }] : [];
  }).sort((a, b) => a.file.localeCompare(b.file));
}

/** the pictures by their file's name ('…/images/listing-main.png' → 'listing-main.png') */
export const imageNames = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([path, src]) => [path.split('/').pop() ?? path, src]));

/** the markdown without what is not shown: the comments that say how a picture is made */
export const shownMarkdown = (md: string): string => md.replace(/<!--[\s\S]*?-->[ \t]*\r?\n?/g, '');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** text marked has escaped already (a picture's alt text) back as it was written */
const unesc = (s: string) => s.replace(/&(lt|gt|quot|#39|amp);/g, (_m, e: string) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e] ?? _m);

/** the id a heading of part `num` has in the manual */
export const manualId = (num: string, slug: string): string => `m${num}-${slug}`;
/** the id of part `num`'s place (its first heading's section) */
export const partId = (num: string): string => `m${num}`;
/** the parts by their number and title, for the title bar's Help menu (the manual's files are bundled only with its
 *  tab: test/manual.test.ts checks this against them) */
export const MANUAL_CONTENTS: readonly { num: string; title: string }[] = [
  { num: '01', title: 'Getting started' }, { num: '02', title: 'Opening programs, disks and tapes' }, { num: '03', title: 'The listing' },
  { num: '04', title: 'The side panel, the inspector and the bottom panel' }, { num: '05', title: 'Graphics, memory, music and the library' },
  { num: '06', title: 'Unpacking and packing' }, { num: '07', title: 'Export, verify and build' }, { num: '08', title: 'Debugging in Mimir\'s C64' },
  { num: '09', title: 'Cheats' }, { num: '10', title: 'The Assembler' }, { num: '11', title: 'The screen editor' }, { num: '12', title: 'The file manager' },
  { num: '13', title: 'C64 Ultimate' }, { num: '14', title: 'Scripts' }, { num: '15', title: 'Keyboard shortcuts' }, { num: '16', title: 'AI clients (MCP)' },
  { num: '17', title: 'SidTracker' }, { num: '18', title: 'Paint' },
];

/**
 * Where a link of part `num` goes: `{ id }` a place of the manual, `{ guide }` a place of the scripting guide or its
 * API reference (`anchor` '' for its top), `{ url }` a page outside, or null (nothing to go to: left as its text).
 */
export function manualLink(href: string, num: string, nums: ReadonlySet<string>): { id: string } | { guide: 'guide' | 'api'; anchor: string } | { url: string } | null {
  if (/^https?:\/\//i.test(href)) return { url: href };
  if (/^mailto:/i.test(href)) return null;
  const g = /^(?:\.\.\/)(scripting-api|scripting)\.md(?:#(.*))?$/.exec(href);
  if (g) return { guide: g[1] === 'scripting-api' ? 'api' : 'guide', anchor: g[2] ? decodeURIComponent(g[2]) : '' };
  const m = /^(?:\.\/)?(?:(\d\d)-[\w-]+\.md|(README\.md))?(?:#(.*))?$/.exec(href);
  if (!m || (!m[1] && !m[2] && m[3] == null)) return null;
  if (m[2]) return { id: 'manual-contents' };
  const to = m[1] ?? num;
  if (!nums.has(to)) return null;
  return { id: m[3] ? manualId(to, decodeURIComponent(m[3])) : partId(to) };
}

/**
 * The parts as HTML: an id on each heading (`m03-…`), each link going to its place (`print`: a link to the
 * scripting guide goes to it on GitHub; else it has `data-guide` and `data-anchor` for the tab to open it there),
 * each picture a figure with its description under it and its `src` from `images` (one that is not there: a frame
 * saying so), the numbered list under a picture its legend, and the code in plain blocks.
 */
export function renderManual(parts: readonly ManualPart[], images: Readonly<Record<string, string>>, { print = false } = {}): ManualPage[] {
  const nums = new Set(parts.map(p => p.num));
  return parts.map(part => {
    const taken = new Map<string, number>();
    let title = '';
    const marked = new Marked({ gfm: true });
    marked.use({
      renderer: {
        heading(text: string, level: number, raw: string) {
          const id = level === 1 ? partId(part.num) : manualId(part.num, headingId(raw, taken));
          if (level === 1) { headingId(raw, taken); title ||= raw.replace(/<[^>]+>/g, '').trim(); }
          return `<h${level} id="${id}">${text.replace(/<a id="[^"]+"><\/a>/, '')}</h${level}>\n`;
        },
        code(text: string, info: string | undefined) {
          const lang = (info ?? '').split(/\s+/)[0];
          return `<div class="gd-code">${lang ? `<div class="gd-code-bar"><span class="gd-code-lang">${esc(lang)}</span></div>` : ''}<pre><code>${esc(text)}</code></pre></div>\n`;
        },
        link(href: string, ttl: string | null | undefined, text: string) {
          const to = manualLink(href, part.num, nums), t = ttl ? ` title="${esc(ttl)}"` : '';
          if (!to) return `<span class="mn-nolink">${text}</span>`;
          if ('id' in to) return `<a href="#${esc(to.id)}"${t}>${text}</a>`;
          if ('url' in to) return `<a href="${esc(to.url)}"${t} class="mn-out">${text}</a>`;
          const file = to.guide === 'api' ? 'scripting-api.md' : 'scripting.md';
          return print
            ? `<a href="${esc(`${GUIDE_URL}${file}${to.anchor ? `#${to.anchor}` : ''}`)}"${t} class="mn-out">${text}</a>`
            : `<a href="#" data-guide="${to.guide}" data-anchor="${esc(to.anchor)}"${t}>${text}</a>`;
        },
        image(href: string, _ttl: string | null, text: string) {
          const name = href.replace(/^(?:\.\/)?images\//, ''), src = images[name];
          const alt = esc(unesc(text));
          return src
            ? `<img class="mn-img" src="${esc(src)}" alt="${alt}" data-name="${esc(name)}">`
            : `<span class="mn-img-missing" role="img" aria-label="${alt}">${esc(name)}: the picture is not made yet</span>`;
        },
      },
    });
    let html = marked.parse(shownMarkdown(part.md), { async: false }) as string;
    // (a paragraph that is a picture alone is a figure with its description, and the numbered list under it its legend)
    html = html.replace(/<p>(<img class="mn-img"[^>]*alt="([^"]*)"[^>]*>|<span class="mn-img-missing"[^>]*aria-label="([^"]*)"[^>]*>[^<]*<\/span>)<\/p>\n?(\s*<ol>)?/g,
      (_all, img: string, alt1: string | undefined, alt2: string | undefined, ol: string | undefined) =>
        `<figure class="mn-shot">${img}<figcaption>${alt1 ?? alt2 ?? ''}</figcaption></figure>\n${ol ? '<ol class="mn-legend">' : ''}`);
    return { ...part, title: title || part.file, html };
  });
}

/** the manual's places, for its contents and its search: each part's headings with the ids renderManual gives them */
export function manualSections(parts: readonly ManualPart[]): ManualSection[] {
  return parts.flatMap(p => guideSections(shownMarkdown(p.md)).map(s => ({ ...s, num: p.num, id: s.level === 1 ? partId(p.num) : manualId(p.num, s.id) })));
}

/* ---------------------------------------------------------------------------------------------------------------
 * The manual as one document to print: Save as PDF… (the main process prints it, electron/main/print-pdf.ts)
 * ------------------------------------------------------------------------------------------------------------- */

const PRINT_CSS = `
html { font: 9.8pt/1.48 "Segoe UI", system-ui, sans-serif; color: #1c232c; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; }
h1, h2, h3, h4 { color: #16325a; line-height: 1.25; break-after: avoid; }
h1 { font-size: 22pt; margin: 0 0 10pt; padding-bottom: 5pt; border-bottom: 2px solid #6a55d8; break-before: page; }
h1 .mn-num { display: block; color: #6a55d8; font-size: 10.5pt; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; margin-bottom: 3pt; }
h2 { font-size: 15pt; margin: 20pt 0 6pt; padding-bottom: 2pt; border-bottom: 1px solid #d3dae4; }
h3 { font-size: 11.8pt; margin: 15pt 0 4pt; }
h4 { font-size: 10.2pt; margin: 11pt 0 3pt; }
p, li { orphans: 3; widows: 3; }
p { margin: 0 0 6pt; }
ul, ol { margin: 0 0 6pt; padding-left: 18pt; }
li { margin: 1.5pt 0; }
a { color: #4a36b8; text-decoration: none; }
.mn-nolink { color: inherit; }
code, kbd { font-family: Consolas, "Cascadia Mono", monospace; font-size: 8.7pt; }
code { background: #eef0f6; padding: 0 2pt; border-radius: 2pt; overflow-wrap: anywhere; }
.gd-code { margin: 5pt 0 9pt; border: 1px solid #d3dae4; border-radius: 4pt; background: #f6f8fb; break-inside: avoid; }
.gd-code-bar { padding: 2pt 7pt; border-bottom: 1px solid #d3dae4; color: #5a6676; font-size: 7pt; letter-spacing: .05em; text-transform: uppercase; }
.gd-code pre { margin: 0; padding: 5pt 8pt; white-space: pre-wrap; overflow-wrap: anywhere; }
.gd-code pre code { background: none; padding: 0; font-size: 8.2pt; line-height: 1.38; }
table { width: 100%; margin: 5pt 0 10pt; border-collapse: collapse; font-size: 8.8pt; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: 2.5pt 5pt; border: 1px solid #d3dae4; text-align: left; vertical-align: top; }
th { background: #eef0f6; }
blockquote { margin: 7pt 0; padding: 4pt 10pt; border-left: 3px solid #6a55d8; background: #f4f3fb; color: #39424e; break-inside: avoid; }
blockquote p:last-child { margin-bottom: 0; }
hr { border: 0; border-top: 1px solid #d3dae4; margin: 12pt 0; }
.mn-shot { margin: 8pt 0 4pt; break-inside: avoid; text-align: center; }
.mn-shot img { display: block; max-width: 100%; max-height: 205mm; margin: 0 auto; border: 1px solid #c9cfd9; border-radius: 3pt; }
.mn-shot figcaption { margin-top: 3pt; color: #5a6676; font-size: 8.3pt; font-style: italic; }
.mn-img-missing { display: block; padding: 18pt; border: 1px dashed #c9cfd9; color: #8a93a0; font-size: 8.5pt; }
ol.mn-legend { list-style: none; padding-left: 0; margin: 4pt 0 10pt; counter-reset: mn; }
ol.mn-legend > li { position: relative; padding-left: 20pt; counter-increment: mn; break-inside: avoid; }
ol.mn-legend > li::before { content: counter(mn); position: absolute; left: 0; top: 0.5pt; width: 13pt; height: 13pt; border-radius: 50%; background: #ffb020; color: #1b1300; font-size: 7.5pt; font-weight: 700; line-height: 13pt; text-align: center; }
.cover { display: flex; flex-direction: column; justify-content: center; height: 225mm; text-align: center; }
.cover-brand { color: #6a55d8; font-size: 13pt; font-weight: 600; letter-spacing: .32em; text-transform: uppercase; }
.cover-title { margin: 10pt 0 8pt; color: #16325a; font-size: 36pt; font-weight: 600; }
.cover-sub { color: #46505c; font-size: 12pt; }
.cover-date { margin-top: 26pt; color: #6a7482; font-size: 10pt; }
.toc ol { margin: 0; padding-left: 0; list-style: none; }
.toc > ol > li { margin: 7pt 0 0; break-inside: avoid; }
.toc > ol > li > a { font-size: 11pt; font-weight: 600; }
.toc .toc-num { display: inline-block; width: 22pt; color: #6a55d8; }
.toc ol ol { padding-left: 22pt; columns: 2; column-gap: 18pt; }
.toc ol ol li { padding: 1pt 0; font-size: 9pt; break-inside: avoid; }
`;

/**
 * The manual as one HTML document to print as a PDF: a title page, the contents (each part with its chapters, links),
 * then each part on a page of its own. `images` are the pictures as data: URLs (nothing in the page loads anything).
 * `date`: the day it is made, as the title page says it; the main process puts the app's version before it, in
 * place of the comment there.
 */
export function manualPrintPage(parts: readonly ManualPart[], images: Readonly<Record<string, string>>, date: string): string {
  const pages = renderManual(parts, images, { print: true });
  const sections = manualSections(parts);
  const toc = pages.map(p => {
    const chapters = sections.filter(s => s.num === p.num && s.level === 2);
    return `<li><a href="#${partId(p.num)}"><span class="toc-num">${Number(p.num)}</span>${esc(p.title)}</a>${chapters.length ? `<ol>${chapters.map(c => `<li><a href="#${esc(c.id)}">${esc(c.title)}</a></li>`).join('')}</ol>` : ''}</li>`;
  }).join('');
  const body = pages.map(p => `<section class="part">\n${p.html.replace(/<h1 id="([^"]+)">/, (_a, id: string) => `<h1 id="${id}"><span class="mn-num">Part ${Number(p.num)}</span>`)}</section>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>Mimir Studio user manual</title>
<style>${PRINT_CSS}</style>
</head><body>
<section class="cover">
<div class="cover-brand">Mimir Studio</div>
<div class="cover-title">User manual</div>
<div class="cover-sub">Re-assembling, debugging and writing Commodore 64 programs</div>
<div class="cover-date"><!--mimir-version-->${esc(date)}</div>
</section>
<nav class="toc">
<h1 id="manual-contents">Contents</h1>
<ol>${toc}</ol>
</nav>
${body}
</body></html>
`;
}
