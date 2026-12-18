# Export, verify and build

Everything Mimir learns about a program ends up as source code: a Kick Assembler or 64tass source that builds the
program again, byte for byte. This part is about what you do with that source. **Verify** checks that it really
builds the same bytes, **Build & Run** builds it and starts it (in Mimir's own C64, in VICE, in an external debugger
or on a real C64), and **Export** writes it to a folder with build scripts, so that you can go on with it in your own
editor and tools. It also covers build templates, the terminal, the **Git** tab, **Continue in the Assembler** and the
toolchain settings that say where your tools are.

You use this part whenever you want to see your changes run, hand the source to someone, or keep working on the
program outside Mimir.

## The round trip in short

Mimir's promise is the *round trip*: the source it writes assembles to exactly the bytes it was made from. Every label
you name, every comment, every block type you set changes the source, never the bytes. Three things check and use that
promise:

| What | Key | What it does |
|---|---|---|
| **Verify** | `F7` | Re-assembles the source and compares every byte with the program's files. |
| **Build & Run** | `F5` | Verifies, then starts the built program in Mimir's C64 or in VICE. |
| **Export** | `Ctrl+E` | Verifies, then writes the source, its build scripts and the files it needs to a folder. |

Build & Run and Export always verify first. If the round trip fails, nothing is started, and the export says that the
check failed.

## Build & Run and its menu

**Build & Run** is the large button at the right of the title bar. Beside it is an arrow, **Build, verify and export**,
which opens a menu with everything else that is done with the source.

