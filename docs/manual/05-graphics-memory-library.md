# Graphics, memory, music and the library

A C64 program is more than code: it carries fonts, sprites, bitmap pictures, screens, tables and music. This part shows
the views that let you see those bytes as what they are. The **Graphics** tab draws all of memory as characters,
sprites, bitmaps or screens, so you can find graphics by eye and mark them. The **Memory** tab shows memory as the VICE
monitor prints it, to find and mark text. Data graphs draw tables as curves in the listing. Music blocks can be played,
and the **Library** keeps the tunes, sprites, charsets, bitmaps, colour tables, sine tables and snapshots you collect,
for every project.

All of these views share the listing's cursor and selection. What you select in one is selected in the others, and
what you mark in one changes the blocks of the listing (see [the listing](03-listing.md)).

## The Graphics tab

Open the **Graphics** tab in the row of editor tabs (or the palette's "Show memory as graphics"). It draws the whole
64 KB of memory as graphics, whatever the analysis thinks the bytes are. Graphics that nothing points to, or that the
analysis took for data, stand out at once: a font looks like a font, a sprite like a sprite.

<!-- shot: gfx-tab
setup: the showcase demo loaded; the inspector folded in, the bottom panel closed; the Graphics tab; Sprites; $2000-$20ff
typed in the Go field and Enter
area: the Graphics tab
-->
![The Graphics tab showing memory as sprites, the showcase's four ball sprites selected, with the selection bar over them](images/gfx-tab.png)

1. **Show memory as** — how memory is drawn: as characters, sprites, bitmaps, screens or a font per row. Each button
   but **Font per row** says the size of a cell.
2. **Graphics view** — opens the View box with the layout and colour options.
3. **Go** — type an address, a label or a range and press `Enter` or **Go**. A range is selected.
4. **The selection** — click a cell to select it; `Shift+click` or drag to select more.
5. **Mark as** — marks the selected bytes as graphics in the listing.
6. **Save…** — saves the selection as a file.
7. **Info line** — what is under the pointer (or at the cursor): the address and the block it is in.

### The five views

| View | Each cell | Use it to find |
|---|---|---|
| **Characters** | 8 bytes, 8 × 8 pixels | fonts and character sets |
| **Sprites** | 64 bytes, 24 × 21 pixels | sprites |
| **Bitmaps** | 8000 bytes, 320 × 200 pixels | bitmap pictures, or a part of one |
| **Screens** | 1000 screen codes, 40 × 25 characters | text screens and character-based pictures |
| **Font per row** | a row of 40 characters, each row with its own font | pictures whose rows use a font each |

Memory that is not loaded is drawn dark. With **Marked graphics** on (in the View box), graphics the listing already
has are tinted orange, so you see at a glance what is still to be found.

### Moving around

- Scroll with the mouse wheel, or type in the **Go** field: an address (`$3000`), a label, or a range (`$2000-$27ff`).
  The view goes there and selects the cell at the address, or the whole range.
- The tab opens where you were: the address at the top of the listing (or of the Memory tab) is at the top here too,
  and the other tabs open where you left this one.
- Point at a cell to read the info line under the view: the address and byte, and what the cell is to the VIC, for
  example `char $41 of the 2 KB at $2800`, a sprite pointer in its VIC bank, or the row and column of a screen and the
  `$d018` value that shows it. The block the byte belongs to is named last.
- Double-click a cell to show it in the listing. **Show in listing** in the selection bar does the same for the
  selection.
- With a cartridge open, the bank picker in the head (**Cartridge bank**) chooses the bank to draw, with arrows for the
  previous and next bank. **All banks** lays every bank out one after the other, at bank addresses such as `1:$8000`.

### The View box

The **Graphics view** button (the sliders icon) opens a box with the options of the view you are in. It closes when you
click outside it or on the icon again.

| Group | Option | What it does |
|---|---|---|
| **Layout** | **Per row** | how many cells a row: characters 16, 32, 40, 64 or **Other…** (1 to 128); sprites 1 to 24; screens 1 to 3 |
| | **Rows**, **Columns** | (Bitmaps) the character rows (0–24) and columns (0–39) of each bitmap to draw; **All** draws it whole |
| | **Zoom** | 1× to 4× |
| | **Offset** | moves the grid one byte back or forward, for graphics that do not start on a cell boundary |
| **Characters** | **Charset** | (Screens) the font the screen codes are drawn with: the C64 ROM's upper or lower case, built-in letters and digits, a charset the analysis found, or 2 KB of memory at an address you give |
| **Colours** | **Multicolor** | draws pairs of bits, each two pixels wide |
| | **Marked graphics** | tints graphics the listing already has orange |
| | **Snapshot's VIC** | (VICE snapshots only) draws in the colours and modes the snapshot's VIC-II had |
| | **BG**, **FG**, **MC1**, **MC2** | the colours the cells are drawn in |
| **Colours in memory** | **Find**, **Colour RAM**, **Screen** | (Bitmaps) takes each cell's colours from memory: see [Colours in memory](#colours-in-memory) |
| **Fonts** | **Screen codes**, **First font**, **Skip where no font can be**, **Rows** | (Font per row) see [Fonts per row](#fonts-per-row) |

### Finding and marking graphics

To mark graphics you have found:

1. Choose the view that fits (**Characters** for a font, **Sprites** for sprites, and so on).
2. Click the first cell. `Shift+click` the last one, or drag over them. The selection bar shows the range and its size.
3. To take the whole thing, use the button the view offers: **Whole charset (2 KB)**, **Whole bitmap (8000 bytes)**,
   **With the sprite pointers (1 KB)** (a screen and the 24 bytes after it) or **All N rows** (fonts per row).
4. Click **Mark as …**. The view's own kind comes first: **Mark as Charset** in Characters, **Mark as Sprite data** in
   Sprites, **Mark as Bitmap** in Bitmaps, **Mark as Screen matrix** in Screens. The other kinds are beside it.

The bytes become a block of that type in the listing, drawn as a picture there when pictures are on (see
[Graphics in the listing](#graphics-in-the-listing)). `Ctrl+Z` undoes it. `Esc` clears the selection.

> **Tip:** When a selection is marked and you switch **Multicolor** on or off, the block's multicolour is set too, and
> the listing draws it the same way. A message says so, and `Ctrl+Z` takes it back.

**Unmark** makes the graphics blocks in the selection plain data again, whatever view you are in. A message tells you
what they were, for example `$3000–$37ff is data now (was Charset)`. The button is grey when the selection holds no
graphics.

The **?** beside the hint in the empty selection bar explains the colours and the clicks of the view you are in.

### A part of a bitmap

Many pictures use only some character rows or columns of a bitmap: a logo at the top of the screen, a strip under a
text screen. In **Bitmaps**, set **Rows** and **Columns** in the View box to the part you want (counted from 0, as the
VIC counts them). The chip shows the size, for example `160×64`, and **All** draws whole bitmaps again.

When the part is narrower than the full 40 columns, **Mark as** marks only the bytes drawn: one block for each character
row. The button's tooltip says how many.

### Colours in memory

A bitmap's colours are not in the bitmap: a hires bitmap takes them from a screen matrix, and a multicolour bitmap
from a screen matrix and colour RAM, which the program fills from a table of its own. To see a bitmap in its real
colours:

1. Go to the bitmap in **Bitmaps** and open the View box.
2. Click **Find** under **Colours in memory**. Mimir looks for the screen matrix (and in multicolour, the colour RAM
   table) that fit the bitmap best.
3. The **Screen** and **Colour RAM** fields show what was found. A note says how it was found and how well it fits,
   for example `Colour RAM · 1 of 3: found by its bytes, fit 62 %`.
4. If it is not right, step through the other places found with the arrows beside each field, or type an address or
   a label yourself.

In each field, `↑` and `↓` or the mouse wheel step the address one byte, and with `Shift` held a row of 40 bytes: a
quick way to line up a table by eye. The list button shows those 1000 bytes in the listing, and **×** goes back to the
view's own colours. Without a place in memory, every bitmap is drawn in the colours of the **Colours** group.

**Save…** and **Add to library** take the colours you see, so a Koala picture saved from here has its real colours.

<!-- shot: gfx-colours-in-memory
setup: the showcase demo loaded; the inspector folded in, the bottom panel closed; Graphics, Bitmaps, $4000 and Go; the
Graphics view box opened; Find, then the next screen found
area: the Graphics tab
-->
![The View box of the Bitmaps view: Find has looked for the logo's colours, and the screen matrix at $6000 is taken](images/gfx-colours-in-memory.png)

1. **Layout** — **Rows** and **Columns** are the part of each bitmap that is drawn.
2. **Multicolor** — multicolour bitmaps need it on. Then a **Colour RAM** field is shown beside **Screen**.
3. **Find** — looks for the screen matrix (and in multicolour the colour RAM table) that fit.
4. **Screen** — the screen matrix in use; the arrows step through the places found.
5. **Note** — how the place was found and how well it fits.

### Screens

**Screens** draws 1000 bytes at a time as a 40 × 25 text screen, with the font chosen under **Charset**. Type an
address in **Go** to start a screen exactly there.

Hold `Ctrl` with the pointer over a screen: after a moment it is shown alone and large over the window. Turn the mouse
wheel to see the screen before or after, click to select it, and let go of `Ctrl` (or press `Esc`) to close it.

### Fonts per row

Some pictures are made of characters where each character row has its own font. **Font per row** draws them: the same
40 screen codes in every row, each row drawn with the font 2 KB after the font of the row above.

| Option (View box, **Fonts**) | What it does |
|---|---|
| **Screen codes** | where the 40 screen codes are: an address, or a block chosen from **Blocks…**; the arrows step to the previous and next block |
| **First font** | the font of the top row |
| **Skip where no font can be** | passes over memory where the VIC cannot see a font; the box says what was skipped |
| **Rows** | how many rows to draw, 1 to 25 |

### Saving graphics

**Save…** in the selection bar writes the selection as a file. The file is named after the block's label, or after
the kind and address (`charset_2800`, `sprites_2000`, `bitmap_4000`).

| Choice | What you get |
|---|---|
| **Raw bytes (.bin)** | the bytes alone |
| **Charset with its load address (.64c)**, **With its load address (.prg)** | the bytes after a two-byte load address |
| **Koala Painter picture, multicolour (.kla)** | (Bitmaps) a Koala picture, with its colours from memory when they were found with **Multicolor** on |
| **Art Studio picture, hires (.art)** | (Bitmaps) an Art Studio picture, with its colours from memory when they were found with **Multicolor** off |

In **Bitmaps** both pictures are offered; the one that fits **Multicolor** comes first.
| **Image as shown here (.png)** | a PNG of the selection as it is drawn |
| **Kick Assembler source, .byte rows (.asm)** | the bytes as source |

**Add to library** keeps a copy of characters, sprites or a bitmap in the [library](#the-library). **Open in Paint** opens a copy
in [Paint](18-paint.md), to draw on; the program is not changed.

### Sprite colours

The **Graphics** tab draws all sprites in the same colours. To give a sprite block colours of its own, use the
inspector: in its **Preview**, click a sprite to see it enlarged (see
[the inspector](04-side-panel-inspector.md)). Under the enlarged sprite are colour chips: **BG** and **Sprite**, and
for a multicolour sprite **MC1** and **MC2** too. Click one and pick from the 16 C64 colours. The colours are kept with the block: the listing draws
its sprites in them, and **Add to library** takes them. **as the Graphics tab** takes the block back to the shared
colours.

### Graphics in the listing

With **Show graphics as pictures in the listing and the Assembler** on (Settings → **General** → **Listing**, on by
default), the listing draws sprites, charsets and bitmaps as they look instead of as `.byte` rows:

- a charset as rows of 32 characters, sprites 8 a row with their addresses (or names) under them, a bitmap as a
  picture;
- in the colours of the Graphics tab, multicolour as the VIC registers say or as set for the block, and sprites in
  their own colours when the block has them;
- a click on a character, a sprite or a bitmap cell selects its bytes, and hovering one shows where it is.

The source and the export still write `.byte` rows. In an Assembler project the same pictures are drawn in the editor
(see [the Assembler](10-assembler.md)).

> **Note:** In an Assembler project the Graphics tab also has a **Draw** switch, for drawing in the program's own
> graphics. It is described in [the Assembler](10-assembler.md).

## Data graphs

Sine tables, curves and ramps are hard to read as numbers. Data graphs draw them: each data block's values as a small
graph at the start of the block in the listing.

To show them, open the listing's view menu and switch on **Data graphs** under **In the listing** (or use the palette's
"Listing: show a graph of each data block's values at its start"). The choice is kept. In an Assembler project, the
**Graphs** button does the same in the editor.

- Blocks of bytes, tables, words and low/high tables get a graph when they have at least 8 values that are not all the
  same. A block shown as code, or folded, has none.
- Values are drawn signed, around a zero line, when that makes the curve smoother.
- The left side shows the highest and lowest value (`$fc (252)`); the right side the size and how it was read
  (`256 bytes, signed`). Point at the graph to read a value: `$0a0a · #85: $f2 (242)`.
- Click the graph to select that value's bytes, `Shift+click` to extend the selection, or drag to select a stretch.
  The listing does not scroll away while you do.

## The Memory tab

The **Memory** tab shows memory as the VICE monitor prints it: the bytes in hex, in groups of four, beside the same bytes
as text. Use it to read text, find strings and byte patterns, and mark text blocks. Open it from the row of editor tabs
(or the palette's "Show memory as the VICE monitor does").

<!-- shot: mem-tab
setup: the showcase demo loaded; the inspector folded in, the bottom panel closed; the Memory tab; m 0801 08ff in the
command field and Enter; Find as Bytes: a9 00 and Enter
area: the Memory tab
-->
![The Memory tab showing the showcase as hex and text, with a byte search, its matches and the first one selected](images/mem-tab.png)

1. **Show memory as** — how the text column is read: hex and text, PETSCII or screen codes.
2. **Memory view** — the View box: bytes per row, lower case, block colours.
3. **Command field** — a VICE monitor command, for example `m 0801 08ff` or `ii 0400`.
4. **Copy selection** — copies the selected bytes as VICE prints them; with nothing selected it is **Copy all**.
5. **Find** — search for text or bytes; every match is marked, and the arrows go from one to the next.
6. **Dump** — one row per line: the address, the bytes, the text.
7. **Info line** — the byte under the pointer (or at the cursor) in hex, decimal and binary, as PETSCII and as a
   screen code, and its block.

### The three modes

| Mode | VICE command | The text column shows |
|---|---|---|
| **Hex and text** | `m` | the bytes as PETSCII |
| **PETSCII** | `i` | the bytes as PETSCII text |
| **Screen codes** | `ii` | the bytes as screen codes, inverse ones drawn inverted |

The **Memory view** box has **Per row** (8, 16, 32, 40 or 64 bytes a row, the same in every mode), **Lower case** (the
text in the lower-case font) and **Block colours** (each byte coloured as its block in the listing). The chips in the
head say what is set, for example `16 bytes a row · upper case · block colours`.

Memory that is not loaded is left out, with a line such as `$c000–$cfff not loaded`. With a cartridge open, the bank
picker works as in the Graphics tab.

### The command field

Type a monitor command in the field and press `Enter` or **Go**: `m 0801 08ff` shows that range as hex and text,
`ii 0400` jumps to `$0400` as screen codes. The mode follows the command.

### Selecting and copying

| Key or mouse | What it does |
|---|---|
| click | puts the cursor on a byte |
| `Shift+click`, drag | selects |
| arrows, `PageUp`, `PageDown` | move the cursor; with `Shift` they extend the selection |
| `0` | **Select to the next 0**: from the cursor to the 0 byte that ends its text; press again to take in the next text too |
| `Enter` | marks the selection as text (screen codes in **Screen codes**), named after its first word |
| `Ctrl+C` | copies the selection as VICE prints it |
| `Esc` | clears the selection |
| double-click | shows the byte in the listing |

With a selection, the bar above the dump shows its range and block, **Select to the next 0**, and the buttons
**Mark as Text**, **Mark as Text (screen codes)**, **Mark as Bytes** and **Mark as Code**, then **Show in listing**.
With **Lower case** on, the text buttons mark mixed-case text: **Mark as Text (mixed case)** and
**Mark as Text (screen codes, mixed case)**. The button that `Enter` presses is highlighted: plain text in **Hex and
text** and **PETSCII**, screen codes in **Screen codes**.

### Finding text and bytes

The find row is always there, above the dump. `Ctrl+F` in the dump puts you in its field.

1. Choose **Text** or **Bytes**.
2. Type what you look for. Text is found both as PETSCII and as screen codes. Bytes are typed in hex, `a9 00 8d`, and
   `??` stands for any byte.
3. Press `Enter` for the next match and `Shift+Enter` for the one before (in the dump, `F3` and `Shift+F3`). The row
   says where you are, for example `1 of 2 matches · PETSCII`.

`Esc` in the field clears the search and goes back to the dump.

### The tabs follow each other

The listing, the **Graphics** tab and the **Memory** tab show the same place: switch tabs and the address at the top
stays the same. In the Blocks view, `Shift+click` on a block opens it in the view that suits it: graphics in
**Graphics**, text in **Memory** (see [the side panel](04-side-panel-inspector.md)).

## Music

The analysis finds SID music in a program: a player with an init routine, a play routine called each frame, and the
data it plays. It becomes a **music** block in the listing, with its own entry in the Blocks view and a play button.

### The music block in the inspector

Put the cursor in a music block and the inspector shows what was found:

| Row | What it says |
|---|---|
| **Init** | the address that starts a song |
| **Songs** | when the program starts each song with a routine of its own, how many and where |
| **Commands** | when the program calls the player with a command in A, the command for a frame |
| **Volume** | when the player never sets the volume, the value Mimir sets for it, as the program does |
| **Outside** | bytes outside the block that the player uses |
| **Init gets** | the X and Y values the program gives init |
| **Play** | the address called each frame (or `none: init starts the samples` for sample players) |
| **Samples** | for sampled sound: the NMI or IRQ that plays it, how many a second, and the SID registers it writes |
| **SID regs** | how many SID registers the player writes |
| **Evidence** | why the analysis took it for music |
| **Export** | the `.sid` file the export writes for it |

### Playing music

To hear a tune:

- click **Play in Mimir** in the inspector, or
- right-click in the music block and choose **Play music in Mimir (…)**, with the block's name in the brackets, or
- click the play button of the block in the Blocks view.

The tune plays in Mimir's own SID player, a small window of the app (below). A small player is put around the block's
bytes: it calls init with song `$00`, then play each frame from a raster interrupt. When the program starts its songs
with routines of its own, or calls the player with commands, the player does the same.

Settings → **VICE & music** → **Play music blocks in** chooses where: **Mimir** (as the app comes), **VICE** or
**DeepSID**. The buttons then say **Play in VICE** or **Play in DeepSID**.

- **VICE** starts with the same small player as a program. Keys `1`–`9` and `0` start songs `$00`–`$09`, `+` and `-`
  the next and the one before, and the border shows the raster time of play.
- **DeepSID** is the online SID player: it plays the `.sid` file in a window of its own and needs the internet.

#### Mimir's own SID player

The tune plays in a small window over the app. It needs neither VICE nor the internet: the tune runs in Mimir's own
C64 with its own SID, by the same rules as in VICE (init with the song, then play each frame from a raster interrupt,
and the program's own routines where it has them).

<!-- shot: sid-player
setup: the showcase demo loaded; the cursor at $1800;
right-click on the block's header, Play music in Mimir ($1800); four seconds of the tune
area: the SID player's window
-->
![Mimir's SID player playing the showcase's tune: the time, the sound as a curve, the three voices and the raster time of play](images/sid-player.png)

1. **The tune** — the block or file, and under it where it is from, its init and play addresses and `$01`.
2. **The time** — how long the song has played, and whether it is playing or paused.
3. **Pause** / **Play** — holds the tune and lets it go on (`Space`). **From the start**, beside it, starts the song
   again.
4. **Song** — the arrows start the song before and the next (`←` and `→`). It says `Song 2 of 5` when the number of
   songs is known, else the song's number as init gets it, `Song $01`.
5. **Scope** — the sound as a curve.
6. **The voices** — each voice as the tune left the SID's registers: the gate (the dot), the note, the waveform (with
   the pulse width), sync, ring and test, attack/decay and sustain/release, and the envelope's level.
7. **Mute** — silences one voice; click again to hear it.
8. **Filter** and **Play** — the filter's kind, cutoff and resonance, the voices that go through it and the volume;
   then how much raster time the play routine took, the last call and the longest, in raster lines and cycles. For
   sampled sound, **Samples** says how many times a second the volume register is written.
9. **SID** — the chip: 6581, 8580, or **As the file says**: the one each `.sid` was made for (the 8580 when it does not
   say).
10. **The volume** — the player's volume, and beside it the level of what goes to the sound output.
11. **VICE's ROMs** or **Stand-in ROMs** — which ROMs the tune's C64 has.
12. **Minimise** — makes the window a strip with the tune's name, its time and **Pause**. The tune plays on.
13. **C64** — mutes the runs of Mimir's C64 while a tune plays here (see [The tune and a run](#the-tune-and-a-run)).

Drag the window by its head. `Esc` or **×** closes it, and that stops the tune.

A tune for two or three SIDs is heard in stereo. The window then has the voices of each SID and a **Filter** line for
each, and the line under the tune's name has their addresses. RSID files, which start their own interrupts, and tunes
for an NTSC C64 play too. A `.sid` that holds a BASIC program, or only the notes of a Compute!'s Sidplayer song, does
not: the window says why.

Minimised, the strip has a button that shows the whole window again; a double-click on the head does the same, both
ways. `Space` and the arrow keys work in the strip too. A tune started while the player is minimised comes in the
strip.

The strip and the whole window have a place each: put the strip in a corner and the window where there is room, and
each comes back where you left it when you switch between them. Until you move the strip it is where the window is.
The whole of the player stays inside Mimir's window: make the window smaller and the strip (or the whole player) moves
in with its edge, and when the window is made larger again it goes back where you put it.

The chip, the volume, both places and whether it is minimised are remembered.

A tune from the library has a row more, above **Pause**: the name of the playlist it is played from (or **Library**,
for a tune played by itself), where the tune is in it (`2 of 5`), and two arrows. The left arrow plays **the tune
before**, the right one **the next tune** (`PageUp` and `PageDown`). At the first and the last tune an arrow is greyed
out. The strip has the two arrows too, on each side of **Pause**. See [Playlists](#playlists).

The player goes on to the next tune by itself. A SID tune has no end of its own, so the row has a choice of when:

| Choice | The next tune plays |
|---|---|
| **Next: after 3:00** (as it comes; 1 to 10 minutes) | when the tune has played that long, or has been silent for five seconds before that |
| **Next: when silent** | only when the tune has been silent for five seconds: a tune that loops plays until you click an arrow |
| **Next: by hand** | never: only the arrows change the tune |

A tune that stops or cannot be played is followed by the next one after three seconds, unless the choice is **by
hand**. The time is the tune's own, so a pause does not count. The last tune of the list plays on. The choice is
remembered.

The tune's C64 uses VICE's ROMs when VICE is set in Settings → Toolchain, else stand-ins of Mimir's own. Most tunes
never call the ROMs and play the same with both. One that does stops with the stand-ins, and the window says so.

#### The tune and a run

A tune in the player and a run of Mimir's C64 (in the Assembler's or the re-assembler's debugger) are not heard
together. The **C64** button in the player's head, also in the strip, picks which one you hear:

| The **C64** button | A run with **Sound** on | The tune |
|---|---|---|
| not pressed (as it comes) | is heard | pauses for the run (*Paused for the C64's run*) and goes on by itself half a second after the run stops |
| pressed | is muted while a tune plays | plays on through the run |

- **The tune comes back** when the run stops at a breakpoint or a **Pause**, when you leave the debugger, when the
  C64's **Sound** is turned off, and at another CPU speed than 100% (the C64 is silent then). **Continue** within half
  a second leaves it paused.
- **A tune you paused yourself** stays paused when the run stops.
- **Play** while a run holds the tune lets it go on over the run, both heard, as before.
- **With the button pressed**, the run is muted only while a tune plays: pause the tune or close the player and the
  run is heard again. The C64 screen's **Sound** box then says *Muted by the SID player while its tune plays*.

The button is remembered. While [SidTracker](17-sidtracker.md) plays, a run is always muted.

With a C64 Ultimate set up, the palette can play the music block at the cursor on its real SID (see
[C64 Ultimate](13-c64-ultimate.md)).

### Samples

Some programs play sampled sound ("digis") instead of, or beside, a SID tune: an interrupt writes the samples to the
SID many thousand times a second. Mimir finds them by running the program's init and its interrupt, and the inspector's
**Samples** row says which interrupt plays them and how fast. **Play in Mimir** plays them as the program does.

### The .sid file

When you export the project, each music block is also written as a PSID file, `music/music_1800.sid`, that any SID
player can play. **Add to library** in the inspector keeps the tune in your library (below).

## The library

The library is a folder of things you want to keep across projects: SID tunes, sprites, charsets, bitmaps, colour
tables, tables of values (a sine, a curve), snapshots, and [SidTracker](17-sidtracker.md)'s songs and instruments. Everything you add is named after where it was found, so you can always tell where it came from. Open it
with the **Library** tab in the row of editor tabs (or the palette's "Show the library…"). While it is shown, the side
panel folds away to give it room.

<!-- shot: lib-tab
setup: the showcase demo loaded; the inspector folded in, the bottom panel closed; the blocks at $1800, $2000, $2800 and
$4000 added (Add the block at the cursor to the library); the Library tab; the sprites' card clicked
area: the Library tab
-->
![The Library tab with a tune, sprites, a charset and a bitmap, the sprites shown in detail](images/lib-tab.png)

1. **Kinds** — show everything or one kind, with the number of each. **SidTracker** has its
   [songs and instruments](#sidtrackers-songs-and-instruments). **Playlists**, last, shows your [playlists](#playlists).
2. **Filter** — by name, source or author.
3. **Import…** — puts files you have already in the library ([below](#importing-files)).
4. **Folder** — opens the library's folder.
5. **A card** — one item; double-click a SID to play it.
6. **The selected card** — its details are shown beside the cards.
7. **Details** — the item drawn large, with its options; sprites also as an animation.
8. **Facts** — where it was taken from: the disk or tape, the file, the project and the addresses.

### Adding to the library

You can add the block at the cursor from several places:

- right-click in a music, sprite, charset or bitmap block and choose **Add to library (SIDs)…** (or Sprites, Chars,
  Bitmaps);
- **Add to library** in the inspector, under a music block or a graphics preview;
- **Add to library** in the Graphics tab's selection bar;
- the palette's "Add the block at the cursor to the library…".

A picture of your computer's goes in as a C64 picture, as sprites or as characters from the Files window, with **Add to
library** in [Convert picture](12-file-manager.md#keeping-it-in-the-library). Sprites and characters made there are kept as
[one file with their colours](#pictures-of-characters-and-of-sprites). What you draw in [Paint](18-paint.md) goes in with **File →
Add to library** there.

Colour tables and sine tables have [more places to add them from](#colour-tables-and-sine-tables). SidTracker's songs and
instruments are [added in SidTracker](#sidtrackers-songs-and-instruments).

The **Add to library** dialog shows what will be kept and asks for:

| Field | What it is |
|---|---|
| **Name** | the item's name, filled in from where it was found |
| **Taken from** | where it came from: the disk, file and address |
| **Author (optional)** | for a SID tune |
| bitmap options | **Multicolor**, the picture format it is saved as, and the **Screen** and **Colour RAM** addresses its colours come from |

The line under the fields shows the file it becomes, in the kind's folder. If the same bytes are in the library already,
the dialog says so; **Add again** adds them anyway. A message confirms where it went, for example
`Added to the library: SIDs\…`.

Debugger snapshots are added from the debugger's **Snapshots** box (see [the debugger](08-debugger.md)).

### Importing files

**Import…** in the Library tab copies files from your computer into the library, several at once:

| Kind | Files |
|---|---|
| **SIDs** | `.sid` |
| **Sprites** | `.mspr`, `.spr`, `.bin`, `.raw`, `.prg` |
| **Chars** | `.mchr`, `.64c`, `.chr`, `.bin`, `.raw`, `.prg` |
| **Bitmaps** | `.kla`, `.koa`, `.ocp`, `.mpic`, `.art`, `.dd`, `.ddl`, `.fli`, `.bml`, `.afl`, `.gun`, `.ifl`, `.fp2`, `.fun`, `.drl` |
| **Colour tables**, **Tables** | `.bin`, `.raw`, `.prg` |
| **Snapshots** | `.vsf` |
| **SidTracker** | `.mtrk` songs, `.mins` instruments |

Most files say what they are and go straight in. A `.bin`, `.raw` or `.prg` does not: Mimir shows each one drawn as its
best guess, and you pick another kind or **Leave it out**, then click **Import**. When the tab lists only sprites,
charsets, colour tables or tables, such a file is taken as that kind without asking.

A file whose bytes are in the library already is not added again. The message says what went in, and which files did not
and why.

### Colour tables and sine tables

A colour table (raster bars, a colour wash) or a table of values (a sine, a curve, the screen rows' addresses) you find
in a program can be kept, and put in a program of your own in the Assembler.

| Where | How to add one |
|---|---|
| **The listing** | Right-click a colour table: **Add to library (Colour tables)…**; another table: **Add to library (Tables)…**; a data block: **Add to library as a table…**; with bytes selected: **Add the n bytes selected to library as a table…** |
| **The inspector** | **Add to library** under a table's or a colour table's **Type** |
| **The Memory tab** | Select bytes, then **Add to library…** in the selection bar |
| **The live code** | Select lines, right-click: **Add the n bytes to the library as a table…** |
| **The Assembler** | Put the caret in a table, or select its lines, right-click: **Add table to the library…**; or **Add to library** in the inspector. A script block: **+ Add to library…** on the line over it |

The **Add to library** dialog then shows the table as it will be used, and asks:

- **As the program has them** or **As the debugged machine has them now** — while you debug. The second takes the bytes
  out of the running machine's memory: a sine the program works out as it starts, or colours it has changed. From the
  Memory tab and the live code it is chosen already.
- **A colour table** or **A table of values (a sine, a curve)** — which of the two it is. Mimir fills in what the block
  says or what the bytes look like.
- **Colours a frame** — for a colour table that is an animation: how many colours each frame has. Leave it empty for one
  table. The colours play as you change it.
- **Bytes**, **Words** or **Low/high byte tables** — for a table of values. The curve is drawn as you choose. **Low/high
  byte tables** are values of 16 bits too: they are written in your source as a table of low bytes and one of high bytes.
  A pair of such tables Mimir found in the program is joined into its values.

**To use one in the Assembler:**

1. Put the caret where the table should go.
2. Click **Insert block**, choose **Table** and then **From the library**, and click the table. Or start in the
   **Library** tab: double-click the table's card, or click **Insert in the source…** beside it.
3. Choose its name and how it is written, and press **Insert**.

**Copy as source** (beside the card, or in its right-click menu) puts the table's lines on the clipboard instead, for the
project's assembler: paste them with `Ctrl+V`, in Mimir or anywhere else. It works in every project.

### Browsing

The cards are newest first. Click a card to show it in detail beside the cards. Right-click a card for its menu:

| Menu item | What it does |
|---|---|
| **Play in Mimir**, **Play in VICE**, **Play in DeepSID** | (SIDs) plays the tune, in the player set in Settings or in one of the other two |
| **Play on the C64 Ultimate (its own SID)** | (SIDs) plays it on a real C64 |
| **Open in SidTracker** | (SIDs) listens to the tune and writes it down as a song you can change (see [Opening a .sid](17-sidtracker.md#opening-a-sid)) |
| **Add to playlist** | (SIDs) puts the tune last in one of your playlists, or in **A new playlist** |
| **Debug from it**, **Open as a project** | (snapshots) see below |
| **Open in SidTracker**, **Play** | (SidTracker's songs) opens the song, or plays it here |
| **Put it in SidTracker's song**, **Move to folder** | (instruments) see [below](#sidtrackers-songs-and-instruments) |
| **Open in Paint** | (sprites, characters and bitmaps) opens a copy to draw on. See [Paint](18-paint.md) |
| **Insert in the source as a block…** | (Assembler projects) puts the item into your source as a block |
| **Copy as source (to paste in the Assembler)** | (colour tables and tables) copies its lines |
| **Show it beside the cards** | shows its details |
| **Show its file** | opens its folder with the file selected |
| **Move to the Recycle Bin** | removes it from the library |

The detail view's head has the pencil, which renames the item, **Show its file**, **Move to the Recycle Bin** and a
**×** that closes it; the play or debug buttons are under it. Removing from the detail view asks first (**Move it** or
**Cancel**). The refresh button reads the library folder again, for files you put there yourself.

### What each kind shows

| Kind | In detail |
|---|---|
| **SIDs** | **Play in Mimir**, **Play in VICE**, **Play in DeepSID**, **Open in SidTracker** (see [Opening a .sid](17-sidtracker.md#opening-a-sid)) and a song to start with; **Add to playlist**; name, author, release, kind, memory, init and play addresses, samples |
| **Sprites** | the sprites with **Multicolor**, the **BG** and **FG** colours (and **MC1** and **MC2** with **Multicolor** on), how many **A row**, and **Zoom**; an animation of them with **Play**, the frames from and to, and frames a second |
| **Chars** | the characters with the same colour options, 8 to 40 a row, and **Zoom** |
| **Bitmaps** | the picture, with **Zoom** (**Fit** or 1× to 3×). A FLI, AFLI or interlaced picture is drawn too, the two frames of an interlaced one blended. A click on it, or **Real size**, shows it as a C64 does: see [below](#a-picture-in-its-real-size) |
| **Colour tables** | the colours played as raster bars and a colour wash, with **Colours a frame**, and the bytes |
| **Tables** | the values as a curve, read as **Bytes**, **Words** or **Low/high byte tables**, and the bytes |
| **Snapshots** | the C64 screen, **Debug from it** and **Open as a project**, and the CPU, `$01`, raster line, C64 time, the disks and tapes it has mounted again, and what wrote it |
| **SidTracker** songs | **Open in SidTracker**, **Play**; title, author, release, length, how many scenes, patterns, instruments and samples it has |
| **SidTracker** instruments | the sound's shape: press it to hear the instrument; **Hear it at** six notes, **Folder**, **Put it in SidTracker's song**; its waveforms, envelope and steps |

Click a sprite or a character to see its bytes. Every kind also lists where it was taken from, when it was added, and
its file.

### Pictures of characters and of sprites

A picture that [Convert picture](12-file-manager.md#keeping-it-in-the-library) makes of characters or of sprites is one item,
and one file, with everything that shows it:

| | What is in the file |
|---|---|
| **Chars** (`.mchr`) | the charset, the screen's codes (`$0400`), the colour of each cell (`$D800`), the background and the shared colours (`$D021`–`$D024`), the mode and the size |
| **Sprites** (`.mspr`) | the sprites of every layer, each one's own colour, the two they share (`$D025`, `$D026`) for each row, the background, how many across and down, and whether they are twice as wide or high |

The card and the details show the picture as a C64 does, so there are no colours to choose.

<!-- shot: lib-chars-picture
setup: the showcase demo loaded; the inspector folded in, the bottom panel closed; a picture of characters and one of sprites
in the library's folder; the Library tab, Chars, the picture's card clicked, then a cell of it
area: the Library tab
callouts:
1. Export and what it writes
2. the picture, or its charset alone
3. the character of the cell clicked
4. its colours
-->
![A picture of characters in the Library tab: Export, Picture and Charset, the picture, and the character of the cell that was clicked](images/lib-chars-picture.png)

1. **Export…** — writes what is chosen beside it: a program that shows the picture, its source for Kick Assembler or 64tass, or
   the ordinary files other tools open. For characters those are three with one name: the charset (`.64c`), the screen (`.scr`) and
   the colours (`.col`). For sprites it is `.spr`, and with a layer shown, **Layer n alone**. If one of the files is there
   already, Mimir asks before it writes any of them.
2. **Picture** or **Charset** — all of it, or only its characters. Sprites in more than one layer have **Layer 1**, **Layer 2** and so on.
3. **What is where** — click the picture: the row and column, the character or sprite there, its colour and its bytes.
4. **Its colours** — with the registers they belong in.

A charset or sprites taken from a program are kept as before: `.64c` and `.spr`, with colours you choose.

### A picture in its real size

Click the picture of a bitmap, or **Real size** beside **Zoom**, to see it as a C64 shows it: its 320 × 200 pixels alone
on black. **2×**, **3×** and **Fill** make it larger, with every pixel still the same size. `Esc`, **Back** or a click
closes it.

An interlaced picture (IFLI, multicolour interlace) is two pictures that a C64 shows in turn, 50 a second, so that the
eye mixes their colours; and it flickers. It does so here too. The number beside **Flicker** is how many a second your
display shows, as near 50 as it can come with each picture shown for as long: 60 on a display of 60 or 120 Hz. Turn
**Flicker** off to see the two blended, without the flicker; Mimir remembers it. If Windows is set to show fewer
animations, it is off until you turn it on.

> **Note:** The flicker is a fast one over a large part of the picture. Leave it off if flickering light can make you ill.

### Using what you keep

- **A SID** plays from the library in any project: double-click its card. In Mimir's player, the arrows then go
  through the library's other tunes, in the order of the cards.
- **A snapshot**: **Debug from it** (or a double-click on its card) starts Mimir's debugger from the moment it was
  taken; **Open as a project** opens it as a VICE snapshot opens: its memory as a program to take apart. Either takes
  the place of the program in the window and of a Debug going on; an Assembler project is closed, saved as it was. A
  snapshot taken of the program that is open is debugged with that program's listing, names and breakpoints instead,
  and the program stays. In an Assembler project, a snapshot of the program your sources build now is debugged in the
  Assembler's debugger with your source lines, and the project stays open; one taken before the code changed is not
  (see [the Assembler](10-assembler.md#snapshots-from-the-library)).
- **A snapshot's disks and tapes** come back with it, whichever way you open it. The library remembers which images were
  mounted when the snapshot was taken, which one was in drive 8 or in the datasette, and where the tape stood. They
  take the place of what is mounted, and the buttons that change disk or tape work as usual. The images are read from
  where they were on this computer: one that has been moved or deleted is named in a message, and the others are
  mounted anyway. An image you dropped on the window is not remembered: mount it from the **File** menu. Snapshots
  saved before Mimir remembered this leave what is mounted as it is.
- **Nothing unsaved is lost without a question**: work without a project that has changes, and snapshots the
  debugger took that are not in the library, are asked about first (**Save as a project…** or **Save to the library**,
  **Do not save**, **Cancel**).
- **In an Assembler project**, **Insert in the source as a block…** puts sprites, a charset, a bitmap, a tune, a
  colour table or a table into your program (see [the Assembler](10-assembler.md)). A picture of characters or of sprites
  goes in with its screen and its colours, each with a label. A FLI, AFLI or interlaced picture
  needs code that shows it: choose it in [the template of its mode](10-assembler.md#showing-a-picture).
- **The files themselves** are ordinary C64 files that other tools open too: `.sid` tunes, `.spr` sprites (64 bytes
  each), `.64c` charsets, Koala, Advanced Art Studio, Art Studio or Doodle! pictures (and FLI,
  AFLI and interlaced ones, `.fli`, `.bml`, `.afl`, `.gun`, `.fp2` and `.drl`), `.bin` tables (the bytes alone) and `.vsf`
  snapshots, each kind in a folder of its own. SidTracker's `.mtrk` and `.mins` are Mimir's own, and so are `.mchr` and `.mspr`:
  [**Export…**](#pictures-of-characters-and-of-sprites) makes ordinary files of them. **Folder** opens the library's folder.

> **Note:** A snapshot in the library holds the C64 alone: its memory, CPU and chips. Its disks and tapes are
> mounted again, but the drive is one just switched on, so a snapshot taken in the middle of a fast loader's work may not
> go on loading. A cartridge is not in it.

### SidTracker's songs and instruments

**SidTracker** among the kinds has two parts: **Songs**, and **Instruments** in a folder for each kind of sound.

<!-- shot: lib-sidtracker
setup: the demo song of SidTracker added to the library, and all its instruments marked and added; the Library tab,
SidTracker, Instruments; the bass clicked
area: the Library tab
-->
![The library's SidTracker instruments in their folders, a bass picked and shown beside the cards](images/lib-sidtracker.png)

1. **Songs** and **Instruments** — which of the two is listed.
2. **The folders** — click one to see its instruments alone, and again (or **All**) to see all of them.
3. **An instrument** — **press it to hear it**, for as long as you hold it down. A double-click puts it in the song that is
   open in SidTracker.
4. **Its folder** — click it to move the instrument to another.
5. **The sound** — press it to hear the instrument again.
6. **Hear it at** — the same, at a low note or a high one.
7. **Folder** — the folders again: click one to move the instrument there.
8. **Put it in SidTracker's song** — opens SidTracker, with the instrument last in its list.

**To add a song**, choose **File → Add to library** in SidTracker. The song is a file of the library from then on:
**Save** writes it there. If the song has a file of its own already, the library gets a copy of it.

**To add instruments**, right-click one in SidTracker's list and choose **Add to library**, or
[mark several](17-sidtracker.md#several-instruments-at-once) and add them at once. A sound the library has already is not
added again, whatever it is called.

**The folders** are **Bass**, **Lead**, **Chords**, **Pads**, **Drums**, **Effects** and **Unsorted**. Mimir picks one from
the instrument's name (*Slap bass*, *Kick 2*), from how it sounds and from how low or high the song plays it. An
instrument it cannot tell the kind of goes in **Unsorted**. To move one, click its folder on the card, pick another
beside the cards, or right-click the card and choose **Move to folder**.

You can make folders of your own too: make one in `SidTracker\Instruments` in the library's folder, put a `.mins` in it,
and click the refresh button. It is then listed after the others.

You hear an instrument with the volume and the SID model that SidTracker has, and nothing in its song is changed.

### Playlists

A playlist is a list of the library's SID tunes in an order of your own. It plays in Mimir's own SID player, where
two arrows play the next tune and the one before. Click **Playlists**, last among the kinds, to make and change them.

<!-- shot: lib-playlists
setup: the showcase demo loaded; four tunes and two playlists in the library's folder; the block at $1800 added to
the library; the Library tab, Playlists; the showcase's tune added to Game music and moved first; Play; the player's
window dragged below the tunes; three seconds of the tune
area: the Library tab
-->
![The Library tab's playlists: two playlists, the tunes of one in order, and the SID player playing its first tune](images/lib-playlists.png)

1. **Playlists** — beside the kinds, with the number of playlists.
2. **New playlist** — type a name and press `Enter` or click the button. Two playlists cannot have the same name.
3. **The playlists** — click one to show its tunes; double-click plays it.
4. **Play** — plays the playlist from its first tune. The pencil beside it renames the playlist, and the bin deletes
   it after asking (**Delete it** or **Cancel**). Its tunes stay in the library.
5. **Add a tune** — pick one of the library's SIDs: it is put last. A tune is in a playlist once.
6. **A tune** — its name, author and release. Double-click it, or click its play button, to play the playlist from
   there. The tune that plays has a frame.
7. **Up**, **down** and **×** — move the tune in the playlist, or take it out of it. It stays in the library.
8. **The tune before** and **The next tune** — the player's arrows, with the playlist's name, where the tune is
   in it, and when the next tune plays by itself (see [Mimir's own SID player](#mimirs-own-sid-player)).

You can also add a tune from its card: right-click it and choose **Add to playlist**, then a playlist or **A new
playlist** (named `Playlist 1`; rename it here). The detail view of a SID has **Add to playlist** too. With another
song than the tune's first picked there, the playlist starts that song.

A playlist always plays in Mimir's own player, whatever player Settings picks.

A tune you rename in the library stays in its playlists, and one you move to the Recycle Bin there is taken out of
them. A tune whose file was taken away outside Mimir stays in the playlist, struck out; the playlist plays the others.

The playlists are kept in `playlists.json` in the library's folder. While another program has that file open, the tab says
that they cannot be read, and none is made or changed. **Try again** reads them once more.

### Library settings

Settings → **General** → **Library**:

| Setting | What it does |
|---|---|
| **Library folder** | where the library is kept; empty: `Mimir\Library` in your Documents folder |
| **Multicolour bitmaps are saved as** | the picture format of a multicolour bitmap: Koala Painter or Advanced Art Studio |
| **Hires bitmaps are saved as** | the picture format of a hires bitmap: Art Studio or Doodle! |
