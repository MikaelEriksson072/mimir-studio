/* =====================================================================
 * Comment blocks (spec 10.7, Kommentarsblock): a framed comment put in an Assembler source above the caret's line,
 * made from a template. A template is a frame and fields:
 * - the frame: `//` lines (`;` in 64tass) or one block comment (`/*` … `*\/`, in 64tass `.comment` … `.endc`), its
 *   width, the line at its top, the one under its title and the one at its bottom (each what it starts with, the
 *   characters it is filled with, what it ends with), and what each line of text starts and ends with;
 * - a title (the routine's label, the file's name, or typed), on the left or in the middle;
 * - fields, each a label and what fills it: text typed (one line or several), the date (and time) it is made, the
 *   file's name, the project's, the user's name.
 * The values line up after the longest label, and text too long for the frame goes on in the next line. Built-in
 * templates (COMMENT_TEMPLATES) and the user's own (commentPrefs: saved by the app) are made the same way.
 * Nothing in a block changes the program: a block comment's text cannot end it early (Kick's `*\/` is broken up, a
 * 64tass line that starts with `.endc` gets a `;`), and no line reads as one of Mimir's marks (`// @block` …).
 * ===================================================================== */
import { OPC, TASS_NAMES } from './cpu/opcodes';
import { inBlockComment } from './render/dialect';
import type { ScriptLang } from './types';

/** what fills a field: text typed in the dialog (one line, several lines), or made when the block is: the date, the
 *  date and time, the source's file name, the project's name, the user's name (kept from the last block) */
export type CommentFieldKind = 'text' | 'lines' | 'date' | 'datetime' | 'file' | 'project' | 'author';
export interface CommentField {
  /** what the line says before the value (`Description`); empty: the value alone, from the line's start */
  label: string;
  kind: CommentFieldKind;
  /** a typed field's value at first */
  value?: string;
}
/** a line of the frame: what it starts with, the characters repeated to the frame's width (none: not stretched), what it ends with */
export interface CommentRule { start: string; fill: string; end: string }
export type CommentDateFormat = 'iso' | 'dmy' | 'mdy' | 'long';
export interface CommentTemplate {
  id: string;
  name: string;
  about: string;
  /** `line`: each line a line comment; `block`: one block comment around the lines */
  comment: 'line' | 'block';
  /** the lines' width in columns, the comment's marks counted (0: as wide as the text) */
  width: number;
  /** the line at the top, the one under the title (when fields follow it), the one at the bottom; null: none */
  top: CommentRule | null;
  divider: CommentRule | null;
  bottom: CommentRule | null;
  /** what each line of text starts with and ends with (the end at the frame's right edge) */
  left: string;
  right: string;
  /** the first line: a title on the left, in the middle, or none */
  title: 'none' | 'left' | 'center';
  /** the title at first: the label the caret is at (or the next one below it), the file's name, or `titleText` */
  titleFrom: 'label' | 'file' | 'typed';
  titleText?: string;
  fields: CommentField[];
  /** a field left empty: its line kept (with its label, to fill in later) or left out */
  empty: 'keep' | 'skip';
  dateFormat: CommentDateFormat;
}

export const COMMENT_FIELD_KINDS: readonly { id: CommentFieldKind; label: string; auto: boolean }[] = [
  { id: 'text', label: 'Text (a line)', auto: false },
  { id: 'lines', label: 'Text (lines)', auto: false },
  { id: 'date', label: 'Date made', auto: true },
  { id: 'datetime', label: 'Date and time made', auto: true },
  { id: 'file', label: 'File name', auto: true },
  { id: 'project', label: 'Project name', auto: true },
  { id: 'author', label: 'Your name', auto: true },
];
export const COMMENT_DATE_FORMATS: readonly { id: CommentDateFormat; label: string }[] = [
  { id: 'iso', label: '2026-12-31' }, { id: 'dmy', label: '31.12.2026' }, { id: 'mdy', label: '12/31/2026' }, { id: 'long', label: '31 Dec 2026' },
];

const R = (start: string, fill: string, end: string): CommentRule => ({ start, fill, end });
const F = (label: string, kind: CommentFieldKind, value?: string): CommentField => (value == null ? { label, kind } : { label, kind, value });

