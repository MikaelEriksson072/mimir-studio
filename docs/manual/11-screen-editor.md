# The screen editor

The screen editor draws a C64 text screen: 40 × 25 characters, each with its colour, plus the border and the
background. You draw with the mouse, type with the keyboard, and pick characters from the C64's character set and
colours from its 16. Use it to make a title screen or a frame for your own program in the Assembler, or to change the
screen of a program while you debug it.

It is the same editor in two places:

- **In an Assembler project** the screen is a block of your source. You draw it, then **Apply** writes the changes into
  the `.byte` lines, or **Insert** puts a new screen in the source.
- **While you debug** (the re-assembler's debugger or the Assembler's, with the run paused) the screen is the C64's.
  What you draw is written into the machine's memory as you draw it, and **Continue** goes on with it.

## Opening the editor

| From | What it edits |
|---|---|
| **Screen editor** in the Assembler's toolbar, with the caret in a block marked `@block screen` | That screen. Its colours, border and background come with it when the source has them (see [How a screen is kept in the source](#how-a-screen-is-kept-in-the-source)). |
| **Screen editor** in the Assembler's toolbar, with the caret anywhere else | A new, empty screen, which **Insert** puts in the source where the caret is. |
| The pencil **Edit the screen** in the head of the C64 screen beside the Assembler's code, when nothing is debugged | A new screen that starts as the C64 screen shows the last run's (an empty one before any run). **Insert** puts it in the source where the caret is. |
| The pencil **Edit the screen** in the head of the C64 screen while debugging, with the run paused | The machine's screen as it stands. See [Editing a debugged C64's screen](#editing-a-debugged-c64s-screen). |

The palette has the toolbar's button too. While a program runs the pencil is greyed: pause the run first, since the
editor writes into the machine while it stands still.

The editor covers the window until you close it. While it is open, every key is the editor's: the window's own keys
(the debugger's among them) do nothing.

## The editor at a glance

<!-- shot: screened-window
setup: a new Assembler project (Kick Assembler); the caret on a new line at the end of main.asm; Screen editor in the
toolbar; Box (Filled box off) round the edge in yellow $a0 characters, then Type the words MIMIR STUDIO in white in the
middle; Select, drag over the words; the pointer on a cell of the box
area: the whole screen editor
callouts:
1. the head: Undo, Redo, File, Name and Insert
2. the tools, Draw first
3. The pen writes (Characters, Colours, Filled box, Reversed)
4. Shown (Grid, Lower case, Mode)
5. the screen with the selection
6. the 256 characters
7. Pen, Background and Border
8. the 16 colours
9. the status line with the cell under the pointer
-->
![The screen editor with a new screen, a yellow frame and the words MIMIR STUDIO selected: the tools on the left, the screen in the middle, the characters and colours on the right](images/screened-window.png)

1. **The head** — what is edited, **Undo** and **Redo**, the **File** menu, and **Apply** or **Insert** (with the new
   screen's **Name**). The close button is at the far right.
2. **The tools** — **Draw** and the five under it, each with its key.
3. **The pen writes** — what a stroke changes.
4. **Shown** — how the screen is drawn.
5. **The screen** — with a frame of the border colour round it.
6. **Character** — the character set's 256 characters to pick from; the one you draw with is named above them.
7. What a colour click sets: **Pen**, **Background** or **Border**.
8. **Colour** — the C64's 16 colours.
9. **The status line** — the cell under the pointer, and at the right end the tool in use.

A pill in the head says how things stand: **not in the source yet** when you have drawn something that **Apply** or
**Insert** has not written, and **written to the C64 as you draw** while debugging.

## Drawing

### Picking a character and a colour

The **Character** grid on the right has the 256 characters by screen code, 16 a row; the lower half is the upper
half reversed. Click one to draw with it; its screen code is shown above the grid (`$a0`, for example).

Under **Colour**, choose what a colour click sets, then click one of the 16 colours:

| Target | What it sets |
|---|---|
| **Pen** | The colour you draw with. |
| **Background** | The screen's background colour (`$D021`). |
| **Border** | The border colour (`$D020`). |
| **Bg 1**, **Bg 2**, **Bg 3** | Shown in the modes that use them: multicolour text's two shared colours, or the extended background colours (`$D022`–`$D024`). |

Point at a target to see its colour now. To pick up what is on the screen, **right-click a cell** (or `Alt+click`): its
character and colour become the pen's.

### The tools

| Tool | Key | What it does |
|---|---|---|
| **Draw** | `D` | Puts the character and colour in each cell you drag over. |
| **Line** | `L` | Drag from one cell to another: a line of the character and colour between them. |
| **Box** | `B` | Drag from a corner to the opposite one: its outline, or all of it with **Filled box** ticked. |
| **Fill** | `F` | Click a cell: it and every cell next to it that is the same (character and colour) get the character and colour picked. |
| **Type** | `T` | Click a cell and type, as on the C64. |
| **Select** | `S` | Drag over a part of the screen to copy, cut, clear or move it. |

While you drag a line or a box it is shown on the screen before you let go. Each stroke is one step that `Ctrl+Z`
takes back.

### What the pen writes

Under **The pen writes**:

- **Characters** — the pen, line, box, fill and paste write the character. Off: only the colours change, and the
  characters stay as they are. Use it to recolour a part of the screen.
- **Colours** — they write the colour. Off: only the characters change. A screen with no colours (a block with no block
  of colours beside it) has this box greyed.
- **Filled box** — **Box** fills the whole box instead of drawing its outline.
- **Reversed** (`R`) — characters typed with **Type** are reversed, as after RVS ON.

**Clear** at the bottom of the tools puts a space in every cell (in the pen's colour, with **Colours** on). It is one
step: `Ctrl+Z` takes it back.

### Typing text

With **Type**, click a cell and type. A letter is the letter; with `Shift` you get the shifted character, a graphics
character in the upper case set, as on the C64's keyboard.

| Key | What it does |
|---|---|
| Arrow keys, `Home`, `End` | Move the caret. |
| `Return` | Goes to the start of the next row. |
| `Backspace` | Takes the character before the caret away. |
| `Del` | Clears the character at the caret. |
| `Esc` | Leaves typing (the tool goes back to **Draw**). |

The text is typed in the pen's colour (with **Colours** on), and reversed with **Reversed** on.

### Selecting, copying and pasting

With **Select**, drag over a part of the screen. Then:

| Key | What it does |
|---|---|
| `Ctrl+C` | Copies the part. |
| `Ctrl+X` | Cuts it: copies it and clears it from the screen. |
| `Del` or `Backspace` | Clears it. |
| `Ctrl+V` | Pastes what was copied: it follows the pointer until you click where it goes. `Esc` lets it go. |
| `Ctrl+A` | Selects the whole screen. |

What you copy is kept between screens, so you can copy a part of a debugged program's screen and paste it into a screen
of your source. A part you cut takes the pen's colour when you change the pen colour (by a click in the colours or a
right-click on a cell), both while it waits for `Ctrl+V` and while it follows the pointer. A part you copy keeps its own
colours.

> **Tip:** To recolour a word, select it, `Ctrl+X`, pick the new pen colour, `Ctrl+V` and click where it was.

### Undo and redo

Every step can be taken back: `Ctrl+Z` (or **Undo** in the head) and `Ctrl+Y` or `Ctrl+Shift+Z` (**Redo**). A stroke,
a typed character, a paste, **Clear**, a colour change, and a screen opened or taken from **File** are each a step.
While debugging, `Ctrl+Z` writes the old bytes back into the machine.

## How the screen is shown

Under **Shown**:

- **Grid** (`G`) — lines between the cells.
- **Lower case** — draws the screen with the character ROM's lower case set (what Commodore+Shift switches to) instead
  of the upper case and graphics set. It is greyed when the screen is drawn with a program's own characters. A screen of the
  source is, when it is called `<name>_screen` and `<name>` is a block marked `@block charset`, as a
  [picture of characters](10-assembler.md#insert-block) from the library is.
- **Mode** — how the characters are drawn:

| Mode | What it is |
|---|---|
| **Text** | The usual text mode: each character in its colour on the background. |
| **Multicolour text** | A cell with a colour from 8 to 15 is drawn in pairs of pixels, with the background, **Bg 1**, **Bg 2** and the cell's colour (`$D016` bit 4). |
| **Extended background** | The top two bits of a screen code pick one of four backgrounds (the background, **Bg 1**–**Bg 3**), so 64 characters can be drawn on any of them (`$D011` bit 6). |

In the Assembler, **Mode** only says how the screen is drawn here; your program sets the mode on the C64. While
debugging it shows the mode the VIC draws in now and cannot be changed.

## The status line

The line at the bottom says what is under the pointer:

```
Column 12, row 3 · cell 132 · screen $0484 · colour RAM $d884 · screen code $a0 · colour 14 light blue
```

- **screen** is where the cell is on the C64's screen. In the Assembler it is `$0400` + the cell, as the screen is
  after a reset (a program that moves the screen with `$D018` and `$DD00` has it elsewhere). While debugging it is where
  the VIC reads the screen now.
- **colour RAM** is the cell's place in colour RAM, `$D800` + the cell, wherever the screen is.
- For a screen of your source, the line also says where the block's own bytes for the cell are in the program.
- The colour is the value in colour RAM, whatever it looks like on the screen (a space shows the background).

Point at the line for an explanation of the addresses. The right end says which tool is in use and what it waits for.

## Screens in an Assembler project

### Drawing a new screen

1. Open a source and put the caret on an empty line where the screen should go (after your code, for example).
2. Click **Screen editor** in the Assembler's toolbar.
3. Draw the screen.
4. Give it a **Name** in the head: its label in the source (`screen` at first, then `screen2` …). A name the program
   already has, or one that is not a label, is refused with the reason.
5. Click **Insert** (`Ctrl+S`).

The screen goes into the source where the caret is, as one step that `Ctrl+Z` in the editor takes back, and the editor
closes. If no source is open, the editor says so: you can still save the screen as a file or copy it as source from
**File**.

### How a screen is kept in the source

**Insert** writes two blocks of `.byte` lines, both marked `@block screen`, and the colours of the screen as names:

<!-- shot: screened-source
setup: continue from the screened-window setup: the Name title, Insert (Ctrl+S); in the Assembler, most rows of both
blocks folded (lines selected, Ctrl+K Ctrl+,) so that all the inserted lines show
area: the Assembler's editor
callouts:
1. the comment line saying what the screen is
2. the block of screen codes at the label title, a row a line
3. the block of colours at title_colors
4. the border and background as names
-->
![The lines Insert writes, most of their rows folded: a comment, the screen codes and the colours as two marked blocks of .byte lines, and the border and background as names](images/screened-source.png)

1. A comment line that says what the screen is.
2. **The screen codes** — a block at the screen's label, 40 bytes a line, a row a line.
3. **The colours** — a block at the label with `_colors` after it.
4. **The border and background** — names with `_border` and `_background` after the label. With multicolour text or
   extended background, also `_bg1`, `_bg2` (and `_bg3`).

The blocks are only bytes in your program: your code copies them to the screen (`$0400`) and colour RAM (`$D800`), and
writes the border and background colours to `$D020` and `$D021`.

The toolbar's **Screen editor** opens a screen of the source again when the caret is in its block. The editor finds
what belongs to it by name: the block of colours at `<label>_colors` (also `_colours`, `_color`, `_colour` or `_col`),
and the numbers given to `<label>_border`, `<label>_background` (or `_bg`) and `<label>_bg1`–`_bg3`. A screen block
written by hand works too, as long as it is marked `@block screen`:

- With no block of colours, the screen is drawn in one colour and **Colours** is greyed; the line under the head says
  what to name the colours block.
- A block of fewer than 1000 bytes is a part of the screen: its rows are drawn, and the rest is shown as not a part of
  it.
- With no line that gives the border or background a number, those colours are not saved, and a message says which
  name is missing.

You can also put an empty screen in with **Insert block** → **Screen** (1000 spaces, aligned to `$400`): see
[the Assembler](10-assembler.md).

### Changing a screen of the source

1. Put the caret in the screen's block.
2. Click **Screen editor**.
3. Draw.
4. Click **Apply** (`Ctrl+S`).

Each `.byte` line that writes a changed byte gets the new value, and the border and background names get their new
numbers, in one step that `Ctrl+Z` in the Assembler's editor takes back. The editor stays open, so you can go on and
apply again.

If you close the editor (`Esc` or the ×) with work that is not written, it asks: **Apply and close** (for a new screen:
**Insert**), **Close without it**, or **Keep editing**.

### Taking the last run's screen

After a run in Mimir that ended, the **File** menu has **Take the C64 screen as the last run left it**: the characters,
colours, border and background that the C64 screen beside the code shows, in place of the screen you edit. It is one
step, so `Ctrl+Z` takes it back. Use it to start a screen from what your program printed.

## Editing a debugged C64's screen

While you debug, in the re-assembler or in the Assembler, pause the run and click the pencil **Edit the screen** in the
head of the C64 screen (see [the debugger](08-debugger.md)). The editor opens on the machine's screen as it stands: the
characters where the VIC reads them now, drawn with the program's own character set, in the mode the VIC is in.

- Everything you draw is written into the machine's memory at once: the screen's characters, colour RAM, and the border
  and background registers. The head says **written to the C64 as you draw**.
- `Ctrl+Z` writes the old bytes back.
- There is no **Apply**: close the editor and **Continue** runs on with the screen as you left it.
- **Mode** shows the VIC's mode and cannot be changed here.

The source of an Assembler project is not changed. To keep what you drew, save it from **File**, or select it, copy it
and paste it into a screen of your source.

### Raster colours

In the whole C64, a program may change the border or background colours during the frame (raster bars, a split
screen). The editor then draws each raster line in the colours the last frame had there, and lists the program's
writes under **Raster colours**.

<!-- shot: screened-raster
setup: an Assembler project (Kick Assembler) opened from a folder whose main.asm loops: wait until $d012 is $80 (lda
#$80 / cmp $d012 / bne), lda #$03 / sta $d020, lda #$00 / sta $d021, wait until $d012 is 0 (raster line 256), lda
#$0e / sta $d020, lda #$06 / sta $d021; Debug in the whole C64, Continue for a second, Pause; the pencil Edit the
screen in the C64 screen's head; the first row of Raster colours picked, then yellow clicked
area: the screen editor's screen and its right-hand side
callouts:
1. the screen drawn with the colours of each raster line
2. Raster colours: a row for each write
3. the row picked
4. the colour clicked
-->
![The screen editor on a debugged C64 whose program changes the border and the background at raster line 128, its writes under Raster colours, the first of them made yellow](images/screened-raster.png)

1. The screen as the last frame drew it, a colour per raster line: here light blue and blue at the top, and from line
   128 the border yellow and the background black.
2. **Raster colours** — each instruction that writes `$D020`–`$D024` during the frame: its colour, the register, the
   raster line and the instruction.
3. The row picked: the border's write at line 128.
4. The colour clicked: the row's `lda #` now writes it, and the screen shows it from line 128 down.

Point at a row to see where the instruction is and how often it writes. When the value it writes is a number in the code
(an `lda #` right before the `sta`), a colour you click is written into that number in the machine's memory, and the
picture shows the frame as it will be drawn. When the value comes from a table or a sum, the row says it has to be
changed in the program.

Your source is not changed by this. To keep the colour, change the number in your source.

## Saving and copying a screen

The **File** menu in the head works in every case:

| Item | What it does |
|---|---|
| **Open a file…** | Takes a screen from a file, in place of this one (one step). A file of 1000 bytes is the characters; one of 2000 is the characters and then the colours; 2 bytes more is a load address before them. |
| **Take the C64 screen as the last run left it** | In an Assembler project, after a run that ended. See [Taking the last run's screen](#taking-the-last-runs-screen). |
| **Save as source (.asm)…** | The screen codes and colours as two blocks of `.byte` lines marked `@block screen`, and the border and background as names, as **Insert** writes them. |
| **Save the characters (.bin)…** | The screen codes, a byte each. |
| **Save the colours (.bin)…** | The colours, a byte each. |
| **Save both in one file (.bin)…** | The screen codes, then the colours. |
| **Save as an image (.png)…** | The 320 × 200 pixels as they are drawn, without the border. |
| **Copy as source** | The text **Save as source** writes, on the clipboard. |

The source is written in the language of the Assembler project (Kick Assembler or 64tass).

## Keys

| Key | What it does |
|---|---|
| `D`, `L`, `B`, `F`, `T`, `S` | Draw, Line, Box, Fill, Type, Select. |
| `R` | Reversed typing on or off. |
| `G` | Grid on or off. |
| Right-click, `Alt+click` | Pick a cell's character and colour. |
| `Ctrl+Z`, `Ctrl+Y` (`Ctrl+Shift+Z`) | Undo, redo. |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | Copy, cut, paste the selection. |
| `Del`, `Backspace` | Clear the selection. |
| `Ctrl+A` | Select the whole screen. |
| `Ctrl+S` | **Apply** or **Insert**. |
| `Esc` | Lets a paste go, leaves typing, drops the selection, or closes the editor (in that order). |

All the app's keys are in [Keyboard shortcuts](15-keyboard.md).
