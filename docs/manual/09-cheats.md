# Cheats

The **Cheats** tab is a mode for finding cheats in a game: unlimited lives, energy that never runs out, a clock that
stands still, sprites that never collide. It uses the methods crackers and the trainer finders of freezer cartridges
have always used. You search the game's memory while you play, until only the byte that holds the lives is left; Mimir
then lists the instructions that write that byte and offers what to write over them so that the count stays. Mimir also
reads the game's code by itself and lists the bytes that look like lives, energy and time.

A cheat you make is switched on and off while the game runs in Mimir's debugger, kept in the project, copied as the
`POKE` lines magazines printed, or written into the program's files as a patch, so that the built program has it.

## Opening the Cheats tab

Open the tab in one of two ways:

- the menu on the arrow beside **Debug** in the listing's tab row: **Find cheats in the game (the Cheats tab)**;
- the command palette: **Cheats: find cheats in the game**.

The tab then stays in the tab row, and it is always there when the project has cheats. Assembler projects have no
Cheats tab.

The tab works on top of [Mimir's debugger](08-debugger.md): the game runs in the whole emulated C64, the debugger's bar
is above the tab, and the C64 screen is beside it. You play the game on that screen: click it to give it the keys, and
choose **Joystick 2** in the screen's head to play with the arrow keys and Right Ctrl as the fire button.

<!-- shot: cheats-tab
setup: the small lives game of e2e/cheats.spec.ts (GAME) saved as lives.prg and opened; the command palette's "Cheats: find cheats in the game"; Start the game; The number shown is 3, Search; a life taken (/usr/bin/bash830 set to 01 in The code that writes …); The number shown is 2, Search; the row $082f clicked
area: the whole window
callouts:
1. the status line at the top of the tab
2. Watch a square of the screen
3. the head of the pane Search the memory
4. the head of the pane Found in the code
5. the head of the pane The code that writes …
6. the head of the pane Cheats
7. the debugger's bar
8. the C64 screen
-->
![The Cheats tab while the game runs: the search has left a few bytes, the lives' byte is looked at, the C64 screen is beside the tab](images/cheats-tab.png)

1. **The status line** — whether the game runs, and how. **Start the game** starts it; when the run is stopped,
   **Continue** (`Ctrl+Enter`) lets it go on.
2. **Watch a square of the screen** — a breakpoint on the picture, for a number that is only seen on the screen. See
   [Watching a square of the screen](#watching-a-square-of-the-screen).
3. **Search the memory** — the freezer's way: search as the number on the screen changes.
4. **Found in the code** — what reading the code alone finds: counts that look like lives, energy or time, and the
   reads of the collision registers.
5. **The code that writes …** — the instructions that write the byte you look at, each with what can be written over
   it.
6. **Cheats** — the cheats of the project, switched on and off.
7. **The debugger's bar** — Pause, Step, Stop and the rest. See [the debugger](08-debugger.md).
8. **The C64 screen** — where you play the game.

## A first cheat: unlimited lives

This is the common way, as a freezer's trainer finder does it. Say the game shows three lives.

1. Press **Start the game**. The game runs on the C64 screen beside the tab.
2. In **Search the memory**, choose **The number shown is**, type `3` and press **Search**. Mimir reads the whole memory
   as it is at that moment (the game runs on) and keeps the bytes that could hold a 3. In a real game thousands are
   left.
3. Play until you lose a life. Search again for `2`. Then lose another and search for `1`. The line above the list
   shows the steps: *the number shown is 3: 1,284 → the number shown is 2: 3 → the number shown is 1: 2*.
4. When few bytes are left, click the one that looks right (its name from the listing helps). **Freeze** on its row is
   the quick test: the byte is written back every frame, and the lives on the screen should stop going down.
5. With the byte chosen, **The code that writes …** lists the instructions that write it. Play on until you lose a
   life: the instruction that took it is marked *ran ×1*.
6. Press **Unlimited**. Mimir makes the cheat from the best recipe for every instruction that counts the byte down, and
   switches it on. Lose a life to see it work.
7. Keep it: it is in the project's **Cheats** list. **POKEs** copies it as POKE lines, and **Make a patch** writes it
   into the program's files.

## Searching the memory

Each **Search** reads the C64's 64 KB of RAM as it stands at that moment, while the game goes on running, and keeps the
bytes that pass the test. The next search tests only those. The search reads the memory of a running game, so start
the game first; before that, the pane says how the search works.

<!-- shot: cheats-search
setup: as for cheats-tab, without the row clicked
area: the pane Search the memory
callouts:
1. the size choice 8 bits
2. the choice What to search for
3. the Value field
4. Search
5. Undo (New search beside it)
6. the line with the bytes left and the steps of the search
7. the heading Holds it
8. Freeze on the row of $082f
-->
![The pane Search the memory after two searches, for 3 and then for 2: a few bytes are left](images/cheats-search.png)

1. **8 bits** / **16 bits** — search for bytes, or for values of two bytes. See [8 bits or 16 bits](#8-bits-or-16-bits).
2. **What to search for** — the test. See the table below.
3. **The value** — for the tests that need a number: `3`, `$03`, or a name of the program.
4. **Search** — reads the memory now and keeps what passes.
5. **Undo** takes the last search back (every step is kept); **New search** starts over with every byte.
6. **What is left** — how many bytes, and each search with how many it left.
7. **Holds it** — how the byte holds the number shown: *as shown*, *one less than shown* (counted from 0), *one more
   than shown*, *as its digit* (the character `0`–`9`) or *in BCD*. After that, a byte has to hold the number the same
   way in every search.
8. **Freeze** holds the byte at its value; **×** takes it out of the list (not this one).

### The tests

| Test | Keeps |
|---|---|
| **The number shown is** | The bytes that hold the number on the screen: as it is, one less, one more, as its digit, or in BCD. |
| **Any value (start)** | Every byte, as it is now. For what is not shown as a number: an energy bar, a timer. |
| **Decreased**, **Increased** | Lower or higher than at the search before. |
| **Changed**, **The same** | Another value, or the same value, as at the search before. |
| **Decreased by**, **Increased by** | Changed by exactly this much since the search before. |
| **Is**, **Is not**, **Is below**, **Is above** | Compared with a value, now. |

The tests that compare with the search before are offered once a search has started. After **Any value** the choice
moves on to **Decreased** by itself.

For something the game does not show as a number, start with **Any value (start)**, then search with **Decreased**
each time the bar has gone down, and **The same** while nothing happened.

### The list of bytes left

The list shows the first 200 bytes the search has left, with these columns:

| Column | Shows |
|---|---|
| **Address** | The address, with the listing's name for it. A click shows what writes it. |
| **Now** | The value now, in hex and as a number. Click it to change the byte in the running game. |
| **Then** | The value at the search before. |
| **First** | The value at the first search. |
| **Holds it** | How it holds the number shown, and how many instructions were seen writing it (*· 2 writers*). |

With 64 bytes or fewer left, the run notes every instruction that writes one of them, also one that writes through an
index or a pointer. Until then the pane says to play on and search again.

When nothing is left, the game keeps the number another way. Take the last search back with **Undo** and try
**Decreased** or **Changed** instead, or start a **New search** for 16 bits: the number may be in two bytes.

### 8 bits or 16 bits

Most counts (lives, energy, bombs) are a byte. A number that goes above 255 (a score, money, a clock) is in two bytes:
choose **16 bits** before the first search. A search keeps the size it started with; **New search** lets you choose
again.

With 16 bits, Mimir keeps **pairs of bytes** beside each other, and a pair passes when its value does, with the low
byte first (as the 6510 keeps its addresses) or the high byte first. **The number shown is** (0–65535) also tries the
number as four BCD digits (up to 9999). **Holds it** then says *low byte first*, *high byte first* or *low or high
byte first* (while both still fit), with *in BCD* when that is what is left.

A row shows the pair as `$0840-$0841`, its value as four hex digits (a click sets both bytes) and the number.
**Freeze** holds both bytes. The pairs overlap, so after a few searches the neighbouring pair is often still there too;
it goes once the value has changed a few times.

## The code that writes a byte

The pane **The code that writes …** is about one byte: the one you clicked in the search's list, a count from
**Found in the code**, or an address you type in the field (`$0a00` or a name) and **Look** at.

<!-- shot: cheats-code
setup: as for cheats-search, then a life taken again and The number shown is 1, Search; the row $082f clicked; Unlimited
area: the panes The code that writes … and Cheats
callouts:
1. the field Address to look at
2. the value of the byte now
3. Unlimited
4. Freeze
5. the line of dec $082f with its ran ×n mark
6. the recipe Never counted down under it
7. the cheat in the Cheats list
8. POKEs of the cheat
-->
![The code that writes the lives byte, with its recipes, and the cheat made from it in the list](images/cheats-code.png)

1. **Address to look at** and **Look** — look at any address.
2. **The value now** — click it to change the byte in the running game.
3. **Unlimited** — makes the cheat that keeps the count. See [Unlimited and Freeze](#unlimited-and-freeze).
4. **Freeze** holds the byte at its value. **Stop when written** stops the run before an instruction writes the byte:
   the instruction is then the next to run. It is a watchpoint, listed with the
   [breakpoints](08-debugger.md). A click again takes it away. **Memory** shows the byte in the Memory tab.
5. **An instruction that writes it** — its address (a click shows it in the listing) and the instruction.
   *ran ×n* says that the run saw it write the byte this many times; *indexed* that it writes through an index or a
   pointer, so it may write other bytes too.
6. **The recipes** — what can be written over the instruction so that the count stays. A click makes it a cheat and
   switches it on. *to be tried* marks a recipe that may change what the code after it reads (a register or a flag).
7. **The cheat** — in the project's list. See [The cheats of the project](#the-cheats-of-the-project).
8. **POKEs** and **Make a patch** — the cheat copied as POKE lines, or written into the files.

The instructions are of two kinds: those **seen** writing the byte in the run, and those the **code** has (stores to the
byte's address). Mimir reads the code from the memory as it stands: what ran and where it leads, and the listing's
instructions that are still in memory, so an unpacked or loaded game is read as it is. Without a run, the listing's
code is read.

Stores through an index whose table lies just below the byte (`sta table,x`) might reach it. A real game has dozens of
them near any address, so they are listed only on request: **Show n indexed stores that may reach it**.

When no instruction is known yet, play until the byte changes: the run notes what writes it.

### The recipes

Mimir offers the recipes a cracker would try, the best first:

| The instruction | Recipe | What it does |
|---|---|---|
| `DEC`/`INC` with `BPL`/`BMI` after it | **Never counted down** (or up) | A `BIT` of the same byte: the count stays, and the branch still sees the value's sign. |
| `DEC`/`INC` with `BNE`/`BEQ` after it | **Never counted down** (or up) | A load of the same byte (`LDA`, `LDX` or `LDY`), into a register the code after it does not need. |
| `DEC`/`INC` with no branch after it | **Never counted down** (or up) | `NOP`s. |
| A shift or rotate | **Never changed here** | `NOP`s. |
| `SBC #n` / `ADC #n` before a store | **Nothing is taken from it** / **Nothing is added to it** | The value becomes `#0`. |
| `DEX`/`DEY`/`INX`/`INY` before a store | **Never counted down** (or up) | That instruction becomes a `NOP`. |
| `LDA #n` whose value is stored | **Starts at 9 in place of 3** | Another start value (9, `$99` or `$ff`). |
| Any store | **Never written here** | The store becomes `NOP`s. |

Pointing at a recipe's button shows why it works and what it writes, byte by byte (`$0824: ce → ad`).

### A value of two bytes

When the byte you look at is part of a pair the search left, the pane names both: **Low byte $0840** and **High byte
$0841**. Each button lists the instructions that write that byte: the low byte usually has what takes an amount off,
the high byte the borrow from the low one. **Unlimited** and **Freeze** hold the value as a whole.

## Unlimited and Freeze

There are two ways to keep a count, and the cheats list shows which a cheat is:

- **Unlimited** writes over the code. For each instruction that counts the byte down, it takes the best recipe; an
  instruction that adds to it (an extra life) and a store of another value are left alone. When nothing counts the
  byte down (a count of hits that goes up, a clock), every instruction that writes it gets its recipe. For a pair, the
  low byte is kept the same way, and of the high byte only what counts it down. This is the real cheat: it is what a
  trainer does, and it can be made a patch.
- **Freeze** holds the byte at its value: it is written back every frame of the run, as a freezer does it. The game can
  still count it down for a moment. It is the quick way to test whether a byte is the right one, and the way for a
  byte whose writers are hard to find.

When no instruction is known to count the byte down yet, **Unlimited** says so: play until the value changes, or hold it
with **Freeze**.

## Found in the code

**Found in the code** reads the game's code without running it and lists the bytes that are counted down (`DEC`,
`SBC #n` and a store, `DEX`/`DEY` and a store), leaving out the counters of loops. Each row guesses what the byte is:

| Guess | Means |
|---|---|
| **Lives?** | Set to 2–9 somewhere, counted down in at most three places, and tested (a branch on it). Listed first. |
| **Energy or time?** | Set to a value above 9 and counted down. |
| **A delay** | Counted down and set again right where it runs out: a music routine's tempo, an animation's wait. Listed last. |
| **Counted down** | Nothing more is known. A byte counted down in many places is working storage, and listed last. |

Each row shows the places that count it down, and (with the game running) its value now. Click a row to look at its
code; **Unlimited** on the row makes the cheat at once.

Above the counts are the reads of the VIC-II's collision registers (`$d01e`, sprite to sprite; `$d01f`, sprite to
background), with the recipes **No sprite hits a sprite** and **No sprite hits the background**: the code reads 0 in
place of the register, so it never sees a collision.

**Scan again** reads the code again from the memory as it is now. The longer the game has run, the more of its code is
known: a packed game has its code only after it has unpacked, a game that loads has a level's code only when it is
loaded. The ranking is a guess from the code alone; the search of the memory is what decides.

## Watching a square of the screen

Some numbers are only seen on the screen, drawn from where the game keeps them in some form the search does not find.
**Watch a square of the screen** (in the tab's head, while the game runs in the whole C64) shows the C64 screen with its
**Watch** switch on. Click the square where the number is drawn (8 × 8 pixels, a character) and play on. The run stops
after the instruction that writes the picture in that square, in the routine that draws it, and the value it draws is
read just before, from where the game keeps it: that is the byte to look at. The square is a row of the list of
breakpoints (`Ctrl+Alt+B`). See [a breakpoint on the picture](08-debugger.md).

## The cheats of the project

The **Cheats** pane lists the project's cheats, with how many are on. Each row has:

- **a switch** — on or off. Off, the game's own code comes back.
- **the name** — a click renames it (`Enter` keeps the name, `Esc` leaves it).
- **its state** — see the table below.
- **its bytes** — each address with the byte it was and the byte written (`$0824: ce → ad`), or `= 05` for a frozen
  byte. Click a value to change it, and an address to see it.
- **POKEs** — copies the cheat as POKE lines.
- **Make a patch** — writes it into the files (see below).
- **×** — removes the cheat; the game's own code comes back.

A new cheat over the same addresses as one that is on switches the other one off. Making the same recipe again
switches the old cheat on instead of making a new one.

| State | Means |
|---|---|
| **in the run** | Its bytes are in the machine's memory. |
| **being written** | It is written as the run goes on. |
| **held** | A frozen byte, written back each frame. |
| **waiting for its code** | The code it is written over is not in memory now (not unpacked or loaded yet, or another part is there). It is written as soon as the code is there. |
| **off** | Switched off. |
| **in a run** | No run: a frozen byte is held only while the game runs in Mimir's debugger. |
| **the files have the code** | No run: the code it is written over is in the project's files, so it can be made a patch. |
| **in the files** | No run: the files have its bytes already. |
| **not in the files** | No run: the game unpacks or loads that code; in a run it is written when the code is there. |

A cheat is written into the running C64's memory before every frame and every step, so it is also there when you run
backwards in the debugger. A cheat over code is written only when the code it replaces is there, so a game that unpacks
or loads its code gets the cheat when the code arrives.

### Copied as POKEs

**POKEs** on a row copies that cheat, and **Copy as POKEs** at the top of the pane copies them all, as text a freezer's
POKE screen takes and as magazines printed them:

```
REM UNLIMITED LIVES
POKE 2084,173
REM $0824: ce -> ad
```

### Made a patch

**Make a patch** is offered when the program's files have the code the cheat replaces, as it was. The cheat is
written into the files as a patch for each run of bytes it writes (named `cheat_0824`), and taken out of the cheats
list. From then on the listing, the source, the export and Build & Run have it: the built program is the game with the
cheat. The patch is listed under **Patches** in the Explorer, where it can be switched off. See
[the listing](03-listing.md) for patches.

### Kept in the project

Cheats are saved in the project file and come back when the project is opened. Every change (a cheat made, switched,
renamed, changed, removed, made a patch) is a step of the undo history: `Ctrl+Z` takes it back.

## What the Cheats tab does not do

- Values of three bytes or more. For a six-digit BCD score, search for the four digits that change.
- A number kept as a digit a byte, or a value of two bytes whose bytes are not beside each other (a table of low
  bytes and a table of high ones).
- Cheats in ROM: a cartridge's ROM cannot be written over, only RAM.
- A trainer menu in front of the game. A cheat becomes a patch, or POKEs.
