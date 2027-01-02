<p align="center"><img src="apps/desktop/build/icon.png" width="112" alt="The Mimir Studio logo: the rune ᛗ glowing over the rings of a well"></p>

# Mimir Studio

**Turn Commodore 64 programs back into source code you can read, change and rebuild.**

Mimir Studio is a desktop IDE for re-assembling C64 software. Open a program, a disk, a tape, a cartridge or a VICE
snapshot. Mimir traces the code, recognises graphics, music, tables and text, and names every hardware register and
KERNAL routine. Rename, comment and re-type what you like, then export a [Kick Assembler](http://theweb.dk/KickAssembler/)
or [64tass](https://sourceforge.net/projects/tass64/) project that assembles back to **exactly the same bytes**.

*Named after Mímir, who keeps the well of wisdom in Norse myth.*

The [user manual](docs/manual/README.md) explains every part of it, with pictures. In Mimir it is the **?** button in
the title bar, and it saves as one PDF.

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
- **A debugger in a whole C64** (`Ctrl+F5`), with its 1541 and datasette: breakpoints, watchpoints, snapshots, and a
  timeline of what was loaded when, where a click sets the whole machine back to that time. It all runs backwards
  too: Run back to the last breakpoint before, Back an instruction, Back over a routine and Back out to its call,
  the screen showing the run's pictures the last first. The C64's screen shows the raster beam, the sprites, each
  write to a VIC register where it landed, and all the VIC's registers as they were at the place you click.
  **C64 + drive** puts the 1541's code beside the listing, both live, with breakpoints and steps of the drive's own:
  a fast loader's two ends side by side.
- **A Cheats tab** that finds cheats as a freezer's trainer finder does: play the game in the whole C64, search its
  memory each time the lives or the score change (8 or 16 bits, binary or BCD), see the instructions that write the
  byte, and patch the one that takes a life or freeze the byte. Cheats are kept in the project, copied as POKEs or
  written into the files. For what is on the screen and not found in memory there is a **breakpoint on the
  picture**: click a square of the C64's screen, and the run stops when something draws there.
- **Write your own programs too.** An Assembler project is a folder of Kick Assembler or 64tass source in the same
  window, with Graphics, Memory, the library and Git: checks as you type, templates and macro libraries, sprites and
  charsets drawn in the source, the raster time and a profile of each run, tests of routines, and Run and Debug in
  Mimir's own C64. A new project can be a cartridge (Standard 8K and 16K, Magic Desk, EasyFlash, Ocean, C64GS): it starts
  as it is, and a tab puts code, levels, pictures and music in its banks.
- **SidTracker**, a SID tracker made for playing live, with projects of its own (songs, instruments and settings in one
  folder, in git if you like): an instrument is drawn, not typed into tables (waveform,
  envelope, steps, pulse width, filter, pitch and vibrato, each with handles to drag, also while the song plays). Notes
  are typed in rows or drawn in a piano roll, where the other voices are shaded behind and *Quantize* puts them on the
  beat, and the song's scenes are clips to start, mute and loop on stage, with the filter and the pitch under your
  hands. A set is recorded as it was heard, to save as a `.wav`, and as scenes of the song. One SID or two, samples
  through the volume register, a MIDI keyboard whose wheels, knobs and pads do what you set them to, with what you turn
  recorded into the song beside the notes, and `.sid` files written and read, also other people's.
- **Paint**, a drawing program for the C64's own pictures: bitmaps (hires, multicolour, interlace, FLI, AFLI and IFLI),
  characters and sprites, in layers, with sprites over the picture and out in the border. It has the tools of a modern
  paint program, each a key away or on a wheel under the pointer, with dithered gradients, mirrored strokes and
  selections that move and turn. When a cell has no room for another colour nothing you drew is lost: Paint marks it and
  has ways around it, such as sprites over the place. Pictures move, in frames on a timeline and with brushes that are
  animated themselves. Your computer's pictures are converted into it, a palette of your own can be sent to a C64
  Ultimate, and a picture leaves as its C64 file, as source, or as a program that shows it.
- **A screen editor** for the C64's text screen: draw and type 40 × 25 characters with the character set and the 16
  colours. In an Assembler project the screen is source (`.byte` rows under a label, written back as you apply);
  while debugging it is the machine's own screen, written as you draw, and the colours the program changes with the
  raster (`$D020`-`$D024`) are drawn line by line and changed in the code's own numbers.
- **The toolchain built in:** Build & Run (`F5`) in Mimir's own C64 or in VICE, an external debugger (`Shift+F5`),
  packing with [Brokkr](https://github.com/MikaelEriksson072/Brokkr), Mimir's own cruncher, or Exomizer, build
  templates, a terminal and a Git tab.
- **A file manager** (`Files`) with two panes: folders on the PC and on a C64 Ultimate (over FTP), and disk images,
  tapes and archives (`.d64`, `.d71`, `.d81`, `.g64`, `.tap`, `.t64`, `.lnx`) opened like folders. Copy and move
  files between them, make new disks and draw directory art. A picture clicked on, a PC's or a C64's, is shown small. Pack a program with Brokkr (`Alt+F5`) or unpack a
  packed one with Sindri (`Alt+F9`) where it lies, in a folder, on the device or inside a disk image; several
  programs marked can be packed into one file that loads them all, in the order you put them, and starts one, picked
  from a list, with a warning first when two of them overlap. The file's name can be typed in the dialog.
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

Nothing else is needed to open, analyse, verify, export and run; Exomizer and 64tass come with it. Build & Run in VICE
needs [VICE](https://vice-emu.sourceforge.io/), and a Kick Assembler project needs Java with KickAss.jar. Mimir finds them in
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
| `docs` | [the user manual](docs/manual/README.md), [the scripting guide](docs/scripting.md), [the specification](docs/spec.md) (in Swedish) and [the development notes](docs/DEVELOPMENT.md) |

`pnpm test` runs the tests, `pnpm typecheck` checks the types.

## Third-party tools

The installer includes two tools, unchanged, from `apps/desktop/vendor/`:

- **Exomizer 3.1.1** by Magnus Lind, free for **non-commercial, non-profit** use as long as its notice (`LICENSE.txt`)
  stays with it. Do not sell a build that includes it.
- **64tass 1.57** by Zsolt Kajtar, under the GPL-2.0 (its licences come along).

Mimir also has code of **Spindle 3.1** by Linus Åkesson, under the MIT licence (`apps/desktop/vendor/spindle`): the loader it
puts on the disks of an Assembler project that uses Spindle.

Kick Assembler, Java and VICE are not included.

## License

Mimir Studio is free software under the [GNU General Public License, version 3](LICENSE) (GPL-3.0-only), without any
warranty. The bundled tools keep their own licences.
