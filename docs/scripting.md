# Scripting Mimir

Scripts are how you extend Mimir. A script is code you write in the Scripts tab and run on the program you have open:
it decrypts a block, unpacks a level file with the game's own routine, names the routines of a jump table, marks a
table of records, builds a disk, re-encrypts the bytes before Build & Run, or anything else the program needs. What a
script changes in the program's bytes goes into the program, its listing, its source and its export; the script's own
code never does. Saved in the library, a script is a file you can share: it shows up in every project, can offer
itself to the programs it fits and can run by itself after every load or before every Build & Run.

This guide says what scripts are, how a run works and how to write, start and share them. The
[API reference](scripting-api.md) lists everything a JavaScript or a Python script is given, member by member. In Mimir both are
in the **Guide** beside the script editor (the book in the Scripts tab's toolbar, or `Shift+F1` on a word of the code).

## <a id="g-overview"></a>What a script is

A script works on **the program's memory**: the files of the project as LOAD puts them, 64 KB. It reads the bytes,
changes them, calls the program's own routines and says what the bytes are. When the run ends, the bytes it changed
become the script's patches: the listing and the `.asm` show the new bytes, and so do the export and Build & Run.
With `my_table: .byte $01,$02,$03,$04` in the source and a script that doubles the table, the `.asm` has
`.byte $02,$04,$06,$08` after a run. Ctrl+Z takes a run back.

A script is written in one of three languages:

| | Assembler | JavaScript | Python |
|---|---|---|---|
| **Written in** | Kick Assembler or 64tass, the project's assembler | JavaScript | Python 3.15 (it comes with Mimir: nothing to install) |
| **Runs** | as 6510 code in Mimir's 6510 (Sindri's), or in a whole emulated C64 | as JavaScript, calling the program's 6510 code with `cpu.call` | as Python, calling the program's 6510 code with `cpu.call` |
| **Good for** | a loop cut out of the program, the program's own routines, code that needs the real machine | loops over memory, texts, lists, files and disk images, everything Mimir's tools do | the same as JavaScript, with slices, `bytes`, `struct` and the rest of Python's standard library |
| **Debugger** | Debug (F8): an instruction at a time, registers, stack, breakpoints | `print`, and the `debug` API: it steps 6510 code from the script (in memory, or in a whole C64), and reads and steers the app's own debuggers | the same as JavaScript |
| **Says what bytes are** | `.mark`, `.name`, `.note`, `.junk` | `mark`, `name`, `note`, `junk` and the whole `blocks` API | the same as JavaScript |
| **Reaches** | the program's memory and routines | the program and everything else: disks, tapes, cartridges, music, the library, the loader, Sindri, Brokkr, the export, the build, the Assembler, other scripts | the same as JavaScript: every name of the [API reference](scripting-api.md) |

