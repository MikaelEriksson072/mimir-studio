# The Assembler

The Assembler is where you write your own C64 programs in Mimir. An **Assembler project** is a folder of Kick Assembler
or 64tass sources, opened in Mimir's window like any project: the **Assembler** tab lists the files beside the code,
checks what you type as you type it, and writes it to its file at once. **Run** builds the main file with the real
assembler and starts it in Mimir's C64 or in VICE, **Debug** goes through it an instruction at a time, and Graphics,
Memory, the inspector and the Explorer show the program your sources make. Use it to start a program from nothing, or
to go on writing a program you have re-assembled.

An Assembler project has no analysis, listing or generated source: the sources are the program. Everything that
describes the bytes (a block of sprites, a table, a screen) is written in the source itself, so the project stays a
plain folder you can build outside Mimir too.

## Assembler projects

### Starting a new project

To make a new Assembler project:

1. On the start screen, click **New project…**.
2. Click **Assembler**.
3. Type a **Name**. **Folder it goes in** shows where the project's folder is made; **Change…** picks another place.
4. Choose what it is **Written for**: **Kick Assembler (KickAss.jar)** or **64tass**.
5. Choose the **Type of project**: **Program**, a PRG that is loaded and started with RUN, or **Cartridge**, a CRT that
   starts as the C64 is turned on. For a cartridge, choose [which one](#the-six-cartridges) and where the program runs.
6. Tick **Create a git repository (.git) in the folder** if you want one. Its `.gitignore` leaves out what builds and
   Pack write (`out`, `packed`, `build`). The box is greyed when Mimir finds no git on the PC.
7. Click **Create project**.

![New Assembler project: a cartridge, its six kinds and where the program runs](images/asm-new-cartridge.png)

1. What the project is built as.
2. Which cartridge, when it is one.
3. Where the program runs: in the cartridge, or in RAM.

**Assembler…** on the start screen, then **New…**, makes one in the same way.

The folder gets its project file and the sources to start from, and opens in the window on the **Assembler** tab:

| Type | What is in it |
|---|---|
| **Program** | `main.asm`: an empty program, with the BASIC line that RUN starts it with and a `start` that returns to BASIC at once. |
| **Cartridge** | `main.asm`: a program that starts and writes its name. In a cartridge of many banks, and when it runs in RAM, it has a second part, `part2.asm`, write a line too: called in another bank, or loaded from the cartridge. `cart.asm` has the names and macros, and is written by Mimir. |

`F5` builds and starts either of them as it is.

### Opening a folder of sources

**Open folder…** on the Assembler page opens a folder of sources you already have as an Assembler project. Folders you
opened are listed under **Opened before**, with the date: click one to open it again, or the × to take it off the list
(the folder stays as it is). A folder that is not there any more says **not found** and cannot be opened.

Mimir sees in the main file whether it is Kick Assembler or 64tass, by what only one of them takes. When nothing in it
tells, it is the assembler that **Settings → Assembler output** had in the work you came from: Kick Assembler, unless
you changed it. The status bar says which it became, and **Language** in [the project's
settings](#the-projects-settings) changes it.

### Continuing a re-assembled program

In a re-assembler project, **File → Continue in the Assembler…** (or the palette) makes a new Assembler project of the
program you have re-assembled, to go on writing as your own. The dialog asks for the name, the folder and the
assembler as **New…** does, and says how many sources and marked blocks it will make. **Create and open** writes the
re-assembled source (it builds the program byte for byte) with every block that is not code marked in it (sprites,
charsets, music, tables, text …, see [Blocks in the source](#blocks-in-the-source)), plus the files they load. The new
project opens in place of the old one, which is saved and left as it is. A cartridge cannot be continued this way.

### What is different in an Assembler project

- The editor tabs are **Assembler** (first), **Spindle**, **Cartridge**, **Graphics**, **Memory**, **Scripts**, **Git**,
  **Library**, **[SidTracker](17-sidtracker.md)** and **[Paint](18-paint.md)**. A project that is a cartridge has no **Spindle**, and one with
  Spindle no **Cartridge**. There is no listing and no **Drive code** tab. The Assembler tab stays open
  behind the others with its files and its debugger, and gets the room as the Scripts tab does: the side panel and
  the bottom panel fold away while it is shown and come back on another tab.
- The title bar has the file manager, the C64 Ultimate, the terminal, the user manual and settings, but no Verify,
  Export or Run: **Run** is in the Assembler's own toolbar, and `F5` runs from any tab. The **File** menu mounts disk
  images, inserts tape images and saves the project.
- Files dropped on the window are copied into the folder (see
  [Files dropped on the window](#files-dropped-on-the-window)); disk and tape images are mounted instead.
- **The program the sources make** is what the other views show. Graphics, Memory, the inspector, the Explorer's
  **Program** section, Blocks and Symbols show it with the names of your sources. Everything that would show an address
  in the listing (**Show in the source**, a double-click in Memory, the memory map) opens the Assembler tab at the line
  that writes that byte. See [the side panel and the inspector](04-side-panel-inspector.md) and
  [Graphics and memory](05-graphics-memory-library.md).
- **The inspector follows the caret.** The line the caret is on picks the first byte it writes, so the inspector shows
  the block there (its kind, range, label, the source line and a preview), and the status bar shows the address.
  Several lines selected select the bytes they write. See [The inspector's Type](#the-inspectors-type-and-multicolor).
- A script's changes to the program are worked out but not made, as in safe mode; what else it asks for (files, disks,
  the library) is done. See [the scripting guide](../scripting.md).

### The project's settings

The sliders button at the right end of the Assembler's toolbar (**Assembler project settings**, also in the palette)
opens **Settings → Assembler project**. It replaces the Analysis and Assembler output pages of a re-assembler project.

| Setting | What it does |
|---|---|
| **Language** | Kick Assembler or 64tass: what Mimir checks the sources as, and what Run, Build and Release build with. |
| **Main file** | The source that Run, Build, Release and Debug build; the others are what it imports. |
| **More arguments** | Extra arguments to the assembler for this project, after the toolchain's. Mimir's check takes their definitions too: Kick Assembler's `-define DEBUG`, 64tass's `-D NAME=value`. |
| **Debug runs in** | **Whole C64** (the default) or **Memory only**. See [Debugging](#debugging). |
| **Code Mimir writes → Hardware registers and KERNAL routines** | How the code Mimir writes for you names the hardware: names from `include/c64-hardware.asm`, names defined in the sources, or real addresses (`$d020`, `$ffd2`). It applies to programs Import disassembles, the templates and the KERNAL tab. What you write yourself is never changed. |

Language, main file and arguments are saved in the project file; where Debug runs is kept by the app for the folder.
A problem in a definition from **More arguments** shows as a problem on `<command line>`; clicking it opens this page.

## The Assembler tab at a glance

<!-- shot: asm-window
setup: the showcase demo loaded; File → Continue in the Assembler… (Kick Assembler), Create and open; the output panel
opened on Problems; Scripts in the code and Macros and code folded at the foot of the file list
area: the whole window
callouts:
1. the file list (Files) with its header buttons
2. the tabs of the open files over the code
3. the check's status at the start of the toolbar (Ready · … bytes)
4. Run and its arrow (Build and release)
5. Debug and its arrow (What Debug runs in)
6. the view buttons Split, Cycles, Graphs, Format assist, Insert block, Screen editor and C64 screen
7. the output panel's tabs (Problems, Build, Last run, KERNAL …)
8. Scripts in the code at the foot of the file list
9. Macros and code under it
-->
![The Assembler tab of a re-assembled program: the file list on the left, the main source with its tab and toolbar, the output panel below it on Problems](images/asm-window.png)

1. **The file list** — the project's files and folders. See [Files](#files).
2. **Tabs** — one for each open file. See [Tabs over the code](#tabs-over-the-code).
3. **The check** — what Mimir's own assembler says of the program as you type. See [Mimir's check](#mimirs-check).
4. **Run** — builds the main file and starts it. See [Running the program](#running-the-program).
5. **Debug** — starts the program a step at a time. See [Debugging](#debugging).
6. **View buttons** — see [The toolbar](#the-toolbar).
7. **The output panel** — problems, the last build, the last run and the tools under the code. See
   [The tabs under the code](#the-tabs-under-the-code).
8. **Scripts in the code** — the script blocks of your sources. See [Script blocks](#script-blocks).
9. **Macros and code** — your libraries and the templates. See [Macros, code and templates](#macros-code-and-templates).

### The toolbar

| Button | What it does |
|---|---|
| Check status | **Ready** with the program's size and where a run starts, or the first problem with its file and line. A click goes to the problem. |
| Main file pill | Shown when another file is open: the main file's name. A click opens it. |
| **Split** | A second editor beside the first. See [The split editor](#the-split-editor). |
| **Cycles** | Each instruction's 6510 cycles beside its line number. See [Cycles and byte counts](#cycles-and-byte-counts). |
| **Graphs** | Graphs of data lines above them. See [Graphs of data](#graphs-of-data). |
| **Format assist** | On or off; its arrow shows [where jumps go](#where-jumps-go-scope-trace), moves [loops a step in](#loops-a-step-further-in), lays out the source now and opens the rules. See [Format assist](#format-assist). |
| **Insert block** | A block at the caret. See [Insert block](#insert-block). |
| **Screen editor** | Draw a C64 text screen. See [the screen editor](11-screen-editor.md). |
| **C64 screen** | A C64 screen beside the code: what the program prints and draws while it runs in Mimir. |
| **Run** and its arrow | Build and start the program; the arrow has Build, Release… and more. |
| **Debug** and its arrow | Debug the program; the arrow picks what it runs in. |
| **Drive code** | The program's own 1541 code beside the code. See [The drive's code](#the-drives-code). |
| **Assembler project settings** | The sliders icon: the project's settings. |

The view buttons from **Split** to **C64 screen** are icons; their names are in their tooltips, and a lit button is
on. In a narrow window **Drive code** shows only its icon too. While the program is debugged, Run and Debug are
replaced by the debugger's buttons (see [Debugging](#debugging)).

## Files

### The file list

The list on the left is the project's folder as a tree, folders first. `.git`, `node_modules` and the like are left out,
and so is the project file. Click a file to open it, click a folder to fold it in or out; the arrow keys and `Enter`
work in the list too. The main file is marked **main**, a file with changes not yet written has a dot, and a file with
problems shows how many.

The buttons in its **Files** header:

| Button | What it does |
|---|---|
| **New file** (+) | A new file, named in the list itself. See [New files](#new-files). |
| **New folder** | A new folder. |
| **Import…** | Files from the PC or a disk or tape image. See [Import](#import). |
| **Export to a disk image…** | The program and any files on a D64 or D81. See [Export to a disk image](#export-to-a-disk-image). |
| **Export…** | The program, an address range or the chosen file in another format. See [Export](#export). |
| **Fold the file list** | Folds the list to a strip, so the editor gets the room. **Unfold the file list** brings it back. |

The folder's name above the list has a ⋯ menu (**The folder**): **Import…**, **Export to a disk image…**,
**Show in folder** and **Read the files again**. The ✕ beside it (**Close the project**) saves the project and goes
back to the start screen. Drag the list's right edge to make it wider or narrower.

Right-click a file or folder (or its ⋯) for its menu:

| Item | What it does |
|---|---|
| **Open** | Opens the file in a tab of its own. |
| **Open in the split** | Opens it in the second editor (`Alt+click` in the list does the same). |
| **Main file: Run and Build build it** | Makes this source the main file (sources only). |
| **Open in Paint** | For a picture's file, `.mchr`, `.mspr`, `.spr` and the like: opens it in [Paint](18-paint.md), where **Save** writes it in the project again. A PNG, a JPG or a GIF has **Convert in Paint…**. |
| **Mount in drive 8** | For a `.d64` or `.g64`: mounts it, so Debug's whole C64 has it in drive 8. |
| **New file…**, **New folder…** | Makes one in that folder. |
| **Import here…** | Import into that folder. |
| **Export…** | Exports this file. |
| **Put on a disk image…** | Export to a disk image, with this file ticked. |
| **Rename…** (`F2`) | The name becomes a field to type in. |
| **Delete** (`Del`) | Moves the file to the Recycle Bin. |
| **Show in folder**, **Copy path** | Shows it in Windows' file manager, or copies its full path. |

To delete several at once, `Ctrl+click` them, or click the first and `Shift+click` the last; `Ctrl+A` selects all. A
folder selected has everything in it. The header then says how many are selected, with a bin and a ✕ (**Select none**,
`Esc`). The bin, `Del` or a right-click → **Delete 3 files…** lists them and asks, and they go to the Recycle Bin.

What you type is written to its file half a second after the last key; `Ctrl+S` writes at once, and everything is
written before the project or the window closes. A file changed outside Mimir (in another editor, by git) is read
again; if it has changes of yours not yet written, they are kept. A file that is not text shows its size and **Show in
folder**, and **Open in Paint** if it is a picture: a source loads it with `.import binary` (64tass `.binary`) or `LoadSid`.

### New files

**New file…** (and + in the header) puts a name field in the list, with a row of kinds under it: **Source**, **Text**,
**Batch**, **Makefile** and **Shell**. A click on a kind gives the name typed so far that kind's extension, or, when
nothing is typed, a free name of that kind (`main.asm`, `notes.txt`, `build.bat`, `Makefile`, `build.sh`). A name with
an extension keeps it; a name without one becomes a `.asm` source.

- A new **batch file** or **shell script** builds the main file as Run does and starts it in VICE, from whatever folder
  it is started in. It uses the tool paths from Settings and the project's own arguments.
- A new **makefile** has the tools as variables and the targets `build` (the default), `run` (build and start it in
  VICE with its labels) and `clean` (delete what the build wrote). It works with GNU make with sh or with cmd.
- A toast says what the new file does.

Text files of many kinds open in the editor with their own colours: batch files, shell and PowerShell scripts,
makefiles, Markdown, JavaScript, Python, JSON, YAML, XML and plain text. In a makefile `Tab` writes a tab character;
a recipe line that starts with spaces is underlined (make would stop at it with "missing separator"), counted in the
file list and listed under **Problems → Makefiles**. Its quick fix (`Ctrl+.`) puts a tab in place of the spaces.

### Tabs over the code

Each open file has a tab over the code. A click in the list opens a file in the **preview tab** (its name in italics),
which the next click in the list replaces. A double-click in the list or on the tab, `Enter` in the list, **Open** in
the menu, or typing in the file keeps it as a tab of its own. The debugger, the problems and go-to-definition open
files in the preview tab.

- × or a middle click closes a tab (what is not written is written first).
- `Ctrl+F4` closes the tab shown; `Ctrl+Tab` or `Ctrl+PageDown` goes to the next tab, `Ctrl+Shift+Tab` or
  `Ctrl+PageUp` to the one before. These work in the list and the output panel too.
- Drag a tab to move it in the row.
- Right-click a tab for **Close**, **Close the others**, **Close those to the right**, **Close all**, **Keep it open**
  (for the preview tab), **Open in the split**, **Main file: Run and Build build it**, **Rename…**, **Show in the
  list**, **Show in folder** and **Copy path**.

A tab's tooltip gives the file's path. Two files with the same name show their folders. A renamed file keeps its tab, a
deleted one is closed. The tabs are kept for the folder and are there when you open it again; with none open the editor
says **No file open**.

### The main file

The main file is the one that is built. Mimir picks the source that starts a program (BasicUpstart, `* =`, `.pc =`) and
that no other source imports, then one called main, then the one nearest the top of the folder. **Main file: Run and
Build build it** in a file's or tab's menu picks another, and **Settings → Assembler project → Main file** does too. The
choice is saved in the project file, as an undoable step.

### Files dropped on the window

Files dropped on the window are copied into the project's folder. Dropped on a folder of the file list, they go in it;
otherwise each goes where its kind belongs: a source beside the main file, a `.sid` in `music/`, sprites in
`sprites/`, a charset in `charsets/`, a picture in `bitmaps/`, text at the top and the rest in `data/`. Nothing is
overwritten: a name that is taken gets `-2`, `-3` … A banner at the bottom says this while you drag, and the folder
under the pointer is marked. The first file copied is opened, and a toast says where the files went. A `.d64`, `.g64`,
`.tap` or `.t64` is mounted in the drive or the datasette as usual.

### Files outside the folder

Sources and data your sources import from outside the project's folder (`#import "C:\c64lib\irq_lib.asm"`,
`../lib/x.asm`, `.import binary`, `LoadSid` …) are read as the build reads them: as a path from the importing file's
folder, as an absolute path, or from the library folders in the arguments (Kick Assembler's `-libdir`, 64tass's `-I`).
They are read again when the window gets the focus back.

A source from outside opens **read only** in a tab of its own, with a lock: a click on a problem in it, `F12` on a name
it defines (macros too) and the debugger open it at the line. You can set breakpoints in it, and Find References takes
it in, but you cannot rename in it, bookmark it or insert blocks there.

### The split editor

**Split** in the toolbar (or `Ctrl+\`; on a Swedish keyboard `Ctrl+§`) opens a second editor beside the first, on the
same file at the same place, so you can write in two places at once. Both show the same files: what you type in one is
in the other at once, undo works in both, and the problems, breakpoints, bookmarks, pictures and the debugger's line
show in both.

- At the top of the split is its file, in a list (the files in tabs, then the folder's sources), a button that puts it
  **under** or **beside** the first editor, and × (**Close the split**).
- Drag the edge between them; a double-click gives each half.
- **Open in the split** is in a file's, a tab's and the editor's menu; `Alt+click` in the file list opens a file there.
- The keys, the menu, Insert block, the libraries and the bookmarks act in the editor used last (its tab has the accent
  colour). A line shown from somewhere else (a problem, a bookmark, Graphics, the debugger) goes to the split when it
  was used last.
- The split's file, side and size are kept for the folder.

## Writing code

### The editor

The editor is the same as the Scripts tab's, with the colours of the project's assembler. It suggests your program's
names (labels and constants the check found) as you type, and pointing at a name shows its value and where it is
defined. Pointing at an instruction or an I/O register shows what it does, as in the listing (see
[the listing](03-listing.md)).

| Key | What it does |
|---|---|
| `F12`, `Ctrl+click` | Go to the definition, in any source of the folder (it is opened). Macros, functions and pseudocommands too. |
| `Shift+F12` | The name's references, in a box under the line: every line in every source where it is used, by file. |
| `F2` | Rename the name in all the sources at once (an undoable step in each file). A new name that is an instruction, a register, or a name the sources already have is refused with the reason. |
| `Ctrl+Shift+O` | Go to Symbol: the names the file defines, with their addresses. |
| `Ctrl+S` | Write the file now. |

A name is a word in the code: not in a comment or a string, not the digits of a number, not Kick Assembler's local
`!labels`. A Kick Assembler `.var` counts as a name too, with the value it has as the assembly ends.

The right-click menu of the editor has, besides the editor's own items: **Insert block…**, **Insert comment block…**,
**Format by the rules**, **Bookmark this line…**, **Add to the macro library…**, **Add to the code library…**, **Add
table to the library…** and **Open in the split** (in the split: **Close the split**). `F1` in the editor also has **Script block: run again** and
**Script block: edit…**.

### Mimir's check

As you type, Mimir assembles the whole program with its own assembler: the main file, what it imports (`#import`,
`.include`), and the data it loads (`LoadSid`, `.import binary`, `.binary`). The status at the start of the toolbar
says **Ready** with the program's size and where a run starts (the SYS of the BASIC line, otherwise the label `start`
or `main`, otherwise the first byte), or the first problem with its file and line. Problems are marked in the files and
listed under [Problems](#problems).

Mimir's assembler knows macros, functions, pseudocommands and segments as Kick Assembler 5.25 does, and macros,
sections, structs and the other directives as 64tass 1.57 does, including all of 64tass's processors. It does not know
Kick Assembler's Java plugins (modifiers other than BasicUpstart, `.modify`, `.filemodify`): where the check cannot
follow, **Run** still builds with the real assembler, whose problems are the ones that count. A program written for a
processor other than the 6510 (`.cpu`) is checked and built, but cannot be debugged.

### Likely mistakes

Some code assembles and is still most likely wrong. Mimir looks for it in the last program that assembled and marks it
with a warning on the line, listed under **Problems → Likely mistakes**:

- A value read as an address: `lda 5` with a decimal number, or `lda COLOR` where the program elsewhere uses `#COLOR`
  (a forgotten `#`).
- Code that runs on into data with no `rts`, `rti` or `jmp` before it.
- Code that never runs: after a `jmp`, `rts` or a branch that is always taken, with nothing pointing at it. Code in a
  `.pseudopc` block (64tass: `.logical`) counts as pointed at by the addresses it runs at.
- `jmp ($xxff)`, which takes the high byte of the address from `$xx00`.
- `sed` with no `cld` anywhere (information).
- In a [cartridge](#building-a-cartridge): a write to the program's own bytes, `sta counter` with `counter: .byte 0`, which
  is lost, for a cartridge cannot be written.
- A label that is never used (information). A table a script block is given (`@in data = speeds_base`) is used. A label of sprites, a charset, a bitmap or a screen (a block marked
  `@block sprite` …) is left out: the VIC finds them by the sprite pointers and `$d018`, not by the name.

The quick fix (`Ctrl+.` on the line) has **Put # before the value**, and **It is meant: mark the line // @ok**, which
adds `@ok` to the line's comment. A line whose comment has `@ok` is left alone.

### What comes next

A small analysis of the lines above the caret suggests what you are most likely to type next. The suggestion is grey
text after the caret: `Tab` takes it, `Esc` drops it, and anything else you type is typed as usual.

- After a branch (`bne `): the label of the loop the code above is in, written as your source refers to it (`loop`,
  Kick Assembler's `!-`, 64tass's `-`). It is offered only where the code looks like a loop.
- After `jmp `: a main loop's label.
- After `#`: a `$`, when your source writes its numbers in hex.
- The other half of an address: after `lda #<irq` / `sta $0314`, `lda #` gives `#>irq` and `sta ` gives `$0315`.
- A row of stores: after `sta $0400,x` / `sta $0500,x`, `sta ` gives `$0600,x`.
- In `.byte` and `.word` lines: `$` or `%` as the value before.

Turn it off in **Settings → General → Assembler → Suggest what comes next as I type**. Your library's macros are also
in the editor's list of suggestions (see [Macros in the suggestions](#macros-in-the-suggestions)).

### Format assist

With format assist on you can type code straight on, without lining anything up: when you leave a line you typed in,
it is laid out by your rules. Labels go to the label column, instructions to the code column, operands and comments to
theirs, and the new line starts where code goes.

- **Turn it on** with the **Format assist** button in the toolbar (lit when on), the item on its arrow, the palette, or
  **Settings → Format assist → Lay out each line as I leave it**. The same switch and rules apply to the 6510 scripts of
  the Scripts tab.
- **Leaving a line** is anything that puts the caret on another line: `Return`, the arrow keys, Page Up and Down, a
  click, Go to line, a problem you go to. A line you only pass through is left as it is.
- **Pasted lines** are laid out as they come in.
- Each layout is an undo step of its own: `Ctrl+Z` takes the layout back and leaves your text.
- **Format the whole file now**: `Shift+Alt+F`, **Format by the rules** in the editor's menu, or the item on the
  button's arrow. With lines selected it lays out only those (**Format the lines selected now**). This works whether
  format assist is on or not; a toast says how many lines changed.

Nothing is assembled: a line is read as labels, a statement and a comment. Strings, comments and block comments are
left as they are. **The rules…** on the button's arrow opens **Settings → Format assist**, which shows a live sample
laid out by the rules as they stand:

| Rule | Choices |
|---|---|
| **Code column** | Where instructions start, counted from the label column (2–16; 8 at first). |
| **Operand** | One space after the instruction, or a column counted from its start. |
| **Comment column** | Where a comment after code goes (16–64; 40 at first), or **As typed**. |
| **Inside a block** | How much more code in a `{ }` (64tass: `.proc`, `.if`, `.macro` …) is indented. |
| **Reached with** | Spaces or tabs. |
| **A label with code after it** | **Stays on the code's line**, **On the code's line when it ends before the code column**, or **Always a line of its own**. |
| **Directives** | **Definitions at the label column, the rest with the code**, **All with the code**, or **As typed**. |
| **A comment alone on its line** | **As typed**, **At the code column**, or **At the label column**. |
| **Instructions** | **Lower case** or **As typed** (both assemblers refuse `LDA` in capitals as Mimir runs them). |
| **Hex digits** | **As typed**, `$d020` or `$D020`. |
| **Values of a row** | The commas of `.byte`, `.word` and `.fill`: **As typed**, `$01,$02` or `$01, $02`. |

Two more switches of format assist, for seeing how the code runs, are off at first. Each works on its own, also with
**Lay out each line as I leave it** off.

#### Where jumps go (scope trace)

The scope trace draws a line beside the code from each branch and `jmp` to the label it goes to, with an arrow at the
label. You see at a glance what a `beq` skips and where a loop begins.

<!-- shot: asm-scope-trace
setup: a folder with one Kick Assembler source (a loop in a loop, a branch ahead, jmp *) opened as a project; the scope
trace and the loops switched on; the caret on the inner loop's bpl
area: the editor
callouts:
1. the outer loop's line
2. the inner loop's line, lit
3. the line of the branch ahead
4. the jump to itself
5. the inner loop's code, two steps in
-->
![The editor with the scope trace on: orange lines back from the branches of a loop in a loop, the one at the caret lit, a blue line ahead to a label, and the loops' code a step further in](images/asm-scope-trace.png)

1. **Back to a label above** — orange: a loop. The shortest lines are nearest the code, so a loop in a loop is drawn
   within its line.
2. **The jump the caret is on** — its line is stronger, and the label's name is marked at both ends.
3. **Ahead to a label below** — blue: code that is skipped.
4. **To itself** — `jmp *`.
5. **The code in a loop a step further in** — the other switch, [below](#loops-a-step-further-in).

- **Turn it on** with **Scope trace** in the menu on the **Format assist** button's arrow, in the palette, or in
  **Settings → Format assist → Show where jumps go (scope trace)**. The 6510 scripts of the Scripts tab have it too.
- With the caret on a label, the lines of all jumps to it are lit. Inside a loop, the line of the loop round the caret
  is a little stronger than the others.
- Point at a line to read what goes where. Click it to go to the label; click it again, or click at the label, to go
  back to the jump.
- A jump of more than 100 lines has only a short dotted mark at each end. The whole line is drawn when the caret is on
  the jump or its label, or when you point at the mark.
- When one end of a lit line is out of sight, its line number is shown at the edge (`↑ 51`). Click the number to go
  there.
- A jump into another file ends in a dot. Click it to open that file at the label.
- Jumps are read from the text as you type, also while the program does not assemble. Labels are found as your
  assembler finds them: `!loop-` and names in scopes in Kick Assembler, `-`, `+` and `_local` in 64tass. What the text
  does not say (`bne *-3`, a label of another file) is taken from the last time the program assembled.
- `jsr` has no line, nor has `jmp ($fffe)` or a jump to an address that is not in your source.

Only what you see changes: nothing is written in the source.

#### Loops a step further in

With this on, the code between a label and the branch back to it stands one step further in, and a loop in a loop two
steps. The label and the branch stay where they are:

```
col:        lda text,x
            sta $0400,x
            dex
        bpl col
        rts
```

- **Turn it on** with **Loops** in the menu on the **Format assist** button's arrow, in the palette, or in **Settings →
  Format assist → The code in a loop a step further in**. The step is the one of **Inside a block**, or 4 columns when
  blocks are not indented.
- The code goes in when you leave the line with the branch, and out again when you take away the branch or the label.
  A line you add in the loop starts where the loop's code is, and one you move or copy into a loop, or out of it, takes
  the steps of its new place. Each move is an undo step of its own.
- This is white space written in the file, as the rest of format assist's layout is; the program is the same. A line
  with tabs keeps them.
- When you switch it, the source you see follows at once (`Ctrl+Z` takes it back). Other files stay as they are until
  you change a loop in them or lay them out with `Shift+Alt+F`.
- A loop is the code from a label to the last branch or `jmp` back to it, when the code runs on all the way between. A
  branch back to a routine far above, past an `rts`, makes no loop.
- A line you have put at a column of your own is left there.

### Comments

In Kick Assembler, typing `/*` puts `*/` after the caret at once, so what you type goes between them. `Backspace` right
after `/*` takes both away, and typing `*/` yourself closes the comment there without leaving a second `*/`. A `/*` in
front of code (to comment it out) gets no `*/`. 64tass has no `/*` comments, so this is Kick Assembler only.

**Comment blocks** are framed comments made from a template: a routine's header, a file's header, a section … Open
**Insert comment block…** from the editor's menu or the palette (it opens [Insert block](#insert-block) at the kind
**Comment**). The templates:

| Template | What it has |
|---|---|
| **Routine** | The routine's name, Description, Parameters, Returns, Clobbers, Created. |
| **File header** | A box with the file's name, Project, Description, Author, Created, Version. |
| **Macro** | A block comment: Description, Parameters, Example, Created. |
| **Interrupt (IRQ)** | Raster line, Description, Next IRQ, Cycles, Created. |
| **Data table** | Description, Format, Size, Used by, Created. |
| **Section** | A name between two lines. |
| **Note** | A text in a box of stars, with By and Date. |

The title starts as the label on the caret's line (or the first code line under it). A field can be text, the date it
is made (with or without the time, in the template's format), the file's name, the project's name or your name, and
everything can be changed in the dialog before it goes in. The lines are previewed as they will be inserted: above the
caret's line, as an undoable step.

**Design…** opens a template's frame and fields: its name, `//` lines or a block comment, the width, the lines at the
top, under the title and at the bottom (what each starts with, is filled with and ends with), what each line of text
starts and ends with, the title's place, the fields (label, filled with, at first; moved up and down, removed, added),
whether an empty field keeps its line, and the date format. **Save as a new template** keeps your own (up to 50, for
every project); **Save** and **Delete the template** work on your own. **Close the design** goes back to the fields.

### Cycles and byte counts

**Cycles** in the toolbar (it stays on) shows each instruction's 6510 cycles after its line number: `4`, `4+` (one more
when an index crosses a page), `2/3` for a branch not taken / taken, and `✓` after a branch you have marked as taken.
The **Cycles** tab under the code counts the lines selected in the editor along one path: the total, the total with
no branch taken, the instructions, how many may take a cycle more, and the JSRs (their routines are not counted). Each
branch has a box that marks it as taken, and a table gives each line's cycles and the sum to its end.

With more than one line selected, the number of bytes those lines write is shown beside the selection, in decimal and
hex (`17 bytes ($11)`). A macro call counts the bytes its macro writes.

### Bookmarks

Bookmarks in an Assembler project are on lines of the sources, as the re-assembler's are on addresses:

- `Ctrl+F2` (or **Bookmark this line…** in the editor's menu) adds or edits the bookmark on the caret's line. With
  several lines selected it marks an area.
- `Alt+F2` and `Alt+Shift+F2` go to the next and previous bookmark (`F2` renames in the Assembler).
- The side panel's **Bookmarks** view (`Ctrl+B`) lists them by file and line. A click shows the note, a double-click (or
  **Go to**) goes to the line; **Filter bookmarks** searches titles, notes and files.
- The editor has **File**, **Line**, **Last line** (**Caret line** and **Selection** take the caret's line and the
  selection), **Title**, **Note** and the colour.
- In the editor a bookmark has a mark in its colour right of the line number (a click shows its note in the list), its
  line is tinted, and an area has a stripe down to its last line.

Bookmarks follow their lines as you type and are kept in the project file. A file renamed in the list takes its
bookmarks along. See [bookmarks](04-side-panel-inspector.md) for the Bookmarks view.

## Blocks in the source

Normally everything your sources write counts as **code**. A **block** says that some bytes are something else, so that
Graphics, Memory, the inspector and the debugger show them as what they are. A block is the lines between two comment
marks:

```
// @block sprite multicolor
ship:   .byte %00000000, %01010000, %00000000
        ...
// @end
```

In 64tass the marks start with `;`. Without `@end` a block goes on to the end of the file. The bytes the lines write
are the block's, also with `.fill`, `.import binary` or a macro.

| Kind | What it is | Words after the kind |
|---|---|---|
| `sprite` | Sprites, 64 bytes each | `multicolor` or `hires` |
| `charset` | A character set, 8 bytes a character | `multicolor` or `hires` |
| `bitmap` | A bitmap of 8000 bytes | `multicolor` or `hires` |
| `screen` | A text screen, 40 bytes a row | |
| `music` | SID music | `init=$xxxx play=$xxxx` |
| `data` | Bytes | |
| `words` | 16-bit words | |
| `table` | A table (low/high tables too) | |
| `text` | Text | `petscii`, `screen`, `petscii-mixed`, `screen-mixed` |
| `fill` | One value repeated | |

`sprites`, `chars`, `font`, `sid` and `bytes` work as kinds too. Without `multicolor` or `hires`, a picture is drawn as
the program's VIC registers say. What is not understood is a warning on its line, and the block becomes data. In the
editor a block's lines have a bar in the kind's colour on the left, and pointing at the `@block` line says what it is.

### Insert block

**Insert block** in the toolbar, **Insert block…** in the editor's menu, the palette, or **Insert in the source as a
block…** in the library's menu puts a block where the caret is (above its line). The dialog shows the lines before
they go in, and inserting them is one undoable step.

<!-- shot: asm-insert-block
setup: a new Assembler project (Kick Assembler); the caret on a new line at the end of main.asm; Insert block in the
toolbar; the kind Table, as it starts: A curve, Sine, 256 values from 0 to 255, 1 wave, a block of the script waveform
area: the Insert block dialog
callouts:
1. the kinds of block (Sprites … Fill, Script, Comment)
2. the As row (Bytes, Words, Low/high byte tables)
3. Its values (A curve, From a file…, Empty .byte lines to fill in, Values typed here, A sequence)
4. the Curve row (Sine, Cosine, Half sines, Triangle)
5. Values, Lowest, Highest and Waves
6. the curve drawn
7. Name (its label)
8. Written as
9. the lines that go in
-->
![The Insert block dialog on Table: a sine curve drawn, written as a block of the script waveform, and the lines that will go in](images/asm-insert-block.png)

1. **The kinds** — what the block is (see the table below).
2. **As** — for data and tables: bytes, words, or tables of low and high bytes.
3. **Its bytes / Its values** — where the bytes come from.
4. **Curve** — the shape, for a table.
5. **Values**, **Lowest**, **Highest** and **Waves** — the curve's numbers.
6. The curve as it will be, and what it is in words.
7. **Name (its label)** — the block's label; never one the program has already, or a mnemonic.
8. **Written as** — how the bytes are written. Except for a script block, a **Where** row under it says where the block
   goes.
9. The lines that go in, as many as it says; **Insert** at the foot of the dialog puts them in.

| Kind | What it inserts |
|---|---|
| **Sprites** | Sprites: 21 rows of 3 bytes in binary and the 64th byte on its own, aligned to `$40`. |
| **Charset** | A character set: a character a line with its number, aligned to `$800`. |
| **Bitmap** | A bitmap of 8000 bytes, aligned to `$2000`; a picture also gives its screen and colours. |
| **Screen** | A screen of 1000 bytes, 40 a line, aligned to `$400`. |
| **Music** | A SID's music at the address it is played from, with its init and play. |
| **Data** | Bytes, words or low/high tables: empty, from a file, typed in or a sequence. |
| **Table** | A table of values: a curve, colours (raster bars, a colour wash, a fade), or values as for Data. |
| **Text** | Text you type, in screen codes or PETSCII, with the end you choose. |
| **Fill** | One value, as many bytes as you ask for (`.fill`). |
| **Script** | A block that calls a script and holds the tables it gives. See [Script blocks](#script-blocks). |
| **Comment** | A framed comment from a template. See [Comments](#comments). |

**Where the bytes come from:**

- **From the library** — its sprites, charsets, pictures, SIDs, tables and colour tables, with previews (see
  [the library](05-graphics-memory-library.md)).
- **From a file…** — a sprite or charset file with or without a load address, a picture in Koala, Advanced Art Studio,
  Art Studio or Doodle format, 8000 raw bytes, a `.sid`, anything as data.
- **Empty .byte lines to fill in** — the number of sprites, characters or bytes you ask for (a screen is 1000 spaces).
  **Sprites** and **Chars** have the inspector's stepper for it: **−**, the number (you can type one) and **+**.

**Written as** `.byte` lines laid out as the kind is drawn, or as **a file of the project** that the source loads
(`.import binary` / `.binary` with its offset and length; music in Kick Assembler with `LoadSid`). A file from outside
or from the library is copied into a folder for its kind beside the source (`sprites/`, `charsets/`, `bitmaps/`,
`screens/`, `music/`, `data/`); a file already in the project is read where it is.

**Where:** **Insert** puts graphics at the caret, aligned as the VIC needs it, and music where it is made for. For another
place, click **Insert at…** beside it (see [Insert at…](#insert-at)). Data, tables, text and fills go **At the caret** or
**At** an address (`* =`).

Music gets the labels `<name>_init` and `<name>_play`. The dialog says when a tune is for two SIDs; see
[Playing a .sid from your own code](#playing-a-sid-from-your-own-code). A `.sid` with samples often has no play, and
`jsr mysong.play` would then crash the program; the comment on the `LoadSid` line says what to call. For a SidTracker song
with samples it is `jsr mysong.location` and `jsr mysong.location + 3`. A picture gives up to four blocks: the bitmap,
its screen (`<name>_screen`) and, in multicolour, its colours (`<name>_colors`) and background (`<name>_bg`).

**A picture of characters or of sprites** from [the library](05-graphics-memory-library.md#pictures-of-characters-and-of-sprites)
goes in with its colours, each part a block with a label. Under **Goes in** you can leave out the screen and the colours, or
take one layer of the sprites.

| Label | Characters |
|---|---|
| `<name>` | the charset |
| `<name>_screen` | the screen's codes, for `$0400` |
| `<name>_screen_colors` | the colour of each cell, for `$D800` |
| `<name>_screen_background`, `_screen_bg1`–`_screen_bg3` | the numbers for `$D021`–`$D024`, those the mode has |
| `<name>_cols`, `<name>_rows` | the size, when it is not 40 × 25 |

| Label | Sprites |
|---|---|
| `<name>` | the sprites, layer after layer from the front, row by row |
| `<name>_multi` | the first multicolour one, when there are hires ones before them |
| `<name>_colors` | each sprite's own colour, for `$D027`–`$D02E` |
| `<name>_mc1`, `<name>_mc2` | the numbers for `$D025` and `$D026`; when the rows have different ones, a table `<name>_shared` with two for each row |
| `<name>_bg`, `<name>_cols`, `<name>_rows` | the background and the size |

The [screen editor](11-screen-editor.md) opens `<name>_screen` with the picture's own characters when it is 40 across.

**Made by a script:** for Sprites, Charset, Bitmap and Screen, the dialog starts with **Script**, the same as the
inspector's [Script](#graphics-from-a-script) of a block that is in the source already. What you can choose for a
block is the same in both places, and it looks the same.

<!-- shot: asm-insert-script
setup: a new Assembler project (Kick Assembler); the caret on a new line at the end of main.asm; Insert block in the
toolbar, the kind Sprites; Script → Templates → Walking figure, its input frames 8; Then another → Sprite flipped
over; the dialog scrolled down to Script
area: the Insert block dialog
callouts:
1. the Script button with the script chosen, and ✕ (No script)
2. the script's inputs
3. the script after it in the series, with Before and Remove and its own inputs
4. Then another
-->
![Insert block on Sprites: the script Walking figure with its inputs, then Sprite flipped over in a series, and Then another](images/asm-insert-script.png)

1. **Script** — the button says the script and opens [the window a script is chosen in](#choosing-a-script): your
   scripts and the templates (the animations) that make this kind of graphics, and **New script** at its foot. **✕**
   is no script: the block is the bytes chosen under **Its bytes**.
2. **The script's inputs** — a field each (an input with alternatives, such as `true` or `false`, is
   [a list](#inputs-with-alternatives)). An empty field is the script's own value, shown in grey, and the line under
   a field says what the value comes to (`2*3` is `= 6 ($06)`). A value it cannot read is said there, and
   **Insert** waits until it is put right.
3. **Then** — a script that goes on with what the one before it made, in a series (see [Script blocks](#script-blocks)): **←** says
   what it takes from that one, its other inputs are fields. **Before** puts a script in before this one, **Remove**
   takes this one out.
4. **Then another** — one more script after the last. Its window lists only scripts that take this kind of graphics
   in.

The scripts are a chain of steps, the same in the dialog and in the inspector. Each script is a framed step with its
number (**1**, **2** …) and a colour of its own; a line with an arrowhead goes from a step to the next and says what
goes along it (*its sprites go on to*), and the last, dashed step with **+** is the one more you can add. What a step
takes from an earlier one (**← sprites** *of anim_walk*) is in that step's colour, and an input's type is coloured
by what it is: a number, a truth value, a text, graphics or a table.

Each kind of block has a colour too, the same in the dialog's row of kinds and in the inspector's **Block**: it marks
the tab that is on, the headings under it and the block's own choices.

Under the scripts, they run a moment after you stop typing and their **Frames** play as the inspector plays a
block's: ▶/⏸, ‹ and › to step, and how many frames and bytes they make (and their colours), so you see the animation
before it goes in. **Insert** puts the block in calling the scripts you chose, with the inputs you typed. For one
script, what the preview made is what goes in, without running the script again (a script that reads the program
itself, its memory or its labels, runs again with the block in it); a series runs as the block goes in. The block and
the scripts' lines are one step to undo, and the inspector then has the same buttons and fields, **Run** and the
frames.

- An animation that draws its own graphics (a star, an explosion, a plasma) needs no bytes: the block is named after
  it, and its lines are what it makes.
- One that moves graphics (turned round, zoomed, scrolled, dissolving; the window says *changes sprites*) chosen as
  the block's first script moves the ones you give the block under **Its bytes**, from the library or a file. They are kept above it as
  `<name>_base`. Left empty, it moves one of its own.

**Music, Data, Table, Text and Fill** have **Script** at the top too. The script is given what you choose for the block
under it (a file, typed values, a curve, the text …) and makes the block's lines from it:

1. Choose the script, or **New script**, and give its inputs their values. The input that takes the block's data has no
   field: it is always the block's.
2. Choose the block's values as you would without a script.
3. Look at what it makes, under the scripts: a curve for a table of numbers, and the first lines the block will have.
4. **Insert**. The values you chose are kept after the block as `<name>_base`. See [A script for music, data, tables and
   text](#a-script-for-music-data-tables-and-text).

A script that makes its own values, such as a sine, asks for none. Music lists only scripts that take the music in: its
address, init and play come from the `.sid`. **Low/high byte tables** are two tables, so they cannot have a script here.
A curve or colours given to a script go in as values, not as a block of *waveform* or *colortable*.

### Data, words and low/high tables

**Data** (and **Table**) have the row **As**:

- **Bytes** — `.byte` lines, 8 a line.
- **Words** — `.word` lines, low byte first (`@block words`).
- **Low/high byte tables** — two tables of 16-bit values, their low bytes at `<name>_lo` and their high bytes at
  `<name>_hi`, for `lda name_lo,x` / `lda name_hi,x`.

The values are **empty**, **from a file** (not for low/high tables), **Values typed here** (numbers such as `$1000`,
`%1010`, `4096`, labels or expressions, with commas or spaces between them) or **A sequence** (**First**, **Step** and
**Count**: the screen rows' addresses are `$0400`, `40`, `25`). A value that does not fit is said, with its number.

Bytes that are the C64's colours: tick **Colours** beside the name. The block's mark then says `colours`, as the
inspector's **Colours** does for a block in the source (see [Colours in the editor](#colours-in-the-editor)): the editor draws the bytes as colours and
the inspector plays them.

### Tables of a curve, and fills

A **Table**'s values can be **A curve** (the default for a table): **Sine**, **Cosine**, **Half sines** (a bounce) or
**Triangle**, with the number of **Values**, the **Lowest** and **Highest** value and the number of **Waves** (`0.5`
and `1.5` too). A lowest value under 0 makes the table signed. The curve is drawn as you choose it, and your last
choices are kept for the next curve.

A curve is **Written as**:

- **A block of the script waveform** (the default) — a [script block](#script-blocks) that calls the script `waveform`
  with the curve's inputs. If the project and the library have no such script, the template *Waveforms, for a script
  block* is added to the project's scripts when the block is inserted. **Edit…** on the block then gives every input
  the script has: 24 shapes (square, saw, harmonics, noise, bell, easing curves, a bouncing ball …), phase, duty, an
  envelope, steps, rounding, mirroring and more.
- **.byte lines of its values** (`.word` for words) with a comment giving the curve and its formula.
- **Its formula** — Kick Assembler's `.fill` (`.fillword`), or 64tass `.byte` / `.word` over `range()`, so the
  assembler works the values out as it builds.

All three give the same bytes. A **Fill** is **Bytes** (1–65536) of one **Value** (`$00`–`$ff`), written as `.fill`.

### Tables from the library

A **Table**'s values can be **From the library**: the colour tables and the tables (a sine, a curve) you have kept, from a
program you took apart, from a debugger or from another project of your own. Click one: a colour table plays, a table of
values is drawn as its curve. **As** starts as the table was kept (bytes, words or low/high byte tables) and can be
changed. A colour table kept with frames gets the mark `colours=n`, so the editor and the inspector play it.

- **Change or animate them…** (**Change or animate the first frame…** when it has frames) takes the colours to
  [Colours](#colour-tables), to edit them or give them an effect.
- **Copy as source** in the **Library** tab copies a table's lines, to paste with `Ctrl+V`.
- To keep a table of your own: put the caret in it, right-click and choose **Add table to the library…**, or click
  **Add to library** in the inspector. While you debug you choose between the bytes the program has and those the debugged
  machine has now. See [Colour tables and sine tables](05-graphics-memory-library.md#colour-tables-and-sine-tables).

### Colour tables

A **Table**'s values can also be **Colours**: a table of the C64's colours (0–15) for raster bars, a colour wash over a
text, colour RAM to cycle or a fade. Everything is chosen by sight, and the table plays as you change it.

<!-- shot: asm-colour-table
setup: a new Assembler project (Kick Assembler); the caret on a new line at the end of main.asm; Insert block → Table →
Colours; Start from Blue bar; Each colour Lines 2; Effect Cycle; paused on frame 3
area: the Insert block dialog
callouts:
1. Start from: the ramps
2. the palette
3. the table's colours (the strip)
4. the tools
5. Each colour: lines and nibble
6. Effect, Frames and Step
7. the raster bars, the colour wash and every frame as a row
8. Written as
-->
![Insert block on Table → Colours: a blue bar, each colour two lines, cycled, played as raster bars, a colour wash and a row each frame](images/asm-colour-table.png)

1. **Start from** — a ramp to begin with: *Blue bar*, *Red bar*, *Green bar*, *Grey bar*, *Purple bar*, *Fire*,
   *Ice*, *Gold*, *Black to white*, *Rainbow* or *By brightness* (all 16 colours from the darkest to the brightest).
2. **Palette** — click a colour to add it at the end of the table, or to put it in place of the colour picked in the
   strip (Shift+click: after it). You can also drag a colour from the palette to where it should go.
3. **The table** — the strip of the table's colours. Click one to pick it; drag it to move it; **Delete** removes it;
   **←**/**→** move the pick and **Alt+←**/**→** move the colour; the keys **0**–**9** and **a**–**f** put that colour
   in.
4. **Tools** — **Reverse** (back to front), **Mirror** (there and back: a raster bar from its top half), **Darker** and
   **Lighter** (each colour one step, keeping its hue where the palette has one), **Remove** and **Clear**.
5. **Each colour** — **Lines**: each colour so many times (a raster bar's lines); and where the colour goes in the
   byte: **As it is** (`$d020`, colour RAM), **High nibble** (a bitmap's screen byte) or **Both nibbles**.
6. **Effect** — what animates the table, as frames: **None**, **Cycle** (the colours move round), **Ping-pong** (there
   and back), **Fade out** (to black), **Fade in** (from black), **Fade to white**, **Flash** (to white and back),
   **Pulse** (to black and back), **Grow** (the colours come one by one), **Sparkle** (colours flash here and there) or
   **Shine** (a light runs over them). Leave **Frames** empty for as many as the effect needs to come round; **Step**
   is how many places the colours move a frame (below 0 the other way).
7. The frames played as **raster bars** down the border, as a **colour wash** across a line, and every frame as a row
   underneath, with ▶/⏸, a frame back and on, and the speed.
8. **Written as** — **A block of the script colortable** (the default): a [script block](#script-blocks) that makes the
   table. With no effect the block holds the table under its name and `name_size` (how many colours); with an effect
   it holds every frame one after the other, a frame a line, `name_size` (colours a frame) and `name_count` (how many
   frames). The template *Colour tables, for a script block* goes in the project's scripts the first time. Or
   **.byte lines of its values**, a frame a line.

**Edit…** on a colortable block opens it with the same strip, palette, effect and player above its inputs: each change
is written into its input's field, and **Run and update** writes the block again. The script also has inputs the
dialog does not show — `repeat`, `length`, `reverse`, `mirror`, `seed` — and its `DARKER` and `LIGHTER`
tables can be changed to fade a colour another way.

In the editor a colour table is drawn as its colours, a row each frame, in place of its `.byte` lines (see
[Colours in the editor](#colours-in-the-editor)).

A raster bar from a table with no effect, a colour each line:

```
        ldx #0
loop:   lda bar,x
        sta $d021
        ; wait for the next raster line
        inx
        cpx #bar_size
        bne loop
```

### Text blocks

**Text** has a box where you type the text as it should look on the C64, and:

- **Characters**: **Screen codes** (written straight to the screen's memory) or **PETSCII** (printed with CHROUT), and
  **Lower and upper case** for the C64's second character set.
- **Ends with**: **Nothing**, **A 0** (Mimir writes the 0), **Its length first** (a byte before the text, 255 at most)
  or **Bit 7 of its last character**.
- **A new line**: **Starts a text of its own** (each line a text with its own end) or, in PETSCII, a RETURN (`$0d`).

The text is written as `.text` lines, 40 characters a line; a character the assembler's strings cannot write becomes a
`.byte`. Before the text the block sets the assembler's encoding, and after it puts back the one your source had there.
What cannot be written (a character the encoding lacks, `@` in a zero-ended screen-code text) is said in the dialog.

### Script blocks

A **script block** calls a JavaScript or Python script (the project's or the script library's, by name) and holds the
tables, texts, constants or code it gives back. Use one for tables that are easier to compute than to type: a sine
table, a sorted record table, unrolled code.

To insert one: **Insert block** → **Script**, or + on **Scripts in the code**. In the dialog:

1. Pick the script: the **Script** button opens [the window a script is chosen in](#choosing-a-script), with the
   project's and the library's scripts and the templates (*Sine table*, *Waveforms*, *Records sorted*, *Code
   written out*, the ten [sprite animations](#sprite-animations), the ten char and six bitmap
   [animations](#char-and-bitmap-animations), and the nine [screen animations](#screen-animations)). A template is
   added to the project when you choose it.
2. Give each **Input** a value: a number (with arithmetic, such as `255+23*2-(3+4)`), a name of the program, or for a
   series **From a table…** of your source. The line under the field says what the value is read as, or what is wrong.
   An input that has alternatives is [a list](#inputs-with-alternatives) in place of a field: `true` and `false`,
   or the values the script names.
3. Tick the **Outputs** to write and give each its label.
4. **Where the block goes** says the file and line, and what that line is inside.
5. **Try it** runs the script and shows the lines it would write without changing the source; **Run and insert** writes
   them. **Insert at…** is there when the script makes graphics first: see [Insert at…](#insert-at).

#### Choosing a script

Wherever a script is picked for a block (the **Script** and **Then** buttons of the script block's dialog and of the
inspector's **Script**), the button shows the script chosen and opens a window of its own:

![The window a script is chosen in, opened from the script block's dialog: the tabs Your scripts and Templates, the templates' language, the search, the categories with their counts, the list in groups, and the script picked described on the right](images/asm-script-picker.png)

1. **Your scripts** has the scripts of the project and of the script library, **Templates** the ready ones. The
   number on each tab is how many it has for what you typed in the search.
2. The templates come in **JavaScript** and **Python**: the same ones, in the language you choose.
3. The search: type part of a name, or what the script does (`sprites`, `table`, `python`, `library`). The window
   opens with the caret here.
4. The **categories**: **All**, **Sprites**, **Chars**, **Bitmaps**, **Screens** and **Other** (tables, colours,
   records, texts, code), each with how many scripts it has. A category with none is grey. Where every script is of
   one kind, as for a block of sprites, there are no categories and the list has their place.
5. The list, in groups by category. In a group, the scripts that draw their own graphics come first, then those that
   change the graphics they are given, each kind by name. The small tag on a row says which (*draws sprites*,
   *changes sprites*, *table*, *colours*, *code*), and the line under the name what the script is for.
6. The script picked: what it does, where it is sorted and why, and its inputs and outputs as it declares them.
7. **Choose** takes it, as a double-click on its row or `Enter` does. ↑ and ↓ move through the list, also while you
   type in the search. `Esc` closes the window and leaves the dialog under it as it was.

The window opens at the script that is chosen now (marked *chosen now*), or where you left it last. Choosing a
template adds a copy of it to the project's scripts.

**Your own scripts are sorted for you.** Mimir reads a script each time it lists it and puts it in a category by
what it does:

- a script that **gives** graphics goes under them: an output `sprite[]` under Sprites, `char[]` under Chars,
  `bitmap` under Bitmaps, `screen[]` under Screens. If it also takes graphics of that kind in, it *changes* them;
  if not, it *draws* its own;
- a script that only **takes graphics in** (a table of a font's widths from `char[]`) goes under what it takes, as
  one that *reads* them;
- otherwise its **name** decides, when it has such a word (`sprite_path`, `font_widths`, `screen_colours`);
- everything else is under **Other**, tagged by what it gives: a table, colours, records, a text, code, numbers.

To put a script somewhere else, say so in the script with a line `// @category sprite` (`#` in Python; `sprite`,
`char`, `bitmap`, `screen` or `other`). The window shows the reason for each script's place under the list's
right side, so you can see why a script landed where it did. More in [the scripting
guide](../scripting.md#g-script-block-category).

#### Inputs with alternatives

An input that is one of a few values is a list (a pull-down menu), so there is nothing to type or misspell:

- a `bool` input lists **true** and **false**;
- a text or a number whose script names its values lists them: how the drawing sprite animations join their sprites
  (**over**, **cut**, **after**), the waveform's shape, envelope and rounding, the colour table's effect and nibble.

The list's first line is the script's own value, such as *over (the script's own)*: choose it to take the value out
of the block again. **Another value…**, last in the list, gives the field back, for a name of your program
(`WIDE`) or arithmetic; the small ▾ beside the field returns to the list. A value the source already has that is
none of the alternatives is a line of the list too, and stays until you choose another.

The same lists are in the inspector's **Script** (a value chosen there runs the script at once) and among the
inputs in **Insert block** when a script makes the graphics. In a script of your own, a `bool` input is a list as it
is; for a text or a number, name the values in its type: `// @in join: text of over|cut|after = "over"` (see [the
scripting guide](../scripting.md#g-script-block-choices)).

In the source the block is comment lines (`// @script`, `// @in name = value`, `// @out name = label`,
`// @generated …`, `// @endscript`) around the lines Mimir writes. A line over the block in the editor says how it
stands (up to date, not run yet, its script or an input changed, changed by hand) and has **▶ Run again** and
**Edit…**. A block is never written unless the sources assemble with it and every label holds exactly what the script
gave; lines you changed by hand are not overwritten until you say so in the dialog.

The tables a block writes are **folded** in the editor: only their label shows, with `⋯` after it and an arrow in the
margin, and the arrow (or any of the editor's fold keys) opens one. A table is folded when the block is written (Run
and insert, Run again, Run and update), when its file is first opened, and when the file is changed outside Mimir.
Each tab remembers what you opened. A table with one line of values, texts, code and graphics (shown as pictures)
are not folded.

**Scripts in series.** A block can call several scripts one after the other. Each script after the first takes in
what the ones before it gave and goes on with it, and the block writes what the **last** one gives:

1. Under the script's inputs, the button **Then** (*Another script goes on with what … gives…*) opens [the
   window](#choosing-a-script) to pick a script in. It gets a frame of its own, with its inputs: numbered, in a colour
   of its own, with what goes on to it (*its sprites go on to*) on the line from the frame before it, as in the Inspector.
2. In front of each of its inputs is a list of what it can take: **A value of its own** (the field beside it), or
   `← name of script`: an output of a script before it, or an input of one as it was given (so a number such as
   `frames` can follow through the series). Only what fits the input's type is listed. Mimir fills these in when
   the script is added; change them as you like. One that takes has the colour of the script it takes from. A script must
   take at least one output of the scripts before it.
3. **Outputs** are now the last script's. **Try it** runs the scripts in order and shows what each printed.
4. **Remove** takes a script out of the series; the button with its name in its frame changes it for another.
5. **Before** puts a script between two: it opens the window (*A script between … and …*). The script you pick
   takes what the one before it gave, and the script after it goes on with what the new one gives; its own values
   stay. The window has the scripts that fit there: they take the one in and give the other something it takes.
   `Esc` closes it with nothing put in.

In a series the window has only the scripts that can go on with what the ones before give: a script needs an input
that takes their table, graphics or text in. Scripts that cannot are not listed. If the source has such a script in a
series all the same, its frame says so in the warning colour, and what to do. The block's labels stay as they are when the last
script changes, so the program still finds its table or its sprites.

In the source, a series is a `// @then name` line for each script after the first, and `// @in input <- output`
for what an input takes:

```
// @script table_sine
// @in  count  = 16
// @then stretch
// @in  source <- sine
// @in  times  = 3
// @out table  = wave
```

(`stretch` stands for a script of your own that takes a table in.) What the scripts in between gave is not written in
the source. If any script of the series or any of their inputs
changes, the line over the block says so, and **▶ Run again** runs them all.

**Show the script** opens the script in the Scripts tab. How to write a script for a script block is in
[the scripting guide](../scripting.md#g-script-blocks), with
[code from a script](../scripting.md#g-script-block-code) and
[scripts in series](../scripting.md#g-script-block-series).

**Scripts in the code**, at the foot of the file list, lists the script blocks of all your sources. Folded, it is one
line with the number of blocks and a badge for those that need a run. A click opens it upward over the files; drag its
edge for more or less room (a double-click: 30% again). Each row shows the block's state, its script, its outputs'
labels and its line:

- A click on a row goes to the block in its source.
- ▶ runs the block, as **Run again** does.
- The two sheets copy the block, and the bin deletes it (see below).
- Right-click: **Run**, **Go to the block**, **Edit…**, **Copy…**, **Delete…** and **Show the script …** (for a project script).

**Copying a script block:** **⧉ Copy…** on the line over the block, or the two sheets on its row in Scripts in the
code. Mimir asks for the name of the copy, which is its label in the source, and offers the next free one (`sine`:
`sine_2`). When the block has more outputs, they are named after it: a copy of `bar` and `bar_count` named `glow` has
`glow` and `glow_count`. A name the sources have already is refused. **Copy** runs the script with the same inputs and
puts the new block right after the one you copied; change its inputs with **Edit…**. The new block calls the same script:
a change in the script's code counts for both. Lines you changed by hand are not copied, and a script that uses random
numbers can give other values. Ctrl+Z takes the copy out.

**Keeping what a script block made:** **+ Add to library…** on the line over the block. The sprites, chars, bitmap, colour table or table the block has written
goes into the [library](05-graphics-memory-library.md#the-library), for every project. When the block has written more
than one of them, the dialog lists them at the top: pick which one to add. Screens, texts, code and numbers have no
place in the library. What is kept is the bytes, not the script. **Add to library** in the inspector keeps them too.
The script itself is kept with **Save to library** in the Scripts tab.

**Deleting a script block:** **✕ Delete…** on the line over the block, or the bin on its row in Scripts in the code.
Before anything goes, a dialog shows which lines go (from `@script` to `@endscript`) and the names they define, and
lists every line of code in your sources that names them (comments are not counted). A click on a place shows its
line, and the block stays. Mimir then asks whether you are sure: **Delete** takes the lines out, and
Ctrl+Z in the editor puts them back.

<!-- shot: asm-delete-block
setup: a new Assembler project (Kick Assembler) with a colour table of the script colortable (Insert block → Table →
Colours, Blue bar, Cycle, Name bar) and two lines before its rts that read it (ldx #bar_count-1, lda bar,x); the bin on
its row in Scripts in the code
area: the dialog
callouts:
1. the lines that go and the names they define
2. every place that names them
3. Delete, after Cancel
-->
![The dialog Delete the script block colortable?: the lines and names that go, two references in the code with the names marked, a warning and the question with Cancel and Delete](images/asm-delete-block.png)

1. **What goes** — the block's lines, from its `@script` to its `@endscript`, and the labels and constants they define.
2. **The references** — every line that names one of them, with the file and line; the name is marked. A click goes
   there. With references left, the program does not assemble until you change them; the dialog says so.
3. **Delete** — Mimir asks first; **Cancel** (or Esc) keeps the block.

**Copying and deleting a block without a script:** every marked block (`// @block sprite` … `// @end`) has **⧉ Copy…**
and **✕ Delete…** on a line over it, with the same two dialogs. A block inside a script block is copied and deleted with
its script block.

- **Copy…** puts the same lines right after the block, under the name you give. A block with no label gets one. A
  `* = $2000` line above the block is not copied, since two blocks cannot be at one address: graphics are aligned
  instead. A copy of a tune does not play where it stands, since a tune plays only at the address it was made for.
  When the copy has no room before the next fixed address, Mimir says so: move it, or take it out with Ctrl+Z.
- **Delete…** takes the block with its label and its `.align` or `* =` line. The `* =` line stays when what follows the
  block is placed by it. When a script block takes its values from the block, the dialog says which.

### Insert at…

Sprites, a charset, a bitmap, a screen and music can be put at a place of your choice as they go in. **Insert at…** at the foot
of Insert block opens the same window as **⇄ Move…**: the map of the memory as the program has it now, the free places, and
for graphics how the VIC and `$01` are set there. It is described under [Moving music in memory](#moving-music-in-memory) and
[Moving graphics in memory](#moving-graphics-in-memory).

1. Choose the kind and its bytes in Insert block, then click **Insert at…**. The map starts at a free place in a bank the program
   shows now, or for music where the tune is made for.
2. Pick the place: click or drag in the map, use the arrow keys, type an address, or click a free place.
3. Click **Insert**. **Back** or Escape returns to Insert block as you left it.

- The block may go in the middle of your code. What comes after it stays where it was, with a `* =` of its own when it needs one.
  The program is assembled with the block before anything is written, and Ctrl+Z takes it out.
- Graphics made by a script have as many bytes as the script makes, so it is run first. When it moves graphics you gave it,
  those are kept right after the block, as `<name>_base`.
- The kind **Script** has **Insert at…** too, when the first thing the script writes is graphics.
- When the program does not assemble as it is, the block still goes in at the address, but Mimir cannot keep what follows in its
  place. The window says so.

### Moving music in memory

A tune plays only at the address it was made for, and that may be where your graphics or your code are. **⇄ Move…** on the
line over a block of music, or **Move in memory…** under the inspector's **Type**, moves the player and its data. [**Insert
at…**](#insert-at) in Insert block does it as the tune goes in.

<!-- shot: asm-move-music
setup: an Assembler project with a SidTracker song at $1000, code, a charset, sprites and a screen; Move… over the music, and
a free page clicked in the map
area: the dialog
callouts:
1. the memory as the program has it now
2. the address
3. the free places
4. how it plays there
5. what changes in the source
6. Move
-->
![The dialog Move the music song: a map of the C64's 64 KB with the program's code, charset, sprites and the music, the new place filled, the free places, and what changes in the source](images/asm-move-music.png)

1. **The map** — the C64's 64 KB, 4 KB a row and 256 bytes a square, with your blocks in the colours of their kinds. The
   dashed part is the music now, the filled part where it would be (red: something is there). Striped orange is memory your
   code uses as it runs. Point at a place to read what is there; click, drag or use the arrow keys to choose.
2. **Begins at** — the address, to type. Music moves in whole pages, so the last two digits stay as they are.
3. **Free places** — where it fits as the program is now. A click takes the first page there.
4. **How it plays there** — Mimir plays the tune at both places and compares every frame. **Listen to it there** lets you
   hear it.
5. **What changes** — the block's address, its init and play, and lines elsewhere that call the old address by number
   (`jsr $1003`), if you leave the box ticked. A `.sid` file gets a moved copy beside it; the old file stays.
6. **Move** — writes it. Ctrl+Z takes it back.

- A few tunes use one byte both as an address and as a sound. Mimir then says how many frames differ, and the button is
  **Move it anyway**. A tune that stops in the first seconds is not moved.
- Under **a ROM** ($a000–$bfff, $e000–$ffff) the program must switch the ROM out before it calls the music. The dialog says so.
- When the music is `.byte` lines, Mimir asks how many **songs** it has: each is played, to find its addresses.
- Music that a script writes cannot be moved; choose **No script** in the inspector first.

### Moving graphics in memory

Sprites, a charset, a bitmap and a screen are moved in the same way: **⇄ Move…** on the line over the block, or **Move in
memory…** under the inspector's **Type**. Insert block has the same map under [**Insert at…**](#insert-at). The VIC sees 16 KB at a
time, a **bank**, and each kind must start at a certain step, so Mimir offers only the places the VIC can show it from.

<!-- shot: asm-move-gfx
setup: an Assembler project with code, a charset at $2000, sprites, a bitmap and a screen; Move… over the charset, and $5800 typed
area: the dialog
callouts:
1. the memory as the program has it now
2. the VIC's banks
3. the address
4. the free places
5. how the VIC and $01 are set
6. Copy the lines
7. what changes in the source
8. Move
-->
![The dialog Move the charset font: the map with the VIC's four banks at its right, the free places, the registers $dd00, $d018, $d011 and $01 for the new place, and what changes in the source](images/asm-move-gfx.png)

1. **The map** — as for music. The tinted parts are free, and the VIC can show the block from them. Striped red is where the
   VIC sees the character ROM and not your bytes. Click, drag or use the arrow keys to choose.
2. **The banks** — the VIC's four banks with their bits in `$dd00`. **shown now** is the one your program selects.
3. **Begins at** — the address, to type. Sprites start at every $40, a screen at every $400, a charset at every $800 and a
   bitmap at every $2000.
4. **Free places** — with their bank, and what they are under. A click takes the first place there.
5. **How the VIC and $01 are set** — the registers for the place you chose: the bank, `$d018`, the mode, the sprites'
   pointers and `$01`. For a charset or a bitmap you choose which screen it is shown with, for a screen which characters.
6. **Copy the lines** — copies them as assembler code, to paste into your program.
7. **What changes** — the block's address, and lines elsewhere that have its old place as a number, if you leave the box
   ticked. Lines you have to change yourself are listed with what they need.
8. **Move** — writes it. Ctrl+Z takes it back.

#### A picture's screen and colours

A picture such as a Koala is three parts: the bitmap, its **screen** and its **colours**. Right after the bitmap the VIC cannot
read the screen: it must start at a multiple of $400 in the bitmap's bank. When you move a picture, or put one in with
**Insert at…**, the window helps with both:

- **Put its screen … at …** — ticked, the screen gets a `* =` of its own at the first free place in the bitmap's bank, and
  your program has nothing to copy. The bitmap can stay where it is: the button is then **Move its screen**. Unticked, the
  screen stays and the lines under the map copy it as the program runs.
- **The lines under the map** — they set the background colour and copy the colours to `$d800`, which is always at that
  address. **Copy these lines** copies them, **Copy all of it** copies them with the lines that set the VIC. Paste them
  where the program starts, before its own loop. A loop you wrote before that copies the screen somewhere else can go.

A picture of 40 × 25 characters has the same for its charset.

#### Good to know

- The VIC sees the RAM under **the ROMs and the I/O** whatever `$01` is; only the processor needs `$01` changed, to read or write there.
- **$d000–$dfff**: a program that is loaded with `LOAD` writes those bytes into the I/O registers. Pack the program, or copy the
  graphics there when it runs.
- When you move to **another bank**, everything else on the screen must be in that bank too. The dialog lists the graphics
  that stay behind.
- In 64tass, `lda #ship/64` is too large in banks 1–3: write `lda #(ship/64) & 255`. Kick Assembler takes it as it is.

### The inspector's Type and Multicolor

With the caret in the code, the inspector's **Type** gives the lines there a type in the source, as the re-assembler's
**Mark as** does. Lines inside a block get a new kind on their `@block` line; **Code (no mark)** takes the marks away;
lines without marks (the selected lines, otherwise the data lines around the caret) get `@block` before them and
`@end` after. The choices are the re-assembler's: Code (no mark), Bytes (.byte), Words (.word), the four text
encodings, Table (curve/values), Sprite data, Charset, Bitmap, Screen matrix, Music (SID binary) and Fill (the
re-assembler's Colour table is the **Colours** box here).

The preview's **Multicolor** box for sprites, a charset or a bitmap writes `multicolor` (ticked) or `hires` (unticked)
on the block's `@block` line, or takes the word away (**as the VIC registers say**). Graphics' **Multicolor** does the
same for every block of the view's type that its selection is in. Each change is an undoable step in the editor.

A block marked as sprites or a charset has **Sprites** or **Chars** under its Type: how many it has, with **−** and
**+** beside the number, and the block's addresses after them. **+** puts an empty sprite (or char) after the last one,
written as Insert block writes one, so it can be drawn in at once. **−** takes the last one away: its lines, with the
comments and labels among them; a line that also writes bytes that stay is shortened (its `.byte` values, a `.fill`'s
count, the length an `.import binary` reads). Type a number and press Enter for as many at once. Code after the block
moves with it, unless a `* =` puts it at its own address.

### Graphics from a script

A block marked as sprites, a charset, a bitmap or a screen can have its graphics made by a script: the frames of an
animation, a font, a pattern. The inspector's **Script**, under the block's Type, picks it. Its button opens [the
window a script is chosen in](#choosing-a-script), which has here:

- The project's and the library's scripts that make graphics of the block's kind (under **Your scripts**), the
  templates that do (under **Templates**), and at its foot **New script · JavaScript** and **New script · Python**:
  a script to start from, added to the project (a ball that grows for sprites,
  chars that fill from the bottom, rings for a bitmap, a pattern of screen codes). A sprite block also has the
  [sprite animations](#sprite-animations), a charset or bitmap block the [char and bitmap
  animations](#char-and-bitmap-animations), a screen block the [screen animations](#screen-animations).
- The block becomes a [script block](#script-blocks): the script's lines over it, `// @endscript` under it, and its
  lines are what the script makes, under the block's own label. The script makes as many sprites or chars as it
  likes, and the block grows or shrinks to fit each time it runs. Its other outputs get the label with their name
  after it (`ship_count`). It is one step to undo.
- Under the button: how the block stands, **Run**, **Edit…**, **Show the script**, and a field for each input. An empty
  field shows the script's own value in grey; type another and press Enter, and the script runs with it. An input
  with alternatives is [a list](#inputs-with-alternatives): choose one, and the script runs with it.
- While a script makes the block, its Type and its Sprites or Chars are the script's: change them in the script or its
  inputs.
- **No script**, the ✕ beside the button, takes the script's lines away. The graphics it made stay in the source,
  to draw in by hand.

If the script fails, only its lines over and under the block are written, and the toast says why: the block keeps its
own graphics until **Run** makes them. The block's frames play under its inputs ([the frames in the
inspector](#the-frames-in-the-inspector)). How to write a script that makes graphics is in [the scripting
guide](../scripting.md#g-script-block-gfx).

A new block can be made by a script as it goes in, without the inspector first: [Insert block](#insert-block) has the
same **Script**, with the same window, inputs and series.

### A script for music, data, tables and text

Every other marked block has the inspector's **Script** too: music, data, a table, text, words and a fill. The script
gets what the block holds and writes the block's new lines, so you can add a number to a table, turn a text round or
change a byte of a tune, and do it again with other values.

1. Put the caret in the block. If it has no mark, choose its **Type** in the inspector first.
2. Click the button under **Script** and choose **New script · JavaScript** or **New script · Python**, or a script
   from the list. A script such as a sine makes its own values in place of the block's.
3. Type a value in one of the script's inputs and press Enter. The new script has `add` and `mask` for bytes, `add` for
   words, `reverse` for a text, and `at` and `value` for music. Before that the block is what it was.
4. **Show the script** opens it in the Scripts tab, to write what you want. The block's data is `block.inputs.data`.

The block's own values stay in the source in a block after it, named after it: `speeds_base` for `speeds`. Every run
starts from them. Change them there, then **Run**. They take as much memory as the block does. Where there is
no room after the block they go at the end of the file, and where there is none there either, up to 1024 bytes are written
in the block's `@in` line. A larger block then gets no script, and the toast says why.

The block keeps its address, its label and its type; music keeps its init and play. **Then** lists the scripts that
can go on with what the first one gives. **No script** leaves the lines as the script made them; `speeds_base` stays until you delete it.

[Insert block](#insert-block) can give a new block its script as it goes in.

The program must assemble, and the block must end with `// @end`, for it to be given a script. How to write one is in [the
scripting guide](../scripting.md#g-script-block-data).

### Sprite animations

For a sprite block the window also has eleven templates ready made (nine animations, one that inverts and one
that masks), under **Templates**, in JavaScript and Python. Picked, the template is added to the project and makes the block's frames: 16 of them, unless its
`frames` input says otherwise. A second block given the same animation uses the project's copy.

| Animation | What it draws | Its inputs |
|---|---|---|
| Spinning star | a star turning | `points`, `inner`, `radius`, `filled` |
| Bouncing ball | a ball bouncing, squashed where it lands | `radius`, `height`, `squash` |
| Explosion | a ball of fire, then sparks flying out (12 frames) | `sparks`, `seed` |
| Turning cube | a wire cube, a quarter turn that loops | `size`, `tilt` |
| Walking figure | a figure taking a step (8 frames) | `stride` |
| Sprite turned round | the block's sprite turning | `turn` (in degrees; a negative number turns it the other way) |
| Sprite zoomed | the block's sprite growing and shrinking | `smallest`, `largest` (in percent) |
| Sprite flipped over | the block's sprite turning as a coin does, or flipping as a sign does | `upright` |
| Sprite dissolving | the block's sprite going pixel by pixel | `seed`, `appear` |
| Sprite inverted | the block's sprites inverted: every byte EORed (xor) with a mask | `mask` (`$ffff`: every pixel the other way round; `$aa55`: a checkerboard) |
| Sprite masked | the block's sprites put together with another sprite, the mask | `mask` (the label of a sprite block), `op` (`and`, `or`, `xor`) |

The first five draw their own pictures. Alone, they need nothing. After another script in a series (**Then**, below)
they join their sprites with the ones made before them: the input `before` takes those, and `join` says how:
`"over"` (drawn over them, frame by frame), `"cut"` (cut out of them) or `"after"` (their frames after the
others', so a star can turn and then explode).

*Sprite inverted* makes no frames of its own: it gives one sprite for each sprite it takes in, so it has no `frames`
input. After another script in a series it inverts what that one made: *Spinning star*, then *Sprite inverted*, is
the star cut out of a filled sprite. Its setting `emptyToo` says whether an empty sprite becomes a filled one.

The `mask` is a word, two bytes, and each byte is for every other row of pixels: the first byte (the high one) is
EORed into the rows 0, 2, 4 and so on, the second (the low one) into the rows 1, 3, 5 and so on. Only the bits a
byte has are turned:

| `mask` | What it turns |
|---|---|
| `$ffff` | every pixel (the mask when nothing else is given) |
| `$aa55` | a checkerboard: every other pixel, the other ones in the next row |
| `$ff00` | every other row (`$00ff`, or `$ff`: the rows between them) |
| `$aaaa` | every other column |
| `$f0f0` | the left half of each byte |

A value of one byte is the low byte, so `$ff` turns only the rows 1, 3, 5 and so on; write `$ffff` for every row.
The masks of *Chars inverted* and *Bitmap inverted* work the same way. A multicolour pixel is two bits, so there
`$cc33` gives a checkerboard of whole pixels.

*Sprite masked* uses one sprite as a mask on another. Its `source` is the block's own sprite, or what a script before it
in a series made; its `mask` is the label of another sprite block. `op` is chosen in a list:

| `op` | What it gives |
|---|---|
| `and` | only the pixels the mask has too: the sprite seen through the mask (when nothing else is chosen) |
| `or` | the pixels of both: the mask drawn on the sprite |
| `xor` | the pixels under the mask turned the other way round; done twice with the same mask, the sprite is as it was |

With different numbers of sprites in the two, the fewer take turns: one sprite under a mask of 8 frames gives 8
sprites. With no `mask` it uses a disc of its own (the setting `radius`). To cut the mask's shape out of a sprite
instead of keeping it, invert the mask first: give the mask's block *Sprite inverted*. Multicolour sprites are
masked bit by bit, so draw the mask in colour 3 for whole pixels.

The four that move a sprite and the two that invert and mask start from one. If the block has a sprite drawn in it, that sprite is kept: its lines are copied above
the script block under the label with `_base` after it (`ship_base`), and the script's `source` input is set to that
label. The drawn sprite is then the first frame. Draw in `ship_base` and press **Run** to get new frames. A block
marked multicolour sets `multicolor` too. With nothing drawn, these six start from a ship of their own.

Each template also has settings at its top: the star's `turn`, the ball's `shine`, how far the eye is from the cube,
and so on. **Show the script** opens the template in the Scripts tab, where they can be changed. When another script is
picked for the block, the inputs both scripts have keep their values.

**Then: one animation after another.** Under the script's inputs, **Then** puts another script after it, in
[series](#script-blocks): it takes the sprites the first one made and goes on with them. Its window has the scripts that
take sprites in (all eleven templates, and your own that have an input of sprites). For example *Spinning star*, then
*Sprite turned round*, then *Sprite flipped over*: the star's frames are turned, and the turned frames flipped. Or
*Spinning star*, then *Explosion*: the explosion is drawn over the star, or comes after it with `join` set to
`"after"`. A copy of one of the five that draw, added to the project before they could do this, does not take
sprites in: pick the template again to get one that does. Each script of the series has its own button and inputs under a line; an input that takes something
shows what (`← sprites of anim_star`), and the others are fields as before. Under a script's button, **Remove**
takes it out of the series, and the button itself changes the script for another. **Before** puts another between
it and the one before it: pick it in the window that opens, and the block runs with it at once. The block's sprites are always the last script's. Charsets,
bitmaps and screens have the same **Then**.

### Char and bitmap animations

A charset block has eleven templates ready made in the same list (nine animations, one that inverts and one that
masks), a bitmap block seven (five animations, one that inverts and one that masks).

A char animation's frame is a tile of `cols` × `rows` chars, its chars row by row, and the frames come one after
another under the block's label. `count` is how many frames there are and `tile` how many chars a frame has, both as
constants. A program shows a frame by copying its chars over the ones the screen uses, or by writing their screen
codes. A charset holds 256 chars, so a run that makes more stops and says so.

| Animation | What it draws | Its inputs |
|---|---|---|
| Water waves | the surface of water, a wave moving sideways in a loop (2×1 chars) | `height`, `waves` |
| Flames | flames flickering, from a seed (1×2 chars) | `seed` |
| Spinning coin | a coin turning round its upright axis (2×2 chars) | — |
| Twinkling star | a star whose rays grow and shrink | — |
| Dither fade | a char from empty to full, 8 pixels more a frame (9 frames) | `out` (full to empty) |
| Moving stripes | stripes moving sideways in a loop (4 frames) | `width` |
| Chars scrolled | the block's chars moving a pixel a frame, round: water, lava, a conveyor | `dx`, `dy` |
| Chars turned | the block's chars turning a quarter turn a frame (4 frames) | `clockwise` |
| Chars dissolving | the block's chars going pixel by pixel | `seed`, `appear` |
| Chars inverted | the block's chars inverted: every byte EORed (xor) with a mask | `mask` (`$ffff`: reverse chars; `$aa55`: a checkerboard) |
| Chars masked | the block's chars put together with other chars, the mask | `mask` (the label of a charset block), `op` (`and`, `or`, `xor`) |

Each animation has `frames`, `cols` and `rows` as inputs too. *Chars scrolled*, *turned* and *dissolving* move chars. As with the sprites, the chars drawn
in the block are kept as the label with `_base` after it (`font_base`) and given as `source`. `first` says which of
its chars the tile starts at. With nothing drawn, they move an arrow. A quarter turn needs a square tile of hires chars;
its `quarter` setting set to `false` turns a tile half a turn a frame instead.

The first six give the colours of their chars as well, under the label with `_colorram` after it (`font_colorram`): a
colour for each char of a frame's tile, row by row, a tile row on a line. There is a tile of colours for each frame,
one after another: copy a frame's colours to colour RAM where the tile is shown, along with its chars. They paint with
the four colours of their `colors` input:

- the water is lighter where the wave is higher, and darker lower down;
- the flames' chars go from red to white as they get hotter;
- the coin is brown edge on and white facing you;
- the star and the fade get lighter as they get brighter and fuller;
- the stripes' colours run along with them.

The colours loop with the animation. Set `perframe` to `false` (`PERFRAME = False` in Python) for one tile of
colours for all the frames. The chars are hires: in multicolour char mode keep the colours below 8.

The three that move chars take the colours of the source's tile as their `colorram` input (`cols` × `rows`, as
colour RAM has them: 8 and more for a multicolour char). Chars scrolled and turned move their colours with them, a
tile of colours for each frame; chars dissolving keep theirs where they are. Without colours they give none.

*Chars inverted* makes no frames of its own: it gives one char for each char it takes in, every byte EORed with
a byte of `mask`: its first byte for a char's rows 0, 2, 4 and 6, its second for the rows 1, 3, 5 and 7 (see
[Sprite animations](#sprite-animations)). With `$ffff` every pixel is the other way round, as the C64's reverse
chars are; another mask turns only the bits it has (`$aa55`: a checkerboard), and inverting twice with the same
mask gives the chars back. Alone it inverts the chars drawn in the
block (kept as `font_base`), or an arrow when nothing is drawn. After another script in a series (**Then**, see
[Sprite animations](#sprite-animations)) it inverts what that one made: *Water waves*, then *Chars inverted*, is the
waves with every pixel the other way round. `cols` and `rows` follow from the script before, so the frames play as
they did, and the colours it is given in `colorram` go on as they are. Its `emptyToo` setting says whether an
empty char becomes a full one (`true`) or stays empty.

*Chars masked* uses the chars of another charset block as a mask, with `op` as for *Sprite masked*: `and` keeps only
the pixels the mask has too, `or` draws the mask on the chars and `xor` turns the pixels under it the other way round.
The first char is put together with the mask's first, the second with its second and so on. When the two have
different numbers of chars the fewer start again: a mask of one char lies over every char, and a mask of one tile
over every frame. With no `mask` it is a disc as large as a tile. Its colours, `cols` and `rows` work as in *Chars
inverted*.

A bitmap is 8000 bytes, too many for a frame each, so the bitmap animations work by colour cycling. Each makes one
multicolour bitmap whose pixels are in bands of the four pixel values. After it, under the label with `_cycle` after
it (`pic_cycle`), is a table of four steps of 3 bytes: the background colour for `$d021`, the byte for the screen
(pixel 1's colour in the high four bits, pixel 2's in the low) and the byte for colour RAM (pixel 3's colour). Writing
the next step's bytes every few frames moves each band's colour to the next band, and the picture moves. The comment at
the top of each template has the code for one step. The block's mark becomes `bitmap multicolor`.

| Animation | What it draws | Its inputs |
|---|---|---|
| Tunnel | rings that come towards you | `depth`, `twist` |
| Spiral | a spiral whose arms turn | `arms`, `pitch` |
| Ripples | rings spreading from drops in water, from a seed | `drops`, `width`, `seed` |
| Plasma | a few waves added up, flowing | `scale`, `bands` |
| Waves | bands bent into waves, flowing down | `height`, `length`, `width` |
| Bitmap inverted | the block's bitmap inverted: every byte EORed (xor) with a mask | `mask` (`$ffff`: every pixel the other way round; `$aa55`: a checkerboard) |
| Bitmap masked | the block's bitmap put together with another bitmap, the mask | `mask` (the label of a bitmap block), `op` (`and`, `or`, `xor`) |

Each animation has `colors`, the four colours from 0 to 15 that the bands cycle through, such as `[6, 14, 3, 1]`.
It must be four.

*Bitmap inverted* takes a bitmap in and gives its 8000 bytes back, each EORed with a byte of `mask`: its first
byte for the rows 0, 2, 4 and so on, its second for the rows between them, so `$aa55` lays a checkerboard over the
whole picture. Alone it inverts the
bitmap drawn in the block (kept as `pic_base`), or rings round the middle when nothing is drawn. After another
script in a series it inverts what that one made: *Tunnel*, then *Bitmap inverted*, is the tunnel with pixel 3 where
0 was and 2 where 1 was, so the colours change places. The colour cycle it is given in `cycle` goes on as it is,
under `pic_cycle`, so the program that cycles the colours runs as before. Its `multicolor` input says that the
bitmap is a multicolour one; after a bitmap animation it is set to `true` by itself.

*Bitmap masked* does the same with two bitmaps: *Tunnel*, then *Bitmap masked* with a mask of your own, is the tunnel
seen through it, and its colours cycle as before. With no `mask` it is a disc in the middle. A mask is a bitmap block
of the program, 8000 bytes, and so are the drawn bitmap kept as `pic_base` and the one the script makes: put them
where there is room.

A block whose script takes graphics in (sprites, chars or a bitmap) is marked `multicolor` when the script's
`multicolor` input is true, so the pictures in the editor and the Inspector draw it as the graphics it started from.

### Screen animations

A screen block has nine animations ready made in the same list. Each frame is a whole screen, 1000 screen codes, and
the frames come one after another under the block's label, with `count` as a constant. A program shows a frame by
copying its 1000 bytes to the screen. At most 32 frames can be made (32,000 bytes).

| Animation | What it draws | Its inputs |
|---|---|---|
| Plasma | waves added up, in shades of chars, flowing in a loop | `scale` |
| Fire | fire flickering up from the bottom, from a seed | `seed` |
| Tunnel | rings coming towards you in a loop | `depth`, `twist` |
| Stars flying | stars flying out from the middle in a loop, from a seed | `stars`, `seed` |
| Checker floor | a floor and ceiling of squares coming towards you in a loop | `horizon`, `size` |
| Life | Conway's Game of Life, a generation a frame, from a seed | `fill`, `seed` |
| Screen scrolled | the block's screen moving a few cells a frame, round | `dx`, `dy` |
| Screen wiped in | the block's screen coming cell by cell, the last frame whole | `out`, `blank`, `seed` |
| Shine across a screen | a band of reversed cells sweeping across the block's screen | `width` |

Each has `frames` too. The first six draw in shades from a space to a solid block, and give their colours as well,
under the label with `_colorram` after it (`scr_colorram`), 40 colours a line. There is a colour RAM of 1000 colours for
each frame, one after another: copy a frame's colours to colour RAM at `$d800` along with its screen. The colours move
with the picture:

- the plasma's colour bands flow with its waves;
- the fire is yellow where it is hottest, then orange, red and brown;
- the tunnel's rings glow, brighter towards the edges;
- the stars get lighter as they come near;
- the floor's rows of squares take turns in two colours, lighter near you;
- Life's cells change colour as they get older.

The colours loop with the animation. Set `perframe` to `false` (`PERFRAME = False` in Python) for one colour RAM for
all the frames, copied once. Their `colors` input holds the four colours they paint with.

A colour RAM for each frame doubles what the block takes: 8 frames are 16000 bytes. Where the block has no room for
that, the animation gives one colour RAM for all the frames, and the message after the run says so. For example, a
block after code at `$c000` has room for 15360 bytes, from `$c400` (the screens start at a 1 KB boundary) to `$ffff`.
Fewer frames, or the block somewhere with more room (`* = $4000` above it), gives a colour RAM for each frame again.
When not even the screens fit, the message says how big the block is and how much room there is.

The last three move the screen drawn in the block. It is kept as the label with `_base` after it (`scr_base`) and
given as `source`, as with sprites and chars. A cleared screen, all spaces or all `@`, counts as nothing drawn, and
then they move a box with a word in it. Give their `colorram` input the screen's colours, 1000 of them (a label of
the source), and they give colours too. Scrolled, the colours move with the screen, a colour RAM a frame. Wiped and
shone, the colours stay where they are, one colour RAM for all the frames. Without colours they give none, and
colour RAM stays as the program has it. The wipe's
`shape` setting picks how the screen comes: `"iris"` (from the middle), `"diagonal"`, `"blinds"` or `"random"`.

### The frames in the inspector

A block with two frames or more has **Frames** under its Script in the inspector. The frames play one after
another, round, as a program would show them. They come from the block's bytes as the last check has them, so a
script's new frames play as soon as it has run. A block without a script plays too, its sprites or chars as they are.

- A sprite block plays a sprite a frame, in the colours and multicolour of the preview under it.
- A charset block plays a tile of chars a frame, its chars row by row. A script's tile is its `cols` and `rows`
  inputs. For a charset without a script, choose the tile beside **A frame is**; a tile too big for two frames says so.
  Each char is drawn in the colour its script gives (`colorram`), each frame's own when there is one for each frame.
- A screen block plays a screen a frame, drawn with VICE's character ROM (Mimir's own font when VICE is not set in
  Settings → Toolchain). It uses the colour RAM its script gives, each frame's own when there is one for each frame,
  else light blue on blue.
- A bitmap block is one picture. When its script gives a colour cycle (the [bitmap
  animations](#char-and-bitmap-animations)), it plays the picture in each step of the cycle.

No more frames play than the script's `count` says. **⏸** stops on a frame; **‹** and **›** step back and on.
**every 4 frames (12.5/s)** is how long each frame is shown, in the C64's frames at 50 a second. The speed stays the
same from block to block.

### Pictures in the editor

With **Settings → General → Show graphics as pictures in the listing and the Assembler** on, the `.byte` lines of a
block marked as sprites, a charset or a bitmap are drawn as they look, as the listing draws them: sprites eight
across with their label or address under each, characters in rows, a bitmap's 8000 bytes.

<!-- shot: asm-pictures
setup: the showcase demo loaded; File → Continue in the Assembler… (Kick Assembler), Create and open; Show graphics as
pictures on (as it is at first); in the main source, the caret a few lines over the block marked // @block sprite
area: the editor
callouts:
1. the block's bar in the margin
2. the sprites drawn in place of their .byte lines
3. a sprite's label under it
4. the pencil Draw in the pictures
-->
![The editor with a block of four sprites drawn as pictures, with their labels, in place of its .byte lines](images/asm-pictures.png)

1. The block's bar, in the colour of its kind.
2. The picture stands in place of the lines; the lines are hidden while the caret is not on them.
3. A sprite's label is shown under it.
4. **Draw in the pictures** — the pencil that turns drawing on.

- Point at an item to frame it; the tooltip says what it is and which line writes it.
- A click selects its bytes in the window (the cursor, the status bar, the inspector, Graphics); `Shift+click` selects
  up to it.
- A double-click puts the caret on the item's line: the lines show under the picture. Going into the lines in any other
  way (`F12`, a search, a problem, a bookmark) shows them too, and they hide again when the caret leaves.
- **Draw in the pictures**: with the pencil on, a click or a drag sets pixels (hires: the colour the first pixel did not
  have; multicolour: the pen picked beside the pencil; the right button: the background). When you let go, the changed
  bytes are written into the lines that write them, as one undoable step.

You can also draw in the inspector's enlarged sprite or character and in the Graphics tab's **Draw** (see
[Graphics](05-graphics-memory-library.md)). A `.byte` line gets the new value where the old one stood, written in the
same form; a file a line loads is written at the offset it reads. A byte written by an expression, a `.fill`, a loop or
a macro is not changed, and a message says why and where.

### Colours in the editor

With the same setting on, a block of colours is drawn as its colours: a cell for each byte in the C64's colour, a row
for each `.byte` line, or a row for each frame of an animation. Its label and the comment under it stay; the lines are
hidden while the caret is not on them, as a picture's are.

<!-- shot: asm-colour-picture
setup: a new Assembler project (Kick Assembler); Insert block → Table → Colours, Blue bar, Each colour Lines 2, Effect
Cycle, Name bar, Insert; the caret back on the first line
area: the editor
callouts:
1. the mark: a table of colours, 14 a row
2. the frames drawn as colours, a row each
-->
![The editor with a colour table of 14 frames drawn as rows of colours under its label, its .byte lines hidden](images/asm-colour-picture.png)

1. **The mark** — `// @block table colours=14`: the block's bytes are colours, 14 a row (a frame). With `colours`
   alone each line is a row.
2. **The colours** — the first frame at the top. Point at a cell to see its colour, address, frame and line; a click
   selects its byte, and a double-click shows its line under the picture.

Insert block's colour tables and the script *colortable* write the mark themselves. You can also put the word on any
table or data of colours by hand: `// @block table colours`, or `colours=40` for rows of 40. A script's output of
the type `byte[] colours` is written with it (`byte[] colours size a line`: a frame of `size` colours a row). When
every byte has its colour in the high nibble (a bitmap's screen bytes), that nibble is drawn. A colour table drawn this
way is not folded when a script writes it, since the picture stands for its lines.

With the caret on a block of data or a table (its mark, or any of its lines), the Inspector has **Colours** under
*Type*. Ticked, the block's bytes are the C64's colours: it plays their frames under it, as Insert block's dialog plays
them: as raster bars, as a colour wash across a line of text, and every frame as a row with the one shown marked. It
plays the bytes the program has now, so the new frames play as soon as a script has run. Ticking it puts the word
`colours` on a mark of your own, and unticking it takes the word off. For a block that a script writes, it changes the
type of the script's output in the project's script instead (`byte[] colours`, or a table again) and runs the
script's blocks again. A copy of *colortable* added to a project before colour tables were drawn as colours still gives
`byte[] table`: one tick on one of its blocks brings it up to date.

<!-- shot: asm-colour-player
setup: the colour table of the picture above (Blue bar, Lines 2, Cycle, Name bar); the caret on its mark, the Inspector
shown; paused on the fourth frame
area: the Inspector's Type and the player under it
callouts:
1. Colours, ticked
2. the frame as raster bars
3. every frame a row
4. the frame shown
-->
![The Inspector with a colour table's Type and its player: raster bars, a colour wash, its 14 frames as rows and the controls](images/asm-colour-player.png)

1. **Colours** — the block's bytes are colours. The line under it says what unticking it does (here: the script
   *colortable* would give its frames as a table again).
2. **Raster bars** — the frame shown, each colour a band down the border, the C64's blue screen in the middle.
3. **Every frame** — a row each, the first at the top; the one shown is marked. Above them the colour wash.
4. **The frame shown** — ▶/⏸ plays or stops, ‹ and › go a frame back or on (and stop), and the menu says how long
   each frame is shown, in the C64's frames (50 a second). The line under it says how many frames of how many colours
   there are, and how the mark groups them (`colours=14`, or a row each line).

### Graphs of data

**Graphs** in the toolbar draws the values that a run of data lines writes (`.byte`, `.fill`, `.word`, `.import
binary` …) as a small graph above them, so a sine table or a ramp shows at a glance. A label starts a new graph; a
block marked data, table or words has one graph for all of it. Point at the graph to read a value; a click selects its
byte in the window, and a double-click goes to its line. It is the same switch as the listing's **Data graphs**.

## The tabs under the code

The output panel under the code starts folded to its row of tabs, so the code gets the height. It opens by itself when
it has something to say (a failed build, a run that ends, Cycles turned on) for that moment; if you open it yourself it
stays open next time. A run you stop yourself with **Stop** does not open it: the run is kept as the last run, and
**Last run** shows it when you click it. The arrow at the right folds and unfolds it, and its top edge is dragged for
height.

| Tab | What it shows |
|---|---|
| **Problems** | What Mimir's check finds, the last build's problems, likely mistakes, failed tests, makefile lines, and what the C64 does with the program. The number counts errors and warnings. |
| **Build** | The last build: its command line and what the assembler wrote. |
| **Last run** | How the last run in Mimir ended: the registers, the time, and the C64 screen it left. |
| **Breakpoints** | Every stop of the debugger's in the project. See [Breakpoints and watchpoints](#breakpoints-and-watchpoints). |
| **Cycles** | Shown while Cycles is on. See [Cycles and byte counts](#cycles-and-byte-counts). |
| **KERNAL** | Every KERNAL routine, to insert a call. See [The KERNAL tab](#the-kernal-tab). |
| **Raster time** | How long each interrupt takes on the raster. See [Raster time](#raster-time). |
| **Profile** | Where a run's time goes. See [Profile and heat](#profile-and-heat). |
| **Tests** | Tests of routines written in comments. See [Tests of routines](#tests-of-routines). |
| **Zero page** | Who uses each zero page byte. See [The zero page map](#the-zero-page-map). |
| **Messages** | What the notices said in this run, newest first. |

At the right of the row is the last build's state; a click shows the **Build** tab.

### Problems

**Problems** has sections: **Mimir's check** (as you type), **Likely mistakes**, **Tests** (those that failed),
**Makefiles**, **The C64**, what `.print` wrote, and the last build's problems from KickAss.jar or 64tass. A click on a
problem opens its file at the line.

**The C64** is what the assembler cannot see but the C64 does with the program:

- graphics (as your blocks mark them) in a VIC bank the program never shows, under the character ROM (`$1000-$1fff`
  in banks 0 and 2), or not aligned;
- a sprite pointer the code writes that points at something the program does not load, or at bytes not marked as
  sprites;
- bytes in `$d000-$dfff`, which LOAD would write into the I/O registers;
- code under the BASIC or KERNAL ROM when the program never writes `$01`;
- (information) bytes in `$0002-$03ff`, where LOAD and RUN keep their things.

A build's problem applies to the file as the build read it. When the file has changed since, its problems from the
build are not shown any more, and **Problems** says the file has changed since that build.

### The KERNAL tab

**KERNAL** lists every KERNAL routine a program calls: the jump table `$ff81-$fff3` (the same in every KERNAL) and the
routines programs call where they are in the ROM. Type in the find box to search by name, address or words (`chrout`,
`$ffd2`, `cursor`); `↑` and `↓` choose. The chosen routine shows what it is called with, gives back, changes, what to
call first, its errors and its vector, and the lines that will go in.

A double-click, `Enter` in the find box, or **Insert at the caret** puts the call in the code: on an empty line in its
place, otherwise after the caret's line, indented like the code. **Put in as**:

- **jsr CHROUT** — by name. `kernal.asm` beside the main file gets a line for each routine used, and the main file
  imports it once.
- **jsr $ffd2** — by address, with the name in a comment.

**With its registers** also puts in the loads of what the routine is called with (`lda #$00`, `ldx #<` / `ldy #>`,
`clc` …), each with a comment, and after the call what it gives back. The tab starts as
[the project's settings](#the-projects-settings) say.

### The zero page map

**Zero page** has a map of the 256 zero page bytes, 16 rows of 16, coloured by who uses each on a C64: the 6510, BASIC,
the KERNAL, the KERNAL's tape and RS-232 routines only, or nobody (free: `$02`, `$fb-$fe`). The bytes your program uses
are marked, and the ones it writes are underlined. Point at a byte to see what it is; click one to see its owner and
your program's lines for it. With no byte chosen, the side lists your program's bytes (with a warning on KERNAL bytes it
writes) and the bytes free for it: free, without tape and RS-232, and without BASIC.

Where your code gives a name an address (Kick Assembler `.label ptr = `, `.const`, `.var`; 64tass `ptr = `), the
editor suggests free bytes, the free ones first, and says whether the byte after is free too (for a pointer). `Tab`
takes a suggestion.

### Tests of routines

Tests of routines are written as comments, so nothing of them goes into the program:

```
// @test "adds X to A" add A=$10 X=$20 C=0
// @with $fb=$01,$02  ptr:w=table
// @expect A=$30 C=0 $fd=$03 cycles<=20
```

- `@test` names the routine (a name of the program or an address), optionally with a name in quotes first, and what is
  set before it runs. `@with` sets more. Each `@expect` line says what must hold when the routine returns with its RTS.
- Registers `A`, `X`, `Y` and flags `C Z N V D I`; memory (`$fb=…`, `name+1=…`, several bytes `$0400=1,2,3`, a text
  `"ABC"` in PETSCII or `scr"ABC"` in screen codes, a word low byte first `ptr:w=$1234`); `cycles` with `<`, `<=`,
  `=`, `>=`, `>` (the routine's cycles including its RTS); `limit=n` on the `@test` line for more than 100 000
  instructions.
- Values: `$hex`, `%bin`, decimal, `'c'`, names of the program, `name+n`, `<name`, `>name`.
- In 64tass the comments start with `;`.

The tests run in Mimir's 6510 shortly after each check that assembles, each from a fresh memory. The **Tests** tab says
**n passed · m failed** and lists each test with its routine, cycles and line, and a failed one with what was expected
and what came (*A: expected $31 (49), got $30 (48)*). After each `@test` line the editor shows *✓ passed · 16 cycles*
or *✗ failed (1)*, and failures are in **Problems**. **Add a test** puts `@test` and `@expect` lines in above the
routine at the caret, as an undoable step.

## Macros, code and templates

Macros and pieces of code you have written once can be found again and used in any Assembler project. They live as
files in your library folder (`Macros` and `Code`, each item a file you can share, keep under git, edit anywhere and
import from a source as it is). In an Assembler project they are **Macros and code** at the foot of the Assembler's
file list, with four tabs: **Macros**, **Code**, **Re-assembler** and **Templates**.

<!-- shot: asm-macros
setup: a new Assembler project; Macros and code at the foot of the file list clicked open, with most of the list's
height; the Templates tab; Raster IRQ clicked
area: the file list, from the folder's name down to Add to the project
callouts:
1. the Macros and code line (click to fold or unfold)
2. the tabs Macros, Code, Re-assembler and Templates
3. the search box
4. the template Raster IRQ, opened
5. its settings
6. Add to the project
-->
![Macros and code opened at the foot of the file list, on the Templates tab with Raster IRQ opened: its setting, its file and Add to the project](images/asm-macros.png)

1. **Macros and code** — folded, a line with the number of items; a click opens it upward over the files.
2. **The tabs** — your macro library, your code library, the re-assembler's code library and the ready-made templates.
3. **Search** — searches names, descriptions, where it came from and the code.
4. An item opened with a click.
5. For a template: its settings.
6. **Add to the project** puts it in (for a macro: **Insert call** and **Insert definition**).

Drag the edge above it for more or less of the list (a double-click: 60% again). `Ctrl+Shift+M` shows it with the
search box focused, from any tab. Outside an Assembler project, the re-assembler's code library has its own view in the
side panel (see [the side panel](04-side-panel-inspector.md)).

### Adding to a library

Select lines in the editor, right-click and choose **Add to the macro library…** or **Add to the code library…** (or
the palette, or + in the view). With nothing selected and the caret in a macro, the whole macro is taken. The dialog
has the **Library**, the **Name**, the **Assembler**, the **File** (a file of its own, any file of the library, or
**A new file…**), the **Parameters**, the **Code**, the **Description** and the colour. Code that is not a macro becomes
one in the macro library, with the name and parameters you type. `Ctrl+Enter` saves.

### Finding and inserting

The list is in alphabetical order in groups by letter (A–Z, Å, Ä, Ö, then `#`), and a letter at the top goes to its
group. The colours the library has filter it. A row shows the name, the macro's call, the first line of the
description, the date and a colour stripe; one written for the other assembler says so.

A click opens an item: its whole description, its code, when it was made and changed, and where it came from.

- **Insert call** puts the call where the caret is, with the parameters as places to type in (`Tab` goes on).
- **Insert definition** (for code: **Insert**) puts the lines in at the caret's line, with the macros it uses that the
  project does not define.
- A double-click makes the call when your sources define the macro, otherwise the definition.
- Right-click for insert, **Copy the code**, **Edit…**, **Export…**, **Show it in the folder** and the Recycle Bin.

Kick Assembler code is converted for a 64tass project where it can be; otherwise you are told.

### Files of several macros

A macro file can hold several macros that belong together. In the list such a file is a folder row under its name's
letter, with how many macros it has; its macros are inside it. Click to open it: a bar with **Use in project** (all
its macros in the project's macro file), **Add** (the lines selected in the Assembler, as a new macro in it) and ⋯ with
**Import … directly** (an `#import` line of the file at the top of the source), **Add a macro…**, **Export…**,
**Export it again**, **Edit the file…**, **Show it in the folder** and **Move the file to the Recycle Bin**. A search
opens the folders it finds something in, with only the hits.

### The project's macro file

Instead of many imports, Mimir can build one file of macros for the project: `macros.asm` beside the main source,
which the main source imports once. **Build macros.asm** at the top of the macro library starts it. It holds whole
files of your library: those you **Use in project**, those whose macros your code calls (with **Calls** ticked), and
those those files use. It is rebuilt as the code or the library changes, and it is read only in the editor: change a
macro in the library.

The bar lists the files in it and why each is there; × takes one out, and **Stop building macros.asm** stops (the file
and its import stay). A macro your project defines itself is left out, and the bar says where it is; if it comes from a
file a source imports from outside, **Use macros.asm instead** takes that import away.

In a source that imports it, a folded list under the import line shows the macros with their parameters; pointing at
one shows its description. Opened, `macros.asm` is that list as a page; **Show the code** shows what Mimir writes and
**Show the list** goes back. When the debugger steps into a macro from it, or `F12` goes to one, the library's own file
opens (read only) at the macro's line.

### Macros in the suggestions

Where an instruction goes, the editor's suggestions include your library's macros for the project's assembler whose
names start with what you type (functions in an operand). Their details show the call, the file and the description.
Taking one (`Tab`) inserts the call with its parameters as places to type in, and brings the macro's file into the
project's macro file (made if there is none).

### Import and export of macros

- **Put files in the macro library** (the view's button, the palette) adds files from anywhere, each with all its
  macros.
- **Export macros** writes the macros you tick (a whole file, or some of its macros) to a file you choose or to a file
  of the library (**Move them** takes them out of where they were). **Export it again** writes to the file it was last
  exported to or read from, but asks (**Overwrite it** / **Keep it**) when that file has changed since.

### The re-assembler code library

The **Re-assembler** tab holds pieces of code taken from listings (see [the listing](03-listing.md)), apart from your
own Macros and Code. Its pieces are inserted as code is. A piece's menu moves it: **Move to my code library**,
**Move to my macro library… (made a macro)**, **Copy to my code library**; and your own pieces and single macros can be
moved back with **Move to the re-assembler code library**.

### Templates

**Templates** is ready-made code, each a file of its own with its settings as constants at the top and an init routine
to call once. Those with an interrupt go through the KERNAL's IRQ vector at `$0314`, so the keyboard, the clock and
BASIC go on working.

| Template | File | What it does |
|---|---|---|
| **Raster IRQ** | `raster_irq.asm` | An interrupt on a raster line you choose, every frame; your code goes in `irq_frame`. |
| **Stable raster IRQ** | `stable_irq.asm` | A double IRQ that takes away the jitter: `stable_code` starts on the same cycle every frame. |
| **Sprite multiplexer** | `sprite_mux.asm` | 9–32 virtual sprites, sorted by Y each frame and reused down the screen. |
| **Scroller** | `scroller.asm` | A line of text scrolling in from the right, a pixel a frame. |
| **Music in an IRQ** | `music.asm` | A SID from the library or the project, started and played once a frame. |
| **SID tune macro** | `sid_tune.asm` | A macro that plays a `.sid` from your own code, also one for two SIDs. See [Playing a .sid from your own code](#playing-a-sid-from-your-own-code). |
| **Sprite animation macro** | `sprite_anim.asm` | A macro that plays sprites you have animated in Paint. See [Playing a sprite animation from your own code](#playing-a-sprite-animation-from-your-own-code). |
| **Hires picture** | `show_hires.asm` | Shows an Art Studio (`.art`) or Doodle! (`.dd`) picture. |
| **Multicolour picture** | `show_multicolour.asm` | Shows a Koala Painter (`.kla`) or Advanced Art Studio (`.ocp`) picture. |
| **FLI picture** | `show_fli.asm` | Shows a FLI Designer or FLI Graph (`.fli`, `.bml`) picture: new colours on every raster line. |
| **AFLI picture (hires FLI)** | `show_afli.asm` | Shows an AFLI-editor (`.afl`) picture. |
| **IFLI picture (interlaced FLI)** | `show_ifli.asm` | Shows a Gunpaint (`.gun`) or Funpaint 2 (`.fp2`) picture: two FLI pictures in turn. |
| **Multicolour interlace picture** | `show_interlace.asm` | Shows a Drazlace (`.drl`) picture: two multicolour pictures in turn. |

Click a template to open it: its description, its settings, **What stops it** (for example that the file exists
already) and the file it adds; **Copy** copies the file. **Add to the project** (or a double-click) writes the file
beside the main file, imports it there and puts `jsr` to its init at the caret (first in the program when the caret is
above all code). A template is written in the project's
assembler and names the hardware as [the project's settings](#the-projects-settings) say.

#### Playing a .sid from your own code

**SID tune macro** is for a program that plays its music itself, once a frame, from an interrupt or a loop of its own.
It plays the songs you make in [SidTracker](17-sidtracker.md), also those with samples, and other tunes. It also plays
tunes for two SIDs.

Choose the tune under **SID** and press **Add to the project**. The file `sid_tune.asm` has the macro `SidTune` and a line
that uses it:

```
tune:   SidTune("music/mysong.sid")
```

In 64tass the line is `tune    .SidTune "music/mysong.sid"`. The tune is then yours to call:

```
start:  sei
        jsr tune.start
loop:   lda #$90
wait:   cmp $d012
        bne wait
        jsr tune.play
        jmp loop
```

| Name | What it is |
|---|---|
| `tune.start` | Starts the song the `.sid` begins with. |
| `tune.init` | Starts the song whose number is in A. The first is 0. |
| `tune.play` | Plays a frame. Call it once a frame. |
| `tune.two` | A byte: 1 when the tune is played on two SIDs, 0 on one. |

- **Where it goes.** The macro puts the tune at the address its `.sid` says, and up to 176 bytes of code after it. Where
  that would be under BASIC's ROM, the code goes before the tune. Nothing is put where you write the line.
- **Take away your own `LoadSid`** for the same tune, or it is in the program twice. You can also keep the names you have:
  call the line what your variable is called, and `jsr mysong.init` and `jsr mysong.play` go on working.
- **More tunes.** Write a line for each, with a name of its own: `intro:  SidTune("music/intro.sid")`.

**A tune for two SIDs** is played on both where the C64 has them: `tune.start` looks for the second one. In a C64 with one
SID, the first SID's three voices are played alone. Without the macro, a tune with its second SID at `$D420` would have
all six written to the same three, and sound broken. Playing it so takes about eleven raster lines more a frame.

- If a C64 has a second SID the macro does not find, store 1 in `tune.two` after `tune.start`. Then both are played.
- A SidTracker song **with samples** needs the KERNAL's ROM switched in (`$01` = `$37`), for the samples play from an
  interrupt of their own.
- For a song with samples, or one so long that it goes on over `$9FFF`, the macro does not look for the second SID. Made
  for two SIDs, it needs a C64 that has both.

#### Playing a sprite animation from your own code

**Sprite animation macro** is for a figure that moves about in your own program: a hero that walks, a bird, an explosion.
You draw and animate it in [Paint](18-paint.md), and the macro plays it where your code says.

1. In Paint, draw the figure as sprites: a new picture of the kind **Sprites**, or a layer of sprites over a picture. Give it
   its frames, and a clip for each thing it does, such as *Walk* and *Jump*.
2. Choose **Export…** → **Sprite animation** and save the `.msan` file.
3. In the Assembler, open **Macros and code** → **Templates** → **Sprite animation macro**. The animation you saved last is
   chosen already. Press **Add to the project**.
4. Call `anim.play` once a frame, from an interrupt or a loop of your own.

The file `sprite_anim.asm` has two lines that use the macros, one for the graphics and one for the code:

```
        SpriteShapes("sprites/hero.msan", ANIM_AT)
anim:   SpriteAnim("sprites/hero.msan", ANIM_AT, ANIM_SPRITE, ANIM_SCREEN)
```

This program walks the figure over the screen:

```
start:  sei
        jsr anim.start
        lda #1              // the first clip you made in Paint
        jsr anim.clip
loop:   lda #$fa
wait:   cmp $d012
        bne wait
        jsr anim.play
        inc anim.xpos
        bne loop
        inc anim.xpos+1
        jmp loop
```

| Name | What it is |
|---|---|
| `anim.start` | Puts the sprites on and plays all the frames. |
| `anim.play` | Shows them where `xpos` and `ypos` say, and goes on to the next frame when it is time. Call it once a frame. |
| `anim.clip` | Plays the clip whose number is in A: 0 is all the frames, 1 your first clip. The numbers are in a comment in the file. |
| `anim.stop` | Takes the sprites off. `anim.play` does nothing until the next `anim.start`. |
| `anim.xpos` | Two bytes: where its left edge is. 24 is the screen's left edge. |
| `anim.ypos` | A byte: where its upper edge is. 50 is the screen's first line. |
| `anim.ended` | A byte: 1 when a clip that is played once has ended. Its last frame stays. |

- **A clip that is playing already goes on** when you ask for it again. Your code can say *walk* in every frame.
- **Draw it anew.** Export it over the file in your project, and it is in the next build. Nothing in your source is changed.
- **Where the graphics go.** **Graphics at** is a multiple of `$40` in the same 16 KB as the screen, and not at `$1000`–`$1FFF`,
  where the VIC sees the characters' ROM. What does not go is said under **What stops it**.
- **More figures.** Write two more lines, with a name and numbers of their own. The first sprite of each is where the one before ended.
  Two figures that look the same need the graphics once, and a `SpriteAnim` line each.
- **Time.** `anim.play` takes up to about 2.5 raster lines for one sprite and 9.5 for eight. Call it where the beam is not at the
  sprites, for example in the lower border.

The macro uses at most eight sprites at a time and does not use one again further down the screen. All the multicolour sprites on the
screen share two colours, `$D025` and `$D026`: `anim.start` sets them.

Mimir's C64 and VICE get the second SID by themselves when you press **Run**. See
[Tunes for two SIDs](08-debugger.md#tunes-for-two-sids).

#### Showing a picture

The six picture templates show the C64 pictures that [Convert picture](12-file-manager.md#converting-pictures)
in Files writes, and those of the programs named in the table.

1. Convert a picture in Files. It is then the one chosen in the template of its mode.
2. Open that template under **Templates**. **Picture** lists the pictures of its mode: those converted since Mimir
   started, the project's and the library's. **File…** takes one from any folder. The picture is shown under it.
3. Press **Add to the project**. The picture goes in the folder `bitmaps`, or beside a main file that is in a folder.
4. Press **Run**. The picture is shown until you press a key; then the text screen is back.

To see another picture, choose it and press **Show this picture instead**: the template's file is written anew for it.

To show a picture from your own code, call the routine ending in `_on` (`mc_on`, `fli_on` …) and the one ending in
`_off` when it is to go. In the FLI modes the CPU has very little time left while the picture is drawn, and no sprite
may be on.

What a C64 cannot do is seen in the picture: the first 24 pixels of a FLI picture's lines have no picture, its last
three lines share their colours, and two pictures in turn flicker. The templates are timed for PAL. Packed Funpaint 2
and Drazlace files are not shown: save them unpacked first.

## Running the program

**Run** (`Ctrl+Enter` or `F5`) writes what is not written, builds the main file with KickAss.jar or 64tass in its
folder (the PRG goes in `out\` beside it) and starts it. **Build** (`Ctrl+Shift+B`) builds without starting. The
first problem of a failed build is opened in the editor.

Run's arrow (**Build and release**) has:

| Item | What it does |
|---|---|
| **Mimir's C64** | Run starts the program in Mimir's C64: Debug in the whole C64, going on at once with the screen beside the code. |
| **VICE (x64sc)** | Run starts it in VICE, with its labels. |
| **C64 Ultimate** (`Alt+F5`) | Builds it and runs it on a real C64 on the network. See [C64 Ultimate](13-c64-ultimate.md). |
| **C64 Ultimate…** | The Ultimate's window. |
| **Build … without starting it** (`Ctrl+Shift+B`) | Builds only. |
| **Release…** | A disk, tape or cartridge image, or a PRG. See [Release](#release). |
| **Start it in Retro Debugger or C64 Debugger** (`Shift+F5`) | Builds it and starts it in the external debugger set in Settings → Toolchain, with the sources, labels and the Assembler's breakpoints. |

The one you click among Mimir's C64 and VICE runs at once and becomes Run's from then on. The toolchain (Java,
KickAss.jar, 64tass, VICE) is set in Settings; see [Export, verify and build](07-export-build.md).

The **Pack** view works in an Assembler project too: it builds the main file and packs it with Brokkr or Exomizer as
the view is set, into the project's `packed/` folder; its log is in the **Build** tab. See
[Unpacking and packing](06-unpack-pack.md).

## Debugging

**Debug** (`F8`) starts the program in Mimir and stops before its first instruction. From there you go an instruction
at a time, over routines and loops, or on to a breakpoint, and the editor follows the line that runs. The program must
assemble in Mimir first.

<!-- shot: asm-debug
setup: the showcase demo loaded; File → Continue in the Assembler… (Kick Assembler), Create and open; What Debug runs
in → the whole C64; Debug (F8); Continue for two seconds, Pause; in the Breakpoints tab a breakpoint on l_0862 (its
line jsr GETIN); Continue to it, then Over; the output panel folded
area: the whole window
callouts:
1. the debugger's buttons (Forward/Backward, Continue, Step, Over, Out, Loop, Snapshots, C64 + drive)
2. the line the program is at, marked in the code
3. a breakpoint left of a line number
4. the debugger's panel (registers, stack, next instructions)
5. the C64 screen beside the code
6. the note under the toolbar with its ?
7. Stop
-->
![Debugging in the whole C64: the debugger's buttons, the code stopped a line after its breakpoint, the registers, the stack and the C64 screen](images/asm-debug.png)

1. **The debugger's buttons** — see the table below.
2. **The PC line** — marked with ▶ and a band (red on a breakpoint).
3. **A breakpoint** — click left of a line number to set or clear one.
4. **The debugger's panel** — the file and line, the registers (what the last step changed is marked), the stack and
   the next instructions.
5. **The C64 screen** — live while the program runs.
6. **The note** — what the run is in; its ? tells how debugging works here.
7. **Stop** — stops debugging. In the whole C64 the run is kept as the last run, with its screen; the output stays at
   the tab it was at, and a click on **Last run** shows how the run stood.

### Whole C64 or memory only

Debug's arrow (**What Debug runs in**) picks the machine; the choice is kept for the folder.

- **The whole C64 (Sindri, VICE's ROMs)** — the default. The program is put in memory as LOAD does, `RUN` (or `SYS`) is
  typed at READY, and the C64 stops at the program's first instruction. It has BASIC, the KERNAL, the VIC, the CIAs and
  their interrupts, the keyboard, and the screen as the VIC draws it. **Continue** runs it in the C64's own time with the
  screen live, until a breakpoint, **Pause** or **Stop**. Click the screen and type to use the C64's keyboard
  (`Esc` is RUN/STOP, `Alt` is C=, `Tab` is CTRL). The run does not end by itself (a program that returns lands at
  READY, as on a C64). It needs VICE's ROMs (Settings → Toolchain); without them Debug runs in memory only and says so.
- **Mimir's 6510, memory only** — the program in Mimir's 6510 with no ROMs or I/O. The KERNAL's printing routines are
  done on the C64 screen; a call into anything else in the ROM stops the run and says so. It needs no VICE,
  **Continue** runs a routine (a table generator, a decruncher) to its end at once, and no interrupts come in between
  the steps.

Before a run, the C64 screen shows the screen a C64 has after a reset. The code cannot be changed while it is debugged.

### The debugger's buttons

| Button | Key | What it does |
|---|---|---|
| **Continue** | `Ctrl+Enter` | Runs on to the next breakpoint (whole C64: in the C64's time, at the speed chosen in the screen's head). |
| **Pause** | | Stops where it is now. |
| **Step** | `F8` | Runs the next instruction: into a JSR, and into a macro's own code. |
| **Over** | `F6` | Runs the next instruction; a JSR runs until it returns, a macro to its end. On the branch (or the `JMP` back) that closes a loop, it runs the loop to its end: on until the run leaves the loop. Routines it calls and interrupts run as they are; a breakpoint or Pause stops it. |
| **Out** | `Shift+F6` | Runs until the routine it is in returns. |
| **Run back**, **Back**, **Back over**, **Back out** | `Ctrl+Alt+Enter`, `Alt+F8`, `Alt+F6`, `Alt+Shift+F6` | Whole C64: the same moves backwards in time. |
| **Snapshots** | `Ctrl+F9` | Whole C64: a moment of the run kept to go back to (`Ctrl+Shift+F9`: the last one). |
| **C64 + drive** | `Ctrl+Alt+F8` steps the drive | Whole C64: the 1541's code beside the code. See [The drive's code](#the-drives-code). |
| **Stop** | | Stops debugging. |

Running backwards, snapshots, the Forward/Backward switch, CPU speed and the C64 screen's views (raster, sprites,
writes, VIC registers at a place, the load timeline and going back in time) work as in the re-assembler's debugger:
see [Debugging in Mimir's C64](08-debugger.md). In a narrow window the keys are hidden on the buttons and shown in
their tooltips.

### Snapshots from the library

A snapshot you save to the library from the Assembler's **Snapshots** box remembers which build of your program it
was taken of. Later, even on another day, **Debug from it** in the library (or a double-click on its card) goes on
from that moment in the Assembler's own debugger: the whole C64 as the snapshot has it, at its line in your sources,
with your names, breakpoints and watchpoints. The project stays open.

- **Memory as it was**: what the run had counted and written, also into your program's own bytes, is kept. Your build
  is not loaded over it.
- **Only the same build**: if you have changed the code since (a byte moved or changed), a message says the sources
  changed since the snapshot was taken, and nothing else happens. Comments and layout do not count. **Open as a
  project** still opens the snapshot in the re-assembler (the Assembler project is then closed).
- **A snapshot without a build** (an older one, or one VICE saved of your program) is accepted when its memory holds
  your build's instructions where the build puts them.
- **A Debug going on** is stopped first; its snapshots that are not in the library are asked about before they go.
- A snapshot of another program takes the place of the project, as described in
  [the library](05-graphics-memory-library.md#using-what-you-keep).
- It needs the whole C64 (VICE's ROMs). A cartridge attached to Mimir's C64 is not in the snapshot's C64, and a disk
  goes into a drive that has just been switched on.

### Where the run is

The line the PC is on is marked in the code, and the editor switches to the file where the run stops. When the run is
somewhere no source line is (in the KERNAL after stepping into `jsr $ffd2`, in an interrupt, in code copied
elsewhere), the line it runs for is marked with ↳, and the panel says, for example, *At CHROUT ($ffd2), inside the JSR
on main.asm line 14*. Pausing lights the PC line briefly.

**Macro code** is shown as it runs: **Step** goes into a macro, its own file opens at the line that runs (a source,
`macros.asm`'s library file or a file from outside, read only), the line that calls it is marked with ↳, and the panel
says *border.asm line 3, in SetBorder() (called on main.asm line 5)*. **Over** in a macro's code runs the rest of it. A
breakpoint on a line of a macro's body stops in every call of it.

While the program is debugged, **Memory** and **Graphics** show the machine's memory as it is now instead of the
program as it loads, with a line saying where the run stands. When debugging stops they show the program again.

### Breakpoints and watchpoints

Click left of a line number to set or clear a breakpoint, in any file (files from outside too). The **Breakpoints** tab
under the code (`Ctrl+Alt+B`) lists every stop of the project: breakpoints on lines, watchpoints on memory and watched
squares of the C64 screen. It is the same list as the re-assembler's (see [Debugging in Mimir's C64](08-debugger.md)):
filter, **All on**, **All off**, **Copy**, **Remove all**, names (`F2`), `Del`, and each row's menu.

- A **breakpoint** shows its file and line (`main.asm:4`), the line's address and label under **Where**, and the line's
  text. It can have a name, be turned off (a ring in the margin), and have a condition and an every-n-th count
  (**if…**: a light centre in the margin). The panel says the name and condition where the run stops, and **Hits**
  counts. A line that makes no code now says so and stops nothing.
- In the **Add** box, type a breakpoint as a file and line (`main.asm:12`, `src/irq.asm 40`) or a label of the program.
- A **watchpoint** is typed in **Add** with its kind (**Stop on write**, **read**, **read or write**, **change**,
  **Watch only**) and its place in the program's own words: a label or constant (`score`), a place and a length
  (`table,16`), addresses (`$d020-$d02e`), with `+` and `-`; a Kick Assembler `.var` works too. It is kept as you typed
  it and follows its label when the code moves. A name that is gone leaves the row with its reason, stopping nothing.
- A **watched square** is set on the C64 screen while the whole C64 is debugged (**Watch a square** under the screen's
  views).

Line breakpoints, watchpoints and squares are kept in the project file. A breakpoint that is off is not given to an
external debugger (`Shift+F5`); one with a condition is given without it.

### Drive 8 and the project's disk

The whole C64 has a 1541 in drive 8 when VICE's ROMs include its DOS, as the re-assembler's debugger has. The disk in
it is the one mounted in Mimir (the Explorer's **Disk**, a D64 or G64 dropped on the window, or **Mount in drive 8** in
the file list). With none mounted it is **the project's disk**: a D64 made when Debug starts (and not written anywhere)
with the program first, then the folder's data files as [Export to a disk image](#export-to-a-disk-image) would put
them. A toast says what it holds the first time and when that changes.

The load timeline under the C64 screen then has the disk's lanes, and its right-click menu has the stops on loads; a
click on a LOAD shows the address in your sources. See [Debugging in Mimir's C64](08-debugger.md).

### The drive's code

A program that sends its own code to the 1541 (a fast loader) writes it in a `.pseudopc` block (64tass: `.logical`)
that runs in the drive's RAM. Mimir knows where those lines run.

- **Drive code**, right after Debug in the toolbar when nothing is debugged, shows the program's own drive code in a
  column beside the code, as it is built: a header per block (*$0500-$050b · at $0855 in the program*), then a row per
  statement with the address it runs at in the drive, its bytes and a link to its source line. A double-click shows the
  line in the editor. Without drive code the button is faint and a click says how a program gets some.
- **Writing over a line**: the pencil at a row's end turns it into a field with its statement. Type a new one and press
  `Enter`: it replaces the statement in the source, keeping the line's label and comment, as an undoable step. Hex bytes
  (`ea ea ea ea`) become a `.byte` line. The whole program must assemble with the line, or the first problem is said
  under the field and nothing is written. `Esc` leaves the line as it was.
- **Breakpoints**: the dot before a row is its source line's breakpoint; it stops the drive when Debug runs the program.
- While the program does not assemble, the column shows the drive code as it was last built, dimmed, with no pencils.
- **C64 + drive**, while the whole C64 is debugged, shows the drive live in the same column: its registers, track,
  motor, LED, the serial bus, and its code around its PC. A row of the program's own drive code shows its source line,
  and the line the drive's CPU is at is marked in the editor with an **8**. **Step** in the column's head (`Ctrl+Alt+F8`)
  steps the drive alone. While the run stands, the pencil on a row writes a new instruction or bytes into the drive's
  RAM. While the program runs, the column is drawn some ten times a second and holds the lines round the drive's PC;
  when the run stops, all the lines are there again to scroll through.

### Raster time

**Raster time** measures how long each interrupt takes on the raster while the program runs in the whole C64. It shows
the frame from raster line 0 to 311 with the screen's rows marked and each routine's lines in its colour, and a table
per routine over the last 50 frames:

| Column | What it is |
|---|---|
| **Routine** | The first instruction of your own code the interrupt ran; a click goes to its line. |
| **Asked for by** | The raster compare, a sprite collision, the light pen, CIA 1, or CIA 2's NMI. |
| **Starts on line** | The raster lines its first instruction started on. |
| **Raster lines** | The lines it spans to its RTI. |
| **Own cycles** | The cycles to the end of your code in it. |
| **To RTI** | The cycles from its start to the end of its RTI, with the KERNAL's exit. |
| **Jitter** | How many cycles its start moves within its line. |
| **A frame** | How many times it comes a frame. |

It warns of a routine longer than a frame, a raster IRQ held up more than two lines, an interrupt that never returned
with RTI, and interrupts that take over 90% of the frame. **Stop** keeps the measurement with the last run.

### Profile and heat

**Profile** shows where a run's time goes (Debug and Continue, in memory or in the whole C64): the share of your
program, the KERNAL, BASIC and other code, and the hottest routines and lines, each with its **Cycles**, **Ran** and
**Calls**. A click shows the line. **Reset** (while debugging) counts again from where the run is.

**Heat in the code** (on at first) colours the lines that ran: a bar in the margin from yellow to red, the line tinted
the hotter it is, and the hottest marked in the scroll bar. Pointing at a line says its share, cycles, runs and cycles
per run. The heat goes away when you change the code or click **Hide the heat** in the hover; the next run shows it
again. While the program runs the colours follow it; the numbers in a line's hover are not kept up to date
meanwhile, so pause to read them as they are now.

## Building a cartridge

A project can be built as a **cartridge** (`.crt`) and not as a PRG: it starts as the C64 is turned on, with nothing to
load and nothing to type, and has room for up to 1 MB. Choose **Cartridge** as the type of [a new
project](#starting-a-new-project), or make a program you already have one: the tab **Cartridge** beside **Assembler** has
**Make main.asm a cartridge**, which leaves your sources as they are. **Make it a program again**, last in the tab, is the
way back, and `Ctrl+Z` undoes either.

### The six cartridges

| Type | What the C64 sees of it | Size | What it is for |
|---|---|---|---|
| **Standard 8K** | `$8000`–`$9FFF` | 8 KB | A tool or a small game. BASIC is still there. |
| **Standard 16K** | `$8000`–`$BFFF` | 16 KB | A small game with twice the room. BASIC is not there. |
| **Magic Desk** | 8 KB at a time, at `$8000`–`$9FFF` | 32 KB to 1 MB | A game of any size. The program can take the cartridge out of memory. |
| **EasyFlash** | 16 KB at a time, at `$8000`–`$BFFF` | 1 MB | A large game. It has 256 bytes of RAM at `$DF00`, and can be taken out of memory. |
| **Ocean** | 8 KB at a time, at `$8000`–`$9FFF` | 32, 128 or 512 KB | As the games from Ocean. |
| **C64 Games System** | 8 KB at a time, at `$8000`–`$9FFF` | 512 KB | As the games for the C64GS. |

What the C64 sees at a time is a **bank**: a large cartridge has many, and they take turns at the same addresses. Mimir's
macros change the bank for you. The type can be changed afterwards in the tab, under **Type**; **Size** is then as large as
it has to be, unless you choose one.

The program runs in one of two ways:

- **In the cartridge**: it lies in bank 0, at `$8000`, and runs there. All of the RAM is its own to use. Its variables go
  in RAM, for a cartridge cannot be written.
- **In RAM**: an ordinary program from `$0801` on. It is packed in the cartridge, which copies it to RAM and starts it, and
  it can load the rest from there.

### The tab Cartridge

![The tab Cartridge with a game of two banks of code, characters, two levels and a tune](images/asm-cartridge.png)

1. How it stands, and the buttons that build the cartridge and start it.
2. **Placements**: the program, and what is used where it lies in the cartridge.
3. **Resources**: what is brought to RAM when the program asks for it.
4. The cartridge: its type, its size, its name and the file it is written to.
5. The banks, each thing in its own colour. Point at one to see where it is.
6. The panels **Macros**, **Names** and **Runtime**.

**Add placements…** and **Add resources…** have the project's files, and files can be dropped on the two lists from Windows
(they are copied into the project). The chip in a placement's row makes it a resource, and the cartridge in a resource's
row makes it a placement. Another source (a `.asm` file) is assembled by itself, to where its `* =` puts it.

A **placement** is at most as large as a bank, and has these fields:

| Field | What it says |
|---|---|
| **Role** | **Boot**: the C64 starts with this. One of them has it. **Code** is what the program calls, **Data** tables and the like, **Asset** graphics and music. |
| **Bytes** | **PRG payload**: the file's bytes without its load address. **Raw output**: all of them. The one that boots can also be a **PRG loader**, which the cartridge copies to RAM and starts there, or a **Wrapped PRG**, the same but packed. |
| **Window** | In a cartridge of 16 KB, the half it is in: **ROML** is `$8000`, **ROMH** is `$A000`. |
| **Bank** | The bank it is in. Empty: where there is room. |
| **Offset** | How far into the window it lies. Empty: where the source is assembled to, or where there is room. |
| **Align** | It begins at an address this goes into: 256 for a table in a page, 2048 for a charset. |

A **resource** is packed in the cartridge, wherever there is room and over as many banks as it takes, so it can be larger
than a bank. **In RAM at** is where it is put, empty when its own load address says so. Levels, pictures and music go here.
So do characters and sprites that are to be shown: the VIC does not see what is in a cartridge, only what is in RAM. A
`.sid` is put where its tune plays, without the file's header. A song for two SIDs needs the second one somewhere else than
at `$DE00`, where SidTracker's new songs have it: the cartridge has its own register there. `$D420` is such a place.

Mimir says under a row what is wrong with it: a file that fits in no bank, two that are in the same place, one that goes
over the I/O registers. What stops the cartridge from being built is marked with a red cross; a triangle is something to
think about.

### Calling another bank, and loading

The names and macros come from a file Mimir writes (`cart.asm`) and keeps up to date with the tab; it cannot be edited by
hand. Each source of the cartridge imports it. **Insert** in the panel **Macros**, or the button in a row, puts a call
where the caret is. A click on a macro's name says more of it. The panel has only those your cartridge has a use for.

| Macro | What it does |
|---|---|
| `CartHeader(start)` | What the C64 looks for in a cartridge: first of all in the program, at `$8000`. |
| `CartStart()` | Sets up the C64, as the KERNAL does when there is no cartridge. The first thing the program does. |
| `CartCall(PART2_BANK, PART2_show)` | Calls a routine in another bank, and comes back. A, X and Y are not given to it; what it returns in them is kept. |
| `CartLoad(LEVEL1_ID)` | Unpacks a resource to where it goes in RAM. |
| `CartLoadTo(LEVEL1_ID, $4000)` | The same, to another address. |
| `CartBank(PART2_BANK)` | Brings another bank in, from code in RAM. |
| `CartOff()`, `CartOn()` | Takes a Magic Desk or an EasyFlash out of memory and brings it back, from code in RAM. |

In 64tass the same is `#CartCall PART2_BANK, PART2_show`.

Everything in the cartridge has names in the sources, made of its own: a placement *part2* is in bank `PART2_BANK` at
`PART2_AT`, and a resource *level1* is `LEVEL1_ID` to load it by. The labels of a source that is assembled by itself are
there too: `PART2_show` is `show` in `part2.asm`. A tune *music* has `MUSIC_init` and `MUSIC_play`. The editor suggests
them, and the panel **Names** has them all.

The routines that change the bank and load are Mimir's. They are in RAM from `$C000`, some 540 bytes at most, and use seven
bytes from `$F7` in zero page while they load. **Runtime** has both addresses, to change. Your interrupt goes on meanwhile,
as long as its routine is in RAM or is the KERNAL's.

### Building and running the cartridge

**Run**, **Debug** and **Build** make the cartridge as soon as the project is one. It is written in `out`, as
`cartridge.crt` or what you have typed under **File**. Mimir's C64, VICE and the [C64 Ultimate](13-c64-ultimate.md) are
turned on with it. To put it on a real cartridge, use that cartridge's own tools.

In Mimir's C64 the debugger knows the sources of all the banks. A breakpoint stops only when the bank it is in is there, and
a step into `CartCall` comes out in the routine that is called. A cartridge attached to Mimir's C64 is left out, and a
snapshot from the library cannot be gone on from, for it has no cartridge in it.

**Release…**, **Pack** and the build scripts take a program alone, so they say no in a project that is a cartridge: the
`.crt` in `out` is what you give away. The arrow beside **VICE** in the tab saves it somewhere else. A project is a
cartridge or has Spindle, not both.

## Loading in parts with Spindle

**Spindle**, by Linus Åkesson, is a fast loader for programs that are larger than the C64's memory: a demo of many
parts, a game with many levels. It brings the next part from the disk, unpacked, while your interrupt goes on with the
music and the picture. The tab **Spindle** beside **Assembler** puts it in a project, builds the disk and shows what is on it.

There are two ways to begin, both undone with `Ctrl+Z`:

- **Use Spindle with main.asm** makes your main source the first thing that is loaded, and imports the macros in it.
- **Start with a working example** adds two short sources: a program that loads another on the space bar, and that goes
  back. It is the quickest way to see how the pieces fit. Your own files are left as they are; the example becomes the
  main file.

![The tab Spindle with a program of four loads](images/asm-spindle.png)

1. The sides of the disk; **+** adds another.
2. How it stands, and the buttons that build the disk and start it.
3. How full the disk is, a colour a load.
4. The list of what is loaded, in order.
5. The disk: every sector in its load's colour. Point at one to see what it is.
6. The panels **Memory**, **Macros**, **Directory** and **Settings**.

### The list of loads

A **load** is what one call of the loader brings: a file, or several that belong together. The first is there when the
program starts. **Add loads…** has the project's files, each to be a load of its own or all of them one, and files can be
dropped on the list from Windows (they are copied into the project).

| What | How it is loaded |
|---|---|
| **A PRG, a Koala picture, a SID** | Where the file says. A picture's bitmap and screen become two rows, so each can be put where the VIC reads it. |
| **Another source** (a `.asm` file) | Assembled by itself to a program of its own, and loaded where its `* =` puts it. |
| **Plain bytes** | At an address you type, or **Find a place**: the first room that no load of the side uses. |
| **A file your sources write** (`.file`, `.segment` with a name) | As Mimir's check makes it. |

A row has where the file begins and ends; type another address to move it. The scissors take only a part of a file.
Drag a load by its number, or use the arrows, to change the order. Mimir says under a row what is wrong with it: a file
over the loader or its buffer, over the I/O registers or the program that runs, two files of a load on top of each
other. What stops the disk from being built is marked with a red cross; a triangle is something to think about.

**Time the loads** loads the whole disk in Mimir's C64 with its 1541 and writes the time of each load beside it. In
your program a load takes longer, the more of the raster your interrupt uses.

### Calling the loader

The macros come from a file Mimir writes (`spindle.asm`) and keeps up to date with the list; it cannot be edited by hand.
**Insert** in the panel **Macros**, or the button in a load's row, puts a call on a line of its own at the caret. A click on a macro's name
says more of it.

| Macro | What it does |
|---|---|
| `SpindleLoad` | Loads what comes next in the list. |
| `SpindleLoadGo(AT_LEVEL_2)` | Loads what comes next and goes to it. For a part that takes the place of the one that is running. |
| `SpindleLoadPart(LOAD_LEVEL_2)` | Loads a part you choose, by its name. The next `SpindleLoad` brings the one after it. |
| `SpindleSeek`, `SpindleSeekA` | Chooses the part, by its name or by the number in A, without loading it yet. |
| `SpindleSetIrq(line, handler)` | Sets up a raster interrupt. |
| `SpindleIrqBegin`, `SpindleIrqEnd` | The first and last lines of the interrupt's routine. |
| `SpindleBank(1)` | Chooses the VIC's bank. |
| `SpindleColours(from)` | Copies 1000 colours to `$d800`, where the loader cannot write. |
| `SpindleWaitSpace` | Waits for the space bar. |
| `SpindleNextSide(start)`, `SpindleWaitSide` | Waits for the next side of the disk. Shown when there is one. |
| `SpindleEnd` | Lets the drive go. |

Each load has names in the sources, made of its own: a load *Level 2* is `LOAD_LEVEL_2` to choose it by, and
`AT_LEVEL_2` is where its first file goes, so `jmp AT_LEVEL_2` starts a part that begins with its code.

A program that Spindle loads has a few things to keep to:

- BASIC and the KERNAL are switched out (`$01` is `$35`), and interrupts go through `$fffe`.
- The loader is in the page `$0200`. The page `$0300` and five bytes from `$f4` in zero page are used while it loads. All three can be
  moved in **Settings**.
- `$dd00` is the loader's line to the drive: choose the VIC's bank with `SpindleBank`, never by writing `$dd00`.
- A load that has the interrupt's own routine or its music in it, also with the same bytes as before, needs the interrupt
  off meanwhile: `sei` before the call, and `SpindleSetIrq` in the part that takes over.

**In the sources**, under the list, has the lines of your program that look as if they break these, with a link to each.

### The disk and its room

The picture has the disk as it lies in the drive, track 1 outermost, or as a table with a track a column (**Tracks**).
What is free on a track a load has begun on is filled with copies of its sectors, which makes it load faster; it is still
room, and counted as free. When the loads do not fit, the bar turns red and says how many blocks are too many. Then
there are three ways: **40 tracks** (85 blocks more), **Squeeze** (loads share blocks), or another side.

**Memory** has a row for each load: what it brings, and paler what is left of the ones before it. **Directory** has the
lines that `LOAD"$",8` shows, typed or taken from a file, and a picture of them. **Settings** has the disk's title and
ID, files that can be loaded from BASIC beside Spindle's, the loader's places, and scripts for Spindle's own tool `spin`,
in and out.

### Building and running

**Run**, **Debug** and **Build** use the disk as soon as the project has Spindle. It is written in `out`, as
`main-spindle.d64`, or one file a side. In Mimir's C64 the debugger knows all the parts' sources: a breakpoint in a part stops when the
part has been loaded, also when several parts are loaded to the same place. A cartridge attached to Mimir's C64 is left
out. With more sides, **Settings** has a button that puts the next one in the drive.

**Release…**, **Pack** and the build scripts take a program alone, which would stop without its disk, so they say no in a
project with Spindle: the disk in `out` is what you give away.

Mimir makes the same disk as Spindle 3.1's `spin`. Its other tool, `pefchain`, which links effects to a demo with a
script, is not in Mimir.

## Releasing and exporting

### Release

**Release…** (on Run's arrow, or the palette) builds the main file and makes it into what you choose, in `out` beside
the main file. It is for a project that is a program: one that is [a cartridge](#building-a-cartridge) makes its own `.crt`.

| Choice | What it makes |
|---|---|
| **Disk image (.d64)** | A 1541 disk with the program as its first file, with the disk's name and ID. |
| **Disk image for a 1581 (.d81)** | The same on a 1581 disk. |
| **Tape image (.tap)** | A tape as the KERNAL's SAVE writes it. |
| **Cartridge (.crt)** | A Magic Desk cartridge that copies the program where it loads, switches itself off and starts it. |
| **Program (.prg)** | The PRG alone. |

**Packed with Brokkr** (or Exomizer, as the Pack view is set) packs it first into a self-extracting file. The fields
give the file's name on the disk or tape (or the cartridge's name), the **Disk name** and the **ID**. **Make** makes
it; **Make and run in VICE** also starts it there. **Build scripts** writes `build.bat` and `build.sh` beside the main
file, which build and start it outside Mimir (those there already are left as they are).

A program with no BASIC line that starts it (one at `$1000`, say) starts only from a cartridge, or packed: the dialog
says so before anything is made.

With music for two SIDs in the program, the dialog says which SIDs, and how to set a VICE you start yourself for them.
**Make and run in VICE** does that by itself. See [Tunes for two SIDs](08-debugger.md#tunes-for-two-sids).

A cartridge has a register of its own at `$DE00`, where a new song in SidTracker has its second SID. As such a song plays,
the cartridge's ROM comes in at `$8000`–`$9FFF`. That does no harm if the program has nothing there. Otherwise turn
BASIC's ROM off in the program (`$01` = `$36`), or give the song another address. The dialog says this when it applies.

### Export

**Export…** in the file list's header (and in a file's menu) exports:

- **The program** — the PRG the build writes;
- **Addresses** — the program's memory from one address to another (unwritten bytes are 0);
- **The file** chosen in the list — the bytes its lines write, or a data file's bytes.

**As** one of these formats; the box shows the start of the text, and **Export…** saves it:

| Format | What it is |
|---|---|
| **Raw bytes (.bin)** | The bytes alone, without a load address. |
| **With its load address (.prg)** | A C64 program file. |
| **Source, .byte lines (.asm)** | The bytes as `.byte` lines in the project's language. |
| **One source file (.asm)** | The main file with every source it imports put in where it is imported: one file to build or share. The box says whether it alone builds the same program. |
| **VICE labels (.vs)** | The labels for VICE's monitor. |
| **Symbols (.sym)** | The labels and constants as lines a source can import. |
| **C array (.h)** | The bytes as a C array with defines of their address and size. |
| **BASIC DATA lines (.bas)** | A BASIC program as text whose loop POKEs the DATA lines' bytes in place. |
| **Hex dump (.txt)** | The address, 16 bytes and their text on each line. |
| **Listing (.lst)** | Each line that writes bytes: its address, bytes, file and line. |

### Export to a disk image

The disk button in the file list's header (and **Put on a disk image…** in a file's menu, which ticks that file) opens
**Export to a disk image**: the program and any of the project's files on a **D64** (664 blocks) or a **D81** (3160
blocks), with the **Disk name** and **ID**.

- Each file has a row. Tick it and it goes after those already ticked: the top of the list is the order on the disk;
  the arrows move a file earlier or later.
- Each has its **Name on the disk** (capitals, 16 characters at most), its **Type** (PRG, SEQ, USR) and **Its bytes**:
  a program, a picture or a `.64c` as it is; a `.sid`'s music without its header at its address; a text as it is
  (SEQ); other data at the address the program loads it at, otherwise as it is or after an address you type.
- **List the sources and texts too** shows those files.
- The box says the blocks used and free, or what is wrong (a name twice, a full disk).
- **Where**: **In the project** (`out/<main>.d64`) or **A file you choose…**; **Start it in VICE** starts it after.
- With music for two SIDs on the disk, the box says which SIDs, and how to set a VICE you start yourself for them.
  **Start it in VICE** does that by itself. See [Tunes for two SIDs](08-debugger.md#tunes-for-two-sids).

### Import

**Import…** in the file list's header (and in the folder menu; **Import here…** in a row's menu imports into that
folder) brings files into the project. **Files…** picks files anywhere; **A disk or tape image…** lists the files of a
`.d64`, `.g64`, `.d81`, `.tap` or `.t64`, to tick one by one.

Each file is read for what it is, and you choose what it becomes (**As**):

| File | What it can become |
|---|---|
| A program (`.prg`) | As it is; **Raw bytes (.bin), without its load address**; or **Disassembled into a source (.asm): code, labels and blocks**, as Continue in the Assembler does, in a folder of its own. **Unpack it with Sindri first** unpacks a packed program; **Make its source the project's main file** makes it the one Run builds. |
| A `.sid` | As it is, or **The music (.bin), without the .sid's header**. |
| A C64 picture (Koala, Advanced Art Studio, Art Studio, Doodle!) | As it is, or converted. |
| A picture from the PC (PNG, GIF, BMP, JPEG, WebP) | **A multicolour picture, 160×200** (Koala), **A hires picture, 320×200** (Art Studio), **Sprites (.spr), 24×21 each**, or **A charset (.bin), 8×8 chars**, hires or **Multicolour**: each pixel takes the nearest of the C64's colours, as the VIC-II allows. |
| Labels (VICE, Kick Assembler, 64tass, ACME, ca65) | **Constants in a source (.asm)**. |
| Bytes as text (a C array, a hex dump, `.byte` lines, BASIC DATA lines) | **Its bytes (.bin)**. |
| A disk or tape image | **Its files (chosen below)**. |

Every text format Export writes is read back to the same bytes. With a file, **A source** can be made too: one that
loads the file (or has its bytes as `.byte` lines), its block marked for what it is, at its **Address** or where the
source is imported. **Into** picks the folder: each by its kind (sources beside the main file, `data/`, `music/`,
`sprites/` …), the project's folder or one of its folders. Nothing is overwritten. **Put the sources in the program**
(ticked at first) adds an `#import` (64tass `.include`) line for each new source at the end of the main file, as an
undoable step. The box shows the picture, what it becomes, the files written and the start of the source; **Import**
writes them and opens the first source.

### Git

The **Git** tab stages, commits and pushes the project's folder. See [Export, verify and build](07-export-build.md).

## Keys

| Key | What it does |
|---|---|
| `F5`, `Ctrl+Enter` | Run (debugging: `Ctrl+Enter` continues). |
| `Ctrl+Shift+B` | Build without starting. |
| `Shift+F5` | Start it in Retro Debugger or C64 Debugger. |
| `Alt+F5` | Run on the C64 Ultimate. |
| `F8` | Debug; while debugging, Step. |
| `F6`, `Shift+F6` | Over (on a loop's branch: the loop to its end), Out. |
| `Alt+F8`, `Alt+F6`, `Alt+Shift+F6`, `Ctrl+Alt+Enter` | Back, Back over, Back out, Run back (whole C64). |
| `Ctrl+Alt+F8` | Step the drive alone (C64 + drive). |
| `Ctrl+F9`, `Ctrl+Shift+F9` | Take a snapshot; go back to the last one (whole C64). |
| `Ctrl+Alt+B` | The Breakpoints tab. |
| `Ctrl+S` | Write the file now. |
| `Ctrl+Tab`, `Ctrl+PageDown` / `Ctrl+Shift+Tab`, `Ctrl+PageUp` | Next / previous tab. |
| `Ctrl+F4` | Close the tab (in the split: close the split). |
| `Ctrl+\` (`Ctrl+§` on a Swedish keyboard) | Open or close the split. |
| `F12`, `Shift+F12`, `F2`, `Ctrl+Shift+O` | Go to definition, references, rename, go to symbol. |
| `Ctrl+.` | Quick fix (likely mistakes, makefiles). |
| `Tab` | Take the grey suggestion or a suggestion in the list. |
| `Shift+Alt+F` | Format the selected lines or the whole file by the rules. |
| `Ctrl+F2`, `Alt+F2`, `Alt+Shift+F2` | Bookmark this line; next and previous bookmark. |
| `Ctrl+B` | The Bookmarks view. |
| `Ctrl+Shift+M` | Search the macro and code libraries. |

All the app's keys are in [Keyboard shortcuts](15-keyboard.md).
