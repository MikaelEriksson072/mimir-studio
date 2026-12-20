/* =====================================================================
 * library_add, the MCP tool that puts the open program's SID music and graphics in Mimir's library (spec 13.11, 10.6):
 * the files kept for every project. A music block becomes a .sid, sprites a .spr, a charset a .64c, a bitmap a
 * picture of a paint program, each as Add to library in the window makes it; graphics can also be any range of the
 * program's bytes, with the kind given.
 *
 * Nothing here reads the program or writes a file: the window makes what is to be added (its Add to library does the
 * same) and adds it. Here is what the tool takes, the plan the window makes of it (what would be added, what the
 * library has already, what cannot be added), and the answer. It changes nothing of the project, but it writes
 * files of the user's, so it is a tool that changes: refused, asked about or done as annotate's changes are.
 * ===================================================================== */
import type { Addr } from './types';
import { ADDRESS, $, Refused, addressOf, args, count, intOf, obj, refuse, type McpAnswer, type McpNames, type McpTool } from './mcp-base';
import { PICTURE_FORMATS, type PictureFormat } from './c64/pictures';
import type { LibraryColors, LibraryDigi, LibraryKind, LibrarySource } from './library';

/** the most items of a call, and the characters of a name and of where it was taken from */
export const MCP_LIBRARY_LIMITS = { items: 16, name: 80, from: 120 } as const;

/** the kinds a range of bytes is taken as (music is a music block: a .sid needs its init and play) */
export const MCP_LIBRARY_KINDS = ['sprites', 'chars', 'bitmap'] as const;
export type McpLibraryRange = typeof MCP_LIBRARY_KINDS[number];

const COLOR = { type: 'integer', minimum: 0, maximum: 15 };

export const MCP_LIBRARY_TOOLS: readonly McpTool[] = [
  {
    name: 'library_add', title: 'Add to the library',
    description: [
      'Add SID music and graphics of the open program to Mimir\'s library: the files the user keeps for every project (the Library tab). A music block becomes a .sid file, sprites a .spr, a charset a .64c, and a bitmap a picture of a paint program (Koala Painter, Advanced Art Studio, Art Studio, Doodle!). The blocks tool with a type (music, sprite, charset, bitmap) finds what the program has.',
      'An item with only address is the whole block there, as Add to library in Mimir takes it: named as the block\'s label, with the project, the file and the disk it was taken from. Graphics can also be any bytes of the program: give kind and end (or length) and the bytes from address are sprites (64 bytes each), a charset (8 bytes a character) or a bitmap (8000 bytes; no end is needed). Music is always a music block, since a .sid needs the player\'s init and play addresses, which the block has: annotate marks bytes as music.',
      'A bitmap gets its colours from where Mimir finds its screen matrix and colour RAM in memory, or one set of colours when it finds none; screen, color_ram and background say where they are instead. It is written in the paint program\'s format the user\'s settings name (format says another). multicolor and colors say how sprites and a charset are drawn in the library; left out, as the program\'s own VIC registers say.',
      'Bytes the library has already are not added again (again: true adds them once more, under another file name). Nothing of the project is changed. Depending on the user\'s setting the items are refused, added at once, or shown to the user in Mimir first, drawn as they will be kept; give a reason. The answer has each file as the library names it.',
    ].join(' '),
    inputSchema: obj({
      items: {
        type: 'array', minItems: 1, maxItems: MCP_LIBRARY_LIMITS.items,
        description: `What to add, at most ${MCP_LIBRARY_LIMITS.items} in one call`,
        items: obj({
          address: { ...ADDRESS, description: `${ADDRESS.description}. With no kind: anywhere in the music, sprite, charset or bitmap block to add. With kind: the first byte` },
          kind: { type: 'string', enum: [...MCP_LIBRARY_KINDS], description: 'Take the bytes from address as this, whatever block they are in: "sprites", "chars" or "bitmap". Left out: the block at address, whole' },
          end: { ...ADDRESS, description: 'With kind: the address after the last byte' },
          length: { type: 'integer', description: 'With kind, in place of end: how many bytes' },
          name: { type: 'string', description: `Its name in the library (default: the block's label). At most ${MCP_LIBRARY_LIMITS.name} characters` },
          from: { type: 'string', description: 'Where it was taken from, as the file\'s name is to say it: the game or demo, the disk (default: the disk, the file and the project)' },
          author: { type: 'string', description: 'Music: the composer, written into the .sid' },
          multicolor: { type: 'boolean', description: 'Sprites, a charset, a bitmap: multicolour (true) or hires (false). Default: as the program\'s VIC registers say' },
          colors: { ...obj({ bg: COLOR, fg: COLOR, mc1: COLOR, mc2: COLOR }), description: 'Sprites and a charset: the C64 colours (0-15) they are drawn in: bg the background, fg set bits (multicolour: bits 11), mc1 bits 01, mc2 bits 10. A bitmap: its colours where it has no screen matrix or colour RAM' },
          screen: { ...ADDRESS, description: 'A bitmap: where its screen matrix is (1000 bytes)' },
          color_ram: { ...ADDRESS, description: 'A multicolour bitmap: where its colour RAM is in memory (1000 bytes)' },
          background: { ...COLOR, description: 'A bitmap: its background colour (0-15)' },
          format: { type: 'string', enum: [...PICTURE_FORMATS], description: 'A bitmap: the paint program its file is written for: "koala" or "ocp" (multicolour), "art" or "doodle" (hires). Default: the one the user\'s settings name' },
          again: { type: 'boolean', description: 'true: add it though the library has the same bytes already' },
        }, ['address']),
      },
      reason: { type: 'string', description: 'Why, in a sentence the user reads when asked' },
    }, ['items']),
    write: true,
  },
];

