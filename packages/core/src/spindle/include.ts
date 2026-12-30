/* The file Mimir writes for a program that uses Spindle (spec 10.7): the loader's places, a name for each load, and the
 * macros that call the loader, for Kick Assembler and 64tass. It has no bytes of its own, so it is imported first in the
 * source. What the macros do is Spindle's: template/seek.s, and the handbook's bank selection and interrupts. */
import type { Addr, ScriptLang } from '../types';
import { langIs } from '../code-lang';
import { h2, h4 } from '../util/hex';
import type { SpindleProject } from './project';

export interface SpindleMacro {
  name: string; args: { name: string; text: string }[];
  /** what it does, in a line; and more of it, for the one who has not used it */
  title: string; text: string;
  /** only for a program on more than one side */
  sides?: boolean;
  /** Kick Assembler's lines; `{name}` is an argument (not in brackets, which would make the address an indirect one), and a line that begins with `#` is a call of another macro */
  code: readonly string[];
}

const SEEK = [
  'ora #$80', 'sec', 'rol', 'ldx #$18',
  'nextbit:', 'stx $dd00', 'bcc ready', 'ldy #$10',
  'ready:', 'bit $dd00', 'bpl ready', 'sty $dd00', 'ldy #$05',
  'delay:', 'dey', 'bne delay', 'asl', 'bne nextbit',
  'ldx #$08', 'stx $dd00',
] as const;

export const SPINDLE_MACROS: readonly SpindleMacro[] = [
  { name: 'SpindleLoad', args: [], title: 'Loads what comes next', code: ['jsr SPINDLE_LOADER'],
    text: 'Calls the loader, which brings the next load in the list into memory, unpacked, and returns. Interrupts go on meanwhile; one whose own routine or music is in the load needs sei first, even if the bytes are the same. The first load is in memory when the program starts, so the first call brings the second one. After the last load there is nothing more to call it for. A, X and Y are changed.' },
  { name: 'SpindleLoadGo', args: [{ name: 'start', text: 'where to go on: AT_…, or an address' }], title: 'Loads what comes next, and goes to it', code: ['lda #>({start} - 1)', 'pha', 'lda #<({start} - 1)', 'pha', 'jmp SPINDLE_LOADER'],
    text: 'For a part that takes the place of the one that is running: the loader goes to the new part itself, so the load may lie over the code that calls it. SpindleLoad would return to where that code was. If the load has the interrupt\'s routine or its music in it, sei first.' },
  { name: 'SpindleLoadPart', args: [{ name: 'load', text: 'the load\'s name, LOAD_…' }], title: 'Loads a part you choose', code: ['#SpindleSeek load', '#SpindleLoad'],
    text: 'Goes to a load by its name and brings it in: for a menu, a game\'s levels, or a demo that starts over. The next SpindleLoad brings the one after it. Going back to a load that has the interrupt\'s routine or its music in it needs sei first. In order, SpindleLoad alone is faster, as the drive has begun to read ahead.' },
  { name: 'SpindleSeek', args: [{ name: 'load', text: 'the load\'s name, LOAD_…' }], title: 'Goes to a load, without loading it', code: ['lda #{load}', '#SpindleSeekA'],
    text: 'Tells the drive which load the next SpindleLoad is to bring. A, X and Y are changed.' },
  { name: 'SpindleSeekA', args: [], title: 'Goes to the load whose number is in A', code: SEEK,
    text: 'As SpindleSeek, for a number that is worked out as the program runs, 0 to 63: the number a level has in a table, say.' },
  { name: 'SpindleBank', args: [{ name: 'bank', text: '0: $0000, 1: $4000, 2: $8000, 3: $c000' }], title: 'Chooses the VIC\'s bank', code: ['lda #$3c | {bank}', 'sta $dd02'],
    text: 'The loader uses $dd00 for the drive, so a program with Spindle must not write there. The bank is chosen through $dd02.' },
  { name: 'SpindleSetIrq', args: [{ name: 'line', text: 'the raster line' }, { name: 'handler', text: 'the routine\'s label' }], title: 'Sets up a raster interrupt', code: [
    'sei', 'lda #<{handler}', 'sta $fffe', 'lda #>{handler}', 'sta $ffff', 'lda #<{line}', 'sta $d012', 'lda $d011', 'and #$7f', 'ora #({line} >> 8) << 7', 'sta $d011', 'lda #$01', 'sta $d01a', 'asl $d019', 'cli'],
    text: 'The KERNAL is switched out, so the interrupt goes through $fffe, not $0314. The routine begins with SpindleIrqBegin and ends with SpindleIrqEnd.' },
  { name: 'SpindleIrqBegin', args: [], title: 'The start of an interrupt', code: ['dec $00', 'pha', 'txa', 'pha', 'tya', 'pha'],
    text: 'Keeps A, X and Y, and sees to it that the I/O is there also when the interrupt comes in the middle of a load under $d000-$dfff.' },
  { name: 'SpindleIrqEnd', args: [], title: 'The end of an interrupt', code: ['asl $d019', 'pla', 'tay', 'pla', 'tax', 'pla', 'inc $00', 'rti'],
    text: 'Tells the VIC that the interrupt is taken, puts back what SpindleIrqBegin kept, and returns.' },
  { name: 'SpindleColours', args: [{ name: 'from', text: 'where the 1000 colours were loaded' }], title: 'Copies a picture\'s colours to $d800', code: [
    'ldx #250', 'copy:', 'lda {from} - 1,x', 'sta $d7ff,x', 'lda {from} + 249,x', 'sta $d8f9,x', 'lda {from} + 499,x', 'sta $d9f3,x', 'lda {from} + 749,x', 'sta $daed,x', 'dex', 'bne copy'],
    text: 'The loader cannot write colour RAM, so the colours are loaded to memory and copied. For a Koala picture whose screen is loaded to $4000 they are at $4000 + 1000, and its background colour at $4000 + 2000.' },
  { name: 'SpindleWaitSpace', args: [], title: 'Waits for the space bar', code: ['lda #$7f', 'sta $dc00', 'press:', 'lda $dc01', 'and #$10', 'bne press', 'let_go:', 'lda $dc01', 'and #$10', 'beq let_go'],
    text: 'Until it is pressed and let go of.' },
  { name: 'SpindleNextSide', args: [{ name: 'start', text: 'where the next side\'s program goes on' }], sides: true, title: 'Waits for the next disk side, and goes on there', code: ['jsr SPINDLE_LOADER', '#SpindleLoadGo start'],
    text: 'After the side\'s last load: waits until the next side is in the drive, brings its first load, and goes on in it. The next side\'s program may lie over this one. If it lies over the interrupt\'s routine or its music, turn the interrupt off first (sei). To take “turn the disk” off the screen in between, use SpindleWaitSide, and then SpindleLoadGo.' },
  { name: 'SpindleWaitSide', args: [], sides: true, title: 'Waits until the next disk side is in', code: ['jsr SPINDLE_LOADER'],
    text: 'After the side\'s last load: returns when the next side is in the drive. The next SpindleLoad or SpindleLoadGo brings its first load.' },
  { name: 'SpindleEnd', args: [], title: 'Lets the drive go', code: ['lda #$00', 'sta $dd00'],
    text: 'Resets the drive, which then is an ordinary one again. The loader cannot be called after this. A reset of the C64 does the same.' },
];

