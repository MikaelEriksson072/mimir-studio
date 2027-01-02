# Mimir Studio user manual

This manual explains every part of Mimir Studio, a part at a time, with pictures of the window and numbered notes on
what each picture shows. Read it in order the first time, or go straight to the part you need.

In Mimir, the manual is in the title bar: the **?** button (**User manual**) opens it as a tab beside the code, with
its contents, a search box and the pictures. The **PDF** button in its head saves the whole manual, with its
pictures, as one PDF where you choose; the command palette's "Save the user manual as a PDF…" does the same.

## Contents

| Part | What it is about |
|---|---|
| [1. Getting started](01-getting-started.md) | Installing, the start screen, projects and work without one, the showcase demo, the window, the command palette and Settings |
| [2. Opening programs, disks and tapes](02-opening-files.md) | PRG files, disk images, tape images, cartridges and VICE snapshots; the loaders Mimir reads; the analysis overview |
| [3. The listing](03-listing.md) | Reading and shaping a program: blocks, labels, comments, the hover boxes, references, patches and the right-click menu |
| [4. The side panel, the inspector and the bottom panel](04-side-panel-inspector.md) | The Explorer, Blocks, Symbols and Bookmarks views, the inspector and the lists under the code |
| [5. Graphics, memory, music and the library](05-graphics-memory-library.md) | The Graphics and Memory tabs, SID music, and the library of tunes, sprites, charsets, bitmaps and snapshots |
| [6. Unpacking and packing](06-unpack-pack.md) | Packed programs unpacked by Sindri, drive code, and packing with Brokkr or Exomizer |
| [7. Export, verify and build](07-export-build.md) | The source Mimir writes, the round trip that checks it, Build & Run, build templates and Git |
| [8. Debugging in Mimir's C64](08-debugger.md) | The debugger: stepping, breakpoints and watchpoints, the C64 screen, the load timeline, running backwards |
| [9. Cheats](09-cheats.md) | Finding unlimited lives and other cheats in a game, as a freezer's trainer finder does |
| [10. The Assembler](10-assembler.md) | Writing your own C64 programs: Assembler projects, the editor, its tools and its debugger |
| [11. The screen editor](11-screen-editor.md) | Drawing C64 text screens in their characters and colours |
| [12. The file manager](12-file-manager.md) | The Files window: the PC, disk images, tapes and a C64 Ultimate side by side, and directory art |
| [13. C64 Ultimate](13-c64-ultimate.md) | Working with a real C64 on your network |
| [14. Scripts](14-scripts.md) | An overview of scripts; the [scripting guide](../scripting.md) has the rest |
| [15. Keyboard shortcuts](15-keyboard.md) | Every key, by where it works |
| [16. AI clients (MCP)](16-ai-clients.md) | Letting an AI assistant (Claude Code, Codex, Cursor) read the project, name and comment what it finds, compose in SidTracker and draw in Paint |
| [17. SidTracker](17-sidtracker.md) | Writing SID music in patterns or drawing it in a piano roll, shaping its sounds with handles, playing it live and making a `.sid` of it |
| [18. Paint](18-paint.md) | Drawing C64 pictures, characters and sprites, animating them, and making a palette of your own |

## For those who change Mimir

The parts are the files `NN-*.md` in this folder, in the order of their numbers; Mimir bundles them, and a new part
needs no more than its file. The pictures in `images` are made from the app itself: each one is set up and marked by
`apps/desktop/scripts/manual-shots/NN-*.ts` (a file per part), and

```
pnpm --filter @mimir/desktop build
pnpm --filter @mimir/desktop docs:shots              # every picture
pnpm --filter @mimir/desktop docs:shots listing-     # those whose names start with listing-
```

makes them again. The comment `<!-- shot: … -->` above each picture says what it shows, and the numbered list under
it has a line for each marker: `apps/desktop/test/manual.test.ts` checks that the two agree, that every picture is
there and that every link leads somewhere.