JavaScript and Python are two ways to write the same script: both are given the same things under the same names.
Pick the one you write best. [Python scripts](#g-python) says what is different in Python.

Scripts live in three places:

- **The project.** A script you make is kept in the project (`.mimir`), with what its runs changed.
- **The library.** *Save to library* writes the script to a file in the library folder
  (`Documents\Mimir\Library\Scripts`), and every project can add a copy. This is how a script is shared: the file
  is the plugin. See [The library](#g-library).
- **The templates.** Ready scripts Mimir comes with: decryptions in assembler and examples of everything a JavaScript
  script can do, each of them in Python too. See [Templates](scripting-api.md#api-templates).

A script can also run by itself: [after a file is loaded, before Build & Run, on a key](#g-starts). A JavaScript
or Python script can [use another as a library of functions](#g-script-libraries), and make
[windows of its own](#g-gui) in Mimir: a tool with buttons, fields, lists and a canvas. Together that is Mimir's
extension system: there is no other plugin format.

> **Run only scripts you trust.** A JavaScript or Python script runs in a worker of its own, with the network and the
> file system's names taken away, so that a mistake cannot reach them. That is a guard against mistakes, not a wall
> against code written to do harm.

## <a id="g-quick-start"></a>Quick start

### Your first assembler script

1. Open a program. Open the **Scripts** tab in the tab row: it shows the dashboard, with every script of the project,
   the library and the templates in lists, a line each.
2. Press **New script** (`+`). The new script has a comment at the top and an `rts`.
3. Write the code. Say the program has a table the listing calls `my_table`, four bytes long:

```asm
// double each byte of my_table
        ldx #3
loop:   lda my_table,x
        asl
        sta my_table,x
        dex
        bpl loop
        rts
```

4. The chip in the toolbar says **Ready to run** (or what is wrong, and on which line). Press **Run** or
   `Ctrl+Enter`.
5. The output's **In the program** tab lists the change: four bytes at `my_table`. The listing and the source show
   the doubled bytes. Run it again and it doubles the table as it was, not the doubled one: a run always starts from
   the program without what this script changed before.

### Your first JavaScript script

Press **JS** beside `+` (or *JavaScript* in the empty view), and write:

```js
const table = addr("my_table");
for (let i = 0; i < 4; i++) mem[table + i] = (mem[table + i] * 2) & 0xff;
print("doubled the table at " + hex(table));
```

`mem` is the program's memory, `addr("…")` a name's address, `print` writes a line under **Last run** and `hex`
writes a number as `$0900`. The same four bytes change, and go into the program the same way.

### Your first Python script

Press **Py** beside `JS` (or *Python* in the empty view), and write:

```py
table = addr("my_table")
for i in range(4):
    mem[table + i] = mem[table + i] * 2
print("doubled the table at", mimir.hex(table))
```

The names are the ones a JavaScript script has (`mem`, `addr`, `cpu`, `disk` …), and `print` is Python's own. The
first run of a Python script takes a second longer: Python is loaded then. [Python scripts](#g-python) has the rest.

### Start from a template

The dashboard has the templates at the top, in three folders: **JavaScript templates** (find texts, find bytes, name a
jump table, unpack RLE, read the disk, unpack with Sindri, pack with Brokkr, make a disk, a tape or a cartridge, list
the music, step through code, and more), **Python templates** (the same ones as JavaScript's, written in Python) and
**Assembler templates** (decryptions: XOR with a key, a key string, a rolling key, a chain, add or subtract, several
steps). A click on a folder opens it (and closes it again); **Add** on a template's row adds a copy to the project.
In the editor, the list on the left has the same folders under **Templates** (*JavaScript*, *Python*, *Assembler*),
where `+` adds a copy; a folder opened or closed there is opened or closed on the dashboard too. Its settings are on the **Settings** tab: change them there and press `Ctrl+Enter`. Each template
starts with a comment that says what it does.

## <a id="g-scripts-tab"></a>The Scripts tab

- **The list** (left): the project's scripts, the **Library**, the decryption loops the analysis found in the program
  (**In the program**) and the **Templates**, in a folder for each language. The heading's button folds the list to a
  strip.
- **The toolbar**: the script's name, the chip that says whether it checks out, its language, **Safe mode**,
  **C64 screen**, **Guide**, **Run** and **Debug**, **Save to library**, delete, and **Full screen**.
- **Links**: names of the program linked to the script (right-click a label in the listing or the source and pick
  *Link to a script*). A click writes the name where the cursor is; Shift+click shows it in the listing.
- **The editor**: the code. It suggests the words that *start* with what you type (mnemonics, directives, the
  script's links, its scratchpads, the program's labels and variables, hardware names; in JavaScript and Python what a
  script is given and, after a dot, the members of the value before it). **Tab** takes a suggestion, **Enter** always makes a
  new line, **Ctrl+Space** shows them all. Pointing at a name shows its address.
- **The output** (below the editor), in tabs:

| Tab | What it has |
|---|---|
| **Settings** | the script's settings as fields, and *Run with values…* (only when the script has settings: [Settings](#g-settings)) |
| **Init** | what a run starts with: registers, flags, zero page, where it runs, where it stops, and how it starts by itself ([Init](#g-init), [More ways to start a script](#g-starts)) |
| **Watch** | the memory the code writes, found in the code, with values before, after and during a run ([The watch list](#g-watch)) |
| **In the program** | what the script's runs changed in the program, each change switched on or off; in safe mode what it *would* change |
| **Scratchpads** | memory of the script's own: the list, and the bytes of the one picked ([Scratchpads](#g-scratchpads)) |
| **Last run** | how the run ended, its registers and time, what it printed, wrote, made, marked up and asked for |
| **Problems** | what the check found, with a click to the line, and where the code was put |

The **dashboard** is what the Scripts tab shows before a script is opened, and what its **Dashboard** button (over
the editor's list of scripts) and the palette's *Show the scripts dashboard* bring back; while a script runs, the tab
has a spinner after its name. It shows a line for each script of the project with what it is for (the comment its code starts with), how it stands
(ready, what it changed, what is wrong), **Run**, **Edit**, the bookmark that saves it to the library and a × that
deletes it (and takes what it changed out of the program); below them the library's scripts, in the same list as
beside the editor (see [The library](#g-library)). At the
top, over them all, the templates in a folder for each language (JavaScript, Python, assembler), closed until a click
opens one. Every list is in the alphabet's order, and a click on its heading folds it in. **Dashboard**, over the
editor's list of scripts, goes back to it.

- **Search by typing.** Letters typed anywhere on the dashboard go to the search at the top: it narrows every list
  (by name, description and language), opens every folder of templates, and puts the names that start with what you
  typed first; the first row whose name starts with it is picked. `↓` and `↑` pick a row, `Enter` opens it (a
  script of the project) or adds it (a library script, a template), `Esc` empties the search.
- **Favourites.** The star at the start of a script's row makes it a favourite: the favourites are listed first, in a
  list of their own, scripts of the project and library scripts together. A project script's star is kept in the
  project; a library script's is kept by Mimir for every project. Templates have no star: they are in their folders
  alone (a copy added to the project is a script, and can be a favourite).

### <a id="g-keys"></a>Keys

| Key | Where | What it does |
|---|---|---|
| `Ctrl+Enter` | the editor | Run; while debugging, Continue |
| `F8` | the editor | Debug, then Step (into a JSR) |
| `F6` / `Shift+F6` | the editor, debugging | Over (a JSR runs until it returns) / Out (until the routine returns) |
| `Shift+F1` | the editor | the guide on the word at the cursor; elsewhere, the guide |
| `Ctrl+.` | the editor, on a store | write the store into a scratchpad too ([Scratchpads](#g-scratchpads)) |
| `Alt+Enter` | the Scripts tab | Full screen and back (`Esc` outside the code leaves it too) |
| `Alt+1` … `Alt+9` | anywhere | the script that has that key ([More ways to start a script](#g-starts)) |
| `Ctrl+Z` | anywhere | takes back a run, an edit, a deleted script |

### <a id="g-guide-panel"></a>The guide beside the code

**Guide** in the toolbar (the open book) shows this guide and the API reference beside the code; its edge is dragged
for width. Type in its search box to find a word in both (Enter goes to the first place found, `Esc` clears it);
**Contents** lists the chapters. `Shift+F1` in the editor, or *Look up in the scripting guide* on the right-click
menu, opens it on the word at the cursor: a member after a dot (`disks.create`, `d.files` where `d` is a disk image),
a name a script is given (`sindri`), a function (`addr`), Mimir's directives (`.mark`), the assembler's (`.for`), a
scratchpad's name. Every example has **Copy** and **New script**, which adds the example to the project as a script
(with the scratchpads it needs). The command palette has *Open the scripting guide*, and `Shift+F1` outside the editor
opens it too.

For more room, the four-corner button in the guide's head opens it **in a tab of its own in the editor**, *Scripting
guide*, at the place it was at: the whole window (the side panel, the inspector and the bottom panel fold away, as for
the Scripts tab), the contents a column at its left and the page larger. *Contents* folds the column away. The button
there puts the guide beside the code again at the place it is at, and its X closes the tab and goes back to the tab
you came from. The palette's *Open the scripting guide in a tab of its own* opens it there from anywhere.

**PDF** in the guide's head saves the guide and the API reference as one PDF, where you choose in the save dialog: a
title page, the contents, the guide, then the reference, A4 with page numbers. The headings are its bookmarks and the
links inside it work (the contents, the guide's links to the reference). The palette's *Save the scripting guide as a
PDF…* does the same.

## <a id="g-run-asm"></a>Assembler scripts

### How a run works

The code is assembled by Mimir's own assembler with the program's names, and run in Mimir's 6510 (Sindri's), without
ROM, I/O or interrupts, unless the script runs in [the whole C64](#g-init). The run is called as SYS calls a program:
the stack holds a return address, and the run starts at the label `start` when there is one, else at the code's first
byte. It ends at the RTS that returns from there, at a BRK, at a JAM, or after 200 million instructions (about 2.5
seconds; `Stop` ends it before).

**Two memories.** The program's memory has its files where LOAD puts them, with the patches that are switched on,
**without what this script's earlier runs changed**: a run again gives the same result, and an XOR loop does not
decrypt back. The script's own memory has its code and its scratchpads. Whose code runs follows the jumps: a JSR,
JMP or branch from the script to one of its own addresses stays in the script, anything else goes to the program, and
an RTS goes back to whoever made the JSR. So the script calls the program's routines (`jsr decrypt`) and the program
never sees the script's bytes, even where they have the same address. The zero page and the stack are the same for
both.

The run's changes to the program's memory (not the zero page or the stack, the processor's work space) become the
script's patches: see [What a run changes](#g-changes).

### <a id="g-names"></a>Names a script can use

- **The program's names**, as the listing writes them: labels, zero-page variables, tables (`colors_0939`, `ptr_fb`).
  A name of Mimir's that ends in its address still finds that address after the analysis renamed it (a run that
  decrypts `colors_0939` makes it `tbl_0939`, and the script still assembles).
- **Hardware names**: `VIC_BORDER`, `SID_V1_FREQ_LO`, `CIA1_PRA`, the KERNAL's routines, as the listing has them.
- **Scratchpads**: `pad1`, and `pad1_end`, the address after it; `pad_load` for the load address of the file a
  [File scratchpad](#g-run-on-files) holds.
- **Block ends**: `label_end` is the address after the block that starts at `label` (`colors_0939_end`), so a loop
  can run to `cpx #colors_0939_end-colors_0939`.
- **The music** as LoadSid gives it: `music.location`, `music.init`, `music.play` and `music.size` (`music_1000.init`
  when the program has more than one tune), so a line copied from the listing assembles as it is.
- **Links**: the program's names linked to the script stand in the Links strip, to be written with a click.

A name the script defines itself wins over the program's.

### <a id="g-placement"></a>Where the code goes

A script does not need `* =`. Without one Mimir places the code itself: in memory the program does not use (`$c000`
when it is free, else the largest free stretch), and when the program fills memory, among the program's bytes where
the program has one byte value longest (most likely unused), but never where a name of the program that the script
uses lies, and **never where the script's instructions read or write the program's memory** (an operand that is an
address, a name of the program or a constant; with `,x` or `,y` the 255 bytes after it too). The tooltip of the chip
says where the code went, and so does **Problems**. A `* =` of your own is used as it stands.

An instruction of the script that reads or writes **through a pointer** (`lda (src),y`, `sta (dst,x)`) at an address
where the script has an instruction reaches the program's memory there: a pointer is set as the script runs, so the
placement cannot avoid it, and the code may sit in the empty table a decryption fills.

### The check

The code is checked as you type. The chip says **Ready to run**, or the first problem (*Line 2: Unknown symbol "x"*;
*2 errors · …*), and the lines are marked. Problems are the assembler's, no code, code or a scratchpad in `$0000-$01ff`,
scratchpads without a good name, of the same name, outside memory or over each other, a name of the program used
where the script's own code or a scratchpad lies, and an instruction that reads or writes the program's memory where
the script's own code or a scratchpad is (*Line 4: "sta $0400,x" writes $0400-$04ff of the program, but the script's
own code is at …*). **Run works only when the check has no error.**

### <a id="g-init"></a>Init: what a run starts with

The **Init** tab sets what a run starts with besides the program's memory:

- **Registers** A, X and Y: `$aa`, `170`, `%10101010`, or `<label` / `>label` (the low and the high byte of an address).
- **Flags** N V D I Z C: a click sets or clears one. Without Init a run starts with A, X and Y 0 and only I set (P = `$24`).
- **Zero page**: bytes or words (a pointer, low byte first) put there before the run starts. The address can be the
  program's name for it (`ptr_fb`), the value a label. They are there for the program's code the script calls too.
- **Runs in**: *Memory only* (as above) or *The whole C64*: Sindri's machine as it stands at READY, with the KERNAL,
  BASIC, the VIC, the CIAs and their interrupts, and a 1541 with the mounted disk on the serial bus. The script can
  then call code that needs the machine: the KERNAL's LOAD, a game's own loader with its drive code, a routine that
  waits for a timer or a raster line. There the script's code and scratchpads are in the same RAM as the program, so
  give the code a `* =` where nothing loads. The run ends at the script's RTS, a BRK or JAM, the *Stop at* address or
  after 600 million cycles (ten minutes of C64 time). It needs VICE's ROM files (Mimir says so without them); Debug is
  for *Memory only*.
- **Stop at**: an address where the run ends, before the instruction there runs: for code that never returns (a
  loader that jumps into what it loaded). A number or a name, with `+n`.
- **Starts**: [a key, before Build & Run, after a file is loaded](#g-starts).

### <a id="g-debugger"></a>Debugging

**Debug** (`F8`) starts the run and stops before its first instruction. Then **Step** (`F8`: an instruction, into a
JSR), **Over** (`F6`: a JSR runs until it returns), **Out** (`Shift+F6`: until the routine it is in returns; at the top
to the end), **Continue** (`Ctrl+Enter`: to the end or the next breakpoint) and **Stop** (nothing goes into the
program). A click left of a line number sets a breakpoint (a red dot); stopped on one, the line is marked red. The
panel beside the code shows where the run is (*Line 11 ($c011)*, or *In the program at decrypt ($0810), called from
line 3*), the instructions and cycles so far, the registers and flags with what the last step changed, the stack with
the return addresses (*↩ return to line 4 ($c008), from the script*), the watch list and the next four instructions.
The scratchpad shown is the run's as it is now. Reaching the end, it is a run like Run. The code cannot be changed
while it is debugged.

### <a id="g-watch"></a>The watch list

The **Watch** tab finds by itself the memory the code can change, as you type: every instruction that writes an
address (STA, STX, STY, SAX, and INC, DEC, ASL, LSR, ROL, ROR and the undocumented ones), an indexed one with the 256
bytes it reaches, one through a zero-page pointer with the pointer and the bytes it points at. Each row has the name
as the code writes it, the address, the value and the line that writes it. Before a run the values are what a run
starts with (*at the start*), after one what it left (*after the last run*: `$00→$02`), and while debugging what the
run has now. Add rows of your own under the list: an address or a name as *byte*, *word*, *pointer* or *8* to *256
bytes*. What the program's routines write cannot be seen in the script's code.

### <a id="g-c64-screen"></a>Printing on the C64 screen

**C64 screen** in the toolbar opens a C64 screen beside the code: 40×25 with the C64's characters and colours, or as
many columns and rows as the panel has room for in *Extended* mode. A run in memory does the KERNAL's and BASIC's
printing routines itself where the program has no bytes: `$ffd2` CHROUT and `$e716` (the character in A), `$e544`
(clear), `$e566` (home), `$fff0` PLOT, `$ab1e` STROUT (the text at A/Y up to a zero byte) and `$bdcd` LINPRT (the
number in A/X). The screen is in memory too, where the C64 has it: the characters at `$0400`, the colours at `$d800`,
the border and background at `$d020` and `$d021` (where no file of the program and no scratchpad has bytes):

```asm
// print a line on the C64 screen (open it with C64 screen in the toolbar)
        ldx #0
next:   lda text,x
        beq done
        jsr $ffd2
        inx
        bne next
done:   inc $d020
        rts
        .encoding "petscii_upper"
text:   .text "HELLO FROM A SCRIPT"
        .byte 13, 0
```

What a run printed is kept with the run, and a run that printed opens the panel. In the whole C64 the screen is the
C64's own, as the VIC shows it.

### <a id="g-directives"></a>Mimir's directives: .mark, .name, .note and .junk

Four directives of Mimir's own say what bytes are. The assembler never sees them; they are done when the run ends, in
the same step to undo as the bytes it changed:

| Directive | What it does |
|---|---|
| `.mark start, end, "type"` | the bytes from `start` up to (not with) `end` are of that type, as *Mark as* makes them: `code`, `bytes` (or `data`), `words`, `text`, `textsc`, `textmix`, `textscmix`, `table`, `sprite`, `charset`, `bitmap`, `screen`, `music`, `fill` |
| `.name address, "name"` | the address gets that label |
| `.note address, "text"` | the line at the address gets that comment |
| `.junk start, end` | the bytes are junk: left out of everything |

An address is a number (`$c000`, `49152`, `%1010`) or a name the code has (a label of the program, a scratchpad, the
script's own labels, `.var` and `.const`), added and subtracted: `dest + length`, `tbl_001_end - 2`. They are the same
in Kick Assembler and 64tass. What is wrong (an unknown name, an end before the start, a type that does not exist) is
an error on its line, and the script does not run; what cannot be done when the run ends (a mark where no file has
bytes, a name another address has) is said under **Last run**. In safe mode nothing is done: *Would mark up* lists it.

```asm pads=result:16
// decrypt data (16 bytes, EOR #$5a) into the scratchpad result, and say what it is
        ldx #15
loop:   lda data,x
        eor #$5a
        sta result,x
        dex
        bpl loop
        .note data, "16 bytes encrypted with EOR #$5a"
        .name data, "secret"
        rts
```

### <a id="g-asm-language"></a>The assembler's language

Scripts are assembled by the same assembler Mimir's round-trip check and patches use. Besides what the source Mimir
writes needs, it has multi-labels (`!loop:`, `!:`, `bne !-`, `jmp !loop+`), scopes (`{ }`, `name: { }` read as
`name.label` outside), `.if` / `else` / `else .if`, `.for`, `.while`, `.var` and `.eval` (`=`, `++`, `--`, `+=`, `-=`,
`*=`, `/=`), `.const`, `.print`, `.error`, comparisons, `&&`, `||`, `!`, `~`, `? :`, `[ ]` as brackets, character
literals (`'a'` in the current encoding), floats and the functions (`round`, `floor`, `sin`, `toRadians`, `mod`, `min`,
`max`, `pow`, … and the strings' `.size()` and `.charAt()`), macros, functions, pseudo commands and segments. As in
Kick Assembler 5.25: `<` and `>` take the whole expression after them (`<label+1` is the low byte of label+1), `{ }` of
`.if`, `.for`, `.while` and a plain block are scopes (each round of a loop its own) while `.pseudopc { }` is not,
`else` goes on the line after an `.if` without a block, and a condition must be true or false. `.print` writes under
**Problems**; `.error` stops the script before it runs, which is how a template checks its settings:

```asm pads=result:256
.var length = 16            // how many bytes
.if (length > result_end - result) .error "length is more than the scratchpad result holds"
        ldx #length - 1
copy:   lda data,x
        sta result,x
        dex
        bpl copy
        rts
```

A script in a 64tass project is written in 64tass (*Write in 64tass* moves one written in Kick Assembler, when both
give the same bytes); its comments start with `;`.

## <a id="g-scratchpads"></a>Scratchpads

A scratchpad is memory of the script's own: data outside the program, a place for a result, a log. **Add** (under the
Scratchpads tab) makes one, placed away from the code like the code is; its row has its name, address, size and fill,
changed in place. In the code it is a name (`pad1`, `pad1_end`); in JavaScript `pad("pad1")` gives its bytes. What a
run leaves in it is kept with the script and shown beside the list as **Hex**, **Code**, **Text** (PETSCII or screen
codes) or **Compare** (byte by byte with another scratchpad or with what a run starts it with, with a heat map). It is
never part of the program: a decryption into a scratchpad leaves the program as it is.

- **What a run starts it with:** its fill, or start content set with *Edit start*: Kick Assembler (assembled at its
  address with the program's names), hex, or text.
- **From the program:** right-click in the listing or the source → *Copy N bytes into a scratchpad*, or
  *Copy block … into a scratchpad*, which writes the block as its type (code as code, text as text, sprites three bytes a
  line); *From a block…* and *From a file…* under the list do the same from the tab.
- **A store with a click:** on a line like `sta $ff40,x` the light bulb (`Ctrl+.`), or right-click → *Also write into a
  scratchpad…*, puts `sta pad1,x` after it: byte `i` of the scratchpad is then what the store writes at `$ff40+i`.
- **Out of it:** *Copy to…* another scratchpad, *Save .bin…*, *Save .prg…*, *Save .txt…* (a log: PETSCII lines, or
  screen codes 40 a line), *To the project…* (a file of the project, or a new project).
- **In a window of their own:** a script that has scratchpads has a small button beside **Run** (a chip). It opens
  the *Scratchpads* window over the code: each scratchpad's bytes as hex with their text, a row of the scratchpads
  when there are several, and where the content is from (*at the start*, *as the last run left it*, *now, as the run
  has it*). The window follows the scratchpads and marks the bytes the last update changed: after each run, at each
  step of the debugger, and while a JavaScript or Python script runs, each time it waits for its windows
  (`gui.run()`, `gui.update()`, `gui.sleep()`) and now and then as it prints. The head moves it, the corner sizes it,
  *In the tab* shows the scratchpad under the code.
- **Use** (a column of the list): *File* is the scratchpad a file goes into when the script [runs on files](#g-run-on-files),
  *Result* one whose bytes are the result. A scratchpad with a use is seen by the program's code too, so the program's
  own unpacker reads the file there and writes its result there.

## <a id="g-run-js"></a>JavaScript scripts

### How a run works

The code is the body of a function, run once, in strict mode, in the scripts' worker. It has **one memory**, `mem`: a
`Uint8Array` of 64 KB with the program's files where they load and the script's scratchpads at their addresses (a
scratchpad is a stretch of `mem`, so the program's code sees it). `files` lists the program's files in memory
(`{ start, end }`, `end` the address after the last byte). What the run changes in the program's bytes becomes the
script's patches, as an assembler script's changes do; it starts from the program without what this script changed
before.

Before a JavaScript script runs only its scratchpads are checked; a syntax error is said by the run. An error the code
throws ends the run (*Stopped with an error on line 2: …*, with a link to the line under **Last run**), and what it
changed until then is still its result. Throw one yourself when a setting is wrong:

```js
const length = 16;   // how many bytes
if (length > 256) throw new Error("length is at most 256");
```

A loop that never ends is stopped with **Stop** (the worker is ended). The 6510 code a run calls has limits:
[Limits](scripting-api.md#api-limits).

What a JavaScript script does not have: the Debug button (use `print`, or the [`debug` API](scripting-api.md#api-g-debug)),
Init's registers and flags (`cpu.call` takes them), *Runs in* and *Stop at*, and the light bulb for scratchpads.

### The program's memory and its code

```js
const d = addr("data");                         // a name's address: a label, a variable, a scratchpad
for (let i = 0; i < 16; i++) mem[d + i] ^= 0x5a; // decrypt 16 bytes in place
const r = cpu.call("decrypt");                  // the program's own routine (it encrypts them again)
print("A=" + hex(r.a, 2), "X=" + hex(r.x, 2), "carry " + r.c);
print("the word at data: " + hex(word(d)));
```

- `addr("name")` takes a label, a variable, a hardware name or a scratchpad (`pad1`, `pad1_end`, `pad1_load`); a name
  the program does not have is an error. A number is an address as it is.
- `cpu.call(where, { a, x, y, c })` runs the program's code from an address or a name until it returns (an RTS, or a
  BRK) and gives the registers and flags it left: `{ a, x, y, p, c, z, n, brk }`. It throws when the code jams or does
  not return within `cpu.limit` instructions (50 million: set it lower for code that may not return). The KERNAL's
  printing routines print on the script's C64 screen, as for an assembler script.
- `word(a)` and `setWord(a, v)` read and write 16 bits, low byte first. `pad("pad1")` is a scratchpad's bytes.
- `print(...)` writes a line under **Last run** (a run that printed shows the tab); `hex(v, digits)` writes `$1a2b`.
- `save("name.prg", bytes, load)` makes a file of the run: listed under **Last run** → *Files it made*, with
  *To the project…* and *Save…*. Nothing is written anywhere until you pick one.
- `screen` is the [C64 screen](#g-c64-screen): `screen.print("HELLO")`, `screen.at(col, row)`, `screen.color = "yellow"`,
  `screen.poke(col, row, code)`; `mem[0x0400]` is its first cell, as on the C64.

```js
screen.clear();
screen.color = "yellow";
screen.print("HELLO FROM JAVASCRIPT");
const t = addr("my_table");
screen.at(0, 2);
screen.print("MY_TABLE: " + [...mem.subarray(t, t + 4)].map(b => hex(b, 2)).join(" "));
```

### Saying what the bytes are

`mark(start, end, "type")`, `name(address, "label")`, `note(address, "text")` and `junk(start, end)` do what the
[directives](#g-directives) do, when the run ends. The [`blocks` API](scripting-api.md#api-g-blocks) goes further:
read the program's blocks (`blocks.all`, `blocks.at(a)`, a block's `bytes`, `label`, `type`), mark them with their
settings (`blocks.mark(start, end, "bytes", { row: 40, fmt: "dec" })`), split them, give them comments, and define
**structs**: records of fields the listing writes a line a field.

```js
const enemy = blocks.struct("enemy", ["x: byte", "y: byte", "hp: byte dec", "kind: byte"]);
enemy.markRecords("my_table", 1, { label: "enemies" });   // one record of 4 bytes from my_table
print(JSON.stringify(enemy.read(addr("my_table"))));
```

### <a id="g-api-overview"></a>Everything else a script is given

Each is in the [API reference](scripting-api.md) with all its members; the editor suggests them as you type.

| Name | What it is for |
|---|---|
| [`disk`](scripting-api.md#api-g-disk) | the mounted disk, read: its directory, a file's bytes, a sector |
| [`disks`](scripting-api.md#api-g-disks) | D64 and D81 images made and changed: add, remove and rename files, sectors, the BAM; saved, or mounted |
| [`tapes`](scripting-api.md#api-g-tapes) | TAP and T64 images made and changed: files in the KERNAL's format, pulses, pauses; saved, or put in the datasette |
| [`cartridges`](scripting-api.md#api-g-cartridges) | .crt images: the 84 standard structures as templates, a program as a Magic Desk cartridge, chips and banks; saved, or started in VICE |
| [`blocks`](scripting-api.md#api-g-blocks) | the program's blocks: read, marked, split, commented; structs and block types of your own |
| [`sid`](scripting-api.md#api-g-sid) | the program's music: each tune as a .sid file or a player PRG, a player run frame by frame, the notes it plays; played in Mimir's own SID player, VICE or DeepSID |
| [`library`](scripting-api.md#api-g-library) | the library of SIDs, sprites, charsets and bitmaps: found, put into memory, made files; added to |
| [`loader`](scripting-api.md#api-g-loader) | the loader of the mounted disk or tape, as its loader tab shows it: its groups and files, unpacked; a file loaded into `mem` |
| [`sindri`](scripting-api.md#api-g-sindri) | Sindri: the unpacker on a file, a whole C64 to run, type into and read the screen of, the disassembler, BASIC lines |
| [`brokkr`](scripting-api.md#api-g-brokkr) | Brokkr: a program packed to a file that unpacks itself, streams crunched and decrunched |
| [`debug`](scripting-api.md#api-g-debug) | a debugger over the script's memory (`debug.start`) or in a whole C64 of the script's own (`debug.c64`): step, over, out, loop, breakpoints with conditions, watches, stops on access, the stack and the calls, the trace, the profile, what ran, the raster, the screen, keys and joystick; the app's own debugger (the re-assembler's, the Assembler's) read as it stands and told what to do (`debug.live`), its breakpoints, stops and watches set, its Debug started |
| [`pictures`](scripting-api.md#api-g-pictures) | pictures of the C64's screen, as the camera of the C64 screen takes them: saved as PNG, Koala, Art Studio, Advanced Art Studio, Doodle, the bitmap's bytes, a PRG or Kick Assembler source; made a bitmap, compared, cut, a paint program's file read: [Pictures of the C64's screen](#g-pictures) |
| [`block`](scripting-api.md#api-g-block) | what a [script block](#g-script-blocks) of an Assembler project's source gives the script and takes from it: the inputs it declares with `@in`, the outputs it gives with `block.output` |
| [`assembler`](scripting-api.md#api-g-assembler) | the Assembler project's files read and changed, its program checked (names, lines, cycles, exports, releases), a source of the script's own assembled |
| [`build`](scripting-api.md#api-g-build) | the last build, and a verify, a Build & Run or a start of a PRG of the script's own asked for |
| [`exporter`](scripting-api.md#api-g-exporter) | the export's files read and changed, and the export asked for |
| [`scripts`](scripting-api.md#api-g-scripts) | the project's scripts, the library's and the templates; another script used as a library, added, changed or run |
| [`gui`](scripting-api.md#api-g-gui) | windows of the script's own in Mimir, with buttons, fields, lists, tables, a hex view and a canvas; dialogs the script waits for; timers; pictures of sprites, characters and bitmaps; Mimir's own window read and steered: [Windows of the script's own](#g-gui) |
| [`snapshot`](scripting-api.md#api-g-snapshot) | the VICE snapshot the project was opened from: the CPU, the VIC-II, the CIAs, the SID and the disk drive, read and changed |

Some of them are filled in for a run only when its code names them (they cost time to make): the files of `loader`,
`exporter`, `build`, the tunes of `sid`, `library`, the blocks of `blocks`, `snapshot` and the lists of `scripts`; and
Sindri's ROMs are fetched only for a script whose code says `sindri`. It is enough that the word is somewhere in the
code (a comment counts too).

### <a id="g-requests"></a>What a run asks for

Some things a script cannot do in the middle of a run: write the export, build, start VICE, play music, add to the
library, change the Assembler's files, run another script. For them the API **asks**, and Mimir does what was asked
when the run **has ended well** (to its end, or at its *Stop at*), never when it ended with an error:

| Asked with | Done when the run has ended |
|---|---|
| `mark`, `name`, `note`, `junk`, `blocks.mark` and the rest of `blocks` | in the same step to undo as the bytes the run changed |
| `assembler.write`, `insert`, `replaceLines`, `remove`, `rename`, `setMain`, `setLang`, `patch`, `build()`, `run()`, `show()` | the Assembler takes the changes, each file a step to undo, then builds, runs or shows a line when asked |
| `debug.setBreakpoints(…)`, `addBreakpoint`, `setCondition`, `addAccessStop`, `addWatch`, `setStopWritten`, `debug.open()`, and `debug.live`'s `step()`, `over()`, `continue()`, `runTo()` … | the project's own debugger (the re-assembler's, or the Assembler's in an Assembler project) gets the breakpoints, the stops and the watches as one step to undo, starts, and then does what it was told, in order |
| `exporter.write()` | the export is verified and written, with the script's files laid over it |
| `build.verify()`, `build.run()`, `build.start(prg)` | after the export, in order; one that fails ends the rest |
| `library.add(…)` | after the builds (bytes the library has already are skipped) |
| `sid.play(…)` | after that, in Mimir's own SID player, VICE or DeepSID |
| a disk image's `mount()`, a tape's `insert()`, a cartridge's `run()`, `snapshot.write()` | when the run has ended: mounted, put in the datasette, started in VICE, kept by the project |
| `scripts.add`, `scripts.edit` | in the run's step to undo |
| `scripts.run(…)` | last of all, one after another (a chain of eight at most) |

In **safe mode** nothing of this is done: **Last run** lists what the run *would* do (*Would export*, *Would build and
start*, *Would play*, …). The export, the build, the music, the library and the scripts are given only to a run of the
script itself, not to [Run on files](#g-run-on-files), [Run with values](#g-settings) or the
[hooks](#g-starts).

### <a id="g-script-libraries"></a>Scripts as libraries

A JavaScript script that ends with `return { … }` is a library of functions. Another script runs it with
`scripts.call("name", { setting: value })` (or `scripts.use("name")`), in the same run: the same `mem`, the same
`print` and the rest, and gets back what it returns. Settings given are set in the called script's lines first. An
error in the called script is said with its name and line. Scripts call scripts eight deep at most; an assembler
script cannot be called (`scripts.run` runs it after). A JavaScript script calls JavaScript scripts; a Python script
calls both ([Scripts as libraries, in Python](#g-python-libraries)).

```js
// helpers: a library of functions for other scripts (save it as "helpers")
const fill = (from, to, value) => { for (let a = from; a < to; a++) mem[a] = value; };
const sum = (from, to) => { let s = 0; for (let a = from; a < to; a++) s = (s + mem[a]) & 0xffff; return s; };
return { fill, sum };
```

```js norun
const { sum } = scripts.call("helpers");
const d = addr("data");
print("checksum " + hex(sum(d, d + 16)));
```

The template *List the scripts and use one as a library* (`script_tools`) makes such a script when the project has
none.

## <a id="g-python"></a>Python scripts

A Python script is given **everything a JavaScript script is given, under the same names**: `mem`, `addr`, `pad`,
`cpu`, `files`, `screen`, `mark`, `name`, `note`, `junk`, `save`, and `disk`, `disks`, `tapes`, `cartridges`,
`blocks`, `sid`, `library`, `loader`, `sindri`, `brokkr`, `debug`, `assembler`, `build`, `exporter`, `scripts` and
`snapshot` ([the table above](#g-api-overview)). The [API reference](scripting-api.md) is its reference too: a member
written there as `disks.create("d64", { name, id })` is `disks.create("d64", name="GAME", id="01")` in Python. What a
run changes, what it asks for, safe mode, the settings, the runs on files and the library work as they do for
JavaScript. This chapter says what is different.

### How a run works

Python is **CPython 3.15**, built for WebAssembly (Pyodide) and part of Mimir: nothing is installed, and a Python on
the computer is not used. It runs in a worker of its own and is loaded when a Python script is first shown or run
(about a second); **Stop** ends the worker, and Python is loaded again for the next run.

The code is a module, run once from top to bottom, with the names above there from the start. They are also the
module `mimir`, for those who like to say where a name comes from (`import mimir`, `from mimir import mem, addr`).
Python's **standard library** is there (`struct`, `re`, `itertools`, `collections`, `dataclasses`, `zlib`, `hashlib`,
`json`, …). What is not: packages from PyPI (no `pip`, no `numpy`), the network, threads, `asyncio.run`, and the
computer's files: `open` reaches a file system of Python's own, in memory, that is gone when Mimir closes (make a
file with `save`). `input()` has nobody to ask and raises `EOFError`.

Before a Python script runs only its scratchpads are checked; a syntax error is said by the run, with its line. An
error the code raises ends the run (*Stopped with an error on line 2: NameError: …*, with a link to the line under
**Last run**), and what it changed until then is still its result. Raise one yourself when a setting is wrong:

```py
LENGTH = 16   # how many bytes
if LENGTH > 256:
    raise ValueError("LENGTH is at most 256")
```

`return` at the top of the script ends the run there (Mimir lets a script return, as a JavaScript one does), and so
does `exit()`. A loop that never ends is stopped with **Stop**.

What a Python script does not have is what a JavaScript script does not have: the Debug button (use `print`, or the
[`debug` API](scripting-api.md#api-g-debug)), Init's registers and flags (`cpu.call` takes them), *Runs in* and
*Stop at*, and the light bulb for scratchpads.

### The program's memory and its code

```py
d = addr("data")                                   # a name's address: a label, a variable, a scratchpad
plain = bytes(b ^ 0x5a for b in mem[d:d + 16])     # a slice of mem is a copy, as Python's bytes
print(plain.decode("ascii"))
mem[d:d + 16] = plain                              # written back: 16 bytes changed in the program
r = cpu.call("decrypt")                            # the program's own routine (it encrypts them again)
print(f"A=${r.a:02x} X=${r.x:02x} carry {r.c}")
print("the word at data:", mimir.hex(word(d)))
```

- **`mem[a]`** is a number, and `mem[a] = v` writes one; a value is taken `& 0xff`, as a store on the C64 is
  (`mem[a] = mem[a] * 2` needs no mask). An address outside the 64 KB is an `IndexError`.
- **`mem[a:b]`** is a **copy**, as Python's `bytes`: everything `bytes` has works on it (`decode`, `find`, `hex`,
  `struct.unpack`, `zlib.decompress`), and changing memory does not change it. **`mem[a:b] = data`** writes: `bytes`, a
  `bytearray`, a list of numbers or bytes of Mimir's, as many as the slice has (memory does not change its size).
- `mem` itself has `len`, `in`, `==`, iteration, `find`, `index`, `count`, `hex` and `decode`, and is a buffer
  (`bytes(mem)`, `struct.unpack_from("<H", mem, a)`). JavaScript's own methods are there too:
  `mem.subarray(a, b)` is a **view** (writing in it writes in `mem`), `mem.fill(0, a, b)`, `mem.set(data, a)`.
  A scratchpad (`pad("pad1")`), a file's bytes (`disk.read("NAME")`) and every other stretch of bytes Mimir gives are
  the same kind of value.
- A loop over a slice is fast; a loop that reads `mem[a]` an address at a time takes about a millisecond for 2,000
  bytes. For a whole block, take the slice first.
- **`cpu.call(where, a=1, x=2, c=True)`**: what JavaScript gives in braces is given by name. A dict is the same
  (`cpu.call("add", {"a": 1})`). It gives the registers and flags: `r.a`, `r.x`, `r.y`, `r.p`, `r.c`, `r.z`, `r.n`,
  `r.brk`.
- **`print`** is Python's own (`sep`, `end`, f-strings), each line a line under **Last run**. **`hex`** is Python's
  own too (`"0x1a2b"`): Mimir's `$1a2b` is **`mimir.hex(value, digits)`**.
- `word(a)` and `set_word(a, v)` (or `setWord`) read and write 16 bits; `save("name.prg", data, load)` makes a file
  of the run, with `bytes` or bytes of Mimir's.

```py
import struct
t = addr("my_table")
lo, hi = struct.unpack("<HH", mem[t:t + 4])        # two words, low byte first
print(mimir.hex(lo), mimir.hex(hi), mem[t:t + 4].hex(" "))
at = mem.find(bytes([0x20, 0xd2, 0xff]))           # the first JSR $FFD2 in memory, or -1
print("CHROUT is called at", mimir.hex(at) if at >= 0 else "no place")
```

### Mimir's values in Python

What Mimir gives is its own values, wrapped so that they read as Python's:

| Mimir gives | In Python |
|---|---|
| bytes (`mem`, a scratchpad, a file) | as above: numbers by index, `bytes` by slice |
| a list (`disk.files`, `blocks.all`, `files`) | indexed, sliced (a slice is a Python `list`), looped over, `len`, `in`, `sorted`; JavaScript's methods too, with a function or a lambda: `disk.files.filter(lambda f: f.type == "PRG")` |
| a thing (`disk`, `cpu`, a file, a block, what `cpu.call` gives) | its members after a dot (`f.name`) or as a key (`f["name"]`); `dir(f)` lists them and a loop over it gives their names; `print(f)` and `str(f)` write what it says of itself (a session where it is, a cartridge what it is), `repr(f)` all of it |
| a function | called as Python's: what JavaScript gives in a last `{ … }` is given by name (`blocks.mark(a, b, "bytes", row=40, fmt="dec")`) or as a dict |
| `null`, `undefined` | `None`; a `None` you give is a value left out (`screen.show(at, None)`) |
| `true`, `false` | `True`, `False` |
| a number | an `int` when it is whole, else a `float` |

- **Names** are JavaScript's (`setWord`, `breakAt`, `markRecords`) or written Python's way (`set_word`, `break_at`,
  `mark_records`): both find the member. A member that is a word of Python's takes a `_` after it:
  `debug.live.continue_()`, `packed.from_`.
- **A member a thing does not have** is an `AttributeError` that lists what it has (JavaScript gives `undefined`).
  For a member that is only sometimes there (a library item's `tune`, a stop's `address`), ask first:
  `hasattr(item, "tune")` or `"tune" in item`.
- **What you give Mimir**: `bytes`, a `bytearray` and a `memoryview` go in as bytes, a list or a tuple as a list, a
  dict as a thing, a function or a lambda as a function (it is called with no more values than it takes).
- **`py(value)`** makes a value of Mimir's plain Python, all the way down: `bytes`, `list` and `dict` (a copy). Use
  it for `json.dumps`, for `==` with a dict, or to keep a value as it is now.
- **Errors** of Mimir's are Python's: `NameError` for a name the program does not have (`addr("nowhere")`),
  `ValueError` for a value out of range, `TypeError` for a value of the wrong kind, `RuntimeError` for the rest (the
  code called did not return, the disk has no such file). `try` … `except` catches them:

```py
try:
    start = addr("level_data")
except NameError:
    start = addr("data")            # this program calls it data
print("the data is at", mimir.hex(start))
```

```py
enemy = blocks.struct("enemy", ["x: byte", "y: byte", "hp: byte dec", "kind: byte"])
enemy.mark_records("my_table", 1, label="enemies")   # one record of 4 bytes from my_table
print(py(enemy.read(addr("my_table"))))              # {'x': 1, 'y': 2, 'hp': 3, 'kind': 4}
```

### Settings

A Python script's settings are the lines at the left edge that give a **name in capitals** one value, with a comment
that says what it is ([Settings](#g-settings)):

```py pads=result:1024
# ---- settings: change these ----
SOURCE = "data"     # where the bytes are: a number, or a name in quotes
LENGTH = 16         # how many bytes
KEY = 0x5a          # the key byte
DEST = "result"     # where they go: "result", a name of the program, or the same as SOURCE

start, to = addr(SOURCE), addr(DEST)
mem[to:to + LENGTH] = bytes(b ^ KEY for b in mem[start:start + LENGTH])
if to != addr("result"):
    mark(to, to + LENGTH, "text")
print(mimir.hex(start), "EOR", mimir.hex(KEY, 2), "->", mimir.hex(to))
```

A name in small letters (`start = 0x0840`) is the code's own and no setting. The **Settings** tab and *Run with
values…* work as for the other languages (the table's first line has the names as the code has them: `SOURCE, KEY`).

### <a id="g-python-libraries"></a>Scripts as libraries, in Python

A Python script that ends with `return` at its top is a library: another Python script runs it with
`scripts.call("name")` (or `scripts.use("name")`) and gets what it returned, in the same run, with the same `mem`
and `print`. Settings are given by name, and set in the called script's lines first: `scripts.call("crc", POLY=0x1021)`.

```py
# helpers_py: a library of functions for other scripts (save it as "helpers_py")
def fill(start, end, value):
    mem[start:end] = bytes([value]) * (end - start)

def total(start, end):
    return sum(mem[start:end]) & 0xffff

return {"fill": fill, "total": total}
```

```py norun
lib = scripts.call("helpers_py")
d = addr("data")
print("checksum", mimir.hex(lib["total"](d, d + 16)))
```

What a Python library returns is what it is in Python (here a dict, so `lib["total"]`). A Python script can call a
**JavaScript** script as well: what that returns is a thing of Mimir's (`lib.sum(d, d + 16)`), and it can be handed a
Python function. A JavaScript script calls only JavaScript scripts. `scripts.add("name", source)` makes a Python
script from a Python script; `code="js"` or `code="asm"` makes another kind.

## <a id="g-gui"></a>Windows of the script's own

A JavaScript or Python script can make **windows** in Mimir with `gui`: a tool of your own, with buttons, fields,
lists, tables, a hex view and a canvas to draw on. The window floats over Mimir's own: it is moved by its head, sized
by its corner and closed with its ×. An assembler script has no windows.

```js norun
const w = gui.window("XOR key", { width: 360 });
const key = w.number("Key", { value: 0x5a, min: 0, max: 255, hex: true });
const view = w.hex("data", 32);                       // the program's bytes, shown anew as the script changes them
w.button("Decrypt", () => {
  const d = addr("data");
  for (let i = 0; i < 32; i++) mem[d + i] ^= key.value;
  w.status = "Decrypted with " + hex(key.value, 2);
});
w.button("Close", () => w.close());
```

### <a id="g-gui-run"></a>How a run with windows goes

A script with windows is **running until its last window is closed**. When the code has come to its end, Mimir goes
on handling what is done in the windows (`gui.run()`, called for you): a click calls the button's function, a typed
value its field's `onChange`, a timer its function. Each is run to its end before the next: nothing in a script runs
at the same time as anything else in it. When the last window is closed the run ends as any run does: what it changed
in `mem` goes into the program, what it marked, named and asked for is done, and **Last run** has what it printed.
**Stop** ends it at once and takes the windows away; nothing of it is then written.

While it runs, no other script does (one runs at a time), and `mem` is the run's own copy of the program's memory:
what you do in Mimir's own window meanwhile is not seen by the script, and the script's changes are not in the
listing until the run has ended. So a window is a tool for one job, opened and closed, not a panel left open.

A script that wants a loop of its own calls `gui.update()` in it: it shows what changed, handles what was done since
and gives `false` when no window is left. `gui.sleep(ms)` waits with the windows alive; `gui.after(ms, fn)` and
`gui.every(ms, fn)` are timers (`cancel()` ends one).

```js norun
const w = gui.window("Working");
const bar = w.progress(0, { text: "0 of 1000" });
let stop = false;
w.button("Cancel", () => { stop = true; });
for (let i = 0; i < 1000 && !stop && gui.update(); i++) {
  // ... a piece of the work ...
  if (i % 10 === 0) { bar.value = i / 1000; bar.text = i + " of 1000"; }
}
w.close();
```

Every run in Mimir's window can show windows: [Run on files](#g-run-on-files) and a script that runs
[by itself](#g-starts) too (a window for each file is seldom what one wants: ask `gui.confirm` once instead, or
print). `gui.available` is `false` only where there is nobody to show a window, and there `gui.window` and the
dialogs throw.

### <a id="g-gui-widgets"></a>What goes in a window

A window lays what is put in it out **under each other**. `row()` puts things beside each other, `grid(columns)` in
columns, `group("Title")` in a frame, and `tabs()` on pages (`tabs.tab("Title")` makes one). Each of them takes the
same widgets as the window:

| Made with | What it is | Its value, and what it tells |
|---|---|---|
| `label(text)`, `heading(text)` | text | `text`; options `bold`, `dim`, `mono`, `color`, `wrap` |
| `text(text, { lines })` | text of several lines, in a box that scrolls | `text`, `append(…)`, `clear()` |
| `button(text, fn)`, `link(text, fn)` | something to press | `onClick` (the function); options `primary`, `danger` |
| `checkbox(text)` | a box to tick | `value` true or false; `onChange` |
| `input(label)`, `textarea(label)` | text to type | `value`; `onChange`, `onEnter` |
| `number(label, { min, max, hex })` | a number to type: `$5a`, `0x5a`, `%1010` or decimal (with `hex`, digits alone are hex) | `value`; `error` when what is typed is none |
| `address(label)` | an address to type: hex, or a name of the program's | `value` (the address, or null); `error` |
| `slider(label, { min, max })` | a number set by dragging | `value`; `onChange` |
| `select(label, options)`, `radio(label, options)` | one of several | `value`, `index`, `text`; `onChange` |
| `list(items)` | rows to choose among | `selected`, `value` (the item); `onChange`, `onOpen` (double click, Enter) |
| `table(columns, rows)` | rows in columns, sorted by a click on a title with `sortable` | `selected`, `value` (the row); `onSelect`, `onOpen` |
| `tree(nodes)` | nodes in nodes (`{ text, open, children }`) | `value` (the node); `onSelect`, `onOpen` |
| `hex(start, length)` | bytes as hex and text: the program's memory, or bytes of your own | `selected` (an address); `onSelect`; `show(start, length)` |
| `canvas(width, height, { scale })` | a picture the script draws | `onClick`, `onDown`, `onMove`, `onUp`, `onWheel` |
| `image(picture, { scale })` | a picture (a sprite, characters, a bitmap) | `onClick` |
| `progress(value)` | how far something has come, 0 to 1 | `value` (null: going on), `text` |
| `separator()`, `space(size)` | a line, empty room | |

What is in the first row of a call is what must be said; the rest are options in a last `{ }`, and every option is a
member that can be set later (`button.enabled = false`, `label.text = "Done"`, `list.items = found`). All widgets
have `enabled`, `visible`, `tooltip`, `width`, `height`, `grow` (takes the room left over) and `remove()`. The option
`id` names a widget: `w.find("key")` gives it, `w.values()` gives every named widget's value as `{ key: 90, … }`, and
`w.set({ key: 1 })` sets them.

A function a widget calls is given **what changed first, the widget last**: `onChange(value, widget)`, a list's
`onChange(item, index)`, a table's `onSelect(row, index)`, a button's `onClick(button)`. An error in one ends the run
as an error anywhere does, with its line.

A window has a **menu** (`w.menu("File").item("Save", fn, { key: "Ctrl+S" })`: the key works while the window has
the keys), a **status line** (`w.status`), and tells of `onClose` (give `false` to keep it open), `onKey`,
`onResize` and `onMove`. `modal: true` keeps what is behind it from being used.

### <a id="g-gui-dialogs"></a>Dialogs

A dialog **waits**: the script's next line runs when it has been answered.

```js norun
gui.alert("Done: 3 files written");
if (!gui.confirm("Overwrite the table?", { yes: "Overwrite" })) return;
const name = gui.prompt("Name of the routine", "irq_music");             // null when it was cancelled
const how = gui.choose("How is it packed?", ["RLE", "Exomizer", "LZ"]);  // the item, or null
const f = gui.form("Decrypt", {
  from: { label: "From", value: 0x0801, hex: true },
  length: 256,
  key: { label: "Key byte", value: 0x5a, hex: true, min: 0, max: 255 },
  inPlace: true,
  method: ["EOR", "ADD", "SUB"],
});
if (f) print(hex(f.from), f.length, hex(f.key, 2), f.inPlace, f.method);
const file = gui.openFile({ filters: [{ name: "Binary", extensions: ["bin", "prg"] }] });   // { name, bytes }, or null
if (file) gui.saveFile("copy-" + file.name, file.bytes);
const chosen = gui.menu(["Cut", "Copy", "-", "Paste"]);                   // a menu at the pointer: 0, 1, 3, or null
```

`gui.form` makes a field of each value by what it is: a text, a number, true or false (a box), a list (a choice), or
`{ label, value, … }` to say more. `gui.toast(text, kind)` is a message in the corner that waits for nothing, and
`gui.progress(0.4, "Reading…")` shows how far the script has come at the bottom of Mimir's window, with **Stop**
(`gui.progress()` takes it away). Dialogs, toasts and the progress need no window of the script's.

### <a id="g-gui-canvas"></a>Drawing, and the C64's graphics

A canvas is `width` × `height` pixels of its own, shown `scale` times enlarged with sharp pixels. It is drawn on with
`clear(color)`, `pixel(x, y, color)`, `line`, `rect`, `fill`, `circle`, `text` and `image`, each giving the canvas so
that they chain. A colour is one of the C64's sixteen (0 to 15, or its name: `"light blue"`) or any other as
`"#rrggbb"`. What is told of the pointer is in the canvas' own pixels: `{ x, y, button, buttons, shift, ctrl, alt }`.

`gui.sprite(bytes)`, `gui.chars(bytes)` and `gui.bitmap(bytes)` make **pictures** of the C64's graphics as the VIC-II
draws them (hires or `multicolor`, with the colours you give); the bytes are bytes of your own, or an address or a
name in the program. A picture goes on a canvas with `canvas.image(x, y, picture)` or in a window as `image(picture)`.

```js norun
const w = gui.window("Sprite 0");
const c = w.canvas(24, 21, { scale: 8, background: "blue", cursor: "crosshair" });
const at = addr("sprites");
const draw = () => c.clear().image(0, 0, gui.sprite(at, { color: "white" }));
c.onClick = e => {                                    // a click turns a pixel on or off, in the program's bytes
  mem[at + e.y * 3 + (e.x >> 3)] ^= 0x80 >> (e.x & 7);
  draw();
};
draw();
```

### <a id="g-gui-app"></a>Mimir's own window

`gui.app` is Mimir's window as it is when the script asks: `tab` (the tab shown; set it, or `show("gfx")`, to show
another), `address` (where the cursor is), `selection` (`{ start, end }`, or null), `theme`, `project` and `file`.
`gui.app.goto(address)` puts the cursor on an address in the listing and `gui.app.select(start, end)` selects bytes
there: a table of what a script found becomes a list to jump from.

```js norun
const places = [0x0810, 0x0900, 0x0940];
const w = gui.window("Places");
w.list(places.map(a => ({ text: hex(a), at: a })), { onOpen: item => gui.app.goto(item.at) });
```

### <a id="g-gui-python"></a>In Python

The same, as Python writes it: options by name, `on_click` for `onClick`, a function for what a widget tells.

```py norun
w = gui.window("XOR key", width=360)
key = w.number("Key", value=0x5a, min=0, max=255, hex=True)
out = w.text("", lines=4, mono=True)

def decrypt(button):
    d = addr("data")
    mem[d:d + 32] = bytes(b ^ key.value for b in mem[d:d + 32])
    out.append(mem[d:d + 32].decode("ascii", "replace"))
    w.status = f"Decrypted with ${key.value:02x}"

w.button("Decrypt", decrypt, primary=True)
w.button("Close", lambda: w.close())
```

The templates *Try XOR keys in a window* (`gui_xor`), *Sprites in a window* (`gui_sprites`) and *Find bytes, with
dialogs* (`gui_find`) are whole tools made this way, in both languages. Every member is in the
[API reference](scripting-api.md#api-g-gui).

## <a id="g-changes"></a>What a run changes

- **The program's bytes.** Each change (bytes at most 8 apart, in one file, are one) becomes a patch of the script,
  named after it (`script`, `script_0939` when there are more), its bytes as `.byte` lines. The listing tags them
  with the script's name and the source has `// ==== changed by the script "script": $0939-$093c, 4 bytes ====`. They
  replace the script's earlier patches. The zero page and the stack never go in.
- **One step to undo.** Everything a run does is one step (*Run script "x"*), what its scratchpads hold too.
- **In the program** lists the changes, each with a switch: one switched off stays out of the program, also when the
  script runs again. *Take out* takes them all out and keeps the script; deleting the script takes them out too. A
  change that cannot be a patch (inside one of your own patches, over the edge of a moved block) is not written, and
  **Last run** says why.
- **Last run** says how the run ended (*Returned (RTS at $c008) after N instructions, M cycles*, *Ran to its end*, an
  error), the registers and the time, whether it wrote over its own code, what it printed, the files it made, what it
  marked up and what it asked for. *Memory it wrote* lists the longest stretches the run wrote, each with
  *To the project…* and *To a scratchpad* (what a loader loaded, what an unpacker unpacked).

### <a id="g-safe-mode"></a>Safe mode

**Safe mode** (the shield in the toolbar, kept with the script and in the library) makes a script's runs write
**nothing** into the program: the listing, the `.asm`, the export and Build & Run stay as they are. The run goes as
always, and what it would write is worked out as Run would write it and listed under **In the program → Would
change**. *Write into the program* runs it once more and writes it (safe mode stays on). The scratchpads still get
what the run left. Use it for a script that explores (a routine called to see what it does) and for a library script
you share: the user decides when it writes.

## <a id="g-settings"></a>Settings and runs with values

The values at the top of a script that a run is about (where the bytes are, how many, the key) are its **settings**:
each a line that gives a name one value, a number, a name or a string, with a comment that says what it is.

| Language | A setting |
|---|---|
| Kick Assembler | `.var key = $77   // the key byte` |
| 64tass | `key = $77   ; the key byte` |
| JavaScript | `const key = 0x77;   // the key byte` (at the left edge: a `let`, or an indented `const`, is the code's own) |
| Python | `KEY = 0x77   # the key byte` (at the left edge, the name in capitals: `key = 0x77` is the code's own) |

A line whose value is worked out (`dest + length`) is no setting. The **Settings** tab shows them as fields: a value
typed there is written on the line in the code (the comment stays), as a step to undo. In JavaScript and Python an
address in a setting is a number or a name in quotes (`"tbl_001"`), which `addr` takes:

```js pads=result:1024
// ---- settings: change these ----
const source = "data";     // where the bytes are: a number, or a name in quotes
const length = 16;         // how many bytes
const key = 0x5a;          // the key byte
const dest = "result";     // where they go: "result", a name of the program, or the same as source

const from = addr(source), to = addr(dest);
for (let i = 0; i < length; i++) mem[to + i] = mem[from + i] ^ key;
if (to !== addr("result")) mark(to, to + length, "text");
print(hex(from) + " EOR " + hex(key, 2) + " -> " + hex(to));
```

**Run with values…** (on the Settings tab) runs the script once for each row of a table: the first line names the
settings, each line after it is a run, the values apart by commas, tabs or semicolons (a table from a spreadsheet can be
pasted). Lines that are empty or start with `#` are skipped:

```text
source, length, key
level1, 512, $5a
level2, 512, $77
# level3 is not encrypted
```

Each run sets the values for itself only and **writes nothing into the program**. What a run gives is its *Result*
scratchpads it wrote, else the other scratchpads it wrote, else the longest stretch of memory it wrote; the files are
named `script_01.prg`, `script_02.prg` … and saved to a folder, added to the project or opened as a new project.

## <a id="g-script-blocks"></a>Scripts for a script block

In an Assembler project a script can make the tables of the program, and code. A **script block** is a block of the source that
calls a script and holds what the script gave: the Assembler's **Insert block → Script** puts one where the caret is.
The script says in comments what it takes and what it gives, each with a type; the block gives the inputs their values
from the assembler code (a number, a constant, a table the source already has) and writes the outputs into the source
as tables with labels, or as [assembler code](#g-script-block-code) under a label.

```js
// @about One period of a sine wave as a table of bytes
// @in  count: word = 256     // how many values the table has
// @in  high:  byte = 255     // the highest value of the wave
// @out sine:  byte[count]    // the table
// @out size:  number         // how many values it has, as a constant

const { count, high } = block.inputs;
const sine = [];
for (let i = 0; i < count; i++) sine.push(Math.floor(high / 2 + high / 2 * Math.sin(i / count * 2 * Math.PI) + 0.5));
block.output("sine", sine);
block.output("size", count);
```

The same in Python, where the lines start with `#`:

```py
# @in  count: word = 256     # how many values the table has
# @in  high:  byte = 255     # the highest value of the wave
# @out sine:  byte[count]    # the table

import math

count, high = block.inputs.count, block.inputs.high
block.output("sine", [math.floor(high / 2 + high / 2 * math.sin(i / count * 2 * math.pi) + 0.5) for i in range(count)])
```

`@in name: type = value` declares an input (the value is what it has when the block gives it none, and when the script
is run by itself in the Scripts tab: `block.run` says which), `@out name: type` an output, `@about` what the script
does. [`block`](scripting-api.md#api-g-block) has the inputs' values (`block.inputs.count`) and takes the outputs
(`block.output("sine", values)`). An output is checked against its type as it is given: a value that does not fit
stops the run at that line. `block.writes("sine")` says whether the block writes an output (gives it a label): a script
that declares the same table in several forms makes only the one that is written (run by itself, every one).
`block.room` is how many bytes the block's lines can be where it is in the program: from where its bytes start (after
the `.align` a block of graphics has) up to the next bytes that stay where they are, else `$ffff`, less the bytes of the
lines after it that move with it. A script can make less when there is not room for more (the screen animations give
one colour RAM for all the frames then). Run by itself, or where nothing is assembled, it is `null` (`None`).

| Type | What it is |
|---|---|
| `byte`, `sbyte`, `word`, `sword`, `bool` | one number: 0 to 255, -128 to 127, 0 to 65535, -32768 to 32767, true or false. `dec` or `bin` after it writes it so in the source (`byte bin`); hex is the usual |
| `number` | a number that is no bytes: an output of it is written as a constant (`.const size = $08`) |
| `text`, `textsc`, `textmix`, `textscmix` | a text in PETSCII or in screen codes (`sc`), with capitals only or with both cases (`mix`). `text[8]` is 8 characters, filled out with spaces; `text zero` ends with a 0, `text length` starts with its length, `text bit7` has bit 7 set in its last character |
| `text of over|cut|after`, `byte of 1|2|4` | a text or a number that is one of a few values: an input of it is shown as [a list of them](#g-script-block-choices), as a `bool` is of true and false |
| `byte[]`, `word[16]`, `byte[count]` | a series: as many as there are, 16, or as many as the input `count` says |
| `word[] lohi` | a series of words as two tables: the low bytes at `name_lo`, the high bytes at `name_hi` |
| `byte[] table` | a series of numbers that is a table: its block is marked `@block table` (the re-assembler's *Table (curve/values)*), not data |
| `byte[] colours` | a series of bytes that are the C64's colours: its block is marked `@block table colours`, and the Assembler's editor draws it as its colours, a row a line. With `size a line` (an output `size: number`) it is marked `colours=<size>` and drawn a row of `size` colours, a frame of an animation, also when its lines break at 64 |
| `byte[] 40 a line` | how many numbers of a series an output writes on a line: 1 to 64, else 8 (colour RAM a row of 40 a line); or a number input's name, as many as it says (`byte[] cols a line`), or an output's that is a number (`byte[] size a line`) |
| `code` | assembler code, an output only: lines of source, bytes, or both. See [Code from a script](#g-script-block-code) below |
| `sprite`, `char`, `bitmap`, `screen` | graphics: a sprite (64 bytes), a char (8), a bitmap (8000), a screen (1000, a byte a cell). `multicolor` or `hires` after one says how it is drawn (`sprite multicolor`); a series of them is `sprite[]`, `sprite[frames]`. Given as bytes or as rows of pixels, written as a block of their kind. See [Graphics from a script](#g-script-block-gfx) below |
| `{ x: byte, at: word, name: textsc[8] }` | a record: fields of different types after each other. `{ … }[]` is a series of records, which is how a table with mixed types is read and written; a field can itself be a record or a series |

<a id="g-script-block-choices"></a>**An input that is one of a few values** is shown as a list, not a field to type
in, wherever the block's inputs are given (the block's dialog, the inspector's Script, Insert block). A `bool` is a
list of `true` and `false` as it is. For a text or a number, name the values after the type with `of`:

```js
// @in  join:  text of over|cut|after = "over"   // how the sprites are joined
// @in  step:  byte of 1|2|4|8 = 2               // how far apart the values are
// @in  wide:  bool = false                      // a list of true and false, with nothing more said
```

The words are letters, digits and `_`; the numbers are whole and decimal, inside what the type can hold (`sbyte of
-1|0|1`). `of` goes on a whole input (or output), not inside a series or a record. The list's first line is the
input's own value (the one after `=`), and **Another value…** gives a field, for a name of the program or
arithmetic. The list is an offer: the type does not refuse another value, so a script that must have one of them
says so itself (`if (!["over", "cut", "after"].includes(join)) error("join is over, cut or after")`). In
`block.inputs` the value is what it always was: a string, a number, true or false.

<a id="g-script-block-category"></a>**Where the script is listed.** The window a script is chosen in (the **Script**
and **Then** buttons of a block's dialog and of the inspector) sorts the scripts into **Sprites**, **Chars**,
**Bitmaps**, **Screens** and **Other**. Nothing has to be said for that: Mimir reads the category from what the
script declares, each time it lists it.

| The script | Its category | What its row says it does |
|---|---|---|
| gives graphics (`@out frames: sprite[]`, `char[]`, `bitmap`, `screen[]`) | those graphics: the first such output | *draws* them, or *changes* them when it also takes graphics of that kind in (an input named `before` does not count) |
| only takes graphics in (`@in font: char[]`, `@out widths: byte[]`) | the graphics it takes | *reads* them |
| has a name with such a word (`sprite_path`, `font_widths`, `screen_colours`) | that word's | what it gives |
| anything else | Other | what it gives: *table*, *colours*, *records*, *text*, *code*, *numbers* |

In a category the scripts that draw come first, then those that change, then those that read, each by name. To put
a script somewhere else, say so in it:

```js
// @category sprite     // sprite, char, bitmap, screen or other
// @out xs: byte[]      // a table, listed under Sprites all the same
```

The window says, for the script picked, where it is sorted and why (*Sprites · table: its line @category sprite says
so*), and a word after `@category` that is no category is said there too.

In the source the block is comments around the lines Mimir writes (`;` starts them in 64tass):

```text
// @script sine_table
// @in  count = STEPS
// @in  high  = 100
// @out sine  = sin_tab
// @generated 1a2b3c4d 5e6f7a8b - Mimir wrote the lines down to @endscript …
// @block data
sin_tab:
        .byte $32, $55, $64, $55, $32, $0f, $00, $0f
// @end
// @endscript
```

What an `@in` line gives an input:

- a number, a name of the program or **arithmetic** with them: `8`, `$20`, `STEPS`, `STEPS * 2`, `255+23*2-(3+4)`,
  `<table`. The line under the field says what it comes to (`= 294 ($0126)`). See the table below;
- for a series, a record or a text, **a table of the source by its label**: `ramp` reads the bytes at `ramp` to the
  table's end (the next label, the end of its `@block`, the first instruction), `ramp[16]` 16 values from it, `ramp+4`
  from its fifth byte. A series that is `lohi` is read from `name_lo` and `name_hi`. The dialog lists the tables;
- values written out: `[1, 2, $ff]`, `{ x: 1, y: 2 }`, `[{ x: 1, name: "BAT" }, …]`, `"HELLO"`. Each number in
  them can be arithmetic too: `[STEPS*2, 1 << 4, max(1, LEN/4)]`.

The arithmetic of a number, from what binds most (the same in an `@in` line of the source, in the dialog's field and
in a declaration's own value):

| Written | What it is |
|---|---|
| `127`, `$7f`, `0x7f`, `%1010`, `1.5`, `true`, `false` | a number: decimal, hex, binary, with a fraction; 1 and 0 |
| `STEPS`, `table`, `PI` | a constant or a label of the program (its address); π when the program has no `PI` |
| `( … )` | brackets |
| `abs( )`, `floor( )`, `ceil( )`, `round( )`, `int( )`, `sqrt( )`, `sin( )`, `cos( )`, `min( , )`, `max( , )`, `pow( , )`, `mod( , )`, `lo( )`, `hi( )` | functions: `int` cuts the fraction off, `lo` and `hi` are the low and the high byte |
| `**` | to the power of: `2**8` is 256, `-2**2` is -4 |
| `-`, `+`, `~` before a value | minus, plus, every bit turned |
| `*`, `/`, `%` | times, divided by, the remainder. A division keeps its fraction: `7/2` is 3.5 |
| `+`, `-` | plus, minus |
| `<<`, `>>` | the bits moved left or right |
| `&`, then `^`, then `\|` | and, exclusive or, or of the bits |
| `<` or `>` first | the low or the high byte of all that follows, as the assemblers read `#<table` |

What the arithmetic comes to is checked against the input's type as any value: a `byte` does not take 294, and a
fraction is refused where a whole number is wanted (`floor(7/2)`, `round(7/2)` or `int(7/2)` makes it one). A table's
label takes a `+` or a `-` after it and nothing else: `ramp + 2*8`, `ramp[STEPS/2]`.

The lines from `@generated` to `@endscript` are the script's: **Run again** over the block's first line runs the
script with the inputs as the source has them now and writes them anew, **Edit…** shows the block's dialog. The line
over the block also says how it stands: as its script and inputs make it, not run yet, or that its script or an input
has changed since it was run (a build then says so too, and takes the tables as they are).

All the blocks of the sources are listed at the foot of the Assembler's file list, over *Macros and code*, in
**Scripts in the code**: folded, a line with how many there are and how many are not as their scripts make them;
opened, a row a block with how it stands, its script and its labels. A click on a row goes to the block in its source,
its ▶ runs the script as Run again does, and its right-click has *Edit…* and the script itself.

A block cannot do harm to the source:

- a run changes the block's own lines and nothing else. What else the script asks for (files, a build, changes to the
  project) is left undone and said;
- every input is checked against its type before the script runs, every output when it is given; when one is wrong or
  missing, nothing is written;
- a table is read to its end and not past it, and never from the lines the block writes itself;
- an output's label must be one the sources do not have: the block writes the label itself, with the table under it
  (a label written by hand for the table to land on is in its way: take it away, or give the output another name);
- the block goes above the caret's line, and its dialog says what that line is inside. Inside a part that has a name
  (Kick Assembler's `main: { }`, 64tass's `tab .block`) the block is written and its names are that part's
  (`main.sine`); inside a macro, an `.if` that is false or a `{ }` without a name its names would not be names of the
  program, and nothing is written: the dialog says which line starts that part and below which line the caret goes;
- before the lines go in, the sources are assembled with them: they must assemble, and each label must hold exactly
  the bytes the script gave;
- lines of the block that were changed by hand are not written over until you say so in its dialog;
- a script that runs for more than 30 seconds is stopped; the code cannot change while it is debugged.

The templates *Sine table, for a script block*, *Waveforms, for a script block*, *Colour tables, for a script block*,
*Records sorted, for a script block* and *Code written out, for a script block* (JavaScript and Python) are scripts to
start from; the second makes a wave of 24 shapes (sine, triangle, saw, square, half sines, harmonics, noise, easing
curves …) with its waves, phase, duty, envelope, steps, noise and rounding, as bytes, words or low/high tables (*Insert
block* → *Table* → *A curve* puts in a block that calls it, and puts the script in the project the first time), the
third makes a table of C64 colours and animates it as frames (cycle, ping-pong, fades, a flash, a pulse, grow, sparkle,
shine: *Insert block* → *Table* → *Colours* puts in a block that calls it, chosen by sight, and *Edit…* on the block
shows the colours by sight again), the fourth reads a table of records with numbers and a text each, and gives records,
texts and low/high tables, and the last gives code. How many numbers an output writes a line can be an output that is a
number: colortable's `frames: byte[] table size a line` writes a frame a line by its `size`.

### <a id="g-script-block-code"></a>Code from a script

An output of the type `code` is assembler code the block writes under the output's label. The script gives it from
text, from bytes, or from both:

```js
// @in  src:   word = $0400    // where the bytes are read
// @in  dst:   word = $0428    // where they are written
// @in  count: byte = 4        // how many bytes
// @out copy:  code            // the code: jsr to its label

const { src, dst, count } = block.inputs;
const lines = [];
for (let i = 0; i < count; i++) lines.push("lda " + hex(src + i), "sta " + hex(dst + i));
block.output("copy", [...lines, [0x60]]);    // lines of source, and the byte of rts
```

| The script gives | The block writes |
|---|---|
| a text | its lines, as lines of source: `"lda #0\nsta $d020"` |
| a list of texts | each one a line (or several, where it has line ends) |
| a list of numbers, or bytes (`Uint8Array`, `bytes`) | the instructions those bytes are: `[0xa9, 0x00, 0x60]` is `lda #$00` and `rts` |
| a list of both | lines and bytes in the order given; a list of numbers inside the list is bytes too |

The lines of source go in as the script wrote them, laid out by the rules of **Format assist** (the columns of labels,
code and comments) as far as that makes the same program; they can have labels, comments, directives, macros called
and names of the program. They are written for the source's assembler: `block.assembler` is `"kickass"` or
`"64tass"` (a comment starts with `//` in the one and `;` in the other, a label ends with a colon in the one and
not in the other).

Bytes are written as the 6510's documented instructions. A branch that goes to an instruction among the same bytes
gets a label (`copy_1`, `copy_2`: names the sources do not have), another branch goes by its distance (`bne *-2`).
What an assembler would not write back as the same bytes stays bytes, with a comment that says why: an undocumented
instruction, an address below `$100` written as two bytes, an instruction the bytes end in the middle of. Bytes that
are data are better given as an output of their own (`byte[]`).

On top of what keeps every block from doing harm, for code:

- a line cannot move the code or change how the lines after the block are assembled, or bring in or write files:
  `*=`, `.pc`, `.segment`, `.encoding`, `.cpu`, `.file`, `.disk`, `#import` and the other lines for the
  preprocessor, `.import source` (in 64tass `.enc`, `.cpu`, `.include`, `.binclude`, `.end`, `.comment` and
  the like) are refused, as are a `/* */` comment and a mark of the blocks (`@script`, `@block`, `@end` …);
- what the code opens it closes: every `{` has its `}` (in 64tass every `.proc`, `.if`, `.macro`, `.for` its
  end), so that the code cannot take in the lines after the block;
- a name the code defines must be one the sources do not have;
- the sources are assembled with the code in them: they must assemble, the bytes the script gave must be exactly
  where their lines are, and every name the sources had must still be there. The dialog says how many bytes the code
  is in the program.

### <a id="g-script-block-gfx"></a>Graphics from a script

A block of graphics in an Assembler project (sprites, a charset, a bitmap or a screen, marked `@block sprite` …) can
have its graphics made by a script: an animation's frames, a font, a pattern. The inspector's **Script** under the
block's Type picks the script (see the Assembler part of the user manual); the script says what it makes with an
output of a graphics type:

```js
// @about A ball that grows, a frame of an animation a sprite
// @in  frames:  byte = 8              // how many sprites: the frames of the animation
// @out sprites: sprite[frames]        // the sprites, under the block's label
// @out count:   number                // how many there are, as a constant

const { frames } = block.inputs;
const sprites = [];
for (let f = 0; f < frames; f++) {
  const r = 2 + f * 8 / frames, rows = [];
  for (let y = 0; y < 21; y++) {
    let row = "";
    for (let x = 0; x < 24; x++) row += Math.hypot(x - 11.5, y - 10) <= r ? "#" : ".";
    rows.push(row);
  }
  sprites.push(rows);
}
block.output("sprites", sprites);
block.output("count", frames);
```

The block writes the output where the block's graphics were, under the block's label, as *Insert block* writes
sprites (`.align $40`, the `@block sprite` mark, a comment and 21 rows of 3 bytes in binary a sprite and its 64th
byte); a charset is written a char a line in hex, a bitmap and a screen as rows of bytes. The script makes as many as
it likes, and the block's lines grow or shrink with what it makes each time it runs. Its other outputs get the
block's label with their name after it: `ship_count`.

| The script gives | It is |
|---|---|
| a list of numbers, or bytes (`Uint8Array`, `bytes`) | the graphics' bytes: 64 for a sprite (63 is taken, the 64th then 0), 8 for a char, 8000 for a bitmap, 1000 for a screen |
| a list of texts, one a row | the rows of pixels: `.`, a space, `0`, `-` and `_` are no pixel; hires, any other character but `2` and `3` is a pixel; multicolour, `1`, `2` and `3` are the three colours. 24 wide for a sprite, 8 for a char, 320 for a bitmap; half as wide multicolour |
| a list of lists of numbers, one a row | the same rows as numbers: 0 and 1 (hires), 0 to 3 (multicolour) |
| one text with a row a line | the same rows |
| a list of 25 rows of 40 numbers | a screen, a byte a cell |
| for a series: a list of them, or all their bytes after each other | as many as there are, or the bytes cut a sprite (char …) at a time |

A row as wide as the graphics is hires and one half as wide multicolour, and the type says which it must be: a row of
12 pixels for a `sprite multicolor`. A bitmap's rows are put in its cells as the VIC reads them (8 bytes a cell, a
cell a column). An input can be graphics too; its value is read from a table of the source by its label (`ship`),
and the script gets its bytes (a series: a list of them, a list of bytes each).

The eleven *Sprite animation* templates, in JavaScript and in Python, are scripts of this kind to read and start from.
One of them, *sprite inverted* (`anim_invert`), is the shortest: it takes sprites in and gives each one back
with every byte EORed with a byte of its `mask`, a `word` whose first (high) byte is for the rows 0, 2, 4 … and
whose second is for the rows 1, 3, 5 … (`$ffff` turns every pixel, `$aa55` gives a checkerboard). *Sprite masked* (`anim_mask`) takes two inputs of
sprites, `source` and `mask`, and puts them together byte by byte as its `op: text of and|or|xor` says. The first
input of sprites is the one that gets the block's own sprite, or what the script before made.
Five draw their frames: a star, a ball, an explosion, a cube and a walking figure. Four move a sprite given in their
`source: sprite[] = []` input: turned round, zoomed, flipped over and dissolving. Each pixel of a frame is taken from
where it was in that sprite. The Inspector gives such a script the sprite drawn in the block, kept as `ship_base`.
The nine *Char animation* templates make frames for a charset block in the same way, each frame a tile of `cols` ×
`rows` chars, and three of them move the chars of their `source: char[] = []`. A tenth, *chars inverted*
(`chars_invert`), gives each char of its source back with every byte EORed with its row's byte of its `mask`, and passes the
colours of its `colorram` input on as they are. Their `colorram: byte[] cols a line`
is a colour for each char of a frame's tile (one tile for all with `perframe` false); the three that move chars move
the colours of their `colorram` input with them. The five *Bitmap animation* templates
make one multicolour bitmap and a `cycle: byte[]` table of the colours it cycles through: a bitmap is too large for a
frame each. A sixth, *bitmap inverted* (`bitmap_invert`), takes a bitmap in its `source: bitmap[] = []` and gives
it back with every byte EORed with its row's byte of its `mask`; the `cycle` it is given goes on as it is. Its output is
`picture: bitmap`, with neither `multicolor` nor `hires`: such an output is marked `multicolor` in the source when
the script ran with an input `multicolor` that is true, so a script that takes graphics in can give them back drawn
as they were. *Chars masked* (`chars_mask`) and *bitmap masked* (`bitmap_mask`) do for chars and a bitmap what `anim_mask`
does for sprites: a second input of the same graphics, `mask`, and `op`. The nine *Screen animation* templates make whole screens of screen codes, as rows of 40 numbers. Six give a
`colorram: byte[] 40 a line` as well, 1000 colours for each frame (one for all with their `perframe` setting false).
Three move the screen of their `source: screen[] = []`, and its colours when their `colorram` input has them.

The Inspector plays the frames a script makes under its inputs (**Frames**), and reads them by the names the templates
give their outputs and inputs: as many frames as `count` says, a charset's tile from the `cols` and `rows` inputs, a
screen's colours from `colorram` (1000 a frame, or 1000 for all), a charset's the same (a tile's chars a frame; in
multicolour 8 and more is a multicolour char) and a bitmap's colour steps from `cycle` (3 bytes a step: `$d021`, the
screen's byte, colour RAM's). A script of your own that uses the same names plays as theirs do.

### <a id="g-script-block-data"></a>A script for any block: its own data

The Inspector's **Script** is there for every marked block, not only graphics: music, data, a table, text, words and a
fill. The script gets what the block had in its input `data` and gives the block's new lines with its output:

```js
// @in  data: byte[]          // the block's own bytes
// @in  add:  sbyte = 0       // added to each byte
// @out data: byte[]          // the bytes, under the block's label

const { data, add } = block.inputs;
block.output("data", data.map((b) => (b + add) & 255));
```

`data` is the block as it was before the script. Mimir keeps it in the source as a block of its own after the script's
(`speeds_base` for a block `speeds`), so each run starts from the same values, and you can change them there.

- **The input**: the one called `data`; without one, `source`; without that, the first series with no value of its own
  (`byte[]`, or `byte[] = []`). A script with none of them makes the block from nothing, as a sine does.
- **Its type** says how you get the bytes: `byte[]` as numbers, `word[]` as 16-bit numbers, `text` or `textsc` (screen
  codes) as a text, `text zero[]` as a list of texts that each end with a 0, `{ x: byte, y: byte }[]` as records.
- **The output** is the first series of numbers or records, or text, that suits the block: words for a block of words, a
  text for a text. The block keeps its mark, so music still has its `init` and `play`. Constants
  (`// @out size: number`) get the block's label with their name after it.

**Insert block** has the same **Script** for these kinds: the script gets the values chosen in the dialog, and what it
makes is shown before the block goes in.

**New script** in that window writes such a script for the block, with the type its data reads as. It gives the data back unchanged until you change it or one of its inputs.

### <a id="g-script-block-series"></a>Scripts in series

A script block can call several scripts one after the other (in the block's dialog and in the Inspector: **Then**).
Each script after the first takes in what the ones before it gave, and the block writes what the last one gives. A
script needs nothing special to be part of a series: its `@in` lines say what it can take and its `@out` lines
what it gives, and the block connects them:

```
// @script table_sine
// @in  count  = 16
// @then stretch
// @in  source <- sine
// @in  high   <- high
// @in  times  = 3
// @out table  = wave
```

- `// @then name` names the next script. The `@in` lines after it are that script's.
- `// @in input <- name` gives the input what a script before it gave: its output `name` (the nearest script before
  that gives one), or, when no script gives an output of that name, its input `name` as it ran with. An input with
  `=` is given a value as always.
- The `@out` lines are the last script's. What the others give goes only to the scripts after them.

The types must fit: a number goes to a number, a text to a text, a series to a series of the same kind
(`byte[count]` to `byte[]`), graphics to the same graphics, one picture to a series of them. The value is checked
against the input's own type as it goes in, so a `word[]` given to a `byte[]` stops the run at the first value
over 255, and the message says which script gave it to which. `code` cannot be taken in. A script after the first
must take at least one output of the scripts before it.

A script that goes on with a table is as short as this:

```js
// @about Each value of a table so many times
// @in  source: byte[]        // the table to go on with
// @in  times:  byte = 2      // each value so many times
// @out table:  byte[]        // the table, stretched
const { source, times } = block.inputs;
block.output("table", source.flatMap(v => Array(times).fill(v)));
```

A script that makes its own graphics can still go on with the ones made before it: give it an input of them named
`before`, and join them as you like. The five sprite templates that draw (star, ball, explosion, cube, figure) do,
with an input `join`: `"over"`, `"cut"` or `"after"`.

```js
// @in  before: sprite[] = []   // the sprites a script before this one made (a series), or a label of a sprite block
// @out sprites: sprite[]
```

The name matters: the Inspector gives the sprite drawn in a block to a script's first input of sprites, as its
`source`, but never to one named `before`. So such a script alone draws its own.

A script in the middle of a series is asked only for the outputs the scripts after it take (`block.writes(name)`
says whether one is wanted), and `block.room` is the same for all of them. The templates that move graphics
(*Sprite turned round*, *Sprite zoomed*, *Sprite flipped over*, *Sprite dissolving*, and those for chars and screens)
take any number of pictures in their `source` and use them in turn, so they go on with a whole animation.

## <a id="g-run-on-files"></a>Running on files

A script can work on the files of the mounted disk or tape, so that the game's own unpacker or a decryption is run on
each level file and what it gives becomes a file again:

1. Under **Scratchpads**, *From a file…* puts a file (from the disk's directory, from what the disk's loader loads,
   unpacked, or from the tape) in a scratchpad: its bytes are what a run starts the scratchpad with, and its load
   address is kept (`pad_load` in the code). That scratchpad's **Use** is *File*.
2. Write the script to work on that scratchpad (`pad1` to `pad1_end`), and give the scratchpad the result goes into
   the Use *Result* (or work in place).
3. **Run on files…** (under the list of scratchpads, or right-click a file in the Explorer → *Run a script on "…"*)
   picks the files and what happens with the results: *Open them as a new project*, *Add them to this project* or
   *Save them to a folder…*.

For each file the *File* scratchpad is made as big as the file and the script runs on the program without its earlier
changes. **Nothing goes into the program.** The result is each *Result* scratchpad the run wrote (from its start to
after the last byte written), else the *File* scratchpad when the run wrote in it (work in place), else the longest
stretch of the program's memory the run wrote (an unpacker's output). The files are named after the file and the
script (`level1_decrypt.prg`). A run that jams, reaches its limit or writes nothing gives no file, and the message
after says so.

## <a id="g-starts"></a>More ways to start a script

- **The palette**: every script of the project is a command, *Run the script "name"* (`Ctrl+Shift+P`).
- **A key of its own**: `Alt+1` to `Alt+9`, picked under **Init → Starts**. It runs the script wherever you are in
  the window, also while you type. (Not `Ctrl+Alt`, which is AltGr on many keyboards.)
- **Before Build & Run** (*Before Build & Run, on the built program*): the script runs by itself each time Build & Run
  (F5, Shift+F5) has built and verified the program, **on the built program**, not on the project: what it changes is
  in the program the emulator gets and nowhere else. The project, the source, the export and the verify stay as they
  were. That is how a program whose bytes the project keeps decrypted runs again: the script encrypts them as the
  program's own decryption expects them. A script that fails stops Build & Run with a message. Not for a cartridge.

```js
// before Build & Run: data is kept decrypted in the project, the program decrypts it itself
const d = addr("data");
for (let i = 0; i < 16; i++) mem[d + i] ^= 0x5a;
```

- **After a file is loaded** (*After a file is loaded*; one or the other, not both): the script runs by itself, once,
  when the analysis of what was just loaded is done and the unpacking it waits for is made. A **library** script with
  it is added to the project as a copy and run there when it fits the program (it needs no name the program does not
  have) and the project does not have it yet; a project's own runs again when a file is added. A project that is
  opened runs none: its scripts' results are in it already.

## <a id="g-library"></a>The library: sharing scripts

The library is a folder: `Documents\Mimir\Library\Scripts`, or `Scripts` in the library folder Settings names. Each
script is one file: `decrypt.asm` for a script in assembler, `decrypt.js` for one in JavaScript, `decrypt.py` for one
in Python; the file's name is the script's name.

- **Save to library** writes the script's file (*Update library* when there is one of that name). The project keeps
  its own copy.
- **Library** (on the dashboard and beside the editor: the same list) has every file of the folder, made as the
  macro and code libraries' list is: in the alphabet's order, a group a letter with the letters above the list to go
  to one, a script a row with its name, its language, the day it was saved and what it is for (the comment its code
  starts with). The folder button shows the folder in the file manager. The list is read again when Mimir starts and
  when the Scripts tab shows, so a file put there by hand (one somebody sent you, one from a repository) is there.
- **A click opens a script** in the list: what it is for, its code, its file, what it needs and has, and **Add to the
  project** (a copy, with a name of its own when the project has one like it), **Copy**, **Show in folder** and
  **Remove** (the file goes to the Recycle Bin). A **double-click** adds it, and so does the `+` its row shows under the
  pointer; a right-click has the same as a menu.
- **Colours.** An opened script (or the right-click's *Colour*) takes one of the bookmarks' colours or one of your own:
  its row is tinted in it. The colour is kept in the script's file, which keeps its time. The dots above the list show
  the scripts of one colour alone.
- **When a script cannot be saved or removed**, because another program has its file open or the disk is full, Mimir
  says why. A script that cannot be read is named under the list, with **Try again**, and nothing is saved over it until
  it can be.
- **Search** with the dashboard's search, or beside the editor with the list's own: it looks in the names, what the
  scripts are for, their languages and their code (*found in the code* says when only the code has it).
- A script **fits** a program when the program has all the names it needs: when a script is saved, the names of the
  program its code uses that you gave yourself go with it (a routine you named `decrypt`, a table). In another
  program it fits when that program has them, as labels or as routines known from another project. Then it has a green
  dot in **Library**, and the analysis overview has the card *Scripts that fit* with *Add*.

### <a id="g-library-file"></a>The file

A script's file is its code as it is, so it can be written in any editor, kept under version control and sent to
others. What a script is besides its code is **one line at the top**, a comment to the assembler and to JavaScript:

```js norun
// mimir-script {"lang":"kickass","pads":[{"name":"result","start":49152,"size":1024}],"safe":true}
// decrypt_level: the level files of the game are EORed with $5a
...
```

(`; mimir-script …` in 64tass, `# mimir-script …` in Python.) A file without the line is a script too: its code
alone, in Kick Assembler or, by its extension, in JavaScript (`.js`) or Python (`.py`). The line is JSON; what is not as it should be is left out when the file is read:

| Field | What it is |
|---|---|
| `lang` | the assembler: `"kickass"` or `"64tass"` (a JavaScript or Python script's scratchpads' start content is written in it) |
| `pads` | the scratchpads: `name`, `start`, `size`, and `fill`, `data` (start content, base64), `src` (how it was written: `{ form: "asm" \| "hex" \| "text", text }`), `role` (`"file"` or `"result"`), `load` |
| `safe` | `true`: safe mode |
| `init` | what a run starts with: `a`, `x`, `y`, `p` and `zp` (`[{ at, value, word }]`) |
| `machine` | `"c64"`: runs in the whole C64 (assembler only) |
| `stopAt` | the Stop at address, as written (`"$c000"`, `"loader+3"`) |
| `watch`, `unwatch` | the watch list's own rows (`{ expr, size, ptr }`) and the found rows taken off |
| `table` | the table of values for *Run with values…* |
| `needs` | the names of the program it needs (see *fits* above) |
| `color` | the colour the library's list shows it in: `"teal"` (a bookmark's colour) or `"#rrggbb"` |
| `when` | `"load"`: after a file is loaded; `"build"`: before Build & Run |

A file is at most 2 MB. Its key (`Alt+n`) is not in the file: a key belongs to a script in a project.

### <a id="g-writing-plugins"></a>Writing a script for others

A script others will use is easiest when it says what it does and asks for what it needs:

- **Start with a comment** that says what it does, what it needs (a mounted disk, a routine of the program) and what
  it writes. The templates' box comment is a good shape.
- **Put its settings at the top**, one value a line with a comment (`const key = 0x5a;   // the key byte`, or
  `KEY = 0x5a   # the key byte` in Python), so that the Settings tab shows them and *Run with values…* can take a
  table of them.
- **Check them** and throw (`throw new Error("…")`, `raise ValueError("…")` in Python, or `.error` in assembler) with
  a sentence that says what to change.
- **Use names, not addresses**, for the program's routines and tables: the file then needs them, and fits only the
  programs that have them.
- **Write into scratchpads, or start in safe mode**, when it explores: the user sees what it would do before it
  does it.
- **Say what you did with `print`**, and what the bytes are with `mark`, `name` and `note`.
- **Run after every load** only when it is cheap and harmless (it runs for every program that fits). A script that
  prints a summary is a good one:

```js
// mimir-script {"lang":"kickass","when":"load","safe":true}
// summary: where each of the program's files loads, printed after every load
for (const f of files) print(hex(f.start) + "-" + hex(f.end - 1) + "  " + (f.end - f.start) + " bytes");
```

Put the file in the library folder, and it is a plugin of every project.

## <a id="g-cookbook"></a>Recipes

### Decrypt a block into a scratchpad, then into the program

Add the template *XOR key byte* (or the script the analysis made for a decryption loop it found: **In the program** in
the list, the overview's card *Decryption loops*, or right-click a line of the loop). With `dest = result` the program
stays as it is and the scratchpad shows the bytes; when they read right, set `dest` to the block's own name, run again,
and the `.asm` has the decrypted bytes. Add `mark` (`.mark` in assembler) to say they are text, code or a table.

### Unpack a level file with the game's own routine

Put a level file in a scratchpad with *From a file…* (Use: *File*), write a script that calls the game's unpacker on
it (`jsr unpack` with the scratchpad's address in the zero page, under Init), give the destination a *Result*
scratchpad, and *Run on files…* on all the level files: each comes back unpacked as a file. Code that needs the
machine (a loader with drive code, a timer) runs in *The whole C64*.

### Find the texts and name the routines of a jump table

The templates *Find text* (`find_text`) and *Name a jump table* (`jump_table`) print what they find; their settings
`markThem` and `nameThem` mark and name it. A search of your own:

```js
// every JSR to the KERNAL's CHROUT ($ffd2), with a note on the line
for (const f of files)
  for (let a = f.start; a + 3 <= f.end; a++)
    if (mem[a] === 0x20 && word(a + 1) === 0xffd2) { print(hex(a) + "  jsr CHROUT"); note(a, "prints a character"); }
```

### Make a disk of the program

```js
const d = disks.create("d64", { name: "MY DISK", id: "01" });
for (const f of files) d.add("PART " + hex(f.start).slice(1), mem.slice(f.start, f.end), { load: f.start });
print(d.list().join("\n"));
d.save("my disk.d64");        // a file of the run: Last run → Files it made
```

`d.mount()` mounts it when the run has ended. `tapes` makes a TAP or T64 the same way, and `cartridges.fromProgram()`
a cartridge that starts the program.

### Make .sid files of the program's music

```js
for (const t of sid.tunes) {
  print(t.name + ": init " + hex(t.init) + ", play " + hex(t.play) + ", " + t.songs + " song(s)");
  save(t.name + ".sid", t.sid({ author: "Me" }));
}
```

### Step through a routine

```js
const s = debug.start("decrypt");
for (let i = 0; i < 5; i++) { s.step(); print(s.where + "   A=" + hex(s.a, 2) + " X=" + hex(s.x, 2)); }
s.run();
print("it ended with " + s.ended + " after " + s.instructions + " instructions");
```

### Where a routine's time goes

A session counts the cycles of every instruction it runs: `profile()` sums them by routine, by line of the source and
by instruction, `coverage()` says what ran, `written()` what the code wrote, and `trace()` gives the last instructions
with the registers they ran with. A breakpoint's condition is a function of the session, or a text as the debugger's
own conditions are written.

```js
const s = debug.start("decrypt");
s.breakAt("decrypt", { when: "x == 0", every: 2 });   // every second time X is 0 there
s.run(100000);
const p = s.profile();
for (const r of p.routines.slice(0, 5)) print(hex(r.address) + " " + (r.name || "") + ": " + r.cycles + " cycles, " + (r.share * 100).toFixed(1) + "%");
for (const h of p.spots.slice(0, 5)) print(s.code(h.address)[0] + "   " + h.cycles + " cycles, " + h.runs + " runs");
print("ran: " + s.coverage().map(r => hex(r.start) + "-" + hex(r.end - 1)).join(", "));
```

### Debug in a whole C64

`debug.c64()` starts the program in a whole C64 that is the script's own, as the debugger's Debug starts it (RUN or SYS
typed at READY, a snapshot gone on from, a cartridge from the C64's reset), with the mounted disk and tape. It has
what a session in memory has, and the C64's own: the raster, the interrupts' raster time, the text screen and the
VIC's picture, keys and the joystick, the chips' registers. Nothing of the program or of the script's memory changes.
It needs VICE's ROMs (Settings → Toolchain).

```js norun
const c = debug.c64();                          // the program from its start
c.breakAt("irq", { when: "raster >= 100", once: true });
print(c.run().where + ", raster line " + c.raster.line + " cycle " + c.raster.cycle);
c.joystick(2, "fire");                          // held from now on
c.runFrames(100);
c.joystick(2);
for (const line of c.screen()) if (line) print(line);
const t = c.rasterTime();
for (const r of t.routines) print(hex(r.addr) + " " + r.kind + " on line " + r.lines.join(", ") + ": " + (r.cycles ? r.cycles[1] : "?") + " cycles at most");
print("border " + (c.io.vic[0x20] & 15) + ", CIA1 timer A " + hex(c.io.cia1.timerA));
c.stopOnAccess(0xd020, 1, "write");             // who writes the border colour?
const w = c.run();
if (w.why === "access") print("written by " + c.code()[0]);
```

The session keeps the run's past, so it goes back too: `back(n)` puts the whole C64 back as it was `n` instructions
ago (the CPU, memory, the VIC and its picture, the CIAs, the drive in the middle of a load, the datasette),
`backOver()` takes a step back and goes over the whole routine or interrupt when the instruction gone back over is
its RTS or RTI, and `backOut()` goes to before the call of the routine the PC is in: its JSR, or the instruction its
interrupt was taken after. Each gives `{ why: "back", steps, … }` with the instructions gone back, 0 when it goes no
further back (`canBack` and `canBackOut` say so first): the past starts where the program does, and in a long run
the oldest of it is let go. From where it lands the run made again is the same one, with the keys and the joystick
as they were then, until something else is done to the machine: a key, a register set, a `poke()`. An ended run
(a BRK, a JAM) goes back as well, which is how to see what led there.

```js norun
const c = debug.c64();
c.stopOnAccess(0xd020, 1, "write");             // stops before the border colour is written
c.run();
if (c.canBackOut) { c.backOut(); print("the routine was called at " + c.where); }
for (let i = 0; i < 5 && c.back().steps; i++) print(c.code()[0] + "   A=" + hex(c.a, 2));   // the five before the call
```

The session's own breakpoints, watches and their counts are not set back, and bytes written straight into `ram` are
not in the past (a `poke()` is). `debug.c64(where, { rewind: false })` keeps no past: `back()` then says so.

### Read the app's debugger, and tell it what to do

`debug.live` is the project's own debugger (the re-assembler's Debug, or the Assembler's) as it stood when the script
started: `debug.live.on` says whether it was debugging. What a script tells it (`step()`, `over()`, `out()`,
`loop()`, `continue()`, `pause()`, `runTo()`, `runToRaster()`, `set()`, `poke()`, `stop()`) is done in the window
when the run has ended well, in order, each when the one before it has stopped. `back(n)`, `backOver()` and
`backOut()` are the debugger's Back, Back over and Back out: steps back in the whole C64 of the re-assembler's Debug or
of the Assembler's, with its past kept (`canBack` and `canBackOut` say whether one could be taken when the script
started).

```js norun
const l = debug.live;
if (!l.on) { debug.open({ go: true }); print("Debug is started when the run has ended"); }
else {
  print("at " + l.where + ", next " + l.next + ", A " + hex(l.a, 2) + " X " + hex(l.x, 2) + " Y " + hex(l.y, 2));
  for (const t of l.trace(5)) print(hex(t.pc) + "  " + t.text);
  for (const c of l.calls()) print("in a call from " + (c.from != null ? hex(c.from) : "an interrupt"));
  if (l.raster) print("raster line " + l.raster.line + ", screen: " + l.screen()[0]);
  l.over(); l.over(); l.runTo("done");          // asked: done when the run has ended
}
```

### Snapshots: a moment kept, read and gone back to

A session is kept as it stands with `takeSnapshot(name)` and set back to it with `restoreSnapshot(which)`: a snapshot
itself, its name, or nothing for the one taken last. The snapshot stays as it was while the run goes on, so it is
read afterwards (`pc`, `a`, `x`, `y`, `sp`, `p`, `cycles`, `mem`, `peek()`, `get()`, `word()`) and compared:
`diff(other)` gives the bytes that are not the same as in another snapshot, in a session as it stands, in
`debug.live` or in 64 KB of bytes, as ranges `{ start, end }`, and `diff(other, start, end)` keeps it to a part of
memory. With no name a snapshot is "Snapshot 1", "Snapshot 2" …; a name taken again takes the place of the snapshot
that had it, so a loop keeps one. A session keeps 32 at the most (`removeSnapshot(which)`, `clearSnapshots()`),
`snapshots` lists them in the order taken, and `snapshot(name)` finds one (with nothing: the one taken last).

```js
const d = debug.start("decrypt");
const before = d.takeSnapshot("before");
d.run();                                        // the loop decrypts the block
for (const r of before.diff(d, 0x0800, 0x1000)) print("changed: " + hex(r.start) + "-" + hex(r.end - 1));
print("was " + hex(before.peek(0x0840), 2) + ", is " + hex(d.peek(0x0840), 2));
d.restoreSnapshot(before);                      // the memory, the registers and the counts as they were
print("back at " + d.where + ", " + hex(d.peek(0x0840), 2) + " again");
```

In a whole C64 (`debug.c64()`) a snapshot is the whole machine: the CPU, memory, the VIC and its picture, the CIAs,
the drive and the disk under its head, the datasette and where its tape stands. It has `seconds`, `raster`, `port`,
`io`, `screen()` and `picture()` as they were too. `restoreSnapshot()` makes the run a new one from there: what was
done to the machine after the snapshot (keys, the joystick, a disk changed) is not done again, so each try from the
same moment is its own, and a step back then goes no further back than the snapshot.
`restoreSnapshot(which, { replay: true })` sets it back as the app's debugger does, as a time gone to: what the run
recorded after the snapshot stays, and is played again until something else is done to the machine. The session's
own breakpoints and their counts are not set back.

```js norun
const c = debug.c64();
c.runSeconds(3);                                // into the game
const start = c.takeSnapshot("start");
c.runFrames(25);
const idle = c.takeSnapshot("nothing held");
c.restoreSnapshot(start);                       // the same moment again
c.joystick(2, "right"); c.runFrames(25); c.joystick(2);
// what moving right changed in the zero page: where the program keeps the player's place
for (const r of idle.diff(c, 0x0002, 0x0100)) print(hex(r.start) + ": " + idle.peek(r.start) + " with nothing held, " + c.peek(r.start) + " moving right");
```

The app's debugger has snapshots of its own (*Snapshots* in its row, `Ctrl+F9`: the whole C64 of the re-assembler's
Debug or of the Assembler's). `debug.live.snapshots` are the ones it had when the script started, in the order
taken, each read as a session's (`name`, `where`, `seconds`, `mem`, `screen()`, `diff()` …; `earlier` says it is of
a Debug that was stopped since), and `debug.live.snapshot(name)` finds one. `debug.live.takeSnapshot(name)`,
`restoreSnapshot(which)`, `renameSnapshot(which, name)`, `removeSnapshot(which)` and `clearSnapshots()` are asked of
the debugger as its steps are: done when the run has ended well, in order with them. A snapshot is taken of a run
that goes on too, as the button takes one; after a step or a `runTo()` asked before it, it is of where that got to.
A name a snapshot has already: that one is let go, so a script run again keeps one. In the re-assembler the
snapshots are there after *Stop*, and going to one takes its Debug up again, so `restoreSnapshot()` needs no Debug
going on. In Python the names are `take_snapshot`, `restore_snapshot`, `rename_snapshot`, `remove_snapshot` and
`clear_snapshots`.

```js norun
const l = debug.live;
for (const s of l.snapshots) print(s.name + ": " + s.seconds.toFixed(2) + " s, at " + s.where + ", lives " + s.peek("lives"));
const a = l.snapshot("before the boss"), b = l.snapshot();       // by name, and the one taken last
if (a && b) for (const r of a.diff(b, 0x0002, 0x0400)) print("not the same: " + hex(r.start) + "-" + hex(r.end - 1));
l.runTo("level_done"); l.takeSnapshot("level done");             // asked: taken where the run stops
l.restoreSnapshot("before the boss");                            // and the C64 set back to it
```

### <a id="g-pictures"></a>Pictures of the C64's screen

The camera in the C64 screen's head saves what the screen shows; `pictures` does it from a script. A picture is
`{ width, height, pixels }`, a C64 colour (0-15) a pixel, row by row, and `x`, `y` where the 40 × 25 characters'
320 × 200 start in it: what `debug.live.picture()` gives (the app's debugger's C64 screen: running, the last frame
drawn whole; `null` in memory only), what a session of `debug.c64()` and its snapshots give with `picture()`,
and a machine of `sindri.c64()` with `m.picture()` (its screen as the VIC shows it at that moment). All of them
are the VIC's 384 × 272, the border with it; a picture of the script's own may be any size (without `x` and `y`
its 320 × 200 is taken from its middle).

`pictures.save(pic, "title.png")` makes it a file of the run, listed under *Last run* (*To the project…*,
*Save…*), in the format its name's extension says: `.png` (the picture as it is, the border with it), `.kla`
(Koala), `.ocp` (Advanced Art Studio), `.art` (Art Studio), `.dd` (Doodle), `.bin` (the bitmap's 8000 bytes),
`.prg` (them at $2000, or at `{ load }`) or `.asm` (Kick Assembler source: the bitmap, the screen matrix, colour
RAM and the background under labels made of the name); `{ format }` says it when the name does not.
`pictures.file(pic, format)` gives the bytes instead, to put on a disk or in the library. A bitmap's formats make
the picture a C64 bitmap first, as the camera does: each 8 × 8 cell gets the colours a cell can have, and what it
gives says how many pixels came out another colour (`off`). `pictures.bitmap(pic, { mode })` gives that bitmap's
parts, `{ mc, bitmap, screen, colorRam, background, off }` (mode `"auto"`, the kind that keeps more of it, or
`"multicolour"` or `"hires"`), which `library.add("bitmaps", …)` takes too.

`pictures.compare(a, b)` says what differs between two pictures of the same size: `{ same, pixels, box, cells,
border }`, the box round the pixels that differ, the characters they are in (`{ col, row }`) and how many are in
the border; `pictures.crop(pic, x, y, width, height)` cuts a part out (with nothing said: the 320 × 200, so that
the border's colour does not count). `pictures.read(bytes)` reads a paint program's file as a picture of 320 × 200
with its bitmap's parts, and `pictures.draw(parts)` draws a bitmap's parts.

```js
// the program's bitmap at $2000 with its screen at $0400 and colour RAM at $d800, drawn and saved
const pic = pictures.draw({ mc: true, bitmap: mem.subarray(0x2000, 0x2000 + 8000), screen: mem.subarray(0x0400, 0x0400 + 1000), colorRam: mem.subarray(0xd800, 0xd800 + 1000), background: mem[0xd021] & 15 });
pictures.save(pic, "title.png");
const kla = pictures.save(pic, "title.kla");
print("title.kla: " + kla.size + " bytes, " + kla.off + " pixels not as they were");
// read back, it is the same picture
print(pictures.compare(pictures.read(pictures.file(pic, "koala")), pic).same);
```

In a whole C64 a picture is taken where the script wants it, and two of them say what a key did to the screen:

```js norun
const c = debug.c64();
c.runSeconds(4);                                // the title screen
const title = c.picture();
pictures.save(title, "title.png");
pictures.save(title, "title.kla");              // multicolour: the colours each cell can have
c.press("space"); c.runFrames(50);
const d = pictures.compare(pictures.crop(title), pictures.crop(c.picture()));
print(d.same ? "the screen is the same" : d.pixels + " pixels changed, in " + d.cells.length + " characters, within " + JSON.stringify(d.box));
// the app's debugger's screen as it stands now
const live = debug.live.picture();
if (live) pictures.save(live, "debugger.png");
```

In Python the options are keywords and the bytes are Python's:

```py
pic = pictures.draw({"mc": True, "bitmap": mem[0x2000:0x2000 + 8000], "screen": mem[0x0400:0x0400 + 1000], "colorRam": mem[0xd800:0xd800 + 1000], "background": mem[0xd021] & 15})
hires = pictures.bitmap(pic, mode="hires")
print("as hires,", hires.off, "pixels are another colour")
pictures.save(pic, "title.art")
```

### Set the re-assembler's breakpoints, stops and watches

```js norun
debug.clearBreakpoints();
debug.addBreakpoint("decrypt", { when: "a == $20", every: 3 });   // a condition, as the debugger writes them
debug.addAccessStop(0xd020, 0xd021, "write");   // Debug stops before a write of the border colour
debug.addWatch("counter");
debug.setStopWritten(true);                     // and where the run jumps into code the program wrote
debug.open({ go: true, machine: "c64", to: "main" });   // the whole C64, run to main
```

### Unpack with Sindri, pack with Brokkr

```js norun
const u = sindri.unpack();                  // the program's first file, the mounted disk in the drive
print(u.unpacked ? "unpacked " + u.packer + ": " + hex(u.start) + "-" + hex(u.end - 1) : "not packed");
if (u.unpacked) {
  const p = brokkr.pack(u.prg, { format: "auto" });
  print(p.format + ": " + p.from + " -> " + p.size + " bytes, unpacks in " + p.seconds.toFixed(2) + " s");
  save("repacked.prg", p.prg);
}
```

### Change the export

```js norun
exporter.edit(exporter.main, text => "// exported with my script\n" + text);
exporter.add("NOTES.txt", "Built from " + exporter.name + "\n");
exporter.write();                           // asked: written when the run has ended
```

## <a id="g-more"></a>More

- **Limits** of a run (instructions, cycles, files, requests): [Limits](scripting-api.md#api-limits).
- **Every member** of every value: the [API reference](scripting-api.md).
- **How scripts are made** in Mimir's code, and the design behind each part: the technical specification, chapter
  10.3 (Swedish), opened by the command palette's *Open the technical specification*.
- **How games encrypt** their code and data, which the decryption templates follow: `docs/encryption.md`.
