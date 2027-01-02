# Getting started

Mimir Studio turns a Commodore 64 program back into source code you can read, change and build again. You open a
program, a disk, a tape, a cartridge or a VICE snapshot, and Mimir analyses it: it finds the code, the graphics, the
music and the text, and writes it all out as a Kick Assembler (or 64tass) project that assembles to the same bytes.

This part tells you how to install Mimir, what you see when it starts, how the window is laid out, and how projects
are kept. The next part, [Opening programs, disks and tapes](02-opening-files.md), tells you how to get a program into
Mimir.

## What Mimir Studio is

Mimir Studio is a Windows program for working with C64 software. With it you can:

- **Re-assemble** a program: open a PRG, a disk, a tape, a cartridge or a snapshot, and get a source that builds the
  same bytes. `F7` checks that it does, byte by byte.
- **Read and name** what you find: the listing shows code, data, graphics, music and text, each block in its own
  colour. You name routines, write comments and mark blocks as what they are. See [the listing](03-listing.md).
- **Look at graphics and memory**: sprites, characters, bitmaps and screens drawn as the C64 draws them. See
  [Graphics, Memory and the Library](05-graphics-memory-library.md).
- **Unpack and pack**: Sindri, Mimir's own unpacker, runs a packed program until it has unpacked itself. Brokkr,
  Mimir's own cruncher, and Exomizer pack the result again. See [Unpack and pack](06-unpack-pack.md).
- **Build and run**: export the project, build it and run it in Mimir's own C64 or in VICE. See
  [Export, build and run](07-export-build.md).
- **Debug** the program in a whole emulated C64, step by step, forwards and backwards. See [the debugger](08-debugger.md).
- **Write new programs** in an Assembler project. See [the Assembler](10-assembler.md).
- **Extend Mimir** with scripts in assembler, JavaScript or Python. See [Scripts](14-scripts.md) and
  [the scripting guide](../scripting.md).

## Installing

Mimir Studio runs on Windows 10 or 11, 64-bit. Get it from the project's Releases page on GitHub. There are two files
to choose from:

| File | What it does |
| --- | --- |
| `Mimir-Studio-<version>-portable.exe` | Runs without installing. Download it and double-click it. |
| `Mimir-Studio-<version>-setup.exe` | Installs Mimir, with shortcuts in the Start menu and on the desktop. |

The files are not code-signed, so Windows may say "Windows protected your PC" the first time. Click **More info**, then
**Run anyway**.

### What else you may want

Nothing else is needed to open, analyse, verify, export and run a program. Exomizer and 64tass come with Mimir, and
Mimir has its own assembler to check the source when no other one is set.

Some things use programs you install yourself:

