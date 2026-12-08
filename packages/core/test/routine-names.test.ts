/* Routine names from what the code does (spec 8.9b): each pattern named, look-alikes left with their address names,
 * names unique, the user's names win, the reason said, and the switch. */
import { describe, expect, it } from 'vitest';
import { analyze, assemble, render, type ProjectInput } from '../src';

/** a program at $c000 whose start calls each routine of `routines` (their labels: `r1`, `r2` …) */
function program(routines: string[], data = '', settings: ProjectInput['settings'] = {}, extra: Partial<ProjectInput> = {}) {
  const src = `.pc = $c000
start:
${routines.map((_, i) => `        jsr r${i + 1}`).join('\n')}
        rts
${routines.map((r, i) => `r${i + 1}:\n${r}`).join('\n')}
${data}
`;
  const r = assemble({ 'a.asm': src }, 'a.asm');
  expect(r.errors).toEqual([]);
  const p: ProjectInput = { name: 'p', files: [{ name: 'p.prg', load: 0xc000, bytes: r.mem.slice(r.min, r.max + 1) }], entryPoint: 0xc000, settings, ...extra };
  const A = analyze(p);
  const at = (n: string) => Number(r.symbols.get(n));
  return { A, p, at, name: (n: string) => A.labels.get(at(n))?.name, why: (n: string) => A.labels.get(at(n))?.why };
}

/** the name the one routine of a program gets */
const one = (body: string, data = '') => { const P = program([body], data); return { name: P.name('r1'), why: P.why('r1'), P }; };

