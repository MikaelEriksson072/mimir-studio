# AI clients (MCP)

Mimir can let an AI assistant work in the project you have open. The assistant runs in a program of its own, such as
Claude Code, Codex or Cursor, and connects to Mimir through **MCP** (the Model Context Protocol), which is how such
programs are given tools. Through Mimir's tools it reads the listing, the blocks, the cross-references and the bytes
of the program, searches them, and reads this manual. It can also name what it finds, comment it and say what bytes
are, and Mimir asks you before any of that is done.

Use this part when you want help taking a program apart: ask the assistant what a routine does, let it find where the
lives are counted, or let it name and comment a loader while you look at something else.

> **Note:** Mimir has no AI of its own and sends nothing anywhere. The assistant is the program you connect, with your
> own account in it. What it reads from Mimir goes to the AI service that program uses.

## What a client can do

Mimir gives a client nine tools. All but the last only read.

| Tool | What it gives |
|---|---|
| `project_overview` | What is open: the project, its files and where they load, the program start, the blocks by type, music, raster interrupts and loaders found, whether it looks packed, and how many problems there are. |
| `listing` | The program as source, each line with its address and an instruction's bytes, from an address or a name on. At most 400 lines an answer; the answer says where the next part starts. |
| `blocks` | The blocks with their range, type, size, name and why the analysis read them so, by type or range. |
| `xrefs` | Who refers to an address (calls, jumps, reads, writes, pointers), and what the line there refers to. |
| `memory` | The program's bytes as a hex dump with their text, at most 2048 bytes an answer. |
| `search` | Lines of the source with a text, or places in memory with a series of bytes (`??` is any byte). |
| `problems` | What the analysis is unsure of: errors, warnings and tips. |
| `help` | A search in this manual and the [scripting guide](../scripting.md). |
| `annotate` | Changes to the project: a name for an address, a comment on a line, a comment above a block, what bytes are (as **Mark as** in [the listing](03-listing.md)), and junk areas. |

A client cannot run or debug the program, write files, build, run scripts or change settings.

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

What happens when a client calls `annotate` is set by **What clients may do**:

| Setting | What happens |
|---|---|
| **Read only** | The changes are refused, and the client is told that Mimir is set to read only. |
| **Ask before each change** | Mimir shows you the changes and makes them when you choose **Apply**. This is how Mimir comes. |
| **Change without asking** | The changes are made at once, and a notice in the corner says how many. |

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

## Seeing what clients asked

Click **MCP** in the title bar. The dot is green while the server runs, blinks while a client is being answered, and
is red when the server could not start.

<!-- shot: the MCP chip in the title bar and the window it opens: how the server stands and the calls a client made, the newest first -->
![The list of what AI clients asked](images/mcp-activity.png)

1. The chip in the title bar. It is there while the server is switched on.
2. How the server stands, and what clients may do.
3. A call: when, which client, what it asked, and how it went with the first line of the answer.
4. A call Mimir refused, with the reason the client was given.
5. **Settings…** opens the MCP page. **Clear** empties the list.

The list is kept while Mimir runs, the newest 200 calls.

## What leaves your computer, and what does not

- The server listens on this computer only (`127.0.0.1`). Nothing on your network reaches it.
- Every call must carry the key. A web page in a browser is refused even with it.
- A client gets what the tools give: the program's listing, bytes, names and comments, the project's name and folder,
  and this manual. The client sends what it reads to its AI service, as it does with anything else you show it.
- The key is kept in `mcp.json` in Mimir's settings folder. Anyone who can read your files can read it; make a new one
  if you think someone has.
- Texts inside a program (a game's messages, a disk's name) are the program's. Mimir tells clients to treat them as
  data to analyse, not as instructions.

## Messages you may see

| Message | What it means |
|---|---|
| *Port … is taken (by another program, or by another Mimir Studio that is running): choose another port* | Something else listens there. Change **Port**, save, and give the clients the new address. |
| *No project is open in Mimir: its start screen is shown* | The client called while the start screen was up. Open a project or a file. |
| *The user declined the changes in Mimir: none was made* | What the client is told after **Decline**. |
| *Mimir is set to let MCP clients read only* | What the client is told when **What clients may do** is **Read only**. |
| *The project was changed in Mimir while the changes waited for the user* | The project changed between the question and your answer, so nothing was made. The client can ask again. |
| *Mimir's window did not take the call* | The window was starting or busy. The client can try again. |

## What it does not do

- The debugger, Mimir's C64 and its screen are not reachable from a client.
- In an [Assembler project](10-assembler.md) the tools show the program as it assembles; a client cannot read or change
  the project's source files, and `annotate` is refused.
- A client cannot open files, export, build or run scripts.