/** one thing a client asked to have added */
export interface McpLibraryWant {
  /** which of the call's items it is, from 1 */
  line: number;
  at: Addr;
  /** a range of bytes taken as a kind (null: the block at `at`, whole); `end`: the address after the last byte */
  range: { kind: McpLibraryRange; end: Addr } | null;
  name: string | null;
  from: string | null;
  author: string | null;
  mc: boolean | null;
  colors: Partial<LibraryColors>;
  screen: Addr | null;
  colorRam: Addr | null;
  background: number | null;
  format: PictureFormat | null;
  again: boolean;
}

/** what library_add was asked: the items that read, and those that do not with why */
export interface McpLibraryAsk { wants: McpLibraryWant[]; refused: { line: number; why: string }[]; reason: string }

const text = (v: unknown, max: number): string | null => { const t = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : ''; return t || null; };
const color = (v: unknown, what: string): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 15 ? v : refuse(`${what}: a C64 colour is 0-15`));

/** What a client asked library_add for, or why nothing of it can be read. `names`: the program's names. */
export function mcpLibraryAsk(input: unknown, names: McpNames): McpLibraryAsk | { error: string } {
  const a = args(input), list = Array.isArray(a.items) ? a.items : null;
  if (!list?.length) return { error: 'items: give at least one thing to add' };
  if (list.length > MCP_LIBRARY_LIMITS.items) return { error: `items: at most ${MCP_LIBRARY_LIMITS.items} in one call (${list.length} given)` };
  const wants: McpLibraryWant[] = [], refused: McpLibraryAsk['refused'] = [];
  list.forEach((raw, i) => {
    const c = args(raw), line = i + 1;
    try {
      const at = addressOf(c.address, names, 'address');
      let range: McpLibraryWant['range'] = null;
      if (c.kind != null) {
        const kind = MCP_LIBRARY_KINDS.find(k => k === c.kind) ?? (c.kind === 'music' || c.kind === 'sid'
          ? refuse('kind: music is added as its music block: give only an address in the block (annotate marks bytes as music)')
          : refuse(`kind: "${String(c.kind).slice(0, 32)}" is none of ${MCP_LIBRARY_KINDS.join(', ')}`));
        const end = c.end != null ? addressOf(c.end, names, 'end', 0x10000) : c.length != null ? at + intOf(c.length, 0, 0x10000, 0) : kind === 'bitmap' ? at + 8000 : refuse('give end (the address after the last byte) or length');
        if (end <= at || end > 0x10000) refuse(`the end (${$(end & 0xffff)}) is not after the start (${$(at)}): end is the address after the last byte`);
        const n = end - at;
        if (kind === 'sprites' && n % 64) refuse(`sprites are 64 bytes each: ${count(n, 'byte')} is not whole sprites`);
        if (kind === 'chars' && n % 8) refuse(`a character is 8 bytes: ${count(n, 'byte')} is not whole characters`);
        if (kind === 'bitmap' && n > 8000) refuse(`a bitmap is 8000 bytes: ${n} given`);
        range = { kind, end };
      } else if (c.end != null || c.length != null) refuse('end and length go with kind: without it the whole block at address is added');
      const colors: Partial<LibraryColors> = {};
      if (c.colors != null) {
        const k = args(c.colors);
        for (const key of ['bg', 'fg', 'mc1', 'mc2'] as const) if (k[key] != null) colors[key] = color(k[key], `colors.${key}`);
      }
      const format = c.format == null ? null : PICTURE_FORMATS.find(f => f === c.format) ?? refuse(`format: "${String(c.format).slice(0, 32)}" is none of ${PICTURE_FORMATS.join(', ')}`);
      const picAt = (v: unknown, what: string): Addr | null => {
        if (v == null) return null;
        const p = addressOf(v, names, what);
        return p + 1000 <= 0x10000 ? p : refuse(`${what}: 1000 bytes from ${$(p)} run past $ffff`);
      };
      wants.push({
        line, at, range,
        name: text(c.name, MCP_LIBRARY_LIMITS.name), from: text(c.from, MCP_LIBRARY_LIMITS.from), author: text(c.author, 31),
        mc: typeof c.multicolor === 'boolean' ? c.multicolor : null, colors,
        screen: picAt(c.screen, 'screen'), colorRam: picAt(c.color_ram, 'color_ram'),
        background: c.background == null ? null : color(c.background, 'background'),
        format, again: c.again === true,
      });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      refused.push({ line, why: e.message });
    }
  });
  return { wants, refused, reason: text(a.reason, 500) ?? '' };
}

