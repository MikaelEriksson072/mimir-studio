/* =====================================================================
 * The zero page (spec 10.7, the Assembler's Zero page tab): who uses each of its 256 bytes on a C64 (the 6510's port,
 * BASIC, the KERNAL, the KERNAL's tape and RS-232 routines only, or nobody), as "Mapping the Commodore 64" has them,
 * and which of them the Assembler's program uses: each instruction with a zero page operand (both bytes of a pointer
 * that (zp),y and (zp,x) read), read or written, at which lines, under which names. The bytes nobody else needs are
 * suggested where a name is given a zero page address.
 * ===================================================================== */
import type { Addr } from './types';
import type { AsmCheck } from './asm-project';
import { OPC } from './cpu/opcodes';

/** who uses a byte of the zero page on a C64: the 6510's port, BASIC (free once the program no longer goes back to it),
 *  the KERNAL, the KERNAL's tape and RS-232 routines only, or nobody */
export type ZpOwner = 'cpu' | 'basic' | 'kernal' | 'tape' | 'free';
export interface ZpByte { addr: Addr; owner: ZpOwner; name: string; desc: string }

/** the zero page's ranges: [first, last, owner, name, what it is] */
const RANGES: readonly [number, number, ZpOwner, string, string][] = [
  [0x00, 0x00, 'cpu', 'D6510', 'the 6510\'s data direction register'],
  [0x01, 0x01, 'cpu', 'R6510', 'the 6510\'s port: the memory configuration'],
  [0x02, 0x02, 'free', '', 'unused'],
  [0x03, 0x04, 'basic', 'ADRAY1', 'BASIC: the float to integer routine\'s address'],
  [0x05, 0x06, 'basic', 'ADRAY2', 'BASIC: the integer to float routine\'s address'],
  [0x07, 0x07, 'basic', 'CHARAC', 'BASIC: the character searched for'],
  [0x08, 0x08, 'basic', 'ENDCHR', 'BASIC: the end of a quoted string'],
  [0x09, 0x09, 'basic', 'TRMPOS', 'BASIC: the column of the last TAB or SPC'],
  [0x0a, 0x0a, 'basic', 'VERCK', 'BASIC: LOAD or VERIFY'],
  [0x0b, 0x0b, 'basic', 'COUNT', 'BASIC: the input buffer\'s index'],
  [0x0c, 0x0c, 'basic', 'DIMFLG', 'BASIC: arrays default DIM'],
  [0x0d, 0x0d, 'basic', 'VALTYP', 'BASIC: a string or a number'],
  [0x0e, 0x0e, 'basic', 'INTFLG', 'BASIC: an integer or a float'],
  [0x0f, 0x0f, 'basic', 'GARBFL', 'BASIC: garbage collection, LIST quote mode'],
  [0x10, 0x10, 'basic', 'SUBFLG', 'BASIC: subscripts, FN'],
  [0x11, 0x11, 'basic', 'INPFLG', 'BASIC: INPUT, GET or READ'],
  [0x12, 0x12, 'basic', 'TANSGN', 'BASIC: the sign of TAN, comparisons'],
  [0x13, 0x13, 'basic', 'CHANNL', 'BASIC: the current I/O channel'],
  [0x14, 0x15, 'basic', 'LINNUM', 'BASIC: a line number, an address (PEEK, POKE, SYS)'],
  [0x16, 0x16, 'basic', 'TEMPPT', 'BASIC: the temporary string stack\'s pointer'],
  [0x17, 0x18, 'basic', 'LASTPT', 'BASIC: the last temporary string'],
  [0x19, 0x21, 'basic', 'TEMPST', 'BASIC: the temporary string stack'],
  [0x22, 0x25, 'basic', 'INDEX', 'BASIC: pointers for its work'],
  [0x26, 0x2a, 'basic', 'RESHO', 'BASIC: a product of floats'],
  [0x2b, 0x2c, 'basic', 'TXTTAB', 'BASIC: the start of the program'],
  [0x2d, 0x2e, 'basic', 'VARTAB', 'BASIC: the start of the variables'],
  [0x2f, 0x30, 'basic', 'ARYTAB', 'BASIC: the start of the arrays'],
  [0x31, 0x32, 'basic', 'STREND', 'BASIC: the end of the arrays'],
  [0x33, 0x34, 'basic', 'FRETOP', 'BASIC: the bottom of the strings'],
  [0x35, 0x36, 'basic', 'FRESPC', 'BASIC: the string made last'],
  [0x37, 0x38, 'basic', 'MEMSIZ', 'BASIC: the top of its memory'],
  [0x39, 0x3a, 'basic', 'CURLIN', 'BASIC: the line running'],
  [0x3b, 0x3c, 'basic', 'OLDLIN', 'BASIC: the line of STOP or END'],
  [0x3d, 0x3e, 'basic', 'OLDTXT', 'BASIC: CONT\'s place'],
  [0x3f, 0x40, 'basic', 'DATLIN', 'BASIC: the line of DATA read'],
  [0x41, 0x42, 'basic', 'DATPTR', 'BASIC: the next DATA'],
  [0x43, 0x44, 'basic', 'INPPTR', 'BASIC: INPUT\'s place'],
  [0x45, 0x46, 'basic', 'VARNAM', 'BASIC: a variable\'s name'],
  [0x47, 0x48, 'basic', 'VARPNT', 'BASIC: a variable\'s value'],
  [0x49, 0x4a, 'basic', 'FORPNT', 'BASIC: FOR\'s variable'],
  [0x4b, 0x4c, 'basic', 'OPPTR', 'BASIC: the expression\'s operator'],
  [0x4d, 0x4d, 'basic', 'OPMASK', 'BASIC: the comparison'],
  [0x4e, 0x4f, 'basic', 'DEFPNT', 'BASIC: FN\'s definition'],
  [0x50, 0x52, 'basic', 'DSCPNT', 'BASIC: a string\'s descriptor'],
  [0x53, 0x53, 'basic', 'FOUR6', 'BASIC: garbage collection\'s step'],
  [0x54, 0x56, 'basic', 'JMPER', 'BASIC: a jump to a function'],
  [0x57, 0x60, 'basic', 'TEMPF', 'BASIC: floats for its work'],
  [0x61, 0x66, 'basic', 'FAC1', 'BASIC: floating point accumulator 1'],
  [0x67, 0x67, 'basic', 'SGNFLG', 'BASIC: a series\' sign'],
  [0x68, 0x68, 'basic', 'BITS', 'BASIC: FAC1\'s overflow'],
  [0x69, 0x6e, 'basic', 'FAC2', 'BASIC: floating point accumulator 2'],
  [0x6f, 0x6f, 'basic', 'ARISGN', 'BASIC: the signs of FAC1 and FAC2'],
  [0x70, 0x70, 'basic', 'FACOV', 'BASIC: FAC1\'s rounding'],
  [0x71, 0x72, 'basic', 'FBUFPT', 'BASIC: a series, the float to string buffer'],
  [0x73, 0x8a, 'basic', 'CHRGET', 'BASIC: CHRGET, the routine that reads the program (TXTPTR at $7a)'],
  [0x8b, 0x8f, 'basic', 'RNDX', 'BASIC: RND\'s seed'],
  [0x90, 0x90, 'kernal', 'STATUS', 'the KERNAL: the I/O status (ST)'],
  [0x91, 0x91, 'kernal', 'STKEY', 'the KERNAL: the STOP key (the IRQ writes it)'],
  [0x92, 0x92, 'tape', 'SVXT', 'the KERNAL\'s tape: timing'],
  [0x93, 0x93, 'kernal', 'VERCK', 'the KERNAL: LOAD or VERIFY'],
  [0x94, 0x94, 'kernal', 'C3PO', 'the KERNAL: a serial byte waiting'],
  [0x95, 0x95, 'kernal', 'BSOUR', 'the KERNAL: the serial byte waiting'],
  [0x96, 0x96, 'tape', 'SYNO', 'the KERNAL\'s tape: sync'],
  [0x97, 0x97, 'kernal', 'XSAV', 'the KERNAL: X kept by CHRIN and CHROUT'],
  [0x98, 0x98, 'kernal', 'LDTND', 'the KERNAL: the files open'],
  [0x99, 0x99, 'kernal', 'DFLTN', 'the KERNAL: the input device'],
  [0x9a, 0x9a, 'kernal', 'DFLTO', 'the KERNAL: the output device'],
  [0x9b, 0x9b, 'tape', 'PRTY', 'the KERNAL\'s tape: parity'],
  [0x9c, 0x9c, 'tape', 'DPSW', 'the KERNAL\'s tape: a byte read'],
  [0x9d, 0x9d, 'kernal', 'MSGFLG', 'the KERNAL: its messages on or off'],
  [0x9e, 0x9f, 'tape', 'PTR', 'the KERNAL\'s tape: its errors'],
  [0xa0, 0xa2, 'kernal', 'TIME', 'the KERNAL: the jiffy clock (the IRQ counts it)'],
  [0xa3, 0xa4, 'kernal', 'TSFCNT', 'the KERNAL: serial and tape bit counts'],
  [0xa5, 0xa5, 'tape', 'CNTDN', 'the KERNAL\'s tape: the sync countdown'],
  [0xa6, 0xa6, 'tape', 'BUFPNT', 'the KERNAL\'s tape: its buffer\'s index'],
  [0xa7, 0xab, 'tape', 'INBIT', 'the KERNAL\'s tape and RS-232: bits and parity'],
  [0xac, 0xad, 'kernal', 'SAL', 'the KERNAL: LOAD, SAVE and the screen\'s scrolling'],
  [0xae, 0xaf, 'kernal', 'EAL', 'the KERNAL: the end of LOAD and SAVE'],
  [0xb0, 0xb1, 'tape', 'CMP0', 'the KERNAL\'s tape: timing'],
  [0xb2, 0xb3, 'kernal', 'TAPE1', 'the KERNAL: the tape buffer\'s address'],
  [0xb4, 0xb6, 'tape', 'BITTS', 'the KERNAL\'s tape and RS-232: bits'],
  [0xb7, 0xb7, 'kernal', 'FNLEN', 'the KERNAL: the file name\'s length'],
  [0xb8, 0xb8, 'kernal', 'LA', 'the KERNAL: the logical file'],
  [0xb9, 0xb9, 'kernal', 'SA', 'the KERNAL: the secondary address'],
  [0xba, 0xba, 'kernal', 'FA', 'the KERNAL: the device'],
  [0xbb, 0xbc, 'kernal', 'FNADR', 'the KERNAL: the file name\'s address'],
  [0xbd, 0xbd, 'tape', 'ROPRTY', 'the KERNAL\'s tape and RS-232: a byte, its parity'],
  [0xbe, 0xbe, 'tape', 'FSBLK', 'the KERNAL\'s tape: the blocks left'],
  [0xbf, 0xbf, 'tape', 'MYCH', 'the KERNAL\'s tape: a byte'],
  [0xc0, 0xc0, 'tape', 'CAS1', 'the KERNAL\'s tape: the motor'],
  [0xc1, 0xc2, 'kernal', 'STAL', 'the KERNAL: the start of LOAD and SAVE'],
  [0xc3, 0xc4, 'kernal', 'MEMUSS', 'the KERNAL: LOAD\'s address'],
  [0xc5, 0xc5, 'kernal', 'LSTX', 'the KERNAL: the key pressed (the IRQ writes it)'],
  [0xc6, 0xc6, 'kernal', 'NDX', 'the KERNAL: the keys in the buffer'],
  [0xc7, 0xc7, 'kernal', 'RVS', 'the KERNAL: reverse characters'],
  [0xc8, 0xc8, 'kernal', 'INDX', 'the KERNAL: the end of the line typed'],
  [0xc9, 0xca, 'kernal', 'LXSP', 'the KERNAL: where the line typed starts'],
  [0xcb, 0xcb, 'kernal', 'SFDX', 'the KERNAL: the key (the IRQ writes it)'],
  [0xcc, 0xcf, 'kernal', 'BLNSW', 'the KERNAL: the cursor\'s blink (the IRQ writes it)'],
  [0xd0, 0xd0, 'kernal', 'CRSW', 'the KERNAL: input from the screen or the keyboard'],
  [0xd1, 0xd2, 'kernal', 'PNT', 'the KERNAL: the cursor\'s line on the screen'],
  [0xd3, 0xd3, 'kernal', 'PNTR', 'the KERNAL: the cursor\'s column'],
  [0xd4, 0xd4, 'kernal', 'QTSW', 'the KERNAL: quote mode'],
  [0xd5, 0xd5, 'kernal', 'LNMX', 'the KERNAL: the screen line\'s length'],
  [0xd6, 0xd6, 'kernal', 'TBLX', 'the KERNAL: the cursor\'s row'],
  [0xd7, 0xd7, 'kernal', 'DATA', 'the KERNAL: the character printed last'],
  [0xd8, 0xd8, 'kernal', 'INSRT', 'the KERNAL: inserts to do'],
  [0xd9, 0xf2, 'kernal', 'LDTB1', 'the KERNAL: the screen\'s line links'],
  [0xf3, 0xf4, 'kernal', 'USER', 'the KERNAL: the cursor\'s line in colour RAM'],
  [0xf5, 0xf6, 'kernal', 'KEYTAB', 'the KERNAL: the keyboard\'s table (the IRQ reads it)'],
  [0xf7, 0xfa, 'tape', 'RIBUF', 'the KERNAL\'s RS-232: its buffers'],
  [0xfb, 0xfe, 'free', '', 'free: the KERNAL and BASIC leave it'],
  [0xff, 0xff, 'basic', 'BASZPT', 'BASIC: a float made a string'],
];

