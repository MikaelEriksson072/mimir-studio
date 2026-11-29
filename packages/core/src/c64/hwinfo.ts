/* =====================================================================
 * What an address of the C64's hardware is, for the hover over one: an I/O register bit by bit (ioregs.ts), a vector
 * (the KERNAL's in RAM at $0314-$0333, BASIC's at $0300-$030b and $0311, the BASIC ROM's at $a000, the 6510's at
 * $fffa-$ffff), or a routine of the ROMs a program calls, with what it is called with and what it gives back (the C64
 * Programmer's Reference Guide's KERNAL table; BASIC's statements, functions and the routines under them, checked
 * against the ROM: its dispatch tables at $a00c and $a052, each routine's code). With the instructions before the
 * line: what a store writes, and the registers and the carry a call is made with.
 * ===================================================================== */
import type { Addr } from '../types';
import { callRegs, ioRegister, ioRegisterHead, ioRegisterMarkdown, storedLoad, type CallRegs, type HwRegister, type PriorIns } from './ioregs';

const hx = (v: number, d = 4) => `$${v.toString(16).padStart(d, '0')}`;

/* ---------- vectors ---------- */

export interface HwVector {
  kind: 'vector';
  /** the address asked for, and the vector's first byte (its low byte; the next is the high) */
  addr: Addr; base: Addr;
  name: string;
  chip: 'KERNAL' | 'BASIC' | '6510';
  title: string;
  desc: string;
  /** where it points as the KERNAL or BASIC sets it (the RAM vectors) or as the ROM has it (the 6510's, $a000's) */
  deflt: Addr;
  notes: string[];
}

type VecDef = Omit<HwVector, 'kind' | 'addr' | 'base'>;
const VECTORS = new Map<Addr, VecDef>();
const IRQ_SET = 'Set it with the interrupts off: sei / lda #<irq / sta $0314 / lda #>irq / sta $0315 / cli';
VECTORS.set(0x0314, {
  name: 'CINV', chip: 'KERNAL', title: 'IRQ vector', deflt: 0xea31,
  desc: 'Where the KERNAL\'s IRQ entry ($ff48) jumps after it has pushed A, X and Y, when the interrupt is no BRK: the VIC-II\'s and CIA 1\'s IRQs. The KERNAL sets $ea31, its IRQ routine (the clock, the cursor, the keyboard).',
  notes: [IRQ_SET, 'End the program\'s routine with jmp $ea31 (the KERNAL\'s work too: the keyboard keeps working) or jmp $ea81 (pull Y, X and A and rti)', 'With the KERNAL banked out ($01 = $35 or $34) the CPU goes through the RAM at $fffe instead, and this vector is not used'],
});
VECTORS.set(0x0316, {
  name: 'CBINV', chip: 'KERNAL', title: 'BRK vector', deflt: 0xfe66,
  desc: 'Where the KERNAL\'s IRQ entry ($ff48) jumps when the interrupt is a BRK instruction. The KERNAL sets $fe66, BASIC\'s warm start (READY.); a monitor points it at itself.',
  notes: [],
});
VECTORS.set(0x0318, {
  name: 'NMINV', chip: 'KERNAL', title: 'NMI vector', deflt: 0xfe47,
  desc: 'Where the KERNAL\'s NMI entry ($fe43) jumps: on the RESTORE key and CIA 2\'s interrupts (RS-232, a timer). The KERNAL sets $fe47 (RUN/STOP + RESTORE resets the screen and BASIC).',
  notes: ['Pointing it at an rti turns RESTORE off; CIA 2\'s NMI that is not acknowledged (lda $dd0d) blocks RESTORE too', 'With the KERNAL banked out the CPU goes through the RAM at $fffa instead'],
});
for (const [at, name, call, routine, deflt] of [
  [0x031a, 'IOPEN', 'OPEN', 0xffc0, 0xf34a], [0x031c, 'ICLOSE', 'CLOSE', 0xffc3, 0xf291], [0x031e, 'ICHKIN', 'CHKIN', 0xffc6, 0xf20e],
  [0x0320, 'ICKOUT', 'CHKOUT', 0xffc9, 0xf250], [0x0322, 'ICLRCH', 'CLRCHN', 0xffcc, 0xf333], [0x0324, 'IBASIN', 'CHRIN', 0xffcf, 0xf157],
  [0x0326, 'IBSOUT', 'CHROUT', 0xffd2, 0xf1ca], [0x0328, 'ISTOP', 'STOP', 0xffe1, 0xf6ed], [0x032a, 'IGETIN', 'GETIN', 0xffe4, 0xf13e],
  [0x032c, 'ICLALL', 'CLALL', 0xffe7, 0xf32f], [0x0330, 'ILOAD', 'LOAD', 0xffd5, 0xf4a5], [0x0332, 'ISAVE', 'SAVE', 0xffd8, 0xf5ed],
] as const) {
  VECTORS.set(at, {
    name, chip: 'KERNAL', title: `${call} vector`, deflt,
    desc: `Where the KERNAL's ${call} (jsr ${hx(routine)}) goes: the KERNAL sets ${hx(deflt)}, its own ${call}. A fast loader, a cartridge or a program that sends the screen's output elsewhere points it at a routine of its own.`,
    notes: name === 'ISTOP' ? ['Pointing it at a routine that returns with Z clear (lda #1 / rts) turns RUN/STOP off'] : name === 'ILOAD' || name === 'ISAVE' ? ['Fast loaders (Action Replay, JiffyDOS, Epyx FastLoad) point it at their own LOAD or SAVE'] : [],
  });
}
VECTORS.set(0x032e, {
  name: 'USRCMD', chip: 'KERNAL', title: 'User vector', deflt: 0xfe66,
  desc: 'Not used by the KERNAL itself (a vector for the user\'s own command, as a monitor\'s); it sets $fe66, BASIC\'s warm start.',
  notes: [],
});
VECTORS.set(0xfffa, {
  name: 'NMI_VECTOR', chip: '6510', title: 'NMI vector', deflt: 0xfe43,
  desc: 'Where the 6510 goes on an NMI (the RESTORE key, CIA 2). The KERNAL ROM has $fe43, which jumps through $0318; with the KERNAL banked out ($01 = $35 or $34) the CPU reads the RAM under it, which the program sets.',
  notes: ['An NMI routine of the program\'s own (through RAM) pushes and pulls A, X and Y itself and ends with rti'],
});
VECTORS.set(0xfffc, {
  name: 'RESET_VECTOR', chip: '6510', title: 'reset vector', deflt: 0xfce2,
  desc: 'Where the 6510 starts at a reset. The KERNAL ROM has $fce2, its cold start; at a reset the 6510\'s port makes the KERNAL visible, so the RAM under it is never used for this.',
  notes: [],
});
VECTORS.set(0xfffe, {
  name: 'IRQ_VECTOR', chip: '6510', title: 'IRQ and BRK vector', deflt: 0xff48,
  desc: 'Where the 6510 goes on an IRQ (the VIC-II, CIA 1) and on a BRK. The KERNAL ROM has $ff48, which pushes A, X and Y and jumps through $0314 or $0316; with the KERNAL banked out ($01 = $35 or $34) the CPU reads the RAM under it: a program\'s own raster IRQ sets $fffe/$ffff there.',
  notes: ['A routine reached through the RAM at $fffe pushes and pulls A, X and Y itself (nothing has pushed them) and ends with rti; it acknowledges its interrupt itself ($d019, $dc0d)'],
});
// BASIC's: in RAM (INITV, $e453, sets them from $e447 at the cold start), USR's, and the two at the BASIC ROM's start
const BAS_EXT = 'A BASIC extension points it at a routine of its own, which goes on to BASIC\'s for what it does not do itself';
VECTORS.set(0x0300, {
  name: 'IERROR', chip: 'BASIC', title: 'error vector', deflt: 0xe38b,
  desc: 'Where ERROR ($a437) goes with X the error\'s number. BASIC sets $e38b, which prints ?… ERROR (IN and the line in a program) and READY.; with X $80 or more READY. alone.',
  notes: ['A program that traps BASIC\'s errors, or turns RUN/STOP off, points it at a routine of its own'],
});
VECTORS.set(0x0302, {
  name: 'IMAIN', chip: 'BASIC', title: 'main loop vector', deflt: 0xa483,
  desc: 'Where READY. ($a474) goes: BASIC\'s main loop, $a483, reads a line (INLIN), tokenises it (CRUNCH) and runs it, or adds it to the program when it starts with a number.',
  notes: ['Autostart: a file loaded with ,8,1 over $0302 points it at its own code, which runs when LOAD is done and BASIC goes to READY.'],
});
VECTORS.set(0x0304, {
  name: 'ICRNCH', chip: 'BASIC', title: 'tokenise vector', deflt: 0xa57c,
  desc: 'How CRUNCH ($a579) turns a typed line\'s keywords into tokens; BASIC sets $a57c.',
  notes: [BAS_EXT + ': keywords of its own'],
});
VECTORS.set(0x0306, {
  name: 'IQPLOP', chip: 'BASIC', title: 'LIST token vector', deflt: 0xa71a,
  desc: 'How LIST prints a token as its keyword; BASIC sets $a71a.',
  notes: [BAS_EXT + ': its own keywords listed'],
});
VECTORS.set(0x0308, {
  name: 'IGONE', chip: 'BASIC', title: 'statement vector', deflt: 0xa7e4,
  desc: 'How BASIC runs the next statement (GONE, $a7e1, from NEWSTT): BASIC sets $a7e4, which reads the next character (CHRGET) and runs its statement.',
  notes: [BAS_EXT + ': statements of its own'],
});
VECTORS.set(0x030a, {
  name: 'IEVAL', chip: 'BASIC', title: 'expression item vector', deflt: 0xae86,
  desc: 'How BASIC evaluates one item of an expression (EVAL, $ae83): a number, a variable, a function or ( … ). BASIC sets $ae86.',
  notes: [BAS_EXT + ': functions of its own, numbers in hex'],
});
VECTORS.set(0x0311, {
  name: 'USRADD', chip: 'BASIC', title: 'USR vector', deflt: 0xb248,
  desc: 'Where USR() goes: $0310 holds a jmp to it. The argument is in FAC ($61-$66) and the result goes back there. BASIC sets $b248, ?ILLEGAL QUANTITY ERROR.',
  notes: [],
});
VECTORS.set(0xa000, {
  name: 'BASIC_COLD', chip: 'BASIC', title: 'cold start vector', deflt: 0xe394,
  desc: 'Where the KERNAL\'s reset ($fce2) starts BASIC: jmp ($a000). The BASIC ROM has $e394, which sets up BASIC\'s vectors and RAM, prints the start-up message and goes to READY.',
  notes: ['It is in the BASIC ROM: a store here writes the RAM under it, which jmp ($a000) reads only with BASIC banked out ($01 = $36 or less)'],
});
VECTORS.set(0xa002, {
  name: 'BASIC_WARM', chip: 'BASIC', title: 'warm start vector', deflt: 0xe37b,
  desc: 'Where RUN/STOP + RESTORE and BRK ($fe66) go: jmp ($a002). The BASIC ROM has $e37b, which resets the channels and BASIC\'s stack and goes to READY.; the program stays.',
  notes: ['It is in the BASIC ROM: a store here writes the RAM under it, which jmp ($a002) reads only with BASIC banked out ($01 = $36 or less)'],
});