/** the built-in templates */
export const COMMENT_TEMPLATES: readonly CommentTemplate[] = [
  {
    id: 'routine', name: 'Routine', about: 'What a routine does, what it takes and gives back, the registers it changes',
    comment: 'line', width: 64, top: R('', '=', ''), divider: R('', '-', ''), bottom: R('', '=', ''), left: ' ', right: '',
    title: 'left', titleFrom: 'label', fields: [F('Description', 'lines'), F('Parameters', 'lines'), F('Returns', 'lines'), F('Clobbers', 'text'), F('Created', 'date')],
    empty: 'keep', dateFormat: 'iso',
  },
  {
    id: 'file', name: 'File header', about: 'At the top of a file: the project, what the file is, who wrote it, when, its version',
    comment: 'line', width: 64, top: R(' +', '-', '+'), divider: R(' +', '-', '+'), bottom: R(' +', '-', '+'), left: ' | ', right: ' |',
    title: 'left', titleFrom: 'file', fields: [F('Project', 'project'), F('Description', 'lines'), F('Author', 'author'), F('Created', 'date'), F('Version', 'text', '1.0')],
    empty: 'keep', dateFormat: 'iso',
  },
  {
    id: 'macro', name: 'Macro', about: 'A macro in a block comment: what it does, its parameters, an example of its call',
    comment: 'block', width: 64, top: null, divider: R(' *', '', ''), bottom: R(' ', '', ''), left: ' * ', right: '',
    title: 'left', titleFrom: 'label', fields: [F('Description', 'lines'), F('Parameters', 'lines'), F('Example', 'lines'), F('Created', 'date')],
    empty: 'keep', dateFormat: 'iso',
  },
  {
    id: 'irq', name: 'Interrupt (IRQ)', about: 'A raster interrupt: its line, what it does, the one it sets next, its cycles',
    comment: 'line', width: 64, top: R('', '*', ''), divider: R('', '*', ''), bottom: R('', '*', ''), left: '* ', right: ' *',
    title: 'left', titleFrom: 'label', fields: [F('Raster line', 'text'), F('Description', 'lines'), F('Next IRQ', 'text'), F('Cycles', 'text'), F('Created', 'date')],
    empty: 'keep', dateFormat: 'iso',
  },
  {
    id: 'data', name: 'Data table', about: 'A table: what it holds, as what, how big it is, the code that reads it',
    comment: 'line', width: 64, top: R(' ', '-', ''), divider: null, bottom: R(' ', '-', ''), left: ' ', right: '',
    title: 'left', titleFrom: 'label', fields: [F('Description', 'lines'), F('Format', 'text', 'bytes'), F('Size', 'text'), F('Used by', 'text'), F('Created', 'date')],
    empty: 'keep', dateFormat: 'iso',
  },
  {
    id: 'section', name: 'Section', about: 'A part of the file, its name in the middle between two lines',
    comment: 'line', width: 64, top: R('', '=', ''), divider: null, bottom: R('', '=', ''), left: ' ', right: '',
    title: 'center', titleFrom: 'typed', titleText: 'Main loop', fields: [], empty: 'skip', dateFormat: 'iso',
  },
  {
    id: 'note', name: 'Note', about: 'A note in a box of stars: what to remember, who wrote it and when',
    comment: 'block', width: 64, top: R('', '*', ''), divider: null, bottom: R(' ', '*', ''), left: ' * ', right: ' *',
    title: 'left', titleFrom: 'typed', titleText: 'NOTE', fields: [F('', 'lines'), F('By', 'author'), F('Date', 'date')],
    empty: 'skip', dateFormat: 'iso',
  },
];

/* ---- the user's own templates, as saved: each checked, what is wrong made right or left out ---- */

/** the most of the user's own templates, fields in one, characters in a part of the frame, in a label, in a name */
export const COMMENT_LIMITS = { own: 50, fields: 24, frame: 8, label: 32, name: 60, about: 160, minWidth: 16, maxWidth: 160 } as const;
const KINDS = new Set(COMMENT_FIELD_KINDS.map(k => k.id));
const DATES = new Set(COMMENT_DATE_FORMATS.map(d => d.id));
/** a part of the frame or a label as saved: one line of printable characters, so long at most */
const cleanText = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : '');
const cleanRule = (v: unknown): CommentRule | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>, f = COMMENT_LIMITS.frame;
  return { start: cleanText(o.start, f), fill: cleanText(o.fill, f), end: cleanText(o.end, f) };
};
const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? v as T : d);

/** a template as saved (the user's own, from the app's storage): its parts checked, what is not a part's value is
 *  the default's; null when it is no template (no id or no name) */
