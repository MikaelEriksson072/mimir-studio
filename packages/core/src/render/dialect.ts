/* =====================================================================
 * The assemblers the source can be written for (Settings.assembler, spec 11.8): Kick Assembler 5.x and 64tass.
 * The renderer builds one line model for both; what differs is how a line is spelled: the directives, the comments,
 * the forced addressing, the names of the undocumented opcodes, the encodings. Everything 64tass is written for
 * 64tass 1.57 run with -a (ASCII sources: the PETSCII encodings) and -C (case-sensitive names), as Mimir builds it.
 * ===================================================================== */
import type { AssemblerId, ForcedMode, Line, Settings, Token } from '../types';
import type { OpcodeInfo } from '../cpu/opcodes';
import { ENC, TASS_ENC, tassName } from '../cpu/opcodes';
import { TASS_ALL_MNEMONICS } from '../verify/tass-cpu';

export type { AssemblerId };

/** the assembler of a project's settings (old project files have none: Kick Assembler) */
export const assemblerOf = (S: Partial<Pick<Settings, 'assembler'>> | undefined): AssemblerId => (S?.assembler === '64tass' ? '64tass' : 'kick');
export const isTass = (S: Partial<Pick<Settings, 'assembler'>> | undefined): boolean => assemblerOf(S) === '64tass';

export interface AssemblerInfo {
  id: AssemblerId;
  /** its name in the UI */
  name: string;
  /** the version the source is written for, in the source's head */
  title: string;
  /** a comment to the end of the line */
  comment: string;
}

export const ASSEMBLERS: Readonly<Record<AssemblerId, AssemblerInfo>> = {
  kick: { id: 'kick', name: 'Kick Assembler', title: 'Kick Assembler 5.x', comment: '//' },
  '64tass': { id: '64tass', name: '64tass', title: '64tass 1.57 (-a -C)', comment: ';' },
};

/** the arguments Mimir always gives 64tass besides the source, the output and the label file: ASCII sources (the
 *  PETSCII encodings, -a), case-sensitive names (-C) and a PRG with its load address */
export const TASS_FIXED_ARGS = ['-a', '-C', '--cbm-prg'] as const;

/** A mnemonic as the assembler writes it: always lower case (Kick Assembler 5.25 rejects upper-case ones, and 64tass
 *  with -C), with 64tass's names for the undocumented opcodes whose names differ (isb, asr, sbx, ane, sha, shs, lds) */
export const asmMnemonic = (mn: string, asm: AssemblerId = 'kick'): string => (asm === '64tass' ? tassName(mn) : mn).toLowerCase();

/** the assembler writes the opcode by its mnemonic and gives that byte back (otherwise the source has it as .byte) */
export const writesOpcode = (o: OpcodeInfo, asm: AssemblerId = 'kick'): boolean => (asm === '64tass' ? o.tass : o.kick);

/** An instruction's mnemonic with its forced addressing: Kick's suffix (`lda.abs $0002`, `lda.zp label`) or 64tass's
 *  operator before the operand (`lda @w $0002`). 64tass picks the zero page itself for a label below $100, defined
 *  before or after (it goes on with passes until the sizes settle), so `.zp` needs nothing there. */
export function forcedMnemonic(mn: string, ext: ForcedMode, asm: AssemblerId = 'kick'): { mn: string; pre: string } {
  if (asm !== '64tass') return { mn: asmMnemonic(mn, asm) + ext, pre: '' };
  return { mn: asmMnemonic(mn, asm), pre: ext === '.abs' ? '@w ' : '' };
}

/** 64tass's builtin functions and constants a label must not hide: the generated source calls them (binary, len,
 *  format) and its flags are true or false */
const TASS_TAKEN = new Set(['true', 'false', 'binary', 'len', 'format', 'size']);

/** A name the assembler takes as a label of the whole source: Kick Assembler's rules (validLabel), and for 64tass
 *  also not one of its mnemonics, not one of the names TASS_TAKEN has, and not starting with `_` (a label that is
 *  local to the label before it in 64tass, measured: `jmp _loc` after another label is "not defined") */
export function labelFor(asm: AssemblerId, name: string, valid: (n: string) => boolean): boolean {
  if (!valid(name)) return false;
  if (asm !== '64tass') return true;
  return !name.startsWith('_') && !TASS_ENC[name.toUpperCase()] && !TASS_TAKEN.has(name);
}

/** whether a mnemonic (any case) is one of the assembler's */
export const isMnemonic = (name: string, asm: AssemblerId = 'kick'): boolean => !!(asm === '64tass' ? TASS_ENC : ENC)[name.toUpperCase()];

/* ---------- which of the two a source is written for ---------- */

const words = (s: string): readonly string[] => s.trim().split(/\s+/);
/** The directives a statement starts with in one of them only (each asked for each name, Kick Assembler 5.25 and 64tass
 *  1.57: tests). `.macro m(a) {` is one that both have: `m .macro a` in 64tass. */
