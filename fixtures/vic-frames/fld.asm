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
        lda #$c0
        sta $07f8
        lda #100
        sta $d000
        lda #$fc
        sta $d001
        lda #0
        sta $d010
        lda #1
        sta $d015
        lda #7
        sta $d027
        jsr stable_init
        jmp *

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


stable_code:
        lda #$1c
        sta $d011
        lda #$00
        sta $d021
        lda #$01
        sta $d020
        bit $ea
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        lda #$03
        sta $d021
        nop
        lda #$06
        sta $d020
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
        lda #$1e
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$06
        sta $d021
        bit $ea
        lda #$0b
        sta $d020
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$09
        sta $d021
        nop
        nop
        lda #$00
        sta $d020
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
        lda #$18
        sta $d011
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
        lda #$0c
        sta $d021
        bit $ea
        nop
        lda #$05
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$0f
        sta $d021
        nop
        nop
        nop
        lda #$0a
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$02
        sta $d021
        bit $ea
        nop
        nop
        lda #$0f
        sta $d020
        nop
        nop
        nop
        lda #$1b
        sta $d011
        bit $ea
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
        lda #$05
        sta $d021
        bit $ea
        nop
        nop
        lda #$04
        sta $d020
        bit $ea
        lda #$1c
        sta $d011
        nop
        nop
        lda #$08
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$09
        sta $d020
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        lda #$0b
        sta $d021
        bit $ea
        lda #$0e
        sta $d020
        bit $ea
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
        lda #$1e
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0e
        sta $d021
        nop
        lda #$03
        sta $d020
        bit $ea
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$01
        sta $d021
        bit $ea
        lda #$08
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$18
        sta $d011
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
        lda #$04
        sta $d021
        nop
        nop
        lda #$0d
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$07
        sta $d021
        bit $ea
        nop
        lda #$02
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$0a
        sta $d021
        nop
        nop
        nop
        lda #$07
        sta $d020
        bit $ea
        lda #$1b
        sta $d011
        bit $ea
        nop
        lda #$0d
        sta $d021
        bit $ea
        nop
        nop
        lda #$0c
        sta $d020
        bit $ea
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
        lda #$1c
        sta $d011
        nop
        nop
        nop
        nop
        nop
        lda #$00
        sta $d021
        nop
        nop
        nop
        nop
        lda #$01
        sta $d020
        bit $ea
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$03
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$06
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$06
        sta $d021
        bit $ea
        lda #$0b
        sta $d020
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
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$09
        sta $d021
        nop
        lda #$00
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$18
        sta $d011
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
        lda #$0c
        sta $d021
        bit $ea
        lda #$05
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$0f
        sta $d021
        nop
        nop
        lda #$0a
        sta $d020
        nop
        nop
        nop
        lda #$1a
        sta $d011
        nop
        nop
        lda #$02
        sta $d021
        bit $ea
        nop
        lda #$0f
        sta $d020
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
        lda #$1b
        sta $d011
        bit $ea
        nop
        nop
        nop
        lda #$05
        sta $d021
        nop
        nop
        nop
        lda #$04
        sta $d020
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
        lda #$1c
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$08
        sta $d021
        bit $ea
        nop
        nop
        lda #$09
        sta $d020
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0b
        sta $d021
        nop
        nop
        nop
        nop
        lda #$0e
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$0e
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$03
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$01
        sta $d021
        bit $ea
        lda #$08
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        lda #$18
        sta $d011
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
        lda #$04
        sta $d021
        nop
        lda #$0d
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
        lda #$07
        sta $d021
        bit $ea
        lda #$02
        sta $d020
        bit $ea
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
        lda #$1a
        sta $d011
        nop
        nop
        nop
        nop
        lda #$0a
        sta $d021
        nop
        nop
        lda #$07
        sta $d020
        bit $ea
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
        lda #$1b
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        lda #$0d
        sta $d021
        bit $ea
        nop
        lda #$0c
        sta $d020
        bit $ea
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
        lda #$1c
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$00
        sta $d021
        nop
        nop
        nop
        lda #$01
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1d
        sta $d011
        bit $ea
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
        lda #$03
        sta $d021
        bit $ea
        nop
        nop
        lda #$06
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$06
        sta $d021
        nop
        nop
        nop
        nop
        lda #$0b
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$09
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$00
        sta $d020
        bit $ea
        lda #$18
        sta $d011
        nop
        lda #$0c
        sta $d021
        bit $ea
        lda #$05
        sta $d020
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
        lda #$19
        sta $d011
        bit $ea
        nop
        nop
        lda #$0f
        sta $d021
        nop
        lda #$0a
        sta $d020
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
        lda #$1a
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$02
        sta $d021
        bit $ea
        lda #$0f
        sta $d020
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
        lda #$1b
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$05
        sta $d021
        nop
        nop
        lda #$04
        sta $d020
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
        lda #$1c
        sta $d011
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
        lda #$08
        sta $d021
        bit $ea
        nop
        lda #$09
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1d
        sta $d011
        bit $ea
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
        lda #$0b
        sta $d021
        nop
        nop
        nop
        lda #$0e
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$0e
        sta $d021
        bit $ea
        nop
        nop
        lda #$03
        sta $d020
        nop
        nop
        nop
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$01
        sta $d021
        bit $ea
        nop
        nop
        lda #$08
        sta $d020
        bit $ea
        lda #$18
        sta $d011
        nop
        nop
        lda #$04
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$0d
        sta $d020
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
        lda #$19
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        lda #$07
        sta $d021
        bit $ea
        lda #$02
        sta $d020
        bit $ea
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
        lda #$1a
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0a
        sta $d021
        nop
        lda #$07
        sta $d020
        bit $ea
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
        lda #$1b
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0d
        sta $d021
        bit $ea
        lda #$0c
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1c
        sta $d011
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
        lda #$00
        sta $d021
        nop
        nop
        lda #$01
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1d
        sta $d011
        bit $ea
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
        lda #$03
        sta $d021
        bit $ea
        nop
        lda #$06
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$06
        sta $d021
        nop
        nop
        nop
        lda #$0b
        sta $d020
        bit $ea
        lda #$1f
        sta $d011
        bit $ea
        nop
        lda #$09
        sta $d021
        bit $ea
        nop
        nop
        lda #$00
        sta $d020
        bit $ea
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
        lda #$18
        sta $d011
        nop
        nop
        nop
        nop
        nop
        lda #$0c
        sta $d021
        nop
        nop
        nop
        nop
        lda #$05
        sta $d020
        bit $ea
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
        lda #$19
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0f
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$0a
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$02
        sta $d021
        bit $ea
        lda #$0f
        sta $d020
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
        lda #$1b
        sta $d011
        bit $ea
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
        lda #$05
        sta $d021
        nop
        lda #$04
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1c
        sta $d011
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
        lda #$08
        sta $d021
        bit $ea
        lda #$09
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1d
        sta $d011
        bit $ea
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
        lda #$0b
        sta $d021
        nop
        nop
        lda #$0e
        sta $d020
        nop
        nop
        nop
        lda #$1e
        sta $d011
        nop
        nop
        lda #$0e
        sta $d021
        bit $ea
        nop
        lda #$03
        sta $d020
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        lda #$01
        sta $d021
        nop
        nop
        nop
        lda #$08
        sta $d020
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
        lda #$18
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$04
        sta $d021
        bit $ea
        nop
        nop
        lda #$0d
        sta $d020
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
        lda #$19
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$07
        sta $d021
        nop
        nop
        nop
        nop
        lda #$02
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$0a
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$07
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1b
        sta $d011
        bit $ea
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
        lda #$0d
        sta $d021
        bit $ea
        lda #$0c
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        lda #$1c
        sta $d011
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
        lda #$00
        sta $d021
        nop
        lda #$01
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1d
        sta $d011
        bit $ea
        lda #$03
        sta $d021
        bit $ea
        lda #$06
        sta $d020
        bit $ea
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
        lda #$1e
        sta $d011
        nop
        nop
        nop
        nop
        lda #$06
        sta $d021
        nop
        nop
        lda #$0b
        sta $d020
        bit $ea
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        lda #$09
        sta $d021
        bit $ea
        nop
        lda #$00
        sta $d020
        bit $ea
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
        lda #$18
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0c
        sta $d021
        nop
        nop
        nop
        lda #$05
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$0f
        sta $d021
        bit $ea
        nop
        nop
        lda #$0a
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$02
        sta $d021
        nop
        nop
        nop
        nop
        lda #$0f
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1b
        sta $d011
        bit $ea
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
        lda #$05
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$04
        sta $d020
        bit $ea
        lda #$1c
        sta $d011
        nop
        lda #$08
        sta $d021
        bit $ea
        lda #$09
        sta $d020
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        lda #$0b
        sta $d021
        nop
        lda #$0e
        sta $d020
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
        lda #$1e
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0e
        sta $d021
        bit $ea
        lda #$03
        sta $d020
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$01
        sta $d021
        nop
        nop
        lda #$08
        sta $d020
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
        lda #$18
        sta $d011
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
        lda #$04
        sta $d021
        bit $ea
        nop
        lda #$0d
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$07
        sta $d021
        nop
        nop
        nop
        lda #$02
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$0a
        sta $d021
        bit $ea
        nop
        nop
        lda #$07
        sta $d020
        nop
        nop
        nop
        lda #$1b
        sta $d011
        bit $ea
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
        lda #$0d
        sta $d021
        bit $ea
        nop
        nop
        lda #$0c
        sta $d020
        bit $ea
        lda #$1c
        sta $d011
        nop
        nop
        lda #$00
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$01
        sta $d020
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        lda #$03
        sta $d021
        bit $ea
        lda #$06
        sta $d020
        bit $ea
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
        lda #$1e
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$06
        sta $d021
        nop
        lda #$0b
        sta $d020
        bit $ea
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
        lda #$1f
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$09
        sta $d021
        bit $ea
        lda #$00
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$18
        sta $d011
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
        lda #$0c
        sta $d021
        nop
        nop
        lda #$05
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$0f
        sta $d021
        bit $ea
        nop
        lda #$0a
        sta $d020
        bit $ea
        nop
        nop
        nop
        lda #$1a
        sta $d011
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
        lda #$02
        sta $d021
        nop
        nop
        nop
        lda #$0f
        sta $d020
        bit $ea
        lda #$1b
        sta $d011
        bit $ea
        nop
        lda #$05
        sta $d021
        bit $ea
        nop
        nop
        lda #$04
        sta $d020
        bit $ea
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
        lda #$1c
        sta $d011
        nop
        nop
        nop
        nop
        nop
        lda #$08
        sta $d021
        nop
        nop
        nop
        nop
        lda #$09
        sta $d020
        bit $ea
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$0b
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$0e
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$0e
        sta $d021
        bit $ea
        lda #$03
        sta $d020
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
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$01
        sta $d021
        nop
        lda #$08
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$18
        sta $d011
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
        lda #$04
        sta $d021
        bit $ea
        lda #$0d
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$19
        sta $d011
        bit $ea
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
        lda #$07
        sta $d021
        nop
        nop
        lda #$02
        sta $d020
        nop
        nop
        nop
        lda #$1a
        sta $d011
        nop
        nop
        lda #$0a
        sta $d021
        bit $ea
        nop
        lda #$07
        sta $d020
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
        lda #$1b
        sta $d011
        bit $ea
        nop
        nop
        nop
        lda #$0d
        sta $d021
        nop
        nop
        nop
        lda #$0c
        sta $d020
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
        lda #$1c
        sta $d011
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$00
        sta $d021
        bit $ea
        nop
        nop
        lda #$01
        sta $d020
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
        lda #$1d
        sta $d011
        bit $ea
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$03
        sta $d021
        nop
        nop
        nop
        nop
        lda #$06
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1e
        sta $d011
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
        lda #$06
        sta $d021
        bit $ea
        nop
        nop
        nop
        lda #$0b
        sta $d020
        nop
        nop
        nop
        nop
        nop
        nop
        lda #$1f
        sta $d011
        bit $ea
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
        lda #$09
        sta $d021
        bit $ea
        lda #$00
        sta $d020
        bit $ea
        nop
        nop
        nop
        nop
        nop
        lda #$1b
        sta $d011
        bit $ea
        lda #$06
        sta $d021
        lda #$0e
        sta $d020
w1:     lda $d012
        cmp #$f9
        bne w1
        lda #$13
        sta $d011
w2:     lda $d012
        cmp #$fc
        bne w2
        lda #$1b
        sta $d011
        rts
* = $3000
        .fill 63, $ff
* = $3fff
        .byte $55
