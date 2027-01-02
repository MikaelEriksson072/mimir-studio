# The file manager

The **Files** window is a two-pane file manager, made for the files a C64 user moves around every day. Each side
shows a place: a folder of this computer, a folder of a C64 Ultimate on your network, or a disk image, tape or archive
that you go into as if it were a folder. You copy and move files between the two sides, make new disk images, draw
directory art, pack programs with Brokkr and unpack them with Sindri, and open what you find in Mimir. Use it when you
put a game on a disk image, take the files off a disk, change the disk in your C64 Ultimate's drive or tidy up a folder
of downloads.

## Opening the Files window

Press **Files** in the title bar, pick *Files: the file manager …* in the command palette, or press **Disk tools…** on the
start screen. The window opens over Mimir; it remembers the places both sides showed the last time, how C64 files are written out, your favourites and how
Pack and Unpack were last set.

The first time, the left side shows your C64 Ultimate (when its address is set) or **This PC**, and the right side
**This PC**, the list of your drives.

To close the window, press its **×**, press `Esc`, or click outside it. `Esc` first closes a dialog that is open in the
window; while a job is working, the window stays open.

## The window

<!-- shot: files-window
setup: a folder with five of the fixtures' programs and mimir-demo.d64 in it; Files in the title bar; the left side in that folder, the right side inside mimir-demo.d64; moved-demo.prg and packed-demo.prg marked (Insert), the cursor on raster-demo.prg
area: the whole Files window
callouts:
1. the command row (F5 Copy … Out of an image as)
2. the left side's Go to… list
3. the star beside the Go to… list
4. the left side's Filter field
5. the right side's breadcrumbs (mimir-demo.d64)
6. the column headings Name, Size, Kind, Date
7. the right side's status line (its name, ID and blocks free)
8. the line of keys at the bottom of the window
-->
![The Files window: a folder of programs on the left, two of them marked, and the files of a D64 image on the right](images/files-window.png)

