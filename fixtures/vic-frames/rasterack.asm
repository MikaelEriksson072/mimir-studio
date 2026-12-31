// The raster interrupt and the instruction that acknowledges it: a read or a write of $D019, $D01A or $D012 begun in
// each cycle round the start of a raster line. Results at $4000-$4b3f, $4f00 = 1 when done.
//  Two lines (100; 0, whose compare is a cycle later), nine instructions, twenty cycles, eight bytes each: A after it, how
//  many interrupts came, timer A of CIA 2's low byte in the first (started in a fixed cycle), the low byte of the
//  address it returns to, $d019 in it, $d019 a while after, and two that are not used.
//  The instructions, with the line compared before each (T the line, O another):
//   0 lda $d019 (T)     1 sta $d019, $ff (T)     2 asl $d019 (T)       3 sta $d01a, 0 (T)      4 sta $d012, O (T)
//   5 sta $d012, T (O)  6 sta $d012, the line before (O)               7 lda $d012 (O)         8 asl $d01a (T)
// The light pen's latch (PB4 driven low) tells the cycle a line is found in and a slide takes the difference away, so
// that no raster interrupt is needed to get there. DEN is off and there are no sprites: the CPU has every cycle.
BasicUpstart2(start)
.const PHASES = 20
.const KINDS = 9
.const O = 110
.const test = $02
.const out = $04
.const phase = $06
.const vec = $0a
.const val = $0c
.const cmpl = $0d
.const dx = $0e
.const dy = $0f
.const row = $10
.const saveA = $16
.const saveX = $17
.var lines = List().add(100, 0)
.var loops = List().add($cf, 14, $e8, 9)

start:  sei
        lda #$35
        sta $01
        lda #$7f
        sta $dc0d
        sta $dd0d
        lda $dc0d
        lda $dd0d
        lda #0
        sta $d011
        sta $d015
        sta $d01a
        sta $dd0e
        sta $dc0e
        sta $dc0f
        sta $dc01
        sta $dc03
        sta $4f00
        sta test
        sta phase
        sta out
        lda #$40
        sta out + 1
        lda #<irq
        sta $fffe
        lda #>irq
        sta $ffff
        lda #<nmi
        sta $fffa
        lda #>nmi
        sta $fffb
        ldx #3
!:      lda $d012
        bne !-
!wait:  lda $d012
        beq !wait-
        dex
        bne !-

next:   ldx test
        lda tlo,x
        sta vec
        lda thi,x
        sta vec + 1
        lda tval,x
        sta val
        lda tcmp,x
        sta cmpl
        lda tdx,x
        sta dx
        lda tdy,x
        sta dy
        lda phase
        sta at + 1
        lda #0
        sta row + 1
        sta row + 2
        sta row + 3
        sta row + 4
        lda #$80
!:      cmp $d012
        bne !-
        nop
        nop
        nop
        nop
        nop
        lda #$10
        sta $dc03
        nop
        nop
        lda $d013
        ldx #0
        stx $dc03
        lsr
        lsr
        and #$1f
        sta slid + 1
slid:   jmp slide

synced: lda #$ff
        sta $dd04
        sta $dd05
        lda #$11
        sta $dd0e
        lda cmpl
        sta $d012
        lda #$ff
        sta $d019
        lda #1
        sta $d01a
        ldx dx
        ldy dy
!:      dex
        bne !-
        dey
        bne !-
        lda val
        cli
at:     jmp phases

back:   sta row
        sei
        nop
        nop
        lda $d019
        sta row + 5
        lda #0
        sta $d01a
        lda #$ff
        sta $d019
        ldy #0
        ldx #0
!:      lda row,x
        sta (out),y
        iny
        inx
        cpx #6
        bne !-
        clc
        lda out
        adc #8
        sta out
        bcc !+
        inc out + 1
!:      inc phase
        lda phase
        cmp #PHASES
        bne !+
        lda #0
        sta phase
        inc test
        lda test
        cmp #KINDS * 2
        bne !+
        lda #1
        sta $4f00
        jmp *
!:      jmp next

irq:    sta saveA
        lda $dd04
        sta row + 2
        lda $d019
        sta row + 4
        stx saveX
        tsx
        lda $0102,x
        sta row + 3
        ldx saveX
        inc row + 1
        lda #0
        sta $d01a
        lda saveA
nmi:    rti

tlo:    .fill KINDS * 2, <[tests + $40 * mod(i, KINDS)]
thi:    .fill KINDS * 2, >[tests + $40 * mod(i, KINDS)]
tval:   .for (var l = 0; l < 2; l++) .byte 0, $ff, 0, 0, O, lines.get(l), <[lines.get(l) + 311], 0, 0
tcmp:   .for (var l = 0; l < 2; l++) .byte lines.get(l), lines.get(l), lines.get(l), lines.get(l), lines.get(l), O, O, O, lines.get(l)
tdx:    .fill KINDS * 2, loops.get(2 * floor(i / KINDS))
tdy:    .fill KINDS * 2, loops.get(2 * floor(i / KINDS) + 1)

        .align $100
slide:  .fill 40, $c9
        .byte $c5, $ea
        jmp synced
        .align $100
phases: .fill 24, $c9
        .byte $c5, $ea
        jmp (vec)

.macro test() {
        .fill 24, NOP
        jmp back
        .align $40
}
        .align $40
tests:  lda $d019
        test()
        sta $d019
        test()
        asl $d019
        test()
        sta $d01a
        test()
        sta $d012
        test()
        sta $d012
        test()
        sta $d012
        test()
        lda $d012
        test()
        asl $d01a
        test()