export function commentTemplate(saved: unknown): CommentTemplate | null {
  if (!saved || typeof saved !== 'object') return null;
  const o = saved as Record<string, unknown>;
  const id = cleanText(o.id, 40), name = cleanText(o.name, COMMENT_LIMITS.name).trim();
  if (!id || !name) return null;
  const w = typeof o.width === 'number' && Number.isFinite(o.width) ? Math.round(o.width) : 64;
  const fields = (Array.isArray(o.fields) ? o.fields : []).slice(0, COMMENT_LIMITS.fields).flatMap((x): CommentField[] => {
    if (!x || typeof x !== 'object') return [];
    const f = x as Record<string, unknown>, kind = KINDS.has(f.kind as CommentFieldKind) ? f.kind as CommentFieldKind : 'text';
    const value = typeof f.value === 'string' ? f.value.replace(/\r\n?/g, '\n').slice(0, 2000) : undefined;
    return [{ label: cleanText(f.label, COMMENT_LIMITS.label), kind, ...(value != null && (kind === 'text' || kind === 'lines') ? { value } : {}) }];
  });
  const titleText = cleanText(o.titleText, 80);
  return {
    id, name, about: cleanText(o.about, COMMENT_LIMITS.about),
    comment: pick(o.comment, ['line', 'block'] as const, 'line'),
    width: w <= 0 ? 0 : Math.min(COMMENT_LIMITS.maxWidth, Math.max(COMMENT_LIMITS.minWidth, w)),
    top: cleanRule(o.top), divider: cleanRule(o.divider), bottom: cleanRule(o.bottom),
    left: cleanText(o.left, COMMENT_LIMITS.frame), right: cleanText(o.right, COMMENT_LIMITS.frame),
    title: pick(o.title, ['none', 'left', 'center'] as const, 'left'),
    titleFrom: pick(o.titleFrom, ['label', 'file', 'typed'] as const, 'label'),
    ...(titleText ? { titleText } : {}),
    fields, empty: pick(o.empty, ['keep', 'skip'] as const, 'keep'),
    dateFormat: DATES.has(o.dateFormat as CommentDateFormat) ? o.dateFormat as CommentDateFormat : 'iso',
  };
}

/** what the app keeps of comment blocks: the user's own templates, their name (for the fields that take it), the
 *  template used last */
export interface CommentPrefs { own: CommentTemplate[]; author: string; last: string }
export function commentPrefs(saved: unknown): CommentPrefs {
  const o = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {};
  const own: CommentTemplate[] = [];
  for (const x of Array.isArray(o.own) ? o.own : []) {
    const t = commentTemplate(x);
    // (an id of a built-in one or of another of the user's: the first is kept)
    if (t && own.length < COMMENT_LIMITS.own && !COMMENT_TEMPLATES.some(b => b.id === t.id) && !own.some(b => b.id === t.id)) own.push(t);
  }
  return { own, author: cleanText(o.author, 80), last: cleanText(o.last, 40) };
}

/* ---- the values: what the fields and the title are at first ---- */

