<p align="center"><img src="apps/desktop/build/icon.png" width="112" alt="The Mimir Studio logo: the rune ᛗ glowing over the rings of a well"></p>

# Mimir Studio

**Turn Commodore 64 programs back into source code you can read, change and rebuild.**

Mimir Studio is a desktop IDE for re-assembling C64 software. Open a program, a disk, a tape, a cartridge or a VICE
snapshot. Mimir traces the code, recognises graphics, music, tables and text, and names every hardware register and
KERNAL routine. Rename, comment and re-type what you like, then export a [Kick Assembler](http://theweb.dk/KickAssembler/)
or [64tass](https://sourceforge.net/projects/tass64/) project that assembles back to **exactly the same bytes**.

*Named after Mímir, who keeps the well of wisdom in Norse myth.*

![The listing of the built-in showcase: code with hardware names, bookmarks, the memory map and the inspector](docs/images/listing.png)

## Features

- **Byte-exact round trip.** The exported source is assembled again and compared byte for byte with the original
  (`F7`).
- **Opens it all:** `.prg`, `.d64` and `.g64` disks, `.tap` and `.t64` tapes, `.crt` cartridges (every bank) and VICE
  snapshots (`.vsf`).
- **An analysis that knows the C64.** It follows `$01` and the VIC bank along every code path, and finds interrupt
  handlers, raster IRQs, relocated code, timing code and routines you have named before. An analysis overview after
  each load shows what it found.
- **Recognises what demos and games are made of:** SID music and samples, charsets, sprites, bitmaps, screens, tables
  and text. Graphics are drawn as pictures right in the listing.
- **Loaders, packers and protections.** Disks for Spindle, Krill's loader, Bitfire, Sparkle, BoozeLoader and others,
  the big publishers' tape loaders, IFFL files and freezer backups are read, with their load scripts rebuilt. Packed
  programs unpack with one click in [Sindri](https://github.com/MikaelEriksson072/Sindri), Mimir's own unpacker: an
  emulated C64 with a disk drive and a datasette.
- **Edit anything, undo anything:** labels, comments, block types, splits and merges, relocation, patches (cycle
  counts kept if you like) and scripts that run in an emulated 6510 with a step debugger.
- **Extend it with scripts** in assembler, JavaScript or Python (3.15, built in): decrypt and unpack with the
  program's own routines, mark up blocks and structs, make disks, tapes and cartridges, drive Sindri, Brokkr, the
  export and the build, and share them as plain files in your library. A JavaScript or Python script can make
  windows of its own in Mimir (`gui`): tools with buttons, fields, lists, tables, a hex view and a canvas. The
  [scripting guide](docs/scripting.md) and
  the [API reference](docs/scripting-api.md) say it all, and are beside the code in the Scripts tab (`Shift+F1`), or
  saved as one PDF.
- **Graphics and Memory tabs** to browse all 64 KB, mark what you find and save it (PNG, Koala, raw, source), and a
  **library** for the SID tunes, sprites, charsets and pictures you collect.
- **A debugger in a whole C64** (`Ctrl+F5`), with its 1541 and datasette: a timeline shows what was loaded when, and a
  click in it sets the whole machine back to that time, the drive in the middle of a load too. Run back is Continue
  backwards: to the last breakpoint or watchpoint before where the run stands, the C64's screen showing the run's
  pictures the last first at the CPU speed picked, and Pause stopping it where the picture stands. Back goes an
  instruction back at a time, Back over and Back out go back over a routine and out to its call; scripts step back
  too (`back()`, `backOver()`, `backOut()`), in the app's debugger and in a whole C64 of their own. The Assembler's
  own debugger goes back the same way. **C64 + drive** puts the 1541's code beside the listing, its CPU where a real
  drive's is at the C64's cycle (registers, head, motor, the serial bus's lines and who pulls them), and while the
  program runs both sides are live, the loops they run lit: a fast loader's two ends side by side. Breakpoints go in
  the drive's code too: the whole C64 stops when the 1541's CPU gets to one, before its instruction runs. And the
  drive steps alone (`Ctrl+Alt+F8`): one instruction of the 1541's, the C64 following in time.
- **A Cheats tab** to find cheats in a game as a freezer's trainer finder does: play it in the whole C64 and search
  its memory each time the number on the screen changes (three lives, two, one) until the byte is left, see the
  instructions that write it, and write a recipe over the one that takes a life (`DEC` → `LDA`/`BIT`/`NOP`,
  `SBC #1` → `#0`), or freeze the byte. A number that goes above 255 (a score, money, a clock) is searched for as
  16 bits: pairs of bytes, the low byte first or the high one, in binary or BCD. The code is scanned on its own too, for counts that look like lives and for
  reads of the VIC's collision registers. Cheats are kept in the project, copied as POKEs, or written into the files
  as a patch. For what is seen on the screen and not found in memory there is a **breakpoint on the picture**: turn
  on Watch over the C64 screen and click a square of it (8 × 8 pixels, a character), and the run stops after the
  instruction that writes a byte the picture there is drawn from (the screen's byte, its colour, the character's
  picture, the bitmap), or as the frame ends in which a sprite or a register changed it. The squares are rows of the
  list of breakpoints.
- **The toolchain built in:** Build & Run in VICE (`F5`) or a debugger (`Shift+F5`), packing with
  [Brokkr](https://github.com/MikaelEriksson072/Brokkr), Mimir's own cruncher, or Exomizer, build templates, a terminal
  and a Git tab.
- **A real C64 over the network:** a C64 Ultimate (1541 Ultimate-II+, Ultimate 64, Commodore 64 Ultimate) at its
  address: Build & Run on it (`Alt+F5`), a disk in its drive, its memory read, compared with the program and
  written while it runs, reset, pause and its menu button, text typed at READY, music in its own SID. An
  Ultimate 64 or Commodore 64 Ultimate shows its picture and plays its sound in a window beside the code (with
  a network cable in the device; over Wi-Fi alone the picture is drawn from the C64's memory, without sound).
  The PC's keys typed on that picture go to the real C64's keyboard, and the arrow keys to a joystick.

<table>
  <tr>
    <td width="33%"><a href="docs/images/overview.png"><img src="docs/images/overview.png" alt="The analysis overview of the showcase: program start, loaders, problems, blocks, code, graphics and music"></a></td>
    <td width="33%"><a href="docs/images/listing-graphics.png"><img src="docs/images/listing-graphics.png" alt="Sprites and a charset drawn as pictures in the listing, below the music block"></a></td>
    <td width="33%"><a href="docs/images/graphics.png"><img src="docs/images/graphics.png" alt="The Graphics tab drawing the showcase's multicolour bitmap logo"></a></td>
  </tr>
  <tr>
    <td align="center">Analysis overview</td>
    <td align="center">Graphics in the listing</td>
    <td align="center">Graphics tab</td>
  </tr>
</table>

## Download

Get Mimir Studio from [Releases](https://github.com/MikaelEriksson072/mimir-studio/releases) (Windows 10 or 11,
64-bit):

- **`Mimir-Studio-<version>-portable.exe`** runs without installing: download it and double-click.
- **`Mimir-Studio-<version>-setup.exe`** installs it, with shortcuts in the Start menu and on the desktop.

Nothing else is needed to open, analyse, verify and export; Exomizer and 64tass come with it. Build & Run also needs
[VICE](https://vice-emu.sourceforge.io/), and a Kick Assembler project needs Java with KickAss.jar. Mimir finds them in
the usual folders, and **Settings → Toolchain** changes them. The files are not code-signed, so Windows may say "Windows protected your PC":
click **More info → Run anyway**.

## Building from source

You need Windows 10 or 11, [Node.js](https://nodejs.org/) 22.12 or newer and [pnpm](https://pnpm.io/) 9
(`corepack enable pnpm`). Java with Kick Assembler, VICE and [Git](https://git-scm.com/) are optional; Mimir finds them
in the usual folders, and **Settings → Toolchain** changes them.

```bash
pnpm install
pnpm dev
```

`pnpm --filter @mimir/desktop package` builds the installer in `apps/desktop/release/<version>/`.

Not sure where to start? **Demo** in the Explorer loads a showcase with a guided tour (`F2`).

### Command line

The analysis also runs without the app:

```bash
pnpm mimir analyse game.prg
```

Other commands: `verify`, `export -o <folder>`, `unpack` (a PRG, disk or tape) and `measure <folder>`.

## Project layout

| Folder | What is in it |
|---|---|
| `packages/core` | the analysis, the assembler output and the verification |
| `packages/cli` | the command line |
| `packages/sindri` | Sindri, the unpacker ([its README](packages/sindri/README.md)) |
| `packages/brokkr` | Brokkr, the cruncher ([its README](packages/brokkr/README.md)) |
| `apps/desktop` | the Electron app (React) and its end-to-end tests |
| `docs` | [the specification](docs/spec.md) (in Swedish) and [the development notes](docs/DEVELOPMENT.md) |

`pnpm test` runs the tests, `pnpm typecheck` checks the types.

## Third-party tools

The installer includes two tools, unchanged, from `apps/desktop/vendor/`:

- **Exomizer 3.1.1** by Magnus Lind, free for **non-commercial, non-profit** use as long as its notice (`LICENSE.txt`)
  stays with it. Do not sell a build that includes it.
- **64tass 1.57** by Zsolt Kajtar, under the GPL-2.0 (its licences come along).

Kick Assembler, Java and VICE are not included.

## License

Mimir Studio is free software under the [GNU General Public License, version 3](LICENSE) (GPL-3.0-only), without any
warranty. The bundled tools keep their own licences.
