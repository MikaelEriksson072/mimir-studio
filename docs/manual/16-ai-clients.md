# AI clients (MCP)

Mimir can let an AI assistant work in the project you have open. The assistant runs in a program of its own, such as
Claude Code, Codex or Cursor, and connects to Mimir through **MCP** (the Model Context Protocol), which is how such
programs are given tools. Mimir's **MCP** tab starts one for you, in a terminal inside Mimir. Through Mimir's tools it reads the listing, the blocks, the cross-references and the bytes
of the program, searches them, and reads this manual. It can name what it finds, comment it and say what bytes are.
It can run the program in Mimir's debugger, step through it and look at the C64's screen. In an
[Assembler project](10-assembler.md) it can read the source files, check them, change them, and build and run the
program. For what no tool does, it can write a [script](14-scripts.md) and run it in Mimir. It can also compose music
in [SidTracker](17-sidtracker.md): make instruments, write the notes and put the song together. In [Paint](18-paint.md)
it can look at your picture, draw in it and animate it. Mimir asks you before anything of yours is changed.

Use this part when you want help taking a program apart: ask the assistant what a routine does, let it find where the
lives are counted, or let it name and comment a loader while you look at something else. In an Assembler project,
ask it why the program does not do what you meant: it can run it, see the screen and propose the lines to change.

> **Note:** Mimir has no AI of its own and sends nothing anywhere. The assistant is the program you connect, with your
> own account in it. What it reads from Mimir goes to the AI service that program uses.

## What a client can do

Mimir gives a client thirty-three tools, in eight groups.

**Reading the program.** These nine work on the program as it is analysed. All but the last only read.

| Tool | What it gives |
|---|---|
| `project_overview` | What is open: the project, its files and where they load, the program start, the blocks by type, music, raster interrupts and loaders found, whether it looks packed, and how many problems there are. |
| `listing` | The program as source, each line with its address and an instruction's bytes, from an address or a name on. At most 400 lines an answer; the answer says where the next part starts. |
| `blocks` | The blocks with their range, type, size, name and why the analysis read them so, by type or range. |
| `xrefs` | Who refers to an address (calls, jumps, reads, writes, pointers), and what the line there refers to. |
| `memory` | The program's bytes as a hex dump with their text, at most 2048 bytes an answer. With `live`, the memory of the machine the debugger runs, as it is now. |
| `search` | Lines of the source with a text, or places in memory with a series of bytes (`??` is any byte). |
| `problems` | What the analysis is unsure of: errors, warnings and tips. |
| `help` | A search in this manual and the [scripting guide](../scripting.md). |
| `annotate` | Changes to the project: a name for an address, a comment on a line, a comment above a block, what bytes are (as **Mark as** in [the listing](03-listing.md)), and junk areas. |