/** what a block is made in: when, the source's file name, the project's name, the user's name, the label it is for */
export interface CommentContext { now: Date; file: string; project: string; author: string; label: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
/** a date (local time) as the format writes it, with the time (hh:mm) after it or not */
export function commentDate(d: Date, format: CommentDateFormat, time = false): string {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  const date = format === 'dmy' ? `${two(day)}.${two(m)}.${y}` : format === 'mdy' ? `${two(m)}/${two(day)}/${y}` : format === 'long' ? `${day} ${MONTHS[m - 1]} ${y}` : `${y}-${two(m)}-${two(day)}`;
  return time ? `${date} ${two(d.getHours())}:${two(d.getMinutes())}` : date;
}
/** a field's value at first: a typed field its template's value, the others made from the context */
export function commentFieldValue(f: CommentField, t: CommentTemplate, cx: CommentContext): string {
  switch (f.kind) {
    case 'date': return commentDate(cx.now, t.dateFormat);
    case 'datetime': return commentDate(cx.now, t.dateFormat, true);
    case 'file': return cx.file;
    case 'project': return cx.project;
    case 'author': return cx.author;
    default: return f.value ?? '';
  }
}
/** the title at first */
export const commentTitleValue = (t: CommentTemplate, cx: CommentContext): string =>
  t.title === 'none' ? '' : t.titleFrom === 'file' ? cx.file : t.titleFrom === 'label' ? cx.label : t.titleText ?? '';

/** the 6510's mnemonics (as both assemblers name them): a word first on a 64tass line that is one is no label */
const MNEMONICS = new Set(OPC.flatMap(o => [o.mn.toLowerCase(), (TASS_NAMES[o.mn] ?? o.mn).toLowerCase()]));
/** The name a block above line `line` (from 1) is for: the label, macro, function or constant defined on that line,
 *  or on the first line of code below it (empty lines and comments passed over, eight lines at most); '' when that
 *  line defines none. */
export function commentLabelAt(text: string, line: number, lang: ScriptLang): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let inBlock = false;
  for (let n = Math.max(1, line), seen = 0; n <= lines.length && seen < 8; n++, seen++) {
    let s = lines[n - 1];
    // (a block comment's lines are passed over: Kick's /* */, 64tass's .comment … .endc)
    if (inBlock) { const e = lang === '64tass' ? /^\s*\.endc(omment)?\b/i.exec(s) : /\*\//.exec(s); if (!e) continue; inBlock = false; s = lang === '64tass' ? '' : s.slice(e.index + 2); }
    if (lang !== '64tass' && /^\s*\/\*/.test(s) && !/\*\//.test(s.slice(s.indexOf('/*') + 2))) { inBlock = true; continue; }
    if (lang === '64tass' && /^\s*\.comment\b/i.test(s)) { inBlock = true; continue; }
    const code = (lang === '64tass' ? s.replace(/;.*$/, '') : s.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '')).trimEnd();
    if (!code.trim()) continue;
    if (lang === '64tass') {
      const d = /^\s*([A-Za-z_]\w*)\s*(?::|=|\.(?:macro|segment|function|sfunction|proc|block|struct|union)\b)/.exec(code);
      if (d) return d[1];
      const w = /^([A-Za-z_]\w*)(?=\s|$)/.exec(code);
      return w && !MNEMONICS.has(w[1].toLowerCase()) ? w[1] : '';
    }
    const d = /^\s*\.(?:macro|function|pseudocommand|namespace|const|var|label|struct|enum)\s+([A-Za-z_]\w*)/.exec(code) ?? /^\s*([A-Za-z_]\w*)\s*:/.exec(code);
    return d ? d[1] : '';
  }
  return '';
}

/* ---- the block's lines ---- */

/** what is typed in the dialog: the title, and the fields' values in the template's order (a missing one is empty) */
export interface CommentInput { title: string; values: readonly string[] }
/** the block's lines (`text`, a newline after each), how many, and the width they have */
export interface CommentBlock { text: string; lines: number; width: number }

/** `text` cut into lines of `width` columns at most, between words where it can (a word longer than that is cut); a
 *  text that fits is left as it is, its spaces too */
function wrap(text: string, width: number): string[] {
  if (text.length <= width) return [text];
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/ +/)) {
    if (!word) continue;
    let w = word;
    if (line && line.length + 1 + w.length <= width) { line += ` ${w}`; continue; }
    if (line) out.push(line);
    line = '';
    while (w.length > width) { out.push(w.slice(0, width)); w = w.slice(width); }
    line = w;
  }
  if (line || !out.length) out.push(line);
  return out;
}
/** a line of the frame `n` columns wide: its start, the fill repeated between (none: not stretched), its end */
function ruleText(r: CommentRule, n: number): string {
  const mid = n - r.start.length - r.end.length;
  return r.start + (r.fill && mid > 0 ? r.fill.repeat(Math.ceil(mid / r.fill.length)).slice(0, mid) : '') + r.end;
}
/** a line Mimir reads as one of its marks (a block's, a script block's, a test's, a library's) */
const MARK = /^\s*(?:\/\/|;)\s*(?:@\w|mimir-)/i;