<!-- shot: export-build-menu
setup: the showcase demo loaded; the arrow beside Build & Run in the title bar clicked
area: the open menu with Build & Run above it
callouts:
1. the Build & Run button
2. the arrow beside it (Build, verify and export)
3. Mimir's C64: build with KickAss.jar and run there, Debug in Mimir going on
4. VICE (x64sc): build with KickAss.jar and run there
5. C64 Ultimate: build with KickAss.jar and run on it
6. Verify the round-trip: re-assemble and compare byte by byte
7. Export the Kick Assembler project to a folder…
8. Open the export in … (Open a terminal in the project folder under it)
-->
![The Build & Run button in the title bar with its menu open under the arrow: Mimir's C64 is ticked](images/export-build-menu.png)

1. **Build & Run** — builds, verifies and starts the program where the menu's tick says (`F5`).
2. **The arrow** — opens the menu. Its tooltip says where Build & Run runs the program now.
3. **Mimir's C64** — runs the program in Mimir's own emulated C64. Clicking it runs the program there now and makes it
   Build & Run's choice from then on.
4. **VICE (x64sc)** — the same for VICE, the emulator.
5. **C64 Ultimate** — builds and runs the program on a real C64 on the network (`Alt+F5`). While no address is
   set, the item says that it asks for one first. See [C64 Ultimate](13-c64-ultimate.md).
6. **Verify the round-trip** — re-assembles and compares (`F7`).
7. **Export** — writes the project to a folder (`Ctrl+E`). With 64tass as the assembler it says *64tass project*.
8. **Open the export in …** opens the exported folder in your external editor, and **Open a terminal in the project
   folder** opens a terminal there.

The menu also has **C64 Ultimate…: its window**, which opens the [C64 Ultimate](13-c64-ultimate.md) window.

In an Assembler project the title bar has no Build & Run: the **Assembler** tab has its own **Run** with the same
choice. See [the Assembler](10-assembler.md).

### Where Build & Run runs the program

Build & Run runs the program in one of two places, and the menu's top part picks which:

- **Mimir's C64** (the choice when Mimir is first started). After the build, Mimir starts *Debug in Mimir* in the
  whole emulated C64, from the program's start, and lets it run on at once in the C64's own time. The C64 screen opens
  beside the listing, and the debugger's bar above the listing has **Pause**, **Step** and **Stop**. You can stop at
  any moment and look at the code, the memory and the registers. See [debugging in Mimir's C64](08-debugger.md).
- **VICE (x64sc)**. Mimir starts VICE with the built program, and with the labels in VICE's monitor.

The choice is remembered between starts and is the same for every project, also for the Assembler's **Run**. The
command palette's entry *Build with … & run in …, and F5 from now on* runs the program in the other place and switches
to it.

A Debug that is already going on is stopped when Build & Run starts in Mimir's C64, and the new run starts from the
beginning. Whether **Debug** itself runs in memory only or in the whole C64 is not changed: Build & Run always uses the
whole C64. The whole C64 needs VICE's ROMs (Settings → Toolchain → **VICE & music**); without them Mimir says so.

> **Tip:** The **Program start** card in the Explorer says how Build & Run starts the program: first in the place
> `F5` uses, then, under *Or, from the arrow's menu*, in the other.

### What Build & Run does

When you press `F5`:

1. Mimir waits until the analysis of your latest change is finished, so that it builds what the listing shows.
2. It verifies the round trip with its built-in assembler and, when the tool is set up, with the real Kick Assembler
   (`KickAss.jar`) or 64tass. See [Verify the round trip](#verify-the-round-trip).
3. If the project has scripts that run before Build & Run, they run on the built program, one after the other. What
   they change is in what runs; the project and its source stay as they were. See
   [the scripting guide](../scripting.md).
4. It starts the program in Mimir's C64 or VICE.

The **Build output** tab of the bottom panel opens and shows the log of every step, ending with a line that says what
was started and how (`> VICE started (pid 1234): … with labels from …`). A message at the bottom of the window says
the same in short.

If the verification fails, nothing is started: *Build failed verification; VICE was not started*. Look at the Build
output to see where the bytes differ.

### How the program is started

Build & Run starts the program the way it would start on a real C64:

| The project | Build & Run |
|---|---|
| A program with a BASIC line (`10 SYS2064`) | Loads it and types `RUN`. |
| A program with a **program start** you set (see [the listing](03-listing.md)) | Loads it and types `SYS` with the start address. |
| A program that Unpack started with another value in `$01` | Starts it with that `$01` (a game that runs under the BASIC ROM, for example). |
| A program that Unpack started with its own VIC-II and CIA settings | A small routine sets the I/O as it was, then jumps to the start. |
| A program that covers BASIC's work area or the screen | Puts it straight into memory and jumps to its start (in VICE from VICE's monitor), as `RUN` and `SYS` cannot. |
| The first program of the disk in drive 8, with no start set | Autostarts the disk: `LOAD"*",8,1`, so that the disk's own boot loads it. |
| A program from the tape in the datasette | Loads the tape with the built file in its place. |
| A cartridge | Rebuilds the cartridge image from the chips and starts it from the C64's reset. |
| A VICE snapshot | Restarts the snapshot as it was taken, with the built program in its RAM. |

Only the project's first file is started. When the start you set is in another file, Mimir says so and starts the
first file with `RUN`. If a program overwrites BASIC's work area and has no start, Mimir warns you to set one.

A disk in drive 8 goes along as a copy: the files of the project that came from it are written back into the copy as
they were built, so the disk's own loader finds the new versions. Your disk image is never changed. A tape in the
datasette goes along the same way; in VICE you press PLAY when the program asks.

### The keys of building and running

| Key | What it does |
|---|---|
| `F5` | Build & Run where the menu's tick says (Mimir's C64 or VICE). |
| `Shift+F5` | Build & Run in Retro Debugger or C64 Debugger. See [Build & Run in a debugger](#build--run-in-a-debugger). |
| `Alt+F5` | Build & Run on a C64 Ultimate. See [C64 Ultimate](13-c64-ultimate.md). |
| `F7` | Verify the round trip. |
| `Ctrl+E` | Export the project. |

The **Build output** tab also has a **Build & run** button, and the command palette has every one of these.

## Verify the round trip

Press `F7`, choose **Verify the round-trip** in the Build & Run menu, or click the round-trip item in the status bar.
Mimir assembles the source and compares the result with the program's files, byte by byte, including where each file
starts and ends.

Two assemblers check it:

- **The built-in assembler** always runs. It understands exactly what Mimir writes, so the check works without any
  tools installed.
- **The real assembler**, `KickAss.jar` (with Java) or `64tass`, runs too when its path is set in Settings →
  Toolchain → **Assemblers**. It builds in a temporary folder, or in the project's `build` folder.

When both agree with the original, a message says *Round-trip verified with KickAss.jar: output is byte-identical*, and
the status bar shows **✓ round-trip verified with KickAss.jar** (*with 64tass* for a 64tass project, and only
**✓ round-trip verified** when the real assembler is not set up). When something differs, the status bar shows
**✗ round-trip failed**. When you change the project after a check, the status bar goes back to *round-trip not
verified*.

<!-- shot: export-build-output
setup: the showcase demo loaded (the bottom panel made taller); F7, and the check waited for; the side panel and the inspector folded in; the Build output tab
area: the bottom panel and the status bar under it
callouts:
1. Verify round-trip
2. Build & run
3. the first command line, with its Copy command button
4. the chips built-in verifier: byte-identical and KickAss.jar: byte-identical
5. the build log
6. the status bar's item ✓ round-trip verified with KickAss.jar
-->
![The Build output tab after a verification of the showcase demo that both assemblers passed, with the status bar under it](images/export-build-output.png)

1. **Verify round-trip** — the same as `F7`.
2. **Build & run** — the same as `F5`.
3. **The command lines** — how the assembler and VICE are run. The copy button beside each puts it on the clipboard,
   to run it yourself.
4. **The results** — one chip per checker. When the real assembler is not set up, its chip says *not run (set its
   path in Settings → Toolchain)*.
5. **The log** — what each assembler said, the memory map of the build, and the result per file:
   `Round-trip OK: 22847 / 22847 bytes identical to mimir-showcase.prg`.
6. **The status bar** — the result of the last check. A click verifies again.

### When the round trip fails

The log lists the first differences, each as an address with the byte expected and the byte built
(`$0a10: expected $8d, got $4c`). Errors from the real assembler (`Error: … at line N`) become entries of the
**Problems** tab, and a click there goes to the line.

A failure almost always means that something in the source does not say what the bytes are. Typical causes are a label
you named with a word the assembler reserves, or a block whose type writes bytes in a way the assembler reads
differently. Undo the last change (`Ctrl+Z`) and verify again to find which change did it.

> **Note:** A block you **exclude from the build** and bytes you mark as **junk** are not compared: the log says how
> many bytes were left out (`12000 / 12000 bytes identical … (287 bytes left out of the build)`). See
> [the listing](03-listing.md).

A cartridge is checked twice: each chip's program, and then the whole `.crt` image rebuilt from them, against the
image you opened.

## Exporting the project

**Export** (`Ctrl+E`, or **Export the Kick Assembler project to a folder…** in the Build & Run menu) verifies the
round trip and then writes the project to a folder:

- In a project, the export goes to the project's `source` folder. The command palette also has **Export … project to
  another folder…**.
- Without a project, Mimir asks for a folder.

A message says where it went and how many files it wrote. When the check failed, the files are written all the same,
and the message says so.

### What the export writes

```
raster-demo/
├─ raster-demo.asm              the re-assembled source (one .asm per file of the project)
├─ include/c64-hardware.asm     names of the VIC-II, SID and CIA registers and the KERNAL routines
├─ music/music_1000.sid         music blocks as .sid files, loaded by the source
├─ gfx/charset_3000.bin         charsets and bitmaps as binary files, when the settings say so
├─ data/sine_09b5.bin           blocks you saved as binary files
├─ patches/<name>.asm           each patch as a source of its own
├─ build.bat, build.sh          build scripts: assemble, then start in VICE
├─ README.md                    what the folder holds and how to build it
├─ NOTES.html                   your bookmarks and comments with the code around them (or NOTES.txt)
├─ raster-demo.mimir.json       the project file: Mimir can open the project again from it
├─ original/raster-demo.prg     the files as they were loaded
└─ out/raster-demo.prg          the verified, re-assembled program
```

Some files are only there when they are needed: `music/` when the project has music blocks, `NOTES.html` when it has
bookmarks or comments of your own, `patches/` when it has patches. A cartridge project also gets the cartridge's own
source (`<name>.crt.asm`), which builds the `.crt` image after the chips, and `banks/` for the chips that are not
re-assembled.

`NOTES.html` is a page you open in a browser: your bookmarks with a table of contents, then your comments, each with
the lines of code around it in the same colours as the listing. It can be printed.

File names come from the program's file names: anything other than letters, digits, `_` and `-` becomes `_`, and a
name never starts with `-` (assemblers would read it as an option).

### What the source looks like

The source starts with a header that says what it was made from, then the hardware names, then each block with a
comment line over it:

```
// raster-demo.prg — re-assembled by Mimir Studio
// load $0801-$37ff (12287 bytes) · entry start · Kick Assembler 5.x

#import "include/c64-hardware.asm"

// ---- BASIC · $0801-$080c (12 bytes) ------------------------------
BasicUpstart2(start)                    // 10 SYS2064

// ---- Code · start · $0810-$0865 (86 bytes) -----------------------
.pc = $0810 "Code"
start:
        jsr CLRSCR                      // Clear screen and home cursor
```

The **Assembler output** page of Settings (`Ctrl+,`, under *Project*) says how it is written. These settings are kept
in the project:

| Setting | Choices |
|---|---|
| **Assembler** | Kick Assembler 5.x (KickAss.jar) or 64tass 1.57 (Turbo Assembler syntax). |
| **Hardware registers and KERNAL routines** | Names from `include/c64-hardware.asm`, names defined in the `.asm` file, or real addresses (`sta $d020`). |
| **Hex digits** | `$d020` or `$D020`. |
| **Bytes per .byte row** | 8, 16 or 4. |
| **Indent** | 8, 4 or 2 spaces. |
| **Comment column** | 40, 48 or 32. |
| **Comment hardware register accesses** | What the register or routine does, as an end-of-line comment. |
| **Add the original address to every line** | Each line's address as a comment. |
| **Bookmarks and comments in the export** | `NOTES.html`, `NOTES.txt` or no document. |
| **Use BasicUpstart2() when the BASIC stub matches it** | The BASIC line as Kick Assembler's macro (64tass: as one BASIC line). |
| **Export detected music as a .sid file** | Music loaded from a `.sid` file, or written as bytes. |
| **Export charsets and bitmaps as binary files** | Graphics in `gfx/` files, or written as bytes. |

The listing, the source tab, the export, Verify and Build & Run all follow the assembler you choose.

### Kick Assembler or 64tass

Mimir writes the same program for both assemblers; only the spelling of some lines differs:

| Kick Assembler | 64tass |
|---|---|
| `// comment` | `; comment` |
| `.pc = $0810 "Code"` | `* = $0810 ; Code` |
| `.label ptr = $fb` | `ptr = $fb` |
| `#import "include/c64-hardware.asm"` | `.include "include/c64-hardware.asm"` |
| `.import binary "gfx/…"` | `.binary "gfx/…"` |
| `.pseudopc $c000 { … }` | `.logical $c000` … `.here` |
| `lda.abs $0002` | `lda @w $0002` |

A 64tass source is written for 64tass run with `-a` and `-C`, and its header says so. The installed Mimir comes with
64tass 1.57, so nothing has to be installed for it. Patches and scripts keep the assembler they were written for.

### The source tab

The tab named after the main source (`raster-demo.asm`) shows the source as the export writes it, in a code editor.
The list at the top left switches between the files: the `.asm` files, the hardware include, `build.bat`, `build.sh`
and `README.md`.

The `.asm` files are read-only here: you change them through the listing (labels, comments, block types). Its toolbar
has **Find** (`Ctrl+F`), **Copy file** and **Export…**.

`build.bat` and `build.sh` can be edited. Your version is kept in the project, a moment after you stop typing, and the
export writes it; `Ctrl+Z` takes an edit back. The note in the toolbar says *Edited by you · kept in the project · the
export writes this version*. **Restore generated** throws your edits away, and the script follows the toolchain
settings again. Build & Run inside Mimir never uses these scripts: they are for building outside it.

### Opening the export in an editor

The **Editor** icon in the title bar (and **Open the export in …** in the Build & Run menu) opens the exported folder
in your external editor, with the first `.asm` file open. When the project has not been exported yet, it is exported
first. Mimir finds Sublime Text and Visual Studio Code by itself; another editor is set in Settings → Toolchain →
**Packers & editor**.

## Build templates

The generated `build.bat` and `build.sh` assemble the source and start the program in VICE. A **build template** is
your own version of the two scripts, with placeholders where the project's names and your tool paths go. One template
works for every project.

Open the template editor with **Templates…** in the source tab (when `build.bat` or `build.sh` is shown), or with
**Build templates** in the command palette.

<!-- shot: export-templates
setup: the showcase demo loaded; the command palette's "New build template from the original build.bat and build.sh"; Placeholders folded open
area: the Build templates dialog
callouts:
1. the heading Mimir's (Pack with Exomizer under it)
2. the heading Yours (the new template My build under it)
3. New template
4. the build.bat and build.sh switch
5. the Template and Filled in for … switch
6. a line of the editor with its placeholders marked ({source}, {out}, {kickArgs})
7. Placeholders, folded open
8. Use in this project
-->
![The Build templates dialog with the new template My build open in its editor, and the list of placeholders under it](images/export-templates.png)

1. **Mimir's** — the templates that come with Mimir. They cannot be edited; **Duplicate** makes a copy you can change.
2. **Yours** — your templates, kept by Mimir for every project. *in use* marks the one this project uses.
3. **New template** — a new template that starts as the original `build.bat` and `build.sh` for the project's
   assembler, named *My build* (then *My build 2* …).
4. **build.bat** / **build.sh** — which of the two scripts is shown.
5. **Template** shows the template with its placeholders; **Filled in for …** shows the script this project gets
   from it (read-only).
6. **The editor** — placeholders are marked, and pointing at one says what it becomes. Your text is saved as you type.
7. **Placeholders** — the list of them. A click writes one where the caret is.
8. **Use in this project** — this project's scripts are made from the template from now on.

The **Name** field at the top renames your template (`Enter` keeps the name; it must be unique). **Delete…** removes a
template from the library after asking; a project that uses it keeps its own copy.

### Placeholders

| Placeholder | Becomes |
|---|---|
| `{source}` | A line with it is written once for each source the build assembles, with the source's name without `.asm`. |
| `{name}` | The program: the first source, whose PRG VICE starts. |
| `{out}` | The output folder (Settings → Toolchain). |
| `{labels}` | The name of VICE's label file, without `.vs`. |
| `{start}` | What VICE starts: `-autostart` with the program, or `-cartcrt` with the cartridge. |
| `{cart}` | The cartridge image, `<name>.crt`. A line with it is left out when the project has no cartridge. |
| `{entry}` | Where Exomizer's self-extracting file starts the program: `sys`, `basic` or `0x<address>`. |
| `{java}`, `{kickass}`, `{tass}`, `{vice}`, `{exomizer}` | The tools as Settings → Toolchain has them. |
| `{kickArgs}`, `{tassArgs}`, `{viceArgs}` | The extra arguments in Settings. |

A placeholder with no value takes the space before it along, so no double spaces are left. A placeholder after a `$`
is the shell's (`${name}` stays as it is), and other words in braces are not placeholders. A line from the original
template looks like this:

```bat
"%JAVA%" -jar "%KICKASS%" {source}.asm -odir {out} {kickArgs} || exit /b 1
start "" "%VICE%" {viceArgs} -moncommands {out}\{labels}.vs {start}
```

### Pack with Exomizer

Mimir's own template **Pack with Exomizer** assembles the sources, packs `out\<name>.prg` with Exomizer into a
self-extracting `<name>-exo.prg`, and starts that in VICE. It follows the project's assembler. It is for a program, so
it cannot be chosen for a cartridge. The installed Mimir comes with Exomizer, so the scripts work as they are.

The command palette's **Build scripts: pack the program with Exomizer and start the packed file** chooses it in one
step. (To pack inside Mimir, see [packing](06-unpack-pack.md).)

### Choosing the template of a project

In the source tab, the list beside the file list says what `build.bat` and `build.sh` are made from:
**Generated (the settings)**, one of Mimir's templates, or one of yours. Choosing one makes both scripts from it and
drops your edits of them (one step: `Ctrl+Z` brings them back). With a template chosen, the button that throws edits
away is called **Restore template**.

A project that uses one of your templates keeps a copy of it in the project file, so the export makes the same scripts
on another computer. When you change the template in the editor, the project's copy follows when the editor closes.
When the copy is older than the library's (you changed the template for another project), the button says **Update
this project's copy**.

The command palette also has **New build template from the original build.bat and build.sh** and **Build scripts:
generated from the settings again**.

## Build & Run in a debugger

`Shift+F5` builds and verifies as `F5` does, then starts the program in **Retro Debugger** or **C64 Debugger** instead
of VICE. Both are external debuggers with a VICE inside them, made by Marcin Skoczylas. Mimir starts the program in
them the same way it starts it in VICE: `RUN`, `SYS` with the start, `$01` as it starts, and the disk read first.

To set it up, open Settings → Toolchain → **Debuggers**:

1. Under **Build & Run in a debugger (Shift+F5)**, pick **Retro Debugger** or **C64 Debugger**.
2. Give the debugger's path: **Choose folder…** finds `C64Debugger.exe` (both debuggers call their program that) in
   the folder you pick.
3. Optionally add extra arguments, for example `-layout <id>` to start with a layout of your own.

The debugger gets more than the program:

- **The labels** of the build, so that the debugger's views show names.
- **The source**: a file of debug information beside the program, so that the debugger's *Source code* view shows the
  source with labels and comments at the code that runs.
- **The breakpoints and watches** you set in the listing. `F8` on an instruction line sets or removes a breakpoint
  (the line gets the tag *break*); `Shift+F8` puts the line's address on the debugger's watch list (tag *watch*).
  They are kept in the project. The same breakpoints stop Mimir's own debugger: see
  [breakpoints](08-debugger.md).

The two debuggers take different things:

| | Retro Debugger | C64 Debugger |
|---|---|---|
| A disk in drive 8 | Yes, put in first, then the program. | Yes. |
| A tape | No: it is left out. | Yes: press PLAY in the debugger's *Settings → Tape*. |
| A cartridge | Yes. | No: it stays at READY. |
| A VICE snapshot | No: it cannot read VICE's snapshots. | Yes: Mimir rewrites the snapshot in the format the debugger reads. |
| A window already open | Used again: the next `Shift+F5` goes to the same window. | A new debugger each time. |

The Build output's log shows the debugger's command line, where the small start code is that does what VICE would
type, and whatever is not as in VICE.

> **Note:** Retro Debugger 1.0.0 crashes about every other time it gets a disk when its VIC border is set to *Full* or
> *Debug*. Mimir then leaves the disk out and says what to change: in Retro Debugger, Settings → C64 → VIC → VIC
> Border mode → Normal.

> **Note:** For a snapshot in C64 Debugger, the debugger's *C64 model* must match the snapshot (C64 PAL or C64 NTSC),
> or it says *Snapshot loading failed*. The message after `Shift+F5` says which model it needs.

If the screen in Retro Debugger stays blank, raise **Wait before the start (ms)** on the same page: the program
started before the C64 reached READY.

## The terminal

The **Terminal** icon in the title bar (also **Open a terminal in the project folder** in the Build & Run menu) opens a
PowerShell window in the folder you work in: the last export, else the project's `source` folder, else the folder a
dialog last chose. The toolchain is at hand there:

- `kickass file.asm` runs Kick Assembler with the Java set in Settings.
- `64tass -a -C file.asm` runs 64tass.
- `x64sc file.prg` starts VICE.

The terminal is for what Mimir does not do itself: running `build.bat`, git commands like pull and branches, your own
tools.

## Git

A project's folder can be a git repository, and the **Git** tab (in the tab row, after **Scripts**) stages, commits
and pushes it without leaving Mimir. You need Git for Windows installed (git-scm.com).

### Making a repository

- When you make a project (on the start screen, or **Save** of work without a project), tick **Create a git
  repository (.git) in the folder**. The box remembers how you left it.
- For a project that has no repository, the Git tab offers **Create a git repository**.

Mimir runs `git init` on the branch `main` (unless your git says otherwise), and writes a `.gitignore` that leaves out
the `build` folder (made again by every build) and a `.gitattributes` that keeps C64 files (`.prg`, `.d64`, `.crt` …)
binary, so that git for Windows never changes their bytes.

Without a project, the Git tab says that git works in a project's folder and offers **Create a project from this
work…**.

### The Git tab

<!-- shot: export-git
setup: git with a configuration of the picture's own (author "You"); the showcase demo; the bottom panel and the side panel closed; the Git tab's Create a project from this work… with Create a git repository ticked; Stage all, a first commit; a label renamed in the listing and a new file TODO.txt in the folder; in the Git tab the project file staged and clicked, a commit message begun
area: the whole Git tab
callouts:
1. the head: the branch and Refresh
2. the commit message box
3. Commit 1
4. the Staged list with Unstage all
5. the Changes list with Stage all
6. the Remote section with the origin's URL field and Add origin
7. the Commits list
8. the staged file's changes at the right
-->
![The Git tab after a first commit: the changed project file staged and its changes shown at the right, a new file not staged yet](images/export-git.png)

1. **The head** — the branch, the branch it pushes to (`→ origin/main`), `↑n` commits not pushed yet and `↓n` commits
   on the server that are not here. **Push** (once there is a remote) and **Refresh** are beside it. Under it is the
   repository's folder.
2. **The commit message** — `Ctrl+Enter` commits. The draft stays while you look at another tab.
3. **Commit** — commits what is staged; it shows how many files.
4. **Staged** — what goes in the next commit. The button on a row unstages it; **Unstage all** unstages every one.
5. **Changes** — files changed in the folder, each with git's letter: **M** modified, **A** added, **D** deleted,
   **R** renamed, **U** untracked (new). The button on a row (or a double-click) stages the file; **Stage all** stages
   every one.
6. **Remote** — the remotes and their URLs. Without one, a field takes origin's URL (**Add origin**); the pencil
   changes it.
7. **Commits** — the newest 20. **Show 20 more** lists older ones.
8. **The changes** — a click on a file shows its changes here (a new file whole, a binary file as *binary*).

Mimir saves the project file before it stages or commits, so what goes in is the work as it is. The tab looks at the
repository again when it is shown, when Mimir gets the focus, after each step, and every few seconds. Under the lists,
what git wrote at the last step is shown, opened when it failed.

### Pushing

Push needs a remote: an empty repository on GitHub, GitLab, Bitbucket or a server of your own. Give its URL under
**Remote** and press **Add origin**. The first **Push** pushes the branch to origin as a branch of the same name and
pushes there from then on. Git for Windows asks you to sign in the first time.

Pull, branches and the rest are done in a terminal: the **Terminal** button at the foot of the tab opens one.

### Looking at commits

Click a commit to see it at the right: its subject, who made it and when, the rest of its message, and the files it
changed with their `+n −n` line counts. Click a file there to see its changes.

**Compared with** chooses what the commit is compared with:

- **the commit before it** — what the commit changed (the first commit is compared with nothing);
- **the folder as it is now** — what has changed since then;
- **another commit** from the list.

`Ctrl+click` on another commit compares the two at once; the other one is marked *compared*. Two commits are always
compared from the older to the newer. When the folder is as the last commit left it, the tab offers **Show the last
commit**.

## Continue in the Assembler

When you have taken a program apart and want to go on writing it as your own program, **Continue in the Assembler…**
(the title bar's **File** menu, or the command palette) makes an Assembler project of it:

1. Choose **Continue in the Assembler…**. The dialog *Continue in the Assembler* opens.
2. Give the project a **Name** (it starts as the program's name with `-asm`) and the **Folder it goes in**
   (**Change…** picks another).
3. Choose what it is **Written for**: Kick Assembler (KickAss.jar) or 64tass.
4. Tick **Create a git repository (.git) in the folder** if you want one.
5. Press **Create and open**.

The new project has the re-assembled source, which builds the program byte for byte, with every block that is not
code (sprites, charsets, music, tables, text …) marked in the source, so that Graphics, Memory and the inspector show
it as what it is. The project you came from stays as it was; the new one opens in its place. A cartridge cannot be
continued this way. See [the Assembler](10-assembler.md).

## Toolchain settings

Settings (`Ctrl+,`) keeps the paths of your tools on the pages under **Toolchain**. They are kept by the app, for every
project. Each path has **Choose folder…**, which looks for the program in the folder you pick, in its `bin` folder and
in the folders inside it, so the folder a zip unpacked to will do.

### Assemblers

| Setting | What it is for |
|---|---|
| **Java executable** | Kick Assembler needs Java 8 or later. |
| **KickAss.jar** | Verify and Build & Run assemble with it when it exists. |
| **Extra Kick Assembler arguments** | `-vicesymbols -showmem` by default: a label file for VICE, and a memory map. |
| **64tass** | Builds a project written for 64tass. The installed Mimir comes with 64tass 1.57 and uses it unless you pick another. |
| **Extra 64tass arguments** | Added after Mimir's own (`-a -C --cbm-prg`, the output and the labels). `-Wall` shows more warnings. |
| **Output folder** | The folder in the export the build writes the program and its labels to: `out`. |

### VICE & music

| Setting | What it is for |
|---|---|
| **VICE emulator (x64sc)** | Build & Run starts the program in it when VICE is picked. Mimir's C64 and the unpacker use its ROMs. |
| **Extra VICE arguments** | Added to every start of VICE. |
| **VICE quicksave snapshot** | The snapshot `F9` opens (see [opening files](02-opening-files.md)). |
| **Play music blocks in** | Mimir's own SID player (as the app comes), VICE, or DeepSID online (see [music](05-graphics-memory-library.md)). |

### Debuggers

| Setting | What it is for |
|---|---|
| **Build & Run in a debugger (Shift+F5)** | Retro Debugger or C64 Debugger. |
| **Retro Debugger**, **C64 Debugger** | Their `C64Debugger.exe`. |
| **Extra … arguments** | For example `-layout <id>`. |
| **Wait before the start (ms)** | How long Retro Debugger waits before it starts the program: 3000. |

### Packers & editor

| Setting | What it is for |
|---|---|
| **External unpacker (optional)** and its arguments | Another unpacker in place of Sindri. See [unpacking](06-unpack-pack.md). |
| **Exomizer** | Packs in the Pack view and in the template Pack with Exomizer. The installed Mimir comes with Exomizer 3.1.1. |
| **External editor** and its arguments | The editor the **Editor** icon opens. `{dir}` is the export's folder, `{file}` its first `.asm` file. |

The **C64 Ultimate** page holds the address of a real C64 on the network: see [C64 Ultimate](13-c64-ultimate.md).

Mimir starts every tool with a list of arguments, never through a command shell, so paths with spaces need no quotes.