1. **The command row** — the commands, each acting on the side you are in (see [Commands](#commands)).
2. **Go to…** — the places a side can jump to: the C64 Ultimate, your drives, the project's folder, Desktop,
   Documents, Downloads and Home, and your [favourites](#favourites).
3. **The star** — makes the place this side shows a favourite (`Ctrl+D`), or takes it out again.
4. **Filter** — narrows the side to the names that have what you type in them. The picture button after it, **Show only
   pictures**, hides every file but the pictures **Convert…** takes; folders stay, so you can look for them. It stays on
   from folder to folder until you press it again.
5. **The breadcrumbs** — where the side is. Click a part to go back to it, or right-click it to copy its path. The
   copy button at the end of the row copies the path of the place the side is in (`Ctrl+Shift+C`).
6. **The columns** — a click sorts by that column, a second click sorts the other way.
7. **The status line** — how many entries the side has (or how many are marked, and their size) and what the place
   is: a disk image's name, ID and free blocks, a drive's free space, or the C64 Ultimate's address.
8. **The keys** — a reminder of the keys. While a job works, this line shows its progress and a **Stop** button.

Beside the Go to… list each side also has **Up one level** (`Backspace`), **Read again** (`Ctrl+R`), **Go to a
path** (`Ctrl+L`) and **Same place as the other side** (`=`). The side you are in has a lit frame; `Tab` moves to the other side.

### What the columns show

| Column | A file of a folder | A C64 file in an image |
|---|---|---|
| **Name** | the file's name | the C64 name, in a fixed-width font |
| **Size** | its size (`B`, `KB`, `MB`) | its blocks, as the directory says (`12 bl.`) |
| **Kind** | `Folder`, `D64: a 1541 disk`, `PRG file` … | `PRG`, `SEQ`, `USR`, `REL`, `DEL`; `*PRG` for a file never closed, `PRG<` for a locked one; `Sub-directory` and `Partition` (a D81's) |
| **Date** | when it was last changed | where it loads (`$0801`) |

Folders always come first. In a disk image the rows start in the directory's own order; a third click on a heading
gives that order back. Point at a C64 file to see its size in bytes and its load address.

A disk with directory art (a name with PETSCII graphics in it) has its names drawn with the C64's own characters, in rows
that join, so the picture looks as it does on a C64. It needs VICE's character ROM (Settings → Toolchain → VICE);
without it the names are text, with a dot for each graphics character. Sorted or filtered, the picture falls apart:
the directory's own order puts it together again.

A side draws at most 3000 rows: in a bigger folder, narrow it with the filter. In the filter, `Esc` empties it and
`Enter` or `↓` takes you back to the list.

## Moving around and marking

Click a row to put the cursor on it, double-click it to go into it (or open it). The keys:

| Key | What it does |
|---|---|
| `↑` `↓` | move the cursor (with `Shift`: mark the rows on the way) |
| `PageUp` `PageDown` | move 15 rows |
| `Home` `End` | the first row, the last row |
| `Enter` | go into a folder, a disk image, a tape, an archive or a sub-directory; on a program, a source, a `.sid`, a SidTracker song or a picture of Paint's: open it in Mimir; on a picture of this computer's: convert it |
| `Backspace` | up one level, with the cursor on the place you came from |
| `Insert` or `Space` | mark or unmark the row, and move down |
| `Ctrl+A` | mark every row |
| `Ctrl+click` | mark or unmark one row |
| `Shift+click` | mark the rows from the cursor to the row clicked |
| `Tab` | the other side |
| `Ctrl+R` | read the place again |
| `Ctrl+L` | go to a path you type |
| `=` | go to the place the other side is in |
| `Ctrl+Shift+C` | copy the path of the place to the clipboard |
| `Ctrl+D` | make the place a favourite, or no longer one |

With nothing marked, a command takes the row the cursor is on. With rows marked, it takes the marked rows.

Right-click a row for a menu of its commands. On a marked row the menu is for all the marked rows; on any other
row it is for that row alone.

**Go to a path** (`Ctrl+L`) asks for a folder. On this computer type `C:\…`; a path that starts with `/` is the C64
Ultimate's (`/Usb0/games`).

**Same place as the other side** (`=`, or the button with that sign) takes the side you are in to the place the other
side shows, so you find your way to a folder once and not twice. It works for a folder of this computer or the C64
Ultimate, and inside a disk image or a tape too. The other side stays where it is.

**Copy the path** (`Ctrl+Shift+C`, or the copy button at the end of the breadcrumbs) puts the path of the place on
the clipboard: a folder's path on this computer, the C64 Ultimate's path (which Go to a path takes back), and inside
a disk image or a tape the path of the image's own file. Right-click a part of the breadcrumbs to copy that part's
path.

### Seeing a picture

Click a picture once, and it is shown small in a corner of the side, with its name and what it is. It goes with the
cursor, so with `↑` and `↓` you can look through a folder of pictures.

<!-- shot: files-preview
setup: Files; the left side in a folder with sunset.png; a click on sunset.png
area: the left side
callouts:
1. the picture clicked
2. the picture shown small, its name and its size
-->
![The left side of the Files window: the cursor on a picture, and the picture shown small in the lower corner](images/files-preview.png)

1. **The picture's row** — one click is enough. Two clicks open [Convert picture](#converting-pictures) as before.
2. **The picture** — shown small. A click on it puts it away; a click on its row shows it again. When the row is at the
   foot of the list, the picture is in the upper corner.

These are shown:

- the pictures of this computer's that **Convert…** takes: PNG, JPEG, GIF, BMP, WebP, SVG, TIFF, IFF and the others;
- C64 pictures, as a C64 shows them: Koala Painter, Advanced Art Studio, Art Studio, Doodle!, FLI, AFLI, Gunpaint,
  Funpaint 2 and Drazlace. One that is not packed is known by its length and where it loads too, so it is shown when it is a program
  in a disk image or a `.prg` under any name. The two frames of an interlaced picture are shown mixed;
- Mimir's own pictures of characters (`.mchr`) and of sprites (`.mspr`).

A file that has a picture's name but cannot be shown says why. A picture larger than 16 MB is not read for this, nor one
larger than 1 MB on the C64 Ultimate, which would have to be fetched over the network.

## Copying and moving

1. Show the place the files come from on one side and the place they go to on the other.
2. Mark the files (or put the cursor on one).
3. Press **Copy** (`F5`) or **Move** (`F6`).

You can also drag rows to the other side: a drag copies, a drag with `Shift` held moves.

What happens depends on where the files come from and go to:

| From → to | What happens |
|---|---|
| folder → folder | files and folders with all that is in them: this computer to this computer, to and from the C64 Ultimate, and on the C64 Ultimate. A move on the same disk is a rename |
| folder → disk image or tape | the file becomes a C64 file. `.prg`, `.seq`, `.usr` and `.del` give its type and are taken off the name; any other file becomes a PRG with its whole name. A name longer than 16 characters is cut (you are told). A PC64 file (`.p00`, `.s00`, `.u00`) goes in with the C64 name kept in it, byte for byte, and a relative file (`.r00`) with its record length. A folder goes into a D81 as a sub-directory with all that is in it; no other image takes one. Another image does not go in |
| disk image or tape → folder | `NAME.prg` (`.seq`, `.usr`; a D81's sub-directory becomes a folder, a partition `NAME.cbm`, and a relative file is always a PC64 `.r00`, which keeps its record length); or, with **Out of an image as** set to *PC64 (.p00)*, a `.p00` (`.s00`, `.u00`) file, which keeps the name's own bytes. A second file with the same name gets ` (2)` |
| image → image | the file with its name's 16 bytes as they are, its lock (`<`) and a relative file's records; from D81 to D81 whole sub-directories and partitions too |

**Out of an image as**, at the right of the command row, picks how a C64 file is written into a folder: *name.prg* or
*PC64 (.p00)*. Use PC64 when the names have graphics characters or other bytes a PC file name cannot hold.

### When a name is there already

A **copy** (`F5`) never touches what is there: it gets `_copy` in its name, and Mimir says so. `game.prg` becomes
`game_copy.prg`, the next one `game_copy2.prg`; a folder `games` becomes `games_copy`. In a disk image or a tape
archive `GAME` becomes `GAME_COPY`, and a long name is cut to keep within 16 characters (on a `.tap` the underscore
is a space). To replace the file that is there, delete it first (`F8`), then copy.

Before a **move** (`F6`) writes anything, the window asks: *… is there already* (or *n of them are there already*), with
**Write over**, **Skip those** (or **Leave it** when all of them are there) and **Cancel**. Nothing is done until you
answer.

A move takes away only what really arrived: into a disk image, the file is read back and compared before the original
is removed.

### Progress and Stop

A job shows what it is doing on the bottom line (*Copying name (3 of 12)…*) with a progress bar. **Stop** stops after
the file that is on its way; what is done stays done. Toasts then say what was done and what was not.

## Disk images, tapes and archives

A disk image (`.d64`, `.d71`, `.d81`, `.g64`), a tape (`.tap`), a tape archive (`.t64`) or a Lynx archive (`.lnx`) is
a place of its own: `Enter` goes into it as into a folder, on this computer or on the C64 Ultimate. The status line
then shows the disk's name, ID and free blocks, and says *read only* when it cannot be changed (point at it to see
why).

What can be changed in each:

| Kind | What can be changed |
|---|---|
| D64, D71, D81 | everything: files in and out, renamed, the disk's name and ID, the order of the directory |
| G64 | the same, through its sectors: a changed sector is written where it was, so the rest of the track (a copy protection's bits) stays as it was. If a sector cannot be written, the change is refused |
| T64, LNX | written again with the files they then hold (a T64 holds programs only; an LNX with REL files is not rewritten) |
| TAP | only a tape made wholly of files in the KERNAL's own format, read without errors (a tape made here is one). A turbo tape is read only: you can copy its files out, and the status line says why |

Files are laid out on a disk as a 1541, 1571 or 1581 lays them out, so a disk changed here is a disk like any other.

### Sub-directories on a 1581 disk

A D81 can have sub-directories: a part of the disk, whole tracks long, with a directory of its own. They show as rows of
the kind *Sub-directory* with a folder icon.

- **To make one**, go into the D81 and press **New folder** (`F7`). Give it a name (16 characters at most) and a size
  in tracks, from 3 up to the longest run of free tracks the disk has; the dialog tells you how many blocks that is
  (*200 blocks of the disk: 160 for files*, as the first track holds the sub-directory's own directory). The size is
  fixed once it is made.
- **`Enter`** goes into it and the breadcrumbs show the way (`disk.d81 › GAMES › DEEP`); **`Backspace`** goes up with
  the cursor on it. The status line shows the sub-directory's own name, ID and free blocks.
- Everything that works in a disk image works in a sub-directory: files in and out, between two directories of the
  same image (the two sides can each be in one), renaming, **Edit directory…** and **Validate**.
- **Copy** and **Move** (`F5`, `F6`) take a whole sub-directory, with the sub-directories in it: to another D81 or
  another directory of the same one (as it was: the order, the directory art, the locks), or to a folder, where it
  becomes a folder. A folder copied into a D81 becomes a sub-directory, just large enough for what is in it (3 tracks
  at least). To have room for more files later, make a larger one with `F7` first and copy the files into it.
- A copy has as many tracks as the original. If the disk has no free run that long, it gets as few as its files need,
  and if there is no room for that either, nothing of it is copied and Mimir says how many tracks it takes. A move
  takes the original away only when all of it arrived; one with directory art stays when it is moved to a folder, which
  has no place for the drawn lines.
- **Format (empty it)…** in the right-click menu empties a sub-directory.
- **Delete** (`F8`) on a sub-directory removes it with everything in it (the question says so) and gives its blocks
  back to the disk.

In a D64 or another kind of image, **New folder** tells you that only a 1581 disk has sub-directories.

### Partitions on a 1581 disk

A partition is a run of blocks that no file is put in, for a program that reads and writes sectors itself. (A
sub-directory is a partition too, one that has been formatted.) It shows as a row of the kind *Partition*; **Info** says
where it is.

- **To make one**, press `F7` in a D81 and set **Kind** to *Partition*. Give its size in blocks, and, if it must be at a
  certain place, the track and sector it starts at (`1/0` keeps the files off a boot sector). What is on the blocks
  stays as it is.
- **Copied** to a folder it is a `.cbm` file: its blocks, 256 bytes each. A `.cbm` file copied into a D81 is a partition
  again.
- **Format as a sub-directory…** in the right-click menu makes a sub-directory of one that has 120 blocks or more and
  covers whole tracks. What it held is gone.

### Relative and GEOS files

A relative file (`REL`) is copied between disks with its record length and new side sectors, and out to a folder as a
PC64 `.r00` file. In a D64 or a D71 it can have 720 blocks of records; in a D81 as many as the disk holds.

GEOS files keep all their sectors when a disk is validated and give them back when they are deleted, but they are not
copied whole: a file of records (VLIR) is not copied at all, and any other without its icon, so a move leaves it where
it was.

An image of 81, 82 or 83 tracks is read like any D81. Files are written on tracks 1 to 80, the ones the 1581's own
directory of free blocks has.

## Commands

The command row, from left to right:

| Button | Key | What it does |
|---|---|---|
| **Copy** | `F5` | copies what is marked to the other side |
| **Move** | `F6` | moves it to the other side: copied, then taken away here |
| **New folder** | `F7` | a new folder here; in a D81, a new sub-directory or partition |
| **Delete** | `F8` or `Delete` | removes what is marked, after asking |
| **Rename** | `F2` | another name for the row under the cursor |
| **New disk…** | | a new, empty disk image, tape or archive in this folder |
| **Edit directory…** | | the directory art editor for the disk this side is in, or the disk image under the cursor |
| **Info** | | what the row under the cursor is; in a disk image with nothing under the cursor, what the image is |
| **Pack…** | `Alt+F5` | packs programs with Brokkr ([Packing and unpacking](#packing-and-unpacking)) |
| **Unpack…** | `Alt+F9` | unpacks programs with Sindri |
| **Convert…** | `Alt+F6` | makes pictures of this computer's C64 pictures, sprites or characters ([Converting pictures](#converting-pictures)) |
| **Open in Mimir** | | opens the files in Mimir, each as what it is ([Opening files in Mimir](#opening-files-in-mimir)) |
| the C64 Ultimate's button | | runs, starts, plays or mounts the file on the C64 Ultimate ([The C64 Ultimate](#the-c64-ultimate)) |
| **Out of an image as** | | how C64 files are written into a folder: *name.prg* or *PC64 (.p00)* |

### Delete

The question says where the files go: on this computer they go to the **Recycle Bin**; on the C64 Ultimate and in a
disk image they are gone for good. Press **Remove** to go on.

### Rename

On this computer and the C64 Ultimate a name is any name a file can have. A C64 file's name is 16 characters at most,
typed as on a C64; its graphics characters are drawn in [Edit directory](#directory-art).

### New disk…

**New disk…** works in a folder (not inside an image). Pick its **Kind**:

| Kind | What it is |
|---|---|
| D64 | a 1541 disk, 664 blocks |
| D71 | a 1571 disk, 1328 blocks |
| D81 | a 1581 disk, 3160 blocks |
| T64 | a tape archive |
| TAP | a tape, in the KERNAL's own format |
| LNX | a Lynx archive |

Then give the file's name (the extension is added), and for a disk its name (16 characters) and its two-character ID,
or for a T64 the archive's name. **Make it** makes it empty, with the cursor on it: `Enter` goes into it.

### Info

**Info** shows what a row is. For a C64 file: its kind, its blocks (as the directory says), its bytes, where it
loads, the name's bytes in hex, whether it is closed and locked, and the image it is in. For a file of a folder: its
size, when it was changed, its path and whether it is on this computer or the C64 Ultimate. For a disk image with
nothing under the cursor: its kind, name, ID, files, free blocks and whether it can be changed.

## Favourites

Places you come back to can be favourites. They are listed in the **Go to…** list of **both** sides, in a group
*Favourites*.

- **The star** beside the Go to… list (or `Ctrl+D`) makes the place the side shows a favourite. When the place is
  one already the star is filled, and a click takes it out again.
- In the Go to… list, *★ Add this place to the favourites* does the same, and **Edit favourites…** opens the list.
- **Edit favourites…** renames a favourite, moves it up or down and takes it out of the list (the folder itself is not
  touched). Nothing is kept until you press **Save**.

A favourite can be a folder on this computer or on the C64 Ultimate, a disk image or a tape (gone into), or a 1581
sub-directory. It is named after its place; when another favourite has that name already, the folder it is in comes
first (`tools › demos`). Mimir keeps 40 favourites at most. A favourite that is no longer there is said to be, and the
side stays where it was.

## Files dropped from Windows

Drag files from Windows' File Explorer onto a side of the Files window: the side goes to the **folder the file is
in**, with the cursor on the file (several files: all of them marked). A folder dropped is gone into. Dropped beside
the sides, the files go to the side you are in. Nothing is opened in Mimir behind the window.

Files dropped on Mimir's own window open as they always do. The next time you open Files, the side that shows this
computer starts in the folder of the dropped file, with the cursor on it; Mimir's own file dialogs for that kind of
file open in that folder too.

## The file picker

Where Mimir asks for a file to open, mount or save, it shows one side of this window as its file picker, with the kind of
file asked for set as the filter and the favourites of both sides in its Go to… list. See
[The file picker](02-opening-files.md#the-file-picker).

## Opening files in Mimir

**Open in Mimir** opens the files under the cursor (or marked) in Mimir, each as what it is, and closes the window.
`Enter` (or a double-click) on a program, a source, a `.sid`, a SidTracker song or a picture of Paint's does the same. Point at the button
to see what the file under the cursor will be opened as.

| The file | Opens as |
|---|---|
| `.prg`, a picture's file (`.koa`, `.kla`, `.art`, `.ocp`, `.dd` …), a file with no or an unknown extension, a PRG in a disk image | a program, analysed in the re-assembler |
| `.p00` (PC64) | the program in it, under its C64 name |
| `.sid` | the music, where the file loads it, with *init* and *play* as entry points |
| `.vsf`, `.crt` | the snapshot, the cartridge |
| `.d64`, `.g64`, `.tap`, `.t64` | put in Mimir's drive or datasette |
| a source (`.asm`, `.s`, `.inc` …) on this computer | the Assembler, with the project it belongs to |
| a text file (`.txt`, `.bat`, `Makefile` …) on this computer | the Assembler, when it is in an Assembler project's folder |
| `.mimir`, `.json` | the project |
| `.mtrk`, `.mins` | a song in [SidTracker](17-sidtracker.md), an instrument put in the song that is open there |
| `.mpnt`, `.mchr`, `.mspr`, `.spr` | a picture in [Paint](18-paint.md) ([below](#pictures-in-paint)) |
| `.d71`, `.d81`, `.lnx`, a SEQ, USR or REL file, an archive, a program for Windows, a document | not opened: a message says why |

- **A program** is analysed without a project, and the [analysis overview](02-opening-files.md) opens when the
  analysis is done, even if the overview is turned off in Settings. If an Assembler project is open, it is closed
  first (saved as it is), and a message says so.
- **A program in a `.d64` or a `.g64`** comes with its disk: the disk is mounted in drive 8 and the program opened
  as a file of it, as the Explorer's Open does, so a run in Mimir's C64, Debug and Build & Run have the disk in the
  drive and the project remembers it. A disk that is in drive 8 already stays as it is; one mounted beside it goes
  into drive 8.
- **A source** opens the Assembler project it belongs to: Mimir looks for a project file in the file's folder and up
  to three folders above it. When there is none, the file's folder becomes an Assembler project. A re-assembler's
  project folder is not taken for one: you are told why. A source on the C64 Ultimate or in a disk image is copied
  into the open Assembler project.
- Files of different kinds marked together are not opened: a message says what each kind does, so that you can open
  them one kind at a time. At most 16 files open at once.

### Pictures in Paint

Right-click a picture and choose **Open in Paint** to draw on it in [Paint](18-paint.md). That goes for C64 pictures (**Open in
Mimir** takes them for programs), for characters and sprites, and for a PNG, a JPG or a GIF, which Paint converts first.
Several pictures marked become the frames of one.

See [the Assembler](10-assembler.md) and [opening programs, disks and tapes](02-opening-files.md) for what comes next.

## The C64 Ultimate

A side shows a C64 Ultimate when you pick *C64 Ultimate* in its Go to… list (the list shows the address set, or *no
address is set*). Mimir reaches it over **FTP** at the address of its settings (the C64 Ultimate window, or
Settings → Toolchain → C64 Ultimate), with the device's network password. See [C64 Ultimate](13-c64-ultimate.md) for
setting it up.

- **No address yet:** the side says so and has **C64 Ultimate window…** and **Find on the network**. A search lists
  each device that answers, with its address and whether it has a network password: click one to use its address.
- **The wrong password:** the side says so, and where to set it. **Try again** reads the place again.
- The device's folders work as this computer's: copy and move, new folders, rename, delete, go into disk images. A
  disk image on the device is read whole, changed and written back whole, so what the C64 wrote to a disk in its drive
  meanwhile is read, not written over by an old copy. If a file changed since it was listed, the request is refused
  with *… has changed since it was listed* and the side is listed again.
- An empty file cannot be sent to the device.

### The C64 Ultimate's button

The last button of the command row sends the file under the cursor to the C64 Ultimate. Its name says what it does:

| The file | The button | What happens |
|---|---|---|
| a program (a PRG, `.prg`, `.p00`) | **Run on the Ultimate** | the C64 is reset, the program put in its memory and started with RUN |
| a cartridge (`.crt`) | **Start on the Ultimate** | the cartridge is started |
| music (`.sid`, `.mod`) | **Play on the Ultimate** | it plays on the device |
| a disk image | **Into the Ultimate's drive A (8)** | the disk is put in drive A of the C64 Ultimate |

The number in brackets is drive A's device number on the C64's serial bus, as the device says it; *(8, off)* means
drive A is switched off on the device (switch it on in the C64 Ultimate window). Inside a disk image with no such file
under the cursor, the button puts the image itself in drive A.

A disk image that is **on the device** goes into the drive as the file itself, so what the C64 saves on the disk is
written to that file. A disk image from **this computer** is sent as a copy: your file is not changed.

## Directory art

What `LOAD"$",8` and `LIST` show of a disk is its directory: one line for each entry, with its blocks, its name and its
type. **Edit directory…** lets you draw in it: lines of PETSCII graphics between the files, the files where the picture
wants them, names made of any bytes, and the disk's own name and ID.

To open it, go into a disk image (a D64, D71, D81 or G64, or a 1581 sub-directory) and press **Edit directory…**, or
put the cursor on a disk image and press it there.

<!-- shot: files-dirart
setup: Files; the right side inside mimir-demo.d64; Edit directory…; + Line… → A rounded box's top (it goes under the disk's name), the last entry picked and + Line… → A rounded box's bottom; Entry 1 picked
area: the directory art editor (the whole Files window)
callouts:
1. As a C64 lists it
2. ▲ Up (▼ Down beside it)
3. the + Line… list
4. the list of the directory's entries
5. Text to add as lines, with Add as lines
6. the cells of the name's bytes
7. the PETSCII characters
8. Save to the disk
-->
![The directory art editor: a rounded box's top and bottom added round the files, the top line picked and its bytes shown](images/files-dirart.png)

1. **As a C64 lists it** — the directory as `LIST` shows it, drawn with VICE's character ROM, so that a name with
   control codes in it looks as it will. Click a line to pick its entry.
2. **▲ Up**, **▼ Down** — move the entry picked (`Alt+↑`, `Alt+↓`).
3. **+ Line…** — adds a ready line under the entry picked: *A line*, *Equals signs*, *Dashes*, *Stars*, *A line at the
   bottom*, *A line at the top*, *Chequered*, a box's top, sides and bottom, a rounded box's top and bottom, or *An
   empty line*. **Duplicate** adds a line with the same name, **Remove** (`Delete`) takes a line away.
4. **The entries** — the disk's name, its ID, then every entry: its blocks, its name in PETSCII, its type. An entry
   with a file behind it has a file icon; the others are lines.
5. **Text to add as lines** — type a text and press **Add as lines**: each line becomes an entry, 16 characters long,
   *Centred* or not.
6. **The cells** — the 16 bytes of the name picked (5 for the ID), each with its character and its hex value.
7. **The PETSCII characters** — click one to write it at the caret.
8. **Save to the disk** — writes the directory to the disk image. Nothing is written before.

A **line** is an entry with no file behind it: a DEL of 0 blocks. A line can be removed here; an entry with a file
behind it is removed in the file manager (`F8`), which also gives its blocks back.

### Typing a name

Click the cells and type. A letter is written as its capital; with `Shift` it is the graphics character on that key.
`Shift+Space` is the shifted space (`$a0`) a name ends at. `←` `→` `Home` `End` move the caret, `Backspace` and
`Delete` take a character out, `↑` `↓` go to the entry above or below. Below the cells:

- **Centre** puts the name in the middle of its 16 characters;
- **Clear** makes it empty (all shifted spaces);
- **Fill to the end** repeats the character at the caret to the end.

For an entry you also set its **Type**, its **Blocks** (the number the listing shows, whatever the file takes),
**Locked <** and **Closed**. Changing a file's entry changes only what the listing shows: the file's bytes are not
touched, and LOAD finds the file by its name as written here.

### After the name's end

A 1541 ends a name at its first shifted space (`$a0`) or quote, where it puts the closing quote, and lists what stands
after it with bit 7 cleared: a frame's `$c2` after the name's end is listed as `B`, not as a bar. The disk's ID stands
outside the quotes, where `LIST` takes a byte with bit 7 for a BASIC word.

The editor handles this for you: a graphics character typed after the name's end (or in the ID) is written as its
twin from `$60`–`$7f`, which looks the same and is listed as it is. When a disk made elsewhere has characters that
are listed as other ones, a box under the cells says which, the cells and the entry are marked, and two buttons fix
it:

- **Keep the shapes** — the same shapes from `$60`–`$7f`; the name ends where it did.
- **Spaces in place of $a0** — the shifted spaces before the last character become spaces, so the whole name is the
  name. LOAD then wants the whole name, or its start and a `*`.

### Saving and checking

| Button | What it does |
|---|---|
| **Lower case set** | the picture and the characters in the lower case set (the same bytes, other shapes) |
| **Undo** | takes the last change back (`Ctrl+Z`, 200 steps) |
| **Revert** | the directory as it is on the disk |
| **Validate** | works out the disk's BAM again from its files, as the drive's V command does: sectors no file has are freed, a file never closed is taken out. Lines stay. Save or revert first |
| **Save to the disk** | writes the directory |
| **Files** | back to the file manager (`Esc`) |

The head says how many entries the directory has room for. Leaving with changes not saved asks: **Save and go back**,
**Discard them** or **Keep editing**.

## Packing and unpacking

**Pack…** (`Alt+F5`) packs programs with [Brokkr](06-unpack-pack.md), Mimir's cruncher, into self-extracting files.
**Unpack…** (`Alt+F9`) unpacks packed programs with [Sindri](06-unpack-pack.md), Mimir's unpacker. Both take the
programs among the rows marked (or the row under the cursor): a PRG in a disk image or a tape, or a `.prg` or `.p00`
file in a folder, on this computer or on the C64 Ultimate. On anything else the buttons are off.

To pack a program:

1. Put the cursor on it (or mark several).
2. Press **Pack…** (`Alt+F5`) and pick the format and the effort.
3. Pick where it is written and, if you like, its name.
4. Press **Pack**. A report says what each file became.

<!-- shot: files-pack
setup: Files; the left side in a folder with raster-demo.prg, charset.prg ($3800) and music.prg ($c000), the right side inside mimir-demo.d64; the three marked (Ctrl+click); Pack…; Makes set to One file of all 3
area: the Pack with Brokkr dialog
callouts:
1. Makes
2. the list Order of the programs
3. Order by load address
4. Format
5. Effort
6. Starts with, after decrunching
7. Written
8. Name of the file written
-->
![The Pack with Brokkr dialog: three programs that load at different addresses, to be packed into one file](images/files-pack.png)

1. **Makes** — with two or more programs: *A file for each program*, or *One file of all n: loaded together, one
   started*.
2. **Order** — with one file of all: the order the programs are put in memory. Drag a row, or use its arrows.
3. **Order by load address** — the program that loads lowest first.
4. **Format** — *Exomizer's format: quick to decrunch*, *Brokkr's own: the smallest, slow to decrunch*, *Brokkr's fast:
   larger, the quickest to decrunch*, or *Auto: each of the three tried, the smallest taken*.
5. **Effort** — *Fast*, *Normal* or *Max: much slower to pack, a little smaller*.
6. **Starts with, after decrunching** — what the file starts once it has unpacked itself (see below).
7. **Written** — *Beside it*, in the place the program is in, or *On the other side*.
8. **Name of the file** — the name the file gets, which you can change.

### What a packed file does

Each packed file loads and runs as the program does: it decrunches itself first, then starts the program. Brokkr runs
every packed file in its own emulated C64 and compares the result with the program before anything is written.

With a single program, **Starts at, after decrunching** takes an address (`$080d` in hex, or `2061` as a SYS has it).
Left empty, the file starts with the SYS of the program's BASIC line, with RUN when it is a BASIC program without a SYS,
and otherwise where it loads.

### Several programs into one file

With **One file of all n**, the programs are put where each one loads, in the order of the list, into one piece of
memory; what lies between them is zeros. The file loads, decrunches itself, and then all of them are in memory and one
is started. It is named after the first program in the list.

- **Starts with, after decrunching** lists *What Brokkr finds* first (the SYS of a BASIC line at `$0801`, or a jump to
  where the first program loads), then each program with the address that starts it, then *An address typed*.
- A line under it says what memory they fill together, and how many bytes between them are zeros.
- **Overlap** warnings say where two programs fill the same bytes: the bytes there will be the later one's, and what
  the earlier one has there is lost. The warning does not stop the pack: change the order, or go on.

### Unpacking

**Unpack…** runs each program in Sindri's emulated C64 until the program it holds is unpacked, then writes that
program. Sindri knows Brokkr's files (all three formats), Exomizer's and the older packers', and unpacks unknown
layers too. When the file is in a D64 or G64 image, that disk is in Sindri's drive, so a program that loads more finds
its files. A program that is **not packed** is said to be, and nothing is written of it. Sindri uses the C64 ROMs of
your VICE, as everywhere in Mimir.

### Names and where they go

| Written into | Pack | Unpack |
|---|---|---|
| a folder | `name-brokkr.prg` | `name-unpacked.prg`; that file unpacked in its turn is `name-unpacked_2.prg` |
| a disk image or tape | `NAME.BRK`, cut to fit in 16 characters (`LONGFILENAME.BRK`) | `NAME.UNP`; `GAME.BRK` unpacked is `GAME.UNP` |

A name of your own gets `.prg` after it in a folder and may not have `\ / : * ? " < > |` in it or end with a dot; in a
disk image it is a C64 name of 1 to 16 characters. When the name is there already the window asks first (**Write
over**, **Skip those**). Format, effort, where to write and *Makes* are remembered for the next time.

### The report

After the job, the cursor is on what was made and a report lists each file, *name → what it became*, with what
happened: *12289 bytes packed to 1828 (14.9 %), Exomizer's format; it starts with the SYS of its BASIC line, and was
decrunched to the same bytes in Brokkr's emulated C64*, the layers Sindri peeled off and how to start the result, or
why nothing was written (not a program, not packed, no room for the decruncher, the disk full).

**Stop** takes effect between two files: what is done is written, and the rest is reported as not done. For the Pack
view's other settings and Exomizer itself, use [the Pack view](06-unpack-pack.md).

## Converting pictures

**Convert…** (`Alt+F6`) makes something a C64 can show of a picture of this computer's, or of a part of it:

- a **picture**: a bitmap in one of the C64's graphics modes, as a file its editors know;
- **sprites**: as many of them as the part needs, edge to edge, and several on top of each other for more colours;
- **chars**: a charset, and the screen of characters that shows the picture.

It takes a PNG, a JPEG, a GIF, a BMP, a WebP, an AVIF, an ICO or an SVG, and also a TIFF, an Amiga IFF (ILBM, with HAM
and extra half-brite), a Targa, a PCX and the portable maps (`.ppm`, `.pgm`, `.pbm`). What is made is shown as a C64
would show it, and drawn again each time you move a setting, until you write it as a file.

To find your pictures, choose **Convert…** in the title bar's **Tools** menu. It opens this window with only folders and
the pictures that can be converted shown on one side: the left one, or the right one when the left side is on the C64
Ultimate or in a disk image. The other side shows every file, as the place to write what is made to. Press the lit
**Pictures** button beside the filter to see every file again.

To convert a picture:

1. Put the cursor on it and press `Enter` (or double-click it), right-click it and choose **Convert picture…**, or
   press **Convert…** (`Alt+F6`). With several pictures marked, all of them are taken.
2. Choose what to make of it at the top: **Picture**, **Sprites** or **Chars**.
3. To convert a part of it only, drag over that part in the picture to the left.
4. Choose the first settings to the right: the mode and the file, or how many sprites or characters.
5. Move the other settings until it looks right.
6. Press **Convert**. The file is written beside the picture, or on the other side.

<!-- shot: files-convert
setup: Files; the left side in a folder with sunset.png, the right side inside mimir-demo.d64; Enter on sunset.png
area: the Files window, showing Convert picture
callouts:
1. what is made: Picture, Sprites, Chars
2. the picture itself
3. the picture as a C64 shows it
4. the facts list (file, mode, colours, off by)
5. the group C64 picture (mode and file)
6. the group The picture (fit and adjustments)
7. Dither, with Compare
8. the group Colours
9. The file's name, and where it is written
10. Convert
-->
![Convert picture: a sunset as a multicolour picture, with the settings beside it](images/files-convert.png)

1. **Convert to** — what is made of the picture. Each of the three has a first group of settings of its own.
2. **The picture itself** — drag over a part of it to convert that part ([below](#a-part-of-a-picture)).
3. **As a C64 shows it** — what is made, as large as there is room for (**Fit**), or one, two or three times its size
   (**×1**, **×2**, **×3**). Hold the mouse button down on it to see the picture it aims at in its place: yours, fitted
   and adjusted, before any of the C64's limits.
4. **The facts** — the file that is written (its format, size and load address), what the mode can draw, how many of
   the 16 colours are used, the background, and **Off by**: how far the C64's picture is from the one aimed at, as
   seen from a little away. 0 is the same picture; lower is nearer.
5. **Mode** and **File** — the C64's graphics mode, and the file format, of those that keep pictures of the mode
   ([below](#modes-and-files)). **Border sprites**, under them, lets the picture go on over the border
   ([below](#over-the-border)).
6. **The picture** — how it is fitted, and its adjustments.
7. **Dither** — how colours the C64 does not have are mixed from those it has.
8. **Colours** — the palette, how colours are compared, the background, and the colours the picture may use.
9. **Name** and **Written** — the file's name, and *Beside the picture* or *On the other side*. Into a disk image the
   file goes as a program (PRG), its name cut to 16 characters.
10. **Convert** — writes the file. If one of that name is there, Mimir asks before it writes over it.
    **Add to library**, beside it, puts what is made in your library instead ([below](#keeping-it-in-the-library)), and
    **Open in Paint** opens it to draw on.

**Close** (or `Esc`, or **Files** at the top left) goes back to the two sides, with the cursor on the file that was
written. The settings are kept until next time; **Reset** puts them back as they were at first. A click on the name of a
group of settings folds it away.

### A part of a picture

Drag over the part you want in the picture to the left. Only that part is converted, and the rest of the picture is
dark. Everything to the right is drawn anew while you drag.

| To | Do this |
|---|---|
| mark a part | drag over it; drag beside it to mark another |
| move it | drag it, or press the arrow keys (with `Shift`, 8 pixels at a time) |
| change its size | drag a corner or an edge, or press `Ctrl` and an arrow key |
| set it exactly | type in **X**, **Y**, **W** and **H** under the picture: its left edge, its top edge, its width and its height, in pixels |
| convert all of the picture again | double-click it, press **Whole picture**, or press `Ctrl+A` |
| see the picture larger | turn the wheel over it, or press **+** and **−**; drag with the middle button to move it; **See all** shows all of it again |
| undo a drag | press `Esc` before you let go of the mouse button |

With **Keep the shape of the C64's screen** ticked, a part is always as wide to its height as the C64's screen, so that
all of the screen is used. Sprites and characters have the same box when you have set how many there are yourself.

With several pictures marked, each has a part of its own. **The same in all n** marks this part in every one of them.

### Over the border

A **Hires** or a **Multicolour** picture can go on over the C64's border. The program Mimir writes opens the border, and
what lies there is drawn with sprites. The group **Border sprites** has a box for each:

- **Side borders** — the left and the right one, 32 pixels each.
- **Upper and lower border** — 35 lines above the screen and 37 below it.

With one of them ticked, Mimir shows all of the screen with its border around it, and you choose how your picture lies
over it.

<!-- shot: files-convert-border
setup: sunset.png, Picture; both borders ticked, Fill, the picture made larger and moved
area: the Files window, showing Convert picture
callouts:
1. the screen with its border
2. Grid
3. the facts (top right corner)
4. Side borders
5. Upper and lower border
6. Border colour
7. Size
8. Right and Down
9. Written as
-->
![Convert picture: a sunset that goes on over all of the border](images/files-convert-border.png)

1. **The screen and its border** — the dashed line is the edge of the C64's screen. What is outside it is drawn with
   sprites. Drag the picture to move it.
2. **Grid** — lines round the sprites in the border.
3. **The facts** — how many sprites there are, and how much of the C64's time the program takes.
4. **Side borders** — with the kind of sprites and their size under it.
5. **Upper and lower border** — the same for the sprites above and below the screen.
6. **Border** — the colour of a border that is not opened. With both open there is none.
7. **Size** — 100 % is the picture fitted to all that is open, as **Fit** says.
8. **Right** and **Down** — how far the picture is from the middle, in pixels. **Centre** puts it back there.
9. **Written as** — a program, its source, or the picture and its sprites.

| To | Do this |
|---|---|
| move the picture | drag it over the screen, or click it and press the arrow keys (with `Shift`, 8 times as far) |
| put it in the middle | press `Home`, or **Centre** |
| make it larger or smaller | hold `Ctrl` and turn the wheel over it, press `+` or `-`, or move **Size** |
| undo a drag | press `Esc` before you let go of the mouse button |
| see the picture it aims at | hold the mouse button down on it without moving |

While you drag, your own picture is shown under a veil where the border is open, and the closed border covers it with
its colour. The C64's picture comes when you let go. With several pictures marked, each lies in a place of its own;
**The same in all n** gives all of them this one's.

A picture as wide as the screen does not reach the side borders until it is made larger. Mimir says so, and **fill all
that is open** makes it cover them.

#### The sprites in the border

| Kind | What it draws |
|---|---|
| **Multicolour** | three colours in each sprite, in pixels two wide |
| **Hires** | one colour in each sprite, in single pixels |
| **Hires over multicolour** | both, on top of each other: more colours, but twice as many sprites |

**Their size** is how large each sprite is:

| Size | What it gives |
|---|---|
| **As it suits** | 21 lines high, and twice as wide when the narrow ones do not reach |
| **24 × 21** | the finest pixels |
| **48 × 21: twice as wide** | reaches twice as far, with pixels twice as wide |
| **24 × 42: twice as high** | half as many rows, and half the bytes, with pixels twice as high |
| **48 × 42: twice both ways** | both |

The picture is converted to the larger pixels where such sprites are. The screen's own part keeps its fine ones.

A C64 has eight sprites on a line, and the borders share them. When the sprites above and below do not reach across
all of the picture, Mimir says how many pixels are left out. One layer at the sides instead of two leaves more of them.

The FLI modes and the interlaced one leave the C64 no time to open the border. The boxes are grey for them.

| Written as | What it is |
|---|---|
| **Program that shows it (.prg)** | `RUN` opens the border and shows the picture until you press a key |
| **Source for Kick Assembler (.asm)**, **Source for 64tass (.asm)** | the same program as source code. `pic_on` shows the picture while your own code goes on, and `pic_off` gives the text screen back. Your code has to end below `$4000` |
| **The picture and its sprites** | the picture in its own format, and a `.spr` file with 64 bytes a sprite: the sides first, then those above and below. The two colours that multicolour sprites share change down the screen and are not in these files: a source has them |

Opening the side borders takes two thirds of the C64's time, and all four borders nearly all of it, as the program has to
follow the beam line by line. The upper and the lower one alone leave most of it. The program is timed for a PAL C64.

### Sprites

**Sprites** makes the part a mat of sprites: side by side and in rows under each other, edge to edge.

<!-- shot: files-convert-sprites
setup: balloons.png, Sprites; one hires layer added; the sky picked as see-through; the large balloon marked with the numbers
area: the Files window, showing Convert picture
callouts:
1. the part marked, with the sprites' edges
2. X, Y, W, H
3. See-through colour
4. which layer is shown
5. the facts (top right corner)
6. the small picture of the sprites, Columns and Rows
7. Hires layers
8. Written as
9. the group Shared colours
-->
![Convert picture: a balloon made 56 sprites, four across and seven down in two layers](images/files-convert-sprites.png)

1. **The part marked** — the lines are where one sprite ends and the next begins. **Grid** takes them away.
2. **X**, **Y**, **W**, **H** — the part in numbers.
3. **See-through colour** — press it and click a colour in the picture, here the sky: nothing is drawn where the picture
   has it. **Nearness** is how much other colours may differ from it and be see-through too, and **None** lets the
   colour be drawn again. What is transparent in the picture itself is never drawn.
4. **All**, **1**, **2** — all the layers, or one of them alone. 1 is the front one.
5. **The facts** — how many sprites there are and the memory they take, and how many times over the C64's own eight are
   used.
6. **Columns** and **Rows** — how many sprites: click in the small picture of them, or use the numbers. With **Follow
   the part marked** there are as many as the part needs, for its shape and its size.
7. **Hires layers** and **Multicolour layers** — how many sprites are on top of each other.
8. **Written as** — a program that shows the sprites, its source, or the sprites alone.
9. **Shared colours** — the background, and the two colours every multicolour sprite has.

#### How many sprites there can be

A C64 has eight sprites, and so no more than eight on a raster line. Several rows are the same eight used again: as soon
as one row is drawn they get new pictures and new colours for the next. That is called a **multiplexer**, and the
program Mimir writes does it. Eight columns and ten rows, 80 sprites, are 192 × 210 pixels.

**Twice as wide** and **Twice as high** make each pixel of the sprites two pixels wide or high. Seven columns then cover
all of the screen's width, and five rows its height.

#### Over the whole screen

Tick **Over the whole screen and its borders** and the sprites cover everything a PAL screen shows: the C64's screen and the
border on all four sides of it. Eight sprites side by side reach that far only when each is twice as wide.

<!-- shot: files-convert-whole
setup: sunset.png, Sprites; Over the whole screen and its borders ticked, Fill, the picture made larger and moved
area: the Files window, showing Convert picture
callouts:
1. the screen with its borders
2. the facts (top right corner)
3. Over the whole screen and its borders
4. Kind of sprites
5. Twice as high
6. Size
7. Right and Down
8. Written as
-->
![Convert picture: a sunset made 56 sprites that cover the screen and its borders](images/files-convert-whole.png)

1. **The screen and its borders** — the dashed line is the edge of the C64's screen. Drag the picture to choose how it lies.
   The keys and the wheel move it and change its size too, as for a picture [over the border](#over-the-border).
2. **The facts** — how many sprites there are, and the memory they take.
3. **Over the whole screen and its borders** — take the tick away and the columns, rows and layers are back.
4. **Sprites** — **Multicolour** has three colours in each sprite, **Hires** one colour in finer pixels.
5. **Twice as high** — on, there are seven rows. Off, there are fourteen, with finer pixels and twice as many bytes.
6. **Size** — 100 % is the picture fitted to all of it, as **Fit** says.
7. **Right** and **Down** — how far the picture is from the middle, in pixels. **Centre** puts it back there.
8. **Written as** — a program, its source, or the sprites alone.

| Sprites | Twice as high | Each pixel, in the screen's own | Memory |
|---|---|---|---|
| Multicolour | on | 4 × 2 | 3584 bytes |
| Multicolour | off | 4 × 1 | 7168 bytes |
| Hires | on | 2 × 2 | 3584 bytes |
| Hires | off | 2 × 1 | 7168 bytes |

The picture is converted to pixels of that size. All eight sprites of a line lie side by side, so there is one layer of
them. Where one row ends and the next begins, a C64 has no time to change all the colours at once: a line or two there
can have fewer colours than the rest.

The program opens the borders on every line, which takes nearly all of the C64's time. Your own code has to end below
`$4000`.

#### More colours with several layers

A hires sprite has one colour, in 24 × 21 pixels. A multicolour one has three, in 12 × 21 pixels that are twice as wide,
and two of the three are the same in all the sprites. Sprites on top of each other give more colours in the same place,
but the layers share the eight sprites of a raster line, so there is room for fewer columns:

| Layers | Columns at most | Colours in each place, with one multicolour layer or more |
|---|---|---|
| 1 | 8 | 3 |
| 2 | 4 | 4 |
| 3 | 2 | 5 |
| 4 | 2 | 6 |
| 5 to 8 | 1 | 7 to 10 |

The background is one colour more. The hires layers are in front, where they draw single pixels, outlines and detail
over the wide pixels of the multicolour ones. One of each is a good beginning.

#### The shared colours

- **Background** — the colour behind the sprites. *The one it is drawn best with* lets Mimir choose. The background is the
  screen around the sprites too, so black is taken for a dark picture, and else the colour the picture's edge has most
  of, when the sprites are drawn nearly as well with it.
- **Seen through the sprites where it is the nearest colour** — the background is a colour more for the picture. Take the
  tick away for a figure that moves over other things: it is then drawn whole.
- **First** and **Second** — the two colours of the multicolour sprites, `$D025` and `$D026`.
- **Two of its own for each row of sprites** — the two are changed between the rows, for more colours in all. With seven
  or eight layers, and with four layers in two columns, a C64 has no time for that, and all the sprites share one pair.

#### What is written

| Written as | What it is |
|---|---|
| **Program that shows them (.prg)** | `RUN` shows the sprites in the middle of the screen until you press a key |
| **Source for Kick Assembler (.asm)**, **Source for 64tass (.asm)** | the same program as source code, with the sprites in it. `mat_on` shows them while your own code goes on, and `mat_off` gives the text screen back |
| **The sprites alone (.spr)** | 64 bytes a sprite: the front layer first, in each layer its rows from the top, in each row the sprites from the left. The 64th byte has the sprite's colour, and its bit 7 is set in a multicolour one |

With more than one row the program is timed for a PAL C64. A source is a text for this computer, and is not written into
a disk image.

### Chars

**Chars** makes the part a charset and a screen of its characters: at most 40 × 25 cells, 8 × 8 pixels each.

<!-- shot: files-convert-chars
setup: balloons.png, Chars, the settings as they are at first
area: the Files window, showing Convert picture
callouts:
1. Screen and Charset
2. the fact Chars (top right corner)
3. Mode
4. Columns and Rows
5. Chars at most
6. Written as
7. the group Shared colours
-->
![Convert picture: two balloons as a screen of 34 × 25 characters](images/files-convert-chars.png)

1. **Screen** and **Charset** — the screen as the characters make it, or the characters themselves, 32 in a row.
2. **Chars** — how many different characters there are. When the picture asks for more than there is room for, it says for
   how many.
3. **Mode** — which of the C64's character modes.
4. **Columns** and **Rows** — how many cells. With **Follow the part marked** there are as many as the part needs;
   **Whole screen** is 40 × 25.
5. **Chars at most** — fewer than a charset holds, to leave room in it for characters of your own, such as letters.
6. **Written as** — a program that shows the characters, its source, or the charset, the screen and the colours.
7. **Shared colours** — the background, and the other colours that all the cells share.

| Mode | What a cell can have | Different characters |
|---|---|---|
| **Hires** | 8 × 8 pixels: the background and a colour of its own | 256 |
| **Multicolour** | 4 × 8 pixels: the background, two colours that all the cells share, and one of its own, of the first eight colours. A cell with fine detail is a hires one, with one of the first eight | 256 |
| **Extended colour (ECM)** | 8 × 8 pixels: one of four backgrounds and a colour of its own | 64 |

A screen has 1000 cells and a charset 256 characters, so a picture that fills the screen often asks for more than there
are. Then the characters that are missed least are left out, one after another, and each of the others is drawn anew to
suit all the cells it is in. A picture with even areas asks for fewer, and so does an ordered dither: an even area is
then one character used again and again. That is why **Ordered 4×4** is chosen at first. **Floyd–Steinberg** and the
others of its kind make nearly every cell different.

The background is chosen as for sprites, and **See-through colour** works the same: where the picture is see-through the
background is seen.

| Written as | What it is |
|---|---|
| **Program that shows them (.prg)** | `RUN` shows the characters in the middle of the screen until you press a key |
| **Source for Kick Assembler (.asm)**, **Source for 64tass (.asm)** | the same program as source code, with the charset and the screen in it. `chars_on` shows them while your own code goes on, and `chars_off` gives the text screen back |
| **Charset, screen and colours (.64c .scr .col)** | three files: the charset with its load address, the screen's codes, and the bytes for colour RAM, a byte for each cell, row by row |

### Modes and files

**Mode** and **File** are for a C64 picture.

| Mode | What it draws | Files |
|---|---|---|
| **Hires** | 320 × 200, two colours in each 8×8 cell | Art Studio (`.art`), Doodle! (`.dd`) |
| **Multicolour** | 160 × 200, the background and three colours in each 4×8 cell | Koala Painter (`.kla`), Advanced Art Studio (`.ocp`) |
| **FLI** | 160 × 200, the background, a colour for each cell and two more for each raster line of it | FLI Designer / FLI Graph (`.fli`), FLI Graph 2.2 with backgrounds (`.bml`) |
| **AFLI (hires FLI)** | 320 × 200, two colours for each raster line of a cell | AFLI-editor (`.afl`) |
| **IFLI (interlaced FLI)** | two FLI pictures shown in turn, one a pixel to the right of the other | Gunpaint (`.gun`), Funpaint 2 (`.fp2`) |
| **Multicolour interlace** | two multicolour pictures shown in turn, one a pixel to the right of the other | Drazlace (`.drl`) |

The FLI modes cannot draw the first three columns of the screen (24 pixels): the picture is fitted beside them. The
two interlaced modes show mixed colours the C64 does not have, and they flicker on a real C64; **Shown in turn, as a
C64 does** under the picture shows the flicker, else the two frames are shown blended.

Each file is the program its editor saves, with its load address first, so it loads in that editor and in the
viewers that know the format. Koala Painter, Advanced Art Studio, Art Studio and Doodle! files Mimir opens as
pictures itself ([Opening files in Mimir](#opening-files-in-mimir)).

### Fitting and adjusting the picture

**Fit** is how the picture is put on the screen: *Fit: all of it* (its shape kept, black where it does not reach),
*Fill: cut to the screen* (its shape kept, what does not fit cut off at both ends), *Stretch* (all of it over the
whole screen), or *Pixel for pixel* (a pixel of the picture is a pixel of the C64: for a picture that is drawn for the
C64 already).

Sprites and characters are fitted to the room there is for them in the same ways, and in two more. *Fit: its size, or
smaller*, which they have at first, keeps a small part pixel for pixel and makes a larger one smaller, but never makes
a part larger; *Fit: as large as it can be* does. *Pixel for pixel, two wide* is for multicolour drawings: each pixel of
the picture is two of the C64's, side by side. A drawing taken pixel for pixel begins at the edge of a sprite or a cell,
so a drawing made for sprites becomes the same sprites again.

The sliders change the picture before it is converted. Double-click a slider to put it back.

| Setting | What it does |
|---|---|
| **Brightness** | brighter or darker |
| **Contrast** | more or less between dark and bright |
| **Saturation** | more or less colour; all the way down is a grey picture |
| **Gamma** | the middle tones brighter (above 1) or darker; black and white stay |
| **Sharpen** | clearer edges, so that fine detail survives the C64's large pixels |
| **Smooth** | less noise and grain: fewer stray pixels and colour clashes |
| **Stretch its levels** | the darkest of the picture made black and the brightest white |

### Dither

The dither mixes two colours to draw one the C64 does not have.

| Method | What it does |
|---|---|
| **None** | each pixel the nearest colour its cell has |
| **Floyd–Steinberg**, **Atkinson**, **Jarvis, Judice and Ninke**, **Stucki**, **Sierra Lite** | error diffusion: what a pixel is off by goes to its neighbours. Floyd–Steinberg is the usual one; Atkinson is cleaner with more contrast; Jarvis and Stucki are smoother |
| **Ordered 2×2**, **4×4**, **8×8** | a fixed pattern: calm and regular, as hand-drawn pictures often are |
| **Checkerboard** | two colours mixed as a checkerboard, or not at all |
| **Raster lines** | two colours mixed as every other raster line, which a PAL screen blends |
| **Noise** | a pattern with no order to see |

**Strength** is how much of the dither is used. **Compare** tries every method with the settings as they are and
writes how far off each is in the list; **Take the nearest** picks the one that is least off. That number is a guide,
not a verdict: a calm pattern can look better than a nearer one.

With two frames, **Interlace** is how much the second frame makes up for what the first is off by: more gives more
mixed colours, and more flicker.

### Colours

- **Palette** — the colours a C64 is taken to show (*Pepto*, as Mimir and VICE show them, *Colodore*, or
  [one of your own](18-paint.md#your-own-palette)).
- **Compare as** — how two colours are compared: *Oklab* or *CIELAB* (as the eye sees them), *YUV* or *RGB*.
- **Brightness first** — how much brightness counts beside colour. More keeps the picture's shapes, less its colours.
- **Background** — the background colour of the modes that have one. *The one it is drawn best with* lets Mimir
  choose. FLI Designer's and Funpaint 2's files have no place for it: their background is black. Sprites and characters
  have it among the **Shared colours**.
- **The 16 colours** — click a colour to leave it out of the picture, click it again to let it back in. A dot marks
  the colours the picture uses. **All** lets them all in; **Greys** leaves black, white and the three greys.

### Several pictures at once

With several pictures marked, the arrows at the top step through them (*1 of 3*), each shown with the same
settings. The part marked is each picture's own. **Convert all n** converts every one of them with the settings as they
are and writes each under its own name. **All n as frames** opens them in [Paint](18-paint.md#animation) as one animation.

### Keeping it in the library

**Add to library** puts what you see in [the library](05-graphics-memory-library.md#the-library), and nothing is written
beside the picture. A C64 picture goes under **Bitmaps**, in the file format chosen. Sprites go under **Sprites** and characters
under **Chars**, each picture as one file with all of it: every layer and its colours, or the charset, the screen and the
colours. The library shows it whole and exports it as ordinary files (see
[Pictures of characters and of sprites](05-graphics-memory-library.md#pictures-of-characters-and-of-sprites)). A picture with
sprites in its borders goes under both **Bitmaps** and **Sprites**, its sprites an item for each border and layer. It gets the name in **Name**, and the library remembers which picture it was made
from. What the library has already is not added again; Mimir says which one it is.

With several pictures marked, **Add all n to library** converts every one of them with the settings as they are and
adds each under its own name.

### Seeing it on a C64

Sprites, characters and pictures over the border written as a program are shown with `RUN`: double-click the `.prg` in Files to open it in Mimir, or
press the C64 Ultimate's button to run it there.

For the other C64 pictures, an Assembler project's **Macros and code → Templates** has code that shows each of the formats, with
the picture you just converted, or added to the library, chosen. See
[Showing a picture](10-assembler.md#showing-a-picture).

## Keys

All the keys of the Files window and the directory art editor are listed in
[Keyboard shortcuts](15-keyboard.md#the-file-manager).
