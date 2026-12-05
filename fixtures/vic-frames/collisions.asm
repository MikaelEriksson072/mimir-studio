// Sprite collisions, cycle by cycle. Results at $4000-$47ff, $4f00 = 1 when done.
//  C (static): $4600+n = $d01f, $4610+n = $d01e, $4620+n = $d019 of n: 0 top border, 1 bottom border, 2 right border,
//     3 38 columns' right column, 4 left border, 5 over the top edge, 6 DEN off, 7 two sprites above the picture (line 5)
//  A (200 frames f = j*25 + k): two sprites of one pixel at X = 216 + j on one line; $d01f read in cycle c = c0 + k,
//     $d01e nine cycles later: $4000+f, $4100+f; both read again later: $4200+f, $4300+f; $d019: $4400+f
//  B (48 frames k): one sprite of one pixel at X = 120 + k/2, $d01a = 2: timer A's low byte in the collision's IRQ
//     $4500+k ($ee: none came), $d019 there $4580+k
BasicUpstart2(start)
.const N = 25
.const J = 8
.const P2 = 48
.const k = $02
.const j = $03
.const f = $04
.const phase = $05
.const jv = $fb
.const L0 = $85

start:
        sei
        ldx #0
        lda #$a0
!:      sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $0700,x
        inx
        bne !-
        ldx #63
        lda #0
!:      sta $3000,x            // sprite $c0: one pixel, row 0
        sta $3040,x            // sprite $c1: one pixel, row 1
        dex
        bpl !-
        ldx #62
        lda #$ff
!:      sta $3080,x            // sprite $c2: all set
        dex
        bpl !-
        lda #$80
        sta $3000
        sta $3043
        lda #$ff
        sta $3fff
        lda #0
        sta $d015
        sta $d010
        sta $d017
        sta $d01d
        sta $d01c
        sta $d01b
        sta k
        sta j
        sta f
        sta phase
        sta $4f00
        lda #$1b
        sta $d011
        lda #$c8
        sta $d016
        lda #$7f
        sta $dc0d
        lda $dc0d
        lda #0
        sta $d01a

        // C: static cases
        lda #$c2
        sta $07f8
        sta $07f9
        lda #1
        sta $d015
        ldx #0
        lda #100               // 0: the top border
        ldy #20
        jsr measure
        lda #100               // 1: the bottom border
        ldy #252
        jsr measure
        lda #1                 // 2: the right border (X = 350)
        sta $d010
        lda #94
        ldy #100
        jsr measure
        lda #$c0               // 3: 38 columns, the column the border covers (X = 336)
        sta $d016
        lda #80
        ldy #100
        jsr measure
        lda #$c8
        sta $d016
        lda #0                 // 4: the left border (X = 0)
        sta $d010
        lda #0
        ldy #100
        jsr measure
        lda #100               // 5: over the top edge
        ldy #45
        jsr measure
        lda #$0b               // 6: DEN off
        sta $d011
        lda #100
        ldy #100
        jsr measure
        lda #$1b
        sta $d011
        lda #3                 // 7: two sprites above the picture
        sta $d015
        lda #5
        sta $d003
        lda #100
        sta $d002
        ldy #5
        jsr measure
        lda #0
        sta $d015
        lda $d01e
        lda $d01f
        lda #$0f
        sta $d019

        lda #$c0
        sta $07f8
        sta $07f9
        jsr stable_init
        jmp *

// sprite 0 at X = A (low byte), Y; two frames on, the registers into the tables at X
measure:
        sta $d000
        sty $d001
        jsr waitframe
        lda $d01f
        lda $d01e
        lda #$0f
        sta $d019
        jsr waitframe
        jsr waitframe
        lda $d01f
        sta $4600,x
        lda $d01e
        sta $4610,x
        lda $d019
        sta $4620,x
        inx
        rts
waitframe:
        lda #$fa
!:      cmp $d012
        bne !-
!:      cmp $d012
        beq !-
        rts

.const STABLE_LINE = L0 - 1

stable_init:
        sei
        lda #<stable_irq1
        sta $0314
        lda #>stable_irq1
        sta $0315
        lda #<(STABLE_LINE - 2)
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
        lda #<STABLE_LINE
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
        lda #<(STABLE_LINE - 2)
        sta $d012
        lda #1
        sta $d01a
        asl $d019
        jmp $ea31

stable_code:
        lda phase
        beq testA
        cmp #1
        bne !+
        jmp testB
!:      rts

testA:
        lda #3                 // both sprites from this line on: shown on the next
        sta $d015
        lda #L0
        sta $d001
        sta $d003
        lda j
        clc
        adc #216
        sta $d000
        sta $d002
        lda $d01e
        lda $d01f
        ldx k
        lda lo,x
        sta jv
        lda hi,x
        sta jv+1
        ldy f
        jmp (jv)
slide:  .fill 40, $c9
        .byte $c5, $ea
        lda $d01f
        sta $4000,y
        lda $d01e
        sta $4100,y
        .fill 12, $ea
        lda $d01f
        sta $4200,y
        lda $d01e
        sta $4300,y
        lda $d019
        sta $4400,y
        lda #$0e
        sta $d019
        lda #0
        sta $d015
        inc f
        inc k
        lda k
        cmp #N
        bne !+
        lda #0
        sta k
        inc j
        lda j
        cmp #J
        bne !+
        lda #0
        sta k
        inc phase
        lda #$c1
        sta $07f8
!:      rts

testB:
        lda #1
        sta $d015
        lda #L0
        sta $d001
        lda k
        lsr
        clc
        adc #120
        sta $d000
        lda $d01e
        lda $d01f
        lda #<collirq
        sta $0314
        lda #>collirq
        sta $0315
        lda #$02
        sta $d01a
        lda #$0f
        sta $d019
        lda #$ff
        sta $dc04
        sta $dc05
        lda #$11
        sta $dc0e
        lda k
        and #1
        beq !+
!:      cli
        .fill 70, $ea
        sei
        lda #$ee
        ldx k
        sta $4500,x
        jmp fin
collirq:
        lda $dc04
        ldx k
        sta $4500,x
        lda $d019
        sta $4580,x
        pla
        pla
        pla
        pla
        pla
        pla
fin:    lda #0
        sta $d015
        lda $d01f
        lda #$0f
        sta $d019
        inc k
        lda k
        cmp #P2
        bne !+
        inc phase
        lda #1
        sta $4f00
!:      rts

        .align $100
lo:     .fill N, <(slide + 40 - i)
        .align $100
hi:     .fill N, >(slide + 40 - i)
