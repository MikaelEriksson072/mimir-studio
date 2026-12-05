BasicUpstart2(start)
start:
        sei
        ldx #0
fill:   txa
        sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        and #15
        sta $d800,x
        sta $d900,x
        sta $da00,x
        sta $dae8,x
        inx
        bne fill
        // two sprite shapes, $3000 (pointer $c0) and $3040 ($c1), and a bitmap's worth of bytes at $2000
        ldx #62
shape:  txa
        asl
        asl
        adc #$35
        ora #$81
        sta $3000,x
        txa
        eor #$a5
        ora #$18
        sta $3040,x
        dex
        bpl shape
        ldx #0
bits:   txa
        eor #$3c
        sta $2000,x
        sta $2100,x
        sta $2200,x
        sta $2300,x
        inx
        bne bits
        lda #14
        sta $d020
        lda #6
        sta $d021
        lda #$1b
        sta $d011
        lda #$14
        sta $d018
        lda #$08
        sta $d016
        ldx #16
xs:     lda sprx,x
        sta $d000,x
        dex
        bpl xs
        ldx #7
cols:   lda sprc,x
        sta $d027,x
        dex
        bpl cols
        lda #%00110000         // sprites 4 and 5 multicolour
        sta $d01c
        lda #11
        sta $d025
        lda #12
        sta $d026
        lda #%00000110         // sprites 1 and 2 twice as wide
        sta $d01d
        lda #%01000001         // sprites 0 and 6 behind the characters
        sta $d01b
        lda #0
        sta $d017
        lda #$ff
        sta $d015
        jsr stable_init
        jmp *

sprx:   .byte 40, 0, 76, 0, 112, 0, 148, 0, 184, 0, 220, 0, 0, 0, 36, 0, %11000000
sprc:   .byte 1, 2, 3, 4, 5, 7, 8, 10
tab11:  .byte $3b, $5b, $7b, $3b, $5b, $1b, $3b, $1b, $5b, $7b, $3b, $1b
tab16:  .byte $08, $08, $08, $18, $18, $18, $08, $0c, $08, $18, $1b, $00

// all eight sprites at Y = A, their pointers Y, Y ^ 1, Y, ...
place:  ldx #14
pl1:    sta $d001,x
        dex
        dex
        bpl pl1
        ldx #7
pl2:    tya
        sta $07f8,x
        eor #$01
        tay
        dex
        bpl pl2
        rts

// wait for raster line A
line:   cmp $d012
        bne line
        rts

// the interrupt of the raster line written while the beam is on it: the border red from where it is taken
mid:    lda #2
        sta $d020
        asl $d019
        jmp $ea81

// Stable raster IRQ (Mimir's template): code that starts on the same cycle of a raster line every frame. The first
// interrupt, two lines before STABLE_LINE, sets the second for STABLE_LINE and waits for it with NOPs, so that it comes
// with a cycle of jitter at most; the second waits to its line's end and takes that cycle out by reading $d012 twice as
// the line changes: stable_code starts on the same cycle of line STABLE_LINE + 1 every frame. Call stable_init once;
// your code goes in stable_code. STABLE_LINE - 2 to STABLE_LINE + 1 must not be badlines (with YSCROLL 3: no line
// whose low three bits are 3, from $30 to $f7), and no sprite may be on them.

.const STABLE_LINE = $0031     // the second interrupt's line (2-255): the stable code's is the next

stable_init:
        sei
        lda #$7f
        sta $dc0d              // CIA 1's timer IRQ off
        lda $dc0d              // (and the one waiting, if any)
        lda #<stable_irq1
        sta $0314              // the KERNAL's IRQ vector
        lda #>stable_irq1
        sta $0315
        lda #<(STABLE_LINE - 2)
        sta $d012              // the raster line, its low byte
        lda $d011
        and #$7f
        ora #$00             // and its bit 8
        sta $d011
        lda #$01
        sta $d01a              // the raster IRQ on
        asl $d019              // (one flagged already acknowledged)
        cli
        rts

// the first interrupt: the second on STABLE_LINE, waited for with NOPs (2 cycles each: it comes in one of them)
stable_irq1:
        lda #<stable_irq2
        sta $0314
        lda #>stable_irq2
        sta $0315
        lda #<STABLE_LINE
        sta $d012
        asl $d019
        tsx                    // the stack as it is now (the KERNAL's TSX in the second interrupt takes X)
        stx stable_irq2 + 1    // kept in stable_irq2's ldx: there the second interrupt's bytes are dropped
        cli
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop

// the second interrupt: a cycle of jitter at most; wait to the line's end and take it out (the waits measured in
// Mimir's C64: the second read of $d012 is on the line's last cycle when the interrupt came early, on the next
// line's first when late)
stable_irq2:
        ldx #$00               // (the stack pointer stable_irq1 kept, written here)
        txs                    // the second interrupt's bytes dropped: its rti is the first one's
        bit $00                // 13 cycles to the line's end
        bit $00
        bit $00
        nop
        nop
        lda $d012
        cmp $d012              // the line changed between the two reads: no cycle more
        beq stable_go          // the same: one cycle more
stable_go:
        jsr stable_code        // the same cycle every frame
        lda #<stable_irq1      // the first interrupt again for the next frame
        sta $0314
        lda #>stable_irq1
        sta $0315
        lda #<(STABLE_LINE - 2)
        sta $d012
        asl $d019
        jmp $ea31              // the KERNAL's keyboard scan and clock, and back from the first interrupt


// From cycle 9 of line 50, the same every frame. The sprites take their cycles from here on, and the VIC's cycles
// are what places every write below.
stable_code:
        // the eight sprites at Y 60, sprite 3 twice as tall
        lda #%00001000
        sta $d017
        lda #60
        ldy #$c0
        jsr place
        // and again in the same frame from Y 112 with the other shapes (a multiplexer), all twice as tall
        lda #108
        jsr line
        lda #$ff
        sta $d017
        lda #112
        ldy #$c1
        jsr place
        // stretched: on each of 30 lines Y expansion off and on again after cycle 15, so that the flip-flop is set
        // when the VIC turns it in cycle 55 and the sprites' rows do not go on
        lda #116
        jsr line
        ldx #30
st:     lda $d012
st1:    cmp $d012
        beq st1
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$00
        sta $d017
        lda #$ff
        sta $d017
        dex
        bne st
        // the graphics mode changed in the middle of the lines, eight cycles later on each: $d011, then $d016, and back
        lda #196
        jsr line
        ldx #0
md:     lda tab11,x
        sta $d011
        nop
        nop
        nop
        nop
        lda tab16,x
        sta $d016
        nop
        nop
        nop
        nop
        nop
        lda #$1b
        sta $d011
        lda #$08
        sta $d016
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        inx
        cpx #12
        bne md
        // the raster interrupt's line written while the beam is on it: the interrupt comes at once
        lda #222
        jsr line
        lda #<mid
        sta $0314
        lda #>mid
        sta $0315
        lda $d012
        sta $d012
        cli
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        sei
        lda #232
        jsr line
        lda #14
        sta $d020
        rts
