# The side panel, the inspector and the bottom panel

Around the listing are three panels. The side panel on the left holds the views you pick in the activity bar: the
Explorer with the project's files, the blocks, the symbols, the bookmarks, packing and the code library. The inspector
on the right tells you about the block at the cursor and draws it. The bottom panel lists what the analysis found,
what went wrong, who refers to what, and more.

This part goes through each of them. The listing itself is in [The listing](03-listing.md).

## The activity bar

The activity bar is the narrow column of icons at the far left. Each icon shows a view in the side panel:

| View | What it shows |
|---|---|
| **Explorer** | The project's files, disks, tapes, patches, junk, view offsets, loaders, the program start and a memory map. |
| **Blocks** | Every block, in a folder per type. |
| **Symbols** | Every label, and every hardware register the program uses. |
| **Bookmarks** (`Ctrl+B`) | Your notes on addresses and ranges. The icon shows how many there are. |
| **Pack (Brokkr or Exomizer)** | Packing the program. See [Unpacking and packing](06-unpack-pack.md). |
| **Re-assembler code library** (`Ctrl+Shift+M`) | Pieces of code you took from listings. |

The icon at the bottom opens the **Command palette** (`Ctrl+Shift+P`).

Click the icon of the view that is shown to collapse the side panel; click any icon to bring it back. The
**Collapse side panel** button at the top of the panel, and `Ctrl+Shift+B`, do the same. Drag the panel's edge to
make it wider or narrower.

In an Assembler project, the code library is not here: the macro and code libraries are at the foot of the Assembler's
file list. See [The Assembler](10-assembler.md).

## Explorer

The Explorer is a column of sections. Click a section's header to open it or fold it; the header shows a short summary
(how many files, the program start, how many patches are on) so you can see the state without opening it.

<!-- shot: side-explorer
setup: the showcase demo loaded; the Explorer shown (the demo opens Bookmarks); the Files, Program start and Memory map sections open
area: the activity bar and the side panel with the Explorer
callouts:
1. the Explorer button in the activity bar
2. the Files section's title, its summary beside it
3. the Demo button
4. the Add PRG to this project button (+)
5. a file row with its range and size
6. the Program start section
7. the Memory map section
8. the line of the sections with nothing in them
9. the Collapse side panel button
-->
![The Explorer of the showcase demo, with the Files, Program start and Memory map sections open](images/side-explorer.png)

1. **Explorer** — shows the Explorer in the side panel.
2. **Files** — the section's title: click it to open or fold the section. Beside it, its summary says how many files
   the project has.
3. **Demo** — loads the showcase demo with its guided tour.
4. **Add PRG to this project** — adds `.prg` files beside the ones in the project.
5. **A file** — its name, where it loads and how big it is. Click it to go to its start in the listing.
6. **Program start** — where the program starts, where that comes from (here **BASIC SYS**), and a field to set it.
7. **Memory map** — the 64 KB with the blocks on it, and beside it a list of the big blocks.
8. **Sections with nothing in them** — named in one line; click a name to open that section.
9. **Collapse side panel** — gives the listing the room (`Ctrl+Shift+B`).

Sections with nothing in them are not cards of their own. They are named in one dim line at the foot, such as
"Nothing in VICE quicksave · Loaders"; click a name to open that section and see why it is empty.

### Files

The files of the project, each with its name, its range and its size. A file Mimir thinks is packed has a **packed**
or **packed?** tag; its tooltip says why. With more than one file, each has an **x** to remove it from the project.

- **Demo** loads the showcase demo.
- **+** and **Add PRG file…** add `.prg` files to the project, beside the ones in it.

The File menu opens a new program, a cartridge, a snapshot, a disk or a tape. Files dropped on the window with `Shift`
held are added. See [Opening programs, disks and tapes](02-opening-files.md).

### Cartridge, Disk, Tape, VICE quicksave and Loaders

These sections show a cartridge's banks, a mounted disk or tape with its files, VICE's newest quicksave and the
loaders found. They are described in [Opening programs, disks and tapes](02-opening-files.md).

### Patches

Shown when the project has patches. Its summary says how many are on, such as "2 of 3 on". Each patch has:

- a switch: on, the patch is written over the loaded bytes; off, the original bytes are back;
- its name and range (click the row to go to it);
- a pencil to edit it (`P` in the listing);
- a download button to save it as a PRG of its own;
- an **x** to remove it.

