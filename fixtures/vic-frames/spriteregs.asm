// The sprites' registers written in the middle of a line: from which of the line's pixels each write is seen. The
// picture is the same every frame. Every line has the same 44 cycles for the CPU, 10-53 (the eight sprites' fetches
// and the three cycles before them take the others), so the timed parts are straight-line code of 44 cycles a line, each
// write placed in its cycle. No bad lines: DEN is set after line $30. The light pen's latch (PB4 driven low) tells the
// cycle a line is found in, and a slide takes the difference away.
//  Lines 101-142: eight sprites of one pixel at X 56-63 (cycle 20) and, with their ninth bit, at X 312-319 (cycle 52)
//   101-120: $d010 $ff, written $00 in cycle 13 + the line and $ff again ten cycles later
//   121-140: the other way round
//  Lines 161-202: eight sprites of a pattern at X 80-271, the byte $3fff ($cc) behind them
//   161-174: $d01d on in cycle 18 + twice the line, off seven cycles later
//   175-188: $d01c the same
//   189-202: $d01b the same
//  Lines 221-241: sprite 0 at X 240, $d000 written 56 + the line in cycle 17 + the line, 240 again nine cycles later
BasicUpstart2(start)
.const PATTERN = $2000
.const ONE = $2040
.const CODE0 = 101
.var cur = 0
.macro pad(n) {
        .if (n < 0 || n == 1) .error "no room: " + n
        .if (mod(n, 2) == 1) { bit $ea }
        .fill floor((n - 3 * mod(n, 2)) / 2), NOP
}
// reg written from A (what 0) or X (1) in cycle c of the timed part's line l
.macro put(what, reg, l, c) {
        .eval cur = cur
        pad(l * 44 + c - 10 - 3 - cur)
        .if (what == 0) sta reg
        .if (what == 1) stx reg
        .eval cur = l * 44 + c - 10 + 1
}
.macro upto(l) {
        pad(l * 44 - cur)
        .eval cur = l * 44
}

start:  sei
        lda #$35
        sta $01
        lda #$7f
        sta $dc0d
        sta $dd0d
        lda $dc0d
        lda $dd0d
        lda #0
        sta $d01a
        sta $d020
        sta $dc01
        sta $dc03
        lda #6
        sta $d021
        lda #$cc
        sta $3fff
        ldx #62
!:      lda pattern,x
        sta PATTERN,x
        lda #0
        sta ONE,x
        dex
        bpl !-
        lda #$80
        .for (var i = 0; i < 21; i++) sta ONE + 3 * i
        ldx #7
!:      txa
        clc
        adc #1
        sta $d027,x
        dex
        bpl !-
        lda #7
        sta $d025
        lda #10
        sta $d026
        lda #$ff
        sta $d015
        lda #$c8
        sta $d016

frame:  // DEN off over line $30 of the next frame, on again before line 51
        lda #$0b
        sta $d011
!:      bit $d011
        bpl !-
!:      bit $d011
        bmi !-
        lda #49
!:      cmp $d012
        bne !-
        lda #$1b
        sta $d011
        // the first eight
        ldx #7
        ldy #14
!:      txa
        ora #56
        sta $d000,y
        lda #100
        sta $d001,y
        lda #ONE / 64
        sta $07f8,x
        dey
        dey
        dex
        bpl !-
        lda #$ff
        sta $d017
        sta $d010
        lda #0
        sta $d01b
        sta $d01c
        sta $d01d
        // the cycle the beam is in on line 80
        lda #80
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

        .align $100
slide:  .fill 40, $c9
        .byte $c5, $ea
        // to line 100, where the VIC stops the CPU in cycle 54, and on from cycle 10 of line 101
        ldy #3
!:      ldx #$4d
!:      dex
        bne !-
        dey
        bne !--
        lda #0
        ldx #$ff
        .fill 25, NOP
        bit $ea
timed1:
        .eval cur = 0
        .for (var i = 0; i < 20; i++) {
                put(0, $d010, i, 13 + i)
                put(1, $d010, i, 23 + i)
        }
        put(0, $d010, 19, 50)
        .for (var i = 0; i < 20; i++) {
                put(1, $d010, 20 + i, 13 + i)
                put(0, $d010, 20 + i, 23 + i)
        }
        upto(42)
        // (the sprites are off: 63 cycles a line) the second eight: five lines
        .for (var n = 0; n < 8; n++) {
                lda #<[80 + 24 * n]
                sta $d000 + 2 * n
                lda #160
                sta $d001 + 2 * n
                lda #PATTERN / 64
                sta $07f8 + n
        }
        lda #0
        sta $d010
        // to line 160 (12 lines and some)
        ldx #171
!:      dex
        bne !-
        ldx #$ff
        .fill 40, NOP
        .fill 23, NOP
timed2:
        .eval cur = 0
        .for (var g = 0; g < 3; g++) .for (var i = 0; i < 14; i++) {
                put(1, g == 0 ? $d01d : (g == 1 ? $d01c : $d01b), 14 * g + i, 18 + 2 * i)
                .if (25 + 2 * i <= 53) put(0, g == 0 ? $d01d : (g == 1 ? $d01c : $d01b), 14 * g + i, 25 + 2 * i)
        }
        upto(42)
        // sprite 0 alone moves, the others under the right border
        lda #240
        sta $d000
        .for (var n = 0; n < 8; n++) {
                .if (n > 0) { lda #100
                sta $d000 + 2 * n }
                lda #220
                sta $d001 + 2 * n
        }
        lda #$fe
        sta $d010
        lda #0
        sta $d017
        ldx #179
!:      dex
        bne !-
        ldx #240
        .fill 40, NOP
        .fill 24, NOP
timed3:
        .eval cur = 0
        .for (var i = 0; i < 21; i++) {
                .if (cur > i * 44 + 17 + i - 10 - 5) .error "late"
                pad(i * 44 + 17 + i - 10 - 5 - cur)
                lda #56 + i
                sta $d000
                .eval cur = i * 44 + 17 + i - 10 + 1
                put(1, $d000, i, 26 + i)
        }
        upto(21)
        jmp frame

pattern:
        .for (var i = 0; i < 21; i++) .byte %10110011, %01011110, %11100101
