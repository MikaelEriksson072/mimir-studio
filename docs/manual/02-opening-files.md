# Opening programs, disks and tapes

Everything in Mimir starts with a program. You can open a PRG file, mount a disk image, put a tape image in the
datasette, open a cartridge image or open a snapshot VICE saved. Mimir analyses what you open and shows it in the
listing.

This part tells you each way to open a file, what Mimir shows for disks, tapes and cartridges, which loaders it knows,
and what the analysis overview tells you after each load.

## Ways to open a file

| Way | What it opens |
| --- | --- |
| **File** menu | Each kind of file has its own item: PRG files, a cartridge, a VICE snapshot, disk images, tape images. |
| **Smart attach…** (**File** menu) | Any file Mimir knows, each opened as its extension says. |
| Drag and drop | Drop files on the window. Hold `Shift` to add them to the project. |
| The empty listing | Buttons to open a PRG, mount a disk, insert a tape or open the VICE quicksave. |
| The **Explorer** | Files on the disk or tape, the cartridge's banks, the VICE quicksaves. |
| The command palette | Every command above, by name (`Ctrl+Shift+P`). |
| The file manager | Files on your computer or on a C64 Ultimate. See [the file manager](12-file-manager.md). |

The **File** menu:

| Item | Key | What it opens |
| --- | --- | --- |
| **Smart attach…** | | Any file, as its extension says. |
| **Open PRG files…** | `Ctrl+O` | One or more programs. |
| **Open a cartridge (.crt)…** | | A cartridge image. |
| **Open a VICE snapshot (.vsf)…** | | A snapshot of a running C64. |
| **Mount disk images (D64, G64)…** | | One or more disks, into drive 8. |
| **Insert tape images (TAP, T64)…** | | One or more tapes, into the datasette. |

Mimir knows a snapshot or a cartridge by what is in the file, whatever it is called. A snapshot or a cartridge opened
with **Open PRG files…** opens as what it is.

### The file picker

