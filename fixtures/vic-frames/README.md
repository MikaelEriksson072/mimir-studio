# VIC frames drawn cycle by cycle, against VICE

Three programs whose picture depends on what the VIC-II does in each cycle, with the screenshots VICE (x64sc 3.10,
`-default`) made of them. `packages/core/test/vicframe.test.ts` runs each PRG in Mimir's whole C64 (AsmC64, with VICE's
ROMs) and checks that Mimir's C64 screen (`vicFrame`) is the same, pixel for pixel.

The sources are Kick Assembler. Each one's timed part is straight-line code that starts in `stable_code` of the stable
raster IRQ template (`asm-templates.ts`), on cycle 9 of the line after `STABLE_LINE`. Every write is placed in the
cycle it was meant for, padded with `nop` and `bit $ea`. No bad line or sprite takes cycles there, except in `fli.asm`.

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

Made with:

```
java -jar KickAss.jar fld.asm -o fld.prg
x64sc -config vice.ini -default -console -sounddev dummy +confirmonexit -warp -limitcycles 8000000 -autostartprgmode 1 -autostart fld.prg -exitscreenshot fld.png
```

The screenshots are 384 × 272 PNGs. Their row is the raster line − 16 and their column is X + 8, which is Mimir's
`VIC_SCREEN`. Their colours are VICE's palette, so the test maps them to the C64's 16 colours.
