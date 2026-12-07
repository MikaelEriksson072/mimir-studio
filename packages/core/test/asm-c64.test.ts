import { describe, expect, it } from 'vitest';
import { AsmC64, asmC64Text, c64Held, c64Key, C64_KEYS, FRAME_CYCLES } from '../src/asm-c64';
import { asmCallSite, asmLineAt, asmMachine, checkAsm } from '../src/asm-project';
import { resetScreen } from '../src/script-screen';
import { readyC64 } from '@mimir/sindri';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { DiskEdit } from '../src/c64/diskedit';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

/** a raster bar: the border white on raster line $80 and black again on $90, every frame, with interrupts off */
const BARS = `BasicUpstart2(start)
start:
  sei
!wait:
  lda $d012
  cmp #$80
  bne !wait-
  lda #1
  sta $d020
!wait:
  lda $d012
  cmp #$90
  bne !wait-
  lda #0
  sta $d020
  jmp !wait--
`;

/** waits for a key with the KERNAL's GETIN, writes it on the screen and returns */
const KEY = `BasicUpstart2(start)
start:
  jsr $ffe4
  beq start
  sta $0400
  rts
`;

/** a sync to the raster by the light pen, as Arsenic's Incoherent Nightmare (2016) has it: PB4 driven low on line $FE
 *  (PRB 0, DDRB $10 and 0 again) until the VIC latches that line, then $D013 kept; and the border one colour on */
const LIGHT_PEN = `BasicUpstart2(start)
start:
  sei
  ldx #0
  lda #$10
  stx $dc01
!sync:
  ldy #$ff
!w:
  cpy $d012
  bne !w-
  dey
!w:
  cpy $d012
  bne !w-
  sta $dc03
  stx $dc03
  cpy $d014
  bne !sync-
  lda $d013
  sta $c000
  inc $d020
  jmp *
`;