| Program | What it is for |
| --- | --- |
| [VICE](https://vice-emu.sourceforge.io/) | Build & Run in VICE, and the C64's ROMs for debugging in Mimir's own whole C64. |
| Java with `KickAss.jar` | Building with Kick Assembler itself, and Assembler projects in Kick Assembler. |
| Git for Windows | The **Create a git repository (.git) in the folder** box when you create a project, and the **Git** tab. |

Mimir finds these programs in the usual folders. If it does not, or you want another one, set them in **Settings** on
the **Toolchain** pages (see [Settings](#settings)).

## The start screen

When Mimir starts, it shows the start screen. From here you go on with what you did last, create or open a project,
or start without one.

<!-- shot: start-screen
setup: a profile with four projects opened before, Raster demo last, Bouncing balls an Assembler project and My tunes a SidTracker project
area: the start screen
-->
![The start screen: the project worked on last, the buttons, and the projects opened before it](images/start-screen.png)

1. **Continue** — the project you worked on last, with its folder. Click it, or press `Enter`, to go on with it.
2. **New project…** — creates a project in a folder of its own: a Re-assembler, an Assembler or a SidTracker project.
3. **Open project…** — opens a project file (`.mimir`) from anywhere.
4. **Without a project** — work without a project folder, starting with the showcase demo. Once Mimir keeps such
   work, a card shows it here instead.
5. **Quick work** — an empty Mimir without a project, ready for a file.
6. **Disk tools…** — Mimir's file manager, for files, disk images and tapes, without a project.
7. **Assembler…** — starts or opens an Assembler project, for writing a program of your own.
8. **SidTracker** — writes and plays SID music. It needs no project, but can have one. See [SidTracker](17-sidtracker.md).
9. **Paint** — draws pictures, characters, sprites and animations. It needs no project. See [Paint](18-paint.md).
10. **Recent projects** — the projects you opened before, the newest first. An Assembler project is orange, with a
   code icon, and a SidTracker project violet, with a note.
11. **Show this window when Mimir starts** — turn it off to go straight on with what you worked on last.

### Going on with what you did

The **Continue** card shows the project you worked on last, with its folder. An Assembler project says
**Continue · Assembler project**, and a SidTracker project **Continue · SidTracker project**. If the project's folder has gone, the start screen says so.

If you have work without a project (see [Work without a project](#work-without-a-project)), a second card shows it,
with its files. Click the card to go on with it.

### Recent projects

**Recent projects** lists the last ten projects you opened, the newest first, with their folders and when you last
opened them. Click one to open it. A project whose folder has gone says **not found**. The **×** at the end of a row
takes the project off the list; the folder stays as it is.

### Creating a project

1. Click **New project…**. Mimir asks which kind of project you want.

<!-- shot: new-project
setup: New project… clicked on the start screen
area: the dialog
-->
![New project: the three kinds of project](images/new-project.png)

1. **Re-assembler** — takes an existing C64 program apart and gives you source code that builds it again.
2. **Assembler** — for writing a program of your own in Kick Assembler or 64tass. See [The Assembler](10-assembler.md).
3. **SidTracker** — for writing SID music: songs, their instruments and SidTracker's settings in one folder. See
   [A project for your songs](17-sidtracker.md#a-project-for-your-songs).

Click one of them, or press `Enter` for the one that is marked. Then:

1. Type a **Name**. It becomes the folder's name, so Windows' rules for folder names apply.
2. Check **Folder it goes in**. The first time this is `Documents\Mimir`; after that it is where you put the last
   project. **Change…** picks another folder.
3. For an Assembler project, choose under **Written for** whether its first source is for Kick Assembler or 64tass, and
   under **Type of project** whether it is to be a program or a cartridge.
4. Tick **Create a git repository (.git) in the folder** if you want one. The repository leaves out what the builds
   write and keeps C64 files binary. The box is greyed out when Mimir finds no Git on your computer.
5. Click **Create project**. **Back** goes back to the three kinds instead, and **Cancel** to the start screen.

Mimir creates the folder with the project file in it, and opens the new project. A Re-assembler project is empty: open
a PRG, a snapshot or a cartridge, or mount a disk, to start (see
[Opening programs, disks and tapes](02-opening-files.md)). An Assembler project opens with a `main.asm` to write in, or
with the sources of a cartridge that already starts, and a SidTracker project with an empty song.

If a project of the same name is already in that folder, nothing is created, and Mimir says why.

### Opening a project

Double-click the project file (`.mimir`) in Windows' File Explorer. It has an icon of its own, a sheet of paper with
Mimir's logo. If Mimir is running already, the project opens in its window. The installer sets this up; the portable
version does not.

Or click **Open project…** and pick the file, or open it with **Smart attach…** in the **File** menu. A project
file dropped on Mimir's window opens too, but as work without a project, because Mimir does not know its folder;
`Ctrl+S` makes a project of it.

Mimir 0.15.1 and older called the project file `<name>.mimir.json`. Such a project opens as before and keeps its file.
To give it the new name, click the project's name in the title bar and choose **Rename the project file to
\<name\>.mimir**. Older versions of Mimir do not list the new files.

### Work without a project

You do not need a project to start. Click **Without a project** (or **Quick work**, which starts empty) and open a
file right away. Mimir keeps this work for the next start, but not in a folder of yours.

- **Without a project** starts with the showcase demo. It is shown only when Mimir has no work without a project
  kept yet; once it has, that work has its own card, and a click on the card goes on with it.
- **Quick work** starts with no files at all: neither the demo nor the work kept from last time. What you do from
  then on is the work without a project.

When you want to keep the work, press `Ctrl+S`. Mimir asks for a name and a folder, and creates a project from the
work. See [Projects](#projects).

### Disk tools

**Disk tools…** opens the **Files** window over the start screen: this computer and your C64 Ultimate side by side, with
disk images and tapes you go into as folders. Copy and move files, make new disks, draw directory art, pack and unpack
programs, and convert pictures, with no project open. Close the window and you are back on the start screen. A file you
open in Mimir from it leaves the start screen: a program, a disk or a tape opens as work without a project, a project
file as its project, and a source in the Assembler. See [the file manager](12-file-manager.md).

### Writing a program of your own

**Assembler…** is for writing a C64 program in Kick Assembler or 64tass. An Assembler project is a folder of sources
with its project file. See [the Assembler](10-assembler.md).

## A first look: the showcase demo

Mimir comes with a small C64 intro made to show what the analysis finds. It has a multicolour bitmap logo, eight
sprites, a colour wave, a smooth scroller and three-voice music, and it uses raster interrupts, a jump table,
self-modifying code and undocumented opcodes. Every kind of block the listing knows is in it.

To load it, do one of these:

- Click **Demo** in the **Files** section of the **Explorer**.
- Open the command palette (`Ctrl+Shift+P`) and run **Load the showcase demo**.

If the work you have open has changes that are in no project, Mimir asks first whether to save them.

### The guided tour

The demo comes with a tour: fifteen stops, each a bookmark with a few lines about what is there. The **Bookmarks**
view opens with the demo.

| Key | What it does |
| --- | --- |
| `F2` | Goes to the next stop. |
| `Shift+F2` | Goes back to the stop before. |
| `Ctrl+B` | Shows the **Bookmarks** view with every stop. |

The tour shows you the start-up code, the raster interrupts, the music, the sprites, the character set, the bitmap and
more, and tells you which tab or setting to try at each stop.

When the demo runs, `SPACE` changes how the balls move and `RESTORE` turns the music off and on.

## The window

<!-- shot: window-areas
setup: the showcase demo loaded (Demo in the Explorer); the side panel shows the Bookmarks view with the tour
area: the whole window; each marker on an area
-->
![Mimir's window with the showcase demo loaded, its areas numbered](images/window-areas.png)

1. **Title bar** — the project, the menus **File**, **View**, **Tools** and **Help**, undo and redo, the command
   search, and buttons for the analysis overview, files, the C64 Ultimate, the terminal, the editor, Build & Run, this
   manual (**?**) and Settings.
2. **Activity bar** — picks the view in the side panel.
3. **Side panel** — the view picked: here **Bookmarks**, with the tour.
4. **Editor tabs** — the listing, the graphics, the memory, the source and more.
5. **The listing** — the program as the analysis reads it.
6. **Inspector** — the memory map and the block at the cursor.
7. **Bottom panel** — logs, problems, cross-references and other lists.
8. **Status bar** — where the cursor is, the analysis, the round-trip check and the assembler.

### The title bar

From left to right:

| Item | What it does |
| --- | --- |
| Project button | Shows the project's name, or **No project**. Click it for the project menu (see below). |
| **File** | Opens programs, cartridges, snapshots, disks and tapes, and saves the project. |
| **View** | Shows a tab, a view of the side panel or a tab of the bottom panel, and switches the panels and the theme. |
| **Tools** | Opens Settings (or one of its pages), the command palette, the file manager, the C64 Ultimate and the terminal. |
| **Help** | Opens this manual (or one of its parts), the keyboard shortcuts and the scripting guide. |
| Undo, Redo | Undo and redo the last change. The tip names the change. |
| Command search | Shows the project's name and `Ctrl+Shift+P`. Click it to open the command palette. |
| **Analysis overview** (icon) | Shows the overview of what the analysis found. Greyed out until a file is open. |
| **Files** | Opens the file manager. See [the file manager](12-file-manager.md). |
| **Ultimate** | A real C64 on the network. See [the C64 Ultimate](13-c64-ultimate.md). |
| **Terminal** (icon) | Opens a terminal in the project's folder. |
| **Editor** (icon) | Opens the export in your external editor (Sublime Text, Visual Studio Code), exporting first. |
| **Build & Run** | Builds the program and runs it (`F5`). The arrow beside it is a menu. |
| **User manual** (icon) | Opens this manual in a tab of its own. |
| **Settings** (icon) | Opens Settings (`Ctrl+,`). |

The **Build & Run** arrow menu chooses where `F5` runs the program (Mimir's C64 or VICE), and has the C64 Ultimate,
**Verify the round-trip** (`F7`) and the export (`Ctrl+E`). See [Export, build and run](07-export-build.md).

In an Assembler project, the title bar has only **Files**, **Ultimate**, **Terminal**, **User manual** and **Settings**
on its right, and its menus have what an Assembler project has (see each menu below). In a SidTracker project it is the same, and the window has only
the tabs that music needs, **SidTracker**, **Library** and **Git**, and **Paint**. The side panel and the inspector are not there.

#### The menus

Each thing is in one menu only: the project button switches the project, **File** has what goes in and out and
saving, **View** what is shown, **Tools** the windows and settings, **Help** the manual and the guide. While a menu is
open, point at another menu's name to open that one instead; `←` and `→` go to the menu beside it.

<!-- shot: window-menus
setup: window 1480 × 960; the showcase demo loaded; View in the title bar clicked
area: the left of the title bar with the View menu open under it
callouts:
1. the project button
2. File
3. Tools
4. Help
5. Tabs
6. Side panel
7. Bottom panel
8. Light theme
-->
![The title bar's menus with View open: the tabs, the side panel's views, the bottom panel's tabs and the panels](images/window-menus.png)

1. **The project button** — the project's menu: its folder, the projects opened last, another project, the start screen.
2. **File** — programs, cartridges, snapshots, disks and tapes, and saving.
3. **Tools** — Settings and its pages, the command palette, the file manager, the C64 Ultimate, the terminal.
4. **Help** — this manual and its parts, the keyboard shortcuts, the scripting guide.
5. **Tabs** — in **View**, the menu open here (beside File): each tab of the tab row; the one shown is ticked.
6. **Side panel** — each view of the side panel.
7. **Bottom panel** — each tab the bottom panel has now.
8. **Light theme** — after the switches of the panels and the inspector.

#### The project menu

Click the project button at the left of the title bar:

| Item | What it does |
| --- | --- |
| **Show the project folder** | Opens the project's folder in Windows Explorer. Not there without a project. |
| **Projects opened last** | The projects you opened last, up to eight: click one to open it. An Assembler project has the code icon, a SidTracker project the note. |
| **Open project…** | Opens another project. |
| **Close the project (start screen)** | Saves and goes back to the start screen. Without a project it says **Start screen**. |

Saving is in the **File** menu.

#### The File menu

| Item | Key | What it does |
| --- | --- | --- |
| **Smart attach…** | | Opens any file Mimir knows, each as its extension says. |
| **Open PRG files…** | `Ctrl+O` | Opens one or more programs. |
| **Add PRG files to the project…** | | Adds programs beside those open. Shown once a program is open. |
| **Open a cartridge (.crt)…** | | Opens a cartridge image. |
| **Open a VICE snapshot (.vsf)…** | | Opens a snapshot VICE saved. |
| **Open the VICE quicksave snapshot** | `F9` | Opens the snapshot `Alt+F11` in VICE saved last. |
| **Mount disk images (D64, G64)…** | | Puts one or more disks in drive 8. With a disk in, **Add disk images…** and **Eject** follow. |
| **Insert tape images (TAP, T64)…** | | Puts one or more tapes in the datasette. With a tape in, **Add tape images…** and **Eject** follow. |
| **Continue in the Assembler…** | | Goes on with the program as an Assembler project. See [the Assembler](10-assembler.md). |
| **Save project** | `Ctrl+S` | Saves the project at once (Mimir also saves as you work). Without a project it says **Save: create a project from this work…**. |
| **Save a copy of the project file…** | | Writes the project file somewhere else, as it is now. |

In an Assembler project the File menu has the disks and the tapes, **Export to a disk image…**, **Release…**,
**Write build.bat and build.sh beside the main file**, and the two saves; it opens no programs, since the program is
what the sources make.

How each kind of file opens is in [Opening programs, disks and tapes](02-opening-files.md).

#### The View menu

| Part | What it has |
| --- | --- |
| **Tabs** | Each tab of the tab row: a click shows it. The tab shown is ticked. |
| **Side panel** | Each view of the side panel: **Explorer**, **Blocks**, **Symbols**, **Bookmarks** (`Ctrl+B`), **Pack**. |
| **Bottom panel** | Each tab of the bottom panel. In an Assembler project, the tabs under the Assembler's code instead (**Problems**, **Build**, **KERNAL**, **Zero page** and the rest). |
| **Show the side panel**, **Show the bottom panel** | Switch the panels on and off (`Ctrl+Shift+B`, `Ctrl+J`). |
| **Keep the inspector open beside the editor** | Off: the inspector folds to a strip at the right edge. |
| **Light theme** | The light theme; off, the dark one. |

#### The Tools menu

| Item | What it does |
| --- | --- |
| **Settings…** | Opens Settings (`Ctrl+,`). |
| **Settings page** | Opens Settings at one of its pages: **General**, **MCP** and the rest, each with its group. |
| **Command palette** | Every command, searched by its name (`Ctrl+Shift+P`). |
| **Files: the file manager** | See [the file manager](12-file-manager.md). |
| **Convert…** | Opens the file manager with only the pictures it can make C64 pictures, sprites or characters of shown. See [Converting pictures](12-file-manager.md#converting-pictures). |
| **C64 Ultimate…** | See [the C64 Ultimate](13-c64-ultimate.md). |
| **Terminal in the project folder** | The same as the **Terminal** icon. |
| **Open the export in …** | The same as the **Editor** icon. Not in an Assembler project. |
| **Analysis overview**, **Build templates…** | Not in an Assembler project, which has **Templates** and the **Macro and code libraries** instead. |

#### The Help menu

| Item | What it does |
| --- | --- |
| **User manual** | Opens this manual in a tab of its own. |
| **User manual: a part** | Opens the manual at one of its parts. |
| **Keyboard shortcuts** | Opens [Keyboard shortcuts](15-keyboard.md). |
| **Save the user manual as a PDF…** | The whole manual, with its pictures, as one PDF. |
| **Scripting guide** | Opens the guide to scripts (`Shift+F1`); also in a tab of its own, and as a PDF. |
| **The listing's keys**, **Load the showcase demo** | Not in an Assembler project. |
| **Technical specification (SPEC.md)** | How Mimir is built, in detail. |

### The activity bar and the side panel

The activity bar is the column of buttons at the left edge. Each button shows a view in the side panel:

| View | What it shows |
| --- | --- |
| **Explorer** | The files, the disk, the tape, the cartridge, the loaders, the program start and the memory map. |
| **Blocks** | Every block of the program, by type. |
| **Symbols** | Labels and names. |
| **Bookmarks** | Your bookmarks (`Ctrl+B`). |
| **Pack** | Pack ranges for Brokkr or Exomizer. |
| **Re-assembler code library** | Macros and code to put into the program (`Ctrl+Shift+M`). |

A number on a button counts what is in the view, for example the bookmarks. The button at the bottom of the bar opens
the command palette.

Click the active view's button again to fold the side panel away, and click any button to bring it back. The side
panel is described in [The side panel and the inspector](04-side-panel-inspector.md).

### Editor tabs

The tabs above the listing are the main work areas:

| Tab | What it is |
| --- | --- |
| **Listing** | The program, block by block. See [the listing](03-listing.md). |
| **Drive code** | Code the program sends to the 1541 disk drive, at the address it runs at there. |
| **Graphics** | Sprites, characters, bitmaps and screens. See [Graphics, Memory and the Library](05-graphics-memory-library.md). |
| **Memory** | Memory as the VICE monitor shows it. See [Graphics, Memory and the Library](05-graphics-memory-library.md). |
| **Scripts** | Your scripts. See [Scripts](14-scripts.md). |
| **Git** | Stage, commit and push the project's folder. See [Export, build and run](07-export-build.md). |
| The source | The `.asm` file the export writes, named after it. |
| **Library** | Music, sprites, characters, bitmaps and snapshots you keep. See [Graphics, Memory and the Library](05-graphics-memory-library.md). |
| **SidTracker** | SID music, written in patterns or drawn in a piano roll, and played live. See [SidTracker](17-sidtracker.md). |
| **Paint** | Pictures, characters, sprites and animations for the C64. See [Paint](18-paint.md). |

When there is no room for every tab's name, some show only their picture: point at one to see its name.

Some tabs appear only once you open them: **Cheats** (see [Cheats](09-cheats.md)), **Scripting guide** (from the command
palette; `Shift+F1` shows the guide beside the code in the **Scripts** tab instead) and **User manual**.
In an Assembler project, the **Assembler** tab takes the place of the listing, the drive code and the source.

### The inspector

The inspector is the panel at the right. It shows the memory map, the block at the cursor and a preview of it. See
[The side panel and the inspector](04-side-panel-inspector.md).

### The bottom panel

The bottom panel holds lists that go with the listing: the **Analysis log**, **Messages**, **Problems**,
**Cross-references**, **Raster IRQs**, **Breakpoints**, **Build output** and more. Some tabs appear only when they have
something to show, such as a loader's script when a disk with that loader is mounted.

The panel starts folded to its row of tabs. To open it:

- click a tab, or
- press `Ctrl+J`, or
- click the arrow at the right end of the tab row.

It also opens by itself when something in it must be seen. Drag its top edge to make it taller or lower. When the
tabs do not fit, the mouse wheel over the tab row scrolls it sideways.

### The status bar

The status bar along the bottom of the window shows where you are and how things stand. Many items are links:

| Item | What it shows | A click |
| --- | --- | --- |
| `6510 · PAL` | The machine. | |
| Files | How many files, and their size. | Shows the files in the **Explorer**. |
| Cursor | The address at the cursor, its label and the block's type. | Opens **Go to** (`Ctrl+G`). |
| `$01` | The memory configuration at the cursor. | |
| `sel` | The selection, from and to, and its size. | |
| Cycles | The cycles of the instructions selected. | |
| Messages | How many messages, with an error mark when one of them is an error. | Opens the **Messages** tab. |
| Analysis | How long the analysis took, or **analysing…** while it runs. | Opens the **Analysis log**. |
| Round-trip | **round-trip verified**, **round-trip failed** or **round-trip not verified**. | Verifies again (`F7`). |
| Assembler | **Kick Assembler 5.x** or **64tass 1.57**. | Opens Settings. |

In an Assembler project, the status bar shows the file and line at the caret, and the size, range and start of the
program the sources build.

### Notices and the Messages tab

What Mimir has done, and what went wrong, shows as a notice at the bottom right of the window. A notice goes away by
itself after a few seconds. An error stays until you click its **×**, or until newer notices push it away.

Every notice is also kept in the **Messages** tab of the bottom panel, the newest first. **Clear** empties it.

### Keeping the window slim

The listing gets more room when you fold away what you do not need:

| What | How |
| --- | --- |
| The side panel | `Ctrl+Shift+B`, or click the active view's button in the activity bar. |
| The bottom panel | `Ctrl+J`, or the arrow at the right end of its tab row. |
| The inspector | Settings → **General** → **Inspector (the panel on the right)** → **Folded in**. |

With the inspector folded in, it is a strip at the right edge. Click the strip and it opens over the editor; click
outside it or press `Esc` and it folds in again. The pin in its head keeps it open, and in an open inspector a button
folds it in again.

Other things keep the window quiet:

- The line above the listing that says what the analysis found is one line. Its **Keys** button shows the listing's
  keys.
- Longer help sits behind a round **?** beside a heading. Point at it to read it.
- Explorer sections with nothing in them are not shown as sections. Their names are in a dim line at the foot of the
  Explorer, and a click opens one.

In a narrow window (under 900 pixels), the side panel and the inspector become drawers that slide in over the editor.
The title bar gets a **Toggle sidebar** button at the left and a **Toggle inspector** button at the right. The labels
in the title bar also give way to icons as the window narrows.

### Where the window opens

Mimir opens its window where it was, and as large, when you last closed it on the same screens. It keeps this for each
set of screens: the laptop's screen alone is one set, the laptop with a large screen beside it another. Work on the
laptop one day and at the large screen the next, and the window opens as you left it on each. A maximized or full
screen window opens so again.

- If the screens change while Mimir runs (you put the laptop in its dock, or unplug a screen), the window goes to where
  it was on the new set, if it has been there before.
- On screens Mimir has not opened on, the window opens in the middle of the main screen, 1480 × 920 or as much of that
  as the screen has.
- To always open in the middle of the main screen, turn off **Open the window where it was on these screens** on the
  **General** page of Settings.

## The command palette

Everything Mimir does can be found in the command palette. Press `Ctrl+Shift+P` (or `F1`), or click the command search
in the title bar.

<!-- shot: window-command-palette
setup: the showcase demo loaded, fixtures/d64/mimir-demo.d64 mounted; Ctrl+Shift+P, "disk" typed
area: the command palette
-->
![The command palette with "disk" typed, listing the commands for disks](images/window-command-palette.png)

1. The search box — type any part of a command's name.
2. A command, with its key at the right when it has one.

To run a command:

1. Open the palette.
2. Type part of what you want, for example `disk` or `theme`.
3. Move with `↑` and `↓`, and press `Enter` to run the command. `Esc` closes the palette.

The palette shows each command's key, so it is also a good way to learn them. All keys are listed in
[Keys](15-keyboard.md).

### Go to

`Ctrl+G` opens **Go to address, label or range**. Type an address (`$1000`), a label (`irq_top`) or a range
(`$2000-$27ff`). A range is selected, ready to be marked as a block.

## Settings

Press `Ctrl+,` or click the **Settings** icon in the title bar.

<!-- shot: window-settings
setup: Without a project; Ctrl+, on the General page; More clicked on "Show an overview of the analysis…"
area: the Settings dialog
-->
![The Settings dialog on its General page](images/window-settings.png)

1. **Search settings** — finds settings on every page.
2. The pages, in three groups: **App**, **Project** and **Toolchain**.
3. A setting, with a line under it that says what it does.
4. **More** — the longer text, where there is one. Here it is open, and the button says **Less**.
5. **Restore defaults**, **Cancel** and **Save settings**.

Settings are on pages in three groups:

| Group | Pages | Kept |
| --- | --- | --- |
| **App** | **General**, **Format assist**, **Code colours** | By the app, for every project. |
| **Project** | **Analysis**, **Assembler output** | In the project. A file you open next keeps them. |
| **Toolchain** | **Assemblers**, **VICE & music**, **Debuggers**, **Packers & editor**, **C64 Ultimate** | By the app, for every project. |

In an Assembler project, the **Project** group has an **Assembler project** page instead.

Some settings you may want early:

| Setting | Page |
| --- | --- |
| **Show the start screen when Mimir starts** | **General** |
| **Open the window where it was on these screens** | **General** |
| **File picker** (Mimir's own, or Windows' dialog) | **General** |
| **Show an overview of the analysis when a file is opened** | **General** |
| **Unpack packed files when they are opened** | **General** |
| **Theme** (Dark or Light) | **General** |
| **Colours of the code** (a ready scheme, or one of your own) | **Code colours** |
| **The disk and the tape in the Explorer** (Mimir's list, or as on a C64) | **General** |
| **Assembler** (Kick Assembler 5.x or 64tass 1.57) | **Assembler output** |
| **VICE emulator (x64sc)**, **Java executable**, **KickAss.jar** | **VICE & music**, **Assemblers** |

### Finding a setting

Type in **Search settings**. Every word you type must be found in a setting's name, its help, its page or its choices.
The pages show how many settings match, and each match shows its group and page. `Esc` clears the search.

Click a page to show it, or, with a page's name in focus, move between them with `↑`, `↓`, `Home` and `End`. Clicking a
page clears the search. Settings opens on the page you had last.

### Saving or not

Nothing changes until you click **Save settings**. **Cancel** leaves everything as it was. **Restore defaults** puts
every setting on every page back as Mimir ships it; **Save settings** keeps that.

### Light or dark

Mimir starts dark. To change it, set **Theme** on the **General** page, or run **Toggle light / dark theme** from the
command palette.

### Colours of the code

The **Code colours** page sets the colours of the code: the re-assembler's listing, the `.asm` source, the Assembler's
editor and the other code editors.

<!-- shot: settings-code-colours
setup: Without a project; Ctrl+, on the Code colours page; C64: light blue on blue picked
area: the Settings dialog
-->
![The Code colours page with the C64 scheme picked](images/settings-code-colours.png)

1. **Colours of the code** — the ready schemes and your own slots.
2. A colour: its picker and its `#rrggbb`.
3. A sample of code in the colours.
4. The buttons that copy the colours to a slot of your own.

Pick a scheme in **Colours of the code**:

- **Mimir (follows the theme)**, as Mimir ships, with the theme's colours, dark or light.
- A ready one with a background of its own, whatever the theme: **C64: light blue on blue**, **Green screen**,
  **Amber screen**, **Midnight blue**, **High contrast** and **Paper (light)**.
- One of three slots of your own (**Custom 1**, **Custom 2**, **Custom 3**).

Under the list are the scheme's colours, beside a sample of code drawn in them: the background, **Other text**
(operands, punctuation and what has no colour of its own), **Opcodes**, **Undocumented opcodes**, **Comments**,
**Labels**, **Numbers**, **Strings**, **Directives**, **Hardware registers**, **Macros and keywords**, and **Addresses
and bytes** (the listing's left columns and the editors' line numbers).

A ready scheme is not changed. To make your own, click one of the slots after **To change them, copy them to**: the
scheme's colours go into the slot, which is then picked. In a slot, change a colour with its picker or type it as
`#rrggbb`, give the slot a name, and tick **The theme's** beside the background to keep the theme's background, so
the slot suits both dark and light. The sample changes as you go; **Save settings** gives the listing and the editors
the colours. **Restore defaults** picks Mimir's scheme again and leaves your slots as they are.

The window round the code (the panels, the blocks' headers, the menus) keeps the theme's colours. The editors share one
set of colours, so the scripts' editors take the scheme too.

## Projects

A project is a folder named after it, with the project file in it. The project holds everything you did: the files,
the blocks you marked, the names, the comments, the bookmarks and the project's settings.

| In the folder | What it is |
| --- | --- |
| `<name>.mimir` | The project file. Open it, or double-click it in Windows, to open the project. |
| `source` | The source the export writes (`Ctrl+E` writes it here without asking). |
| `build` | What the assembler builds when you verify (`F7`) or Build & Run (`F5`). |
| `packed` | The packed file. |

The folders are created when something is written to them. Files you save start in the project's folder.

### Saving

Mimir saves the project half a second after each change. `Ctrl+S` saves at once. You do not need to save before you
close Mimir.

If the project could not be saved, for example because its folder is gone, Mimir says so when you close it, and asks
whether to **Try again** or **Close without saving**.

### Opening a file in a project

A project holds one program. When you open another program, a snapshot, a cartridge or a file from a disk in a project
that has files, the project stays as it was saved, and the new file is opened as work without a project. The project
button then says **No project**. A new, empty project takes the file in. To put more files in the same project, add
them instead. See [Opening programs, disks and tapes](02-opening-files.md).

### Making a project from work without one

Without a project, the project button says **No project**, with a dot when the work has changes that are in no
project. To keep the work:

1. Press `Ctrl+S`, or open the **File** menu and pick **Save: create a project from this work…**.
2. Type a name and pick the folder, as for a new project.
3. Click **Create project**.

Mimir creates the folder and moves the work into it: the last export goes to `source`, the build to `build` and the
packed file to `packed`.

Mimir keeps only one piece of work without a project. When something would take its place, such as Quick work or the
showcase demo, Mimir asks first:

| Choice | What it does |
| --- | --- |
| **Save as a project…** | Makes a project of the work, then goes on. |
| **Do not save** | Lets the work go, then goes on. |
| **Cancel** | Changes nothing. |

When you close Mimir with such work, it asks **Save the work before Mimir closes?** with the same kinds of choice.

### A copy of the project file

**Save a copy of the project file…** (in the File menu and the palette) writes the project file somewhere else, as
it is now. The project goes on in its own folder.

### Back to the start screen

Pick **Close the project (start screen)** in the project menu. The project is saved first. Without a project, the item
is **Start screen**, and the work is kept for its card there. In an Assembler project, the ✕ beside the project's name
above the file list does the same.

## Undo and redo

Almost every change can be undone, including opening a file in an empty project.

| Key | Button | What it does |
| --- | --- | --- |
| `Ctrl+Z` | Undo | Undoes the last change. The button's tip names it. |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo | Does it again. |

## Keys to know

| Key | What it does |
| --- | --- |
| `Ctrl+Shift+P` or `F1` | Command palette |
| `Ctrl+O` | Open PRG files |
| `Ctrl+S` | Save the project (or create one from the work) |
| `Ctrl+G` | Go to an address, a label or a range |
| `Ctrl+F` | Find |
| `Ctrl+,` | Settings |
| `Ctrl+Shift+B` | Fold or show the side panel |
| `Ctrl+J` | Fold or show the bottom panel |
| `F2`, `Shift+F2` | Next or previous bookmark |
| `F5` | Build & Run |
| `F7` | Verify the round-trip |
| `Ctrl+F5` | Debug |
| `Shift+F1` | The scripting guide |

Every key is listed in [Keys](15-keyboard.md).
