# VIC frames drawn cycle by cycle, against VICE

Five programs whose picture depends on what the VIC-II does in each cycle, with the screenshots VICE (x64sc 3.10,
`-default`) made of them, and three that keep what they read in memory, with that memory as VICE left it. `packages/core/test/vicframe.test.ts` runs each PRG in Mimir's whole C64 (AsmC64, with VICE's
ROMs) and checks that Mimir's C64 screen (`vicFrame`) is the same, pixel for pixel.

The sources are Kick Assembler. But for `spriteregs.asm` and `rasterack.asm`, each one's timed part is straight-line code that starts in `stable_code` of the stable
raster IRQ template (`asm-templates.ts`), on cycle 9 of the line after `STABLE_LINE`. Every write is placed in the
cycle it was meant for, padded with `nop` and `bit $ea`. No bad line or sprite takes cycles there, except in `fli.asm`
and `sprites.asm`, where the cycles the VIC takes are part of what is tested.

- `fld.asm`: covers lines 50-149.
  - No bad lines: each line's YSCROLL is the line + 2.
  - On every line `$d021` and `$d020` are written in a cycle that moves from line to line. This shows the light grey
    pixel VICE draws where a colour register is written.
  - After that come the rows, from where the next bad line falls (FLD).
  - The bottom border is opened (24 rows from line 249, 25 again from line 252). It stays open over the top of the next
    frame, with a sprite in it and the idle byte `$3fff` (`$55`) showing.
- `buffer.asm`: the line buffer kept, as a program that shows one screen row under charsets switched every eighth line
  does it.
  - There is a bad line only on line 51.
  - From line 55, YSCROLL 7 is written late on each line that is 7 mod 8, and YSCROLL 0 late on the line after it. So no
    line becomes a bad line before cycle 54, and the VIC shows row 0 under RC 0-7, line after line.
  - On those lines the charset is switched in the middle of the line and switched back. `$d021` is changed too.
- `fli.asm`: FLI in bitmap mode, from line 52.
  - Every line is a bad line. Its `$d011` is written in cycle 13, and the CPU waiting for the VIC's fetches keeps the
    loop on that cycle.
  - `$d018` points each line at one of eight screens in bank 1. The first three columns show the FLI bug.

- `sprites.asm`: the sprites, and what is written in the middle of a line.
  - All eight sprites at Y 60 (two twice as wide, two multicolour, two behind the characters, one twice as tall), and
    again from Y 112 with the other shape: a multiplexer. The pointers and the Y positions are written in the frame, so
    the picture is right only when the VIC reads them in its own cycles.
  - From line 117, `$d017` is cleared and set again on each of 30 lines, which holds the sprites' rows (stretched
    sprites). The loop waits for each line with `cmp $d012`, and the sprites' fetches take 19 cycles of every line from
    it: a CPU that waits a cycle more or less writes in other cycles.
  - From line 196, `$d011` (BMM, ECM, both) and then `$d016` (MCM, XSCROLL, 38 columns) are written and written back,
    eight cycles later on each line, across bad lines. This shows the cycle a graphics byte's mode is taken in and the
    pixels MCM goes on and off at.
  - On line 222 the raster interrupt's line is set to the line the beam is on. The interrupt comes at once and makes
    the border red from where it is taken.

- `spriteregs.asm`: the sprites' registers written in the middle of a line, to see from which of its pixels each counts.
  The program finds its cycle with the light pen's latch (PB4 driven low) and a slide. The eight sprites take their
  cycles on every line, which leaves 44 to the timed part.
  - Lines 101-140: eight sprites of one pixel, at X 56-63 and with their ninth bit at X 312-319. `$d010` is written and
    written back ten cycles later, a cycle later on each line.
  - Lines 161-202: a wide pattern with the byte `$3fff` (`$cc`) behind it. `$d01d`, `$d01c` and `$d01b` are turned on, and
    off seven cycles later, for 14 lines each.
  - Lines 221-241: `$d000` of a sprite at X 240 moved to where the beam is, and back nine cycles later.