/** a name in the sources for a load: its name in capitals */
const ident = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PART';

export interface SpindleNames { /** the name of the number a seek goes to the load by; null: it has no number */ load: string | null; /** the name of its first file's address; null: not known */ at: string | null }
/** what the include says of each side's loads: their numbers, and where their first files go */
export type SpindleIncludeSide = readonly { name: string; label: number | null; at: Addr | null }[];

/** the names the loads have in the sources, no two the same */
export function spindleNames(sides: readonly SpindleIncludeSide[]): SpindleNames[][] {
  const taken = new Set<string>();
  return sides.map((s, k) => s.map(l => {
    const base = ident(l.name);
    let n = base;
    if (taken.has(n) && k) n = `${base}_SIDE${k + 1}`;
    for (let i = 2; taken.has(n); i++) n = `${base}_${i}`;
    taken.add(n);
    return { load: l.label != null ? `LOAD_${n}` : null, at: l.at != null ? `AT_${n}` : null };
  }));
}

export const SPINDLE_FILE_MARK = 'written by Mimir from the Spindle tab';
/** a call of a macro as the sources have it */
export function spindleCall(name: string, args: readonly string[], lang: ScriptLang): string {
  return langIs(lang) === '64tass' ? `#${name}${args.length ? ` ${args.join(', ')}` : ''}` : `${name}(${args.join(', ')})`;
}
/** the line that imports the file */
export const spindleImport = (file: string, lang: ScriptLang): string => (langIs(lang) === '64tass' ? `.include "${file}"` : `#import "${file}"`);

/** The file's text. */
export function spindleInclude(p: SpindleProject, sides: readonly SpindleIncludeSide[], lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass', c = tass ? ';' : '//', out: string[] = [];
  const def = (n: string, v: string, say = '') => out.push(`${(tass ? `${n} = ${v}` : `.label ${n} = ${v}`).padEnd(say ? 44 : 0)}${say ? ` ${c} ${say}` : ''}`);
  out.push(`${c} Spindle: the loader's places, the loads and the macros, ${SPINDLE_FILE_MARK}.`, `${c} It is written again when the loads change: what is changed here by hand is lost.`);
  if (!tass) out.push('#importonce');
  out.push('');
  def('SPINDLE_LOADER', `$${h4(p.resident << 8)}`, 'jsr here brings the next load; the page is the loader\'s');
  def('SPINDLE_BUFFER', `$${h4(p.buffer << 8)}`, 'a page written while it loads, free in between');
  def('SPINDLE_ZP', `$${h2(p.zp)}`, 'five bytes used while it loads, free in between');
  const names = spindleNames(sides);
  sides.forEach((s, k) => {
    out.push('', `${c} ${sides.length > 1 ? `Side ${k + 1}: the` : 'The'} loads: LOAD_… for SpindleSeek and SpindleLoadPart, AT_… where the first file goes`);
    s.forEach((l, i) => {
      const n = names[k][i], say = l.name.replace(/[^\x20-\x7e]/g, '?');
      if (n.load) def(n.load, String(l.label), say);
      if (n.at) def(n.at, `$${h4(l.at!)}`);
    });
  });
  for (const m of SPINDLE_MACROS) {
    if (m.sides && sides.length < 2) continue;
    const args = m.args.map(a => a.name);
    out.push('', `${c} ${m.title}`, tass ? `${m.name} .macro${args.length ? ` ${args.join(', ')}` : ''}` : `.macro ${m.name}(${args.join(', ')}) {`);
    for (const l of m.code) {
      if (l.startsWith('#')) {
        const [n, ...a] = l.slice(1).split(' ');
        out.push(`        ${spindleCall(n, a.map(x => (tass ? `\\${x}` : x)), lang)}`);
      } else if (l.endsWith(':')) out.push(tass ? l.slice(0, -1) : l);
      else out.push(`        ${l.replace(/\{(\w+)\}/g, tass ? '\\$1' : '$1')}`);
    }
    out.push(tass ? '        .endmacro' : '}');
  }
  return `${out.join('\n')}\n`;
}
