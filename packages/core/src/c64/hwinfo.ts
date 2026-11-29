/* =====================================================================
 * What an address of the C64's hardware is, for the hover over one: an I/O register bit by bit (ioregs.ts), a vector
 * (the KERNAL's in RAM at $0314-$0333, the 6510's at $fffa-$ffff), or a routine of the ROMs a program calls, with what
 * it is called with and what it gives back (the C64 Programmer's Reference Guide's KERNAL table). With the instructions
 * before the line: what a store writes, and the registers and the carry a call is made with.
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
  chip: 'KERNAL' | '6510';
  title: string;
  desc: string;
  /** where it points as the KERNAL sets it (the RAM vectors) or as the KERNAL ROM has it (the 6510's) */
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

/** The vector at `addr` (either of its two bytes): the KERNAL's in RAM at $0314-$0333 or the 6510's at $fffa-$ffff. */
export function hwVector(addr: Addr): HwVector | null {
  const base = VECTORS.has(addr) ? addr : VECTORS.has(addr - 1) ? addr - 1 : null;
  if (base == null) return null;
  return { kind: 'vector', addr, base, ...VECTORS.get(base)! };
}

/* ---------- ROM routines ---------- */

/** a register (or the carry, or a pair of registers holding an address: the first the low byte) and what it holds */
export interface RoutineReg { reg: 'A' | 'X' | 'Y' | 'C' | 'Z' | 'X/Y' | 'A/Y' | 'X/A'; desc: string }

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

type RtDef = Omit<HwRoutine, 'kind' | 'addr' | 'rom'>;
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
R(0xab1e, { name: 'STROUT', title: 'Print a string', desc: 'BASIC: prints a string that ends in a 0 byte (through CHROUT, so control codes work).', changes: 'A, X, Y', inputs: [{ reg: 'A/Y', desc: 'The string\'s address (A the low byte, Y the high)' }] });
R(0xbdcd, { name: 'LINPRT', title: 'Print a number', desc: 'BASIC: prints a 16-bit number in decimal (0-65535), as LIST prints line numbers.', changes: 'A, X, Y', inputs: [{ reg: 'X/A', desc: 'The number (X the low byte, A the high)' }] });
R(0xa474, { name: 'READY', title: 'BASIC\'s warm start', desc: 'BASIC: prints READY. and waits for a line; a program that jumps here ends to BASIC.', changes: 'all (it does not return)' });

/** The routine of the ROMs at `addr` (the KERNAL's jump table and the routines programs call), or null. */
export function hwRoutine(addr: Addr): HwRoutine | null {
  const r = ROUTINES.get(addr);
  return r ? { kind: 'routine', addr, rom: addr < 0xc000 ? 'BASIC' : 'KERNAL', ...r } : null;
}

/* ---------- any of them ---------- */

export type HwInfo = { kind: 'register'; r: HwRegister } | HwVector | HwRoutine;

/** What the hardware address `addr` is: an I/O register, a vector or a ROM routine; null for another address. */
export function hwInfo(addr: Addr): HwInfo | null {
  const r = ioRegister(addr);
  if (r) return { kind: 'register', r };
  return hwVector(addr) ?? hwRoutine(addr);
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

/** a register's (or a pair's) value as the instructions before the call give it, or null */
export function regValue(reg: RoutineReg['reg'], regs: CallRegs): string | null {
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
      lines: [`${hx(info.base)}-${hx(info.base + 1)}: the address it points to, low byte first${byte}.`, info.desc, `${info.chip === '6510' ? 'In the KERNAL ROM' : 'As the KERNAL sets it'}: ${hx(info.deflt)}.`],
    };
  }
  return {
    head: `${hx(info.addr)} ${info.name} · ${info.rom} routine: ${info.title.charAt(0).toLowerCase()}${info.title.slice(1)}`,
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
  const out = [[`**${esc(head)}**`, lines.map(esc).join('  \n'), `Call: jsr ${hx(info.addr)}`].join('\n\n')];
  const regs = ctx.regs ?? null;
  if (info.inputs.length) {
    const known = !!regs && info.inputs.some(i => regValue(i.reg, regs) != null);
    out.push([`| Call with | |${known ? ' Here |' : ''}`, `|:--|:--|${known ? ':--|' : ''}`,
      ...info.inputs.map(i => `| ${i.reg} | ${esc(i.desc)} |${known ? ` ${regValue(i.reg, regs!) ?? '?'} |` : ''}`)].join('\n'));
  } else out.push('_It takes nothing in its registers._');
  if (info.outputs.length) out.push(['| Gives back | |', '|:--|:--|', ...info.outputs.map(o => `| ${o.reg} | ${esc(o.desc)} |`)].join('\n'));
  out.push([`Changes: ${esc(info.changes || 'no register')}`, ...(info.first ? [`Call first: ${esc(info.first)}`] : []), ...(info.errors ? [`Errors: ${esc(info.errors)}`] : [])].join('  \n'));
  if (info.notes.length) out.push(info.notes.map(n => `_${esc(n)}_`).join('\n\n'));
  return out;
}