/** The comment block template `t` makes of `input`, for the assembler `lang`: its lines, or why it cannot be made. */
export function commentBlockText(t: CommentTemplate, input: CommentInput, lang: ScriptLang): CommentBlock | { problem: string } {
  const tass = lang === '64tass', block = t.comment === 'block';
  const mark = tass ? ';' : '//';
  /** the columns before a line's text frame: the comment's mark on each line, none inside a block comment */
  const lead = block ? 0 : mark.length;
  const sides = t.left.length + t.right.length;
  // (in a Kick Assembler block comment a `*/` typed would end it: broken up before the text is cut into lines, so the
  // lines keep the frame's width)
  const one = (s: string) => {
    const t = s.replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f]/g, '').trimEnd();
    return block && !tass ? inBlockComment('kick', t) : t;
  };
  /** the columns a line's text has (null: as many as it needs) */
  const room = t.width ? t.width - lead - sides : null;
  if (room != null && room < 10) return { problem: `the frame leaves ${Math.max(0, room)} columns for the text: make it wider than ${t.width} or its sides shorter` };

  // the title, and each field's lines: its label, then its value (several lines under each other after the label)
  const title = t.title === 'none' ? '' : one(input.title.replace(/\r?\n/g, ' ')).trim();
  const titleLines = title ? wrap(title, room ?? title.length) : [];
  const kept = t.fields.map((f, i) => {
    const v = (input.values[i] ?? '').replace(/\r\n?/g, '\n');
    const rows = (f.kind === 'lines' ? v.split('\n') : [v.replace(/\n/g, ' ')]).map(one);
    while (rows.length > 1 && !rows[rows.length - 1].trim()) rows.pop();
    return { f, rows };
  }).filter(x => t.empty === 'keep' || x.rows.some(r => r.trim()));
  const labelW = Math.max(0, ...kept.filter(x => x.f.label).map(x => x.f.label.length + 2));
  const fieldLines: string[] = [];
  for (const { f, rows } of kept) {
    const pad = f.label ? labelW : 0, head = f.label ? `${f.label}:`.padEnd(labelW) : '';
    const width = room == null ? null : room - pad;
    if (width != null && width < 6) return { problem: `"${f.label}" leaves ${Math.max(0, width)} columns for its value: make the frame wider or the label shorter` };
    const vs = rows.flatMap(r => (r.trim() ? wrap(r, width ?? r.length) : ['']));
    vs.forEach((v, i) => fieldLines.push(`${i ? ' '.repeat(pad) : head}${v}`.trimEnd()));
  }
  const textW = room ?? Math.max(1, ...titleLines.map(l => l.length), ...fieldLines.map(l => l.length));
  /** the lines' width: the frame's, or as wide as the text makes them */
  const width = t.width || lead + sides + textW;
  const framed = (s: string) => t.right ? `${t.left}${s.padEnd(textW)}${t.right}` : `${t.left}${s}`;
  const body: string[] = [
    ...titleLines.map(l => framed(t.title === 'center' ? `${' '.repeat(Math.max(0, Math.floor((textW - l.length) / 2)))}${l}` : l)),
    ...(titleLines.length && fieldLines.length && t.divider ? [ruleText(t.divider, width - lead)] : []),
    ...fieldLines.map(framed),
  ];
  if (!body.length) return { problem: t.title === 'none' ? 'nothing to write: the template has no title and its fields are empty' : 'nothing to write: type its title or fill in a field' };

  let out: string[];
  if (!block) {
    out = [
      ...(t.top ? [ruleText(t.top, width - lead)] : []),
      ...body,
      ...(t.bottom ? [ruleText(t.bottom, width - lead)] : []),
    ].map(l => `${mark}${l}`);
  } else if (!tass) {
    // Kick Assembler: `/*` and the top line, the lines, the bottom line and `*/`; nothing in them ends the comment early
    const inside = (s: string) => inBlockComment('kick', s);
    // (`/*/` opens it all the same, and `…*/` with a `/` or `*` before it still ends it where it ends)
    out = [`/*${t.top ? inside(ruleText(t.top, width - 2)) : ''}`, ...body.map(inside), `${t.bottom ? inside(ruleText(t.bottom, width - 2)) : ''}*/`];
  } else {
    // 64tass: .comment and .endc on lines of their own; the top and bottom lines between them when they have characters
    // (64tass reads `.comment` in it as a comment in the comment, that needs an `.endc` of its own, and `.endc` as its
    // end, after a label too, in either case: measured with 64tass 1.57; a `;` before such a line keeps it text)
    const top = t.top ? ruleText(t.top, width).trimEnd() : '', bottom = t.bottom ? ruleText(t.bottom, width).trimEnd() : '';
    // (the `;` takes the place of a space the line starts with, so that the line keeps its width)
    const inside = (s: string) => (/\.(?:comment|endc(?:omment)?)\b/i.test(s) ? `;${s.startsWith(' ') ? s.slice(1) : s}` : s);
    out = ['.comment', ...[...(top ? [top] : []), ...body, ...(bottom ? [bottom] : [])].map(inside), '.endc'];
  }
  out = out.map(l => l.trimEnd());
  const marked = out.find(l => MARK.test(l));
  if (marked) return { problem: `the line "${marked.trim()}" would read as one of Mimir's marks: start its text with something else than @` };
  return { text: `${out.join('\n')}\n`, lines: out.length, width };
}

/** a template that is the user's own (not built in) */
export const commentTemplateOwn = (t: CommentTemplate): boolean => !COMMENT_TEMPLATES.some(b => b.id === t.id);
