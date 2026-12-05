/* A fast loader of a test's own, for the whole C64 with a 1541 (media-log.test.ts, time-travel.test.ts). */
/**
 * A fast loader of its own, a bit at a time: the drive code goes into the drive's $0500 with M-W (after I0) and
 * starts with M-E; it reads the file's sectors through the job queue from `track`/`sector` on and sends each sector's
 * 256 bytes, the lowest bit first, on DATA, a bit each time the C64 turns CLK over, after pulling DATA for "ready"; a
 * last turn of CLK after the 256th byte lets it go on. The C64 keeps the links, takes the load address from the first
 * two bytes of the file and stores the rest from there with STA (ptr),Y, the KERNAL left out. `head`: where it is
 * (at $c000, or after a BASIC line that starts it).
 */
export const fastLoader = (track: number, sector: number, head = '* = $c000') => `${head}
.label clk = $02
.label left = $03
.label linkT = $f7
.label linkS = $f8
.label cur = $f9
.label n = $fa
.label ptr = $fb
start:
  lda #15
  ldx #8
  ldy #15
  jsr $ffba
  lda #2
  ldx #<init
  ldy #>init
  jsr $ffbd
  jsr $ffc0
  lda #0
  sta n
mw:
  ldx #15
  jsr $ffc9
  ldy #0
mwhead:
  lda mwcmd,y
  jsr $ffd2
  iny
  cpy #3
  bne mwhead
  lda n
  jsr $ffd2
  lda #$05
  jsr $ffd2
  lda #32
  jsr $ffd2
  lda #32
  sta cur
mwbody:
  ldx n
  lda drive,x
  jsr $ffd2
  inc n
  dec cur
  bne mwbody
  jsr $ffcc
  lda n
  cmp #128
  bne mw
  ldx #15
  jsr $ffc9
  ldy #0
mehead:
  lda mecmd,y
  jsr $ffd2
  iny
  cpy #5
  bne mehead
  jsr $ffcc
  sei
  lda #$03
  sta clk
  sta $dd00
  lda #2
  sta left
sector:
whigh:
  lda $dd00
  bpl whigh
wlow:
  lda $dd00
  bmi wlow
  lda #0
  sta n
byte:
  ldx #8
bit:
  lda clk
  eor #$10
  sta clk
  sta $dd00
  ldy #12
wait:
  dey
  bne wait
  lda $dd00
  asl
  ror cur
  dex
  bne bit
  lda cur
  eor #$ff
  jsr put
  inc n
  bne byte
  lda clk
  eor #$10
  sta clk
  sta $dd00
  lda linkT
  bne sector
done:
  jmp done
put:
  ldx n
  bne notT
  sta linkT
  rts
notT:
  cpx #1
  bne data
  sta linkS
  rts
data:
  ldy linkT
  bne store
  cpx linkS
  beq store
  bcs skip
store:
  ldy left
  beq mem
  dec left
  cpy #2
  bne hiad
  sta ptr
  rts
hiad:
  sta ptr+1
  rts
mem:
  ldy #0
  sta (ptr),y
  inc ptr
  bne skip
  inc ptr+1
skip:
  rts
init:
  .byte $49, $30
mwcmd:
  .byte $4d, $2d, $57
mecmd:
  .byte $4d, $2d, $45, $00, $05
drive:
.pseudopc $0500 {
dstart:
  sei
  lda #0
  sta $1800
  lda #${track}
  sta $06
  lda #${sector}
  sta $07
dsector:
  lda #$80
  sta $00
  cli
dwait:
  lda $00
  bmi dwait
  sei
  lda $1800
  and #$04
  sta $70
  lda #$02
  sta $1800
  ldy #0
dbyte:
  lda $0300,y
  sta $71
  ldx #8
dbit:
  lda $1800
  and #$04
  cmp $70
  beq dbit
  sta $70
  lsr $71
  lda #0
  rol
  asl
  sta $1800
  dex
  bne dbit
  iny
  bne dbyte
dack:
  lda $1800
  and #$04
  cmp $70
  beq dack
  lda #0
  sta $1800
  lda $0300
  beq dend
  sta $06
  lda $0301
  sta $07
  jmp dsector
dend:
  jmp dend
}
  .fill 128 - (* - drive), 0
`;
