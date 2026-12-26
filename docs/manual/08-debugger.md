# Debugging in Mimir's C64

Mimir has a debugger of its own. It runs the program you are re-assembling in an emulated C64 inside Mimir, an
instruction at a time or at full speed, beside the listing. You see each line as it runs, the registers, the stack, the
C64's screen and what the disk drive and the datasette do. You can stop it on an instruction, on a byte that is read or
written, on a load, or on a square of the screen, and you can run it backwards to see how it got where it is.

Use the debugger when reading the code is not enough: to find where a routine is called from, what a loop writes, where
an unpacker hands over, which code changes the border colour, or what a loader does with the drive. Everything you find
goes straight back into the project: the listing, its names and its blocks.

This part is about debugging a program you opened (a PRG, a disk, a tape, a snapshot or a cartridge). The Assembler has
the same debugger for programs you write yourself, on the same emulated C64; its own parts are in
[the Assembler](10-assembler.md). To run a program in VICE or an external debugger instead, see
[Export, verify and build](07-export-build.md). The Cheats tab, which searches a game's memory as it runs in this
debugger, is in [Cheats](09-cheats.md).

## Start debugging

### Debug from the start

To debug the program you have open:

1. Press `Ctrl+F5`, or click **Debug** in the row of tabs above the listing.
2. The program starts and stops before its first instruction. The debugger's bar comes up over the listing, and the
   line that runs next is marked.
3. Press `F8` to run one instruction, or `Ctrl+Enter` to let it run.
4. Press `Ctrl+Shift+F5`, or click **Stop** in the debugger's bar, to end the run.

While a run is on, the **Debug** button gives way to the debugger's bar. The Analysis overview that comes up after a
load has a **Debug** button too; `Ctrl+F5` there closes the overview and starts the run the same way.

### Debug from the cursor

You can start the run at any instruction instead of the program's start:

- Right-click an instruction in the listing and choose **Block** → **Debug from here ($xxxx)**. The run starts with the
  CPU at that instruction.
- Click the arrow beside **Debug** and choose **Debug from the cursor ($xxxx)**.
- Right-click an instruction and choose **Block** → **Debug and run to here ($xxxx)**, or press `Ctrl+F10` on it. The
  program starts from its own start and runs on until it gets to that instruction. This is often the better choice:
  everything the program does before that line has been done.

### Which machine runs the program

The arrow beside **Debug** opens a menu whose first choice is the machine the next run uses:

