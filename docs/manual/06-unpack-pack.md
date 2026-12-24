# Unpacking and packing

Most C64 programs you find on disks and tapes are packed ("crunched"): a small decruncher in front of compressed data,
often with an intro or a trainer menu wrapped around them. The listing of a packed file shows the decruncher and a
heap of packed bytes, not the program. Mimir's own unpacker, **Sindri**, runs the file in an emulated C64 until the
real program has unpacked itself, and gives you that program to take apart.

The other way round, Mimir packs your programs. **Brokkr**, Mimir's own cruncher, and **Exomizer** make a smaller file
that unpacks itself and starts, or packed data for a program of your own to unpack.

This part also covers two kinds of code and data that are not plain programs: the **drive code** a fast loader sends
to the 1541, and **IFFL files**, which hold all the parts a game loads in one file.

## Unpacking with Sindri

### How you see that a file is packed

Every file you open is run by Sindri in the background. When it looks packed, you see it in several places:

- **A notice above the listing**: `<file> is packed`, the signs that gave it away, and
  `The listing shows the decruncher at $080d and the packed data, not the program.` Once Sindri has run the file, the
  notice also says what it peeled off, for example `Sindri peels off 2 layers: … ; the program starts at $0810`.
- **A badge** beside the file in the Explorer's **Files** section: `packed`, or `packed?` when Mimir is not sure.
  Point at it to read why.
- **A row in the Problems tab** of the bottom panel: `… is packed … Unpack it (Unpack) to see the program.`
- The **analysis overview** that opens after a load (see [opening files](02-opening-files.md)).

A file that only holds animation data gets a notice of its own instead, `… is animation data, not packed`: there is
nothing to unpack.

<!-- shot: unpack-notice
setup: Quick work; fixtures/prg/packed-demo.prg opened; the Explorer's Files section open
area: the Files section and the notices above the listing
-->
![The notice above the listing saying that packed-demo.prg is packed, with its Unpack button](images/unpack-notice.png)

1. **The notice** — that the file is packed, why, and what Sindri peels off.
2. **Unpack** — runs Sindri and puts the unpacked program in the file's place.
3. **×** — hides the notice; the file stays as it is.
4. **Badge** — `packed` in the Explorer's file list.

### Unpacking a program

To unpack a packed file:

1. Open it. The packed notice appears above the listing.
2. Click **Unpack** in the notice (or use the palette's "Unpack <file>").
3. Wait while Sindri runs the program.
4. A bar above the listing reports the result, for example `Unpacked packed-demo.prg: packed-demo-unpacked.prg,
   $0801-$37ff, starting at $0810 (set as the program start).`

The unpacked program is saved as `<name>-unpacked.prg` and takes the packed file's place in the project; when the
project holds several files, only that file is replaced. Its start becomes the program start, so the analysis, the
export and **Build & Run** start it where Sindri saw it start. When the program needs a memory configuration other than
BASIC's (`$01` other than `$37`), that value is kept with the start, and **Build & Run** sets it before it jumps there.

`Ctrl+Z` brings the packed file back.

> **Tip:** Many cracked programs have more than one wrapper: an intro or a trainer menu that is packed again in front
> of the game. If the unpacked file is still packed, the notice comes back: click **Unpack** again to peel off the next
> part.

### The layer report

The result bar has a **Layer report** you can unfold. It says, line by line, what Sindri did:

<!-- shot: unpack-layer-report
setup: Quick work; fixtures/prg/packed-demo.prg opened; Unpack in the packed notice; Layer report unfolded
area: the result bar above the listing
-->
![The result of Unpack above the listing, with the layer report unfolded](images/unpack-layer-report.png)

1. **Result** — the file Sindri saved, where it is in memory and where it starts.
2. **Layer report** — click to unfold or fold it.
3. **The report** — the file, the ROMs, then each layer, and at the end the layer saved. It scrolls when it is long.
4. **×** — closes the bar.

| Line | What it says |
|---|---|
| the file | its name, where it loads and its size, and its BASIC line when it has one |
| `ROMs:` | which C64 ROMs Sindri ran with |
| `Drive:` | the disk in Sindri's emulated 1541, when one is mounted |
| `layer 0`, `layer 1`, … | each layer: where it started, how it was reached (`start`, `jmp from $0839`) and what kind of code it is (a mover, a decoder, a known packer by name) |
| `stopped after …` | how much C64 time the run took, and why it stopped |
| `saved layer …` | the program kept: its range, its size, and how it starts (`SYS 2064 = $0810`, or `RUN`), with `$01` and the I/O it starts in when those matter |

### When there is nothing to unpack

Two other results can come back:

- `<file> is not packed: Sindri ran it, and it never jumped into code it wrote …. There is nothing to unpack.` The
  program ran as it is. Its listing already shows the program.
- `Sindri found nothing to unpack in <file>: it stopped (…) before a layer came off.` The run ended before anything
  unpacked, for example at a crash or a wait Sindri could not get past. The layer report says where and why it stopped.

The file stays as it was in both cases.

### How Sindri runs a program

Sindri is a C64 in software. It runs a file as you would on a real C64:

- **RUN or SYS.** A BASIC program at `$0801` (or a file that covers `$0801` with a SYS line) is started with `RUN`.
  Anything else is started with `SYS` to its load address. When the project's program start lies in the file (set by
  you, or by an earlier **Unpack**), Sindri starts it there.