/** one file the library would get: its bytes as the file has them and as the library compares and draws them
 *  (LibraryItem.data), what library.json keeps of it, and what it is in a line */
export interface McpLibraryAdd {
  line: number;
  kind: LibraryKind;
  name: string;
  bytes: Uint8Array;
  data: Uint8Array;
  format?: PictureFormat;
  from: LibrarySource;
  mc?: boolean;
  colors?: LibraryColors;
  digi?: LibraryDigi;
  busy?: [Addr, Addr][];
  /** "SIDs: music_1000, PSID, $1000-$1fff" */
  text: string;
}

/** what a call comes to: the files to add, what the library has already (not added), and what cannot be added */
export interface McpLibraryPlan {
  reason: string;
  adds: McpLibraryAdd[];
  there: { line: number; text: string; file: string }[];
  refused: { line: number; why: string }[];
}

/** what of a plan is not added, a line each */
export function mcpLibraryNot(p: McpLibraryPlan): string[] {
  return [
    ...p.there.map(t => `item ${t.line}: ${t.text}: the library has these bytes already, as ${t.file} (again: true adds them once more)`),
    ...p.refused.map(r => `item ${r.line}: ${r.why}`),
  ].sort((x, y) => parseInt(x.slice(5), 10) - parseInt(y.slice(5), 10));
}

/**
 * library_add's answer. `outcome`: `done`, the files were added (`made`: each as the library names it, in the plan's
 * order; `error`: why the adding stopped before the last); `declined`, `unanswered` and `readonly`: none was.
 */
export function mcpLibraryAnswer(p: McpLibraryPlan, outcome: 'done' | 'declined' | 'unanswered' | 'readonly', made: { files: readonly string[]; error?: string } = { files: [] }): McpAnswer {
  const not = mcpLibraryNot(p), asked = p.adds.map(a => `- item ${a.line}: ${a.text}`);
  if (outcome !== 'done') {
    const why = outcome === 'declined' ? 'The user declined it in Mimir: nothing was added to the library. Do not ask again unless they tell you to.'
      : outcome === 'unanswered' ? 'The user did not answer in Mimir in time: nothing was added to the library. Ask them whether to try again.'
      : 'Mimir is set to let MCP clients read only (Settings → MCP → What clients may do): nothing was added to the library. The user can change the setting.';
    return { text: [why, ...(asked.length ? ['What was asked for:', ...asked] : [])].join('\n'), isError: true };
  }
  const n = made.files.length, out: string[] = [];
  if (n) out.push(`Added ${count(n, 'file')} to the library:`, ...made.files.map((f, i) => `- item ${p.adds[i].line}: ${f}  (${p.adds[i].text})`));
  if (made.error) out.push(`${n ? 'Then the' : 'The'} adding stopped: ${made.error}. Not added (${p.adds.length - n}):`, ...asked.slice(n));
  if (not.length) out.push(n || made.error ? `Not added (${not.length}):` : 'Nothing was added to the library:', ...not.map(l => `- ${l}`));
  if (n) out.push('The Library tab in Mimir shows them. Nothing of the project was changed.');
  // (nothing added because the library has it all is no failure; nothing added because nothing could be is)
  const failed = !!made.error || (!n && p.refused.length > 0);
  return { text: out.join('\n'), ...(failed ? { isError: true } : {}) };
}