How to make a patch is in [The listing](03-listing.md#patches).

### Junk

Shown when the project has junk. Its summary says how many areas and how many bytes. Each row shows the range, the
size and the first bytes in hex (the tooltip shows more). Click a row to go to where the bytes were.

- The undo arrow on a row (**Include again**) puts the bytes back in the listing, the source and the output.
- **+** in the header (**Mark range as junk**) marks a range by its start and end address.
- With more than one area, the undo arrow in the header includes all the junk again.

Junk is left out of the listing, the source and the output; this list is the only place to put it back. See
[Junk](03-listing.md#junk).

### View offsets

Shown when the project has view offsets. Each row shows the range, where it is shown, the offset, the size and the
name of its first byte there. Click a row to go to it. The pencil changes where it is shown, and the **x** shows the
bytes where they are loaded again. With more than one, the **x** in the header removes them all.

A view offset the listing cannot show any more (its bytes are no longer loaded, or another offset is in the way) is
dimmed, with the reason. See [View offsets](03-listing.md#view-offsets).

### Program start

Where Build & Run and the debugger start the program. The row shows the address and its label, with a tag for where
it comes from: **set by you**, **BASIC SYS** or **load address**. Click it to go there. For a VICE snapshot, a second
row shows the **snapshot PC**: where the CPU was when VICE saved it.

To set the program start:

1. Type an address or a label in the field (`$0810 or a label`).
2. Press **Set** (or `Enter`).

**Clear** goes back to the start the analysis found. Under the field, two lines say how the program is started: by
**Build & Run (F5)**, and by the other choice in the menu on the arrow beside Build & Run. See
[Export, verify and build](07-export-build.md).

The listing's right-click menu has **Set as program start** too.

### Memory map

A strip of the 64 KB with the blocks in their type colours and the cursor marked; click it to go there. Beside it, a
list of the blocks of 48 bytes or more and the entry points, each with its address and name. Click a row to go to it.

## Blocks

The Blocks view lists every block of the program in a folder per type: Code, Data, Text, Sprites, Music and the
others. The view's title says how many blocks there are.

<!-- shot: side-blocks
setup: the showcase demo loaded (window 1480 × 1100, Auto merge off); in the listing G, type txt_0f51, Enter, then T (so that block's type is set by you and shows the pencil); the Blocks view shown; the Sprites, Music (SID) and Text folders open
area: the Blocks view, from its title to the last folder
callouts:
1. the Open every folder button
2. the filter field
3. a folder with its count (Text)
4. a block row: its name, address and size
5. the pencil of a block whose type you set
6. the play button on a music block
-->
![The Blocks view of the showcase demo with the Sprites, Music (SID) and Text folders open](images/side-blocks.png)

1. **Open every folder** — opens all the folders, or folds them all up.
2. **Filter by name, type or address** — shows only the blocks that match.
3. **A folder** — a block type, with how many blocks of it there are.
4. **A block** — its name, its address and its size in bytes. Click it to go there.
5. **The pencil** — its type is set by you.
6. **Play** — plays the music in Mimir's own SID player, VICE or DeepSID, as Settings → Toolchain says, without moving
   the cursor.

Click a folder to open or fold it. While a folder is folded, it is marked when the block at the cursor is in it.

Type in the filter to find blocks by name, type or address. Only the folders with matches are shown, open, with the
number of matches beside the total, such as `3/12`.

`Shift+click` a block to show it in its own view, selected:

| Block type | Where `Shift+click` shows it |
|---|---|
| Sprites, charset, bitmap, screen matrix | The **Graphics** tab, drawn as its type. |
| Text | The **Memory** tab, as PETSCII (**i**) or screen codes (**ii**). |
| Bytes, words, tables, music, fill | The **Memory** tab, as hex and text (**m**). |
| Code, BASIC, relocated | Selected in the listing. |

Each row's tooltip says where `Shift+click` takes it. The Graphics and Memory tabs are described in
[Graphics, memory, music and the library](05-graphics-memory-library.md).

## Symbols

The Symbols view has two tabs:

- **Labels** — every label, in address order, with its address and how many references it has. Names you gave are
  marked. Click a label to go to it, with its references box open beside it (see
  [The references box](03-listing.md#the-references-box)).
- **Hardware** — every hardware register, vector and ROM routine the program uses, with its group and how many times
  it is used, the most used first. The tooltip says what it is.

**Filter symbols** finds names as you type.

## Bookmarks

Bookmarks are your notes on the code: a title, a note, a colour, on one line or on a range. They are kept in the
project file, never in the exported source.

The Bookmarks view lists them by address, each with its range and title in its colour. Click a bookmark to see its
note, with **Go to**, **Edit** and **Delete**. Double-click it to go straight there.

- **+** in the title (**Add bookmark**), or `B` in the listing, adds a bookmark at the cursor.
- **Filter by title, note or address** finds bookmarks as you type.
- `F2` and `Shift+F2` go to the next and the previous bookmark from anywhere in the listing.

`Ctrl+Z` brings back a deleted bookmark.

### Adding and editing a bookmark

Press `B` on a line in the listing, or **+** here. The editor opens at the top of the view:

| Field | What to enter |
|---|---|
| **Address** | Where the bookmark is: an address or a label. **Cursor line** takes the line the cursor is on. |
| **End address** | For a range: its last address. Leave it empty for the line only. **Cursor line** ends it at the cursor's line, **Selection** takes the selection in the listing. |
| **Title** | A short title. It starts as the label at the address. |
| **Note** | What happens here, what to look at later. |
| Colour | One of eight colours, or one of your own. |

As you type, the listing shows the address or selects the range. `Enter` in a field, or `Ctrl+Enter` in the note,
saves; **Save** does too. `Esc` or **Cancel** closes the editor. **Delete** removes a bookmark you are editing.

The editor says what is wrong when it cannot save: an address with no loaded byte, a place that already has a
bookmark, or a range that ends before it starts.

### Colours of your own

Below the eight colours are eight slots for colours of your own. Click **+** on a slot to make one, double-click it
or use the pencil to change it. A colour you remove stays on the bookmarks that use it.

## Pack

The Pack view packs the program with Brokkr, Mimir's own cruncher, or with Exomizer: what to pack, the options, and
the packed file. See [Unpacking and packing](06-unpack-pack.md).

## Re-assembler code library

The re-assembler code library keeps pieces of code you take from programs' listings: a good line-drawing routine, a
music player's init, a fast loader's receive loop. Each piece is a file in a folder on your computer, kept for every
project, with its name, a description, a colour, the date it was made and where it was taken from. It is apart from
your own Macros and Code libraries of the Assembler.

### Adding code

1. Select the lines in the listing. With nothing selected, the block at the cursor is taken.
2. Right-click them and choose **Add the lines to the re-assembler code library…** (or press **+** in the view, or use
   the command palette's **Add the selected lines to the re-assembler code library…**).
3. Give it a **Name** and a **Description**, pick a colour, and check the **Assembler** it is written for (**Kick
   Assembler** or **64tass**).
4. Press **Add to the library** (or `Ctrl+Enter`).

The lines are kept as the listing writes them.

### Finding and using code

`Ctrl+Shift+M` opens the view with the cursor in its search field. **Search names, descriptions, code** finds pieces
as you type; a piece found by its code says "found in the code". The colours above the list show only the pieces of
one colour, and the letters jump to the names that start with them.

Click a piece to open it: its description, its code (the first 14 lines, then **All N lines**), when it was made and
where it came from. Its buttons:

- **Go to $xxxx** — goes to where it was taken from, when that program is open. A double-click on the piece does the
  same.
- **Copy** — copies the code.
- **Edit** — changes its name, code, description or colour.
- **Move…** — moves it, or copies it, to your own code library, or to the macro library made a macro.
- **⋯** — more: copy the code, edit, show it in the folder, move it, or move it to the Recycle Bin.

Right-clicking a piece gives the same menu.

The buttons in the view's title put files in the library from anywhere, read the folder again, and open the folder.
Settings → General → **Library folder** moves the libraries.

## The inspector

The inspector is the panel at the right of the editor. It shows the memory map, the block at the cursor and a preview
of it, and changes the block's type, format, name and comment.

### Open or folded in

The inspector can stay open beside the editor, or be folded into a strip at the right edge so the listing has the
room. The button at the top of the inspector switches between the two: **Fold in the inspector** and **Keep the
inspector open**. Settings → General → **Inspector (the panel on the right)** sets the same.

Folded in, the inspector opens over the editor when you click the **Inspector** strip, or when you click a block's
header in the listing. A click outside it, or `Esc`, folds it in again. Drag the inspector's edge to make it wider or
narrower. In a narrow window it is always a drawer.

In the SidTracker tab the panel has the [shortcuts](17-sidtracker.md#the-shortcuts-beside-the-song) instead.

### The memory map

The map at the top shows memory as rows of 256-byte pages, with the cursor and the selection marked. When the program
has more than one bank (a cartridge), the head says which bank.

- **Click** to go to an address. **Drag** to select a range.
- **Turn the wheel** to zoom in and out. **Right-drag** to move the zoomed map. **Whole map** zooms out again.
- Zoomed in far, the map shows lines, values, labels and instructions.

Three modes colour it:

| Mode | What the colours show |
|---|---|
| **Type** | Each byte's block type, as in the legend under the map. |
| **Bytes** | The byte values. |
| **Refs** | How many references point at each byte. |

**Zoom to the loaded pages** shows only the pages with loaded bytes; off, the map shows all 64 KB. The **?** beside
the title shows how to use the map.

### The block at the cursor

<!-- shot: insp-block
setup: the showcase demo loaded (window 1480 × 1500, so that the whole inspector shows); the inspector open, as it is at first; G, type spr_2000, Enter, so the sprite block is at the cursor
area: the inspector, from its title down to the preview
callouts:
1. the Type, Bytes and Refs buttons of the memory map
2. the confidence tag beside Block
3. the Why row
4. the Type list
5. Sprites one after the other
6. Include in the build (Save as a binary file under it)
7. the buttons from Merge with previous to Junk…
8. the Label field (Comment under it)
9. the Preview's Auto, Sprite, Chars and Bitmap buttons
-->
![The inspector on the sprite block of the showcase demo: the memory map, the block's details and its four sprites in the preview](images/insp-block.png)

1. **Type**, **Bytes**, **Refs** — what the memory map's colours show.
2. **Confidence** — how sure the analysis is of the block's type, or **set by you**.
3. **Why** — why the analysis thinks the block is what it is: here the sprite pointer at `$07f8`.
4. **Type** — the block's type. Choosing one marks the block, as **Mark as** does.
5. **Sprites one after the other** — for a sprite block: how many sprites it has, with **−** and **+**.
6. **Include in the build** and, under it, **Save as a binary file** — leave the block out of the build, or write it
   as a file of its own.
7. **The block's buttons** — merge, size, relocate, show elsewhere, junk.
8. **Label** and, under it, **Comment** — the block's name and the comment above it in the export.
9. **Preview** — draw the block as the analysis sees it, or as sprites, characters or a bitmap.

The **Block** section shows:

| Row | What it says |
|---|---|
| **Range** | The block's first and last address, and its size. |
| **Runs at** / **Loaded at** | For a relocated block: where it runs, or where its bytes are loaded. Click to go there. |
| **Shown at** | For bytes with a view offset: where the listing shows them. |
| **Why** | Why the analysis decided the type. A routine named by what it does says so here: "Named clear_screen by what it does: …". |
| **Custom type** / **Struct** | A type or struct a script gave the block. See [the scripting guide](../scripting.md). |
| **Refs in** | How many references point into the block. |
| **Entropy** | How random the bytes are, in bits per byte. Near 8 means packed or crunched data. |

Under the rows:

- **Type** — every choice of **Mark as**, plus **Automatic (clear override)** for a block whose type you set. It is
  the type of the block at the cursor only. When a selection goes on past the block it starts in, a button under
  the list, **Mark the selection as** and that block's type, makes all of the selection that type.
  A table of low and high bytes or a BASIC program found by the analysis shows as **Lo/Hi table (detected)** or
  **BASIC (detected)**.
- **Format** — for bytes, tables and words: **Hex**, **Dec** or **Bin**, and for words **Addr** (labels where a word
  points into the program). **Bytes per row** or **Words per row** sets how many go on a line of the source, from 1
  to 64 (`Enter`, or `↑` and `↓`).
- **Sprites one after the other** — for a sprite block: how many sprites it has, with **−** and **+**. A sprite
  pointer often shows only the first sprite of an animation; give the number here and the blocks after it give the
  bytes.
- **Include in the build** — off, the block stays in the source but is left out of the build.
- **Save as a binary file** — the export writes the block to a file in its `data` folder, and the source imports it.
- **Merge with previous**, **Merge with next**, **Merge range…** (`M`), **Size…** (`L`), **Relocate…** (`R`),
  **Show at…** (`O`) and **Junk…** — the same as in the listing. See [The listing](03-listing.md).
- **Memory ($01)** and **VIC bank** — for a code block: what the analysis detected, or a value you choose.
- **Label** — the block's name. `Enter`, or leaving the field, renames it everywhere.
- **Comment** — written above the block in the export.

Notices under the fields help with what the analysis is not sure of:

- "Nothing traced reaches this code" — the block decodes as a routine, so it is shown as code. **Mark as data** if it
  is not.
- "This data decodes as a plausible instruction sequence" — **Mark as code** if it is code.
- A relocated block says where it is loaded and where it runs, with **Runs at…** and **Stop relocating**.
- Bytes with a view offset say where the listing shows them, with **Shown at…** and **Remove offset**.
- When a debug run or Sindri ran the program, a notice says what the run showed of the block: code that ran, or bytes
  that were only read. **Leave out here** and **Remove the runs** take what the runs showed out of the analysis.

On a line with no loaded byte, the section says "Nothing loaded at the cursor."

### A zero-page variable

Click the `.label` line of a zero-page variable in the listing, and the inspector shows the **Zero-page variable**
section: its address (and that it is a pointer, with the next byte), how many references it has with a link to the
first, its **Name**, a box to make it a **16-bit variable with the next byte**, a comment above its `.label` line and
its end-of-line comment.

### Cycles

With **Cycles** on in the listing's view menu, the inspector has a **Cycles** section for the selection or the code
block at the cursor. See [Cycle counts](03-listing.md#cycle-counts).

### Preview

The preview draws the block at the cursor.

| Button | What it draws |
|---|---|
| **Auto** | The block as its type: graphics as graphics, music as its details, text as text, code as a summary. |
| **Sprite** | The bytes as sprites. |
| **Chars** | The bytes as characters. |
| **Bitmap** | The bytes as a bitmap. |

**Sprite**, **Chars** and **Bitmap** draw any bytes, so you can find graphics nothing refers to: put the cursor in a
data block and try each.

**Multicolor** draws the graphics in multicolour. For a graphics block it is saved with the block, and the listing
draws it so too; **as the VIC registers say** goes back to what the program writes to `$d01c` (sprites) or `$d016`
(a charset or a bitmap).

**Add to library** keeps a copy of the sprites, the charset or the bitmap in your library for every project. See
[Graphics, memory, music and the library](05-graphics-memory-library.md). A table, a pointer table and a colour table have
the button too: a sine or raster colours are kept to
[put in a program of your own](05-graphics-memory-library.md#colour-tables-and-sine-tables).

#### A character or a sprite enlarged

Click a character or a sprite in the preview to see it enlarged, with its bytes beside it. The head shows its number
(`Char $41`, `Sprite $80`) and its address; click the address to go to its bytes in the listing.

| Key | What it does |
|---|---|
| `←` / `→` | The 8 bytes (a character) or 64 bytes (a sprite) before or after it in memory. |
| `↑` / `↓` | A row of the preview up or down. |
| `Home` / `End` | The first or last one of the preview. |
| `Esc` | Closes it. |

Stepping past the block's edge shows what is before or after it, or "not loaded".

For sprites, a row of colours sets the background, the sprite colour and the two multicolours. Picked colours are
saved with the block, and the listing draws its sprites in them; **as the Graphics tab** goes back to the Graphics
tab's colours.

#### Music

For a music block, the preview lists what Mimir found about the tune:

| Row | What it says |
|---|---|
| **Init** | The init routine's address. |
| **Songs** / **Commands** | How the program starts its songs, when it does it in its own way. |
| **Volume** | The volume Mimir sets before init, when the tune never sets it. |
| **Outside** | Bytes the player uses outside the block, which Mimir puts in place. |
| **Init gets** | The X and Y the program gives init. |
| **Play** | The play routine's address (none for samples started by init). |
| **Samples** | For a sample player: its interrupt, its rate and the registers it writes. |
| **SID regs** | How many SID registers it writes. |
| **Evidence** | What made the analysis call it music. |
| **Export** | The `.sid` file the export writes. |

**Play in Mimir** (or **Play in VICE** or **Play in DeepSID**) plays the tune; **Add to library** keeps it as a `.sid` in your library.

#### Text and code

A text block shows its text. A code block shows its **Role** (subroutine, IRQ handler, program entry …), how many
**Instructions** it has, how many **Callers** call it and the instruction it **Ends with**.

## Names that follow you

Two features give routines names without your typing them.

### Known routines

When you name a routine (a subroutine, an interrupt handler, an entry point), Mimir keeps a fingerprint of it: its
bytes, with the addresses inside the program left out. Another project with the same routine gets the name suggested,
even when the routine is linked at another address. The message after a rename says "Mimir knows the routine now".

The suggestions show in three places:

- the analysis overview's **Known routines** card, with **Name it** or **Name all N**;
- the listing's right-click menu on the routine: **Name it … (known from …)**, or **Forget …: not this routine** for a
  wrong suggestion;
- the command palette: **Name the N routines known from other projects**.

Nothing is named until you say so, and `Ctrl+Z` takes it back. The command palette's **Learn the routines named in this
project…** teaches Mimir all the routines you have named so far. A routine of only a few instructions is not learned:
it would match every loop of its kind.

The fingerprints belong to you, not to a project. Settings → General → **Learn the routines I name** stops Mimir from
learning new ones; what it knows is still suggested.

### Routine names by what they do

A routine nobody has named gets a name from its code when the code plainly does one thing. The listing then shows
`clear_screen` instead of `sub_0866`. The inspector's **Why** row says what in the code gave the name.

| Name | The routine |
|---|---|
| `clear_screen`, `fill_screen` | Clears or fills the screen. |
| `fill_colour_ram` | Fills the colour RAM. |
| `fill_mem` | Fills memory with one value. |
| `clear_sid` | Clears the SID's registers. |
| `clear_bitmap` | Clears a bitmap. |
| `copy_mem` | Copies memory. |
| `copy_charset` | Copies a character set, often from the ROM. |
| `print_text` | Prints a text. |
| `scroll_left`, `scroll_right`, `scroll_up`, `scroll_down` | Scrolls the screen. |
| `wait_raster` | Waits for a raster line. |
| `raster_delay` | Waits a counted number of raster lines. |
| `wait_key`, `wait_fire`, `wait_space` | Waits for a key, the fire button or the space bar. |
| `setup_irq`, `setup_nmi` | Sets up an interrupt. |
| `restore_irq`, `restore_nmi` | Puts the KERNAL's interrupt back. |
| `read_joystick` | Reads a joystick. |
| `random`, `init_random` | Makes a random number, or starts the generator. |
| `multiply`, `divide` | Multiplies or divides. |
| `init_music`, `play_music` | Starts the music, or plays a frame of it. |
| `music_init`, `music_play` | The same, for music written as bytes in the program. |

Your names always win, and routines known from other projects are suggested over these. Settings → Analysis →
**Name routines by what they do** turns this off.

## The bottom panel

The bottom panel lies under the editor. It starts folded to its row of tabs. Click a tab to open it, or press `Ctrl+J`
to open and close the panel. The arrow at the right end of the tab row (**Collapse panel** / **Expand panel**) does the
same. Drag the panel's top edge to make it taller or shorter. When there are more tabs than fit, turn the wheel over
the tab row to scroll it.

Tabs show counts: the Problems tab turns red when there is an error.

<!-- shot: side-bottom-panel
setup: the showcase demo loaded; G, type irq_top, Enter; X, so the bottom panel opens on the Cross-references tab
area: the bottom panel, from its tab row to the line under the table
callouts:
1. the tab row
2. the Problems tab
3. the Cross-references tab
4. the head: References to irq_top, its address and the count
5. the From column
6. the Kind column
7. the line This instruction targets
8. the Collapse panel arrow
-->
![The bottom panel open on the Cross-references tab, listing the four references to irq_top](images/side-bottom-panel.png)

1. **The tabs** — each a list of its own.
2. **Problems** — what the analysis is not sure of, with a count; red when one is an error.
3. **Cross-references** — the references to the cursor's line (`X`).
4. **The head** — the label, its address and how many references it has.
5. **From** — where each reference is. Click a row to go there.
6. **Kind** — what kind of reference it is.
7. **This instruction targets** — where the cursor's instruction itself points; click the address to go there.
8. **Collapse panel** — folds the panel to its tab row (`Ctrl+J`).

### Analysis log

What the analysis did and found, a line each: an icon for its level, a category (its tooltip gives the code), the
message and the address it is about. Click the address to go there. Some lines have a button that does what they
suggest, such as **Relocate…** for a copy loop found, or **Turn on** for a setting that would help.

The status bar's analysis time opens this tab.

### Messages

The notices that come and go in the corner of the window are kept here for the rest of the run, the newest first,
with the time. **Clear** empties the list. The status bar's message count opens this tab.

### Problems

The places where the analysis is not sure it reads the code right. They come in kinds:

- **The code is read wrongly** — a code path reaches a JAM or a BRK, a jump goes into the middle of an instruction, an
  instruction overlaps other code, or a code path runs into bytes you marked as data.
- **Where the code goes is not known** — an indirect `JMP` through a pointer nothing known sets, a routine with inline
  data after its `JSR`, a code path running into a relocated block.
- **Tips** — data that decodes as a routine nothing reaches, a `$01` value the analysis cannot follow, a copy loop
  whose block is not relocated, data that looks crunched.
- **Files and settings** — a file that runs past `$ffff` or overlaps another, a program start that is not loaded, a
  relocated block that cannot be placed.

A packed file adds a line that says so, with a way to unpack it.

**Deep analysis** (on for new projects) traces each guess on trial, follows branches as the flags before them decide,
and analyses again until the problems are as few as they get. The normal analysis shows at once; the deep one takes
its place when it is done. The line beside the box says what it did: how many problems before and after, in how many
rounds, how many were solved and how many decided on a guess. The Analysis log tells what it left out.

### Cross-references

The references to the cursor's line: **References to** its label and address, and how many. The table lists each
one:

| Column | What it shows |
|---|---|
| **From** | Where the reference is. |
| **Kind** | Call, jump, branch, read, write, pointer, low byte, high byte … |
| **Instruction** | The line that refers to it. |
| **In** | The label it is under, with its offset. |

Click a row to go there. When the cursor's line is an instruction that points somewhere, a line under the table says
"This instruction targets" its target; click it to go there.

A line with no references says that entry points, vectors and data reached only through computed addresses have none.

`X` in the listing opens this tab. The references box beside a label in the listing shows the same list; see
[The references box](03-listing.md#the-references-box).

### Raster IRQs

Every raster interrupt the analysis found, by raster line. The head says how many interrupts and handlers there are.

| Column | What it shows |
|---|---|
| **Line** | The raster line, in decimal and hex: `$d012` with bit 7 of `$d011` as bit 8. |
| **$d012** / **$d011** | What the code writes to the two registers. |
| **Handler** | The interrupt handler. |
| **Set at** | Where the code sets it up. |
| **By** | The code that sets it: the main code, the handler itself, or another handler. |

Click a row to go to its handler.

### Relocated

The blocks the program copies elsewhere to run there, and the copy loops the analysis found.

The first table lists each relocated block: the **Block**, where it is **Loaded at**, where it **Runs at**, its
**Bytes** and its **File**, with **Runs at…** to change where it runs and **Stop relocating** to read it where it is
loaded again. A relocated block the analysis cannot place is listed with why.

The second table, **Copy loops found**, lists loops that copy code to where nothing is loaded and then jump there:
the **Loop**, what it **Copies**, where **To**, and the jump that **Goes there**. **Relocate…** relocates what the
loop copies to run where it is copied.

**Relocate…** in the head relocates the selection, or the block at the cursor. See
[Relocated blocks](03-listing.md#relocated-blocks).

### Statistics

Numbers about the program: how many instructions, how much of it is code, how many blocks, cross-references and
undocumented opcodes, and how long the analysis took. Below them, the **Memory composition** by type, the
**Addressing modes** used, and the **Opcode frequency** of the most used instructions.

### The other tabs

| Tab | Where it is described |
|---|---|
| **Breakpoints**, **Debugger** | [Debugging in Mimir's C64](08-debugger.md) |
| A loader's script (**Spindle script**, **Krill script**, **IFFL parts** …) and **Tape** | [Opening programs, disks and tapes](02-opening-files.md) |
| **Build output** | [Export, verify and build](07-export-build.md) |

A loader's tab and the Tape tab are there only when the mounted disk or tape has them. The Debugger tab comes after
the first debug run.
