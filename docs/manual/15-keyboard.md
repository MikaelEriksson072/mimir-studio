# Keyboard shortcuts

Almost everything in Mimir has a key. This part lists them by where they work: the whole window, the listing, the
debugger, the C64 screen, the Graphics and Memory tabs, the Assembler, the screen editor, the file manager, the
scripts, SidTracker and Paint.

You do not have to learn them from here. The command palette (`Ctrl+Shift+P`) lists every command with its key, the
listing shows its own keys when you press `?`, and buttons say their key when you point at them.

## Anywhere in the window

These keys work wherever you are, unless a text field or an editor has the focus and uses the key itself. The
SidTracker tab has keys of its own instead: `F1` plays the song there, and `Ctrl+S` saves it (see
[SidTracker](#sidtracker)). So has the Paint tab (see [Paint](#paint)).

### Commands and panels

| Key | What it does |
|---|---|
| `Ctrl+Shift+P` or `F1` | the command palette: every command, with its key |
| `Shift+F1` | the scripting guide |
| `Ctrl+O` | open PRG files |
| `Ctrl+S` | save the project |
| `Ctrl+E` | export the source |
| `Ctrl+,` | Settings |
| `Ctrl+Z` | undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | redo |
| `Ctrl+J` | the bottom panel, shown or folded |
| `Ctrl+Shift+B` | the side panel, shown or folded |
| `Ctrl+B` | the bookmarks |
| `F2` / `Shift+F2` | the next / previous bookmark |
| `Ctrl+Shift+M` | search the code library |
| `Ctrl+Alt+B` | the Breakpoints list |
| `Alt+Enter` | in the Scripts tab: the script editor in full screen, and back |
| `Alt+1` … `Alt+9` | the script that has that key |
| `Esc` | closes the inspector's drawer; leaves the script editor's full screen |
| `F11` | Mimir's window in full screen, and back |
| `Ctrl+Plus` / `Ctrl+Minus` / `Ctrl+0` | zoom in / zoom out / the normal size |

### Disks, tapes and programs

| Key | What it does |
|---|---|
| `Alt+↓` / `Alt+↑` | the next / previous program of the disk or the tape |
| `Alt+N` / `Alt+Shift+N` | the next / previous disk of the set into drive 8 |
| `F9` | open VICE's quicksave snapshot |

### Building and running

| Key | What it does |
|---|---|
| `F7` | verify: assemble the source and compare it with the program |
| `F5` | Build & Run |
| `Shift+F5` | Build & Run in the external debugger |
| `Alt+F5` | Build & Run on the C64 Ultimate |
| `Ctrl+F5` | debug in Mimir |
| `Ctrl+Shift+F5` | stop debugging |

### The command palette

| Key | What it does |
|---|---|
| `↑` `↓` | move in the list |
| `Enter` | run the command picked |
| `Esc` | close the palette |

## The listing

The re-assembler's listing has single-letter keys. Press `?` to see them in a box; right-click a line for more.

### Moving around

| Key | What it does |
|---|---|
| `↑` `↓` `PageUp` `PageDown` `Home` `End` | move the cursor (with `Shift`: select) |
| `←` `→` | byte by byte in a line of data |
| `Enter` | go to the label or the jump target on the line |
| `G` or `Ctrl+G` | go to an address, or select a range |
| `Ctrl+F` | find |
| `F3` / `Shift+F3` | the next / previous line found |
| `Ctrl+↓` / `Ctrl+↑` | the next / previous block |
| `X` | the cross-references of the line |
| `F` | fold the block, or unfold it |
| `Backspace` or `Esc` | back to where you were (`Esc` first closes a box that is open) |
| `Alt+←` / `Alt+→` | back / forward |
| `Shift+click` | select from the cursor to the line clicked |
| `Ctrl` held over a line | a peek at the block: its bytes as code, or its code as bytes |
| `V` | the bytes as text, in columns beside the listing |
| `Ctrl+C` | copy the lines selected as source |

### Names and comments

| Key | What it does |
|---|---|
| `N` | rename the line's label |
| `Shift+N` | rename the label the line uses |
| `;` | a comment at the end of the line |
| `/` | a comment line above the line |
| `*` | a comment block above the line |
| `Shift+Enter` | an empty line above the line |
| `Shift+Backspace` | take away the empty line above the line |
| `Delete` | remove the comment the pointer is on |
| `B` | a bookmark on the line |

In the box where you type a name or a comment, `Enter` saves and `Esc` cancels; in a comment block, `Ctrl+Enter`
saves.

### Blocks

| Key | What it does |
|---|---|
| `C` `D` `W` `T` | mark as code, bytes, words, text |
| `U` | back to what the analysis found |
| `E` | an entry point |
| `S` | split the block at the line |
| `J` / `Shift+J` | join with the next / previous block |
| `M` | merge a range into one block |
| `L` | the block's size |
| `P` | patch the line with new code |
| `R` | relocated: the block runs at another address |
| `O` | shown at another address |

### Find

| Key | What it does |
|---|---|
| `Enter` / `Shift+Enter` | the next / previous line found |
| `Alt+C` | match case |
| `Alt+W` | whole word |
| `Ctrl+F` | select what is typed |
| `Esc` | close the find bar |

## The debugger

These keys work in the listing, the source tab, the Memory tab and the Graphics tab while you debug in Mimir, and in
the Assembler's debugger.

| Key | What it does |
|---|---|
| `Ctrl+F5` | start debugging in Mimir |
| `Ctrl+Enter` | continue |
| `F8` | step: one instruction |
| `F6` | over: a JSR runs until it returns; on a loop's branch, run until the loop ends |
| `Shift+F6` | out: run until the routine returns |
| `Ctrl+F10` | run to the line of the cursor (starts the debugger when it is not running) |
| `Ctrl+Alt+F8` | step the 1541 drive alone |
| `Ctrl+Shift+F5` | stop debugging |

### Going backwards

Hold `Alt` with a key to go back. With **Backward** picked in the debugger's direction switch, the plain keys go back
too, and so do they with `Alt`.

| Key | What it does |
|---|---|
| `Alt+F8` | step back |
| `Alt+F6` | back over a JSR |
| `Alt+Shift+F6` | back out of the routine |
| `Ctrl+Alt+Enter` | run back: continue backwards until something stops it |

### Breakpoints, watches and snapshots

| Key | What it does |
|---|---|
| `F8` (not debugging) or `Ctrl+F8` (debugging) | a breakpoint on the line, or none |
| `Shift+F8` | watch the address of the line |
| `Ctrl+Alt+B` | the Breakpoints list |
| `Ctrl+F9` | take a snapshot of the machine |
| `Ctrl+Shift+F9` | back to the last snapshot |

### The live code

| Key | What it does |
|---|---|
| `Ctrl+C` | copy the lines selected as source |
| `Ctrl+A` | select every line |
| `Esc` | select none |

## The C64 screen

Click the C64 screen in the debugger: the keys you press then go to the C64's keyboard, as VICE maps them. Letters,
digits, Space, Return and punctuation are typed as they are. `Ctrl` with a key that is not a letter or a digit
(`Ctrl+Enter`, `Ctrl+F5` …) stays the debugger's.

| PC key | C64 key |
|---|---|
| `Esc` | RUN/STOP |
| left `Alt` | C= |
| `Ctrl` or `Tab` | CTRL |
| `Home` | CLR/HOME |
| `Backspace` or `Delete` | INST/DEL |
| `Insert` | SHIFT + INST/DEL |
| `F1` `F3` `F5` `F7` | F1 F3 F5 F7 |
| `F2` `F4` `F6` `F8` | SHIFT + F1, F3, F5, F7 |
| `←` `→` `↑` `↓` | the cursor keys |

With **Joystick 2** or **Joystick 1** picked beside the screen:

| PC key | Joystick |
|---|---|
| `↑` `↓` `←` `→`, or `8` `2` `4` `6` on the number pad | the directions |
| right `Ctrl`, or `0` on the number pad | the fire button |

The C64 Ultimate's picture has keys of its own: see [C64 Ultimate](13-c64-ultimate.md).

## Graphics and Memory

### The Memory tab

| Key | What it does |
|---|---|
| `↑` `↓` `←` `→` `PageUp` `PageDown` | move (with `Shift`: select) |
| `Ctrl+C` | copy the bytes selected as a dump |
| `Ctrl+F` | the find field |
| `F3` / `Shift+F3` | the next / previous place found |
| `0` | select up to the next 0 byte |
| `Enter` | mark the bytes selected as text |
| `Esc` | select none |

In the find field, `Enter` and `Shift+Enter` go to the next and previous place, and `Esc` empties it and goes back to
the dump.

### The Graphics tab and the inspector

| Key | What it does |
|---|---|
| `Esc` | in the Graphics tab: select none |
| `Ctrl` held over a screen | the screen alone, over the tab |
| `Ctrl` + mouse wheel | with a screen alone: the screen before or after it |
| `Esc` | close the screen shown alone |
| `←` `→` `↑` `↓` | in the inspector's enlarged character or sprite: the next one |
| `Esc` | close the enlarged character or sprite |

## The Assembler

In an Assembler project's **Assembler** tab, the code editor takes most keys. Of the window's keys only `Ctrl+,`,
`Ctrl+J`, `Ctrl+B`, `F1`, `Shift+F1`, `Ctrl+Shift+P`, `Ctrl+Shift+M` and `Ctrl+Alt+B` work there.

### Running and debugging

| Key | What it does |
|---|---|
| `F5` | Run: build and run |
| `Ctrl+Enter` | Run; while debugging, Continue |
| `Shift+F5` | run in the external debugger |
| `Alt+F5` | run on the C64 Ultimate |
| `Ctrl+Shift+B` | build |
| `Ctrl+S` | write the files |
| `F8` | Debug; while debugging, Step |
| `F6` / `Shift+F6` | over (on a loop's branch: the loop to its end) / out |
| `Alt+F8` / `Alt+F6` / `Alt+Shift+F6` / `Ctrl+Alt+Enter` | back / back over / back out / run back |
| `Ctrl+Alt+F8` | step the drive alone |
| `Ctrl+F9` / `Ctrl+Shift+F9` | a snapshot / back to the last snapshot |

Click left of a line number for a breakpoint.

### Tabs and the editor

| Key | What it does |
|---|---|
| `Ctrl+Tab` or `Ctrl+PageDown` | the next tab |
| `Ctrl+Shift+Tab` or `Ctrl+PageUp` | the previous tab |
| `Ctrl+F4` | close the tab |
| `Ctrl+\` (`Ctrl+§` on a Nordic keyboard) | split the editor |
| `Ctrl+F2` | bookmark the line |
| `Alt+F2` / `Alt+Shift+F2` | the next / previous bookmark |
| `Shift+Alt+F` | format by the rules |
| `F12` | go to the definition |
| `Shift+F12` | the references |
| `F2` | rename a name everywhere |
| `Ctrl+Shift+O` | go to a name of the file |
| `Ctrl+Space` | the suggestions |
| `Tab` | take the grey text suggested |
| `Ctrl+.` | the light bulb's fixes |
| `Ctrl+F` / `Ctrl+H` | find / replace |

The rest are the code editor's usual keys: `Ctrl+/` comments lines, `Alt+↑` and `Alt+↓` move lines, `Ctrl+D` selects
the next match, and so on.

### The file list

| Key | What it does |
|---|---|
| `↑` `↓` | move |
| `→` / `←` | open a folder / close it, or go to the folder above |
| `Enter` | open the file (`Ctrl+Enter`: in the split) |
| `F2`, `Delete` or the Menu key | the row's menu |
| `Ctrl+click`, `Ctrl+Space` | select the row too, or leave it out |
| `Shift+click`, `Shift+↑` / `Shift+↓` | select the rows from the last one clicked |
| `Ctrl+A` | select all |
| `Delete` with rows selected | delete them all (asks first) |
| `Esc` | select none |

## The screen editor

| Key | What it does |
|---|---|
| `D` `L` `B` `F` `T` `S` | the tools: Draw, Line, Box, Fill, Type, Select |
| `G` | the grid, on or off |
| `R` | reversed typing, on or off |
| `Ctrl+Z` | undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | redo |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | copy / cut / paste |
| `Ctrl+A` | select the whole screen |
| `Delete` or `Backspace` | clear what is selected |
| `Ctrl+S` | apply (or insert) the screen |
| right-click or `Alt+click` | pick the character and the colour of a cell |
| `Esc` | one step back: a menu, a paste, the Type tool, a selection; then closes the editor |

With the **Type** tool: the characters typed go into the cells, `←` `→` `↑` `↓` `Home` `End` move, `Enter` goes to
the next row, `Backspace` and `Delete` take a character out.

## The file manager

| Key | What it does |
|---|---|
| `Tab` | the other side |
| `↑` `↓` | move (with `Shift`: mark the rows on the way) |
| `PageUp` `PageDown` | 15 rows |
| `Home` `End` | the first, the last row |
| `Enter` | into a folder, an image or a sub-directory; a program, a source or a `.sid` opened in Mimir; a picture converted |
| `Backspace` | up one level |
| `Insert` or `Space` | mark the row, and move down |
| `Ctrl+A` | mark every row |
| `F2` | rename |
| `F5` | copy to the other side |
| `F6` | move to the other side |
| `F7` | a new folder (in a D81: a sub-directory or a partition) |
| `F8` or `Delete` | delete |
| `Alt+F5` | pack with Brokkr |
| `Alt+F9` | unpack with Sindri |
| `Alt+F6` | convert pictures to C64 pictures, sprites or characters |
| `Ctrl+R` | read the place again |
| `Ctrl+L` | go to a path |
| `=` | go to the place the other side is in |
| `Ctrl+Shift+C` | copy the path of the place |
| `Ctrl+D` | a favourite, or no longer one |
| `Esc` | close the dialog, or the window |
| `Ctrl+click` / `Shift+click` | mark a row / the rows up to it |
| drag to the other side | copy (with `Shift`: move) |

In the filter field, `Esc` empties it and `Enter` or `↓` goes back to the list.

### Directory art

| Key | What it does |
|---|---|
| `↑` `↓` | the entry above or below |
| `Alt+↑` / `Alt+↓` | move the entry up / down |
| `Delete` | remove the line (in the list of entries) |
| `Enter` | from the list to the name's cells |
| `←` `→` `Home` `End` | move in the cells |
| `Backspace` / `Delete` | take a character out (in the cells) |
| a letter / `Shift` + a letter | the capital / the graphics character on the key |
| `Shift+Space` | the shifted space (`$a0`) |
| `Ctrl+Z` | undo |
| `Esc` | back to the file manager |

## Scripts

| Key | What it does |
|---|---|
| `Ctrl+Enter` | Run; while debugging, Continue |
| `F8` | Debug, then Step |
| `F6` / `Shift+F6` | Over / Out, while debugging |
| `Shift+F1` | the scripting guide on the word at the cursor |
| `Ctrl+.` | on a store: write it into a scratchpad too |
| `Ctrl+Space` | the suggestions (`Tab` takes one) |
| `Alt+Enter` | the script editor in full screen, and back |
| `Alt+1` … `Alt+9` | the script that has that key |
| `Ctrl+Z` | take back a run, an edit or a deleted script |

On the scripts dashboard, letters typed go to the search, `↓` `↑` pick a row, `Enter` opens or adds it and `Esc`
empties the search. In the guide's search, `Enter` goes to the first place found and `Esc` clears it. `Esc` closes the
Scratchpads window. See [Scripts](14-scripts.md) and [the scripting guide](../scripting.md#g-keys).

## SidTracker

With the SidTracker tab shown, the keys are the tracker's wherever the focus is. Of the window's own,
`Ctrl+Shift+P` (the command palette), `Shift+F1`, `Ctrl+Shift+M`, `Ctrl+B`, `Ctrl+Shift+B` and `Ctrl+,` work there.
`F5` and `F9` do nothing. The strip **Shortcuts** at the right edge shows the keys
[beside the song](17-sidtracker.md#the-shortcuts-beside-the-song).

| Key | What it does |
|---|---|
| `Z` `S` `X` `D` `C` … `M`, `Q` `2` `W` `3` `E` … `P` | play notes, the second row an octave up |
| `,` / `.` | an octave down / up |
| `Space` | play, stop (in the piano roll: the scene, or the part of it you picked, round and round; in Live: where a clip would start; twice: at once) |
| `F1` / `F2` | play from the start / from the scene (in Edit and the piano roll) |
| `Shift+Space` | play from the cursor (in Edit) or from the line (in the piano roll) |
| `Ctrl+Space` | play the scene round and round; in Live, on or off that the song goes on by itself |
| `F3` / `Shift+F3` | the next / previous view: Edit, Piano roll, Live |
| `F4` | Write notes, on or off; in Live, record the set |
| `F6` | to the bar; in Live, write what you play |
| `F7` | in the piano roll and in Live, the instrument shown or folded |
| `F8` | in Edit and the piano roll, follow the song as it plays, or stay |
| `Shift+1` … `Shift+4` | mute a channel (to `Shift+7` with two SIDs) |
| `Ctrl+1` … `Ctrl+4` | hear only that channel |
| `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | open / save / save the song as |
| `Ctrl+E` | export the song |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | undo / redo |

The keys of the patterns, the piano roll, the scenes, the pads and the designer are in
[SidTracker's own table](17-sidtracker.md#keys).

## Paint

With the Paint tab shown, the keys are Paint's wherever the focus is. Of the window's own, `Ctrl+Shift+P` (the command palette),
`Shift+F1`, `Ctrl+Shift+M`, `Ctrl+Shift+B` and `Ctrl+,` work there. `F1` shows all of Paint's keys, with a search.

**The tools.** A key held is its tool for as long as you hold it. A key with two tools goes to the next when it is pressed again.

| Key | Tool | Key | Tool |
|---|---|---|---|
| `B` | Brush | `T` | Text |
| `E` | Eraser | `K` | Cell colour |
| `A` | Spray | `I`, or `Alt` held | Pick a colour |
| `D` | Shade | `S` | Clone stamp, Smear |
| `G` | Fill, Gradient | `M` | Select, Lasso |
| `L` | Line, Curve | `W` | Wand |
| `R` | Rectangle | `V` | Move and turn |
| `O` | Ellipse | `H`, or `Space` held | Hand |
| `P` | Shapes | `Z` | Zoom |

**Drawing and colours**

| Key | What it does |
|---|---|
| `Q` | the quick wheel with the tools and the colours, where the pointer is |
| `1` … `8` / `Shift+1` … `Shift+8` | the first colour: one of the first eight / one of the last eight |
| `0` | nothing as the first colour: see-through |
| `X` / `Shift+X` | the two colours change places / draw with both of them mixed |
| `[` / `]`, `Alt` and the wheel | a smaller / a larger tip |
| `Shift` / `Ctrl` held | a line level, a shape even / from its middle |
| `Y` / `Shift+Y` | mirror left and right / up and down |
| `Shift+T` | draw over the edges |
| `Esc` | leave what is begun; then let go of what is selected |

**What is selected**

| Key | What it does |
|---|---|
| `Ctrl+A` / `Ctrl+D` / `Ctrl+Shift+I` | all / nothing / all but what is selected |
| `Shift+M` | keep to the C64's cells |
| `↑` `↓` `←` `→` | move it a pixel (with `Shift` eight); with nothing selected, move the view |
| `Enter` | put it down where it is |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | copy / cut / paste |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | copy as it is seen, all layers / paste where it was |
| `Delete` / `Ctrl+Enter` | clear it / fill it with the first colour |
| `Shift+H` / `Shift+V` | flip it across / upside down |
| `Shift+R` / `Ctrl+Shift+R` | turn it right / left |
| `Ctrl+B` | a brush of it |

**Layers and frames**

| Key | What it does |
|---|---|
| `Shift+N` / `Ctrl+J` / `Ctrl+E` | a new layer / copy the layer / merge it with the one under it |
| `PageUp` / `PageDown` | the layer above / below (with `Ctrl`: move this one there) |
| `Shift+P` / `Shift+S` | point out where the layer's sprites are / the frame round them |
| `F` / `Shift+F` / `Shift+Delete` | a new frame, a copy of this / an empty one / delete the frame |
| `,` / `.` | the frame before / after (with `Shift`: the first / the last) |
| `Enter` | play, stop |
| `U` | onion skin |

**The picture and the view**

| Key | What it does |
|---|---|
| `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | new / open / save / save as |
| `Ctrl+Shift+E` / `Ctrl+P` | export / the palette |
| `F5` / `Alt+F5` | show it in VICE / on the C64 Ultimate |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | undo / redo |
| the wheel, `+` / `-` | closer / further away |
| `Home` / `Shift+Home` | all of the picture / what is selected |
| `C` / `Shift+C` | lines between the cells / between the pixels |
| `Shift+B` / `Shift+K` / `Shift+J` | the border shaded / the marks for too many colours / how many colours each cell has |
| `N` / `J` | as it was drawn / as on a TV |
| `§` | the picture alone, and back |

## Lists and dialogs

### Menus

The menus of the title bar (**File**, **View**, **Tools**, **Help** and the project button's), the right-click menus and the
others:

| Key | What it does |
|---|---|
| `↑` `↓` `Home` `End` | move |
| `→` or `Enter` | into a submenu |
| `←` | out of a submenu; on a menu of the title bar, the menu to the left |
| `→` on a menu of the title bar (not on a submenu's item) | the menu to the right |
| `Enter` or `Space` | choose |
| `Esc` | out of a submenu, then closes the menu |

### The Breakpoints list

| Key | What it does |
|---|---|
| `↑` `↓` `Home` `End` | move |
| `Enter` | go to the breakpoint |
| `Space` | switch it on or off |
| `F2` | its name |
| `Delete` or `Backspace` | remove it |

### Other places

| Where | Key | What it does |
|---|---|---|
| the Explorer's list of a disk or a tape | `↑` `↓` `Home` `End`, `Enter` | move, open the file |
| Settings | `↑` `↓` `Home` `End` | the next, previous, first, last page |
| Settings | `Esc` | clear the search |
| a bookmark being added or edited | `Enter` / `Ctrl+Enter` in the note / `Esc` | save / save / cancel |
| a patch | `Ctrl+Enter` | apply the patch |
| a patch | `Tab` / `Shift+Tab` | the next / previous instruction |
| the Git tab's message | `Ctrl+Enter` | commit |