describe('routine names from what the code does', () => {
  it('clear_screen: a loop that stores spaces over the screen (and colours over colour RAM)', () => {
    const r = one(`        ldx #0
        lda #$20
cl:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne cl
        rts`);
    expect(r.name).toBe('clear_screen');
    expect(r.why).toBe('its loop stores $20 to the screen at $0400-$07e7');
    // with colour RAM in the same loop, and the border set before it
    const c = one(`        lda #0
        sta $d020
        ldx #0
cl:     lda #$20
        sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $0700,x
        lda #1
        sta $d800,x
        sta $d900,x
        sta $da00,x
        sta $db00,x
        inx
        bne cl
        rts`);
    expect(c.name).toBe('clear_screen');
    expect(c.why).toContain('and to colour RAM');
    // another character: the screen filled
    expect(one(`        ldx #0
        lda #$a0
cl:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        dex
        bne cl
        rts`).name).toBe('fill_screen');
    // through a pointer, four pages
    expect(one(`        lda #<$0400
        sta $fb
        lda #>$0400
        sta $fc
        ldx #4
        ldy #0
        lda #$20
cl:     sta ($fb),y
        iny
        bne cl
        inc $fc
        dex
        bne cl
        rts`).name).toBe('clear_screen');
  });

  it('the screen the program shows ($d018) is the screen', () => {
    const r = one(`        lda #$18
        sta $d018
        ldx #0
        lda #$20
cl:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne cl
        rts`);
    expect(r.name).toBe('clear_screen');
    const s = one(`        lda #$28
        sta $d018
        ldx #0
        lda #$20
cl:     sta $0800,x
        sta $0900,x
        sta $0a00,x
        sta $0ae8,x
        inx
        bne cl
        rts`);
    expect(s.name).toBe('clear_screen');
    // spaces over the 1000 bytes at a kilobyte's start: a screen, though no $d018 for it is seen
    const k = one(`        ldx #0
        lda #$20
cl:     sta $c800,x
        sta $c900,x
        sta $ca00,x
        sta $cae8,x
        inx
        bne cl
        rts`);
    expect(k.name).toBe('clear_screen');
    expect(k.why).toBe('its loop stores $20 (a space) to $c800-$cbe7, the 1000 bytes of a screen');
  });

  it('fill_mem, fill_colour_ram, clear_sid and clear_bitmap', () => {
    expect(one(`        lda #0
        ldx #0
fl:     sta $3000,x
        inx
        bne fl
        rts`).name).toBe('fill_mem');
    // the value the routine is called with, through a pointer it is called with
    expect(one(`        ldy #0
fl:     sta ($fb),y
        iny
        bne fl
        rts`).name).toBe('fill_mem');
    // counted down to 0 by CPX #$FF
    expect(one(`        lda #0
        ldx #$c7
fl:     sta $3000,x
        dex
        cpx #$ff
        bne fl
        rts`).why).toBe('its loop stores $00 to $3000-$30c7');
    // as far as a variable says: where it starts
    expect(one(`        lda #0
        ldy #0
fl:     sta $3000,y
        iny
        cpy $fb
        bne fl
        rts`).why).toBe('its loop stores $00 to the bytes through $3000,y');
    expect(one(`        lda #1
        ldx #0
fl:     sta $d800,x
        sta $d900,x
        sta $da00,x
        sta $dae8,x
        inx
        bne fl
        rts`).name).toBe('fill_colour_ram');
    const sid = one(`        lda #0
        ldx #$18
fl:     sta $d400,x
        dex
        bpl fl
        rts`);
    expect(sid.name).toBe('clear_sid');
    expect(sid.why).toBe("its loop stores $00 to the SID's registers, $d400-$d418");
    const bm = program([`        lda #$3b
        sta $d011
        lda #$18
        sta $d018
        rts`, `        lda #<$2000
        sta $fb
        lda #>$2000
        sta $fc
        ldx #$20
        ldy #0
        tya
fl:     sta ($fb),y
        iny
        bne fl
        inc $fc
        dex
        bne fl
        rts`]);
    expect(bm.name('r2')).toBe('clear_bitmap');
  });

  it('copy_mem, print_text, copy_charset and the scrolls', () => {
    const c = one(`        ldx #0
cp:     lda $2000,x
        sta $3000,x
        lda $2100,x
        sta $3100,x
        inx
        bne cp
        rts`);
    expect(c.name).toBe('copy_mem');
    expect(c.why).toBe('its loop copies 2 areas, $2000-$20ff to $3000-$30ff');
    // where the routine sets the copy's addresses before it: the addresses it sets
    expect(one(`        ldy #$20
        sty cp+5
        lda #$a0
        sta cp+2
        ldx #0
cp:     lda $c000,x
        sta $4000,x
        inx
        bne cp
        inc cp+2
        inc cp+5
        dey
        bne cp
        rts`).why).toBe('its loop copies $a000-$bfff to $2000-$3fff');
    // pages through pointers
    expect(one(`        ldy #0
        ldx #8
cp:     lda ($fb),y
        sta ($fd),y
        iny
        bne cp
        inc $fc
        inc $fe
        dex
        bne cp
        rts`).name).toBe('copy_mem');
    // a text to the screen, its colour beside it
    const t = one(`        ldx #0
pt:     lda text,x
        sta $0400+40*12,x
        lda #1
        sta $d800+40*12,x
        inx
        cpx #11
        bne pt
        rts`, `text:   .text "hello world"`);
    expect(t.name).toBe('print_text');
    expect(t.why).toMatch(/^its loop copies the text at \$c0[0-9a-f]{2} to the screen at \$05e0$/);
    const ch = one(`        sei
        lda #$33
        sta $01
        ldx #0
cp:     lda $d000,x
        sta $3000,x
        lda $d100,x
        sta $3100,x
        inx
        bne cp
        lda #$37
        sta $01
        cli
        rts`);
    expect(ch.name).toBe('copy_charset');
    expect(one(`        ldx #0
sc:     lda $0400+40*24+1,x
        sta $0400+40*24,x
        inx
        cpx #39
        bne sc
        rts`).name).toBe('scroll_left');
    expect(one(`        ldx #38
sc:     lda $0400+40*24,x
        sta $0400+40*24+1,x
        dex
        bpl sc
        rts`).name).toBe('scroll_right');
    expect(one(`        ldx #0
sc:     lda $d800+40*24+1,x
        sta $d800+40*24,x
        inx
        cpx #39
        bne sc
        rts`).why).toBe('its loop moves colour RAM a column left: $dbc1,x to $dbc0,x');
  });

  it('print_text through CHROUT, and STROUT with a text', () => {
    const r = one(`        ldx #0
pl:     lda text,x
        beq pd
        jsr $ffd2
        inx
        bne pl
pd:     rts`, `text:   .text "hello"
        .byte 0`);
    expect(r.name).toBe('print_text');
    expect(r.why).toMatch(/through CHROUT \(\$ffd2\)$/);
    expect(one(`        lda #<text
        ldy #>text
        jmp $ab1e`, `text:   .text "hello"
        .byte 0`).name).toBe('print_text');
  });

  it('wait_raster, wait_key, wait_fire and wait_space', () => {
    const w = one(`wt:     lda $d012
        cmp #$ff
        bne wt
        rts`);
    expect(w.name).toBe('wait_raster');
    expect(w.why).toBe('it reads $d012 (the raster line) in a loop until it is $ff');
    expect(one(`w1:     bit $d011
        bpl w1
w2:     bit $d011
        bmi w2
        rts`).name).toBe('wait_raster');
    // the line the routine is called with
    expect(one(`wt:     cmp $d012
        bne wt
        rts`).name).toBe('wait_raster');
    // the line in X
    expect(one(`        ldx #$80
wt:     cpx $d012
        bne wt
        rts`).why).toBe('it reads $d012 (the raster line) in a loop until it is $80');
    // a frame waited for 50 times: a delay
    const d = one(`        ldx #50
w1:     lda $d012
        cmp #$ff
        bne w1
w2:     lda $d012
        cmp #$ff
        beq w2
        dex
        bne w1
        rts`);
    expect(d.name).toBe('raster_delay');
    expect(d.why).toBe('it reads $d012 (the raster line) in a loop that counts 50 times: a delay of raster lines or frames');
    expect(one(`wk:     jsr $ffe4
        beq wk
        rts`).name).toBe('wait_key');
    expect(one(`        lda #0
        sta $c6
wk:     lda $c6
        beq wk
        rts`).name).toBe('wait_key');
    expect(one(`wf:     lda $dc00
        and #$10
        bne wf
        rts`).name).toBe('wait_fire');
    expect(one(`ws:     lda $dc01
        cmp #$ef
        bne ws
        rts`).name).toBe('wait_space');
    // BIT with A = $10; pressed, then let go
    expect(one(`        lda #$10
wf:     bit $dc00
        bne wf
wr:     bit $dc00
        beq wr
        rts`).name).toBe('wait_fire');
  });

  it('setup_irq and setup_nmi', () => {
    const P = program([`        sei
        lda #$7f
        sta $dc0d
        lda #1
        sta $d01a
        lda #<irq
        sta $0314
        lda #>irq
        sta $0315
        lda #$80
        sta $d012
        lda $d011
        and #$7f
        sta $d011
        cli
        rts`], `irq:    inc $d019
        jmp $ea31`);
    expect(P.name('r1')).toBe('setup_irq');
    expect(P.why('r1')).toBe(`it sets the IRQ vector $0314/$0315 to $${P.at('irq').toString(16).padStart(4, '0')} and enables the raster interrupt ($d01a)`);
    const N = program([`        lda #$7f
        sta $dd0d
        lda #<nmi
        sta $fffa
        lda #>nmi
        sta $fffb
        lda #$81
        sta $dd0d
        rts`], `nmi:    rti`);
    expect(N.name('r1')).toBe('setup_nmi');
    // the KERNAL's handler put back, the raster interrupt off
    const K = program([`        sei
        lda #$31
        sta $0314
        lda #$ea
        sta $0315
        lda #0
        sta $d01a
        cli
        rts`]);
    expect(K.name('r1')).toBe('restore_irq');
    expect(K.why('r1')).toBe("it sets the IRQ vector $0314/$0315 back to the KERNAL's handler at $ea31");
  });

  it('read_joystick', () => {
    const r = one(`        lda $dc00
        lsr
        bcs j1
        dec $c100
j1:     lsr
        bcs j2
        inc $c100
j2:     lsr
        bcs j3
        dec $c101
j3:     lsr
        bcs j4
        inc $c101
j4:     rts`);
    expect(r.name).toBe('read_joystick');
    expect(r.why).toBe('it reads joystick 2 ($dc00) and tests its direction bits');
    expect(one(`        lda $dc01
        and #1
        beq u
        and #2
        beq d
        rts
u:      dec $c100
        rts
d:      inc $c100
        rts`).name).toBe('read_joystick');
  });

  it('random: $d41b, voice 3 set to noise, a shift register', () => {
    expect(one(`        lda $d41b
        rts`).name).toBe('random');
    expect(one(`        lda #$ff
        sta $d40e
        sta $d40f
        lda #$80
        sta $d412
        rts`).name).toBe('init_random');
    const r = one(`        lda $fb
        asl
        bcc nx
        eor #$1d
nx:     sta $fb
        rts`);
    expect(r.name).toBe('random');
    expect(r.why).toBe('a shift register: it shifts $fb and EORs $1d in when a 1 falls out');
  });

  it('multiply and divide', () => {
    expect(one(`        lda #0
        ldx #8
ml:     lsr $fc
        bcc ms
        clc
        adc $fb
ms:     ror
        ror $fd
        dex
        bne ml
        sta $fe
        rts`).name).toBe('multiply');
    expect(one(`        lda #0
        ldx #8
dl:     asl $fb
        rol
        cmp $fc
        bcc ds
        sbc $fc
        inc $fb
ds:     dex
        bne dl
        sta $fd
        rts`).name).toBe('divide');
  });

  it('init_music and play_music around the player SID detection found; music_init and music_play in its bytes', () => {
    const hex = (v: number[]) => v.map(x => `$${x.toString(16).padStart(2, '0')}`).join(',');
    const FREQ = Array.from({ length: 96 }, (_, n) => Math.min(0xffff, Math.round(16.3516 * 2 ** (n / 12) * 16777216 / 985248)));
    // (music.test.ts's player, started and played from the program's IRQ through two small routines)
    const src = `.pc = $c000
start:  jsr minit
        sei
        lda #<irqh
        sta $0314
        lda #>irqh
        sta $0315
        cli
loop:   jmp loop
irqh:   jsr mplay
        jmp $ea31
minit:  lda #0
        jmp $1000
mplay:  jsr $1003
        rts
.pc = $1000
        jmp init
        jmp play
init:   sta song
        lda #$0f
        sta $d418
        rts
play:   ldx #0
voice:  ldy notes,x
        lda freqlo,y
        sta $d400,x
        lda freqhi,y
        sta $d401,x
        lda #$41
        sta $d404,x
        lda #$09
        sta $d405,x
        txa
        clc
        adc #7
        tax
        cpx #21
        bne voice
        rts
song:   .byte 0
notes:  .byte 12,0,0,0,0,0,0,24,0,0,0,0,0,0,36
freqlo: .byte ${hex(FREQ.map(f => f & 0xff))}
freqhi: .byte ${hex(FREQ.map(f => f >> 8))}
`;
    const r = assemble({ 'a.asm': src }, 'a.asm');
    expect(r.errors).toEqual([]);
    const files = [{ name: 'p.prg', load: 0x1000, bytes: r.mem.slice(0x1000, r.max + 1) }];
    const P = (musicAsSid: boolean): ProjectInput => ({ name: 'p', files, entryPoint: 0xc000, settings: { musicAsSid } });
    const A = analyze(P(true));
    expect(A.music.map(m => [m.start, m.init, m.play])).toEqual([[0x1000, 0x1000, 0x1003]]);
    const at = (n: string) => Number(r.symbols.get(n));
    expect(A.labels.get(at('minit'))).toMatchObject({ name: 'init_music', why: "it only calls the music's init at $1000 (the player at $1000)" });
    expect(A.labels.get(at('mplay'))?.name).toBe('play_music');
    // the export loads the player from its .sid: music.init and music.play
    const asm = (R: ReturnType<typeof render>) => R.files[Object.keys(R.files).find(f => f.endsWith('.asm'))!] as string;
    expect(asm(render(A, P(true)))).toContain('jsr music.play');
    // written as bytes: the player's routines have names of their own
    const B = analyze(P(false));
    expect(B.labels.get(0x1000)?.name).toBe('music_init');
    expect(B.labels.get(0x1003)?.name).toBe('music_play');
    const out = asm(render(B, P(false)));
    expect(out).toContain('jsr music_play');
    expect(out).toMatch(/^music_play:/m);
  });
});

