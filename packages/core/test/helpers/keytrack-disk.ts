/* A disk of the tests' own that looks for a key track (keytrack.test.ts, the e2e tests): its one program sends drive
 * code of its own to the 1541, which steps to track 41, reads with no SYNC and wants 256 bytes of $AC in a row, as the
 * protection of Hunter's Moon does. Nothing of that disk's code or data is in it: only what the check is (the head
 * read, the compare with $AC) and the byte pattern it reads. */
import { checkAsm, type AsmCheck } from '../../src/asm-project';
import { makeD64 } from '../../src/c64/d64';
import { makePrg } from '../../src/c64/prg';
import { toG64 } from './g64';

/** the byte the program keeps its drive code XORed with (the page it goes to in the drive) */
export const KEY_XOR = 0x05;
/** the track the drive code reads its key on */
export const KEY_TRACK = 41;

/** The drive's code: $0500 has the head step to the key's track with a job that runs buffer 3's code there, and back
 *  to the directory's; $0600 is that code. `result` ($05ff) is $c2 when the key was there. */
const DRIVE = `* = $0500
dstart:
  lda #${KEY_TRACK}
  sta $0c
  lda #0
  sta $0d
  sta result
  lda #$e0
  sta $03
w1:
  lda $03
  bmi w1
  lda #18
  sta $0c
  lda #<back
  sta jump+1
  lda #>back
  sta jump+2
  lda #$e0
  sta $03
w2:
  lda $03
  bmi w2
  rts
* = $05ff
result:
  .byte 0
* = $0600
jump:
  jmp check
check:
  lda #0
  sta count
  sta count+1
again:
  ldy #0
next:
  bvc next
  clv
  lda $1c01
  cmp #$ac
  bne miss
  iny
  bne next
  lda #$c2
  sta result
back:
  lda #$01
  jmp $f969
miss:
  inc count
  bne again
  inc count+1
  bne again
  beq back
count:
  .word 0
`;

const assembled = (source: string): AsmCheck => {
  const c = checkAsm({ 'main.asm': source }, 'main.asm', 'kickass');
  if (c.problems.length) throw new Error(c.problems.map(p => `line ${p.line}: ${p.msg}`).join('; '));
  return c;
};

/** the drive's two pages as the program keeps them: XORed with KEY_XOR */
export function keyDriveCode(): Uint8Array {
  const c = assembled(DRIVE);
  return Uint8Array.from({ length: 0x200 }, (_, i) => (c.check.written[0x500 + i] ? c.check.mem[0x500 + i] : 0) ^ KEY_XOR);
}

/** The C64's program: the drive code sent with M-W, started with M-E, the result read with M-R; KEY FOUND and a green
 *  border when the drive found its key, NO KEY and a red one when it did not, then `done: jmp done`. */
export function keyProgram(): string {
  const d = keyDriveCode(), lines: string[] = [];
  for (let i = 0; i < d.length; i += 16) lines.push('  .byte ' + [...d.subarray(i, i + 16)].map(b => `$${b.toString(16).padStart(2, '0')}`).join(','));
  return `BasicUpstart2(start)
.label src = $fb
.label dst = $fd
start:
  lda #<drive
  sta src
  lda #>drive
  sta src+1
  lda #$00
  sta dst
  lda #$05
  sta dst+1
chunk:
  jsr listen
  ldy #0
mwhead:
  lda mwcmd,y
  jsr $ffa8
  iny
  cpy #3
  bne mwhead
  lda dst
  jsr $ffa8
  lda dst+1
  jsr $ffa8
  lda #32
  jsr $ffa8
  ldy #0
body:
  lda (src),y
  eor #${KEY_XOR}
  jsr $ffa8
  iny
  cpy #32
  bne body
  jsr $ffae
  clc
  lda src
  adc #32
  sta src
  bcc s1
  inc src+1
s1:
  clc
  lda dst
  adc #32
  sta dst
  bcc s2
  inc dst+1
s2:
  lda dst+1
  cmp #$07
  bne chunk
  jsr listen
  ldy #0
mehead:
  lda mecmd,y
  jsr $ffa8
  iny
  cpy #5
  bne mehead
  jsr $ffae
  jsr listen
  ldy #0
mrhead:
  lda mrcmd,y
  jsr $ffa8
  iny
  cpy #6
  bne mrhead
  jsr $ffae
  lda #8
  jsr $ffb4
  lda #$6f
  jsr $ff96
  jsr $ffa5
  pha
  jsr $ffab
  pla
  cmp #$c2
  bne nokey
  lda #5
  sta $d020
  ldy #0
p1:
  lda found,y
  beq done
  jsr $ffd2
  iny
  bne p1
nokey:
  lda #2
  sta $d020
  ldy #0
p2:
  lda none,y
  beq done
  jsr $ffd2
  iny
  bne p2
done:
  jmp done
listen:
  lda #8
  jsr $ffb1
  lda #$6f
  jmp $ff93
mwcmd:
  .byte $4d, $2d, $57
mecmd:
  .byte $4d, $2d, $45, $00, $05
mrcmd:
  .byte $4d, $2d, $52, $ff, $05, $01
found:
  .byte $4b, $45, $59, $20, $46, $4f, $55, $4e, $44, 0
none:
  .byte $4e, $4f, $20, $4b, $45, $59, 0
drive:
${lines.join('\n')}
`;
}

/** the program assembled (for a run of it as it is), and as the disk's file */
export const keyCheck = (): AsmCheck => assembled(keyProgram());
export function keyPrg(): Uint8Array {
  const c = keyCheck();
  const a = 0x0801;
  let e = a;
  for (let i = a; i < 0x10000; i++) if (c.check.written[i]) e = i + 1;
  return makePrg(a, c.check.mem.slice(a, e));
}

/**
 * The disk as a bit copier of the time left it: the program in the directory, tracks 36-40 as all 1 bits (a track
 * with no SYNC that the copier took for a killer track) and 41-42 as nothing but zero bytes. `tracks`: other half
 * tracks to put in instead (82 = track 41).
 */
export function keyDisk(tracks: Record<number, Uint8Array | null> = {}): Uint8Array {
  const d64 = makeD64({ name: 'KEY TRACK', id: 'KT', files: [{ name: 'BOOT', data: keyPrg() }] });
  const halves: Record<number, Uint8Array> = {};
  for (let t = 36; t <= 40; t++) halves[t * 2] = new Uint8Array(7928).fill(0xff);
  for (const t of [41, 42]) halves[t * 2] = new Uint8Array(7142);
  for (const [h, t] of Object.entries(tracks)) { if (t) halves[+h] = t; else delete halves[+h]; }
  return toG64(d64, halves);
}