describe.skipIf(!roms)('the Assembler\'s program in the whole C64', () => {
  it('goes on from a sync to the raster by the light pen: the VIC latches the line PB4 is driven low on', () => {
    const c = checkAsm({ 'main.asm': LIGHT_PEN }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * 3, null);
    // (without the light pen $D014 stayed 0, and the program waited for ever with the screen as it was)
    expect(m.peek(m.cpu.pc)).toBe(0x4c);
    expect(m.text().border).toBe(15);
    expect([m.m.vic.read(0x14), m.peek(0xc000) & 3]).toEqual([0xfe, 1]);
  });

  it('has each frame drawn whole as its picture when the program writes as a frame ends (Incoherent Nightmare\'s zoom)', () => {
    // every instruction but the JMP writes in its last two cycles, so a frame mostly ends in the middle of one, and the
    // write draws the VIC up to its cycle before the instruction is done
    const c = checkAsm({ 'main.asm': `BasicUpstart2(start)
start:
  sei
  lda #$7f
  sta $dc0d
!loop:
  .for (var i = 0; i < 8; i++) inc $d020
  jmp !loop-
` }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * 2, null);
    const n0 = m.drawn;
    m.runFor(FRAME_CYCLES * 50, null);
    // (the frames that ended in such a write were drawn but not taken as the picture: it stayed as it was)
    expect(m.drawn - n0).toBeGreaterThanOrEqual(49);
    expect(m.drawn - n0).toBeLessThanOrEqual(51);
    for (let k = 0; k < 6; k++) {
      const before = m.picture().pixels;
      m.runFor(FRAME_CYCLES, null);
      expect(m.picture().pixels).not.toEqual(before);
    }
  });

  it('starts with RUN from READY and stops at its first instruction, the return into BASIC on the stack', () => {
    const c = checkAsm({ 'main.asm': BARS }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.typed).toBe('RUN');
    expect(m.cpu.pc).toBe(c.entry);
    expect(asmLineAt(c, m.cpu.pc)).toEqual({ file: 'main.asm', line: 3 });
    expect(m.instructions).toBe(0);
    // BASIC's SYS called it: its return is at the top of the stack
    expect(m.stack().some(e => e.ret?.by === 'start')).toBe(true);
    expect(m.peek(0xfffc) | (m.peek(0xfffd) << 8)).toBe(0xfce2);
  });

  it('runs in the C64\'s own time, and its picture has the border white on the raster lines it set it for', () => {
    const c = checkAsm({ 'main.asm': BARS }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.runFor(FRAME_CYCLES * 3, null)).toBe('more');
    expect(m.drawn).toBeGreaterThanOrEqual(2);
    expect(m.seconds).toBeGreaterThan(0.05);
    const p = m.picture(), row = (line: number) => p.pixels[(line - VIC_SCREEN.firstLine) * p.width];
    // the left border's colour on each raster line: white from $80 to $90, black elsewhere
    expect(row(0x70)).toBe(0);
    expect(row(0x85)).toBe(1);
    expect(row(0x95)).toBe(0);
    expect(asmC64Text(m, () => null)).toMatch(/^Stopped at \$.* after .* s of the C64's time\)\.$/);
  });

  it('stops at a breakpoint, and the keys pressed go into the keyboard matrix', () => {
    const c = checkAsm({ 'main.asm': KEY }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    const sta = c.names.get('start')! + 5;
    // no key: it waits
    expect(m.runFor(FRAME_CYCLES * 5, x => x.cpu.pc === sta)).toBe('more');
    // A held down: GETIN gives it, and it is written to the screen
    m.setKeys([C64_KEYS.A]);
    expect(m.runFor(FRAME_CYCLES * 10, x => x.cpu.pc === sta)).toBe('stopped');
    m.setKeys([]);
    m.step();
    expect(m.m.ram[0x0400]).toBe(0x41);
    // its RTS goes back to BASIC, which goes on: nothing ends the run
    expect(m.runFor(FRAME_CYCLES * 20, null)).toBe('more');
    expect(m.end).toBeNull();
    expect(m.text().codes.length).toBe(1000);
  });

  it('at no line of the sources, says the line it is running for: the JSR into the KERNAL, the line an interrupt came before', () => {
    const c = checkAsm({ 'main.asm': 'BasicUpstart2(start)\nstart:\n  lda #$41\n  jsr $ffd2\n!loop:\n  inc $d020\n  jmp !loop-\n' }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(asmCallSite(c, m)).toBeNull();
    m.step(); m.step();
    // in CHROUT: the JSR's line, and on in the KERNAL's own routines (their JSRs have no line)
    expect(m.cpu.pc).toBe(0xffd2);
    expect(asmLineAt(c, m.cpu.pc)).toBeNull();
    expect(asmCallSite(c, m)).toEqual({ file: 'main.asm', line: 4, at: c.names.get('start')! + 2, by: 'jsr' });
    for (let i = 0; i < 4; i++) m.step();
    expect(m.cpu.pc).toBeGreaterThanOrEqual(0xe000);
    expect(asmCallSite(c, m)?.line).toBe(4);
    // back in the loop, the KERNAL's IRQ: its handler is inside an interrupt that came before a line of the loop
    expect(m.runFor(FRAME_CYCLES * 2, x => x.cpu.pc === 0xff48)).toBe('stopped');
    const site = asmCallSite(c, m)!;
    expect(site.by).toBe('interrupt');
    expect([6, 7]).toContain(site.line);
    const st = m.stack(), ret = st.find(e => e.ret?.by === 'interrupt')!;
    expect(ret.ret!.to).toBe(site.at);
    expect(st[st.indexOf(ret) + 1].low).toBe(true);
    expect(st[st.indexOf(ret) + 2].flags).toBe(true);
    // its RTI: the interrupt's return is gone from the stack
    expect(m.runFor(FRAME_CYCLES, x => x.cpu.lastOp === 0x40)).toBe('stopped');
    expect(m.stack().some(e => e.ret?.by === 'interrupt')).toBe(false);
    expect(asmLineAt(c, m.cpu.pc)?.line).toBe(site.line);
  });

  // (the user, 2026-12-07: the Assembler's C64 screen was empty at first, with the cursor in its top left corner)
  it('has the screen a C64 has after its reset, and a run in Mimir\'s 6510 for Debug starts as it does: RUN or SYS typed', () => {
    const r = readyC64(roms!)!, reset = resetScreen();
    expect(Array.from(reset.codes)).toEqual(Array.from(r.ram.subarray(0x0400, 0x07e8)));
    expect(Array.from(reset.colors)).toEqual(Array.from(r.color.subarray(0, 1000), b => b & 15));
    expect([reset.border, reset.background]).toEqual([r.vic.regs[0x20] & 15, r.vic.regs[0x21] & 15]);
    expect([reset.cursor?.row, reset.cursor?.col]).toEqual([r.ram[0xd6], r.ram[0xd3]]);
    for (const source of [BARS, '* = $c000\nstart:\n  inc $d020\n  rts\n']) {
      const c = checkAsm({ 'main.asm': source }, 'main.asm', 'kickass');
      const whole = new AsmC64(c, { roms: roms! }), mine = asmMachine(c, 'kickass', undefined, undefined, true);
      const a = whole.text(), b = mine.screen.state();
      expect(Array.from(b.codes)).toEqual(Array.from(a.codes));
      expect(Array.from(b.colors)).toEqual(Array.from(a.colors));
      expect([b.border, b.background]).toEqual([a.border, a.background]);
      expect([b.cursor?.row, b.cursor?.col]).toEqual([whole.m.ram[0xd6], whole.m.ram[0xd3]]);
    }
  });

  it('starts a program without a BASIC line with SYS', () => {
    const c = checkAsm({ 'main.asm': '* = $c000\nstart:\n  inc $d020\n  rts\n' }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.typed).toBe('SYS49152');
    expect(m.cpu.pc).toBe(0xc000);
  });

  // (the bytes VICE 3.10 has at a program's first instruction after LOAD"*",8,1 and RUN, with true drive emulation;
  // Next Level's loader silenced the drive that was not the one in $ba, which was 0, and waited for ever)
  it('has the zero page as the LOAD that got the program into memory left it: device 8 in $ba, with RUN and with SYS', () => {
    for (const source of [BARS, '* = $c000\nstart:\n  inc $d020\n  rts\n']) {
      const c = checkAsm({ 'main.asm': source }, 'main.asm', 'kickass');
      const m = new AsmC64(c, { roms: roms! }), ram = m.m.ram, prg = c.asm.prg!;
      expect(m.cpu.pc).toBe(c.entry);
      // the device, the channel LOAD read on, the file, the status (EOI) and the serial bus's flags and bytes
      expect([ram[0xba], ram[0xb9], ram[0xb8], ram[0x90], ram[0x94], ram[0x95], ram[0xa3]]).toEqual([8, 0x60, 1, 0x40, 0x40, 0xff, 0x40]);
      // the last byte the drive sent, the name "*" where BASIC keeps a string typed at READY, the start BASIC gave
      expect(ram[0xa4]).toBe(prg[prg.length - 1]);
      expect([ram[0xb7], ram[0xbb] | (ram[0xbc] << 8), ram[0x9fff]]).toEqual([1, 0x9fff, 0x2a]);
      expect(ram[0xc3] | (ram[0xc4] << 8)).toBe(0x0801);
    }
  });

  it('leaves a program\'s own bytes in the zero page as they are, and says device 1 for a tape with no disk', () => {
    // (a file of the re-assembler's beside the program, with three bytes there)
    const c = checkAsm({ 'main.asm': BARS }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, also: [{ load: 0xb9, bytes: Uint8Array.of(0x11, 0x22, 0x33) }] });
    expect(m.cpu.pc).toBe(c.entry);
    expect(Array.from(m.m.ram.subarray(0xb8, 0xbd))).toEqual([1, 0x11, 0x22, 0x33, 0x9f]);
    // (a tape of one pulse: nothing is loaded from it, the program is put in memory)
    const tap = new Uint8Array(21);
    tap.set([...'C64-TAPE-RAW'].map(ch => ch.charCodeAt(0))); tap[12] = 1; tap[16] = 1; tap[20] = 0x30;
    const t = new AsmC64(checkAsm({ 'main.asm': BARS }, 'main.asm', 'kickass'), { roms: roms!, tape: { tap } });
    expect([t.m.ram[0xba], t.m.ram[0xb9], t.m.ram[0x90]]).toEqual([1, 0, 0]);
  });
});

describe('the PC\'s keys on the C64\'s keyboard', () => {
  it('maps letters, digits and keys by where they are, punctuation by the character typed', () => {
    expect(c64Key('KeyQ', 'q')).toEqual({ keys: [C64_KEYS.Q] });
    expect(c64Key('Digit2', '2')).toEqual({ keys: [C64_KEYS[2]] });
    expect(c64Key('Enter', 'Enter')).toEqual({ keys: [C64_KEYS.RETURN] });
    expect(c64Key('ArrowUp', 'ArrowUp')).toEqual({ keys: [C64_KEYS.DOWN], shift: true });
    expect(c64Key('F2', 'F2')).toEqual({ keys: [C64_KEYS.F1], shift: true });
    expect(c64Key('Escape', 'Escape')).toEqual({ keys: [C64_KEYS.STOP] });
    // a Swedish keyboard's Shift+2 is ", the C64's SHIFT and 2; its Shift+' is *, which the C64 has without SHIFT
    expect(c64Key('Quote', '"')).toEqual({ keys: [C64_KEYS[2]], shift: true });
    expect(c64Key('Backslash', '*')).toEqual({ keys: [C64_KEYS['*']], shift: false });
    expect(c64Key('IntlBackslash', '§')).toBeNull();
    // held: the PC's Shift is SHIFT, unless a key held says otherwise
    const shift = { code: 'ShiftLeft', key: c64Key('ShiftLeft', 'Shift')! };
    expect(c64Held([shift, { code: 'KeyA', key: c64Key('KeyA', 'A')! }])).toEqual([C64_KEYS.LSHIFT, C64_KEYS.A]);
    expect(c64Held([shift, { code: 'Backslash', key: c64Key('Backslash', '*')! }])).toEqual([C64_KEYS['*']]);
    expect(c64Held([{ code: 'Quote', key: c64Key('Quote', '"')! }])).toEqual([C64_KEYS[2], C64_KEYS.LSHIFT]);
  });
});

/** LOAD"<name>",8,1 with the KERNAL's routines, then a JMP to itself at `done`, with the status in $02 */
const loadFrom = (name: string) => `* = $c000
start:
  lda #1
  ldx #8
  ldy #1
  jsr $ffba
  lda #${name.length}
  ldx #<name
  ldy #>name
  jsr $ffbd
  lda #0
  jsr $ffd5
  lda $90
  sta $02
done:
  jmp done
name:
  .text "${name}"
`;

/** a D64 with one file, `name`, of a byte at $2000, and its ID */
function diskWith(name: string, byte: number, id: string): Uint8Array {
  const d = DiskEdit.format('d64', name, id);
  d.add(name, Uint8Array.of(0x00, 0x20, byte));
  return d.bytes;
}

describe.skipIf(!roms?.drive)('disks and tapes changed in the whole C64', () => {
  const done = (c: ReturnType<typeof checkAsm>) => c.check.labels.get('done') ?? [...c.check.labels].find(([, n]) => n === 'done')?.[0];

  it('takes the disk out and puts another in, as a hand does: the drive is empty half a second, then LOAD reads the new one', () => {
    const one = diskWith('ONE', 0x11, '01'), two = diskWith('TWO', 0x22, '02');
    const c = checkAsm({ 'main.asm': loadFrom('TWO') }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, disk: one });
    const drive = m.m.drive!;
    expect(drive.disk?.name.trim()).toBe('ONE');
    expect(m.changeDisk(two)).toBe(true);
    expect(m.diskIn).toBe(two);
    // (out after a tenth of a second, the new one in half a second after the old one began to come out)
    m.runFor(Math.round(0.3 * 985248), null);
    m.m.syncDrive();
    expect(drive.disk).toBeNull();
    m.runFor(Math.round(0.4 * 985248), null);
    m.m.syncDrive();
    expect(drive.disk?.name.trim()).toBe('TWO');
    // the program's LOAD finds TWO on the new disk
    const at = done(c);
    expect(m.runUntil(x => x.cpu.pc === at, 20_000_000)).toBe('stopped');
    expect(m.m.ram[0x2000]).toBe(0x22);
    expect(m.m.ram[0x02] & 0x80).toBe(0);
  });

  it('gives a C64 with no disk a drive with the one put in, and takes it out again', () => {
    const two = diskWith('TWO', 0x22, '02');
    const c = checkAsm({ 'main.asm': loadFrom('TWO') }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.m.drive).toBeNull();
    expect(m.changeDisk(two)).toBe(true);
    expect(m.m.drive?.disk?.name.trim()).toBe('TWO');
    const at = done(c);
    expect(m.runUntil(x => x.cpu.pc === at, 20_000_000)).toBe('stopped');
    expect(m.m.ram[0x2000]).toBe(0x22);
    expect(m.changeDisk(null)).toBe(true);
    expect(m.diskIn).toBeNull();
    // (the drive catches up with the C64 when it is looked at: it runs as the serial bus is used)
    m.runFor(Math.round(0.2 * 985248), null);
    m.m.syncDrive();
    expect(m.m.drive!.disk).toBeNull();
  });

  it('takes the tape out at once and puts the next in half a second later, PLAY down, where it was wound to', () => {
    const tapOf = (n: number) => {
      const tap = new Uint8Array(20 + n);
      tap.set([...'C64-TAPE-RAW'].map(ch => ch.charCodeAt(0))); tap[12] = 1; tap[16] = n; tap.fill(0x30, 20);
      return tap;
    };
    const a = tapOf(10), b = tapOf(40);
    const c = checkAsm({ 'main.asm': BARS }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms!, tape: { tap: a, at: 4 } });
    expect(m.tapeAt?.pos).toBe(4);
    // (PLAY down: the sense line, bit 4 of $01, reads low)
    expect(m.m.read(0x01) & 0x10).toBe(0);
    expect(m.changeTape(b, 25)).toBe(4);
    expect(m.tapeIn).toBe(b);
    expect(m.tapeAt).toBeNull();
    expect(m.m.read(0x01) & 0x10).toBe(0x10);
    m.runFor(Math.round(0.6 * 985248), null);
    expect(m.tapeAt).toEqual({ pos: 25, length: 40, motor: false });
    expect(m.m.read(0x01) & 0x10).toBe(0);
    expect(m.changeTape(null)).toBe(25);
    expect(m.tapeAt).toBeNull();
    expect(m.tapeIn).toBeNull();
  });
});