/** The zero page's 256 bytes as a C64 uses them. */
export const ZERO_PAGE: readonly ZpByte[] = (() => {
  const out: ZpByte[] = [];
  for (const [a, b, owner, name, desc] of RANGES) for (let x = a; x <= b; x++) out.push({ addr: x, owner, name: name && b > a ? `${name}${x === a ? '' : `+${x - a}`}` : name, desc });
  return out;
})();

/** the owners in words, for a byte the program uses there */
export const ZP_OWNER_TEXT: Readonly<Record<ZpOwner, string>> = {
  cpu: 'the 6510\'s own', basic: 'BASIC\'s (free when the program does not use BASIC or go back to it)',
  kernal: 'the KERNAL\'s (its IRQ, screen editor and I/O routines use it)', tape: 'the KERNAL\'s tape and RS-232 routines\' (free when the program uses neither)',
  free: 'free (the KERNAL and BASIC leave it)',
};

/** a line of the sources that reads or writes a byte of the zero page */
export interface ZpUseLine { file: string; line: number; addr: Addr; how: 'read' | 'write' | 'rmw' | 'pointer'; indexed: boolean }
/** a byte of the zero page the program uses: its names, the lines, how */
export interface ZpUse { addr: Addr; names: string[]; reads: number; writes: number; pointer: boolean; lines: ZpUseLine[] }