- **The ROMs** come from the VICE folder set in Settings → **VICE & music**. Without VICE, Sindri uses stand-ins of
  its own.
- **A mounted disk** goes into an emulated 1541 beside the C64, so a program that loads more parts from the disk can
  do so.
- **Questions are answered.** When a cracked program stops at an intro ("press space") or a trainer menu that asks one
  Y/N question after another, Sindri presses keys as a player would until the program goes on.

### A file that a loader loads

Some files on a tape (or a disk) cannot run by themselves: a turbo loader loads them and starts them. When you unpack
such a file, Sindri runs the tape's (or disk's) boot file instead, lets its loader load the file, and unpacks what
starts after it. The result says so: `A loader on the tape loads it: Sindri ran the tape's boot file "…"`.

### Packed data in snapshots

A VICE snapshot (`.vsf`) is taken while a program runs, and its memory often still holds packed data that the program
will unpack later. Sindri goes on from the moment the snapshot was taken. When it finds packed data that way, the
notice above the listing says so, starting `Going on from the snapshot (the CPU at $…)`, with the layers it peeled off
and where the packed data was. **Unpack** works as for any other file. A snapshot is never unpacked automatically.

### Unpacking as files open

With Settings → **General** → **Unpack packed files when they are opened** on, Sindri unpacks a packed file as soon as
you open it, without the click. The result bar then says `… as it was opened (Settings → General)`. In a project,
`Ctrl+Z` brings the packed file back. A file Sindri cannot unpack stays as it was opened.

### Using Sindri's run in the analysis