export const OWN_DIRECTIVES: Readonly<Record<AssemblerId, readonly string[]>> = {
  kick: words(`pc label const eval pseudopc pseudocommand encoding filenamespace segmentdef segmentout file enum print printnow
    memblock lohifill fillword modify filemodify plugin disk by wo te dw import errorif asserterror watch`),
  '64tass': words(`include binclude binary logical here endlogical enc encode endencode cdef edef tdef ptext char sint long lint
    dint addr rta shift shiftl block bend endblock proc pend endproc endm endmacro endsegment sfunction endf endfunction
    ifeq ifne ifpl ifmi fi endif elsif else switch case default endswitch next rept endrept bfor brept bwhile endfor endwhile
    continue breakif goto lbl comment endc endcomment check cerror cwarn warn weak endweak offs section send endsection dsection
    dstruct ends endstruct union dunion endu endunion page endp endpage virtual endv endvirtual endn endnamespace with endwith
    databank dpage as xs xl autsiz mansiz seed eor option proff pron hidemac showmac end`),
};
/** Kick Assembler's preprocessor (`#name` calls a macro in 64tass) */
const PREPROCESSOR = 'import|importif|importonce|define|undef|if|elif|else|endif';
/** How a statement starts, or what is in it, in one of them only: strings are `""` here and comments left out. What both
 *  take is no sign: `* = $1000`, a label with a colon, `.byte`, `.text`, `.fill`, `.if x`. */
const OWN: Readonly<Record<AssemblerId, RegExp>> = {
  kick: new RegExp(`^(?:#(?:${PREPROCESSOR})\\b|\\.(?:${OWN_DIRECTIVES.kick.join('|')}|var)\\b|\\.segment\\s+\\w|\\.(?:macro|function)\\s+@?\\w+\\s*\\(|\\.for\\s*\\(\\s*var\\b|\\.cpu\\s+_|\\*\\s*=.*"|!\\w*:|:\\w|\\})`
    + '|\\{(?:\\s*$|.*\\})|\\bBasicUpstart2?\\s*\\(|\\bLoad(?:Sid|Binary|Picture)\\s*\\(|(?:^|[\\s,(])!\\w*[-+]+(?![\\w$%(])'),
  '64tass': new RegExp(`^(?:\\.(?:${OWN_DIRECTIVES['64tass'].join('|')}|null)\\b|\\.cpu\\s*"|(?!else\\b)[A-Za-z_]\\w*(?:\\s*:?=(?!=|.*,$)|\\s+\\.\\w)|[-+](?:\\s|$)|#(?!(?:${PREPROCESSOR})\\b)[A-Za-z_])`
    + '|^(?:b(?:cc|cs|eq|mi|ne|pl|vc|vs)|jmp|jsr)\\s+[-+]+$|\\\\[\\w@]'),
};
const instruction = (word: string): boolean => isMnemonic(word) || TASS_ALL_MNEMONICS.has(word.toLowerCase());

/**
 * The assembler a source of the user's is likely written for (Pack a file, a folder opened in the Assembler, a file put
 * in the library: with no project to say), by what only one of them takes. A directive counts for two, a comment (`//`
 * and `/* *\/`, or `;`) and a label without its colon for one. `tie`: the one it is when nothing tells.
 */