export interface ZpMap {
  /** the bytes the program uses, in order */
  used: ZpUse[];
  /** the bytes nobody uses (the free ones), then the tape's and BASIC's, the program not using them */
  free: ZpByte[];
}

/** The program's use of the zero page (`c`, the last check that assembled): each instruction with a zero page
 *  operand, an absolute one under $0100 too (lda.abs $fb), both bytes of the pointer (zp),y and (zp,x) read. */
export function asmZeroPage(c: Pick<AsmCheck, 'asm' | 'files' | 'fileOf' | 'names' | 'vars'>): ZpMap {
  const { mem, ops, lines } = c.asm;
  const uses = new Map<number, ZpUse>();
  const use = (b: number) => { let u = uses.get(b); if (!u) uses.set(b, u = { addr: b, names: [], reads: 0, writes: 0, pointer: false, lines: [] }); return u; };
  for (let a = 0; a < 0x10000; a++) {
    if (!ops[a]) continue;
    const o = OPC[mem[a]];
    let b: number;
    if (o.mode === 'zp' || o.mode === 'zpx' || o.mode === 'zpy' || o.mode === 'izx' || o.mode === 'izy') b = mem[(a + 1) & 0xffff];
    else if ((o.mode === 'abs' || o.mode === 'abx' || o.mode === 'aby') && o.flow === 'seq' && mem[(a + 2) & 0xffff] === 0) b = mem[(a + 1) & 0xffff];
    else continue;
    const f = c.fileOf[a], l = lines[a], file = f ? c.files[f - 1] : null;
    const ptr = o.mode === 'izx' || o.mode === 'izy', indexed = o.mode !== 'zp' && o.mode !== 'abs';
    const how: ZpUseLine['how'] = ptr ? 'pointer' : o.access === 'write' ? 'write' : o.access === 'rmw' ? 'rmw' : 'read';
    for (const x of ptr ? [b, (b + 1) & 0xff] : [b]) {
      const u = use(x);
      if (how === 'write' || how === 'rmw') u.writes++;
      if (how !== 'write') u.reads++;
      if (ptr) u.pointer = true;
      if (file && l && !u.lines.some(y => y.file === file && y.line === l)) u.lines.push({ file, line: l, addr: a, how, indexed });
    }
  }
  // the program's names of the bytes it uses (its labels and constants under $0100)
  for (const [n, v] of c.names) if (v >= 0 && v < 0x100 && uses.has(v)) uses.get(v)!.names.push(n);
  // (and Kick Assembler's .vars: `.var ptr = $fb` names a byte as a constant does)
  for (const [n, v] of c.vars ?? []) if (Number.isInteger(v) && v >= 0 && v < 0x100 && uses.has(v)) uses.get(v)!.names.push(n);
  const used = [...uses.values()].sort((x, y) => x.addr - y.addr);
  for (const u of used) u.lines.sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line);
  const rank: Partial<Record<ZpOwner, number>> = { free: 0, tape: 1, basic: 2 };
  const free = ZERO_PAGE.filter(z => rank[z.owner] != null && !uses.has(z.addr)).sort((x, y) => rank[x.owner]! - rank[y.owner]! || x.addr - y.addr);
  return { used, free };
}