**Running the program.** These work with Mimir's debugger, in a re-assembled program and in an Assembler project
alike. See [Running and debugging](#running-and-debugging) below.

| Tool | What it gives or does |
|---|---|
| `debugger_state` | The debugger as it stands: on or off, running or stopped and where, the registers and flags, the next instruction, the raster beam, the calls it is in and the breakpoints. Optionally the code from the PC on and the last instructions that ran. |
| `debug` | Runs the debugger: start, stop, step, step over, step out, continue, pause, run to an address or a line, run to a raster line, step back, set a register, write bytes to memory, put a breakpoint in or take one away. Several actions in one call are done in order. |
| `screen` | The C64's screen as the debugger has it: its 25 lines of text, and its picture with the border. |
| `build_run` | Builds the project and starts the program in Mimir's C64 with the debugger on. It can also build without running. |

**An Assembler project's files.** These work in an [Assembler project](10-assembler.md) only. See
[Files of an Assembler project](#files-of-an-assembler-project) below.

| Tool | What it gives or does |
|---|---|
| `asm_read` | The files of the project's folder, or the lines of one file with their numbers, as the editor has them now. |
| `asm_check` | Whether the sources assemble with Mimir's own assembler: the errors by file and line, warnings and likely mistakes, and where the program starts. |
| `asm_write` | Changes to the project's text files: lines replaced, lines put in, lines taken away, or a whole file written (a new file is made). |

**An Assembler project's script blocks.** These work in an Assembler project only. See
[Script blocks of an Assembler project](#script-blocks-of-an-assembler-project) below.

| Tool | What it gives or does |
|---|---|
| `script_blocks` | The [script blocks](10-assembler.md#script-blocks) in the sources and how each stands, and the scripts a block can call: the project's, the script library's and the templates. For one script: its inputs with their types, own values and alternatives, and its outputs. |
| `script_block` | Puts a script block in a source, or changes the one on a line, and runs it: the lines its scripts gave are written into the source. |

**Running a script.** See [Scripts a client runs](#scripts-a-client-runs) below.

| Tool | What it does |
|---|---|
| `run_script` | Runs a script the client wrote, in JavaScript or Python, with the script API of the [Scripts tab](14-scripts.md), and gives what it printed and what its run would change. |

**Adding to the library.** See [Music and graphics for the library](#music-and-graphics-for-the-library) below.

| Tool | What it does |
|---|---|
| `library_add` | Adds SID music, sprites, charsets and bitmaps of the open program to [the library](05-graphics-memory-library.md#the-library), as files. |

**Making music.** These work on the song that is open in [SidTracker](17-sidtracker.md), with any project open. See
[Music in SidTracker](#music-in-sidtracker) below.

| Tool | What it gives or does |
|---|---|
| `tracker_song` | The song: its title, tempo and length, its scenes, patterns, instruments and samples. Asked for by number, a scene or a pattern with its notes, or an instrument with all its settings. |
| `tracker_sounds` | The ready-made instruments and samples, and how music for three voices is put together. |
| `tracker_edit` | Makes and changes instruments, patterns of notes, scenes and samples, and sets the tempo, the title and the order of the scenes. |
| `tracker_listen` | Measures how a scene, an instrument or the whole song sounds: how loud each voice is, and which notes would not be heard. You hear nothing of it. |
| `tracker_play` | Plays the song, one scene round and round, or a single note to you, and stops it. |
| `tracker_file` | A new song, the demo song, open, save, export as `.sid`, `.prg`, `.asm` or `.wav`, and add to the library. |

**Drawing.** These work on the picture that is open in [Paint](18-paint.md), with any project open. See
[Pictures in Paint](#pictures-in-paint) below.

| Tool | What it gives or does |
|---|---|
| `paint_picture` | The picture in words: its mode and size, its colours, layers, frames and clips, what you have selected, and where it has more colours than a C64 shows. |
| `paint_look` | The picture as an image, all of it or a part enlarged, with lines and numbers to find places by, or several frames on one sheet. Also its pixels as text. |
| `paint_kit` | What there is to draw with: the steps, modes, brushes, patterns, effects, fonts and palettes, and how a good picture is made within the C64's limits. |
| `paint_draw` | Draws: single pixels, shapes, lines, text, fills, gradients, brushes, or a whole picture written as SVG. |
| `paint_edit` | Changes the rest: the background and border, mode, size and palette, layers, frames and clips, effects and movements, and places with too many colours. |
| `paint_play` | Plays the animation to you, stops it, or shows you a frame, a layer or a part of the picture. |
| `paint_file` | A new picture, open, save, export, add to the library, and show it in VICE or on a C64 Ultimate. With `fast`, an animation of characters [changes at once](18-paint.md#characters-that-change-at-once). Sprites can be exported as an animation that [your own program plays](10-assembler.md#playing-a-sprite-animation-from-your-own-code). |

A client cannot delete or rename files, write outside the project's folder, take anything out of the library, start
your program in VICE or on a real C64, run the scripts of your project or change settings.

## Switching it on

The server is off until you switch it on, and Mimir listens for nothing while it is off.

1. Open **Settings** (`Ctrl+,`) and choose **MCP**, the last page under Toolchain.
2. Tick **Let AI clients on this computer connect (MCP server)**.
3. Choose **Save settings**.

The title bar now shows **MCP** with a green dot, and the page shows how a client connects.

<!-- shot: Settings → MCP with the server running: the switch, what clients may do, the port, the status line, the command for Claude Code, the command that installs Claude Code, and the buttons for a .mcp.json file, other clients and the key -->
![Settings, the MCP page](images/mcp-settings.png)

1. The switch. The setting is kept by the app, for every project.
2. **What clients may do**: read only, ask before each change, or change without asking. See
   [Changes a client asks for](#changes-a-client-asks-for).
3. The port the server listens on. Change it when another program has it.
4. How the server stands: running and where, off, or why it could not start.
5. The command that adds Mimir to Claude Code. The key in it is shortened here; **Copy** takes the whole command.
6. The command that installs Claude Code, for a terminal that does not know `claude`.
7. The server for a `.mcp.json` file and for other clients: **Copy as JSON** copies an `mcpServers` entry,
   **Copy the key** the key alone.
8. **New key** makes another key. Click it twice: every client set up with the old key is refused from then on.

## Connecting a client

### In Mimir's MCP tab

The quickest way needs no command at all. The **MCP** tab, the last tab of the panel under the listing and of the
Assembler's output, is a terminal with the AI client in it, started in the project's folder and already connected to
Mimir. As Mimir comes, the client is Claude Code.

1. Choose the **MCP** tab.
2. The first time, the server is off: choose **Switch the server on and start Claude Code**. The setting is saved, and
   from then on the client starts as soon as you show the tab.
3. Claude Code starts in the terminal. The first time, it has you sign in, and in a folder it has not seen, it asks
   whether you trust it. Then write to it as in a chat: "Use Mimir. What does the routine at irq_top do?"

<!-- shot: the MCP tab in the re-assembler's panel the first time it is shown, with the server off: what it starts, the row that offers to switch the server on, and the buttons -->
![The MCP tab, before the server is switched on](images/mcp-tab.png)

1. The **MCP** tab. The Assembler has the same tab in its output. SidTracker opens it [beside the
   song](17-sidtracker.md#the-ai-client-beside-the-song) and Paint [beside the
   picture](18-paint.md#the-ai-client-beside-the-picture), both with **MCP** in the bar. It is the same terminal in them all.
2. What runs: the client, and *connected to Mimir* when it has Mimir's tools. Beside it, once it runs, the folder it
   runs in.
3. **Switch the server on and start Claude Code**: the server is switched on (as in Settings) and the client starts.
4. **Start without it** starts the client without Mimir's tools.
5. **Start** starts the client in a new terminal. While one runs, it is **Restart**, which ends that one first.
6. **Stop** ends the terminal and what runs in it.
7. Opens Settings at the MCP page: which client the tab starts, and the server.

The terminal is PowerShell, as Mimir's terminal from the title bar: `kickass`, `64tass` and VICE work in it. It stays
when the client ends (`/exit` in Claude Code), and **Restart** starts the client again. It goes on running while
another tab is shown. While it has the focus, the keys you press go to it and Mimir's own shortcuts (`F1`,
`Ctrl+P` …) do not work: click outside it first. `Ctrl+C` copies what is selected and otherwise goes to the client,
`Ctrl+Shift+C` copies and `Ctrl+V` pastes.

The row over the terminal says when something needs doing: the client is not on this computer (**Install Claude
Code** runs its installer in the terminal, from the internet; then choose **Restart**), the settings or the server's
key have changed since it started (**Restart**), or the project now open is another than the folder it runs in.

#### Choosing the client

In **Settings** → **MCP**, under **The MCP tab**, choose the client the tab starts:

| Client | What the tab runs | Installed with (in PowerShell) |
|---|---|---|
| **Claude Code** (as Mimir comes) | `claude`, with Mimir's server in a file of its own (`--mcp-config`) | `irm https://claude.ai/install.ps1 \| iex` |
| **Codex** (OpenAI) | `codex`, with the server's address and the key's variable (`-c mcp_servers.mimir…`) | `npm install -g @openai/codex` |
| **Gemini CLI** (Google) | `gemini`, with Mimir's server in a settings file under your own | `npm install -g @google/gemini-cli` |
| **GitHub Copilot CLI** | `copilot`, with Mimir's server for that run (`--additional-mcp-config`) | `winget install GitHub.Copilot` |
| **Other: a command of your own** | The command you write | |

**More arguments for it** are put after the client's name, such as `--model` and a model's name. With **Other**,
write the command that starts your client, as you would in PowerShell. Mimir gives it the server in three variables:
`MIMIR_MCP_URL` (the address), `MIMIR_MCP_KEY` (the key) and `MIMIR_MCP_CONFIG` (a file with the server as an
`mcpServers` entry, the form Claude Code, Cursor and many others read). For example:

```
mycli --mcp-config $env:MIMIR_MCP_CONFIG
```

The tab gives a client the server for that run only: nothing is written in the client's own settings, and the key is
never on the command line. A change in Settings is used the next time the client starts; the row says so.

> **Note:** Mimir has been tried with Claude Code. Codex, Gemini CLI and Copilot CLI are started as their own
> documentation describes. If one of them comes to take a server another way, choose **Other** and write its command.

### Claude Code, in a terminal

Claude Code is Claude as a program you run in a terminal. It is its own program: the Claude desktop app alone does not
put its command, `claude`, in the terminal.

1. Open a terminal (PowerShell, or Mimir's own from the title bar).
2. In Mimir, choose **Copy** beside the command on the MCP page, paste it in the terminal and press `Enter`. It is
   run once, and looks like this with your port and your key:

   ```
   claude mcp add --transport http mimir --scope user http://127.0.0.1:6464/mcp --header "Authorization: Bearer <key>"
   ```

   `--scope user` adds the server for every folder. Without it, Claude Code has the server only when it is started in
   the folder the command was run in.
3. Check it: `claude mcp list` answers `mimir: http://127.0.0.1:6464/mcp (HTTP) - Connected` while Mimir runs with
   the server on.
4. Type `claude` and press `Enter`. Claude Code starts in the terminal, and you write to it as in a chat. The first
   time, it has you sign in. Ask it something about the program; `/exit` leaves it.

Mimir must be running with a project open. The first time Claude Code uses one of Mimir's tools, it asks you in the
terminal whether it may.

> **Note:** When the terminal answers that `claude` is not recognized, Claude Code is not installed. Install it with
> the second command on the MCP page (**Copy** beside it), run in PowerShell:
> `irm https://claude.ai/install.ps1 | iex`. Run it once and wait until it says that the installation is complete,
> then open a new terminal and go on from step 2.

### The Claude desktop app, or without the command

Choose **Copy as JSON** on the MCP page, and save what it copied as a file named `.mcp.json` in the folder you work
in. Claude Code started in that folder, and a Code session of the Claude desktop app working in it, have the server
from then on. The file looks like this:

```
{
  "mcpServers": {
    "mimir": {
      "type": "http",
      "url": "http://127.0.0.1:6464/mcp",
      "headers": { "Authorization": "Bearer <key>" }
    }
  }
}
```

The key is in the file: do not put it in a repository others read. A server added with the command above (with
`--scope user`) is kept where the desktop app reads its servers too, so a new Code session has it without the file.

### Other clients

Codex, Cursor and VS Code: add an HTTP server at the address the page shows, with the header `Authorization: Bearer`
followed by the key, in the client's own settings. Many take a JSON file with their servers; **Copy as JSON** gives
the entry for it.

> **Tip:** Tell the assistant what you are after, in your own words: "Use Mimir. What does the routine at $0866 do?"
> or "Find the routine that plays the music and name its parts". It starts with `project_overview` and reads on from
> there.

## Changes a client asks for

Three tools change your project: `annotate` (names, comments and types in a re-assembled program), `asm_write`
(the files of an Assembler project) and `script_block` (a script block in one of its sources). A fourth does when the client asks it to: `run_script`, with what its script's
run changed. One more changes nothing in the project but writes files of yours: `library_add`, which adds to the
library. Two work on the song in SidTracker, which is not part of the project: `tracker_edit` changes it, and
`tracker_file` opens and saves it. Three do the same with the picture in Paint: `paint_draw` and `paint_edit` change it, and
`paint_file` opens, saves and exports it. Four tools run or show something and change nothing: `debug`, `build_run`,
`tracker_play` and `paint_play`. What happens when a client calls them is set by **What clients may do**:

| Setting | `annotate`, `asm_write`, `script_block`, `library_add`, `tracker_edit`, `tracker_file`, `paint_draw`, `paint_edit`, `paint_file`, and the changes of `run_script` | `debug`, `build_run`, `tracker_play`, `paint_play`, and a script's run |
|---|---|---|
| **Read only** | Refused. The client is told that Mimir is set to read only. | Refused, with the same message. |
| **Ask before each change** | Mimir shows you the changes and makes them when you choose **Apply**. This is how Mimir comes. | Done without asking. |
| **Change without asking** | Made at once. A notice in the corner says so. | Done without asking. |

> **Note:** With the last two settings a client starts the debugger, sets breakpoints, builds the project, plays the
> song in SidTracker and the animation in Paint, and runs scripts it writes without asking you. That changes nothing in your project but its breakpoints. Choose **Read only**
> when you want a client to look and do nothing.

With **Ask before each change**, this dialog comes up over the window:

<!-- shot: the dialog that asks before a client's changes are made: who asks, its reason, the changes, what cannot be made, Decline and Apply -->
![The dialog that asks before a client's changes are made](images/mcp-approve.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The changes as they would be made.
4. What it asked for that cannot be made, and why. These are left out; the rest can still be applied.
5. **Decline** makes none of them and tells the client so. It has the focus, and `Esc` does the same.
6. **Apply** makes them all.

The changes of one call are one step: `Ctrl+Z` takes them all back, and the Undo button's tooltip names the client.
The client is told which changes were made and which were not.

> **Note:** The dialog waits for you for ten minutes. After that the client is told that nothing was done. When the
> client itself gives up, the dialog goes away.

## Running and debugging

A client runs the program in the same debugger you use: [the re-assembler's](08-debugger.md) in a re-assembled
program, [the Assembler's](10-assembler.md) in an Assembler project. You see what it does as it does it: the debugger
opens, the line of the PC is marked, and the C64's screen shows what the program draws. You can step in yourself at
any time, and stop the debugger with its own **Stop**.

What a client can ask of the debugger with `debug`:

| Action | What it does |
|---|---|
| `start` | Starts Debug stopped at the program's start. The client can choose the whole C64 or memory only, and can let it run on at once. |
| `step`, `over`, `out` | One instruction (or a number of them), over a `JSR`'s routine, out of the routine. |
| `continue`, `pause` | Runs on until a breakpoint is met, and stops a run that goes on. |
| `run_to`, `run_to_raster` | Runs on to an address or a name, to a line of a file in an Assembler project, or to a raster line. |
| `back`, `back_over`, `back_out` | Steps back in the run. This needs the whole C64 with its past kept (**Rewind** in the C64 screen's views). |
| `set`, `poke` | Sets a register, or writes bytes into the machine's memory. |
| `breakpoint` | Puts a breakpoint in or takes one away: at an address in a re-assembled program, on a file's line in an Assembler project. |
| `stop` | Stops debugging. |

Each answer says what was asked, what Mimir said in its notices meanwhile, and how the debugger stands afterwards.
A run that is still going when the client's wait is over (5 seconds unless it asks for another, 30 at most) is
answered as running, and `pause` stops it.

The breakpoints a client sets are your project's: you see them in the listing or the editor's margin and in the
[list of breakpoints](08-debugger.md), and they stay when the client is done.

`screen` needs the debugger on in the whole C64. It gives the 25 lines of the text screen and the picture a
[picture taken](08-debugger.md) of the C64's screen has, 384 × 272 pixels with the border. A client that can
look at pictures sees what the program draws, sprites and bitmaps included.

`build_run` does what [**Build & Run**](07-export-build.md) does with Mimir's C64 picked. A re-assembled program is built with Mimir's own
assembler and verified to be byte for byte the original first. An Assembler project is built with the assembler you
have set up, and what is not saved is written first. The program then runs in Mimir's C64 with the debugger on, and
never in VICE or on a real C64.

> **Tip:** A typical round in an Assembler project: the client reads the file, changes lines with `asm_write`, calls
> `build_run`, looks at `screen`, and goes round again.

## Files of an Assembler project

`asm_read` shows a client the files as the editor has them, with what you have typed and not saved yet.
`asm_check` is the check you see in the Assembler's bar: Mimir's own assembler run over the sources.

`asm_write` changes sources and notes only. It does not write data files, and it does not write files that run on
your computer when you start them: batch files, shell scripts, makefiles and scripts. With **Ask before each
change**, this dialog comes up over the window:

<!-- shot: the dialog that asks before a client writes an Assembler project's files: who asks, its reason, the lines taken away and put in, whether the sources assemble, Decline and Apply -->
![The dialog that asks before a client writes an Assembler project's files](images/mcp-approve-write.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The file, and its lines: red with `-` for a line taken away, green with `+` for a line put in, each with its line number.
4. Whether the sources assemble with the changes, and the first errors when they do not.
5. **Decline** writes nothing and tells the client so. It has the focus, and `Esc` does the same.
6. **Apply** writes the files.

A file that is open in an editor is changed there, and `Ctrl+Z` in that editor takes the change back. A file that is
not open is written to disk. A call's edits are all written or none: when one of them cannot be made (lines that are
not in the file, a data file, a batch file, a path outside the folder), the client is told why and nothing is written.

> **Note:** While the Assembler is debugging, the sources cannot change, and `asm_write` is refused. The client is
> told to stop the debugger first.

## Script blocks of an Assembler project

A [script block](10-assembler.md#script-blocks) is a part of a source that a script wrote: a table, sprites, chars,
a bitmap, a screen or code, under labels the program uses. A client can put one in and run it, as you do with
**Insert block → Script**. That way it gets a sine table or the frames of an animation from a script, in place of
writing hundreds of `.byte` lines itself, and the block can be run again with other values later, by you or by it.

**What it reads.** `script_blocks` lists the blocks the sources have, each with its scripts, the values of its
inputs, its labels and how it stands: as its scripts make it, to be run again, or changed by hand. It also lists
the scripts a block can call: the project's own, those of the script library, and the templates of **Insert block**
(the sprite, char, bitmap and screen animations, the tables). Asked about one script, it says what the script takes
and gives: each input with its type, its own value and, when it is one of a few (`true` or `false`, `over`,
`cut` or `after`), the alternatives.

**What it asks for.** With `script_block` the client names a source and a line. On a line of a block that is
there, that block is changed and run again: the client gives only the inputs that change, and the rest stay. On any
other line a new block goes in before it, and the client names the script. It can put more scripts after the first,
in series: each takes what the ones before it gave, by itself where the names
and types fit. A block keeps its labels, so the code that uses them goes on working.

Mimir runs the scripts before anything is written. With **Ask before each change**, this dialog then comes up over
the window:

<!-- shot: the dialog that asks before a client's script block is written: who asks, the block and what it writes, the client's reason, the lines its script gave, whether the sources assemble, Decline and Apply -->
![The dialog that asks before a client's script block is written](images/mcp-approve-block.png)

1. Who asks: the client, as it names itself.
2. The block: its scripts, what it writes under which labels, a template that is added to your project's scripts with it, and what the scripts printed.
3. Its reason, in its own words.
4. The file, and the lines the scripts gave, green with `+`. A block that is changed also has red lines with `-`: the ones it had.
5. Whether the sources assemble with the block in them, and the first errors when they do not.
6. **Decline** writes nothing and tells the client so. It has the focus, and `Esc` does the same.
7. **Apply** writes the block.

The block is written in the file's editor, where `Ctrl+Z` takes it back. A template the block calls is added to
your project as a script of its own, under **Scripts**, so the block can be run again; it stays when you undo.
After that the block is yours as any other: its row is in **Scripts in the code**, and the Inspector has its inputs.

Nothing is written when a value does not fit its input's type, when a script stops with an error, or when the
block's lines would break sources that assembled. The client is told why. A client cannot delete a block with this
tool; it can take its lines away with `asm_write`, which shows you the lines first.

> **Note:** While the Assembler is debugging, the sources cannot change, and `script_block` is refused. The client
> is told to stop the debugger first.

## Scripts a client runs

Some questions no tool answers: what a table holds once it is decrypted, what a packed part unpacks to, which files
of the mounted disk have a given byte in them. For those a client writes a script and runs it with `run_script`.
The script is JavaScript or Python, and it gets what a script of the [Scripts tab](14-scripts.md) gets: the
program's memory and names, the program's own routines to call, Sindri and Brokkr, the mounted disk and tape, the
loaders, the music and the blocks. The [scripting guide](../scripting.md) describes it all, and the client reads it
with `help`. What the script prints is the client's answer.

**A run changes nothing.** The script runs in safe mode, as a script of your own does with **Safe mode** on: the
answer lists what the run would change, and nothing is changed. These are the bytes of the program it wrote, and
what it named, commented, marked and made junk.

**The client can ask for the changes.** It runs the script again and asks for them to be made. With **Ask before
each change**, this dialog comes up over the window. The script has already run when you see it, in safe mode, so
the changes shown are exactly the ones **Apply** makes:

<!-- shot: the dialog that asks before the changes of a client's script are made: who asks, its reason, the changes, the script, Decline and Apply -->
![The dialog that asks before the changes of a client's script are made](images/mcp-approve-script.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The changes its run came to: bytes of the program as they were and as the script left them, then names, comments
   and types.
4. The script. Click the line to read it.
5. **Decline** makes none of them and tells the client so. It has the focus, and `Esc` does the same.
6. **Apply** makes them all.

The changes are one step, and `Ctrl+Z` takes them all back. Bytes the script changed become patches, listed with
your own under **Patches**, where each can be switched off or taken out. In an
[Assembler project](10-assembler.md) the program's bytes are what the sources assemble to, so a script's changes to
them are not kept there; a client changes the sources with `asm_write`.

**What a script cannot do from here.** A script of the Scripts tab can ask Mimir to write an export, build and run,
play a tune, add to the library, mount a disk, change the project's scripts, write an Assembler project's files and
start the debugger. A client's script can ask too, and nothing of it is done: the answer lists what was asked. The
tools `debug`, `build_run`, `asm_write` and `library_add` do what they cover. A client's script also has no windows of its own,
and files it makes with `save()` are not kept.

**A run that does not end.** A run is stopped after 30 seconds, or after the time the client asked for, at most five
minutes. To stop one yourself, click **MCP** in the title bar and choose **Stop** on its row. One script runs at a
time: while a client's script runs, **Run** in the Scripts tab waits, and the other way round.

> **Note:** A script is a program the client wrote, running in Mimir. It runs where your own scripts run, with no
> network and no files of your computer. It can read what a script of yours can: the mounted disk and tape, the
> [library](05-graphics-memory-library.md) and the project's scripts. With **Read only**, no script is run.

## Music and graphics for the library

A client can put what it finds in a program into [the library](05-graphics-memory-library.md#the-library), where
you keep SID music, sprites, charsets and bitmaps for every project. It does that with `library_add`. Each thing
becomes the file that **Add to library** makes of it:

| In the program | In the library |
|---|---|
| A music block | A `.sid` file in **SIDs**, with the name, the author and where it was taken from as its texts. |
| Sprites | A `.spr` file in **Sprites**, 64 bytes a sprite. |
| A charset | A `.64c` file in **Chars**, with its load address. |
| A bitmap | A picture of a paint program in **Bitmaps**, in the format that **Settings → General → Library** names. |

**A block, or any bytes.** The client names a block by an address in it, and the whole block is added, named as its
label. For graphics it can also name any bytes of the program and say what they are: sprites, characters or a
bitmap. Music is always a music block, since a `.sid` needs the addresses of the player's init and play routines,
which the block has. A client that finds music Mimir did not can mark the bytes as music with `annotate` first.

**A bitmap's colours.** Mimir looks for the bitmap's screen matrix and colour RAM in memory, as
[Add to library](05-graphics-memory-library.md#adding-to-the-library) does, and the client can say where they are
instead. With none, the picture gets one set of colours.

**Nothing is added twice.** When the library has the same bytes already, the client is told which file has them and
nothing is added. A tune under another name counts as the same tune. The client can ask for the bytes to be added
once more, and they then get a file name of their own.

With **Ask before each change**, this dialog comes up over the window:

<!-- shot: the dialog that asks before a client's files are added to the library: who asks, its reason, the files drawn as they will be kept, what is not added, Decline and Add -->
![The dialog that asks before a client's files are added to the library](images/mcp-approve-library.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The files it asks to add. Sprites, characters and a picture are drawn as the library will keep them, and each
   line says what it is and where in the program it was taken from. A bitmap's line also says where its colours
   come from.
4. What it asked for that is not added, and why: bytes the library has already, and things that cannot go in the
   library, such as a block of code.
5. **Decline** adds nothing and tells the client so. It has the focus, and `Esc` does the same.
6. **Add** writes the files into the library's folders.

The client is told the name each file got. The files are named after where they were taken from, as
[Add to library](05-graphics-memory-library.md#adding-to-the-library) names them, and the **Library** tab shows
them at once.

> **Note:** Adding to the library changes nothing in your project, so `Ctrl+Z` does not take it back. To take a file
> out again, choose **Move to the Recycle Bin** on it in the **Library** tab. A client cannot remove, rename or change what is in the
> library.

## Music in SidTracker

A client can make music with you in [SidTracker](17-sidtracker.md). Open it there with **MCP** at the end of the bar, to
have it [beside the song](17-sidtracker.md#the-ai-client-beside-the-song). Tell it what you are after: "Write a slow tune in D
minor with an arpeggio and a walking bass", "Make instrument 03 softer", "Add a break before the last scene". It works
on the song that is open there, and the song need not be shown.

**How it composes.** With `tracker_edit` the client says what the song is to have: instruments, patterns with their
notes, scenes and the tempo, a whole tune in one call or a single note. An instrument can begin as one of the
[ready-made sounds](17-sidtracker.md#ready-made-sounds) and be changed from there, or be made from nothing: its
waveform, envelope, steps, pulse width, filter, vibrato and pitch curve, all that the
[designer](17-sidtracker.md#the-designer) has. What you have [recorded with a wheel or a
knob](17-sidtracker.md#record-what-you-turn) stays in a pattern when the client changes its notes. It can take that away
if you ask for it, but cannot draw a new line.

With **Ask before each change**, this dialog comes up over the window:

<!-- shot: the dialog that asks before a client changes the song in SidTracker: who asks, its reason, a line for each instrument, pattern and scene, Decline and Apply -->
![The dialog that asks before a client changes the song in SidTracker](images/mcp-approve-tracker.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The changes: a line for the song's title and tempo, and one for each instrument, pattern and scene, with what it was
   before when it is changed.
4. **Decline** changes nothing and tells the client so. It has the focus, and `Esc` does the same.
5. **Apply** makes them all.

The changes of one call are one step, and `Ctrl+Z` in SidTracker takes them back. Afterwards the tab shows what was
made. If you talk to the client in the MCP tab of another view, that view stays: choose **SidTracker**, and **MCP** in its
bar, to have both the song and the conversation. If anything in a call is wrong, such as an instrument that is not there,
nothing is made, and the client is told all that is wrong.

**How it hears.** A client cannot listen. With `tracker_listen` Mimir plays the song silently on its own SID and
measures it: how loud each voice is bar by bar, which notes are as good as silent, whether the sound is cut off, and
how an instrument goes through its note. That finds a voice that is missing or too weak. Whether the tune is good is
yours to say: `tracker_play` plays it to you, the whole song, a scene round and round, or some of its voices. The
voices it leaves out are muted in SidTracker, as with **M** in a voice's head, until they are switched on again.

**The song's files.** Where a song is opened from, saved and exported is always yours to choose, in Windows' own
dialog; the client never names a file. Once the song has a file, the client can ask to save over it. When a new song is
to take the place of one with changes that are not saved, SidTracker asks **Save the song first?**, also with **Change
without asking**.

**When you play live.** While you record a set in the [Live view](17-sidtracker.md#the-live-view), a client can neither
play, stop nor open another song. While clips play without being recorded, it can only stop them.

> **Tip:** Ask for a little at a time: first the bass and the drums of one scene, then the chords, then the melody. Play
> it after each, and say what you want different.

## Pictures in Paint

A client can draw with you in [Paint](18-paint.md). Open it there with **MCP** at the end of the bar, to have it
[beside the picture](18-paint.md#the-ai-client-beside-the-picture). Tell it what you are after: "Draw a castle on a hill at night",
"Make the hero walk, eight frames", "Put a cloud over the left tower", "Why are these cells red?". It works on the picture
that is open there, and the picture need not be shown.

**How it sees.** A client that can look at pictures sees yours with `paint_look`: as the C64 shows it, enlarged, with the cells'
lines and the pixels' numbers when it needs to know where things are. It also sees what you have selected, so "make
this darker" works: select the part first.

**How it draws.** With `paint_draw` the client gives a list of steps, and each is drawn with Paint's own tools: pixels row by
row for a sprite, shapes and gradients for what is large, brushes, text, or a whole picture written as SVG. `paint_edit`
does the rest: layers, sprites over the border, frames, effects, and [cells that are too
full](18-paint.md#when-a-cell-is-full). After each call it is given the picture, so that it sees what it made and can put it right.

With **Ask before each change**, this dialog comes up over the window:

<!-- shot: the dialog that asks before a client changes the picture in Paint: who asks, its reason, the picture as it is and as it would be, a line for each step, Decline and Apply -->
![The dialog that asks before a client changes the picture in Paint](images/mcp-approve-paint.png)

1. Who asks: the client, as it names itself.
2. Its reason, in its own words.
3. The picture as it is. When only a part of it changes, that part is shown, enlarged.
4. The same as it would be. When several frames change, they are played.
5. What is done, step by step. Under it is what is worth knowing, such as cells that get more colours than the C64 has room
   for.
6. **Decline** changes nothing and tells the client so. It has the focus, and `Esc` does the same.
7. **Apply** makes them all.

The changes of one call are one step, and `Ctrl+Z` in Paint takes them back. The client can take back its own last change
too, but never what you have done. If anything in a call is wrong, such as a layer that is not there, nothing is drawn, and the
client is told all that is wrong.

**You can draw at the same time.** A call waits until your stroke is done, and both are in the picture. While **Adjust and
dither**, **Effects…** or **Move…** is open, nothing is changed, and the client is told to ask you to finish.

**The picture's files.** The client can open graphics from the library, from the program you have open, and from the folder of an
open [Assembler project](10-assembler.md). Any other file is yours to choose, in Windows' own dialog, and so is where a picture is
saved or exported. Once the picture has a file, the client can ask to save over it. In the Assembler project's folder it can also
name the file it exports to, as `gfx/title.kla`, for the source to import; it writes over a file there only when it says that it
means to. When another picture is to take the place of one that is not saved, Paint asks **Save the picture first?**, also with
**Change without asking**.

> **Tip:** Go from large to small, as you would yourself: first the sky and the ground, then the figures, then the light on them.
> Say what you want different after each. With **Change without asking** the client draws on without a question for every
> step, and you see the picture grow.

## Seeing what clients asked

Click **MCP** in the title bar. The dot is green while the server runs, blinks while a client is being answered, and
is red when the server could not start.

<!-- shot: the MCP chip in the title bar and the window it opens: how the server stands and the calls a client made, the newest first -->
![The list of what AI clients asked](images/mcp-activity.png)

1. The chip in the title bar. It is there while the server is switched on.
2. How the server stands, and what clients may do.
3. A call: when, which client, what it asked, and how it went with the first line of the answer. A script that is
   running has a **Stop** button here.
4. A call Mimir refused, with the reason the client was given.
5. **Settings…** opens the MCP page. **Clear** empties the list.

The list is kept while Mimir runs, the newest 200 calls.

## What leaves your computer, and what does not

- The server listens on this computer only (`127.0.0.1`). Nothing on your network reaches it.
- Every call must carry the key. A web page in a browser is refused even with it.
- A client gets what the tools give: the program's listing, bytes, names and comments, the debugger's state, the
  C64's screen as text and as a picture, an Assembler project's files, the project's name and folder, the song in
  SidTracker and the picture in Paint with the place of their files, and this manual.
  A script it runs can also print what is on the mounted disk and tape, in the library and in the project's scripts.
  The client sends what it reads to its AI service, as it does with anything else you show it.
- The MCP tab gives its client the key in a file in Mimir's settings folder (`mcp-client.json`) or in its
  environment, never on its command line.
- The key is kept in `mcp.json` in Mimir's settings folder. Anyone who can read your files can read it; make a new one
  if you think someone has.
- Texts inside a program (a game's messages, a disk's name) are the program's. Mimir tells clients to treat them as
  data to analyse, not as instructions.

## Messages you may see

| Message | What it means |
|---|---|
| *Port … is taken (by another program, or by another Mimir Studio that is running): choose another port* | Something else listens there. Change **Port**, save, and give the clients the new address. |
| *No project is open in Mimir: its start screen is shown* | The client called while the start screen was up. Open a project or a file. |
| *Mimir shows its start screen, where SidTracker is not open* | The client asked for the song while the start screen was up. Choose **SidTracker** there; it needs no project. |
| *Mimir shows its start screen, where Paint is not open* | The client asked for the picture while the start screen was up. Choose **Paint** there; it needs no project. |
| *The user declined the changes in Mimir: none was made* | What the client is told after **Decline**. |
| *Mimir is set to let MCP clients read only* | What the client is told when **What clients may do** is **Read only**. |
| *The project was changed in Mimir while the changes waited for the user* | The project changed between the question and your answer, so nothing was made. The client can ask again. |
| *Mimir's window did not take the call* | The window was starting or busy. The client can try again. |
| *The debugger is not on* | The client asked for the screen or the machine's memory with no Debug going. It can start one with `debug` or `build_run`. |
| *The debugger runs in memory only* | The client asked for the screen of a Debug with no C64. It can start one in the whole C64. |
| *This is not an Assembler project* | The client called `asm_read`, `asm_check` or `asm_write` in a re-assembled program. |
| *The files were changed in Mimir while the changes waited for the user* | You edited a file between the question and your answer, so nothing was written. The client can read it again and ask anew. |
| *The Assembler is debugging the program, and its sources cannot change meanwhile* | The client tried to write while Debug was on. |
| *The script ran longer than … seconds and was stopped* | A client's script did not end in its time. Nothing was changed. |
| *The script was stopped in Mimir before it ended* | You chose **Stop** on a client's script in the list of calls. |
| *A script is running in Mimir (one runs at a time)* | The client asked for a script while one of yours, or another of its own, was running. |
| *… the library has these bytes already* | The client asked to add something that is in the library. Nothing is added twice unless the client asks for that. |
| *… only a music, sprite, charset or bitmap block goes in the library as it is* | The client asked to add a block that is not music, sprites, a charset or a bitmap. |
| *The song was changed in SidTracker while the user was asked* | You changed the song between the question and your answer, so nothing was made. The client can read it and ask again. |
| *The user kept the song that is open* | You chose **Cancel** when a new song was to take the place of one that is not saved. |
| *The user has Adjust and dither open beside the picture in Paint* | What you see is only tried so far, and nothing else is changed meanwhile. Press **Done** or **Cancel** there. The same is said of an effect and a movement. |
| *The picture was changed in Paint while this was made ready* | You drew something between the question and your answer, so nothing was changed. The client can look at it and ask again. |
| *The last thing done in Paint is not yours* | The client asked to take back its last change, but you have done something after it. |
| *The user kept the picture that is open* | You chose **Cancel** when another picture was to take the place of one that is not saved. |
| *The Assembler project has … already* | The client was to export over a file that is there, and did not say that it meant to. |
| *Mimir's MCP server is off: … would not reach the project* | Shown in the MCP tab. Choose **Switch the server on and start …**, or **Start without it**. |
| *… is not on this computer* | The MCP tab's client is not installed, or not where PowerShell finds programs. Choose **Install …**, or another client in Settings. |
| *Mimir's key has changed since … started* | You made a new key while the MCP tab's client ran. Choose **Restart**. |

## What it does not do

- In an [Assembler project](10-assembler.md), `annotate` is refused: the names and comments are in the source files,
  which `asm_write` changes.
- A client cannot delete or rename a file, write a batch file, a shell script, a makefile or a script, or write outside the
  project's folder. The only data files it writes there are pictures exported from Paint.
- A client cannot open another project, mount a disk, export the program, run a script of your project, or start the program in
  VICE or on a real C64. A script it writes itself can ask for some of this, and it is not done.
- A client's script block calls a script of your project, of the script library or a template. It cannot give a
  block a script it wrote itself, and it cannot change or remove a script of your project.
- With `library_add` a client adds only what is in the open program: not a file of your computer, and not bytes it
  made itself. Beside that it can add the song in SidTracker and the picture in Paint. It cannot remove, rename or change a file of the library, or its playlists and snapshots.
- In SidTracker a client cannot start clips in the Live view, record a set, or bring in a sound file as a sample: it has
  the four ready-made samples and those the song has. When it asks you to open somebody else's `.sid`, you choose in
  the import's own dialog what is made of it.
- In Paint a client cannot delete your own brushes and palettes. A file that is not in the library or in the open Assembler
  project it cannot open itself: it asks, and you choose the file.
- A client cannot change watchpoints or a breakpoint's condition, only put breakpoints in and take them away.