| Choice | What it is |
|---|---|
| **The whole C64 (Sindri, VICE's ROMs)** | A complete C64: CPU, memory, VIC-II, SID, both CIAs, the KERNAL and BASIC ROMs, a 1541 disk drive and a datasette. The screen is drawn as the beam draws it, cycle by cycle. This is the default and the one you want almost always. |
| **Mimir's 6510, memory only** | The CPU and 64 KB of memory, nothing else: no ROMs, no chips, no drive. Text the program prints through the KERNAL shows on the C64 screen, and the run ends when the program returns. It is useful for a routine on its own. |

The whole C64 uses the ROMs of VICE. If Mimir does not know where VICE is, Debug says so: set VICE's folder in
Settings → **VICE & music** → **VICE emulator (x64sc)**, or pick **Mimir's 6510, memory only**. The palette has the same switch ("Debug runs in: …").

Much of this part needs the whole C64: the C64 screen with its views, running backwards, snapshots, the load timeline,
the drive's code, cartridges, watched squares of the screen and the CPU speed. The rest works in both.

### Where the run starts

Debug from the start picks the start the way the C64 would:

1. A VICE snapshot (`.vsf`) goes on from the moment it was saved, its CPU at the saved PC.
2. The project's program start, when you have set one.
3. A BASIC program with a `SYS` line: Mimir types `RUN` at the C64's `READY.` prompt and the program starts as it does on
   a real C64.
4. Otherwise the start the analysis found, or the start of the first file (with `SYS`).

A BASIC program without a `SYS` has no machine code to start at: Mimir says so and does not start.

### Disks, tapes and boot files

The whole C64 gets the project's media, as you would set up a real machine:

- A mounted disk goes into drive 8.
- A mounted tape (`.tap`) goes into the datasette, with PLAY pressed down.
- A program that the disk or the tape starts by loading it (a boot file that starts itself while it loads) is loaded by
  the KERNAL: Mimir types `LOAD` at `READY.` (or `LOAD"name",8,1` for a disk) and lets the C64 do the rest. The note
  in the debugger's bar says so.
- If that load fails, Mimir puts the file into memory itself and starts it, and says so in a warning.

With several disks or tapes mounted, the run starts with the program's own and you change them while it runs (see
[Several disks and tapes](#several-disks-and-tapes)).

### The Debug menu

The arrow beside **Debug** (and beside **Stop** while debugging) has these entries:

| Entry | What it does |
|---|---|
| **Debug runs in** | The machine: **The whole C64 (Sindri, VICE's ROMs)** or **Mimir's 6510, memory only**. While a run is on, the header says **The next Debug runs in**. |
| **Cartridge in the whole C64's expansion port** | Attach, detach and attach again a `.crt` cartridge, and **Start the program at READY (past the cartridge's start menu)**. See [A cartridge in the expansion port](#a-cartridge-in-the-expansion-port). |
| **Stop when it jumps into code it wrote** | Stop the run where it jumps into memory the program wrote itself. See [Stopping where a program hands over](#stopping-where-a-program-hands-over). |
| **Tidy the window while debugging** | On by default: the notes over the listing and the inspector fold away while you debug. |
| **Follow the C64's and the drive's code side by side** | Show the 1541's code in a column of its own. See [C64 and drive side by side](#c64-and-drive-side-by-side). |
| **Breakpoints: the list** | Open the Breakpoints tab (`Ctrl+Alt+B`). |
| **Find cheats in the game (the Cheats tab)** | Open the Cheats tab. See [Cheats](09-cheats.md). |
| **Debug from the start** | Start (`Ctrl+F5`). |
| **Debug from the cursor ($xxxx)** | Start at the instruction at the cursor. |
| **Debug from a snapshot** | Start again from a snapshot taken in an earlier run (up to eight are listed). |

## The window while debugging

<!-- shot: debugger-window
setup: window 1920 × 1000 (the Registers panel and the C64 screen side by side); the showcase demo loaded; the arrow beside Debug set to "The whole C64 (Sindri, VICE's ROMs)"; Ctrl+F5; Continue, two seconds, Pause; Step twice
area: the debugger's bar down to the C64 screen: the live code, the Registers panel and the screen
callouts:
1. the Forward / Backward switch at the bar's left end
2. the Continue button
3. the Step button
4. the chip that says where the run is (LISTING $xxxx …)
5. the Snapshots button (its flag)
6. the LISTING | LIVE switch in the live code's head
7. the registers and flags at the top of the Registers panel
8. the C64 screen's picture
-->
![The debugger's bar over the live code, with the Registers panel and the C64 screen beside it](images/debugger-window.png)

1. **Forward / Backward** — the direction the buttons run in. **Backward** needs the whole C64 with Rewind on.
2. **Continue** — runs the program until something stops it. While it runs, the same place has **Pause**.
3. **Step** — runs one instruction.
4. **Where the run is** — LISTING, COPY, LIVE, ROM or RUNNING, and the address and name.
5. **Snapshots** — keeps the whole C64 as it stands, to go back to (on a narrow window only its flag shows).
6. **LISTING | LIVE** — the live code (the machine's memory) or the listing in the same place.
7. **Registers** — the CPU's registers and flags; under them the stack and the next instructions.
8. **C64 screen** — what the program shows; its head has the keys, the speed and the views.

While you debug, the window has these parts:

- **The debugger's bar** above the listing (and above Memory, Graphics, the source tab and Cheats): the buttons that
  run the program. See [The debugger's bar](#the-debuggers-bar).
- **The live code** in the listing's place: the machine's memory as code, where the run stands. See
  [The live code](#the-live-code).
- **The Registers panel** to the right: registers, flags, watches, breakpoints and the stack. See
  [Registers, memory and the stack](#registers-memory-and-the-stack).
- **The C64 screen** beside the panel (in the whole C64). See [The C64 screen](#the-c64-screen).
- **The Debugger tab** in the bottom panel: what the run found, its trace, raster time and profile. See
  [The Debugger tab](#the-debugger-tab).

When the window is narrow, the Registers panel and the C64 screen share one place, with the tabs **Registers** and
**C64 screen** above them. **Continue** in the whole C64 shows the screen; a stop shows the registers.

### The window tidied

With **Tidy the window while debugging** on (the default), the notes over the listing are hidden and the inspector
folds into its strip at the edge while a run is on. Pin the inspector to keep it open. A Debug started from the Analysis
overview folds the side panel too.

Short messages ("Breakpoint at $0812") go to the status bar's line while you debug instead of boxes over the window.
Click the line to read it in the **Messages** tab. Warnings and errors still come up as boxes.

### The project while it runs

You can go on working on the project while it is debugged: rename labels, write comments, change block types, set
breakpoints. The run keeps the bytes it started with. Opening another program ends the run.

The debugger's bar lights up for a moment when a new run starts, so you see where it is.

## The debugger's bar

The bar has the buttons that run the program, with their keys beside them. The keys work in the listing, Memory,
Graphics and the source tab whenever no dialog or text field has the focus.

| Button | Key | What it does |
|---|---|---|
| **Forward** / **Backward** | `Alt` held | The direction of the buttons after it. Holding `Alt` shows the backward ones for as long as it is held. |
| **Continue** | `Ctrl+Enter` | Runs until a breakpoint, a watchpoint or another stop. In the whole C64 it runs in the C64's own time, at the CPU speed set on the screen. |
| **Pause** | `Ctrl+Enter` | In Continue's place while the program runs: stops it where it is. |
| **Step** | `F8` | Runs one instruction. A `JSR` is stepped into. |
| **Over** | `F6` | Runs one instruction; a `JSR` runs until its routine returns, and the branch that closes a loop runs the loop to its end. |
| **Out** | `Shift+F6` | Runs until the routine the run is in returns to its caller. |
| **To cursor** | `Ctrl+F10` | Runs until the instruction at the listing's cursor. |
| **Freeze** | | Presses a freezer cartridge's freeze button (only with one attached). |
| **Stop** | `Ctrl+Shift+F5` | Ends the run. The arrow beside it opens the [Debug menu](#the-debug-menu). |

After the buttons the bar has:

- **Where the run is**: a chip with the kind of place and the address. **LISTING** `$082a name` is an instruction of
  the listing. **COPY** `$0203 of $082a` is code the program copied there from the listing's `$082a`. **LIVE** `$0303`
  is code the listing does not have (a part loaded later, unpacked or made). **ROM** `$ffd2 KERNAL` is the KERNAL or
  BASIC (or a cartridge's ROM). **RUNNING** and **RUNNING BACK** while it runs.
- A note on the machine (**The whole C64** or **6510, memory only**) and how the program was started; on a narrow
  window only its ⓘ icon. Point at it for the whole text.
- **n findings** when the run met code the listing does not have as code. A click opens the
  [Debug run](#debug-run) tab.
- **Snapshots**, with the number taken. See [Snapshots](#snapshots).
- **C64 + drive** (whole C64): the drive's code beside the C64's. See
  [C64 and drive side by side](#c64-and-drive-side-by-side).
- **C64 screen**: shows or hides the screen.

On a narrow window the keys beside the buttons are left out first, and then the names: only the icons stay. Point at a
button for its name and key.

### Step, Over and Out

- **Step** (`F8`) is the smallest move: one instruction. In the whole C64 an interrupt that comes due is taken as the
  C64 would take it, so a step can land in the interrupt routine.
- **Over** (`F6`) treats a `JSR` as one instruction: the routine runs and the run stops at the line after the `JSR`.
  On the branch that closes a loop (a `BNE`, `BPL` … or a `JMP` that goes back) it runs the rest of the loop: a delay
  loop, a copy loop or a wait for a raster line, done in one go. The run stops at the first instruction after the loop,
  or where the loop is left in its middle. Routines the loop calls and interrupts run as they are. On any other
  instruction Over is a Step. So in a loop, step with Over to its branch, going over the routines it calls, and press
  Over once more there. A `JMP` back to the start of a main loop that has no way out is stepped, as is `JMP *`.
- **Out** (`Shift+F6`) runs until the routine the run is in returns. Use it when you stepped into a routine you do not
  want to read.
- **To cursor** (`Ctrl+F10`) runs until the instruction at the cursor. With no run on, it starts Debug and runs there.
  The listing's right-click menu has the same as **Block** → **Run to here ($xxxx)**.

A breakpoint on the way stops each of these first.

### Pause

**Pause** stops the run at once, wherever it is. The line the run stands at lights up twice in the live code and in the
listing, so you see where it stopped. Only Pause does this: a step or a breakpoint already shows its line.

### Set the PC

While the run is stopped, right-click an instruction in the listing and choose **Block** → **Set the PC here ($xxxx):
this instruction runs next** (in the live code the entry is in the line's own right-click menu). The CPU goes there
without running anything in between. Use it to skip a check or to run a routine again.

## Running backwards

In the whole C64 the debugger can run the program backwards: to the instruction before, out of a routine backwards, or
back to the last place something would have stopped it.

### What it needs

Running backwards needs the run's past kept. That is **Rewind**, a switch in the C64 screen's **Views** (the sliders
icon in the screen's head), together with the **Timeline**. Both are on by default. On a slow PC Rewind may be off;
then the backward buttons are grey and say why.

The memory-only machine cannot run backwards.

### The backward buttons

Pick **Backward** at the left end of the bar, or hold `Alt`. The buttons change, and so does their colour (teal instead
of the forward purple):

| Button | Key with Backward picked | Key with Forward picked | What it does |
|---|---|---|---|
| **Run back** | `Ctrl+Enter` | `Ctrl+Alt+Enter` | Runs backwards to the last place a forward run would have stopped. |
| **Back** | `F8` | `Alt+F8` | The whole C64 as it was before the instruction it ran last. |
| **Back over** | `F6` | `Alt+F6` | Back one instruction; a routine or an interrupt that just returned is gone back over in one step. |
| **Back out** | `Shift+F6` | `Alt+Shift+F6` | Back to before the routine the run is in was called: the `JSR` that called it. |

Clicking the direction that is already picked runs it: **Forward** is Continue and **Backward** is Run back.

Going back puts back everything: the CPU, memory, the VIC-II, the CIAs, the drive with its disk, the tape and a
cartridge. Breakpoints and your changes to the project are not undone.

### Run back

**Run back** goes backwards until the last moment a forward run would have stopped: an enabled breakpoint whose
condition held, a watchpoint, a breakpoint in the drive's code, a stop on a load or a watched square of the screen. If
there is none in the past kept, it goes back to the start of that past. A message says where it ended, for example
"Ran back 134,130 instructions to 0.66 s: the watchpoint on $0819, after the instruction that wrote it".

While it runs back, the C64 screen plays the frames backwards, last first, at the CPU speed set. **Pause** stops it
where the picture stands. Keys on the C64 screen and clicks in the timeline are ignored until it stops.

Use Run back when you see something wrong on the screen: set a watchpoint on the byte that is wrong, run back, and
the run stands after the instruction that wrote it.

## The live code

While you debug, the listing's place shows the live code: the C64's memory as it is now, read as code around the line
that runs next. The head says where that is:

- "Live code at $080d, in the listing": the run is at an instruction the listing has.
- "…, a copy of the listing's $0827": the program copied code from the listing there.
- "Live code at $xxxx, not in the listing: the program put $a-$b there (n bytes)": code the program loaded, unpacked
  or made.
- "The C64's code at $ffd2, in the KERNAL": the run is in ROM. The listing marks the `JSR` that called it, or the
  instruction an interrupt came before.

The switch at the head's left changes between **LIVE** (the live code) and **LISTING** (the re-assembler's listing,
with its names, comments and blocks). Each Debug starts on **LIVE**.

### Working in the live code

- Click the margin before a line to set or remove a breakpoint.
- Double-click a line to run to it.
- Click a line the listing has: the listing's cursor goes there, so `Ctrl+F8` sets a breakpoint on it.
- The lines that ran since the last stop are lit.
- **Go to**, links and **Find** show the listing.
- While the live code is over the listing, the listing's own keys do nothing, so a key you press by mistake does not
  change a block. `G` (Go to) still works, the arrow keys scroll, and `Ctrl+C` copies the selected lines.

While the program runs, the head says "The C64's code, live: at $…" and the lines are drawn again about ten times a
second. Only the lines around the marked one are drawn then, so that the drawing does not take the running C64's
time; **Pause** to scroll through all of them.

A line's right-click menu has **Breakpoint here ($xxxx)** (or **Remove the breakpoint**), **Breakpoint with a
condition…**, **Run to here ($xxxx)**, **Set the PC here ($xxxx): this instruction runs next**, **Show in the
listing** and **Show in Memory**, and the entries for [saving the lines](#saving-live-code).

The buttons in the head:

| Button | What it does |
|---|---|
| **Save n lines** | With several lines selected: a menu to save or copy them. |
| **Show the PC** | After you looked at another place (a click on a register write, for example): back to where the run is. |
| **Show in Memory** | This address in the Memory tab. |
| **Add to this project** | Code the program wrote: the memory around it becomes a file of this project, analysed from where the run stands. Debugging ends. |
| **Open as a new project** | The same, as a program of its own in a new project. Debugging ends. |

### Saving live code

Code that exists only while the program runs (an unpacked part, a routine copied to the stack, a loader's drive code)
can be kept:

1. Select lines in the live code: press on a line and drag, `Shift+click` to extend, `Ctrl+A` for all, `Esc` to clear.
2. Click **Save n lines** in the head, or right-click the selection.
3. Choose what to do:

| Entry | What it does |
|---|---|
| **Add the n lines to the re-assembler code library…** | Keeps them in the code library, to insert in any project. |
| **Save the n lines as source (.asm)…** | A source file for the project's assembler (Kick Assembler or 64tass), with a `* = $addr` line and labels. |
| **Save the n lines as shown, with addresses and bytes (.txt)…** | A text file as the lines look on screen. |
| **Copy the n lines as source** | The source to the clipboard (`Ctrl+C`). |
| **Copy the n lines as shown, with addresses and bytes** | The text to the clipboard. |
| **Add the n bytes to the library as a table…** | Keeps the bytes as they are in the machine now, as a colour table or a table of values: a sine the program worked out, for example. The **Memory** tab's **Add to library…** does the same for the bytes selected there. See [Colour tables and sine tables](05-graphics-memory-library.md#colour-tables-and-sine-tables). |

The source assembles back to the same bytes. What the assembler cannot give back as an instruction is written as
`.byte`. The file name suggested is like `live_code_0813.asm`.

## Registers, memory and the stack

The panel to the right of the code is the debugger's view of the CPU. From the top:

- **Where the run is**, in words, with how many instructions and cycles have run. Click it to see all of it.
- A note when the run stopped for a reason, for example "Stopped before it writes var_0821 ($0821): …".
- **Registers**: `PC`, `A`, `X`, `Y`, `S` and `P` with the flags `N V - B D I Z C`. A value that changed at the last
  stop is marked. Point at a register for its value in decimal and binary.
- **Watch**: the addresses you watch, with their values.
- **Breakpoints**: the breakpoints, each with its address, name, condition and how many times it was hit. The **if**
  button (**✎** when it has one) opens the condition; **The list…** opens the Breakpoints tab.
- **Stops on access**: the watchpoints, each with **×** to remove it.
- **Stops on loads**: the stops you set on the load timeline, with **Take all away** when there are two or more.
- **Change memory**: write bytes into the machine (folded at first).
- **Stack**: the return addresses on the stack, with their names.
- **Next**: the next few instructions.

Watch, Breakpoints, Stops on access and Stops on loads are there only when they have something in them. Click a
section's head to fold or unfold it.

### Changing a register or a flag

While the run is stopped:

1. Click a register's value.
2. Type the new value: `$20`, `%00100000`, `32`, or a label for the `PC`.
3. Press `Enter` to set it, or `Esc` to leave it.

Click a flag to switch it.

### Changing memory

Open **Change memory**, type the address (`$d020 or a name`) and the bytes (`00 01 …`), and click **Write**. The bytes
go into the running machine at once. They do not change the project.

### Watching an address

Right-click an instruction or a byte in the listing and choose **Block** → **Watch $xxxx in the debugger**, or put the
cursor on it and press `Shift+F8`. The address and its value show in **Watch**. Click a value there to change it. The **W** button
beside a watch makes it a stop on write. `Shift+F8` again, or **Stop watching $xxxx**, removes it.

### Memory and Graphics while debugging

While you debug, the Memory and Graphics tabs show the machine's memory as it is now, not the file's bytes. Each stop
draws them again; while the program runs, they follow it. The debugger's bar and keys are over them too, so you can step
while you watch a table change or a sprite being drawn. Only the bytes that come from the program's files can be marked
as blocks.

The source tab (the exported source, named after its main file) shows the line the run stands at and the breakpoints
too, and has the same keys. There `F8` sets a breakpoint when no run is on.

## Breakpoints

A breakpoint stops the run before an instruction runs. Breakpoints are kept in the project; they also go to an external
debugger started with `Shift+F5` (see [Export, verify and build](07-export-build.md)).

### Setting a breakpoint

- Put the cursor on an instruction in the listing and press `F8`. While a run is on, `F8` steps, so the key is then
  `Ctrl+F8`.
- Right-click an instruction and choose **Block** → **Set breakpoint (a debugger stops here)**. The same entry says
  **Remove breakpoint** on a breakpoint.
- Click the margin before a line in the live code.
- In the Breakpoints tab, type an address or a label and click **Add**.

A breakpoint shows as a dot before its line in the listing. When the run stops at one, the panel says "Stopped at
the breakpoint on …".

### A condition on a breakpoint

A breakpoint can stop only when something holds, or only every n-th time:

1. Right-click the instruction and choose **Block** → **Breakpoint with a condition…** (or **Breakpoint condition…**
   when it has one). In the Breakpoints tab, the breakpoint's **every time** (or its condition) in the **Stops**
   column opens the same dialog.
2. In **Stop when**, type an expression, such as `a == $20 && x < 3`.
3. In **Every**, type a number to stop only every n-th time the expression holds (counted from the start of the run).
   Leave it at `1` to stop each time.
4. Click **Save**. **Remove the condition** keeps the breakpoint and lets it stop every time.

The dialog says in words when it will stop, and what is wrong with an expression it cannot read. The listing shows the
condition beside the line (`break when x == 3`).

When you step onto a breakpoint whose condition does not hold, the panel says "At the breakpoint on …, which does not
stop the run now: its condition (…) does not hold".

What you can write in an expression:

| In the expression | Meaning |
|---|---|
| `a` `x` `y` `s` `p` `pc` | The CPU's registers. |
| `n` `v` `b` `d` `i` `z` `c` | The flags, 1 when set. |
| `mem($d012)` or `[$d012]` | A byte of memory. |
| `word($fb)` | Two bytes, low byte first. |
| `raster` | The raster line the VIC-II is on (whole C64). |
| `cycle` | The cycle within the line (whole C64). |
| `$20` `%1010` `32` | Numbers in hex, binary and decimal. |
| `var_0821` | A label of the project, as its address. |
| `== != < <= > >=` | Comparisons. |
| `&& \|\| !` | And, or, not. |
| `+ - * & \| ^ << >>` and `( )` | Arithmetic and bits. |

> **Tip:** `raster == $80` on an instruction in an interrupt routine finds the call on one raster line.
> `mem($d020) != 0` stops only once the border is no longer black.

## Watchpoints and stops on access

A watchpoint stops the run on memory instead of code: when a byte is written, read, either, or changed. Use one to find
which instruction writes a byte you see go wrong.

### Setting a watchpoint

Right-click a byte or a selection in the listing (or an instruction whose operand is the address) and choose under
**Block**:

| Entry | Stops |
|---|---|
| **Stop when X is written** | Before an instruction that writes it. |
| **Stop when X is read or written** | Before an instruction that reads or writes it. |
| **Stop when X is read** | Before an instruction that reads it. |
| **Stop when X changes** | After an instruction that gives it another value. |
| **Watch X in the list of breakpoints** | Never: its value is shown in the Breakpoints tab, and the instruction that wrote it last. |

You can also add one in the Breakpoints tab, for a byte (`$d020`) or a range (`$d020-$d02e`).

A stop on write, read or access stops before the instruction runs, so you see the instruction that is about to do it.
The address is worked out from the instruction's addressing mode, indexed and indirect ones included. Pushes and pulls
on the stack are not counted. A stop on change stops after the instruction, when the value is new. The panel says
which, for example "Stopped before it writes var_0821 ($0821): …" or "Stopped after … wrote $0819: it was $00 and is
$05 now".

The listing shows the watched bytes with a tag: `stop: write`, `stop: read`, `stop: access`, `stop: change` or `watch`.

### A condition on a watchpoint

A watchpoint can have a condition too (**Stop only when…** in its right-click menu in the Breakpoints tab, or **if…** in
its row). Besides everything a breakpoint's expression has, it can use:

| Word | Meaning |
|---|---|
| `value` | The byte's value: the one written, the one about to be read, or the new one. |
| `old` | What it was before the write. |
| `addr` | The address accessed, for a watchpoint on a range. |

With a condition, a stop on write stops after the instruction, when the value written is known. `value == $05` stops
only when 5 is written.

## The Breakpoints tab

Every stop of the debugger is in one list: the **Breakpoints** tab of the bottom panel. Open it with `Ctrl+Alt+B`,
**Breakpoints: the list** in the Debug menu, or **The list…** in the Registers panel.

<!-- shot: debugger-breakpoints
setup: window 1920 × 1000, side panel folded, bottom panel 290 high; the showcase demo loaded; Debug in the whole C64, run 1.5 s, Pause; Ctrl+Alt+B; added in the tab's add row: a breakpoint at $0951 given the condition mem(var_0b66) == $10, Watch only $0b66, Stop on write $0b65, In the 1541's code $0500; Watch a square in the C64 screen's Views and a letter of the text clicked; Continue twice (each runs to a stop)
area: the Breakpoints tab of the bottom panel
callouts:
1. the select of the add row (Breakpoint, the watchpoint kinds, In the 1541's code)
2. the address field of the add row
3. the Add button
4. the on/off checkbox of a row
5. the Kind column (break, watch, 1541, screen)
6. the Stops column with the condition
7. the Value column
8. the Hits column
-->
![The Breakpoints tab with a breakpoint with a condition, two watchpoints, a breakpoint in the drive's code and a watched square of the screen](images/debugger-breakpoints.png)

1. **Kind to add** — **Breakpoint**, a watchpoint (**Stop on write**, **Stop on read**, **Stop on read or write**,
   **Stop on change**, **Watch only**) or **In the 1541's code**.
2. **Address** — an address or a label; a range for a watchpoint (`$d020-$d02e`).
3. **Add** — adds it to the list.
4. **On** — switches a stop off without removing it.
5. **Kind** — `break`, `watch`, `1541` (the drive's code) or `screen` (a watched square).
6. **Stops** — when it stops: every time, its condition, or a choice for a watchpoint or a square.
7. **Value** — a watched byte's value, the value before it changed, and who wrote it last.
8. **Hits** — how many times it was hit in this run.

The head counts them: "n stops · n watched only · n off". Type in the filter to show only the rows whose name, address
or label has the text.

### The columns

| Column | What it shows |
|---|---|
| (checkbox) | On or off. A stop switched off stays in the list; the listing shows `break off`, the live code a hollow dot. |
| **Kind** | `break`, `watch`, `1541` or `screen`. |
| **Address** | Where it is. |
| **Name** | A name you give it (click **name…**, or press `F2`). |
| **Where** | The label or the line it is on, or "not in the listing". |
| **Stops** | A breakpoint: "every time" or its condition (a click edits it). A watchpoint: **when written**, **when read**, **when read or written**, **when it changes** or **never: watched only**, and **if…** for a condition. A drive breakpoint: when the drive gets there. A square: **at the write**, **when drawn** or **never (watched)**. |
| **Value** | A watched byte's value now (up to 8 bytes), red when it changed, "was xx" with the old value, "= $0360" for two bytes as a word, and "← name" for the instruction that wrote it last. For a square, its screen and colour bytes. |
| **Hits** | How often it was hit in this run: `×3`; for a watchpoint `3w 0r`, the writes and the reads; for a square `2× 5w`, the frames its picture changed in and the writes that changed it. |
| (buttons) | **Run to**, **Go to**, **Remove**. |

The row of the stop the run stands at is marked "◀ here".

### Keys and the right-click menu

| Key | What it does |
|---|---|
| `↑` `↓` `Home` `End` | Move between rows. |
| `Enter` or double-click | Go to it in the code. |
| `Space` | Switch it on or off. |
| `F2` | Give it a name. |
| `Del` | Remove it. |

The right-click menu of a row has **Go to it in the code**, **Show the instruction that wrote it last**, **The run
stops ▸** (the choices of the Stops column), **Run to here**, **Give it a name…**, **Switch it off (it stays in the
list)**, **Stop only when…** (a condition), **Beside the registers too (the debugger's watch list)**, **Copy the
address**, **Copy the value** and **Remove**.

The buttons over the list: **All on**, **All off**, **Copy** (the list as text) and **Remove all** (or **Remove shown**
when a filter is on). The palette has "Remove all breakpoints, watches and stops on access". Everything in the list is
saved with the project, and `Ctrl+Z` undoes a change.

## Stopping where a program hands over

A packed program unpacks itself and then jumps into the code it just wrote. A loader loads a part and jumps into it.
Turn on **Stop when it jumps into code it wrote** in the Debug menu, and the run stops at that jump:

"Stopped where the run jumped into code the program wrote: $c100, from …"

The panel then offers the memory the program wrote around it:

- **Add to this project**: that memory becomes a file of this project, analysed from where the run jumped to.
- **Open as a new project**: the same as a program of its own.

Both end the debugging. This is the manual way to unpack; Sindri does it for you (see
[Unpacking and packing](06-unpack-pack.md)).

## The Debugger tab

The bottom panel's **Debugger** tab shows what a run leaves to read. It has four tabs of its own, and stays until the
next Debug.

### Debug run

What ran that the listing does not have as code, with a button for each:

- "Code: the listing has it as …": the run ran bytes the listing has as data. **Mark as code** fixes the listing.
- "Code the program copied there": the program copied code from the listing to another address. **Relocate…** sets the
  listing's code to run at that address.
- "Code the program made": code that is not in the program's files. **Show in Memory** shows it.

**Use what ran in the analysis** gives everything the run found to the analysis at once. "Nothing new" means the
listing already has all of it right.

When the debugger stops with new findings, the tab comes forward and a message says so. The **n findings** chip in the
debugger's bar opens it too.

### Trace

The last 1,024 instructions that ran, with the registers after each: **#**, **At**, **Instruction**,
**A**, **X**, **Y**, **S** and **Flags**. Interrupts are tagged IRQ or NMI. Click a row to go to its line in the listing.
Rows outside the program are grey. The last 200 are shown until you click **Show all**.

### Raster time

In the whole C64: each interrupt routine the run took, where on the screen it ran and for how long, frame by frame. It is
the same view as the Assembler's; see [the Assembler](10-assembler.md).

### Profile

Where the run spent its time: the routines and the instructions that took the most cycles. **Reset** starts the count
again, for example after the intro is done.

## Snapshots

A snapshot keeps the whole C64 as it stands, to go back to it later in the same run or in a new one. Use one before a
part you want to try several times: the boss of a level, a loader, the moment before a crash.

To take one, press `Ctrl+F9`, or click **Snapshots** in the debugger's bar and then **Take a snapshot**. It works while
the program runs and while it is stopped. A message says where it was taken.

The **Snapshots** box lists them, newest first:

- A picture of the screen, the name ("Snapshot 1" …; the pencil renames it), the time and the place (`$0815 start+8`).
- Click the picture or the name to set the C64 back to it. What was recorded after it stays, so you can go on.
- The library button saves it to the library's Snapshots, for every project (see
  [Graphics, memory, music and the library](05-graphics-memory-library.md)). The disks and tapes mounted when it was
  taken are remembered, and mounted again when you open it from there. A check shows it is saved.
- **×** removes it.

`Ctrl+Shift+F9` sets the C64 back to the snapshot taken last. Snapshots taken in an earlier run are tagged "Earlier
Debug"; the Debug menu's **Debug from a snapshot** starts a new run from one.

Up to 24 snapshots are kept. They stay after you stop the debugger, until you close the project or open another program.
They are not saved with the project; one saved to the library is kept as a file. The memory-only machine has no
snapshots.

## The C64 screen

In the whole C64, the C64 screen shows the picture as the VIC-II draws it, beam line by beam line. **C64 screen** in
the debugger's bar shows or hides it; drag its edge to make it wider.

When the run is stopped, the picture is this frame's down to the beam, and the rest is the frame before. The note under
the screen says where the beam is: "Stopped on raster line 120, cycle 30."

### The screen's head

| Control | What it does |
|---|---|
| **Keys on the C64 screen** | **Keyboard**, **Joystick 2** or **Joystick 1**: what the PC's keys are when the screen has the focus. |
| **CPU speed** | How fast the C64 runs: 1%, 5%, 10%, 25%, 50%, 100%, 200% or **Turbo**. |
| **Zoom** | **Fit**, or a whole size (1× to 8×). `Ctrl` and the mouse wheel over the screen zoom too. |
| **Reset the C64** | The C64's reset button. |
| **Cartridge** | The expansion port: attach, detach, freeze. |
| **Edit the screen** (pencil) | The screen editor on the screen as it stands. Pause first. See [The screen editor](11-screen-editor.md). |
| **Sound** (loudspeaker) | The C64's sound: on or off, the volume, the SID's model. See [Sound](#sound). |
| **Views** (sliders) | What is drawn over and under the picture. |
| **Take a picture of the screen** (camera) | Save the picture as an image or as C64 data. |
| **Show the screen large** | The screen over the whole window. **Back** at the top left, `Esc` or a click goes back. |
| **Copy the screen as text** | The 40 × 25 characters as text. |
| **Close the C64 screen** | Hides it. |

<!-- shot: debugger-screen-views
setup: window 1920 × 1000; the showcase demo loaded; Debug in the whole C64 (Ctrl+F5); Raster and Sprites switched on in the C64 screen's Views; Continue, two seconds, Pause
area: the C64 screen with its head and the load timeline
callouts:
1. the Keys on the C64 screen select
2. the CPU speed select
3. the Reset the C64 button
4. the Cartridge button
5. the Sound button (loudspeaker)
6. the Views button (sliders)
7. the Take a picture of the screen button (camera)
8. the beam line of the raster view
9. a sprite's box of the sprite view
-->
![The C64 screen with its head, the raster view's beam and IRQ lines, the dots of register writes and the sprites' boxes](images/debugger-screen-views.png)

1. **Keys on the C64 screen** — the keyboard, or a joystick in port 2 or 1.
2. **CPU speed** — slower to watch the beam draw, Turbo to get past a wait.
3. **Reset the C64** — the reset button: the program's memory stays.
4. **Cartridge** — the expansion port.
5. **Sound** — the SID: on or off, the volume, the model.
6. **Views** — the raster, register writes, sprites, cycles, watched squares, the timeline and Rewind.
7. **Take a picture of the screen** — PNG, Koala, Art Studio, raw bitmap or source.
8. **Beam line** — where the VIC-II is drawing.
9. **Sprite box** — each sprite drawn, numbered.

### Keys and joystick

Click the screen, then type: the keys go to the C64's keyboard, as VICE maps them.

| PC key | C64 key |
|---|---|
| Letters, digits, `Space`, `Enter` | The same keys, and RETURN. |
| `Backspace`, `Delete` | INST/DEL. `Insert` is SHIFT and INST/DEL. |
| `Home` | CLR/HOME. |
| `Esc` | RUN/STOP. |
| `Alt` | C= (the Commodore key). |
| `Tab`, `Ctrl` | CTRL. |
| The arrow keys | The cursor keys (left and up are SHIFT and right and down, as on the C64). |
| `F1` to `F8` | F1 to F8 (F2 is SHIFT and F1, and so on). |
| Punctuation | By the character it types: `"` is SHIFT and 2, as the C64 has it. |

With **Joystick 2** or **Joystick 1** picked in the head, the arrow keys (or `8` `2` `4` `6` on the number pad) are the
joystick's directions and `Right Ctrl` (or `0` on the number pad) its fire button. The other keys stay the keyboard's.
Most games read the joystick in port 2.

### CPU speed

**CPU speed** sets how fast **Continue** runs the C64 against real time. Below 100% the picture is shown as the beam
draws it, so you can watch a raster effect being built line by line. **Turbo** runs as fast as the PC can: use it to get
past a long load or an intro. A pill beside the select shows the speed reached ("1400%" in Turbo); it turns to a
warning colour when the PC cannot keep up.

Step, Over, Out, Loop, To cursor and a run to a raster line always run at full speed.

### Sound

The whole C64 has its SID: while **Continue** runs the C64 at 100% **CPU speed**, you hear what the program plays. The
three voices with their waveforms and envelopes, the filter, ring modulation and sync are there, and samples played
through the volume register.

The **Sound** button (a loudspeaker) in the screen's head opens a box:

<!-- shot: debugger-sound
setup: window 1920 × 1000; the showcase demo loaded; Debug in the whole C64 (Ctrl+F5); Continue; the Sound button in the C64 screen's head clicked; on until the meter moves
area: the C64 screen with its head and the Sound box
callouts:
1. the Sound button (loudspeaker)
2. the Sound switch
3. the Volume slider
4. the SID model's two buttons
5. the choice of SIDs
6. the meter
-->
![The Sound box under its button in the C64 screen's head, the meter showing the tune that plays](images/debugger-sound.png)

1. **Sound** (the button) — opens the box. The loudspeaker is crossed out when the sound is off.
2. **Sound** (the switch) — turns the sound on or off. Off, no sound is made at all.
3. **Volume** — how loud it is played, 0 to 100.
4. **SID** — **6581**, the C64's first SID: samples through the volume register are loud, and the filter's cutoff follows a bent curve. **8580**, the later SID and VICE's own choice: a clean filter, faint samples. A tune sounds right on the chip it was written for.
5. **SIDs** — which SIDs the C64 has, with what that means on the line under it. See [Tunes for two SIDs](#tunes-for-two-sids).
6. **The meter and the line under it** — what is played now, or why nothing is heard.

The sound is the C64's at its own speed, so it is silent at any other **CPU speed**, in **Turbo**, while you step, and
when the program runs in memory only. **Pause** stops it at once. It is also silent while
[SidTracker](17-sidtracker.md) plays a song.

The chip is measured against VICE: the same test tune sounds the same in both to within a fraction of a decibel on the
8580. The 6581's filter is close, not the same: VICE's distorts as the real chip does, and this one does not. Waveforms
switched on together (`$31`, `$51`, `$61`, `$71`) have the right level but not each chip's exact shape.

If the sound crackles, the PC does not keep up with the C64: the pill beside **CPU speed** then shows a speed under
100%. Turning off **Rewind** in **Views** gives the C64 more time.

### Tunes for two SIDs

A C64 has one SID, at `$D400`. Some tunes are made for two: voices 4 to 6 are on a second SID, most often at `$D420`.
In a C64 without it, `$D420` is the first SID again. All six voices are then written to the same three, each over the
other, and the tune sounds broken. A new song in [SidTracker](17-sidtracker.md#two-sids) has its second SID at `$DE00`,
where a C64 without it has nothing: then voices 1 to 3 are heard as they are, and not 4 to 6.

Mimir's C64 has the SIDs the program's music is for. You do not have to set anything. Mimir finds them in two places:

- the `.sid` files the source loads (`LoadSid`, `LoadBinary`, `.import binary`, or `.binary` in 64tass), whose header
  says where the second SID is;
- the player of a song made in [SidTracker](17-sidtracker.md#two-sids), however it got into the program.

The first SID is heard to the left and the second to the right. A third is in the middle.

With **SIDs** in the Sound box you choose something else. It holds from the next start, for Mimir's C64:

| SIDs | What the C64 has |
|---|---|
| **As its music says** | What is said above. |
| **One, at $D400** | One SID, as most C64s have. This is how the program sounds there. |
| **Two, the second at …** | A second SID at that address, whatever the music is for. Stereo cartridges and changed C64s have it at different places. |

With several SIDs, all of them are the model chosen under **SID**.

VICE is always started with the SIDs the music is for, also by the build scripts Mimir writes
(`-sidextra 1 -sid2address 0xd420`). If your own **Extra VICE arguments** (Settings → Toolchain) say something of extra
SIDs, those are used instead.

A disk, a tape or a program cannot tell VICE which SIDs it needs. Before you open one in a VICE you started yourself, set
VICE for it (the names are those of VICE 3.10):

1. Choose **Preferences → Settings…**, then **Audio → SID**.
2. Set **Extra SIDs** to `1`.
3. Set **SID #2** to the tune's second address. VICE has `$DE00` there until you change it, as a new song in SidTracker
   has. For a tune at `$D420`, as most others are, change it, or all six voices play on one SID.

**Preferences → Save settings** keeps it. For other programs, set **Extra SIDs** back to `0`: with two SIDs, VICE plays
the first one only to the left. The boxes that export a program say the address and these settings.

To play such a tune in a program of your own, also in a C64 with one SID, see
[Playing a .sid from your own code](10-assembler.md#playing-a-sid-from-your-own-code).

### Reset the C64

**Reset the C64** presses the C64's reset button: the CPU goes to the reset vector, the CIAs and the drive start anew,
and a cartridge restarts. Memory keeps what it had, and nothing is typed. A stopped debugger stops at the start of the
reset routine.

### Views over and under the picture

The **Views** icon (sliders) in the screen's head opens a box of switches. `Esc` or a click outside closes it.

| Switch | Where | What it shows |
|---|---|---|
| **Raster** | Over the picture | The beam and the raster IRQ line. See [The raster view](#the-raster-view). |
| **Writes** | Over the picture | Where in the frame the VIC-II's registers were written. Needs Raster. |
| **Sprites** | Over the picture | A box around each sprite drawn. |
| **Cycles** | Over the whole frame | Raster time: what the CPU and the VIC-II did in each cycle of each line. See [The cycle view](#the-cycle-view). |
| **Watch a square** | Over the picture | Mark squares of the screen to stop on. See [A breakpoint on the picture](#a-breakpoint-on-the-picture). |
| **Timeline** | Under the picture | The load timeline. Its lanes **Disk drive**, **Disk map**, **Tape**, **Memory** and **Screen history** have switches of their own (Disk drive and Disk map with a disk in drive 8, Tape with a tape, Memory with either). |
| **Rewind** | Under the picture | Keeps the run's past, for running backwards and going back in time. |

### The raster view

With **Raster** on:

- A line across the picture shows where the beam is, with a tag: "Line 226: $D012 $E2, $D011 bit 7 0 · cycle 0, left of
  the picture". When the beam is in the border or off screen, the line is dashed at the edge.
- An amber line shows the raster line the raster interrupt is set to: "IRQ line 98: $D012 $62, $D011 bit 7 0 · raster
  IRQ on". It is faint when the raster interrupt is off, and says "never reached" for a line the screen does not have.
- Bars at the left edge show the cycles the VIC-II took from the CPU on each line: red on a bad line, cyan for
  sprites. Faint bars are the frame before.

#### The graphics of a raster line

Point at a line of the picture. The tag's first row has its numbers ("bad line: BA low in cycles 11–53, 43 cycles · the
CPU waited 43 of 63"). Its second row says what the VIC-II draws there:

- The mode: **Text**, **Multicolour text**, **Extended colour text**, **Bitmap**, **Multicolour bitmap** or **Invalid
  mode**, or "Upper border: no graphics…" and "Idle state…".
- Where the graphics come from: the character row and pixel row, the screen's and colour RAM's addresses, the
  characters or the bitmap (for example "characters $1000-$17FF (the character ROM: upper case)").
- A register written in the middle of the line ("$D018 written in cycle 30 changes the rest of the line"), and the
  sprites drawn on it.

This tells you at a glance how a split screen is built: which line changes the mode, and where its graphics are.

#### Run to a raster line

While the run is stopped, `Shift+click` a line of the picture to run to it, fast. The tag says "Shift+click: run to
raster line 120 · …". A breakpoint on the way stops the run first.

### Register writes

With **Writes** on (and Raster), a dot on the picture marks each write to a VIC-II register in this frame, at the line
and cycle it happened:

| Colour | Registers |
|---|---|
| Yellow | `$D011` and `$D016`: scroll, mode, rows and columns. |
| Green | `$D018` and the bank (`$DD00`): where the screen, characters and bitmap are. |
| Pink | Colours: the border, the backgrounds, the sprites' colours. |
| Cyan | Sprites: positions, which are on, expanded, multicolour. |
| Amber | The raster interrupt: `$D012`, `$D019`, `$D01A`. |

A ring at the edge marks a write in the border. Faint dots are the frame before. Point at a dot for the write: "$D020 =
$00 · Border colour · line 225, cycle 62 · sta $d020 at $0810 … · Click: show it in the code". Click it to go to the
instruction. Code the listing does not have shows in the live code ("Live code at $6bc9: the sta $d011 that wrote $D011
on line 129, cycle 20 · the run stands at $ea31") until the run moves or you click **Show the PC**.

### VIC registers at a place

While the run is stopped, click the picture. A box opens with the VIC-II's registers as the beam had them at that
place: what a read of each register gave there, after every write of the frame up to that line and cycle.

<!-- shot: debugger-vic-registers
setup: window 1920 × 1000; the showcase demo loaded; Debug in the whole C64, run two seconds, Pause; Raster on in the C64 screen's Views; Shift+click near the picture's foot (run to that line, so the frame above it is this one's); click the picture on raster line 125; click the Border register ($D020) in the box so its detail stays
area: the VIC-II registers box and the C64 screen beside it
callouts:
1. the place (line and cycle) in the box's head
2. the summary line under it
3. the colour key
4. the Border register's cell
5. the register's bits and its last write
6. the Show that write in the code button
7. the Run to raster line button
-->
![The VIC-II registers box opened on a place of the C64 screen, with the border register's bits](images/debugger-vic-registers.png)

1. **Place** — the raster line and cycle clicked; a ring marks it on the picture.
2. **Summary** — the mode, where the screen and characters are, the bank, rows, columns and scroll.
3. **Colour key** — Control, Memory, Colours, Sprites, Raster IRQ, Light pen and collisions, Written in the frame.
4. **A register** — its address, value and short name. A ring in the corner: written in this frame before this place.
5. **Detail** — the register's bits and the last write before the place.
6. **Show that write in the code** — goes to the instruction that wrote it.
7. **Run to raster line N** — runs on, fast, to this line.

The box has:

- At the top, the place and when: "This frame, as the beam drew it here", or "The beam has not got here yet: the
  registers as they are now".
- A summary, such as "Text · screen $0400 · characters $1000 … · bank 0 · the screen on, 25 rows, 40 columns · scroll X
  0, Y 3".
- The registers `$D000` to `$D02E` in a grid, with the bank in the last cell, each coloured by its kind. A colour
  register has a swatch. The read-only registers (the light pen, the collisions, the interrupt flags) show their values
  now.
- Point at a register for its bits and "Last written before here: $D020 = $00 on line 225, cycle 62, by sta $d020 at
  $0810". A click keeps it shown.

Drag the box by its head. It stays while you step and hides while the program runs. `Esc` or **×** closes it.

### The sprite view

With **Sprites** on, each sprite the VIC-II drew in the frame has a box, with its number (0–7) in its own colour. A
sprite shown several times in one frame (a multiplexer) has a box each time. Point at a box: "Sprite 1 · X 160 ($0A0),
Y 80 ($50) · pointer $C0: $3000-$303E · 48×21 pixels · colour 2, twice as wide". The boxes are in the large view too.

### The cycle view

With **Cycles** on, the screen shows the whole frame instead of the picture alone: all 63 cycles of all 312 raster
lines, with the blank parts round the picture, where the sprites' data is fetched and most interrupts begin. A cycle is
eight pixels wide and one line high, where the beam was in it. The numbers over the frame are the cycles (0–62, as
VICE counts them; a timing chart that counts 1–63 has each one a number higher).

<!-- shot: debugger-cycles
setup: window 1920 × 1000; the showcase demo loaded; Debug in the whole C64 (Ctrl+F5); Cycles switched on in the C64 screen's Views; Continue, two seconds, Pause; the pointer on cycle 20 of raster line 91 (a bad line)
area: the C64 screen with its head and the load timeline
callouts:
1. the row of cycle numbers over the frame
2. the framed cycle under the pointer
3. the box of what happened in that cycle
4. the row of colours under the frame
-->
![The C64 screen with the cycle view on: the whole frame with a coloured cell for each cycle, and the box of the cycle under the pointer](images/debugger-cycles.png)

1. **Cycle numbers** — the 63 cycles of a line, from 0.
2. **The cycle under the pointer** — framed; a bad line here, where the CPU is stopped.
3. **What happened in it** — a row each for the CPU, the two halves of the VIC-II's cycle, its logic and BA.
4. **The colours** — what each one is, and how much of the frame it has.

Each cycle has the colour of what the CPU did in it:

| Colour | The CPU |
|---|---|
| Green (**main**) | Ran the main program. |
| Amber (**IRQ**) | Ran an IRQ's routine. |
| Purple (**NMI**) | Ran an NMI's routine. |
| Red (**bad line**) | Was stopped by the VIC-II, which read the screen's 40 characters (cycles 11–53 of a bad line). |
| Cyan (**sprites**) | Was stopped by the VIC-II, which read a sprite's data. |
| White (**taken**) | Took an interrupt: the seven cycles before its routine. |

Every other instruction is a little stronger, so you can count an instruction's cycles, and a cycle that writes is
stronger still. The row under the frame says how much of the frame each colour has. Stopped, the frame is this frame's
up to the beam and the frame before's from there on, fainter.

Point at a cycle for what happened in it:

- **Cycle** — the line and the cycle.
- **CPU** — the instruction, its address and source line, which of its cycles this is and what it does ("sta $d020 at
  $0810 (main.asm line 4): cycle 4 of 4, writes"), or that the VIC-II holds the CPU and what it waits to go on with.
- **VIC ϕ1** and **ϕ2** — what is on the bus in each half of the cycle: a character's pixels (g-access), the screen's
  byte and its colour (c-access), a sprite's pointer (p-access) or data (s-access), the memory refresh, or the CPU's own
  half.
- **VIC** — what the chip's logic does in the cycle: its counters (VC, VCBASE, RC, VMLI), the border's flip-flops, a
  sprite's DMA switched on or off and its counters (MC, MCBASE).
- **BA** — high (the CPU runs) or low, and for what.

`Ctrl`+click a cycle to see its instruction in the code. The view is in the large screen too.

The C64 keeps the cycles only while **Cycles** is on, so they are there from the next step or run. A run in **Turbo**
is about a third slower with it on.

### A breakpoint on the picture

You can stop the run when something is printed or drawn in a part of the screen, without knowing where in memory it
comes from:

1. Open **Views** and switch on **Watch a square**. The box closes and the head shows **Click a square**.
2. Click the screen: the 8 × 8 square under the pointer is watched, and the marking ends. Squares in the border can be
   watched too. To watch another square, switch **Watch a square** on again.
3. Run the program.

To stop marking without watching a square, click **Click a square** in the head. To take a square away, mark it again
(a click on a watched square removes it), or remove its row in the Breakpoints tab.

When something writes a byte the square is drawn from, the run stops after that instruction: "Stopped after l_0812+3
($0815) wrote $39 to $0427, the screen's byte of its character in the square at column 39, row 0: it was $20". The
square is lit.

Watched squares are in the Breakpoints tab (kind `screen`), where **Stops** has **at the write** (the default),
**when drawn** (when the picture in it changes, checked as the frame ends) or **never (watched)**. The frame of a square
is red when it stops at the write, yellow when it stops when drawn, and dashed when it is off or only watched. Up to 64
squares can be watched. The palette has "Debug: watch a square of the C64 screen", and the Cheats tab has **Watch a
square of the screen**.

### A picture of the screen

The camera in the screen's head saves the picture. Its menu, "Save the picture of the screen as":

| Entry | What you get |
|---|---|
| **Image as shown here (.png)** | The picture as the screen shows it. |
| **Koala Painter picture, multicolour (.kla)** | A multicolour bitmap picture. |
| **Art Studio picture, hires (.art)** | A hires bitmap picture. |
| **Bitmap as raw bytes, … (.bin)** | The bitmap's bytes (hires or multicolour). |
| **Bitmap with its load address $2000, … (.prg)** | A file to load on a C64. |
| **Kick Assembler source, .byte rows, … (.asm)** | The data as source. |

A C64 format can hold fewer colours than the picture has; the menu then says how many pixels differ. The file name
suggested is like `c64screen_20261216_141500.png`.

### Several disks and tapes

With two or more disks (or tapes) mounted, a bar over the screen has a button for each ("Disk 1: name") and **Next**.
Click a disk to put it into drive 8, as a hand would when the program asks for the next side. `Alt+N` puts in the next
disk and `Alt+Shift+N` the one before. Mounting disks is in [Opening programs, disks and tapes](02-opening-files.md).

## The load timeline

Under the C64 screen, the load timeline shows what the disk drive and the datasette have done since the run started.
It is on by default in the whole C64; **Timeline** in the screen's **Views** switches it.

<!-- shot: debugger-timeline
setup: window 1920 × 1000; Quick work; fixtures/d64/fast-load.d64 mounted and BOOT opened from the Explorer's Disk; Debug in the whole C64 (Ctrl+F5); C64 + drive in the debugger's bar; Continue until the fast loader has brought FAST (1000 bytes at $4000) and the run is five seconds long, Pause; $0500 typed into the drive column's Breakpoints field; the pointer on a sector of FAST in the Disk 8 lane
area: the live code, the drive's code column, the Registers panel and the C64 screen with the load timeline under it
callouts:
1. the KERNAL lane of the timeline
2. the Disk 8 lane
3. the drive's CPU lane
4. the Memory lane
5. the Screen lane
6. the hover tag over the timeline
7. the drive column's head, with Step
8. the drive column's Breakpoints row
-->
![The load timeline under the C64 screen after a fast loader has loaded a file, with the tag of a sector it read, and the drive's code in its column](images/debugger-timeline.png)

1. **KERNAL** — the KERNAL's LOAD, SAVE and OPEN calls, with the file names.
2. **Disk 8** — the motor, the LED, the track, the sectors read, the bus's talk.
3. **CPU** — what the drive's CPU ran: its own code, its DOS, or nothing.
4. **Memory** — where the loaded bytes went.
5. **Screen** — the C64's screen once a second.
6. **Tag** — what happened at the time under the pointer.
7. **Drive 8** — where the drive's CPU is, and **Step** for the drive alone.
8. **Breakpoints** — the breakpoints in the drive's code.

### The lanes

| Lane | What it shows |
|---|---|
| **KERNAL** | The KERNAL's LOAD, VERIFY, SAVE and OPEN calls with their file names. Click a LOAD to see its address in the code. |
| **Disk 8** | The motor (blue), the LED (red), the track the head is on (yellow), the sectors read in the colour of their file, the bytes read and written, and the talk on the serial bus (cyan). |
| **CPU** | Under Disk 8: what the drive's CPU ran (the tag calls it "Drive CPU"). The drive's own code (code a loader sent it) is orange, the disk controller green, the serial bus turquoise, the rest of the DOS purple, idle faint. |
| **Tape** | The datasette's motor, the pulses read, and the stretches of tape in the colour of their file. |
| **Memory** | Where in memory the bytes from the disk or tape went, in the file's colour. Click to see the address in the listing (or in Memory). |
| **Screen** | A small picture of the screen each second. Point at the lane to see the screen as it was then. |

A change of disk or tape is a dashed line across the lanes.

### Moving around

- The mouse wheel zooms, a drag moves, a double-click shows the whole run.
- Point anywhere for a tag with the time and what happened, such as `4.66 s · LOAD "PART2",8,1 $c000–$c260 (2.5 s) ·
  Disk: motor on…`.
- Click the orange code in the CPU lane to see the drive's own code that ran then, with how often each part ran,
  and **Copy** it.

### The disk map

Switch on **Disk map** in **Views** for a map of the disk under the timeline: the tracks and sectors in a grid. It has
two modes: each sector in the colour of its file, bright where the drive read it; or the sectors read coloured by when
they were first read, from the first (violet) to the last (yellow). A white dot marks a sector read more than once.
Click a sector to mark its read on the timeline with a yellow band. With several disks there is a button for each.

The disk map shows a loader's pattern at a glance: the order it reads a file in, and sectors it reads that no file
lists.

### Stopping on a load

Right-click the timeline to stop the run on a load. The menu, "Stop the run", offers what fits the place you clicked:

- **At the next KERNAL LOAD**, and **At the next KERNAL LOAD of "NAME"**.
- **When the KERNAL's LOAD of "NAME" returns**.
- **When the drive reads "NAME"** and **When the drive has read all of "NAME"**.
- **When the drive reads track T, sector S**.
- **When the tape plays "FILE"** and **At the end of "FILE" on the tape**.

The stops on what the drive reads work with fast loaders too, since they watch the drive itself. When one stops the run, a
message says why: "Stopped: the drive reads "PART2", block 1 of 3 (track 1, sector 10)". They are listed in the
Registers panel under **Stops on loads**. They are not saved with the project, but they are kept for the next Debug
while the window is open.

The same menu has **Set the C64 back to X s** and **Going back in time (Rewind)**.

## Going back in time

With **Rewind** and the **Timeline** on, the whole C64 keeps its past, and the timeline takes you there:

1. Click the timeline at a time. The tag says "Click: the C64 back to this time".
2. The whole machine goes back: the CPU, memory, the VIC-II, the CIAs, the drive with its disk, the tape, a cartridge,
   and the timeline's own record.
3. What was recorded after that time stays, dimmed, with a yellow line at now ("the C64 set back to 0.50 s"). Click
   later to go forward again, or drag along the timeline to scrub through the run.
4. **Continue** replays the run from there, with the keys that were pressed then.

As soon as you do something else to the C64 (press a key, move the joystick, change the disk, freeze, change a byte or a
register), the recorded future is cut and a new one starts.

Mimir keeps up to 128 MB of the past. Older moments are thinned out and then dropped; going back further than that says
how far back the earliest time kept is. The memory-only machine has no past.

> **Note:** Breakpoints and changes to the project are not set back.

## C64 and drive side by side

A fast loader runs code in the 1541's own CPU. **C64 + drive** in the debugger's bar (or **Follow the C64's and the
drive's code side by side** in the Debug menu) shows the drive's code in a column between the code and the Registers
panel, so you see both sides at once.

The column has:

- A head: "Drive 8: $0564" and where that is (the drive's own code in RAM, or a routine of its DOS). **Step**
  (`Ctrl+Alt+F8`) runs one instruction of the drive's CPU; the C64 follows in time. **×** closes the column.
- The drive's registers `PC`, `A`, `X`, `Y`, `S` and its flags, marked when they changed.
- The drive's state: the track the head is on, the motor and the LED, and the serial bus's lines `ATN`, `CLK` and
  `DATA`, with who pulls each one low (the C64, the drive, or both).
- **Breakpoints**: the drive's breakpoints as chips (**×** removes one), and a field for an address that is not shown,
  such as a loader's code before it is sent to the drive. Type it in hex and press `Enter`.
- The drive's memory as code, with names for its VIA registers and its ROM's routines. Point at a line for how many
  times it ran.

Click the dot before a line to set a drive breakpoint: the whole C64 stops when the drive's CPU gets there, before that
instruction runs ("Stopped: drive 8 is at its breakpoint at $0536, before the instruction there runs"). Double-click a
line to run until the drive gets to it. During **Continue** both columns follow the run, with the lines that ran lit.
While the program runs, the drive's column is drawn some ten times a second and holds the lines round the drive's PC;
when the run stops, all the lines are there again to scroll through.

Drag the column's edge to change its width; double-click the edge to set it back.

Drive breakpoints are in the Breakpoints tab (kind `1541`) and are saved with the project. The drive has no conditions,
no stops on memory, and no Over or Out. Without Rewind, a drive breakpoint can be reported a little late.

A run with no disk in drive 8 has no drive: the column says so. Mount a disk image to have one.

## A cartridge in the expansion port

The whole C64 can have a cartridge in its expansion port while it runs your program: a freezer such as Action Replay
or Super Snapshot, a fast loader, a utility. Use it to freeze a game and look at it with the cartridge's own monitor, or
to load with the cartridge's fast loader.

### Attaching a cartridge

1. Click the arrow beside **Debug** (or **Cartridge** in the C64 screen's head) and choose **Attach a cartridge…
   (.crt: an Action Replay, a fast loader)**.
2. Pick a `.crt` file.

The cartridge stays attached: for the next runs, for other projects and after Mimir restarts. **X: detach it** takes it
out; **Attach X again** puts the last one back. Attaching or detaching while a run is on starts the run again.

A cartridge of a kind Mimir's C64 does not have cannot be attached; the message names the kind, and VICE can run it.

### Start the program at READY

With **Start the program at READY (past the cartridge's start menu)** ticked (the default), Mimir takes the C64 to
`READY.` past the cartridge's own start menu and starts the program there. It presses the key the cartridge's menu needs
(`F3` for Action Replay, `F7` for Super Snapshot V5, and otherwise tries the usual keys). The note in the debugger's bar
says what was done, for example "the whole C64: RUN typed at READY, Action Replay V5 (…) attached, F3 pressed in its
start menu".

Untick it to start the C64 from the cartridge's reset and leave everything to you: nothing is typed, and Debug from the
cursor is not offered.

When the run is in the cartridge's ROM, the where-chip says **ROM** and "the cartridge attached". The Registers panel
says which bank the cartridge shows and its mode, for example "the cartridge shows bank 2, 8K mode".

### Freeze

With a freezer attached, **Freeze** in the debugger's bar (and in the **Cartridge** menu) presses its freeze button.
The CPU takes the interrupt after the current instruction and the cartridge's menu comes up on the screen. If the run is
stopped, the next Step goes into the cartridge's routine. The panel says "frozen" until the cartridge's software ends
the freeze.

### Cartridge projects

A project made from a `.crt` file is a cartridge itself. It always runs in the whole C64, in the expansion port, from
the C64's reset: the Debug menu has **Debug from the C64's reset** and **Debug and run to the cursor** (`Ctrl+F10`)
instead of the other starts, and no cartridge can be attached beside it. The listing shows the bank the code runs in.

## The Assembler's debugger

An Assembler project debugs the program you write with the same debugger and the same whole C64: the bar, the keys, the
C64 screen with its views, running backwards, the load timeline, snapshots, the drive's code and cartridges all work the
same. What it adds (breakpoints on source lines, raster time, the profile and heat in the margin, tests of routines,
macro code, its own drive code) is in [the Assembler](10-assembler.md).

## Keys of the debugger

| Key | What it does |
|---|---|
| `Ctrl+F5` | Debug from the start. In the Analysis overview: close it and start. |
| `Ctrl+Shift+F5` | Stop debugging. |
| `Ctrl+Enter` | Continue; Pause while it runs. Run back with Backward picked. |
| `Ctrl+Alt+Enter` | Run back. |
| `F8` | Step. With no run on: set or remove a breakpoint. |
| `Alt+F8` | Back (step back). |
| `F6` | Over: over a `JSR`, and on a loop's branch the rest of the loop. |
| `Alt+F6` | Back over. |
| `Shift+F6` | Out. |
| `Alt+Shift+F6` | Back out. |
| `Ctrl+F10` | Run to the cursor; with no run on, Debug and run to the cursor. |
| `Ctrl+F8` | Set or remove a breakpoint while a run is on. |
| `Shift+F8` | Watch or stop watching the address at the cursor. |
| `Ctrl+Alt+F8` | Step the drive alone. |
| `Ctrl+Alt+B` | The Breakpoints tab. |
| `Ctrl+F9` | Take a snapshot. |
| `Ctrl+Shift+F9` | Set the C64 back to the snapshot taken last. |
| `Alt+N` / `Alt+Shift+N` | The next / previous disk into drive 8. |
| `Shift+click` on the C64 screen | Run to that raster line (while the run is stopped). |
| `Ctrl` + mouse wheel on the C64 screen | Zoom the screen. |
| `Esc` | Close the VIC registers box, the large screen or the Views box. On the C64 screen: RUN/STOP. |

With **Backward** picked, `F8`, `F6` and `Shift+F6` go backwards without `Alt`. Every key of the app is in
[Keyboard shortcuts](15-keyboard.md).

Scripts can drive the debugger too: set breakpoints, step, read memory and take snapshots. See
[the scripting guide](../scripting.md).
