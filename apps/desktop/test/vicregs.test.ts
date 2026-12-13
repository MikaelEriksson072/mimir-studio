/* The VIC's registers at a place of the C64 screen's picture in words (spec 10.7, VIC-registren på en plats): the box's
 * cells, coloured by what each register sets, and the words for the one pointed at. */
import { describe, expect, it } from 'vitest';
import { regsRead, VIC_BANK, VIC_REG_COUNT, type VicRegsAt, type VicWriteMark } from '@mimir/core';
import { REG_KINDS, regCells, regDetail, regShort, regsWhen } from '../src/lib/vicregs';
import { writeKind } from '../src/lib/vicwrite';

const now = { 0x13: 0, 0x14: 0, 0x19: 0x71, 0x1e: 0, 0x1f: 0 };
const mark = (o: Partial<VicWriteMark>): VicWriteMark => ({ line: 100, cycle: 21, reg: 0x20, value: 2, at: 0x0818, ins: 'sta $d020', before: false, ...o });
/** the KERNAL's registers at READY, $D020 2 written on line 100, on raster line `line` */
const at = (line: number, when: VicRegsAt['when'] = 'frame', bank = 0): VicRegsAt => {
  const written = new Uint8Array(VIC_REG_COUNT);
  Object.assign(written, { 0x11: 0x9b, 0x12: 0x37, 0x16: 0xc8, 0x18: 0x15, 0x19: 0x71, 0x20: 0x02, 0x21: 0x06 });
  return { line, cycle: 30, when, written, read: regsRead(written, line, now), bank, set: new Map([[0x20, mark({})], [VIC_BANK, mark({ reg: VIC_BANK, value: bank, ins: 'sta $dd00', port: { reg: 0, value: 0x97 - bank } })]]) };
};

describe('regCells', () => {
  it('has $D000-$D02E in their order and the bank last, 48, each with its kind, its value as a read gives it and a colour\'s colour', () => {
    const cells = regCells(at(120));
    expect(cells.length).toBe(48);
    expect(cells.slice(0, 3).map(c => c.addr)).toEqual(['$D000', '$D001', '$D002']);
    expect(cells.slice(-2).map(c => c.addr)).toEqual(['$D02E', '$DD00']);
    expect(cells.map(c => c.kind)).toEqual([...Array.from({ length: VIC_REG_COUNT }, (_, r) => writeKind(r)), 'memory']);
    const d020 = cells[0x20], d011 = cells[0x11], d012 = cells[0x12], d019 = cells[0x19], bank = cells[47];
    expect([d020.text, d020.colour, d020.short, d020.kind, !!d020.last]).toEqual(['F2', 2, 'Border', 'colour', true]);
    expect(d020.label).toBe('$D020 Border colour: $F2, red, written $02, written in the frame on line 100');
    expect([d011.text, d011.kind, d012.text, d012.kind, !!d011.last]).toEqual(['1B', 'control', '78', 'irq', false]);
    expect([d019.now, d019.label]).toEqual([true, '$D019 Interrupt status: $71, as the VIC has it now']);
    expect([bank.text, bank.short, bank.label]).toEqual(['0000', 'Bank', '$DD00 The VIC\'s bank: 0, $0000-$3FFF, written in the frame on line 100']);
    expect(regCells(at(120, 'frame', 2))[47].text).toBe('8000');
  });

  it('names each register short, and each kind of the key has one at least', () => {
    expect([0x00, 0x0f, 0x10, 0x11, 0x15, 0x18, 0x1e, 0x21, 0x24, 0x25, 0x27, 0x2e, VIC_BANK].map(regShort)).toEqual(['S0 X', 'S7 Y', 'X bit 8', 'Control 1', 'Spr on', 'Memory', 'Spr+spr', 'Back 0', 'Back 3', 'Spr MC 0', 'S0 col', 'S7 col', 'Bank']);
    for (let r = 0; r < VIC_REG_COUNT; r++) expect(regShort(r).length).toBeGreaterThan(0);
    const kinds = new Set(regCells(at(60)).map(c => c.kind));
    expect(REG_KINDS.every(k => kinds.has(k.kind))).toBe(true);
  });
});

describe('regDetail and regsWhen', () => {
  it('says a register pointed at: its value there and as written, its fields, its last write in the frame', () => {
    const d = regDetail(at(120), 0x20, a => (a === 0x0818 ? 'main.asm line 4' : null));
    expect(d.head).toBe('$D020 · Border colour');
    expect(d.lines).toEqual(['Reads here $F2 = %11110010 (242), written $02', 'Colour 2: red', 'Last written before here: $D020 = $02 on line 100, cycle 21, by sta $d020 at $0818 (main.asm line 4)']);
    expect(d.fields).toEqual([{ bits: '3-0', name: 'EC', value: '2 red', desc: 'The border\'s colour (0-15)' }]);
    expect(d.last?.ins).toBe('sta $d020');
    // (not written in the frame; the raster interrupt's line as written beside the raster read)
    const r = regDetail(at(300), 0x12, null);
    expect(r.lines).toEqual(['Reads here $2C = %00101100 (44), written $37', 'The raster interrupt\'s line, as written: 311 ($37, $D011 bit 7 1)', 'Not written in this frame before here: as the frame began (or as the run started, in its first frame)']);
    expect(regDetail(at(300), 0x19, null).lines[0]).toBe('Reads $71 = %01110001 (113): as the VIC has it now, not kept for each place of the frame');
    // (past the beam)
    expect(regDetail(at(300, 'ahead'), 0x20, null).lines[2]).toBe('Last written in this frame, before the beam: $D020 = $02 on line 100, cycle 21, by sta $d020 at $0818');
    // (the bank)
    const b = regDetail(at(120, 'frame', 1), VIC_BANK, null);
    expect([b.head, b.lines[0]]).toEqual(['$DD00 · The VIC\'s bank', 'Bank 1: the VIC reads $4000-$7FFF (CIA 2\'s port A, $DD00, bits 0-1: %10)']);
    expect(b.lines[1]).toBe('Last written before here: $DD00 = $96 on line 100, cycle 21, by sta $dd00 at $0818');
  });

  it('says where the place is: this frame, past the beam, the last frame', () => {
    expect([regsWhen(at(1)), regsWhen(at(1, 'ahead')), regsWhen(at(1, 'last'))]).toEqual(['This frame, as the beam drew it here', 'The beam has not got here yet: the registers as they are now (as the picture shows it)', 'The last frame drawn whole']);
  });
});