/** The vector at `addr` (either of its two bytes): the KERNAL's in RAM at $0314-$0333, BASIC's at $0300-$030b and
 *  $0311, the BASIC ROM's at $a000 and $a002, or the 6510's at $fffa-$ffff. */
export function hwVector(addr: Addr): HwVector | null {
  const base = VECTORS.has(addr) ? addr : VECTORS.has(addr - 1) ? addr - 1 : null;
  if (base == null) return null;
  return { kind: 'vector', addr, base, ...VECTORS.get(base)! };
}

/* ---------- ROM routines ---------- */

/** a register (or the carry or Z, or a pair of registers holding an address or a number: the first the low byte), or a
 *  place in memory BASIC's routines work on (FAC, ARG, TXTPTR, `$14/$15`: the first the low byte), and what it holds */
export interface RoutineReg { reg: 'A' | 'X' | 'Y' | 'C' | 'Z' | 'X/Y' | 'A/Y' | 'X/A' | 'Y/A' | 'FAC' | 'ARG' | 'TXTPTR' | `$${string}`; desc: string }

export interface HwRoutine {
  kind: 'routine';
  addr: Addr;
  name: string;
  rom: 'KERNAL' | 'BASIC';
  title: string;
  desc: string;
  /** what it is called with */
  inputs: RoutineReg[];
  /** what it gives back */
  outputs: RoutineReg[];
  /** the registers it changes ('' none) */
  changes: string;
  /** the routines to call before it */
  first?: string;
  /** its errors (the carry set and A the error, or READST) */
  errors?: string;
  /** the vector it jumps through */
  via?: Addr;
  notes: string[];
}

/** (its ROM: BASIC below $c000, else the KERNAL; BASIC's code in the KERNAL ROM and CHRGET in zero page say so) */
type RtDef = Omit<HwRoutine, 'kind' | 'addr' | 'rom'> & { rom?: HwRoutine['rom'] };
const ROUTINES = new Map<Addr, RtDef>();
const R = (at: Addr, d: Omit<RtDef, 'inputs' | 'outputs' | 'notes'> & Partial<Pick<RtDef, 'inputs' | 'outputs' | 'notes'>>) => ROUTINES.set(at, { inputs: [], outputs: [], notes: [], ...d });
const READST = 'see READST ($ffb7)';
const BUS = 'The serial bus\'s low-level routines: OPEN, CHKIN, CHKOUT and LOAD use them for you';