describe('look-alikes keep their address names', () => {
  const plain = (body: string, data = '') => { const r = one(body, data); expect(r.name).toMatch(/^sub_[0-9a-f]{4}$/); expect(r.why).toBeUndefined(); };

  it('a fill inside a routine that does more (calls, another loop)', () => {
    plain(`        jsr $e544
        ldx #0
        lda #$20
cl:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne cl
        rts`);
    plain(`        ldx #0
        lda #$20
cl:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne cl
        ldx #0
cp:     lda $2000,x
        adc #1
        sta $2000,x
        inx
        bne cp
        rts`);
  });

  it('a loop storing its index or a sum is no fill; one changing each byte is no copy', () => {
    plain(`        ldx #0
cl:     txa
        sta $0400,x
        inx
        bne cl
        rts`);
    plain(`        ldx #0
        lda #0
cl:     sta $3000,x
        clc
        adc #3
        inx
        bne cl
        rts`);
    plain(`        ldx #0
cp:     lda $2000,x
        eor #$55
        sta $3000,x
        inx
        bne cp
        rts`);
  });

  it('a fill or copy into I/O registers, and a shift over itself, are not memory', () => {
    plain(`        lda #0
        ldx #7
fl:     sta $d000,x
        dex
        bpl fl
        rts`);
    plain(`        ldx #0
cp:     lda tab,x
        sta $d000,x
        inx
        cpx #$2f
        bne cp
        rts`, `tab:    .fill $2f, 0`);
    plain(`        ldx #0
sh:     lda $3001,x
        sta $3000,x
        inx
        cpx #$40
        bne sh
        rts`);
  });

  it('a raster wait that does more, and a keyboard scan, are not waits or joystick reads', () => {
    plain(`wt:     lda $d012
        cmp #$ff
        bne wt
        inc $d020
        rts`);
    plain(`        lda #$fe
        sta $dc00
        lda $dc01
        and #$10
        beq k1
        lsr
        bcs k1
        inc $c100
k1:     rts`);
    // one test of $dc01: space, not a joystick
    plain(`        lda $dc01
        cmp #$ef
        bne n
        inc $c100
n:      rts`);
    // waiting for the stick and the button to be let go, and for fire let go: no wait for a press
    plain(`wr:     lda $dc00
        and #$7f
        cmp #$7f
        bne wr
        rts`);
    plain(`wr:     lda $dc00
        and #$10
        beq wr
        rts`);
    // moving a sprite with what it reads: more than a read
    plain(`        lda $dc00
        lsr
        bcs j1
        dec $d001
j1:     lsr
        bcs j2
        inc $d001
j2:     rts`);
  });

  it('a CRC step, an add loop, a BCD conversion and a bit count are no random, multiply or divide', () => {
    // A is the byte it is called with: a checksum, not random numbers
    plain(`        eor $fb
        ldx #8
cr:     asl
        bcc cs
        eor #$07
cs:     dex
        bne cr
        sta $fb
        rts`);
    plain(`        clc
        ldx #0
ad:     lda $2000,x
        adc $2100,x
        sta $2200,x
        inx
        cpx #8
        bne ad
        rts`);
    plain(`        sed
        lda #0
        sta $fd
        ldx #8
bc:     asl $fb
        lda $fd
        adc $fd
        sta $fd
        dex
        bne bc
        cld
        rts`);
    plain(`        lda #0
        sta $fc
        ldx #8
bt:     lsr $fb
        bcc bs
        inc $fc
bs:     dex
        bne bt
        rts`);
  });

  it('noise XORed over bytes, or a pick from a table, is no random; a copy that does more is no copy', () => {
    plain(`        ldx #0
nx:     lda $d41b
        eor $3000,x
        sta $3000,x
        inx
        bne nx
        rts`);
    plain(`        lda $d41b
        and #$0f
        tax
        lda tab,x
        sta $c100
        rts`, `tab:    .fill 16, 0`);
    plain(`        lda #0
        sta $c100
        sta $c101
        sta $c102
        sta $c103
        ldx #0
cp:     lda $2000,x
        sta $3000,x
        inx
        bne cp
        rts`);
  });

  it('a fill or copy that also does another job in a loop of its own keeps its address name, or is only memory', () => {
    // the screen filled, then 8K cleared: more than the screen
    expect(one(`        ldx #0
fs:     sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne fs
        lda #<$2000
        sta $fb
        lda #>$2000
        sta $fc
        ldx #$20
        ldy #0
        tya
fb:     sta ($fb),y
        iny
        bne fb
        inc $fc
        dex
        bne fb
        rts`).name).toBe('fill_mem');
    // a row copied, then the rest cleared
    plain(`        ldx #0
cp:     lda $2000,x
        sta $3000,x
        inx
        cpx #$28
        bne cp
        ldx #$57
        lda #0
cl:     sta $3028,x
        dex
        bpl cl
        rts`);
    // bytes moved down by one through the pointer they are read through: a shift
    plain(`        ldy #0
sh:     iny
        lda ($fb),y
        dey
        sta ($fb),y
        iny
        cpy #$0f
        bne sh
        rts`);
    // through a pointer set to the VIC's page
    plain(`        lda #$d0
        sta $ff
        lda #0
        sta $fe
        ldy #0
cp:     lda ($fc),y
        sta ($fe),y
        iny
        cpy #$2f
        bne cp
        rts`);
  });

  it('a charset that one $d018 value would put a screen over is no screen: a character rotated is no scroll', () => {
    // bank 0 with the characters at $2000, then bank 1 with the screen at $6000 (in bank 0, $80 would put it at $2000)
    const src = `.pc = $c000
start:  lda #$03
        sta $dd00
        lda #$18
        sta $d018
        lda #$02
        sta $dd00
        lda #$80
        sta $d018
        jsr rot
        rts
rot:    lda $2300
        sta $2308
        ldx #0
rl:     lda $2301,x
        sta $2300,x
        inx
        cpx #8
        bne rl
        rts`;
    const r = assemble({ 'a.asm': src }, 'a.asm');
    expect(r.errors).toEqual([]);
    const chars = Uint8Array.from({ length: 0x800 }, (_, i) => (i * 37 + (i >> 3)) & 0xff);
    const A = analyze({ name: 'p', files: [{ name: 'p.prg', load: 0xc000, bytes: r.mem.slice(0xc000, r.max + 1) }, { name: 'c.prg', load: 0x2000, bytes: chars }], entryPoint: 0xc000 });
    expect([...A.vic.banks].sort()).toEqual([0, 1]);
    expect(A.labels.get(Number(r.symbols.get('rot')))?.name).toMatch(/^sub_[0-9a-f]{4}$/);
  });

  it('a vector set with no interrupt switched off or on (the next handler of a chain), and an NMI vector to an RTI', () => {
    plain(`        lda #<next
        sta $0314
        lda #>next
        sta $0315
        rts`, `next:   inc $d019
        jmp $ea31`);
    // RESTORE quieted: SEI does not hold NMIs off
    plain(`        sei
        lda #<nmi
        sta $0318
        lda #>nmi
        sta $0319
        cli
        rts`, `nmi:    rti`);
  });
});

