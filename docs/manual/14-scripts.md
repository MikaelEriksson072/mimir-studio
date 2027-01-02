# Scripts

Scripts are how you extend Mimir. A script is a piece of code you write in the **Scripts** tab and run on the program
you have open: it decrypts a block, unpacks a level file with the game's own routine, names the routines of a jump
table, builds a disk, or does anything else the program needs. What a script changes in the program's bytes goes into
the program, its listing and its source; the script's own code never does.

This part is a short tour of where scripts are in Mimir. The full manual is [the scripting guide](../scripting.md): how
a run works, every name a script can use, the templates, and how to share scripts. It is also in Mimir itself, beside
the code (see [The scripting guide](#the-scripting-guide)).

## What a script can be

A script is written in one of three languages:

| Language | Runs as | Good for |
|---|---|---|
| **Assembler** (Kick Assembler or 64tass, as the project) | 6510 code in Mimir's 6510, or in a whole emulated C64 | a loop cut out of the program, the program's own routines |
| **JavaScript** | JavaScript, calling the program's 6510 code when it needs to | loops over memory, texts, files, disks, tapes, the library, the build, Sindri and Brokkr |
| **Python** (3.15, it comes with Mimir) | Python, with the same names as JavaScript | the same as JavaScript, with Python's own lists, slices and standard library |

Scripts live in three places: in **the project** (kept with it, with what their runs changed), in **the library**
(a folder of script files that every project can use) and in **the templates** (ready scripts Mimir comes with).

## The Scripts tab

**Scripts** is a tab in the editor's tab row. It shows the **dashboard** until you open a script, then the script's
**editor**. The tab shows what it showed last; while a script runs, a spinner turns after its name.

### The dashboard

<!-- shot: scripts-dashboard
setup: the showcase demo loaded; the Scripts tab; Add on Find text in the JavaScript templates folder; Dashboard; New
script; Dashboard again; the JavaScript templates folder closed
area: the dashboard, from its heading down to Library
callouts:
1. the search field
2. New script (JavaScript and Python beside it)
3. Guide
4. the tiles that count
5. the template folders
6. the list In this project
7. Run on a script's row (Edit beside it)
8. the star at the start of a script's row
-->
![The Scripts dashboard: the search and the buttons for new scripts, the tiles that count, the three template folders, and the project's two scripts in a list](images/scripts-dashboard.png)

1. **Search** — narrows every list. You do not need to click it: letters typed anywhere on the dashboard go there.
   `↓` and `↑` pick a row, `Enter` opens it (or adds it), `Esc` empties the search.
2. **New script**, **JavaScript**, **Python** — a new script in the project's assembler, in JavaScript or in Python.
3. **Guide** — the scripting guide beside the dashboard.
4. **The tiles** — the scripts in the project, the bytes they changed in the program, the scripts that start by
   themselves, the library's scripts and the templates. A click goes to the list.
5. **The template folders** — *JavaScript templates*, *Python templates* and *Assembler templates* (decryptions and
   encryptions). A click opens a folder; **Add** on a row adds a copy to the project.
6. **In this project** — a line for each script: its name, its language, what it is for (the comment its code starts
   with), how it stands (ready, what it changed, what is wrong) and how it starts.
7. **Run**, **Edit** — run the script, or open it in its editor. The bookmark saves it to the library, the **×** deletes
   it and takes what it changed out of the program (`Ctrl+Z` brings it back).
8. **The star** — makes the script a favourite: it is listed in **Favourites** at the top too.

Under the project's scripts, **Found in the program** lists loops the analysis found that look like decryptions, each
with **Add a script for it**, and **Library** lists the library's scripts. Every list is in the alphabet's order, and a
click on its heading folds it in.

### The editor

<!-- shot: scripts-editor
setup: the showcase demo loaded; the Scripts tab; Add on Find text in the JavaScript templates folder; Run pressed once
area: the Scripts tab with the script's editor
callouts:
1. the Dashboard button
2. the project's scripts in the list (Library and Templates under them)
3. the chip Ready to run beside the script's name
4. Safe mode
5. Run (Debug beside it)
6. Save to library
7. the output's tabs (Settings, Init, Watch …)
8. the Full screen button
-->
![The template Find text open in the Scripts tab after a run: the list of scripts, the toolbar, the code, and Last run with the texts it found](images/scripts-editor.png)

1. **Dashboard** — back to the dashboard.
2. **The list** — the project's scripts, the library and the templates in their folders; `+`, **JS** and **Py** make
   new scripts. Its button folds the list to a strip, and its edge is dragged for width.
3. **The name and the chip** — the chip says **Ready to run**, or what is wrong and on which line (click it to go
   there). The language stands beside it.
4. **Safe mode** — the script's runs write nothing into the program; they list what they would change.
5. **Run**, **Debug** — runs the script (`Ctrl+Enter`); **Debug** (`F8`) goes through an assembler script an
   instruction at a time. A script with scratchpads has a chip button beside **Run** that opens the
   [Scratchpads window](#scratchpads). Just before them, **C64 screen** opens a C64 screen beside the code for the
   script to print on, and **Guide** opens the scripting guide.
6. **Save to library** — saves a copy of the script in the library (*Update library* when it is there already). The
   bin beside it deletes the script.
7. **The output** — tabs under the code: **Settings**, **Init**, **Watch**, **In the program**, **Scratchpads**,
   **Last run** and **Problems**. Its bar folds it away.
8. **Full screen** — the script editor gets the whole window (`Alt+Enter`; `Esc` outside the code leaves it).

Above the code, **Links** lists names of the program you linked to the script: a click writes the name where the
cursor is, `Shift+click` shows it in the listing. The editor suggests the words that start with what you type: `Tab`
takes a suggestion, `Enter` always makes a new line, `Ctrl+Space` shows them all.

## Running a script

1. Make sure the chip says **Ready to run**.
2. Press **Run** (or `Ctrl+Enter` in the code).
3. Look at **In the program**: it lists what the run changed, each change with a switch. The listing, the source, the
   export and Build & Run have the new bytes.

A run always starts from the program without what the same script changed before, so running it again gives the same
result. Everything a run does is one step: `Ctrl+Z` takes it back. **Last run** says how the run ended, what it printed
and what it made. With **Safe mode** on, the changes are listed under **Would change** and **Write into the program**
puts them in.

## Scripts from the program

You do not have to start from an empty script:

- **From the listing:** select lines, right-click and pick **Program → New script from selection**. On a block's line
  the same item makes a script of the block.
- **A link:** right-click a label in the listing or the source and pick **Link … to a script**, to add the name to a
  script or make a *New script with* it.
- **A loop found:** the dashboard's **Found in the program** and the analysis overview's decryption loops add a script
  that does what the loop does.
- **A script that fits:** a library script fits a program that has the names it needs; the analysis overview then has
  the card **Scripts that fit**.
- **On files:** right-click a file of the disk or tape in the Explorer to run a script on it (*Run a script on "…"*).

## The library and templates

**Save to library** writes the script as a file in the library folder (`Documents\Mimir\Library\Scripts`), where
every project can add a copy. The file is the script: send it to someone, keep it under version control, or put a file
from someone else in the folder and it shows up in the **Library** list. There the scripts are grouped by their first
letter, with a search and a colour of your choice. A click on a library script opens it, a double-click (or its `+`)
adds a copy to the project, and its right-click menu has **Add to the project**, **Copy the code**, **Show it in the
folder** and **Colour**. Removing a script from the library moves its file to the Recycle Bin. A green dot marks a
script that fits the program you have open.

When a script cannot be saved or removed, because another program has its file open or the disk is full, Mimir says why.
A script that cannot be read is named under the list; **Try again** reads the folder once more.

The **templates** are ready scripts: decryptions in assembler, and examples of everything a JavaScript or Python script
can do (find texts, name a jump table, read the disk, unpack with Sindri, pack with Brokkr, make a disk, a tape or a
cartridge, list the music, step through code …). A copy added to the project opens on its **Settings** tab: set them
and press `Ctrl+Enter`.

## Scratchpads

A scratchpad is memory of the script's own, outside the program: a place for a result or a log. You add one under the
**Scratchpads** tab of the output, where its bytes are shown as hex, code or text and compared with another. A
decryption into a scratchpad leaves the program as it is.

A script that has scratchpads has a small chip button beside **Run**. It opens the **Scratchpads** window over the
code, which follows the scratchpads as a run changes them and marks the bytes the last update changed: after a run, at
each step of the debugger, and while a JavaScript or Python script runs. The window's head moves it, its corner sizes
it, **PETSCII** and **Screen** pick how the text is shown, and **In the tab** shows the scratchpad under the code.

## Windows of a script's own

A JavaScript or Python script can make **windows** inside Mimir: a tool of your own with buttons, fields, lists,
tables, a hex view and a canvas. A window floats over Mimir's own; its head moves it, its corner sizes it and its **×**
closes it. The script runs until its last window is closed, and then its changes go into the program as after any run.
A script can also ask questions in dialogs and show its progress at the bottom of the window, with **Stop**.
See [Windows of the script's own](../scripting.md#g-gui) in the guide.

## More ways to start a script

- **The command palette** has *Run the script "name"* for every script of the project.
- **A key of its own**, `Alt+1` to `Alt+9`, set under **Init → Starts**.
- **After a file is loaded**, or **before Build & Run** on the built program, also set under **Init → Starts**.

The dashboard's rows show these as chips (*after a load*, *before Build & Run*, the key).

## The scripting guide

The guide is always at hand:

- **Guide** (the open book) in the Scripts tab shows the guide and the API reference beside the code. Type in its
  search box to find a word in both; **Contents** lists the chapters. Every example has **Copy** and **New script**.
- **`Shift+F1`** on a word of the code opens the guide at that word (a name, a member after a dot, a directive).
  Outside the editor, `Shift+F1` opens the guide, and so does the palette's *Open the scripting guide*.
- **The larger view** (the button with four corners in the guide's head) opens the guide in a tab of its own,
  *Scripting guide*, with its contents beside it.
- **PDF** in the guide's head saves the guide and the API reference as one PDF, where you choose; so does the palette's
  *Save the scripting guide as a PDF…*.

The keys of the script editor, the dashboard and the guide are in [Keyboard shortcuts](15-keyboard.md#scripts).
