# The listing

The listing is where you read and shape a program. It shows the program's bytes as the source Mimir will write: code
as instructions, data as `.byte` and `.word` rows, text as strings, graphics as pictures, each in a block with a header
that says what it is. Everything you do here (a name, a comment, a block type, a patch) goes into the project and
into the exported source, and every step can be undone.

This part shows how to read a line, how to move around, and how to name, comment and mark what you find. Open the
showcase demo (**Demo** in the Explorer's **Files** section, or the command palette's "Load the showcase demo") to try
each step as you read: it has every block type, graphics, music and interrupts.

## The listing at a glance

The listing is the first tab of the editor. Above it, the tab row has the listing's tools. Under the tab row, a line
says what the analysis found. Then come the blocks, one after the other, in address order.

<!-- shot: listing-anatomy
setup: the showcase demo loaded (Demo in the Explorer's Files section); G, type 0810, Enter
area: the tab row, the banner and the listing down to $0830: the BASIC block (folded), the Fill block and the start of the code block
callouts:
1. the tab row's tools: Debug, Back, Forward, Previous block, Next block, Go to, Find
2. the banner line with its Keys button
3. the code block's type chip (Code) in its header
4. the coloured stripe at the left edge of a line
5. the offset column (+00001f)
6. the address column
7. the bytes column
8. a hardware name in an operand (CLRSCR)
9. the Listing view button in the top-right corner
-->
![The listing of the showcase demo: the tools in the tab row, the banner, the BASIC, Fill and Code blocks with their headers, offsets, addresses, bytes and hardware names](images/listing-anatomy.png)

1. **The listing's tools** — **Debug** (with the menu of what it runs in), **Back**, **Forward**, **Previous block**,
   **Next block**, **Go to** and **Find**. When the row is short of room they show only their icons; in a narrow
   window they move into a **⋯** menu called **Listing tools**.
2. **The banner** — what the analysis found (blocks, labels, music, graphics, undocumented opcodes). **Keys** (`?`)
   shows the listing's keys.
3. **A block header** — the block's type chip, its name and its range. Click it to select the whole block.
4. **The type stripe** — every line has a stripe in the colour of its block's type.
5. **The offset** — where the byte is in the file it was opened from. **Offset** in the **Listing view** menu turns
   the column off and on.
6. **The address column** — where the line is in memory. The **Listing view** menu can show the line number in the
   `.asm` file instead.
7. **The bytes** — the line's bytes in hex (the first three, then `…`).
8. **Hardware names** — I/O registers, vectors and ROM routines are written by name, in their own colour.
9. **Listing view** — switches for what the listing shows. See [The listing view menu](#the-listing-view-menu).

### Reading a line

A line of code reads from left to right like this:

| Part | What it shows |
|---|---|
| Type stripe | The colour of the block's type. A bookmark adds its own mark here. |
| Offset | Where the byte is in the file it was opened from, as `+000050` (unless **Offset** is off). |
| Address | The line's address in memory, or its line number in the `.asm` file. |
| Bytes | The bytes of the instruction or the data row. |
| Cycles | Only with **Cycles** on: the 6510 cycles of the instruction. See [Cycle counts](#cycle-counts). |
| Source | The label, the instruction or the data, and the comment, as the exported source writes them. |
| Text columns | Only with **Text** on: the line's bytes as PETSCII and as screen codes. |

Labels stand on their own line above the instruction they name. An automatic label says what it is and where it is:
`irq_08b7` is an interrupt handler at `$08b7`, `sub_0866` a subroutine, `loop_0951` a loop, `txt_0f51` a text,
`sine_0bd1` a sine table, `var_0b66` a byte the code writes. The music is `music`: the source loads it with
`LoadSid` and calls `music.init` and `music.play`. Your own names replace the automatic ones everywhere.

Operands that point into the program are written as labels, with `+n` when they point inside a label's block. I/O
registers, vectors and ROM routines are written by their hardware names, such as `VIC_SCREEN_CTRL1` for `$d011`,
`CINV` for `$0314` and `CLRSCR` for `$e544`. Rest the pointer on one to see what it is (see
[Hover boxes](#hover-boxes)).

Comments come in three kinds: the analysis's own (what a block is, why), your end-of-line comments, and your comment
lines and blocks above a line. A comment you wrote has the tooltip "Your comment" and says how to edit or remove it.

### Block headers

Every block starts with a header line. It has:

- a fold button (**Fold** or **Unfold**), the same as `F`;
- a chip with the block's type, in the type's colour;
- the block's name and range, and what the analysis says about it;
- chips for what you have set: a pencil when you set the type yourself ("Type set by you"), **not built** when the
  block is left out of the build, **binary** when it is saved as a binary file, **as code** when the block is shown
  disassembled;
- a **?** when the analysis is not sure of the type (its tooltip says why);
- for a folded block, how many lines are folded;
- for a sprite block, **−** and **+** that give it one sprite less or one more.

The types are:

| Chip | What the block holds |
|---|---|
| **Code** | Instructions. |
| **BASIC** | A BASIC program, listed a line at a time as `LIST` shows it. |
| **Data** | Bytes with no known meaning, written as `.byte` rows. |
| **Text** | A string, PETSCII or screen codes. |
| **Table** | A table of values, such as a sine curve. |
| **Lo/Hi table** | A table of low bytes followed by a table of high bytes (found by the analysis). |
| **Word table** | 16-bit values, written as `.word` rows. |
| **Sprites** | Sprite data, 64 bytes a sprite, drawn as pictures. |
| **Charset** | A character set, drawn as characters. |
| **Bitmap** | A bitmap picture. |
| **Screen matrix** | A 40 × 25 screen of characters. |
| **Music (SID)** | A SID tune: its player and its data. |
| **Fill** | Bytes that all have the same value. |
| **Relocated** | Bytes the program copies elsewhere before it runs them. See [Relocated blocks](#relocated-blocks). |

### Marks and tags on a line

Some lines carry a small tag or a tint:

| Mark | What it means |
|---|---|
| **zero page** | The instruction uses a zero-page address. |
| **ran** | The code ran in a debug run or in Sindri. |
| **delay** | The code is a timing delay. |
| **patch** *name* | The line is part of a patch. The line is tinted; its tooltip says "Patched" and that `P` edits it. |
| **break**, **watch**, **stop** | A breakpoint, a watch or a stop on access is set here. See [the debugger](08-debugger.md). |
| A script's name | A script is linked to the line. See [the scripting guide](../scripting.md). |
| Italic address | The bytes are shown at another address (a view offset). See [View offsets](#view-offsets). |
| Stripe and tooltip "Runs at" | The line is relocated: it is loaded at one address and runs at another. |

### Graphics, music and BASIC in the listing

Sprites, charsets and bitmaps are drawn as pictures in the listing, in the colours of the Graphics tab. Click a
character, a sprite or a bitmap cell to select its bytes. Settings → General → **Show graphics as pictures in the
listing and the Assembler** turns this off; the source always writes `.byte` rows. A music block has a play button.

A colour table (one the analysis found, where a program stores its bytes to the VIC's colour registers, or bytes
marked **Colour table**) is drawn as its colours in a box under its header: a row of cells for each `.byte` line, each
byte its colour (the low nibble, or the high one when every low nibble is 0). The `.byte` lines stay under the box, so
the bytes can still be picked and changed. The pointer over a cell shows its colour, address and row; a click picks its
byte, and a drag over the cells selects them. With the cursor in the table, the inspector plays its rows as frames:
raster bars, a colour wash and every row, with ▶/⏸ and the speed, as the Assembler plays a colour table. The row
length in the inspector sets how many colours a row (a frame) has. With Data graphs on, a colour table drawn so has no
graph.
See [Graphics, memory, music and the library](05-graphics-memory-library.md) for the Graphics and Memory tabs and
for music.

A BASIC program is listed a line at a time, in its own colour, as the C64's `LIST` shows it. Its block is folded
when the file opens.

## Hover boxes

Rest the pointer on an instruction or on a hardware name, and a box tells you what it is. The box closes when you
click, press a key, turn the wheel or move the pointer away. Holding `Ctrl` keeps it from opening.

### Instructions

Rest the pointer on a mnemonic (`lda`, `bne`, `jsr` …). The box shows:

- the instruction and what it does in a few words, such as `lda — load A`;
- its opcode, addressing mode, size and cycles, such as `$bd absolute,x · 3 bytes · cycles 4, 5 when the index
  crosses a page`;
- what it does as a formula, such as `A = M`;
- the **Flags** it changes and how (`N·····Z·`), and the flags it **Reads**;
- notes worth knowing, such as "Clear the carry (CLC) before an addition", or the page bug of `jmp ($xxff)`.

Undocumented opcodes (`lax`, `sax`, `dcp` …) have the same box, with their other names, and a warning when they are
unstable on real hardware.

### I/O registers, vectors and ROM routines

Rest the pointer on a hardware name in an operand to see what the address is.

<!-- shot: listing-register-hover
setup: the showcase demo loaded; G, type 0851, Enter; the pointer resting on VIC_SCREEN_CTRL1 in the line at $0851 (sta VIC_SCREEN_CTRL1, after lda #$1b) until its box opens
area: the box under the line, with the lines above it
callouts:
1. the box's head: $d011 VIC_SCREEN_CTRL1 · VIC-II control register 1
2. the line "Written here: $1b = %00011011 (27)"
3. the Bit and Name columns
4. the What it controls column
5. the Here column
-->
![The box of the VIC-II's control register $d011 under sta VIC_SCREEN_CTRL1, with each bit and the value the line writes](images/listing-register-hover.png)

1. **The head** — the address, the name and what the register is.
2. **Written here** — the value the code writes, in hex, binary and decimal, when a `lda #` before the store says it.
3. **Bit** and **Name** — each bit or group of bits.
4. **What it controls** — what each bit does.
5. **Here** — each bit's value in what this line writes.

The box knows:

- **VIC-II, SID and CIA registers** and the 6510's port at `$00` and `$01`: each bit, what it controls and, on a
  store, what the line writes there.
- **Vectors** in RAM (`$0314` `CINV`, the BASIC vectors at `$0300` …) and the hardware vectors at `$fffa`–`$ffff`:
  what they point to, what the KERNAL sets them to, and what the line writes (`$43 (#<irq_top), the low byte of the
  address`).
- **KERNAL and BASIC routines**: how to call it (`Call: jsr $e544`), what to put in the registers (**Call with**, with
  the values the code sets in a **Here** column), what it **Gives back**, which registers it changes, what to call
  first and the errors it can give.

## Moving around

### The cursor and the keys

Click a line to put the cursor on it. The arrow keys, `PgUp`, `PgDn`, `Home` and `End` move the cursor; with `Shift`
held they select as they move. On a data line, `←` and `→` move byte by byte.

`Enter` follows the operand of the cursor's line: a `jsr`, `jmp`, branch or load goes to its target.

### Go to an address, a label or a range

Press `G` (or `Ctrl+G`, or the **Go to** button) to open **Go to address, label or range**. Type into the field:

- an address in hex: `$1000`;
- a label: `irq_top` (the field suggests labels as you type);
- a range: `$2000-$27ff`.

Press `Enter` or **Go**. A range is selected, end included, ready for **Mark as**. Clicking the cursor's address in
the status bar opens the same box.

### Back and forward

Every jump (a followed reference, a Go to, a click in another view) is kept in a history. **Back** goes to where you
were: press `Esc`, `Backspace` or `Alt+←`. **Forward** goes the other way: `Alt+→`.

`Esc` first closes what is open: a references box, then the Find bar. Only then does it go back.

### Find

Press `Ctrl+F` (or **Find**) to open the Find bar above the listing. Type what you look for. Find searches labels,
instructions, operands, directives, comments and block headers; it does not search addresses or bytes. Use **Go to**
for those.

| Control | Key | What it does |
|---|---|---|
| **Aa** | `Alt+C` | Match case. |
| **ab** | `Alt+W` | Whole word. |
| Previous match | `Shift+Enter`, `Shift+F3` | Goes to the line with a match before. |
| Next match | `Enter`, `F3` | Goes to the next line with a match. |
| Close | `Esc` | Closes the bar. The next `Esc` goes back. |

The bar says where you are ("3 of 17"), or "No results". A match in a folded block unfolds it.

### Next and previous block

`Ctrl+↓` (**Next block**) goes to the next block's header. `Ctrl+↑` (**Previous block**) goes to the start of the
cursor's block, and from there to the block before.

When the program comes from a disk or a tape, `Alt+↓` opens the next program on it and `Alt+↑` the one before.

### Following a reference

Click a label in an operand to go to it. Click its `+n` to go to the exact byte it points at. Click a hardware name
to see a short note of what it is. **Back** takes you back to where you clicked.

### The references box

Click the line of a label (the label's own line) and a box opens under it, beside the code, with every place that
refers to it. This is the quickest way to answer "who calls this?" or "who writes this byte?".

<!-- shot: listing-references
setup: the showcase demo loaded; G, type irq_top, Enter; a click on the line irq_top: (the label's own line)
area: the references box beside the code under the label's line, with the block's header above
callouts:
1. the head: the label's name, its address and the number of references
2. Show in the Cross-references tab
3. Close the references
4. a reference's address (in the last row)
5. its kind
6. the line that refers to it
7. the label and offset it is under
-->
![The references box of the IRQ handler irq_top: the four lines that write its address into the IRQ vector, a low byte and a high byte each time](images/listing-references.png)

1. **The head** — the label, its address and how many references it has.
2. **Show in the Cross-references tab** — the same list in the bottom panel.
3. **Close the references** — closes the box (`Esc` does too).
4. **Address** — where the reference is. Click a row to go there.
5. **Kind** — `call`, `jump`, `branch`, `read`, `write`, `read+write`, `pointer`, `low byte`, `high byte` or
   `named`.
6. **Line** — the instruction that refers to it.
7. **In** — the label and offset of the place that refers to it.

The box shows ten rows at a time and scrolls for more. When you go to a reference and then go **Back**, the box is
there again. A click on the label's line while the box is open closes it. A double-click renames the label instead.

A label with no references says why that can be: an entry point, a vector, or data reached only through a computed
address.

For a zero-page variable, click its `.label` line: the box shows every access to it, in a frame of the warning
colour.

`X` shows the cross-references of the cursor's line in the bottom panel's **Cross-references** tab. See
[the bottom panel](04-side-panel-inspector.md).

### Bookmarks

A bookmark is a note on an address or a range, with a title and a colour. Press `B` on a line to add one, or to edit
the one there. The editor opens in the side panel's **Bookmarks** view, and the listing shows the address or range it
will cover as you type.

A bookmarked line has a mark in its left margin; a bookmarked range has a stripe. Click the mark to see the note.
`F2` goes to the next bookmark and `Shift+F2` to the one before. `Ctrl+B` opens the Bookmarks view. See
[the side panel](04-side-panel-inspector.md) for the editor and the list.

### Looking at a block the other way

Hold `Ctrl` with the pointer on a line. After a moment a box opens beside the line with its block the other way
round:

- on code: the bytes, eight to a row, with their PETSCII and screen-code text;
- on data: the bytes disassembled as code, from the start of the block, or from the byte under the pointer.

The box goes on into the next blocks, with a divider at each. Click a byte in it to pick that byte in the listing;
`Shift+click` extends the selection. Turn the wheel with `Ctrl` held to scroll the listing under it. The box stays
while you hold `Ctrl`.

This is a quick way to check whether a data block is really code, or whether a run of code is really text. To see
every data block as code at once, use **Data as code** in [the listing view menu](#the-listing-view-menu).

## Selecting lines and bytes

- **Click** a line to put the cursor on it.
- **Shift+click** another line, or drag over the lines, to select a range. Dragging past the top or the bottom
  scrolls the listing.
- **Click a block header** to select the whole block.
- **Click a byte** on a data line to pick that byte alone. `Shift+click` or a drag extends the selection byte by
  byte, and `Shift+←` and `Shift+→` do the same from the keyboard.

A selection shows its size in a chip beside its first line, such as `17 bytes ($11)`, and the status bar shows its
range, such as `sel $0816–$0826 (17 B)`.

What you do next acts on the selection: **Mark as**, merge, junk, relocate, patch, copy. With nothing selected, most
commands act on the cursor's line or its block.

## Labels

### Renaming a label

1. Put the cursor on the label's line, or on the instruction it names, and press `N` (or double-click the line).
2. Type the new name.
3. Press `Enter`. Every reference to it is renamed with it.

An empty name gives the label its automatic name back. `Esc` cancels.

A line with no label gets one the same way: the box then says "Add label at $xxxx".

`Shift+N` renames the label that the cursor line's operand names. On `lda l_3000`, it renames `l_3000` without going
there first.

> **Tip:** When you name a routine, Mimir can remember it and suggest the name in other projects that have the same
> routine. Routines no one has named can also get a name from what they do, such as `clear_screen` or `wait_raster`.
> See [the side panel, the inspector and the bottom panel](04-side-panel-inspector.md).

### Zero-page variables

The analysis gives the zero-page bytes the program uses names of their own, written as `.label` lines. Rename one
like any label: every access to the byte (and to the next byte, for a pointer) uses the new name. Its rename box is
framed in the warning colour, as a reminder that the name is shared by every access.

The right-click menu has more for a zero-page variable: join two bytes into one 16-bit variable (a low byte and a high
byte), or split a 16-bit variable into two.

## Comments and empty lines

| Key | What it adds | Written in the source as |
|---|---|---|
| `;` | A comment at the end of the cursor's line. | `; …` or `// …` after the instruction |
| `/` | A comment line above the cursor's line. | Its own `//` line |
| `*` | A comment block above the cursor's line. | A `/* … */` block |
| `Shift+Enter` | An empty line above the cursor's line. | An empty line |
| `Shift+Backspace` | Removes an empty line above the cursor's line. | |

A double-click on a data line also opens its end-of-line comment, and a double-click on a comment line you wrote
edits it.

In the editing box, `Enter` saves an end-of-line comment or a comment line; a comment block takes several lines, so
`Ctrl+Enter` saves it (or **Save**). Saving an empty text removes the comment. `Esc` cancels.

To remove a comment quickly, rest the pointer on it and press `Delete`. This removes the comments you wrote. A comment
the analysis writes stays, and a message says so: write your own with `;` in its place.

Right-click an empty line you inserted for more: turn it into a comment line or a comment block, write a comment
above it, move the comment line there, remove it, remove all the empty lines there, or insert another one.

A block's own comment, written above the block in the export, is in the inspector's **Comment** field. See
[the inspector](04-side-panel-inspector.md).

## Block types

The analysis decides what each byte is. When it is wrong, or not sure, you tell it. Your choice is kept in the project
and wins over the analysis from then on.

### Mark as

Select the bytes (or put the cursor on a line) and press a key, or right-click and choose **Mark selection as**:

| Choice | Key | Use it for |
|---|---|---|
| **Code** | `C` | Instructions. |
| **Bytes (.byte)** | `D` | Data with no other meaning. |
| **Words (.word)** | `W` | 16-bit values: addresses, pointers. |
| **Text (PETSCII)** | `T` | Text printed through the KERNAL. |
| **Text (screen codes)** | | Text written straight to the screen. |
| **Text (PETSCII, mixed case)** | | PETSCII text in upper and lower case. |
| **Text (screen codes, mixed case)** | | Screen-code text in upper and lower case. |
| **Table (curve/values)** | | A table of values, such as a sine curve. |
| **Colour table** | | The C64's colours, a byte each: raster bars, a colour cycle, a fade. Drawn as its colours. |
| **Sprite data** | | Sprites, 64 bytes each. |
| **Charset** | | A character set. |
| **Bitmap** | | A bitmap picture. |
| **Screen matrix** | | A screen of characters. |
| **Music (SID binary)** | | A SID tune. |
| **Fill** | | A run of one value. |
| **Junk (left out of everything)** | | Bytes that are not part of the program. See [Junk](#junk). |
| **Clear override (automatic)** | `U` | Back to what the analysis says. |

What is marked:

- With a selection: the selection.
- With no selection: from the cursor's line to the end of its block. The menu then says **Mark from here as**.
- With one byte picked: **Code** starts code at that byte and runs to the end of its block; **Words** makes a word of
  the byte and the one after it. The menu says **Mark $xxxx as**.

The marked block is framed for a moment with "Marked as" and its type, so you can see what changed. A selection picked
byte by byte keeps the types of the parts of the blocks around it that it cuts.

The inspector's **Type** list does the same for the block at the cursor. See
[the inspector](04-side-panel-inspector.md).

> **Note:** Bytes that are relocated are marked where they run, on the lines inside the relocated block, not where
> they are loaded. A message says so when you try.

### Auto merge

When you mark a range as a type, it joins the blocks of the same type right before and right after it, in the same
file, into one block. Text joins only text of the same encoding. Three stretches of `.byte` rows split by the analysis
become one block with one mark.

A table or a colour table goes on past a label the same way. If it ends at a label, put the cursor on the first row
after it and mark that as **Colour table**: the two become one table, and the label stays inside it. You can also
select from any row of the table over the label and mark the selection.

Turn this off in Settings → General → **Auto merge when marking blocks**.

### Back to what the analysis says

Press `U` (**Clear override (automatic)**) on a block you marked. The analysis decides its type again. The inspector's
**Type** list has the same as **Automatic (clear override)**.

### Splitting, joining and moving lines

| Key | Command | What it does |
|---|---|---|
| `S` | **Split block at $xxxx** | Splits the block in two at the cursor's line (or the picked byte). Both parts keep the type. |
| `J` | **Join … with the next block** | The bytes from the cursor to the end of the block join the next block, in its type. |
| `Shift+J` | **Join … with the previous block** | The bytes from the start of the block to the cursor join the previous block. |

You can also drag a line at a block's edge into the block next to it. Drag the line by its address or bytes: a chip
says what will happen, such as "↑ Move $0960 into the Text block above". Let go to move it; `Esc` cancels. The
right-click menu's **Block** submenu has the same as **Move $xxxx into the previous block** and **Move $xxxx into the
next block**.

### Merging blocks

- **Merge with previous block** and **Merge with next block** (the right-click menu's **Block** submenu, or the
  inspector's **Merge with previous** and **Merge with next**) join the block at the cursor with its neighbour, in the
  type the menu names.
- **Merge range into one block…** (`M`) opens a dialog. Give the **Start**, the **End (included)** and the **Block
  type**. **Merge…** shows the blocks that will become one, and asks you to confirm.

Code stays split per routine when it is merged by type alone; merge it with the code next to it to make one block.
`Ctrl+Z` undoes a merge.

### Block size

Press `L` (**Block size…**) to set exactly where the block at the cursor starts and ends. Give the **Start** and the
**End (included)**, or the **Size (bytes)** in decimal or as `$` hex.

When the block gets smaller, the dialog asks what the bytes it gives up become: they join the block next to them, or
they stay a block of their own type. **Apply** makes the change.

A sprite block has **−** and **+** in its header, which give it one sprite (64 bytes) less or one more. A sprite
pointer often shows only the first of several sprites in a row; **+** takes in the next one.

### Folding blocks

Press `F` (or the fold button in a header) to fold the block at the cursor into its header line, or to unfold it. The
command palette folds many at once:

- **Fold every block that is not code**
- **Fold all blocks**
- **Unfold all blocks**

A folded block's header says how many lines are folded. Find unfolds a folded block when it finds a match in it.

### Memory configuration and VIC bank

The analysis follows what the program writes to `$01` (which ROMs and I/O are seen) and to `$dd00` (the VIC bank),
code path by code path. When it gets one wrong, right-click a line of the code and open **Memory banking**:

- **Memory configuration ($01)** — one of the eight values, or **Detected (automatic)**.
- **VIC bank** — **Bank 0** to **Bank 3**, or **Detected (automatic)**.

The inspector shows the same choices for a code block.

## Entry points and the program start

An **entry point** is an address where code starts that the analysis did not find, such as a routine called only
through a computed jump. Put the cursor on its first line and press `E` (**Add entry point here**). The analysis traces
the code from there. `Ctrl+Z` takes it back.

The **program start** is where Build & Run and the debugger start the program. Mimir finds it from the BASIC `SYS`
line or the load address. To set it yourself, right-click the line and choose **Set as program start**, or use the
Explorer's **Program start** section. **Clear program start** goes back to what was found. See
[the side panel](04-side-panel-inspector.md) and [Export, verify and build](07-export-build.md).

## Leaving bytes out of the source

### Junk

Junk is bytes that are not part of the program at all: garbage after the end of a file, leftovers from a cruncher.
Junk is left out of everything: the listing, the source, the build and the analysis.

- Select the bytes and right-click → **Block** → **Mark selection as junk (left out of everything)**, or **Mark block
  as junk** for the block at the cursor.
- **Mark range as junk… (start, end)** opens a dialog for a range by address. It says how many blocks go with it, and
  trims the range to what is loaded. **Mark as junk** confirms.

The Explorer's **Junk** section lists every junk area, with **Include again** to bring one back. `Ctrl+Z` undoes it
too. See [the side panel](04-side-panel-inspector.md).

### Excluding a block from the build

Right-click → **Block** → **Exclude block from the build** keeps the block in the source but leaves it out of the
build: the source wraps it in a condition that is off. Its header shows **not built**. **Include block in the build**
brings it back. The inspector's **Include in the build** box does the same.

### Saving a block as a binary file

Right-click → **Block** → **Save block as a binary file** writes the block's bytes to a file of their own in the
export's `data` folder, and the source imports it in place of the `.byte` rows. Its header shows **binary**. **Write
block in the source again** undoes it. The inspector's **Save as a binary file** box does the same.

## Code that runs at another address

### Relocated blocks

Many programs copy a part of themselves elsewhere before they run it. The analysis finds the copy loops it can and
shows such a part twice: where it is loaded, as a **Relocated** block, and where it runs, with addresses and labels of
that place. The source writes it with `.pseudopc`.

To relocate a part yourself:

1. Select the bytes, or put the cursor in the block.
2. Press `R` (**Relocate selection…** or **Relocate block…** in the right-click menu's **Program** submenu).
3. Check **Start (loaded at)** and **End (included)**, and type where it runs in **Runs at**.
4. Press **Relocate**.

On a relocated block, `R` opens **Relocated block**, where you can change where it runs or press **Stop relocating**
to read it where it is loaded again. Relocated lines have a stripe and a tooltip that says where they run and where
they are loaded.

The bottom panel's **Relocated** tab lists every relocated block and the copy loops found, with buttons to relocate
what a loop copies. See [the bottom panel](04-side-panel-inspector.md).

### View offsets

A view offset shows bytes at another address **in the listing only**. Use it when bytes are loaded at one place but
you think of them at another (a cartridge bank seen at `$8000`, a part a loader puts elsewhere), and nothing in the
program copies them.

1. Select the bytes, or put the cursor in the block.
2. Press `O` (**Show selection at another address (listing only)…** in the right-click menu's **Program** submenu).
3. Type the address in **Shown at**, such as `$c000`, or an offset such as `+$b700`.
4. Press **Show there**.

The addresses of those lines turn italic in the accent colour. References that point into the new range are written
as labels there. The source and the build still use the loaded addresses.

On a view offset, `O` lets you change it or press **Remove offset**. The Explorer's **View offsets** section lists them
all, and the command palette's **Remove all view offsets** removes every one.

## Patches

A patch writes new code over the program's bytes: a cheat, a fix, a removed check. The original bytes are kept, so you
can switch a patch off and on.

<!-- shot: listing-patch
setup: the showcase demo loaded; G, type 0851, Enter; Shift+↑ to select the lda #$1b line above too (the two lines lda #$1b, sta VIC_SCREEN_CTRL1); P; type lda #$0b over the first line
area: the Patch dialog
callouts:
1. Name
2. Fill the rest with
3. the code editor's Addr and Bytes columns
4. the Original column
5. Keep the cycle count
6. Overwrite past the range
7. the bytes: how many, what is written over what
8. Apply patch
-->
![The Patch dialog over two lines of the showcase demo: lda #$1b written over with lda #$0b, the new code beside the bytes it assembles to](images/listing-patch.png)

1. **Name** — the patch's name, shown in the listing's tag and in the Explorer.
2. **Fill the rest with** — what fills the range when the new code is shorter: **NOP ($ea)** or **the bytes that are
   there**.
3. **Addr** and **Bytes** — each line's address and the bytes it assembles to, as you type.
4. **Original** — the original instructions you have written over.
5. **Keep the cycle count** — the patch must take as many cycles as the original. The foot of the editor counts them.
6. **Overwrite past the range** — the code may be longer than the range and write over the bytes after it.
7. **The bytes** — how many of the range's bytes the code takes, the bytes it **writes** and the bytes they go
   **over**. When the code does not assemble, the error is here.
8. **Apply patch** — writes the patch (`Ctrl+Enter`).

To patch code:

1. Select the lines to replace, or put the cursor on one line.
2. Press `P` (**Patch selection with new code…**).
3. Write the new code. The editor starts with the lines you selected; typing at the start of an instruction writes
   over the whole of it. `Tab` goes to the next instruction and `Shift+Tab` to the one before.
4. Press **Apply patch**.

The patched lines are tinted and tagged with the patch's name. On a patched line, `P` opens **Edit patch**, with
**Save patch** to keep the changes.

The right-click menu has a submenu for each patch on the line: **Edit patch…**, **Switch on** or **Switch off** (the
original bytes come back), **Save as PRG…** and **Remove patch**. The Explorer's **Patches** section has the same for
every patch. The export writes each patch's source to a `patches` folder.

When the project's source is 64tass, the patch is still written in Kick Assembler; **Write in 64tass** rewrites it when
it gives the same bytes.

## Cycle counts

Turn on **Cycles** in [the listing view menu](#the-listing-view-menu) to see the 6510 cycles of every instruction in a
column of their own:

| In the column | Meaning |
|---|---|
| `4` | The instruction takes 4 cycles. |
| `4+` | One more when the index crosses a page. |
| `2/3` | A branch: 2 cycles not taken, 3 taken (`2/4` when the target is in another page). Click it to mark the branch as taken. |

Select a range, or click a block header, to count it. Each line in the range then shows the running total, and the
inspector's **Cycles** section shows the total on this path, the total with no branch taken, and a box for each
branch to mark it taken. A `jsr`'s subroutine is not counted.

## The listing view menu

The **Listing view** button (the sliders icon in the top-right corner of the listing) opens a menu of switches. They
change what you see, never the source.

| Switch | What it shows |
|---|---|
| **Data as code** | Every block that is not code disassembled, to find code that is marked as data. A bar above the listing tells you to select the real code and press `C`; **Show as classified** turns it off. |
| **Offset** | Where each byte is in the file it was opened from, such as `+000050`, left of the address: a PRG's after its load address, a cartridge's in the `.crt`, a snapshot's in the `.vsf`. On until you turn it off. |
| **Cycles** | The cycles of every instruction. See [Cycle counts](#cycle-counts). |
| **Text** | Each line's bytes as PETSCII and as screen codes, in two columns at its right (`V`). Text among code, or code among text, shows at once. |
| **Graphs** | A small graph under each data block's header that draws its values as a curve. See [Graphics, memory, music and the library](05-graphics-memory-library.md). |
| **Left column**: **Address** or **Line** | The memory address, or the line number in the `.asm` file. |

The command palette has the same switches ("Listing: show cycle counts…" and the others).

## The banner and the keys box

The line under the tab row says what the analysis found in the file. When the file is packed, a bar above the listing
offers **Unpack**; see [Unpacking and packing](06-unpack-pack.md).

**Keys** (or `?`) opens **Keys in the listing**, a box with the listing's single keys in four groups: names and
comments, moving and looking, blocks, and running. `Esc` closes it. **Dismiss** hides the banner line; `?` still shows
the keys.

## Copying lines as source

Select lines and press `Ctrl+C`. The lines are copied as the source writes them, with their labels and comments, and
the headers of the blocks the selection covers whole. With no selection, `Ctrl+C` copies the cursor's line.

The right-click menu also has **Copy address $xxxx**, and **Add the lines to the re-assembler code library…**, which
keeps the code to look up later. See [the side panel](04-side-panel-inspector.md).

## The right-click menu

Right-click a line for everything you can do with it. The menu changes with the line: a label, a code line, a data
line, a music block, a patched line.

<!-- shot: listing-context-menu
setup: the showcase demo loaded (window 1480 × 1100); G, type loop_0951, Enter; right-click the instruction under loop_0951 (lda colors_0d11,x); the pointer resting on Block so its submenu is open
area: the right-click menu and its Block submenu, with the line it was opened on
callouts:
1. Rename loop_0951…
2. Comment at the end of the line…
3. Insert above
4. Add bookmark…
5. Mark from here as
6. Block (its submenu open)
7. Program
8. Show cross-references
-->
![The listing's right-click menu on the first instruction of loop_0951, with its Block submenu open](images/listing-context-menu.png)

1. **Rename** — rename the line's label (`N`), or **Add label at $xxxx…** on a line with none. Under it, a second
   **Rename** renames the label the operand names (`Shift+N`), here `colors_0d11`.
2. **Comment at the end of the line…** — the end-of-line comment (`;`).
3. **Insert above** — a comment line (`/`), a comment block (`*`) or an empty line (`Shift+Enter`).
4. **Add bookmark…** — a bookmark on the line (`B`), or **Edit bookmark…** and **Remove bookmark**.
5. **Mark from here as** — the block types. See [Mark as](#mark-as).
6. **Block** — fold, split, join, move, merge, size, breakpoints, debugging from here, exclude from the build, save as
   binary, junk.
7. **Program** — entry point, program start, patch, scripts, relocate, view offset, packing.
8. **Show cross-references** — the Cross-references tab (`X`).

The menu's items, top to bottom:

| Item | What it does |
|---|---|
| **Play music in Mimir** (or in VICE or DeepSID) | On a music block: plays the tune. |
| **Add to library (…)…** | On sprites, a charset, a bitmap, a colour table, another table or music: keeps it in your library. See [Graphics, memory, music and the library](05-graphics-memory-library.md). |
| **Open in Paint (a copy, to draw on)** | On sprites, a charset or a bitmap: a copy of it in [Paint](18-paint.md). The program is not changed. |
| **Add to library as a table…** / **Add the n bytes selected to library as a table…** | On a data block, or on the bytes selected in data or a table: keeps them as a table, to put in a program of your own. See [Colour tables and sine tables](05-graphics-memory-library.md#colour-tables-and-sine-tables). |
| **Patch "name"** | On a patched line: **Edit patch…**, **Switch on** / **Switch off**, **Save as PRG…**, **Remove patch**. |
| **Rename …** / **Add label at $xxxx…** | Renames the line's label (`N`). |
| **Rename …** (a second one) | Renames the label the operand names (`Shift+N`), when that is another label. |
| **Name it … (known from …)** / **Forget …: not this routine** | A routine known from another project: take its name, or say it is not that routine. |
| **16-bit variable** | Joins two zero-page bytes into one 16-bit variable, or splits one. |
| **Comment at the end of the line…** | `;` |
| **Insert above** | **Comment line…** (`/`), **Comment block…** (`*`), **Empty line** (`Shift+Enter`), and removing empty lines (`Shift+Backspace`). |
| **Add bookmark…** / **Edit bookmark…** / **Remove bookmark** | `B` |
| **Link … to a script** | Links the line's label, or the name its operand uses, to one of the project's scripts or to a new one; in the Scripts tab a click on the name writes it in the code. See [the scripting guide](../scripting.md). |
| **Mark … as** | The block types. |
| **Block** | **Fold block** / **Unfold block** (`F`), **Split block at $xxxx** (`S`), **Join … with the next block** (`J`) and **with the previous block** (`Shift+J`), **Move $xxxx into the previous block** / **next block**, **Merge with previous block** / **next block**, **Merge range into one block…** (`M`), **Block size…** (`L`), the breakpoints, watches and **Debug from here** of [the debugger](08-debugger.md), **Exclude block from the build**, **Save block as a binary file**, **Mark block as junk**, **Mark range as junk…**. Each is there only where it can be done. |
| **Program** | **Add entry point here** (`E`), **Set as program start**, **Clear program start**, **Patch … with new code…** (`P`), new scripts from the lines (see [the scripting guide](../scripting.md)), **Relocate …** (`R`), **Show … at another address** (`O`), and packing the lines with Brokkr or Exomizer (see [Unpacking and packing](06-unpack-pack.md)). |
| **Memory banking** | **Memory configuration ($01)** and **VIC bank**. See [Memory configuration and VIC bank](#memory-configuration-and-vic-bank). |
| **Show cross-references** | `X` |
| **Copy … selected lines** | Copies the selected lines as source (`Ctrl+C`). |
| **Add the lines to the re-assembler code library…** | Keeps the code in the re-assembler code library (with nothing selected: **Add the block …**). |
| **Copy line** | Copies the line as source. |
| **Copy address $xxxx** | Copies the address. |
| Copy into a scratchpad | Copies the block or the bytes into a script's scratchpad. See [the scripting guide](../scripting.md). |

The menu works from the keyboard too: `↑` and `↓` move, `→` or `Enter` opens a submenu, `←` or `Esc` leaves it, and
`Enter` chooses. Any other key closes the menu and does what it does in the listing.

## Undo and redo

Every change in the listing is one step: a name, a comment, a mark, a merge, a patch, a bookmark. `Ctrl+Z` undoes the
last one and `Ctrl+Y` redoes it. The command palette's **Undo** entry says what the next undo takes back.

## Keys in the listing

The single keys work when the listing has the keyboard focus. [Keyboard shortcuts](15-keyboard.md) lists every key of
the app.

| Key | What it does |
|---|---|
| `N` / `Shift+N` | Rename the line's label / the label its operand names. |
| `;` | Comment at the end of the line. |
| `/` / `*` | Comment line / comment block above the line. |
| `Shift+Enter` / `Shift+Backspace` | Insert / remove an empty line above the line. |
| `Delete` | Remove the comment under the pointer. |
| `B` | Add or edit a bookmark. |
| `F2` / `Shift+F2` | Next / previous bookmark. |
| `G`, `Ctrl+G` | Go to an address, a label or a range. |
| `Ctrl+F`, `F3`, `Shift+F3` | Find, next match, previous match. |
| `Ctrl+↓` / `Ctrl+↑` | Next block / previous block. |
| `Enter` | Follow the operand. |
| `Esc`, `Backspace`, `Alt+←` | Back. |
| `Alt+→` | Forward. |
| `Alt+↓` / `Alt+↑` | Next / previous program on the disk or tape. |
| `X` | Cross-references of the line. |
| `F` | Fold or unfold the block. |
| `V` | Text columns on or off. |
| `Ctrl` held | The block the other way: code as bytes, data as code. |
| `C`, `D`, `W`, `T` | Mark as code, bytes, words, text. |
| `U` | Back to what the analysis says. |
| `E` | Add an entry point. |
| `S` | Split the block. |
| `J` / `Shift+J` | Join with the next / previous block. |
| `M` | Merge a range into one block. |
| `L` | Block size. |
| `P` | Patch. |
| `R` | Relocate: runs elsewhere. |
| `O` | Show at another address. |
| `Ctrl+C` | Copy the lines as source. |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo. |
| `?` | The keys box. |
| `F7` | Verify. See [Export, verify and build](07-export-build.md). |
| `F5` | Build & Run. |
| `Ctrl+F5` | Debug in Mimir. See [Debugging in Mimir's C64](08-debugger.md). |
| `F8`, `Shift+F8`, `Ctrl+F10` | Breakpoint, watch, debug and run to here. |
| `Ctrl+Shift+P` | The command palette: every command. |