R(0xff81, { name: 'CINT', title: 'Set up the screen editor', desc: 'Sets up the VIC-II and the screen editor: the screen at $0400 cleared, the cursor home, the keyboard\'s and the screen\'s variables.', changes: 'A, X, Y' });
R(0xff84, { name: 'IOINIT', title: 'Set up the I/O', desc: 'Sets up the CIAs (timer A for the 60 Hz IRQ, the keyboard, the serial bus), the SID\'s volume (0) and the 6510\'s port ($00 = $2f, $01 = $e7).', changes: 'A, X, Y' });
R(0xff87, { name: 'RAMTAS', title: 'Clear and test the RAM', desc: 'Clears zero page and pages 2 and 3, finds the top of the RAM by testing it (MEMTOP), and sets the tape buffer ($033c) and the screen\'s page ($0288 = 4).', changes: 'A, X, Y' });
R(0xff8a, { name: 'RESTOR', title: 'Set the KERNAL\'s vectors', desc: 'Sets the vectors at $0314-$0333 to the KERNAL\'s own routines again.', changes: 'A, X, Y' });
R(0xff8d, {
  name: 'VECTOR', title: 'Read or set all the vectors', desc: 'Copies the 16 vectors at $0314-$0333 to a list of 32 bytes, or sets them from it.', changes: 'A, Y',
  inputs: [{ reg: 'C', desc: 'Set: copy the vectors into the list. Clear: set them from the list' }, { reg: 'X/Y', desc: 'The list\'s address (32 bytes)' }],
  notes: ['To change one vector, store it yourself with the interrupts off (sei … cli)'],
});
R(0xff90, { name: 'SETMSG', title: 'Turn the KERNAL\'s messages on or off', desc: 'Says which of the KERNAL\'s messages are printed ($9d).', changes: 'A', inputs: [{ reg: 'A', desc: 'Bit 7: the control messages (SEARCHING FOR, LOADING, PRESS PLAY ON TAPE). Bit 6: the error messages (I/O ERROR #n). BASIC sets $80 in direct mode, $00 when a program runs' }] });
R(0xff93, { name: 'SECOND', title: 'Send a secondary address after LISTEN', desc: 'Sends a secondary address to the device that was told to LISTEN.', changes: 'A', first: 'LISTEN', errors: READST, inputs: [{ reg: 'A', desc: 'The secondary address, ORed with $60 ($f0 opens a file, $e0 closes it)' }], notes: [BUS] });
R(0xff96, { name: 'TKSA', title: 'Send a secondary address after TALK', desc: 'Sends a secondary address to the device that was told to TALK.', changes: 'A', first: 'TALK', errors: READST, inputs: [{ reg: 'A', desc: 'The secondary address, ORed with $60' }], notes: [BUS] });
R(0xff99, {
  name: 'MEMTOP', title: 'Read or set the top of memory', desc: 'The address after the RAM BASIC may use ($0283/$0284; $a000 after RAMTAS).', changes: 'X, Y',
  inputs: [{ reg: 'C', desc: 'Set: read it into X/Y. Clear: set it from X/Y' }, { reg: 'X/Y', desc: 'The new top (with C clear)' }], outputs: [{ reg: 'X/Y', desc: 'The top of memory (with C set)' }],
});
R(0xff9c, {
  name: 'MEMBOT', title: 'Read or set the bottom of memory', desc: 'Where BASIC\'s memory starts ($0281/$0282; $0800).', changes: 'X, Y',
  inputs: [{ reg: 'C', desc: 'Set: read it into X/Y. Clear: set it from X/Y' }, { reg: 'X/Y', desc: 'The new bottom (with C clear)' }], outputs: [{ reg: 'X/Y', desc: 'The bottom of memory (with C set)' }],
});
R(0xff9f, { name: 'SCNKEY', title: 'Scan the keyboard', desc: 'Scans the keyboard\'s matrix (CIA 1) and puts a key pressed in the keyboard buffer ($0277, its count at $c6).', changes: 'A, X, Y', notes: ['The KERNAL\'s IRQ calls it 60 times a second; with that IRQ off a program calls it itself before GETIN'] });
R(0xffa2, { name: 'SETTMO', title: 'Set the IEEE-488 timeout', desc: 'For an IEEE-488 cartridge only: whether the bus waits for a device that does not answer.', changes: '', inputs: [{ reg: 'A', desc: 'Bit 7 set: no timeout' }] });
R(0xffa5, { name: 'ACPTR', title: 'Read a byte from the serial bus', desc: 'Reads a byte from the device that was told to TALK.', changes: 'A, X', first: 'TALK, TKSA', errors: READST, outputs: [{ reg: 'A', desc: 'The byte' }], notes: [BUS] });
R(0xffa8, { name: 'CIOUT', title: 'Send a byte over the serial bus', desc: 'Sends a byte to the devices that were told to LISTEN (it is held until the next, so UNLSN sends the last one).', changes: '', first: 'LISTEN, SECOND', errors: READST, inputs: [{ reg: 'A', desc: 'The byte' }], notes: [BUS] });
R(0xffab, { name: 'UNTLK', title: 'Tell the serial bus to stop talking', desc: 'Sends UNTALK: every device that talks stops.', changes: 'A', errors: READST, notes: [BUS] });
R(0xffae, { name: 'UNLSN', title: 'Tell the serial bus to stop listening', desc: 'Sends UNLISTEN: every device that listens stops.', changes: 'A', errors: READST, notes: [BUS] });
R(0xffb1, { name: 'LISTEN', title: 'Tell a device to listen', desc: 'Sends LISTEN to a device on the serial bus: what CIOUT sends goes to it.', changes: 'A', errors: READST, inputs: [{ reg: 'A', desc: 'The device number (4-31: 8 the first disk drive)' }], notes: [BUS] });
R(0xffb4, { name: 'TALK', title: 'Tell a device to talk', desc: 'Sends TALK to a device on the serial bus: ACPTR reads from it.', changes: 'A', errors: READST, inputs: [{ reg: 'A', desc: 'The device number (4-31)' }], notes: [BUS] });
R(0xffb7, {
  name: 'READST', title: 'Read the I/O status', desc: 'The status of the last I/O ($90, ST in BASIC).', changes: 'A',
  outputs: [{ reg: 'A', desc: 'The status. Serial bus: bit 0/1 a timeout writing/reading, bit 6 the end of the file (EOI), bit 7 no device. Tape: bit 2 a short block, 3 a long block, 4 a read error, 5 a checksum error, 6 the end of the file, 7 the end of the tape' }],
});
R(0xffba, {
  name: 'SETLFS', title: 'Set the file\'s numbers', desc: 'Sets the logical file number, the device and the secondary address for OPEN, LOAD and SAVE.', changes: '',
  inputs: [{ reg: 'A', desc: 'The logical file number (1-255; one OPEN has not used)' }, { reg: 'X', desc: 'The device: 1 the datasette, 3 the screen, 4-5 printers, 8-11 disk drives' }, { reg: 'Y', desc: 'The secondary address ($ff: none). LOAD: 0 loads to the address in X/Y, 1 to the file\'s own. Disk: 15 the command channel' }],
});
R(0xffbd, {
  name: 'SETNAM', title: 'Set the file name', desc: 'Sets the name OPEN, LOAD and SAVE use (or a disk command, for the command channel).', changes: '',
  inputs: [{ reg: 'A', desc: 'The name\'s length (0: no name)' }, { reg: 'X/Y', desc: 'The name\'s address (PETSCII)' }],
});
R(0xffc0, {
  name: 'OPEN', title: 'Open a file', desc: 'Opens the logical file SETLFS and SETNAM set up.', changes: 'A, X, Y', first: 'SETLFS, SETNAM', via: 0x031a,
  errors: 'the carry set and A: 1 too many files, 2 the file is open, 4 file not found, 5 no device, 6 not an input file',
  outputs: [{ reg: 'C', desc: 'Set: an error, its number in A' }],
});
R(0xffc3, { name: 'CLOSE', title: 'Close a file', desc: 'Closes a logical file (a disk file\'s last block written).', changes: 'A, X, Y', via: 0x031c, inputs: [{ reg: 'A', desc: 'The logical file number' }] });
R(0xffc6, {
  name: 'CHKIN', title: 'Read from a file', desc: 'Makes an open file the input: CHRIN and GETIN read from it.', changes: 'A, X', first: 'OPEN', via: 0x031e,
  errors: 'the carry set and A: 3 the file is not open, 5 no device, 6 not an input file',
  inputs: [{ reg: 'X', desc: 'The logical file number' }], outputs: [{ reg: 'C', desc: 'Set: an error, its number in A' }],
});
R(0xffc9, {
  name: 'CHKOUT', title: 'Write to a file', desc: 'Makes an open file the output: CHROUT writes to it.', changes: 'A, X', first: 'OPEN', via: 0x0320,
  errors: 'the carry set and A: 3 the file is not open, 5 no device, 7 not an output file',
  inputs: [{ reg: 'X', desc: 'The logical file number' }], outputs: [{ reg: 'C', desc: 'Set: an error, its number in A' }],
});
R(0xffcc, { name: 'CLRCHN', title: 'Back to the keyboard and the screen', desc: 'Makes the keyboard the input and the screen the output again (UNTALK and UNLISTEN to a serial device).', changes: 'A, X', via: 0x0322 });
R(0xffcf, {
  name: 'CHRIN', title: 'Read a byte', desc: 'Reads a byte from the input. From the keyboard it reads a whole line as it is typed (the cursor blinks until RETURN) and gives it a character a call, ending in $0d.', changes: 'A, X', first: 'OPEN, CHKIN (not for the keyboard)', via: 0x0324, errors: READST,
  outputs: [{ reg: 'A', desc: 'The byte' }],
});
R(0xffd2, {
  name: 'CHROUT', title: 'Write a character', desc: 'Writes a byte to the output: on the screen a character at the cursor, or what a control code does.', changes: 'none on the screen (A, X and Y are kept); A to a file', first: 'OPEN, CHKOUT (not for the screen)', via: 0x0326, errors: READST,
  inputs: [{ reg: 'A', desc: 'The character in PETSCII; on the screen also control codes: $0d RETURN, $93 clear, $13 home, $05/$1c … colours, $12 reverse on, $0e lower case' }],
});
R(0xffd5, {
  name: 'LOAD', title: 'Load or verify a file', desc: 'Loads the file SETLFS and SETNAM name into memory, or compares it with memory.', changes: 'A, X, Y', first: 'SETLFS, SETNAM', via: 0x0330,
  errors: 'the carry set and A: 4 file not found, 5 no device, 8 no name, 9 a device it cannot load from (the screen, the keyboard); a verify error in READST (bit 4)',
  inputs: [{ reg: 'A', desc: '0: load. 1: verify' }, { reg: 'X/Y', desc: 'Where to load it, when SETLFS\'s secondary address is 0 (1: the file\'s own load address)' }],
  outputs: [{ reg: 'X/Y', desc: 'The address after the last byte loaded' }, { reg: 'C', desc: 'Set: an error, its number in A' }],
});
R(0xffd8, {
  name: 'SAVE', title: 'Save memory to a file', desc: 'Saves a range of memory as the file SETLFS and SETNAM name (its first two bytes the start).', changes: 'A, X, Y', first: 'SETLFS, SETNAM', via: 0x0332,
  errors: 'the carry set and A: 5 no device, 8 no name, 9 a device it cannot save to',
  inputs: [{ reg: 'A', desc: 'A zero-page address that holds the start (low, high)' }, { reg: 'X/Y', desc: 'The address after the last byte to save' }],
  outputs: [{ reg: 'C', desc: 'Set: an error, its number in A' }],
});
R(0xffdb, {
  name: 'SETTIM', title: 'Set the jiffy clock', desc: 'Sets the clock the IRQ counts up 60 times a second ($a0-$a2, TI in BASIC).', changes: '',
  inputs: [{ reg: 'A', desc: 'The low byte ($a2)' }, { reg: 'X', desc: 'The middle byte ($a1)' }, { reg: 'Y', desc: 'The high byte ($a0)' }],
  notes: ['It goes back to 0 at 24 hours (5 184 000 jiffies)'],
});
R(0xffde, {
  name: 'RDTIM', title: 'Read the jiffy clock', desc: 'Reads the clock the IRQ counts up 60 times a second ($a0-$a2, TI in BASIC).', changes: 'A, X, Y',
  outputs: [{ reg: 'A', desc: 'The low byte ($a2)' }, { reg: 'X', desc: 'The middle byte ($a1)' }, { reg: 'Y', desc: 'The high byte ($a0)' }],
});
R(0xffe1, {
  name: 'STOP', title: 'Is RUN/STOP pressed?', desc: 'Looks at the key UDTIM read last: when it is RUN/STOP, the channels are reset (CLRCHN) and the keyboard buffer emptied.', changes: 'A, X', via: 0x0328,
  outputs: [{ reg: 'Z', desc: 'Set: RUN/STOP is pressed (beq stopped)' }],
});
R(0xffe4, {
  name: 'GETIN', title: 'Get a character', desc: 'Takes the next character from the keyboard buffer, without waiting; from another input a byte, as CHRIN.', changes: 'A, X, Y', first: 'OPEN, CHKIN (not for the keyboard)', via: 0x032a,
  outputs: [{ reg: 'A', desc: 'The character (PETSCII); 0 when no key is waiting' }],
});
R(0xffe7, { name: 'CLALL', title: 'Close all files', desc: 'Forgets all the open files (no CLOSE is sent to the devices) and resets the channels (CLRCHN).', changes: 'A, X', via: 0x032c });
R(0xffea, { name: 'UDTIM', title: 'Count the clock', desc: 'Adds one to the jiffy clock and reads the keyboard\'s row of RUN/STOP for STOP.', changes: 'A, X', notes: ['The KERNAL\'s IRQ calls it 60 times a second; an IRQ of the program\'s own that replaces it calls it to keep TI and RUN/STOP working'] });
R(0xffed, { name: 'SCREEN', title: 'The screen\'s size', desc: 'Gives the screen\'s columns and rows.', changes: 'X, Y', outputs: [{ reg: 'X', desc: 'The columns (40)' }, { reg: 'Y', desc: 'The rows (25)' }] });
R(0xfff0, {
  name: 'PLOT', title: 'Read or move the cursor', desc: 'Reads where the cursor is, or moves it.', changes: 'A, X, Y',
  inputs: [{ reg: 'C', desc: 'Set: read where it is. Clear: move it' }, { reg: 'X', desc: 'The row, 0-24 (with C clear)' }, { reg: 'Y', desc: 'The column, 0-39 (with C clear)' }],
  outputs: [{ reg: 'X', desc: 'The row (with C set)' }, { reg: 'Y', desc: 'The column (with C set)' }],
});
R(0xfff3, { name: 'IOBASE', title: 'Where the I/O is', desc: 'Gives the address of CIA 1, where the KERNAL\'s I/O starts.', changes: 'X, Y', outputs: [{ reg: 'X/Y', desc: 'The address ($dc00)' }] });
// routines that are no entry of the jump table, as programs call them
R(0xe544, { name: 'CLRSCR', title: 'Clear the screen', desc: 'Clears the screen (and its colour RAM to the cursor\'s colour, $0286) and puts the cursor home: CHROUT\'s $93.', changes: 'A, X, Y' });
R(0xe566, { name: 'HOME', title: 'Put the cursor home', desc: 'Puts the cursor at the top left: CHROUT\'s $13.', changes: 'A, X, Y' });
R(0xea31, {
  name: 'IRQ_HANDLER', title: 'The KERNAL\'s IRQ routine', desc: 'What $0314 points at: counts the clock (UDTIM), blinks the cursor, runs the datasette\'s motor, scans the keyboard (SCNKEY), acknowledges CIA 1 ($dc0d) and returns from the interrupt ($ea81).', changes: 'all (it ends with rti)',
  notes: ['jmp $ea31 at the end of a program\'s IRQ (through $0314) does the KERNAL\'s work too, so the keyboard keeps working; it is only right where the KERNAL\'s entry ($ff48) pushed A, X and Y'],
});
R(0xea81, { name: 'IRQ_EXIT', title: 'Return from the IRQ', desc: 'Pulls Y, X and A and returns from the interrupt (pla / tay / pla / tax / pla / rti).', changes: 'all (it ends with rti)', notes: ['jmp $ea81 ends a program\'s IRQ (through $0314) without the KERNAL\'s work; acknowledge the interrupt first'] });
R(0xfce2, { name: 'RESET', title: 'Cold start', desc: 'Where $fffc points: starts a cartridge that has CBM80 at $8004, else sets up the I/O, the RAM, the vectors and the screen and starts BASIC.', changes: 'all (it does not return)', notes: ['jmp $fce2 resets the C64 from a program; the RAM is not cleared'] });
R(0xfe43, { name: 'NMI_ENTRY', title: 'The KERNAL\'s NMI entry', desc: 'Where $fffa points: pushes A, X and Y and jumps through $0318 (NMINV).', changes: 'all (an interrupt)' });
R(0xfebc, { name: 'NMI_EXIT', title: 'Return from the NMI', desc: 'Pulls Y, X and A and returns from the interrupt.', changes: 'all (it ends with rti)' });
R(0xff48, { name: 'IRQ_ENTRY', title: 'The KERNAL\'s IRQ and BRK entry', desc: 'Where $fffe points: pushes A, X and Y, then jumps through $0316 (BRK) when the pushed status has the B flag, else through $0314 (IRQ).', changes: 'all (an interrupt)' });