describe('names in the program', () => {
  const clear = `        ldx #0
        lda #$20
cl@:    sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        inx
        bne cl@
        rts`;
  const two = () => program([clear.replace(/cl@/g, 'c1'), clear.replace(/cl@/g, 'c2')]);

  it('a name two routines get has the address after it', () => {
    const P = two();
    expect(P.name('r1')).toBe(`clear_screen_${P.at('r1').toString(16)}`);
    expect(P.name('r2')).toBe(`clear_screen_${P.at('r2').toString(16)}`);
  });

  it('the listing and the export call it by its name; the user\'s name wins, also taken for another routine', () => {
    const P = program([clear.replace(/cl@/g, 'c1')]);
    let R = render(P.A, P.p);
    const asm = () => R.files[Object.keys(R.files).find(f => f.endsWith('.asm'))!] as string;
    expect(asm()).toContain('jsr clear_screen');
    expect(asm()).toContain('clear_screen:');
    expect(R.labels.get(P.at('r1'))).toMatchObject({ name: 'clear_screen', why: expect.stringContaining('screen'), plain: `sub_${P.at('r1').toString(16)}` });
    // named by the user
    R = render(P.A, { ...P.p, labels: { [P.at('r1')]: 'cls' } });
    expect(asm()).toContain('jsr cls');
    // the name given to another address: the routine has its address name again
    R = render(P.A, { ...P.p, labels: { [P.at('start')]: 'clear_screen' } });
    expect(R.labels.get(P.at('r1'))?.name).toBe(`sub_${P.at('r1').toString(16)}`);
    expect(asm()).toContain(`jsr sub_${P.at('r1').toString(16)}`);
  });

  it('the code block\'s reason stays; off in the settings, no names', () => {
    const P = program([clear.replace(/cl@/g, 'c1')], '', { nameRoutines: false });
    expect(P.name('r1')).toBe(`sub_${P.at('r1').toString(16)}`);
  });
});