Sindri sees which bytes run as code and which are only read. The palette's "Use Sindri's run of <file> in the
analysis" lets the analysis use that: the code that ran is traced first, and bytes it only read stay data. A message
says how many instruction starts were taken in. The inspector says which code ran, and its **Remove the runs** (or the
palette's "Remove what runs showed from the analysis") takes it out again.

### An external unpacker

If you prefer another unpacker, such as unp64, set it in Settings → **Packers & editor** → **External unpacker**,
with its arguments (`{in}` is the packed PRG, `{out}` a name for the result). The notice's button then says
**Unpack with <tool>**, and the result bar shows the tool's output instead of the layer report. Empty: Sindri unpacks.

> **Note:** The file manager unpacks programs on disks and in folders with Sindri too (`Alt+F9`), without opening
> them. See [the file manager](12-file-manager.md).

## The Drive code tab

A fast loader keeps code for the 1541 in the C64's memory and sends it to the drive when it starts. In the listing
those bytes are data, because the C64 never runs them. The **Drive code** tab, beside **Listing**, shows them as code:
re-assembled at the addresses where they run in the drive.

<!-- shot: unpack-drive-code
setup: Quick work with the inspector folded in and the bottom panel closed; fixtures/prg/loader-demo.prg opened; the
Drive code tab; a click on the line sei at $3000
area: the Drive code tab
-->
![The Drive code tab with the loader demo's drive code re-assembled where it runs in the 1541](images/unpack-drive-code.png)

1. **Drive code** — the tab, beside **Listing**.
2. **Parts** — how many parts the drive code has; pick one to go to it.
3. **Check** — the source assembles to the program's own bytes again, or where it does not.
4. **Line** — where the cursor's line is in the C64's memory and in the drive.
5. **Show in listing** — the line's bytes in the listing, where the program keeps them.
6. **Save…** — saves the source as a file of its own.

The source is written for the assembler you export for (Kick Assembler or 64tass). Each part is placed where it is in
the C64's memory, inside a `.pseudopc` block (64tass: `.logical`) at the address where it runs in the drive, so the
source assembles to the program's bytes again. The 1541's chip registers have names, the ROM routines that fast loaders
call have comments, and the drive commands (`M-W`, `M-E`) are written as `.byte` rows with what they do.

How Mimir knows where a part runs:

- the bytes after an `M-W` command run at the address in the command: that is sure;
- a known loader's part says where it runs;
- other parts are placed where most of their jumps land on code. That is a guess, and the toolbar says how many parts
  were **placed by their jumps**.

The editor is read-only. **Find** (`Ctrl+F`, then `F3` and `Shift+F3`) searches it, and **Copy file** copies the whole
source. A program without drive code says why: it has no fast loader, loads with the KERNAL, or its loader has the
drive read its code from the disk.

To edit drive code in a program of your own, see [the Assembler](10-assembler.md). To watch the drive run its code,
see [the debugger](08-debugger.md).

## IFFL files

Cracked games that load many parts are often put on disk as one big IFFL file: its first sector is a table of the
parts' lengths, and the game's loader asks for a part by its number. Such a file is no program, so it cannot run or be
unpacked as one.

When a mounted disk has an IFFL file, the Explorer's **Disk** section says so, with an **IFFL parts** button. Opening
the file from the disk also shows the parts instead. The **IFFL parts** tab in the bottom panel lists them, a row per
part in the table's order:

| Column | What it shows |
|---|---|
| **Part** | the part's number, as the game asks for it |
| **In file** | the IFFL file it is in |
| **At** | where it starts in the file |
| **Unpacks to** | the memory it unpacks to |
| **Bytes** | its size, and its size unpacked |
| **File** | the name it gets when opened or saved |
| **Notes** | the packer, how many pieces, or that it is not packed |

- Click a row to open the part unpacked: each of its pieces becomes a PRG at the address it unpacks to.
- The **+** button at the end of a row adds the part to the project instead.
- **Save parts…** saves every part to a folder, as it is stored and, when packed, unpacked.
- **Export parts to project** writes a Kick Assembler source for each part in a folder of the project named after the
  disk, each analysed and assembled again to check it.

A part that is not packed has no address of its own: **Save parts…** saves it as it is stored.

## Packing with Brokkr or Exomizer

### Brokkr and Exomizer

| Packer | What it is |
|---|---|
| **Brokkr** | Mimir's own cruncher, the default. It writes Exomizer 3's format (so Exomizer's own decrunchers read it), packs smaller than Exomizer and several times faster, has two formats of its own, and checks every file it makes in an emulated C64. |
| **Exomizer** | Exomizer 3.1.1, which comes with Mimir. Settings → **Packers & editor** → **Exomizer** can point to another. |

### Packing your program

The **Pack** view in the activity bar (the box icon, **Pack (Brokkr or Exomizer)**) packs the program that
**Build & Run** builds. It sits in the side panel, so the listing beside it shows the blocks you choose. The settings are
saved in the project, and `Ctrl+Z` undoes each change.

To pack the program:

1. Click **Pack** in the activity bar.
2. Choose **Brokkr** or **Exomizer** at the top.
3. Under **What to pack**, keep **Whole build**, or choose **Chosen blocks** and pick the blocks.
4. Under **Packed file**, choose **Self-extracting** (a program that unpacks itself and starts) or **Crunched data**
   (packed data for your own code to unpack), and set the options.
5. Check the command under **Command**, and click **Pack**.

Pack builds and verifies the program first, as **Build & Run** does, then packs it. While it works, the button says
**Packing…** and a card shows the steps and the time so far. The palette's "Pack with Brokkr (build, verify, pack as
the Pack view says)" does the same from anywhere.

<!-- shot: pack-view
setup: the showcase demo loaded; a wider side panel; Pack in the activity bar; Brokkr; the Packed file, Self-extracting
and Command sections open; Format: Brokkr — smaller
area: the side panel
-->
![The Pack view in the side panel, set to pack the showcase with Brokkr as a self-extracting program](images/pack-view.png)

1. **Packer** — **Brokkr** or **Exomizer**.
2. **What to pack** — the whole build, or blocks you choose (folded here).
3. **Kind** — a self-extracting program, or crunched data.
4. **Format** — Brokkr's format: Exomizer 3's, smaller, faster, or the smallest of them.
5. **Start** — how the packed program starts when it has unpacked itself.
6. **Command** — the exact command Mimir runs.
7. **Pack** — builds, verifies and packs.

The view shows only the options that apply to the packer, format, kind of file and start you have chosen.

### What to pack

- **Whole build** packs the built program whole; several built files are packed together into one. **Pack from**
  leaves out the bytes before an address, to make room under the program for the decruncher: the field says what is
  left out. When the build starts below `$0400`, a note offers a **Pack from $0800** button, and so does the error when
  Brokkr finds no room.
- **Chosen blocks** packs only the address ranges you choose. The ranges are listed with a button to show each in the
  listing and one to remove it. The **Selection $…–$…** button adds the listing's selection, **Block at the
  cursor** the block at the cursor, and **Clear** removes them all. Under them, every block has a checkbox (ticked
  when the block is in, half-ticked when part of it is), with a filter field to find blocks by name, type or address.

You can also choose blocks from the listing: right-click, then **Program** → **Pack block with Brokkr** (or
**Pack selection with …**) and **Leave block out of the pack**.

The view warns you when the chosen blocks leave out the program's start or its BASIC line.

### The packed file

| Option | What it does |
|---|---|
| **Self-extracting** / **Crunched data** | a program that unpacks itself and starts, or packed data for your own decruncher |
| **Format** (Brokkr) | **Exomizer 3** (the default); **Brokkr — smaller** (about 8 % smaller, but slower to unpack and needs more memory); **Brokkr fast — faster** (larger, but unpacks in about half the time, with no border flash); **Auto — the smallest** (self-extracting only: packs in all three and keeps the smallest) |
| **At most, seconds to decrunch** | (Auto) the smallest file that unpacks within this time on a PAL C64; empty: any time |
| **Effort** (Brokkr) | **Fast — a little larger**, **Normal**, or **Max — on threads, slow** |
| **Crunch faster (-C)** (Exomizer) | packs faster, a little larger |
| **More options** (Exomizer) | other Exomizer flags, typed in |
| **File name** | the packed file's name |

A self-extracting file in Brokkr's own format that does not fit in memory is made in Exomizer's format instead, with a
note.

### Self-extracting options

| Option | What it does |
|---|---|
| **Start** | **SYS in the BASIC line**, **Jump to an address**, or **RUN (a BASIC program)** |
| **Jump to** | the address to jump to; the program start by default |
| **$01 after** | the memory configuration when the program starts (not with RUN, which needs `$37`) |
| **Interrupts after** | **Default**, **On (cli)** or **Off (sei)** |
| **Flash the border while decrunching** (Brokkr) | stripes in the border while it unpacks |
| **Decrunch effect** (Exomizer) | **Exomizer's own**, **None (-n)**, or **Border flash 1**, **2** or **3** |

### Crunched data options

| Option | What it does |
|---|---|
| **Load address** | **To decrunch in place**, **This address** (then **Load at**), or **None: a plain .bin file** |
| **Crunch forward (-f)** | packs so that the data is unpacked forwards (Exomizer's format) |
| **No literal sequences (-T 5 / -c)** | for older decrunchers that cannot read them (Exomizer's format) |
| **A file for each block** / **A file for each PRG** | when there is more than one part: each in a file of its own, with one decruncher for all |
| **Write the decruncher too** (Brokkr) | also writes Brokkr's decruncher: a PRG to load and call, and Kick Assembler source to `#import` |

### Decruncher's memory

For a self-extracting Brokkr file, and for the decruncher written beside crunched data, **Decruncher's memory** says
where the decruncher works while it unpacks:

- **Decruncher at**, **Tables at** and **Zero page at** are menus: **Auto** (Brokkr finds room), places that suit
  (the stack page, the tape buffer, free RAM at `$c000`, …), or **An address of your own…**. Under each, the view says
  how many bytes that part takes and where it ends, or what is wrong with the place.
- **Keep free** lists memory the decruncher, its tables and the packed data must stay away from, as ranges:
  `$c000-$cfff, $0334-$03ff`.

### The result

When packing is done, a card shows the result under the **Pack** button:

<!-- shot: pack-result
setup: as pack-view, then Pack, waiting for the result
area: the result card (at 1.5 × the pixels)
-->
![The result card: the showcase packed by Brokkr to 14 % of its size, checked in Brokkr's emulated C64](images/pack-result.png)

1. **The file** — its name; the tick says the check went well.
2. **Size** — the bytes before and after, and where the packed file loads.
3. **Check** — the file unpacked in Brokkr's emulated C64 gave the same bytes, and the time it took.
4. **Memory** — where everything lies while it unpacks.
5. **Run in VICE** — starts the packed file.
6. **Save as…** — saves it where you like.

In full, the card shows:

- the file's name and its size before and after, with the percentage saved (for **Auto**, what each format gave);
- the check: for Brokkr, that the file was unpacked in Brokkr's emulated C64 and gave the same bytes and start; for an
  Exomizer self-extracting file, that Exomizer's own test unpacked it to the same bytes;
- where everything lies in memory while it unpacks, and `$01` and the interrupts after it;
- **Out of date** when the program or the settings have changed since.

**Run in VICE** (self-extracting files) starts the packed file. **Save as…** saves it where you like; the file is also
kept in the project's `packed` folder. With several files, each has its own save button. **Output** shows the command
and what the packer printed in the bottom panel.

> **Tip:** In an Assembler project, the same Pack view packs the program your source builds. See
> [the Assembler](10-assembler.md).

## Pack a file without a project

To pack programs as they are, press **Disk tools…** on the start screen (or **Files** in the title bar), put the cursor on
a program and press `Alt+F5`: Brokkr packs it (see [the file manager](12-file-manager.md)).

To pack a source, or a PRG with all the packer's options, with no analysis:

1. Pick **Smart attach…** in the **File** menu and choose a `.asm` file. **Pack a file** opens over your work, with
   Brokkr chosen, and the source is assembled.
2. To pack something else, click **PRG files…** under **What to pack** and choose one or more PRGs, or **Assembler
   source…** and choose another source.
3. Choose **Whole file** or **Address ranges** (then type the ranges, for example `$0801-$37ff`).
4. Set the packer and its options on the right: they are the Pack view's.
5. Click **Pack**.

- Several PRGs are packed together into one file; where they overlap, a later file wins.
- A source is assembled where it is, with Kick Assembler or 64tass (**Assembled with** picks; Mimir guesses from the
  text), into its folder's `out` folder. **Pack** assembles it again first, so you can edit the source and pack again.
  Problems the assembler reports are listed under the source.
- When the first file has a BASIC line, its SYS is shown and the program starts with it; else it starts at its load
  address.
- The packed file is written next to what you packed. **Save as…** puts it somewhere else, and **Output** shows what
  the packer printed.
- The settings are kept for the next time. The button at the top left goes back to your work, as it was.
