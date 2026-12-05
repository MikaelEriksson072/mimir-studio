// The open bus: what the CPU reads where nothing drives the data bus in its half of the cycle (the expansion port's
// I/O at $DE00-$DFFF with no cartridge, the top four bits of colour RAM) is the byte the VIC read in the first half of
// the same cycle. Results at $4000-$41ff, $4f00 = 1 when done.
//  Eight phases of 63 frames k: the read in cycle c0 + k from the stable raster on line M (= the phase's target + 1),
//  where c0 is cycle 45 of M: cycles 45-62 of M and 0-44 of M + 1. $4000 + phase * $40 + k.
//   0: M $19, the top border (idle: the sprites' pointers, $3fff, the refresh, the idle graphics byte $3fff), $de00
//   1: the same with ECM (the idle graphics byte $39ff), $de00
//   2: M $85, text in display state (the charset's bytes as the line buffer's codes and RC choose them), $dfff
//   3: the same with ECM (the code's low six bits), $de00
//   4: the same in bitmap mode, $de00
//   5: the same in text with sprites 1 and 4 at Y $85 (their fetches take cycles of the CPU's), $de00
//   6: the same in text, colour RAM at $d9f0 (5: the top four bits are the VIC's byte), $d9f0
//   7: M $fa, the last line of the last row and the bottom border (display state, then idle), $de00
// Memory: $0400-$07ff and $2000-$3eff the low byte of the address EOR its page, $3f00-$3ffe the low byte (the refresh
// reads $3f00 + its counter), $3fff $5a, the sprites' pointers $c0-$c7, colour RAM 5.
BasicUpstart2(start)
.const NP = 8
.const K = 63
.const k = $02
.const phase = $03
.const target = $04
.const jv = $fb
.const tab = $fd
.const fill = $05

start:
        sei
        lda #$7f
        sta $dc0d
        lda $dc0d
        lda #0
        sta $d01a
        sta $d015
        sta $d017
        sta $d01d
        sta $d01c
        sta $d01b
        sta $d010
        sta $4f00
        sta k
        sta phase
        // $0400-$07ff and $2000-$3eff: the low byte EOR the page
        ldx #$04
        jsr fillpages
        ldx #$20
        jsr fillpages
        ldx #0
!:      txa
        sta $3f00,x
        inx
        bne !-
        lda #$5a
        sta $3fff
        ldx #7
!:      txa
        ora #$c0
        sta $07f8,x
        dex
        bpl !-
        ldx #0
        lda #5
!:      sta $d800,x
        sta $d900,x
        sta $da00,x
        sta $db00,x
        inx
        bne !-
        // sprites 1 and 4 at Y $85 (shown in phase 5 only)
        lda #$85
        sta $d003
        sta $d009
        lda #100
        sta $d002
        lda #160
        sta $d008
        lda #$c8
        sta $d016
        lda #<$4000
        sta tab
        lda #>$4000
        sta tab+1
        jsr setup
        jsr stable_init
        jmp *

// pages X to X + $1f ($04-$07 and $20-$3e: stops before $3f or at $08): each byte its low byte EOR its page
fillpages:
        stx fill+1
        lda #0
        sta fill
!:      ldy #0
!:      tya
        eor fill+1
        sta (fill),y
        iny
        bne !-
        inc fill+1
        lda fill+1
        cmp #$08
        beq !+
        cmp #$3f
        bne !--
!:      rts

// the phase's registers, its target line and the address its read is of
setup:
        ldx phase
        cpx #NP
        bne !+
        lda #0
        sta $d015
        lda #$1b
        sta $d011
        lda #$15
        sta $d018
        lda #1
        sta $4f00
        rts
!:      lda ptarget,x
        sta target
        lda pd011,x
        sta $d011
        lda pd018,x
        sta $d018
        lda pd015,x
        sta $d015
        lda prdlo,x
        sta rd+1
        lda prdhi,x
        sta rd+2
        rts

ptarget: .byte $18, $18, $84, $84, $84, $84, $84, $f9
pd011:   .byte $1b, $5b, $1b, $5b, $3b, $1b, $1b, $1b
pd018:   .byte $18, $18, $18, $18, $18, $18, $18, $18
pd015:   .byte $00, $00, $00, $00, $00, $12, $00, $00
prdlo:   .byte $00, $00, $ff, $00, $00, $00, $f0, $00
prdhi:   .byte $de, $de, $df, $de, $de, $de, $d9, $de

stable_init:
        sei
        lda #<stable_irq1
        sta $0314
        lda #>stable_irq1
        sta $0315
        lda target
        sec
        sbc #2
        sta $d012
        lda $d011
        and #$7f
        sta $d011
        lda #$01
        sta $d01a
        asl $d019
        cli
        rts

stable_irq1:
        lda #<stable_irq2
        sta $0314
        lda #>stable_irq2
        sta $0315
        lda target
        sta $d012
        asl $d019
        tsx
        stx stable_irq2 + 1
        cli
        .fill 40, $ea

stable_irq2:
        ldx #$00
        txs
        bit $00
        bit $00
        bit $00
        nop
        nop
        lda $d012
        cmp $d012
        beq stable_go
stable_go:
        jsr stable_code
        lda #<stable_irq1
        sta $0314
        lda #>stable_irq1
        sta $0315
        lda target
        sec
        sbc #2
        sta $d012
        lda #1
        sta $d01a
        asl $d019
        jmp $ea31

// from cycle 9 of line M: the read in cycle 45 + k (k + 3 cycles of the slide)
stable_code:
        lda phase
        cmp #NP
        bne !+
        rts
!:      ldx k
        lda lo,x
        sta jv
        lda hi,x
        sta jv+1
        jmp (jv)
slide:  .fill K - 1, $c9
        .byte $c5, $ea
rd:     lda $de00
        ldy k
        sta (tab),y
        iny
        sty k
        cpy #K
        bne !+
        lda #0
        sta k
        lda tab
        clc
        adc #$40
        sta tab
        bcc next
        inc tab+1
next:   inc phase
        jsr setup
!:      rts

        .align $100
lo:     .fill K, <(slide + K - 1 - i)
        .align $100
hi:     .fill K, >(slide + K - 1 - i)