- `rasterack.asm`: the raster interrupt and the instruction that acknowledges it as it comes. It makes no picture: the
  tables are at `$4000-$4b3f`, and `$4f00` is set when it is done (about 7 seconds); `rasterack.txt` is that memory as
  VICE left it (`m 4000 4b3f`).
  - For line 100 and line 0, nine instructions (LDA, STA and ASL on `$d019`, STA and ASL on `$d01a`, STA with three
    lines and LDA on `$d012`), each begun in twenty cycles in a row round the start of the line.
  - Eight bytes each: A after it, how many interrupts came, timer A in the first, the low byte of the address it returns
    to, `$d019` in it and `$d019` a while after; the last two are not used.
  - It finds its cycle as `spriteregs.asm` does, with DEN off and no sprites, so that no raster interrupt is needed there.

- `collisions.asm`: the sprites' collisions, which make no picture: the program keeps what it reads in tables at
  `$4000-$47ff` and sets `$4f00` when it is done. `collisions.txt` is that memory as VICE left it (`m 4000 47ff` over
  its remote monitor); the test compares the tables.
  - A, 200 frames: two sprites of one pixel at X 216-223 on a line of characters that are all foreground. `$d01f` is
    read in a cycle that moves from 29 to 53 of the line and `$d01e` nine cycles later (`$4000`, `$4100`), both again
    later (`$4200`, `$4300`: what came after the first read cleared them), then `$d019` (`$4400`). The pixel at X 216
    is in cycle 40: a read in cycle 41 sees it, one in cycle 40 clears it unseen.
  - B, 48 frames: `$d01a` is 2 and one sprite of one pixel is at X 120-143. The collision's IRQ comes in NOPs of either
    phase and reads timer A, started at a fixed cycle (`$4500`), and `$d019` (`$4580`).
  - C, once each (`$4600`, `$4610`, `$4620`: `$d01f`, `$d01e`, `$d019`): a sprite in the top, the bottom and the right
    border, in 38 columns over the column the border covers, in the left border, over the picture's top edge, with the
    screen off, and two sprites on each other above the picture. The idle byte `$3fff` is `$ff`.

- `openbus.asm`: the open bus, which makes no picture either: where nothing drives the data bus (`$de00-$dfff` with no
  cartridge, the top four bits of colour RAM) the CPU reads the byte the VIC read in the cycle's first half. The
  program keeps what it reads at `$4000-$41ff` and sets `$4f00` when it is done; `openbus.txt` is that memory as VICE
  left it (`m 4000 41ff`).
  - Eight phases of 63 frames: one read a frame, a cycle later each frame, from cycle 45 of the line after the stable
    raster's to cycle 44 of the next (`$4000` + phase × `$40`).
  - The phases: a line in the top border (the sprites' pointers, `$3fff`, the refresh at `$3f00` + its counter, the
    idle graphics byte), the same with ECM (`$39ff`), a line in display state in text (`$dfff`), ECM and bitmap, with
    sprites 1 and 4 taking the CPU's cycles, colour RAM at `$d9f0`, and the last row's last line with the bottom border.
  - `$0400-$07ff` and `$2000-$3eff` hold their low byte EOR their page, `$3f00-$3ffe` their low byte, `$3fff` is `$5a`,
    the sprites' pointers `$c0-$c7`, colour RAM 5.

Made with:

```
java -jar KickAss.jar fld.asm -o fld.prg
x64sc -config vice.ini -default -console -sounddev dummy +confirmonexit -warp -limitcycles 8000000 -autostartprgmode 1 -autostart fld.prg -exitscreenshot fld.png
```

`collisions.txt`, `openbus.txt` and `rasterack.txt` were made with VICE started the same way with `-remotemonitor` in place
of `-limitcycles` and `-exitscreenshot`, and `m 4000 47ff` (`m 4000 41ff`, `m 4000 4b3f`) sent to the monitor once the
program was done.

The screenshots are 384 × 272 PNGs. Their row is the raster line − 16 and their column is X + 8, which is Mimir's
`VIC_SCREEN`. Their colours are VICE's palette, so the test maps them to the C64's 16 colours.