/* BASIC's routines (the BASIC ROM, $a000-$bfff, and its part of the KERNAL ROM, $e000-$e4d2): the interpreter's, the
 * printing, the expressions, the numbers and floating point (FAC, the accumulator at $61-$66, and ARG at $69-$6e, as
 * five bytes in memory: the exponent, then the mantissa with the sign in bit 7 of its first byte), the functions and
 * the statements, at the addresses the ROM's dispatch tables have */
const FAC = 'FAC ($61-$66)', NOREG = 'all (it does not return)';
const TXT_AT = (what: string): RoutineReg => ({ reg: 'TXTPTR', desc: `At ${what} ($7a/$7b; as CHRGOT reads it)` });
const IN_FAC = (desc = 'The number'): RoutineReg => ({ reg: 'FAC', desc });
const MEM_AY: RoutineReg = { reg: 'A/Y', desc: 'The address of a number in memory, five bytes as MOVMF stores it (A the low byte, Y the high)' };
const AFTER_CONUPK: RoutineReg = { reg: 'A', desc: 'FAC\'s exponent ($61) with the flags: lda $61 just before (CONUPK, $ba8c, leaves it so)' };
const FROM_ARG = 'It wants ARG and $6f (the signs of ARG and FAC compared) as CONUPK ($ba8c) leaves them; FADD, FMULT and FDIV do it from A/Y for you';
const CHRGOT_OUT: RoutineReg[] = [{ reg: 'A', desc: 'The character' }, { reg: 'Z', desc: 'Set: the end of a statement (a 0 byte or :)' }, { reg: 'C', desc: 'Clear: a digit, 0-9' }];
R(0x0073, {
  name: 'CHRGET', rom: 'BASIC', title: 'Get the next character of the BASIC text', changes: 'A',
  desc: 'Adds one to TXTPTR ($7a/$7b) and reads the character there, past spaces. It is in zero page ($0073-$008a): INITCZ copies it there from $e3a2, and the address it reads is its own operand at $7a/$7b.',
  inputs: [{ reg: 'TXTPTR', desc: 'Before the character to read ($7a/$7b)' }], outputs: CHRGOT_OUT,
  notes: ['A BASIC extension can patch it in place (a wedge) to see each character of the text first'],
});
R(0x0079, {
  name: 'CHRGOT', rom: 'BASIC', title: 'Read the BASIC text\'s character again', changes: 'A',
  desc: 'Reads the character at TXTPTR ($7a/$7b), past spaces, as CHRGET does without moving on first.',
  inputs: [{ reg: 'TXTPTR', desc: 'At the character ($7a/$7b)' }], outputs: CHRGOT_OUT,
});
R(0xa437, {
  name: 'ERROR', title: 'Give a BASIC error', changes: NOREG, via: 0x0300,
  desc: 'Prints ?… ERROR, with IN and the line\'s number when a program runs, and goes to READY.; the program stays.',
  inputs: [{ reg: 'X', desc: 'The error: 1 TOO MANY FILES, 2 FILE OPEN, 3 FILE NOT OPEN, 4 FILE NOT FOUND, 5 DEVICE NOT PRESENT, 6 NOT INPUT FILE, 7 NOT OUTPUT FILE, 8 MISSING FILE NAME, 9 ILLEGAL DEVICE NUMBER, 10 NEXT WITHOUT FOR, 11 SYNTAX, 12 RETURN WITHOUT GOSUB, 13 OUT OF DATA, 14 ILLEGAL QUANTITY, 15 OVERFLOW, 16 OUT OF MEMORY, 17 UNDEF\'D STATEMENT, 18 BAD SUBSCRIPT, 19 REDIM\'D ARRAY, 20 DIVISION BY ZERO, 21 ILLEGAL DIRECT, 22 TYPE MISMATCH, 23 STRING TOO LONG, 24 FILE DATA, 25 FORMULA TOO COMPLEX, 26 CAN\'T CONTINUE, 27 UNDEF\'D FUNCTION, 28 VERIFY, 29 LOAD, 30 BREAK. $80 or more: READY. alone' }],
});
R(0xaf08, { name: 'SNERR', title: '?SYNTAX ERROR', desc: 'Gives BASIC\'s ?SYNTAX ERROR: ldx #11 / jmp $a437 (ERROR).', changes: NOREG });
R(0xb248, { name: 'FCERR', title: '?ILLEGAL QUANTITY ERROR', desc: 'Gives BASIC\'s ?ILLEGAL QUANTITY ERROR: ldx #14 / jmp $a437 (ERROR). USR() goes here until $0311 is set.', changes: NOREG });
R(0xa474, {
  name: 'READY', title: 'BASIC\'s READY.', changes: NOREG, via: 0x0302,
  desc: 'Prints READY., turns the KERNAL\'s control messages on (SETMSG $80) and goes to BASIC\'s main loop: a program that jumps here ends to BASIC, which waits for a line.',
});
R(0xa480, {
  name: 'MAIN', title: 'BASIC\'s main loop', changes: NOREG, via: 0x0302,
  desc: 'Reads a line from the keyboard (INLIN) into the buffer at $0200, tokenises it (CRUNCH) and runs it, or adds it to the program when it starts with a line number.',
});
R(0xa533, {
  name: 'LINKPRG', title: 'Relink the program\'s lines', changes: 'A, X, Y',
  desc: 'Sets each BASIC line\'s link, its first two bytes, to the address of the next line, from TXTTAB ($2b/$2c) to the two 0 bytes at the program\'s end ($22/$23 then point at them).',
  notes: ['It leaves VARTAB ($2d/$2e), where the variables start, as it is: after putting a program in memory yourself, set it to the address after the two 0 bytes before RUN or CLR'],
});
R(0xa560, {
  name: 'INLIN', title: 'Read a line into the buffer', changes: 'A, X, Y',
  desc: 'Reads characters from the input (CHRIN) up to RETURN into the buffer at $0200 and ends them with a 0 byte; with BASIC\'s channel ($13) 0 it then prints RETURN. More than 88 characters: ?STRING TOO LONG ERROR.',
  outputs: [{ reg: 'X/Y', desc: 'The address before the buffer, $01ff, for TXTPTR' }],
});
R(0xa579, {
  name: 'CRUNCH', title: 'Tokenise a line', changes: 'A, X, Y', via: 0x0304,
  desc: 'Turns the keywords of the line in the buffer at $0200 into their tokens, in place.',
  inputs: [{ reg: 'TXTPTR', desc: 'At the line\'s first character in the buffer; only its low byte ($7a) is used' }],
});
R(0xa613, {
  name: 'FNDLIN', title: 'Find a BASIC line', changes: 'A, X, Y',
  desc: 'Looks for the line whose number is in LINNUM, from the program\'s start (TXTTAB).',
  inputs: [{ reg: '$14/$15', desc: 'The line\'s number (LINNUM)' }],
  outputs: [{ reg: 'C', desc: 'Set: found' }, { reg: '$5f/$60', desc: 'The line\'s address; not found, the next line\'s' }],
});
const STACK_KEPT = 'It resets the stack and keeps only its return address: what the caller pushed is gone';
R(0xa644, { name: 'NEWPRG', title: 'Forget the program (NEW)', desc: 'What NEW does, without looking at the text after it: the program emptied (its first link 0, VARTAB after it), then RUNC.', changes: 'A, X, Y', notes: [STACK_KEPT] });
R(0xa659, {
  name: 'RUNC', title: 'Back to the program\'s start, and CLR', changes: 'A, X, Y',
  desc: 'Sets TXTPTR to the start of the program (STXTPT) and clears the variables (CLEARC): what RUN does before it runs the program.',
  notes: [STACK_KEPT, 'RUN from machine code: jsr $a659 (after jsr $a533 for a program put in memory by hand), then jmp $a7ae (NEWSTT)'],
});
R(0xa660, {
  name: 'CLEARC', title: 'Clear the variables (CLR)', changes: 'A, X, Y',
  desc: 'What CLR does, without looking at the text after it: closes the files (CLALL, no CLOSE sent), forgets the variables, arrays and strings (from VARTAB, $2d/$2e, and MEMSIZ, $37/$38) and RESTOREs the DATA.',
  notes: [STACK_KEPT],
});
R(0xa68e, { name: 'STXTPT', title: 'Point TXTPTR at the program\'s start', desc: 'Sets TXTPTR ($7a/$7b) to TXTTAB ($2b/$2c) − 1, where NEWSTT starts the program.', changes: 'A' });
R(0xa7ae, {
  name: 'NEWSTT', title: 'Run the program from TXTPTR', changes: NOREG, via: 0x0308,
  desc: 'BASIC\'s loop that runs the statements: looks at RUN/STOP, then runs the next statement (GONE), at a line\'s end the next line, until END or the program\'s end (READY.).',
  inputs: [{ reg: 'TXTPTR', desc: 'Before the next statement ($7a/$7b)' }],
  notes: ['jsr $a659 (RUNC) / jmp $a7ae runs the program as RUN does'],
});
R(0xa96b, {
  name: 'LINGET', title: 'Read a line number', changes: 'A, X',
  desc: 'Reads a decimal number, 0-63999, from the BASIC text into LINNUM, as GOTO reads its line; 64000 or more: ?SYNTAX ERROR.',
  inputs: [{ reg: 'A', desc: 'Its first digit, as CHRGET or CHRGOT gives it' }, { reg: 'C', desc: 'Clear: a digit (as CHRGOT gives it); set: none, the number 0' }],
  outputs: [{ reg: '$14/$15', desc: 'The number (LINNUM)' }, { reg: 'A', desc: 'The character after it (CHRGET)' }],
});
// printing
R(0xab1e, {
  name: 'STROUT', title: 'Print a string', changes: 'A, X, Y',
  desc: 'Prints a string that ends in a 0 byte, or a quote ($22), through CHROUT, so control codes work.',
  inputs: [{ reg: 'A/Y', desc: 'The string\'s address (A the low byte, Y the high)' }],
});
R(0xab3b, { name: 'OUTSPC', title: 'Print a space', desc: 'Prints a space to a file, or cursor right ($1d) when BASIC\'s channel ($13) is 0, the screen.', changes: 'A' });
R(0xab45, { name: 'OUTQST', title: 'Print a question mark', desc: 'Prints ?, as INPUT does.', changes: 'A' });
R(0xab47, {
  name: 'OUTDO', title: 'Print a character', changes: 'none on the screen (A, X and Y are kept)',
  desc: 'Prints A through CHROUT; an error from it is a BASIC error (?DEVICE NOT PRESENT ERROR …).',
  inputs: [{ reg: 'A', desc: 'The character (PETSCII)' }],
});
R(0xaad7, { name: 'CRDO', title: 'Print RETURN', desc: 'Prints RETURN ($0d), and a line feed ($0a) after it when BASIC\'s channel ($13) is 128 or more.', changes: 'A' });
R(0xbdc2, { name: 'INPRT', title: 'Print IN and the line', desc: 'Prints IN and the number of the line that runs (CURLIN, $39/$3a), as an error in a program does.', changes: 'A, X, Y' });
R(0xbdcd, {
  name: 'LINPRT', title: 'Print a number', changes: 'A, X, Y',
  desc: 'Prints a 16-bit number in decimal (0-65535), as LIST prints line numbers.',
  inputs: [{ reg: 'X/A', desc: 'The number (X the low byte, A the high)' }],
});
R(0xbddd, {
  name: 'FOUT', title: 'FAC to text', changes: 'A, X, Y',
  desc: 'Writes FAC as PRINT would, a space or - first, as text at $0100 ending in a 0 byte. FAC is changed.',
  inputs: [IN_FAC()], outputs: [{ reg: 'A/Y', desc: 'The text\'s address, $0100 (A the low byte, Y the high)' }],
  notes: ['jsr $bddd / jsr $ab1e (STROUT) prints FAC'],
});
// expressions and the BASIC text
R(0xad8a, {
  name: 'FRMNUM', title: 'Evaluate a numeric expression', changes: 'A, X, Y',
  desc: 'Evaluates the expression at TXTPTR (FRMEVL) into FAC; a string is ?TYPE MISMATCH ERROR.',
  inputs: [TXT_AT('the expression\'s first character')], outputs: [IN_FAC('The value'), { reg: 'TXTPTR', desc: 'After the expression' }],
});
R(0xad8d, { name: 'CHKNUM', title: 'Check for a number', desc: '?TYPE MISMATCH ERROR when the value evaluated last is a string (VALTYP, $0d, is $ff).', changes: '' });
R(0xad8f, { name: 'CHKSTR', title: 'Check for a string', desc: '?TYPE MISMATCH ERROR when the value evaluated last is a number (VALTYP, $0d, is $00).', changes: '' });
R(0xad9e, {
  name: 'FRMEVL', title: 'Evaluate an expression', changes: 'A, X, Y',
  desc: 'Evaluates any expression at TXTPTR: a number into FAC, a string as its descriptor\'s address in FAC ($64/$65).',
  inputs: [TXT_AT('the expression\'s first character')],
  outputs: [IN_FAC('The value'), { reg: '$0d', desc: 'VALTYP: $ff a string, $00 a number' }, { reg: '$0e', desc: 'INTFLG: $80 an integer' }, { reg: 'TXTPTR', desc: 'After the expression' }],
});
R(0xae83, {
  name: 'EVAL', title: 'Evaluate one item of an expression', changes: 'A, X, Y', via: 0x030a,
  desc: 'Evaluates a number, a variable, a function or ( … ) at TXTPTR + 1 into FAC: what FRMEVL does between the operators.',
  inputs: [{ reg: 'TXTPTR', desc: 'Before the item ($7a/$7b; it reads it with CHRGET)' }], outputs: [IN_FAC('The value')],
});
R(0xaef1, { name: 'PARCHK', title: 'Evaluate ( expression )', desc: 'Checks for (, evaluates the expression (FRMEVL) and checks for ); else ?SYNTAX ERROR.', changes: 'A, X, Y', inputs: [TXT_AT('the (')], outputs: [IN_FAC('The value')] });
const SYN = (ch: string) => `The character at TXTPTR must be ${ch}: then CHRGET reads the next, else ?SYNTAX ERROR.`;
R(0xaef7, { name: 'CHKCLS', title: 'Check for )', desc: SYN(')'), changes: 'A, Y', outputs: [{ reg: 'A', desc: 'The next character (CHRGET)' }] });
R(0xaefa, { name: 'CHKOPN', title: 'Check for (', desc: SYN('('), changes: 'A, Y', outputs: [{ reg: 'A', desc: 'The next character (CHRGET)' }] });
R(0xaefd, { name: 'CHKCOM', title: 'Check for a comma', desc: SYN('a comma'), changes: 'A, Y', outputs: [{ reg: 'A', desc: 'The next character (CHRGET)' }] });
R(0xaeff, {
  name: 'SYNCHR', title: 'Check for a character', desc: SYN('the one in A'), changes: 'A, Y',
  inputs: [{ reg: 'A', desc: 'The character (a token for a keyword)' }], outputs: [{ reg: 'A', desc: 'The next character (CHRGET)' }],
});
R(0xb08b, {
  name: 'PTRGET', title: 'Find or make a variable', changes: 'A, X, Y',
  desc: 'Reads a variable\'s name at TXTPTR and finds it, or makes it with the value 0 (or an empty string), as LET does.',
  inputs: [TXT_AT('the name\'s first letter')],
  outputs: [{ reg: 'A/Y', desc: 'The address of its value (also VARPNT, $47/$48)' }, { reg: '$0d', desc: 'VALTYP: $ff a string' }, { reg: '$0e', desc: 'INTFLG: $80 an integer (A%)' }],
});
R(0xb487, {
  name: 'STRLIT', title: 'Make a string of a text in memory', changes: 'A, X, Y',
  desc: 'Makes a temporary string of the text at A/Y, which a 0 byte or a quote ($22) ends.',
  inputs: [{ reg: 'A/Y', desc: 'The text\'s address (A the low byte, Y the high)' }], outputs: [IN_FAC('The string\'s descriptor ($64/$65)')],
});
R(0xb6a3, {
  name: 'FRESTR', title: 'Take the string from FAC', changes: 'A, X, Y',
  desc: 'Checks that the last value is a string (CHKSTR) and frees it when it is the last temporary one, so its space can be used again.',
  inputs: [IN_FAC('The string\'s descriptor, as FRMEVL leaves it')],
  outputs: [{ reg: 'A', desc: 'The string\'s length' }, { reg: 'X/Y', desc: 'Its characters\' address (also $22/$23)' }],
});
// integers
const ILLQ = '?ILLEGAL QUANTITY ERROR outside it';
R(0xb1aa, { name: 'FACINX', title: 'FAC to an integer in A and Y', desc: 'Converts FAC to a signed 16-bit integer, -32768 to 32767 (AYINT); ' + ILLQ + '.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [{ reg: 'Y/A', desc: 'The integer (Y the low byte, A the high)' }] });
R(0xb1bf, { name: 'AYINT', title: 'FAC to a signed integer', desc: 'Converts FAC to a signed 16-bit integer, -32768 to 32767; ' + ILLQ + '.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [{ reg: '$64/$65', desc: 'The integer, the high byte first ($64)' }] });
R(0xb391, { name: 'GIVAYF', title: 'A signed integer to FAC', desc: 'Converts a signed 16-bit integer to a floating-point number in FAC.', changes: 'A, X, Y', inputs: [{ reg: 'Y/A', desc: 'The integer, -32768 to 32767 (Y the low byte, A the high)' }], outputs: [IN_FAC()] });
R(0xb3a2, { name: 'SNGFLT', title: 'A byte to FAC', desc: 'Converts a byte, 0-255, to a floating-point number in FAC.', changes: 'A, X, Y', inputs: [{ reg: 'Y', desc: 'The byte' }], outputs: [IN_FAC()] });
R(0xb79b, { name: 'GTBYTC', title: 'CHRGET, then evaluate a byte', desc: 'Reads the next character (CHRGET), then does what GETBYT does.', changes: 'A, X, Y', inputs: [{ reg: 'TXTPTR', desc: 'Before the expression ($7a/$7b)' }], outputs: [{ reg: 'X', desc: 'The byte' }, { reg: 'A', desc: 'The character after the expression (CHRGOT)' }] });
R(0xb79e, {
  name: 'GETBYT', title: 'Evaluate a byte', changes: 'A, X, Y',
  desc: 'Evaluates a numeric expression at TXTPTR (FRMNUM) that must be 0-255, as POKE\'s second number; ' + ILLQ + '.',
  inputs: [TXT_AT('the expression\'s first character')], outputs: [{ reg: 'X', desc: 'The byte' }, { reg: 'A', desc: 'The character after the expression (CHRGOT)' }],
});
R(0xb7eb, {
  name: 'GETNUM', title: 'Evaluate an address and a byte', changes: 'A, X, Y',
  desc: 'Evaluates address,byte at TXTPTR, as POKE and WAIT read them.',
  inputs: [TXT_AT('the address\'s first character')], outputs: [{ reg: '$14/$15', desc: 'The address (LINNUM)' }, { reg: 'X', desc: 'The byte' }],
});
R(0xb7f7, {
  name: 'GETADR', title: 'FAC to an address', changes: 'A, X, Y',
  desc: 'Converts FAC to a 16-bit unsigned integer, 0-65535; ' + ILLQ + '.',
  inputs: [IN_FAC()], outputs: [{ reg: '$14/$15', desc: 'The address (LINNUM)' }, { reg: 'Y/A', desc: 'The same (Y the low byte, A the high)' }],
});
R(0xbc9b, { name: 'QINT', title: 'FAC to a 32-bit integer', desc: 'Converts FAC to a signed 32-bit integer, the fraction dropped, in FAC\'s mantissa.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [{ reg: '$62-$65', desc: 'The integer, the high byte first' }] });
R(0xbcf3, {
  name: 'FIN', title: 'A number in text to FAC', changes: 'A, X, Y',
  desc: 'Reads a number written in PETSCII at TXTPTR (digits, a point, E and a sign, as VAL and the BASIC text have them) into FAC.',
  inputs: [TXT_AT('its first character'), { reg: 'A', desc: 'That character, as CHRGOT gives it' }, { reg: 'C', desc: 'Clear: it is a digit (as CHRGOT gives it)' }],
  outputs: [IN_FAC(), { reg: 'TXTPTR', desc: 'After the number' }],
  notes: ['To read a number in memory: point TXTPTR ($7a/$7b) at it, jsr $0079 (CHRGOT), jsr $bcf3'],
});
// floating point
const F2 = (at: Addr, name: string, op: string, d: Partial<RtDef> = {}) => R(at, { name, title: `FAC = ${op}`, desc: `Floating point: FAC = ${op}.`, changes: 'A, X, Y', inputs: [MEM_AY], outputs: [IN_FAC('The result')], ...d });
const FT = (at: Addr, name: string, op: string, d: Partial<RtDef> = {}) => R(at, { name, title: `FAC = ${op}`, desc: `Floating point: FAC = ${op}.`, changes: 'A, X, Y', inputs: [{ reg: 'ARG', desc: 'A number ($69-$6e)' }, AFTER_CONUPK], outputs: [IN_FAC('The result')], notes: [FROM_ARG], ...d });
const DIV0 = '?DIVISION BY ZERO ERROR when FAC is 0';
R(0xb849, { name: 'FADDH', title: 'FAC = FAC + 0.5', desc: 'Floating point: adds 0.5 to FAC, as rounding does.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [IN_FAC('The result')] });
F2(0xb850, 'FSUB', 'the number at A/Y − FAC');
FT(0xb853, 'FSUBT', 'ARG − FAC', { inputs: [{ reg: 'ARG', desc: 'A number ($69-$6e)' }], notes: ['It wants ARG as CONUPK ($ba8c) leaves it'] });
F2(0xb867, 'FADD', 'the number at A/Y + FAC');
FT(0xb86a, 'FADDT', 'ARG + FAC');
F2(0xba28, 'FMULT', 'the number at A/Y × FAC');
FT(0xba2b, 'FMULTT', 'ARG × FAC');
F2(0xbb0f, 'FDIV', 'the number at A/Y / FAC', { errors: DIV0 });
FT(0xbb12, 'FDIVT', 'ARG / FAC', { errors: DIV0 });
FT(0xbf7b, 'FPWRT', 'ARG ↑ FAC (ARG to the power FAC)');
R(0xba8c, {
  name: 'CONUPK', title: 'ARG = the number at A/Y', desc: 'Floating point: loads ARG ($69-$6e) from memory, for FADDT, FMULTT, FDIVT and FPWRT.', changes: 'A, Y',
  inputs: [MEM_AY], outputs: [{ reg: 'ARG', desc: 'The number' }, { reg: 'A', desc: 'FAC\'s exponent ($61), with the flags' }, { reg: '$6f', desc: 'The signs of ARG and FAC compared' }],
});
R(0xbba2, { name: 'MOVFM', title: 'FAC = the number at A/Y', desc: 'Floating point: loads FAC from memory (five bytes).', changes: 'A, Y', inputs: [MEM_AY], outputs: [IN_FAC()] });
R(0xbbd4, { name: 'MOVMF', title: 'Store FAC at X/Y', desc: 'Floating point: rounds FAC and stores it in memory, five bytes: the exponent, then the mantissa with the sign in bit 7 of its first byte.', changes: 'A, X, Y', inputs: [IN_FAC(), { reg: 'X/Y', desc: 'Where (X the low byte, Y the high)' }] });
R(0xbbfc, { name: 'MOVFA', title: 'FAC = ARG', desc: 'Floating point: copies ARG to FAC.', changes: 'A, X', inputs: [{ reg: 'ARG', desc: 'The number ($69-$6e)' }], outputs: [IN_FAC()] });
R(0xbc0c, { name: 'MOVAF', title: 'ARG = FAC', desc: 'Floating point: rounds FAC and copies it to ARG.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [{ reg: 'ARG', desc: 'The number' }] });
R(0xbc1b, { name: 'ROUND', title: 'Round FAC', desc: 'Floating point: rounds FAC\'s mantissa with its rounding byte ($70).', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [IN_FAC()] });
R(0xbae2, { name: 'MUL10', title: 'FAC = FAC × 10', desc: 'Floating point: multiplies FAC by 10.', changes: 'A, X, Y', inputs: [IN_FAC()], outputs: [IN_FAC('The result')] });
R(0xbafe, { name: 'DIV10', title: 'FAC = FAC / 10', desc: 'Floating point: divides a positive FAC by 10, as FOUT does.', changes: 'A, X, Y', inputs: [IN_FAC('The number (positive)')], outputs: [IN_FAC('The result')] });
R(0xbfb4, { name: 'NEGOP', title: 'FAC = −FAC', desc: 'Floating point: changes FAC\'s sign (0 stays 0).', changes: 'A', inputs: [IN_FAC()], outputs: [IN_FAC('The result')] });
R(0xbc2b, { name: 'SIGN', title: 'FAC\'s sign', desc: 'Floating point: says whether FAC is negative, 0 or positive.', changes: 'A', inputs: [IN_FAC()], outputs: [{ reg: 'A', desc: '$ff negative, $00 zero, $01 positive' }] });
R(0xbc5b, {
  name: 'FCOMP', title: 'Compare FAC with the number at A/Y', desc: 'Floating point: compares FAC with a number in memory.', changes: 'A, X, Y',
  inputs: [IN_FAC(), MEM_AY], outputs: [{ reg: 'A', desc: '$00 the same, $01 FAC is greater, $ff FAC is smaller' }],
});
// the functions (FAC in, FAC out; the ROM's table at $a052) and the statements (at $a00c, each address - 1)
for (const [at, name, what, d] of [
  [0xbc39, 'SGN', 'SGN(FAC): -1, 0 or 1'], [0xbccc, 'INT', 'INT(FAC): the integer at or below it'], [0xbc58, 'ABS', 'ABS(FAC)'],
  [0xbf71, 'SQR', 'SQR(FAC), the square root', { errors: '?ILLEGAL QUANTITY ERROR for a negative FAC' }],
  [0xe097, 'RND', 'RND(FAC), between 0 and 1', { notes: ['A negative FAC seeds it from itself, 0 from CIA 1\'s timers and clock, a positive one gives the next number; the seed is at $8b-$8f'] }],
  [0xb9ea, 'LOG', 'LOG(FAC), the natural logarithm', { errors: '?ILLEGAL QUANTITY ERROR for 0 or less' }], [0xbfed, 'EXP', 'EXP(FAC), e to the power FAC', { errors: '?OVERFLOW ERROR above about 88' }],
  [0xe264, 'COS', 'COS(FAC), in radians'], [0xe26b, 'SIN', 'SIN(FAC), in radians'], [0xe2b4, 'TAN', 'TAN(FAC), in radians'],
  [0xe30e, 'ATN', 'ATN(FAC), in radians'],
] as [Addr, string, string, Partial<RtDef>?][]) {
  R(at, { name, rom: 'BASIC', title: `The ${name} function`, desc: `Floating point: FAC = ${what}.`, changes: 'A, X, Y', inputs: [IN_FAC('The argument')], outputs: [IN_FAC('The result')], ...d });
}
R(0xb37d, { name: 'FRE', title: 'The FRE function', desc: 'FAC = the bytes free for BASIC\'s variables and strings, after it has tidied the strings (the argument is not used).', changes: 'A, X, Y', outputs: [IN_FAC('The bytes free (signed: 65536 less above 32767)')] });
R(0xb39e, { name: 'POS', title: 'The POS function', desc: 'FAC = the cursor\'s column (PLOT; the argument is not used).', changes: 'A, X, Y', outputs: [IN_FAC('The column')] });
R(0xb80d, { name: 'PEEK', title: 'The PEEK function', desc: 'FAC = the byte at the address in FAC, as the CPU sees it with BASIC\'s $01.', changes: 'A, X, Y', inputs: [IN_FAC('The address')], outputs: [IN_FAC('The byte')] });
for (const [at, name, what] of [
  [0xb77c, 'LEN', 'the length of the string in FAC'], [0xb78b, 'ASC', 'the code of the first character of the string in FAC'], [0xb7ad, 'VAL', 'the number the string in FAC starts with'],
  [0xb465, 'STR$', 'the number in FAC as a string'], [0xb6ec, 'CHR$', 'a string of the character FAC'],
] as const) {
  R(at, { name, title: `The ${name} function`, desc: `FAC = ${what}.`, changes: 'A, X, Y', ...(name === 'ASC' ? { errors: '?ILLEGAL QUANTITY ERROR for an empty string' } : {}), inputs: [IN_FAC(name === 'STR$' || name === 'CHR$' ? 'The number' : 'The string\'s descriptor')], outputs: [IN_FAC(name === 'STR$' || name === 'CHR$' ? 'The string\'s descriptor' : 'The number')] });
}
const STMT_IN: RoutineReg[] = [{ reg: 'TXTPTR', desc: 'At the text after the keyword ($7a/$7b)' }, { reg: 'A', desc: 'Its first character, with the flags, as CHRGET gives them (Z set: nothing follows)' }];
const STMT_NOTE = 'BASIC calls it from GONE ($a7e4) with TXTPTR after the keyword, and it reads what follows from there: from machine code it works on the BASIC text TXTPTR points at';
for (const [at, kw, what, note] of [
  [0xa831, 'END', 'Ends the program (READY.); CONT goes on after it'], [0xa742, 'FOR', 'Starts a FOR loop: the variable, its end and STEP go on the stack'],
  [0xad1e, 'NEXT', 'Ends a FOR loop\'s round, back to after the FOR until the end'], [0xa8f8, 'DATA', 'Skips to the end of the statement (READ reads the data)'],
  [0xaba5, 'INPUT#', 'Reads variables from a file'], [0xabbf, 'INPUT', 'Reads variables from the keyboard'], [0xb081, 'DIM', 'Makes arrays'],
  [0xac06, 'READ', 'Reads variables from the DATA'], [0xa9a5, 'LET', 'Gives a variable a value'], [0xa8a0, 'GOTO', 'Goes on at a line'],
  [0xa871, 'RUN', 'Runs the program: from its start (CLR first) or from a line', 'From machine code: jsr $a659 (RUNC) / jmp $a7ae (NEWSTT)'],
  [0xa928, 'IF', 'Runs the rest of the line when the expression is not 0'], [0xa81d, 'RESTORE', 'Sets READ back to the first DATA'],
  [0xa883, 'GOSUB', 'Goes on at a line; RETURN comes back'], [0xa8d2, 'RETURN', 'Goes back to after the last GOSUB'], [0xa93b, 'REM', 'Skips the rest of the line'],
  [0xa82f, 'STOP', 'Stops the program (BREAK IN line); CONT goes on after it'], [0xa94b, 'ON', 'Goes to (GOTO or GOSUB) the line the expression picks'],
  [0xb82d, 'WAIT', 'Waits until a byte in memory, EORed with the third number (0 when there is none) and ANDed with the second, is not 0'],
  [0xe168, 'LOAD', 'Loads the program, or a file (the KERNAL\'s LOAD, $ffd5)'], [0xe156, 'SAVE', 'Saves the program'], [0xe165, 'VERIFY', 'Compares a file with the program'],
  [0xb3b3, 'DEF', 'Defines a function (DEF FN)'], [0xb824, 'POKE', 'Writes a byte to memory'], [0xaa80, 'PRINT#', 'Prints to a file'], [0xaaa0, 'PRINT', 'Prints'],
  [0xa857, 'CONT', 'Goes on with the program after STOP, END or RUN/STOP'], [0xa69c, 'LIST', 'Lists the program'],
  [0xa65e, 'CLR', 'Forgets the variables', 'From machine code: jsr $a660 (CLEARC) does it without looking at the text'],
  [0xaa86, 'CMD', 'Sends the output to a file'],
  [0xe12a, 'SYS', 'Calls machine code at an address: A, X, Y and the status from $030c-$030f, which hold them again after its rts'],
  [0xe1be, 'OPEN', 'Opens a file'], [0xe1c7, 'CLOSE', 'Closes a file'], [0xab7b, 'GET', 'Reads a key (none: an empty string or 0), or a byte from a file'],
  [0xa642, 'NEW', 'Forgets the program and its variables', 'From machine code: jsr $a644 does it without looking at the text'],
] as [Addr, string, string, string?][]) {
  R(at, { name: kw, rom: 'BASIC', title: `The ${kw} statement`, desc: `${what}.`, changes: 'A, X, Y', inputs: STMT_IN, notes: [STMT_NOTE, ...(note ? [note] : [])] });
}
// BASIC's starts, in the KERNAL ROM
R(0xe394, { name: 'COLDSTART', rom: 'BASIC', title: 'BASIC\'s cold start', desc: 'Where $a000 points: sets BASIC\'s vectors (INITV) and its RAM (INITCZ), prints the start-up message (INITMS) and goes to READY.; the program is forgotten.', changes: NOREG });
R(0xe37b, { name: 'WARMSTART', rom: 'BASIC', title: 'BASIC\'s warm start', desc: 'Where $a002 points (RUN/STOP + RESTORE, BRK): resets the channels (CLRCHN) and BASIC\'s stack and goes to READY. through $0300 (X = $80); the program stays.', changes: NOREG });
R(0xe3bf, { name: 'INITCZ', rom: 'BASIC', title: 'Set up BASIC\'s RAM', desc: 'Copies CHRGET and RND\'s seed to zero page ($0073-$008f, from $e3a2), sets USR to $b248 and the memory BASIC uses: TXTTAB after a 0 byte at the bottom (MEMBOT, so $0801), MEMSIZ at the top (MEMTOP).', changes: 'A, X, Y' });
R(0xe422, { name: 'INITMS', rom: 'BASIC', title: 'Print BASIC\'s start-up message', desc: 'Prints the start-up message, **** COMMODORE 64 BASIC V2 **** and the BASIC BYTES FREE, then does NEW ($a644).', changes: 'A, X, Y', notes: [STACK_KEPT] });
R(0xe453, { name: 'INITV', rom: 'BASIC', title: 'Set BASIC\'s vectors', desc: 'Sets the vectors at $0300-$030b to BASIC\'s own routines again, from the table at $e447.', changes: 'A, X' });

/** The routine of the ROMs at `addr` (the KERNAL's jump table and the routines programs call), or null. */
export function hwRoutine(addr: Addr): HwRoutine | null {
  const r = ROUTINES.get(addr);
  return r ? { kind: 'routine', addr, ...r, rom: r.rom ?? (addr < 0xc000 ? 'BASIC' : 'KERNAL') } : null;
}

/** How a program calls the routine, `jsr $ffd2` (`jmp` for one that does not return), or null for an interrupt's
 *  entry, which the CPU goes to. */
export function routineCall(info: HwRoutine): string | null {
  if (/an interrupt/.test(info.changes)) return null;
  return `${/does not return|ends with rti/.test(info.changes) ? 'jmp' : 'jsr'} ${hx(info.addr)}`;
}

/* ---------- any of them ---------- */

export type HwInfo = { kind: 'register'; r: HwRegister } | HwVector | HwRoutine;

/** What the hardware address `addr` is: an I/O register, a vector or a ROM routine; null for another address. */
export function hwInfo(addr: Addr): HwInfo | null {
  const r = ioRegister(addr);
  if (r) return { kind: 'register', r };
  return hwVector(addr) ?? hwRoutine(addr);
}

/** hwInfo for an address written in a program's operand, `mn` its instruction's mnemonic (null: not an instruction's
 *  operand, a `.byte` or a constant). Below $100 only an instruction's operand counts (`$00` and `$01` are common
 *  numbers), and a routine there (CHRGET, $0073) only a jsr's or a jmp's: `sta $73` is a variable of the program's. */
export function hwInfoAt(addr: Addr, mn: string | null): HwInfo | null {
  if (addr < 0x100 && !mn) return null;
  const info = hwInfo(addr);
  return info?.kind === 'routine' && addr < 0x100 && !/^j(sr|mp)$/i.test(mn!) ? null : info;
}

/** what the instructions before the line say: the store's load (its value and how it is written) and the registers and
 *  the carry a call is made with */
export interface HwContext { load?: PriorIns | null; regs?: CallRegs | null }

/** What an instruction and those before it (listingPrior, asmPriorIns) say: a store's load, and the registers and the
 *  carry a jsr or jmp is made with. */
export function hwContext(p: { mn: string; before: readonly PriorIns[]; target: boolean } | null): HwContext {
  if (!p) return {};
  return { load: storedLoad(p.mn, p.before, p.target), regs: /^j(sr|mp)$/i.test(p.mn) ? callRegs(p.before, p.target) : null };
}

/** a register's (or a pair's) value as the instructions before the call give it, or null; '' for a place in memory
 *  (FAC, TXTPTR, $14/$15), which they do not give */
export function regValue(reg: RoutineReg['reg'], regs: CallRegs): string | null {
  if (!/^[AXYCZ](\/[AXY])?$/.test(reg)) return '';
  const one = (r: 'A' | 'X' | 'Y') => regs[r.toLowerCase() as 'a' | 'x' | 'y'];
  if (reg === 'C') return regs.c == null ? null : regs.c ? '1 (set)' : '0 (clear)';
  if (reg === 'Z') return null;
  if (reg.length === 1) { const v = one(reg as 'A'); return v == null ? null : `${hx(v, 2)} (${v})`; }
  const [lo, hi] = reg.split('/').map(r => one(r as 'A'));
  return lo == null || hi == null ? null : hx(hi * 256 + lo);
}

/** the head and the lines under it, as the hover and the listing's box write them */
export function hwHead(info: HwInfo): { head: string; lines: string[] } {
  if (info.kind === 'register') return ioRegisterHead(info.r);
  if (info.kind === 'vector') {
    const byte = info.addr === info.base ? '' : ` (its high byte)`;
    return {
      head: `${hx(info.addr)} ${info.name}${info.addr !== info.base ? '+1' : ''} · ${info.chip} ${info.title}`,
      lines: [`${hx(info.base)}-${hx(info.base + 1)}: the address it points to, low byte first${byte}.`, info.desc, `${info.chip === '6510' ? 'In the KERNAL ROM' : info.base >= 0xa000 ? 'In the BASIC ROM' : `As ${info.chip === 'BASIC' ? 'BASIC' : 'the KERNAL'} sets it`}: ${hx(info.deflt)}.`],
    };
  }
  return {
    // (a word in capitals stays one: FAC, ARG, BASIC's)
    head: `${hx(info.addr)} ${info.name} · ${info.rom} routine: ${/^.[A-Z]/.test(info.title) ? info.title : info.title.charAt(0).toLowerCase() + info.title.slice(1)}`,
    lines: [info.desc, ...(info.via != null ? [`It goes through the vector at ${hx(info.via)} (${VECTORS.get(info.via)?.name}).`] : [])],
  };
}

/** what a vector's store writes: its value, how it is written, and which byte it is */
export function vectorWritten(info: HwVector, load: PriorIns): string {
  return `${hx(load.imm!, 2)}${load.text ? ` (${load.text})` : ''}, the ${info.addr === info.base ? 'low' : 'high'} byte of the address`;
}

/** The hover's text in Markdown, in sections: an I/O register as ioRegisterMarkdown writes it; a vector with what is
 *  written to it; a routine with tables of what it is called with (and the values the instructions before the call
 *  give) and what it gives back, the registers it changes, what to call first and its errors. */
export function hwMarkdown(info: HwInfo, ctx: HwContext = {}): string[] {
  if (info.kind === 'register') return ioRegisterMarkdown(info.r, ctx.load?.imm ?? null);
  const esc = (s: string) => s.replace(/[|*_]/g, c => `\\${c}`);
  const { head, lines } = hwHead(info);
  if (info.kind === 'vector') {
    const top = [`**${esc(head)}**`, lines.map(esc).join('  \n')];
    if (ctx.load?.imm != null) top.push(`Written here: **${esc(vectorWritten(info, ctx.load))}**`);
    const out = [top.join('\n\n')];
    if (info.notes.length) out.push(info.notes.map(n => `_${esc(n)}_`).join('\n\n'));
    return out;
  }
  const call = routineCall(info);
  const out = [[`**${esc(head)}**`, lines.map(esc).join('  \n'), ...(call ? [`Call: ${call}`] : [])].join('\n\n')];
  const regs = ctx.regs ?? null;
  if (info.inputs.length) {
    const known = !!regs && info.inputs.some(i => !!regValue(i.reg, regs));
    out.push([`| Call with | |${known ? ' Here |' : ''}`, `|:--|:--|${known ? ':--|' : ''}`,
      ...info.inputs.map(i => `| ${i.reg} | ${esc(i.desc)} |${known ? ` ${regValue(i.reg, regs!) ?? '?'} |` : ''}`)].join('\n'));
  } else out.push('_It takes nothing in its registers._');
  if (info.outputs.length) out.push(['| Gives back | |', '|:--|:--|', ...info.outputs.map(o => `| ${o.reg} | ${esc(o.desc)} |`)].join('\n'));
  out.push([`Changes: ${esc(info.changes || 'no register')}`, ...(info.first ? [`Call first: ${esc(info.first)}`] : []), ...(info.errors ? [`Errors: ${esc(info.errors)}`] : [])].join('  \n'));
  if (info.notes.length) out.push(info.notes.map(n => `_${esc(n)}_`).join('\n\n'));
  return out;
}