export function guessAssembler(text: string, tie: AssemblerId = 'kick'): AssemblerId {
  let kick = 0, tass = 0, inside = false;
  for (const raw of text.split(/\r?\n/).slice(0, 2000)) {
    let line = raw.replace(/"[^"]*"/g, '""');
    // (`.for (var i = 0; i < 8; i++)` has no comment)
    if (/^\s*\.for\s*\(/.test(line)) line = line.replace(/;/g, ',');
    // (what is in a block comment is no code)
    if (inside) { const end = line.indexOf('*/'); if (end < 0) continue; inside = false; line = line.slice(end + 2); }
    const c = /\/\/|\/\*|;/.exec(line), code = (c ? line.slice(0, c.index) : line).trimEnd();
    // the statement, without a label that has its colon
    const s = code.trim().replace(/^[A-Za-z_]\w*:(?!=)\s*/, '');
    if (c && c[0] !== ';') { kick++; inside = c[0] === '/*' && line.indexOf('*/', c.index + 2) < 0; }
    else if (c) {
      // (`lda #0 ; sta $d020` is two statements in Kick Assembler, and `;;;` is nothing in both)
      const said = line.slice(c.index).replace(/^[;\s]+/, ''), word = /^[a-z]{3}(?=\s*(?:$|;|[#$%(<>*]))/i.exec(said)?.[0];
      if (said && (!code || (/\s/.test(line[c.index - 1]) && !(word && instruction(word))))) tass++;
    }
    if (!s) continue;
    if (OWN['64tass'].test(s)) tass += 2;
    else if (OWN.kick.test(s)) kick += 2;
    else {
      const m = /^([A-Za-z_]\w*)(?:\s+([A-Za-z]+)\b.*)?$/.exec(code);
      if (m && !instruction(m[1]) && (!m[2] || instruction(m[2]))) tass++;
    }
  }
  return tass > kick ? '64tass' : kick > tass ? 'kick' : tie;
}

/* ---------- the lines that differ ---------- */

const p = (s: string): Token => ({ t: 'p', s });
const dir = (s: string): Token => ({ t: 'dir', s });

/** `.pc = $0810 "Code"` or `* = $0810` (64tass has no segment names there) */
export const pcTokens = (asm: AssemblerId, at: Token[], name: string): Token[] =>
  asm === '64tass' ? [dir('*'), p(' = '), ...at] : [dir('.pc'), p(' = '), ...at, p(' '), { t: 'str', s: `"${name}"` }];

/** the line that puts the bytes after it at an address: Kick's `.pc = $0810 "Code"`, 64tass's `* = $0810 ; Code` (the
 *  name as its comment, which the built-in 64tass assembler takes for its memory map) */
export const pcLine = (asm: AssemblerId, a: number, at: Token[], name: string): Line =>
  ({ k: 'dir', a, n: 0, tok: pcTokens(asm, at, name), ...(asm === '64tass' ? { cmt: name } : {}) });

/** `.label name = $fb` or `name = $fb` */
export const defineTokens = (asm: AssemblerId, name: Token, value: Token[]): Token[] =>
  asm === '64tass' ? [name, p(' = '), ...value] : [dir('.label'), p(' '), name, p(' = '), ...value];

/** `.import binary "gfx/charset_3000.bin"` or `.binary "…"` */
export const binaryTokens = (asm: AssemblerId, path: string): Token[] =>
  [dir(asm === '64tass' ? '.binary' : '.import binary'), p(' '), { t: 'str', s: `"${path}"` }];

/** `#import "include/c64-hardware.asm"` or `.include "…"` */
export const includeTokens = (asm: AssemblerId, path: string): Token[] =>
  [dir(asm === '64tass' ? '.include' : '#import'), p(' '), { t: 'str', s: `"${path}"` }];

/** a relocated block's start: `.pseudopc $c000 {` or `.logical $c000` */
export const logicalTokens = (asm: AssemblerId, at: Token): Token[] =>
  asm === '64tass' ? [dir('.logical'), p(' '), at] : [dir('.pseudopc'), p(' '), at, p(' {')];
/** and its end: `}` or `.here` */
export const logicalEndTokens = (asm: AssemblerId): Token[] => [dir(asm === '64tass' ? '.here' : '}')];

/** a block left out of the build: `#if INCLUDE_x` / `#else` / `#endif`, or `.if INCLUDE_x` / `.else` / `.endif` */
export const ifTokens = (asm: AssemblerId, name: string): Token[] => [dir(asm === '64tass' ? '.if' : '#if'), p(' '), { t: 'def', s: name }];
export const elseTokens = (asm: AssemblerId): Token[] => [dir(asm === '64tass' ? '.else' : '#else')];
export const endifTokens = (asm: AssemblerId): Token[] => [dir(asm === '64tass' ? '.endif' : '#endif')];

/** the start and end lines of a block comment: `/*` `*\/`, or 64tass's `.comment` `.endc` */
export const blockComment = (asm: AssemblerId): [string, string] => (asm === '64tass' ? ['.comment', '.endc'] : ['/*', '*/']);
/** a line of text inside a block comment, kept from ending it early: Kick's `*\/` broken up, and in 64tass a line
 *  that starts with `.endc` or `.endcomment` (any case) given a `;` before it */
export const inBlockComment = (asm: AssemblerId, text: string): string =>
  asm === '64tass' ? (/^\s*\.endc(omment)?\b/i.test(text) ? `;${text}` : text) : text.replace(/\*\//g, '* /');

/** a line that defines a label as an address: Kick's `.label name = $fb`, 64tass's `name = $fb` (not a namespace's
 *  `music .namespace`, a flag's `INCLUDE_x = false` is one too: the callers look the name up among the labels) */
export const isLabelDefinition = (l: { k: string; tok?: Token[] }): boolean =>
  l.k === 'dir' && !!l.tok && (l.tok[0]?.s === '.label' || (l.tok[0]?.t === 'def' && l.tok[1]?.t === 'p' && l.tok[1].s === ' = '));

/** Directives written at column 0 (everything else is indented): Kick Assembler's (a cartridge's banks in one source,
 *  13.9c, add the segments, the image's file and each bank's namespace, and a relocated block its `.pseudopc`, 8.1b),
 *  and 64tass's (`*`, its `.include`, `.cpu`, `.logical`, `.here`, the conditions and the music's `.namespace`) */
export const TOP_LEVEL_DIRECTIVES = ['#import', '#define', '#if', '#else', '#endif', '.label', '.const', '.var', '.pc', '.pseudopc', 'BasicUpstart2', '.file', '.segmentdef', '.segment', '.namespace', '}',
  '*', '.include', '.cpu', '.logical', '.here', '.if', '.else', '.endif', '.endnamespace'];