Each of these items, and every other place where Mimir asks for a file or a folder (a project, a source, Insert block's
data, a tool's folder in Settings) or saves a file, opens **Mimir's own file picker**. It is one side of the
[file manager](12-file-manager.md), with the kind of file asked for set as its filter.

<!-- shot: file-picker
setup: the work folder with three D64s, a G64, a T64, a PRG, notes.txt and a folder Demos in it; File → Mount disk images; the folder's path typed in the name field and Enter; m pressed in the list, the cursor on mimir-demo.d64
area: the whole picker
callouts:
1. the Go to… list
2. the star beside it
3. the Find field
4. the breadcrumbs (C: › Users › you › Documents › Mimir)
5. the row mimir-demo.d64 under the cursor
6. the status line (3 not of this kind)
7. the Name field (mimir-demo.d64)
8. the Kind of file list (C64 disk images)
9. the Windows' dialog… button
10. the Auto Run button
11. the line of keys at the bottom
-->
![Mimir's file picker for Mount disk images: a folder's disk images listed, the other files left out, the cursor on mimir-demo.d64](images/file-picker.png)

1. **Go to…** — your drives, the project's folder, Desktop, Documents, Downloads and Home, and the favourites of the
   file manager.
2. **The star** — makes the folder a favourite (`Ctrl+D`), here and in the Files window, or takes it out again.
3. **Find** — narrows the list to the names that have what you type in them.
4. **The breadcrumbs** — where the picker is. Click a part to go back to it. The copy button at the end of the row
   puts the folder's path on the clipboard (`Ctrl+Shift+C` does too); right-click a part to copy its own path.
5. **The list** — the folders, then the files of the kind asked for. `Enter` or a double-click goes into a folder or
   picks a file; `Backspace` goes up; a letter goes to the next name that starts with it.
6. **The status line** — how many are shown or marked, and how many files of other kinds the folder has.
7. **Name** — the file the cursor is on, or the files marked. Type a name, or a whole path (`D:\C64\Games\elite.d64`,
   or a folder to go to it), and press `Enter` (`Ctrl+L` puts you here).
8. **Kind of file** — the filter. **All files** shows every file of the folder.
9. **Windows' dialog…** — picks this one in Windows' own Open dialog instead.
10. **Auto Run** — mounts the disk the cursor is on (a `.d64` or a `.g64`), loads its first program and runs it
    (`Ctrl+Enter`). See [Auto Run](#auto-run) below.
11. **The keys** — `Space` or `Insert` marks a file where several may be picked (disks, tapes, programs), `Ctrl+A`
    marks them all, `F7` makes a folder, `Ctrl+Shift+C` copies the folder's path, `Esc` cancels.

Where a folder is asked for, the picker lists folders only, and **Choose this folder** picks the one it is in.

#### Auto Run

In **Mount disk images…** and **Smart attach…** the picker has an **Auto Run** button. Put the cursor on a `.d64` or a
`.g64` and press it, or press `Ctrl+Enter`:

1. the disk is mounted in drive 8, as **Open** mounts it;
2. its first program is loaded — the first PRG of the directory, the file `LOAD"*",8,1` loads;
3. it is run as `F5` (**Build & Run**) runs it: in Mimir's C64, or in VICE when you picked VICE in the menu beside
   **Build & Run**.

The analysis overview does not open first, and the program is not unpacked first when **Unpack packed files when
they are opened** is on. **Stop** in the debugger's bar ends the run. With several disks marked, they are all mounted,
and the one that goes into drive 8 first is run. Auto Run is grey while the cursor is on a folder or another kind of
file, and it is not there when you add disks beside the ones mounted, in an Assembler project or in Windows' dialog.

**Each kind of file has its own folder.** The tape picker opens in the folder you last picked a tape from, the disk
picker where you last picked a disk, and programs, cartridges, VICE snapshots, projects and sources each have their
own. A disk or a tape you pick with **Smart attach…** or `Ctrl+O` counts too. A kind you have not picked yet opens
where you last picked any file. Mimir keeps the folders when it closes.

**Saving uses the picker too:** a project, a packed file, a picture, a quicksave, a PDF or exported macros. Its
**Save as** field has the name Mimir suggests. Type a name and press `Enter` (or **Save**): the file is saved in the
folder the picker is in, and the extension of the kind of file is added when you type none (`copy` becomes
`copy.mimir` for a project). A whole path is saved where it says, and a folder you type is gone into. A file you pick
in the list, or a name that is there already, is written over only when you press **Replace**; **No** lets you choose
another name.

To use Windows' own Open and Save dialogs every time, set **File picker** to *Windows' own dialog* in
**Settings → General**. The folders for each kind are kept with either one.

### When nothing is open yet

A new project, or Quick work, shows an empty listing with buttons to start:

- **Open PRG…** opens a program, a snapshot or a cartridge.
- **Mount D64/G64…** puts a disk in drive 8.
- **Insert TAP/T64…** puts a tape in the datasette.
- **VICE quicksave** (`F9`) opens the newest quicksave VICE has written (see [The VICE quicksave](#the-vice-quicksave)).

You can also drop the files on the window.

### Smart attach

**Smart attach…** in the **File** menu opens one dialog for every kind of file. Each file opens as its extension says:

| Extension | Opened as |
| --- | --- |
| `.prg` | A program. |
| `.vsf` | A VICE snapshot. |
| `.crt` | A cartridge. |
| `.d64`, `.g64` | A disk, mounted in drive 8. |
| `.tap`, `.t64` | A tape, put in the datasette. |
| `.mimir` (`.mimir.json` from an older Mimir) | A Mimir project. |
| `.asm` | A Kick Assembler or 64tass source, packed with Brokkr (see [Unpack and pack](06-unpack-pack.md)). |
| Any other | A program, unless it is a snapshot or a cartridge. |

You can pick several files at once. Programs, snapshots and a cartridge open together, with one disk and one tape. A
project opens by itself. A notice says which files were not opened, and why.

### Drag and drop

Drop files anywhere on Mimir's window. While you drag, the window says what it will do with them.

- Programs, snapshots and a cartridge are opened.
- A disk image is mounted, and a tape image is put in the datasette.
- A project file (`.mimir`) opens as work without a project, because Mimir does not know its folder; `Ctrl+S` makes a
  project of it. If the work you have has changes, Mimir asks first.
- A song (`.mtrk`) or an instrument (`.mins`) opens in [SidTracker](17-sidtracker.md). On its tab, a `.sid` opens there
  too, and a sound file becomes a sample.
- A picture of [Paint](18-paint.md)'s (`.mpnt`) opens there. On its tab, C64 pictures and pictures of your computer do too.
- Hold `Shift` as you drop to add the programs to the project you have open.

A disk and a tape dropped together both stay. Several disks dropped together are all mounted, and several tapes are
all put in.

### What happens to your project

A project holds one program, made of one or more files. What happens when you open something depends on what is open:

- **An empty project** takes in what you open. `Ctrl+Z` gives you the empty project back.
- **A project with files** stays as it was saved, and what you open becomes work without a project. The project
  button in the title bar then says **No project**; `Ctrl+S` makes a project of the new work. A notice says so.
- **Work without a project** is replaced. If it has changes that are in no project, Mimir asks first whether to save
  it as a project.

To put more files in the same project, add them instead (see [Adding files to a project](#adding-files-to-a-project)).

> **Note:** In an Assembler project, the program is what its sources build, so programs are not opened into it.
> Disks and tapes still go into the drive and the datasette. See [the Assembler](10-assembler.md).

## Programs (PRG)

A PRG file is a program as the C64 saves it: two bytes of load address, then the bytes. Open one with
**Open PRG files…** (`Ctrl+O`), or drop it on the window.

Mimir analyses the program and shows it in the listing. A line above the listing says what the analysis found: how many
blocks and labels, and whether it found music, graphics and undocumented opcodes. See [the listing](03-listing.md).

If the program is packed, a bar above the listing says so, with an **Unpack** button. See
[Unpack and pack](06-unpack-pack.md). To unpack every packed file as soon as it opens, turn on **Unpack packed files when
they are opened** in Settings → **General**.

### Adding files to a project

Some programs are made of several files: a loader, a main program, music loaded later. You can put them all in one
project, and the listing shows them together.

To add files:

- In the **Explorer**'s **Files** section, click **Add PRG file…** or the **+** in the section's head.
- Drop the files on the window with `Shift` held.
- Click the **+** at the end of a row on a disk, a tape or a cartridge.
- Run **Add PRG files to the project…** from the command palette.

The **Files** section lists every file in the project with its address range and size. A file Mimir finds packed has a
**packed** mark (or **packed?** when it is not sure). When the project has more than one file, the **×** at the end of a
row removes that file.

`Ctrl+Z` undoes an added file, like any other change.

### BASIC programs

A program in BASIC is listed a line at a time, as `LIST` shows it on a C64. Control codes are written in braces, such as
`{clr}`, and `REM` lines have their own colour. A line after the last one says where the BASIC program ends.

The BASIC lines are folded when the program opens. A single start-up line, such as `10 SYS 2064`, is not folded.

Many programs start with such a line, and Mimir takes the address after `SYS` as the program start. It works out the
`SYS` as BASIC does, so `SYS(2^11+373)` works too. Line links that do not hold are read as the C64 relinks them when it
loads the program.

## Disk images (D64 and G64)

A disk image holds a whole 1541 disk. Mimir reads D64 images (35, 40 or 42 tracks) and G64 images, which keep each
track as the drive reads it.

To mount a disk:

1. Click **File**, then **Mount disk images (D64, G64)…**, or drop the image on the window.
2. Pick the image. You can pick several (see [Several disks and tapes](#several-disks-and-tapes)).

The disk goes into drive 8 and stays there until you eject it. The **Explorer** shows its **Disk** section. Mounting
a disk takes the tape out of the datasette, unless you open them together.

<!-- shot: open-disk-explorer
setup: Quick work; fixtures/d64/turn-disk-a.d64 and turn-disk-b.d64 mounted together; BOOT opened with a click
area: the Explorer's Disk section (a wider side panel, at 1.5 × the pixels)
-->
![The Explorer's Disk section with two disks mounted and a file opened from the first](images/open-disk-explorer.png)

1. **Disk** — the section's head shows the disk's name, and which disk is in drive 8 when there are several.
2. **+** — mounts more disks beside this one.
3. Eject — takes every disk out.
4. The disks mounted. The lit button is the one in drive 8; **Next** puts the next one in.
5. The disk's name, its ID and its DOS type, as the directory shows them.
6. A file you opened. Files that are in the project are marked.
7. **+** — adds the file to the project.
8. Blocks free, and a reminder that the disk is in drive 8 on Build & Run.

### Opening files from the disk

Each row is a file in the disk's directory: its size in blocks, its name in quotes and its type. A type with `*` was
not closed when it was written, and a type with `<` is locked.

- Click a PRG row, or press `Enter` on it, to open the file.
- Click the **+** at the end of the row to add the file to the project.
- `↑`, `↓`, `Home` and `End` move between the files.
- `Alt+↓` opens the next program on the disk, and `Alt+↑` the one before. This works from anywhere in the window.
- Right-click a row to run one of your scripts on the file. See [Scripts](14-scripts.md).

Only PRG files open. SEQ, USR, REL and DEL files are listed, dimmed.

A file opened from a disk keeps the disk with it. When Sindri unpacks it, or the debugger runs it, the disk is in the
drive. When you build and run it, the disk is in drive 8 with the built file written in place of the one you opened.
The image file on your computer is not changed. See [Export, build and run](07-export-build.md).

### The disk as on a C64

Mimir can show the disk as the C64 does after `LOAD"$",8` and `LIST`: the directory in the C64's font and colours, so
directory art looks as it should.

<!-- shot: open-disk-c64
setup: The disk and the tape in the Explorer: As on a C64; Quick work; fixtures/d64/mimir-demo.d64 mounted; the
pointer on RASTER DEMO
area: the Explorer's Disk section (a wider side panel, at 1.5 × the pixels)
-->
![The Disk section showing the directory in the C64's font and colours](images/open-disk-c64.png)

1. **Aa** — switches to the lower-case character set, as `Commodore+Shift` does on a C64.
2. The directory, as `LIST` shows it.
3. A file's name. Click it to open the file.
4. **+** — adds the file to the project.

To turn it on, set **The disk and the tape in the Explorer** to **As on a C64** in Settings → **General**. The same
setting changes how tapes are shown. Set it back to **Mimir's list** for the rows with blocks, names and types.

### A disk's other sides

Many demos and games come on several disks or sides. When you mount one disk image, Mimir also mounts the release's
next disks or sides, the ones that come after it, that it finds beside it in the same folder. They wait after it,
ready to go into drive 8.

When the program asks for the next side, Sindri turns the disk itself while it unpacks. In the debugger, and from the
Explorer, you put the next disk in yourself (see [Several disks and tapes](#several-disks-and-tapes)).

### Loaders on the disk

Many demos and games load their parts with a fast loader of their own, from files the directory does not list. When
Mimir knows the loader, the **Disk** section says so in a line under the files, with a button that opens the loader's
tab in the bottom panel:

| The Disk section says | Button | The tab lists |
| --- | --- | --- |
| **Spindle 3 disk** | **Load script** | The jobs Spindle's loader reads, in its load script. |
| **Bitfire disk** | **Bitfire script** | The files Bitfire's loader reads. |
| **BoozeLoader disk** | **Booze script** | BoozeLoader's files, and the script of the program that loads them. |
| **Sparkle disk** | **Sparkle script** | Sparkle's bundles of files. |
| **Krill's loader** | **Krill script** | The files Krill's loader loads, by name or by track and sector. |
| **IFFL** | **IFFL parts** | The parts in an IFFL file, which the game loads by number. |
| **Covert Bitops loader** | **Covert script** | The files the loader loads by name. |
| **DLoC's loader** | **DLoC script** | The files, in the order they load. |
| **Pirate Slayer** | **Pirate Slayer** | The files outside the directory of EA's protected disks. |
| **Para-Protect** | **Para-Protect** | The files the boot's loader reads by track and sector. |
| **Disk-Speed** | **Disk-Speed** | The files in the loader's own table. |
| **Ocean's disk loader** | **Loader file** | No tab: the button opens the file with the loader. |

In a loader's tab:

- Click a row to open the file. Where the loader packs its files, they open unpacked.
- Click the **+** at the end of a row to add the file to the project.
- **Copy script** copies the loader's script, or the command line that builds the disk again with the loader's own tools.
  The **Pirate Slayer**, **Para-Protect** and **Disk-Speed** tabs have **Copy list** instead, a list of the files; the
  **Booze script** tab has **Copy list** for the files on the disk and **Copy script** for the program's script.
- **Export files to project** writes a source for each file into a folder of the project named after the disk. Each
  file is analysed by itself and assembled again to check it. The listing stays as it is. This needs a project.
- **Save files…** saves the files themselves, as PRG files, to a folder you pick, with the loader's script or list
  where it has one.

The **IFFL parts** tab has no copy button, and its buttons are **Export parts to project** and **Save parts…** (see
[IFFL files](06-unpack-pack.md#iffl-files)).

The tab that belongs to the disk in drive 8 is lit, and it pulses when the disk is mounted. Files that are in the
project are marked.

An IFFL file is not a program but many parts in one file. Clicking it in the directory opens the **IFFL parts** tab
instead.

### Disks cut short

Some disks had 40 tracks but were copied into a 35-track image. The files that go on past the image's last track are
missing their end. Mimir marks their rows and says, under the files, which ones go past the end. Clicking such a file
tells you why it does not open. Another copy of the release may have the whole file.

### Missing key tracks

Some protected G64 images were made without the track their drive code checks for. When Mimir knows the protection, it
puts the track back as the disk is mounted, so the program runs. Only the disk in Mimir is changed; the file on your
computer stays as it is. A notice says so, and the **Disk** section says **Repaired when it was mounted:** with what
was done.

> **Note:** A D81 image is not mounted in drive 8, which is a 1541. Mimir keeps it for scripts. See
> [the scripting guide](../scripting.md).

## Tape images (TAP and T64)

A TAP file is a recording of a tape, pulse by pulse. A T64 file is an archive of tape files. Mimir reads both.

To put a tape in the datasette:

1. Click **File**, then **Insert tape images (TAP, T64)…**, or drop the image on the window.
2. Pick the image. You can pick several.

The **Explorer** shows its **Tape** section. Putting a tape in takes the disk out of drive 8, unless you open them
together.

<!-- shot: open-tape-explorer
setup: Quick work; fixtures/tap/mimir-demo.tap inserted; its first file opened with a click; the Tape tab
area: the whole window
-->
![A tape inserted: its files in the Explorer's Tape section, the first one opened, and the Tape tab in the bottom panel](images/open-tape-explorer.png)

1. **Tape** — the section's head shows the tape's name.
2. Where each file starts on the tape, in minutes and seconds.
3. The file's format: the KERNAL's own, or a turbo loader's.
4. **+** — adds the file to the project.
5. The **Tape** tab: every file with where it is on the tape, what it loads and notes on it.
6. **Export files to project**, with **Save files…** beside it, as in a loader's tab.

### Opening files from the tape

Each row is a file on the tape, in the order it comes: where it starts, its name and its format. A T64 lists its
directory, each file by its entry number.

- Click a row, or press `Enter` on it, to open the file. `+` adds it to the project.
- `↑`, `↓`, `Home`, `End`, `Alt+↓` and `Alt+↑` work as on a disk.
- A KERNAL file whose header holds code is marked **+header**. It opens with its header as a second file, at `$033c`,
  where many tape loaders keep their code.
- A file marked **◂** is from the tape's other side, heard backwards.

Some rows do not open: SEQ files, the end-of-tape marker, C64S snapshots in a T64 (**FRZ**), and files whose load
address only their boot loader knows.

A file opened from a tape keeps the tape with it. Sindri goes on reading the tape from after the file, and Build & Run
puts the tape in the datasette.

### Tape loaders Mimir reads

Besides the KERNAL's own format, Mimir reads the files of these turbo loaders: TapeTool, Turbo Tape, Freeload,
US Gold, Mega-Save, Melbourne House, Burner, Novaload, Ocean, Wildload, Microload, Cyberload and Firebird.

When a tape holds turbo data in a format Mimir does not read, the **Tape** section says so, with a **Tape** button for
the **Tape** tab. Open the boot file and unpack it: Sindri runs it with the tape in its datasette, and the loader reads
the rest. See [Unpack and pack](06-unpack-pack.md).

A TapeTool tape has a **TapeTool script** button. Its tab shows TapeTool's command lines that write the tape again,
and **Save files…** saves them as `build.bat` with the files.

### The tape as on a C64

With **As on a C64** set (see [The disk as on a C64](#the-disk-as-on-a-c64)), the tape is shown as a directory, as
`LOAD"$",8` and `LIST` would show it if its files were on a disk. The header is the tape's name, with its length where
a disk has its ID. Turbo files have a `T` before their type, such as `TPRG`.

**FOUND** switches to what `LOAD` prints as it searches the tape: `PRESS PLAY ON TAPE`, `OK`, `SEARCHING` and a
`FOUND` line for each file the KERNAL sees. Files the KERNAL does not see, such as a turbo loader's, are listed under
the screen, after **Not on the screen**. **Aa** switches the character set.

## Several disks and tapes

A game or a demo on several disks can have all of them mounted at once. You choose which one is in drive 8.

To mount several disks:

- Pick several images in **Mount disk images (D64, G64)…**, or
- drop several images on the window, or
- click the **+** in the **Disk** section's head to mount more beside the ones there.

Mounting one disk also mounts the release's next sides from its folder (see
[A disk's other sides](#a-disks-other-sides)). When you pick several images, only those are mounted.

With more than one disk mounted, the **Disk** section shows a button for each, numbered:

- Click a number to put that disk into drive 8. The lit button is the one in the drive.
- Click **Next** to put the next disk in. After the last comes the first.
- Right-click a number to put that disk in, or to take it out of the disks mounted.
- Press `Alt+N` for the next disk, and `Alt+Shift+N` for the one before.

The eject button in the section's head takes every disk out.

Tapes work the same way: the **+** in the **Tape** section's head adds tapes, and the numbered buttons and **Next** put
one in the datasette. The command palette has **Next tape into the datasette**.

The same buttons are over the C64's screen while you debug, so you can turn the disk when the program asks. See
[the debugger](08-debugger.md).

### A project's disks and tapes come back

A project remembers the disks and tapes that were mounted, and which file came from where. When you open the project
again, from the start screen or with **Open project…**, Mimir mounts them again, as they were. A notice says what was
mounted.

This works for images you picked in a dialog on this computer. Images you dropped on the window are not remembered.
If an image has moved, Mimir says so; mount it again from its new place with **Mount disk images (D64, G64)…**.

## Cartridges (.crt)

Mimir opens cartridge images in VICE's CRT format. Cartridges for other machines than the C64 are not opened.

To open one, click **File**, then **Open a cartridge (.crt)…**, or drop the image on the window. A project holds one
cartridge, so a cartridge is never added to a project with other files: it takes the place of what is open, as
[What happens to your project](#what-happens-to-your-project) says.

Every bank is in the listing, one after the other. Each bank has its own addresses, so an address in a bank is written
with the bank's number first: `3:$8000` is `$8000` in bank 3. **Go to** (`Ctrl+G`) takes `3:8000`.

The **Explorer** shows the **Cartridge** section, with the cartridge's name and type, and its banks:

- Each row is a bank, with its number, the addresses of its chips and its size. The bank the C64 starts in is marked.
- Click a bank to go to it in the listing.
- The **+** adds a bank that is not in the project yet. The **×** leaves a bank out: the export then takes it from the
  cartridge as it is.
- **All banks in one .asm** writes every bank in one source, which builds the whole cartridge by itself. Off, there is
  a source for each chip and one for the image.

The export and Build & Run build the whole `.crt` again. See [Export, build and run](07-export-build.md).

To write a cartridge of your own, see [Building a cartridge](10-assembler.md#building-a-cartridge).

If the image is cut short or its header is wrong, Mimir puts it right as it opens it. A notice says what was wrong,
and the **Cartridge** section says **Repaired when it was opened:**.

## VICE snapshots (.vsf)

A VICE snapshot holds a running C64: its memory and the state of its CPU. It is a good way to get a program that has
already loaded and unpacked itself. In VICE, save one with **Snapshot** in its menu.

Open it with **File**, then **Open a VICE snapshot (.vsf)…**, or drop it on the window. Mimir takes the memory from
`$0200` to the end as one file, and analyses it like a program:

- The listing opens at the line where the CPU was when VICE saved the snapshot.
- The analysis traces from there, and from the interrupt routines the vectors point to.
- If a BASIC line with `SYS` is at `$0801`, the `SYS` address is the program start.
- The **Program start** section in the **Explorer** shows the snapshot's PC as well.
- The overview's **Snapshot screen** card shows the screen as VICE showed it, and the **Graphics** tab draws the
  graphics in the snapshot's own colours.

The zero page and the stack are left out, so the zero-page variables get names as usual. If the program has code
there, turn on **Include the zero page and the stack** on the **Analysis** page of Settings. It applies to the next
snapshot you open.

Build & Run starts the snapshot again as it was saved, with the program you built in its memory. See
[Export, build and run](07-export-build.md).

If the snapshot still holds packed data, the analysis says so, and **Unpack** lets Sindri go on from where the snapshot
stopped. See [Unpack and pack](06-unpack-pack.md).

### The VICE quicksave

VICE saves a quicksave snapshot when you press `Alt+F11` in it (**Snapshot → Quicksave snapshot**). Mimir watches for
it, and opens each new quicksave by itself, analysed like a program. `Ctrl+Z` goes back to what you had.

The **VICE quicksave** section in the **Explorer** shows when the latest one was saved, and has:

- **Open the latest quicksave** (`F9`) — opens the newest one now.
- **Open new quicksaves automatically** — turn it off to open them only when you ask.
- The quicksaves Mimir keeps: the newest five, and your favourites. Click a name to open it. The star makes it a
  favourite, which stays. The pencil names it. The arrow saves it, as a `.vsf` file, in a folder of your own.

Mimir looks for the quicksave where VICE writes it. To use another file, set **VICE quicksave snapshot** on the
**VICE & music** page of Settings.

## Loaders the analysis recognises

The analysis looks for loaders in the program itself: the code that loads the next part from disk or tape. The
**Loaders** section of the **Explorer** opens by itself when it finds one. For each loader it shows:

- the loader's name, marked **by its traits** when Mimir knows it by what it does rather than by its code,
- how it loads,
- its parts, with their roles: the part on the C64, the drive code, a drive command, the installer, a tape loader or a
  KERNAL `LOAD`. Click a part to go to it in the listing.

If the program is packed, its loader is packed with it, and the section says so. Unpack it first.

Mimir knows, among others:

| Kind | Loaders |
| --- | --- |
| Demo loaders | Spindle, Bitfire, BoozeLoader, Sparkle, Krill's loader, the Covert Bitops loader, DLoC's loader, IFFL. |
| Publishers' disk loaders and protections | Ocean, US Gold, EA's Pirate Slayer, Para-Protect, Disk-Speed, TurboDisk, SSI, Kwik-Load, Mindscape, Interplay, SubLogic, Westwood, Software Turbo and others. |
| Freezer cartridges | The fast loaders and copiers of Action Replay and Super Snapshot. |
| Tape loaders | The formats in [Tape loaders Mimir reads](#tape-loaders-mimir-reads). |

A fast loader Mimir does not know by name is still found, as a fast loader. Its drive code is in the **Drive code** tab.

## The analysis overview

After each load, when the analysis is done, Mimir shows an overview of what it found, with links to each part.

<!-- shot: open-overview
setup: Quick work with the overview on; fixtures/prg/packed-demo.prg opened; waits for the Packed card
area: the Analysis overview
-->
![The analysis overview of a packed program](images/open-overview.png)

1. The files analysed, with their addresses and size, and how long the analysis took.
2. A map of the blocks, in their colours. Click it to go to that place in the listing.
3. **Open** — the **Listing**, the source, **Graphics**, **Memory**, and **Drive code** when there is some.
4. **Packed** — the program is packed. **Unpack** unpacks it.
5. **Program start** — where the program starts, and how Mimir knows.
6. **Blocks** — how many blocks of each type, and how many bytes.
7. **Show this overview when a file is opened** — turn it off to skip the overview.
8. **Go on in** — **Debug** (`Ctrl+F5`) runs the program in the debugger, **Assembler** makes an Assembler project of
   the program's source and shows its code there (as **File → Continue in the Assembler…**), **Re-assembler** goes to
   the listing.

### What the overview shows

The overview has a card for each thing the analysis looks for. Some cards are shown only when there is something in
them, such as **Packed** or **Known routines**; the others say so when the analysis found nothing.

| Card | What it says |
| --- | --- |
| **Looking for packing** | Sindri is running the program to see whether it unpacks itself. |
| **Packed**, **Maybe packed** | The program is packed. **Unpack** unpacks it; a link goes to the decruncher. |
| **Not packed** | Sindri ran the program and nothing unpacked itself. |
| **Packing not checked** | Sindri could not run the program, so whether it is packed is not known. |
| **Animation data** | The file is animation data, not packed: there is nothing to unpack. |
| **Snapshot screen** | The screen of a snapshot, as its VIC-II had it. Click it to see it in **Graphics**. |
| **Snapshot PC** | Where the CPU was, and its registers. |
| **Program start** | The start address, and how Mimir knows it (a BASIC `SYS`, the load address, one you set). |
| **Loaders** | The loaders found, with their parts. |
| **Problems** | Errors, warnings and tips, with a link to the **Problems** tab. |
| **Blocks** | Each block type, with its count and size. A click shows them in the **Blocks** view. |
| **Code** | Instructions, routines, labels, undocumented opcodes, self-modifying code, interrupt handlers. |
| **Known routines** | Routines you named in other projects, found here too. **Name all** gives them those names. |
| **Decryption loops** | Loops that change bytes with a key: decryption, most likely. A script decrypts them. |
| **Scripts that fit** | Scripts in your library whose routines this program has. **Add** copies one into the project. |
| **Graphics** | Sprites, characters, bitmaps and screens, and the VIC bank. |
| **Music** | SID music, with its init and play addresses. **Play** plays it. |

Every link closes the overview and goes where it says. Click outside the overview, press `Esc` or click **Close** to
close it.

### Showing it or not

The overview opens after you open a file. It does not open when you open a project, load the showcase demo or start
Mimir again.

To turn it off, clear **Show this overview when a file is opened** at the foot of the overview, or **Show an overview
of the analysis when a file is opened** in Settings → **General**. To see it again at any time, click the
**Analysis overview** icon in the title bar, or run **Show the analysis overview** from the command palette.
