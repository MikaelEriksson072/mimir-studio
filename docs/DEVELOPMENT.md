# Mimir Studio: development notes

How the project is built and tested, what every feature does in the code, the end-to-end tests flow by flow, and the
deliberate changes from the prototype engine. For what the app is and how to use it, see the [README](../README.md).
The full technical specification (Swedish) is in [spec.md](spec.md); it is also shown in the app (the command palette's Open the technical specification).

## Requirements

- Node.js 22.12+ (Electron 44's minimum) and pnpm 9 (`corepack enable pnpm`)
- Optional: Java + [Kick Assembler](http://theweb.dk/KickAssembler/) `KickAss.jar` (verification against the real assembler, builds)
- Optional: VICE `x64sc` (Build & Run)

KickAss.jar and x64sc are auto-detected under `C:\C64\...` (and `KICKASS_JAR` / `VICE`); change them in **Settings → Toolchain**.

## Commands

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm test
```

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the Electron app (electron-vite, HMR) with the demo program loaded |
| `pnpm test` | All Vitest suites: core (round-trip, fast-check fuzz, differential vs. the prototype, real KickAss.jar when installed), CLI, desktop main process |
| `pnpm typecheck` | `tsc` for every package (main/preload, renderer and the e2e tests separately) |
| `pnpm build` | CLI bundle (`packages/cli/dist`) and the Electron app (`apps/desktop/out`) |
| `pnpm mimir <cmd>` | CLI from source: `analyse`, `verify [--kickass]`, `export -o <dir>`, `unpack <file.prg \| disk.d64 \| tape.tap>`, `demo` |
| `pnpm --filter @mimir/desktop e2e` | Builds the app and runs the Playwright-for-Electron tests in `apps/desktop/e2e` |
| `pnpm --filter @mimir/desktop package` | Builds the app and packages it for Windows with electron-builder (installer + portable exe in `apps/desktop/release/<version>/`) |
| `pnpm --filter @mimir/desktop docs:api` | Writes `docs/scripting-api.md`, the scripts' API reference, from what the script editor suggests (`src/lib/guide.ts`); `test/guide.test.ts` fails while it is out of date |
| `pnpm --filter @mimir/desktop docs:shots [name…]` | Makes the user manual's pictures (`docs/manual/images`) from the built app (`build` first): each set up, marked with numbered markers and cut as `scripts/manual-shots/NN-*.ts` says (a file per part of the manual); names given make only those (`listing-` those starting so). `MANUAL_SHOTS_LOOK=1` also writes the whole window and its accessibility tree to the temp folder, to write a new picture from. `test/manual.test.ts` checks that each picture's markers match the numbered list under it |

`FUZZ_RUNS=5000 pnpm --filter @mimir/core test` runs a longer fuzz session.

### End-to-end tests (Playwright for Electron)

```bash
pnpm --filter @mimir/desktop e2e
```

The script runs `electron-vite build` and then `playwright test`, which starts `out/main/index.js` with
`_electron.launch` and a fresh `--user-data-dir` per test (no saved settings, no projects, no autosaved work), in a
window of 1480 × 920 as the app opens it on a screen it fits on (a smaller screen, a 1440 × 900 laptop's say, would
shrink it to its work area and the listing's tools into the ⋯ menu); the fixture answers the start screen with *Without a project*, so the demo program is loaded (`test.use({ start: 'none' })`
leaves the start screen to the test, and `launchApp(userData)` starts the app again with the same profile). No browser download is needed; the tests use the Electron binary from `node_modules`.
To rerun them without rebuilding: `pnpm --filter @mimir/desktop exec playwright test` (`--debug` opens the
Playwright inspector).

| Test | Flow |
|---|---|
| shows the analysed demo listing | the listing appears, the cursor is on `start`, the round-trip is not verified yet |
| rename, mark as bytes, verify, undo and redo | `G` to `var_092d`, `N` renames it and every reference in the listing and the cross-reference panel follows; `Shift+↓` selects `$091e–$0925` and `D` marks it as bytes; `F7` shows "round-trip verified" in the status bar (with KickAss.jar when it is configured); `Ctrl+Z` twice restores the original, `Ctrl+Y` twice brings both edits back |
| a selection shows how many bytes it takes in, in the right margin beside it | `G` with `$0816-$0826`: *17 bytes ($11)* beside `$0816`'s line at the listing's right edge; a click on one line shows none, the `$0810` header *86 bytes ($56)*; `colors_0939-$0ab4` (*380 bytes ($017c)*) scrolled past its first line keeps the count at the listing's top; with `V` it stands left of the Text columns; in the source tab `Shift+↓` from `BasicUpstart2(start)` to the start of the `.fill` line *12 bytes ($0c)*, `Shift+End` *15 bytes ($0f)* beside the first line, `→` hides it |
| a label clicked shows who references it in a box beside it | a click on `irq_08b7:` opens *References to irq_08b7* under the line (which a right-click still reaches anywhere), right of the code it lies over: `0839 low byte lda #<irq_08b7 start+41` and `083e high byte lda #>irq_08b7 start+46` (the lines that set the IRQ vector, which the analysis has no reference for); a click on the first goes to `$0839`, `Esc` comes back to `$08b7` with the box and that row marked, `Esc` again closes it; on `var_092d:` the box has `ldx` (read) and `inc` (read+write) in `loop_08c2`, a click on the `.byte` line under the label closes it and a double-click on the label opens *Label at $092d* with no box; `X` on `irq_08b7` lists the same two lines with an *In* column; the *Symbols* view → `sine_09b5` goes there with the box (`lda sine_09b5,x`); the `.label ptr_fb` line in the file head: `sta ptr_fb`, `sta ptr_fb+1`, `jmp (ptr_fb)` |
| select large ranges and merge the blocks inside them into one | two small user blocks are marked inside `$0939–$0ab4`, then `G` with `colors_0939-$0ab4` selects the range and `D` turns it into one Data block (verified with `F7`); after `Ctrl+Z`, `Shift`+click on block headers selects whole blocks, dragging from one header to another selects both and `T` merges them into one Text block, and dragging past the bottom edge scrolls the listing |
| a text block can be set to .byte with D or the inspector | `G` to `txt_0960`, `D` turns the detected Text block into a user Data block with `.byte` rows; after `Ctrl+Z` the inspector's Type → Bytes (.byte) does the same |
| insert empty lines, remove them and undo, and write a comment line between them or in place of one | `Shift+Enter` on `start` puts an empty line above `start:`, twice two; `F7` still verifies; a right-click on one offers *Turn into a comment line…*, *Turn into a comment block…*, *Comment line above it…*, *Comment block above it…*, *Remove empty line*, *Remove all 2 empty lines here* and *Insert another empty line*; `Shift+Backspace` takes one away, `Ctrl+Z` brings it back; right-click → *Insert above* → *Empty line* does the same on another line; with two empty lines above `start:` a double-click on the second writes `// set up the raster IRQ` between them and `F7` verifies; *Move the comment line above it* on the first puts it above both; emptied, the comment goes and the two empty lines stay; `Ctrl+Z` brings it back; *Move the comment line here, in place of the empty line* on the second under it leaves one empty line above it (`Ctrl+Z` back); with the comment emptied, *Turn into a comment line…* on the first shows *in place of the empty line* in the editor's help, `Esc` leaves both empty lines, and `clear the screen` + `Enter` leaves `// clear the screen` and one empty line; `Ctrl+Z` brings both back |
| insert a comment line and a comment block, edit and remove them | `/` on `start` writes a `//` line above `start:`, `*` on `sine_09b5` writes a `/* … */` block (`Ctrl+Enter` saves) and `F7` still verifies; double-click edits the line, emptying it removes it, `Ctrl+Z` brings it back; the context menu acts on the line it was opened on |
| Escape closes the right-click menu, and only that: the listing does not go back | after `G` to `$3000` a right-click opens the menu and `Escape` closes it, the cursor staying on its line; the same with the *Memory banking* submenu open; with the keys `↓` three times lights *Insert above*, `→` opens its submenu, `Escape` closes only that and a second `Escape` the menu; a second `Escape`, without a menu, goes back from before the `G` |
| pointing at an undocumented opcode says what it does and the flags it changes, in the listing and the source | at `$08e6` the demo's `lax`, `sax` and `dcp` have tooltips on their mnemonic: `lax ($af, abs) - undocumented opcode`, *Loads A and X with the same byte.*, `A = X = M`, *Flags: N Z*; `sax` *also called aax* … *Flags: none change*; `dcp` … *Flags: N Z C*; a documented mnemonic has none; in the source view, Monaco's hover on `dcp` (found with `Ctrl+F`, shown with `Ctrl+K Ctrl+I`) says *dcp - undocumented opcode, also called dcm*, what it does and *Flags: N Z C* |
| set the memory configuration ($01) code runs with | on the demo's first `sta VIC_BORDER_COLOR` the status bar shows `$01 $37`; right-click → *Memory banking* → `$34` (under *Memory configuration ($01)*) turns it into `sta $d020` and `F7` still verifies; the inspector sets `$35` for the block (the name returns); `Ctrl+Z` twice goes back to the detected `$37` |
| the listing shows memory addresses or line numbers | the left column shows `0810` for `start:`; *Line* numbers every row 1, 2, 3 … like the `.asm` file (blank lines too), the choice survives a reload, *Address* brings the addresses back |
| set the program start by hand | the Explorer shows `$0810 start BASIC SYS`; typing `sub_0866` makes that `start` (the stub becomes `BasicUpstart2(entry_0810)`) and `F7` still verifies; `$9000` is refused; *Clear* goes back to RUN and the detected start (the Explorer line says how Build & Run starts it: RUN or `sys 2150`); right-click → *Program* → *Set as program start* and *Clear program start ($0866)* work, `Ctrl+Z` undoes |
| show data as code to find code that is marked as data | *Data as code* shows the color table `.byte $06, $0e…` as `asl $0e…` (header tagged *as code*) and `F7` still verifies; `C` marks it as real code, `Ctrl+Z` undoes, *Show as classified* switches back |
| Data as code keeps the line in view where it is on screen, both ways | with the cursor at `$3000`, below the tables and graphics that become many lines of code, its row is at the same height on screen after *Data as code* and after *Show as classified*; scrolled away from the cursor, the top row with bytes stays at its height both ways |
| merge a block with the block before or after it | right-click on `txt_0960` → *Block* → *Merge with previous block (Text) → Text* gives one Text block `$0949-$0984`, the inspector's *Merge with next* makes it `$0949-$09b4`, `F7` verifies, `Ctrl+Z` twice gives the three blocks back |
| drag a byte at a block's edge into the block next to it | the line `$0960` shows the drag tip; dragged by its address onto the text at `$0949` the block is marked and *↑ Move $0960 into the Text block above* shows, `Esc` cancels; dropped, the text becomes `$0949-$0960`; the table's last line dragged by its bytes gives `$0948` to the text (the table stays a Color table, `$0939-$0947`); dropped elsewhere nothing moves, and dragging the source text still selects; right-click → *Move $0961 into the previous block (Text)*; `Ctrl+Z` three times and `F7` |
| merge a range into one block after confirming it | in `colors_0939`, `M` takes the start and type (Table) from the block, so only the end `$0ab4` is typed; the summary lists the blocks that become one Bytes block; *Back* and *Cancel* change nothing, *Merge N blocks* gives one Data block `$0939-$0ab4`, `F7` verifies and `Ctrl+Z` undoes; a range ending at `$096f` reports the cut `$0970–$0984`, and `$3900` (past the file) is refused |
| patch: new code over the selected lines, marked, saved as a PRG, exported, removed | on `raster-demo.prg`, `fx_091e` and two more lines selected, `P` opens *Patch $091e–$0925* with their code, each line's address and bytes beside it (`091e`, `091e ad 1b d4`, `0921 29 0f`, `0923 8d e7 db`); the cursor is on `lda`, `Tab` goes to `and`, `sta`, round to `lda`, `Shift+Tab` back to `sta`; `Enter` at the end gives a line indented like the others, and `nop` there is `0926 ea`, marked past the range; typing `lda #$02` at `lda` writes over all of `lda SID_OSC3`, which moves to the *Original* column, and editing `and #$0f` to `and #$01` moves it there too (*8 of 8 bytes*); *Keep the cycle count* shows each line's cycles (`2`, `2`, `4`, `2`) and *Cycles 10 of 10, the same as the original* at the bottom, `lda #$02` / `sta $d020` with 3 NOPs is *2 too many*, four `lda #0` leave *2 left to use*, and `bne *+2` (`2/3`) is refused on line 1 (the original has no branch); 9 bytes are refused until *Overwrite past the range* is ticked (*9 of 8 bytes; 1 byte past the range, over $0926*); `lda #$02` / `sta $d020` named *red border* is *5 of 8 bytes; the other 3 become NOP ($ea)*; the listing has the `==== patch "red border"` line, five rows marked *patched* and the *patch red border* tag, Explorer → Patches lists it, `F7` verifies; `P` on it edits it (`inc $d020`); its switch in the Explorer turns it off (no row marked, `lda SID_OSC3` back, *0 of 1 on*) and on again; *Save as PRG* writes `1e 09 ee 20 d0 ea ea ea ea ea`, the export `patches/red_border.asm` (`.pc = $091e "red border"`, `inc $d020`, `.fill 5, $ea`) and `original/raster-demo.prg` as loaded; *Remove* brings the bytes back and `Ctrl+Z` the patch |
| patch with the cycle count kept, where the original has a branch: the code must have the same branch | on the demo's first `inx` / `bne` loop, *Keep the cycle count* shows *varies as the original: bne (2/3)* and *the same as the original*; `iny` over `inx` keeps it so, `nop` over the `bne` gives *the code needs bne (2/3), as the original has* and *Apply patch* is disabled |
| real addresses instead of the hardware include file | Settings → Kick Assembler output → *Real addresses* turns `sta VIC_BORDER_COLOR` into `sta $d020` with the comment *Border color* (hovering `$d020` names `VIC_BORDER_COLOR`), the `#import` line goes away and `F7` verifies; choosing the include file brings the names back |
| save a block as a binary file loaded with .import binary | the inspector's *Save as a binary file* on `sine_09b5` shows the *binary* badge and `.import binary "data/sine_09b5.bin"`, `F7` verifies; the export writes `data/sine_09b5.bin` with the table's 256 bytes; unticking writes it in the source again |
| F7 right after an edit verifies that edit | `D`, `W` and `T` on three ranges, each followed at once by `F7`: every time the status bar shows "✓ round-trip verified" for the edited state (verification waits for the analysis of the edit) |
| comment a zero-page variable on its .label line, with the keys, the menu and the inspector | a click on `.label ptr_fb = $fb` shows *Zero-page variable* in the inspector; `;` opens *Comment at $fb* (marked editor) and writes `// screen pointer` at the end of the line, `/` puts `// set by the raster irq` above it; the inspector shows both, its *Comment* makes it two lines and its *End-of-line comment* changes the other; right-click → *Comment above the .label line* → *Comment block…* opens the two lines as a block; `F7` verifies; `Ctrl+Z` brings back `// screen pointer` |
| rename a zero-page variable from its .label line | `.label ptr_fb = $fb` carries the *zero page* tag; a double-click opens *Zero-page variable at $fb* (marked editor), `start` is refused as taken, `fx_ptr` renames `sta fx_ptr+1` too and `F7` verifies; `N` and right-click → *Rename zero-page variable fx_ptr…* work on the line, empty restores `ptr_fb` |
| rename the label an operand names from its line: Shift+N and the context menu | right-click on `loop_08bc: lda colors_0939,y` shows *Rename loop_08bc…* and *Rename colors_0939…*; the latter opens *Label at $0939* under the line, `loop_08bc` is refused as taken, `raster_colors` renames every reference (the cursor stays on `$08bc`, *Undo: Rename $0939 to raster_colors*) and `F7` verifies; on the line `N` opens `loop_08bc`, `Shift+N` `raster_colors`; `Ctrl+Z` brings `colors_0939` back; on `sta ptr_fb+1` the menu has *Add label at $0908…* and *Rename zero-page variable ptr_fb…* (the marked editor), on the third byte of `.byte <fx_0919, …` *Rename ptrlo_0931…* and *Rename fx_091e…* |
| click the +offset after a label to go to label + offset | on `inc smc_08ef+1` the label goes to `$08ef`, the `+1` (its own link, titled *Go to $08f0 (smc_08ef+1)*) to `$08f0` |
| bookmarks: notes on addresses, listed by address, a click shows the note and a double-click goes there | `B` on `start` opens the *Add bookmark* editor in the sidebar, titled `start` and focused, with the `jsr CLRSCR` line visible beside it; a click on `jsr sub_0866` and *Cursor line* make the address `$0813`, `Esc` closes it without saving; again on `start` (`$0001` is refused as not loaded), `Ctrl+Enter` saves it and the row gets the margin mark, the activity bar shows 1; right-click → *Add bookmark…* on `sine_09b5`; `Ctrl+B` lists `$0810 Set up`, `$09b5 sine_09b5`, a click shows the whole note and another hides it, a double-click goes to `$09b5`; `F2` / `Shift+F2` go round them; the margin mark opens the note in the list; `B` on the line edits it, *Delete* removes it and `Ctrl+Z` brings it back |
| a bookmark on an area: B on a selection keeps its end, the area has a stripe in its colour and a jump goes to its first line | a click on `$0810` and Shift+click on `$0816`, then `B`: *Add bookmark* has *Address* `$0810` and *End address* `$0816`, the lines are selected and the toast says *Bookmark added at $0810–$0816*; the three lines get an amber `.bm-area` stripe (`first` on `$0810`, `last` on `$0816`, none on `$0817`) and the list shows `$0810–0816`; *Violet* turns the stripe violet; `F2` and a double-click in the list go to `$0810 · start` with the line in view; *End address* `$0800` is refused, a click on `$0819` and *Cursor line as the end* make it `$081b`, an empty end leaves the mark without a stripe and `Ctrl+Z` brings the area back |
| fold and unfold blocks | the header button folds `sine_09b5` ('33 lines folded') and unfolds it; `F` folds the block at the cursor, the arrow keys stop on the folded header, `G` to `$09c5` unfolds it; the palette folds every non-code block and unfolds all |
| a BASIC program is listed a line at a time, in its own colour, and is folded when it opens | the demo's `BasicUpstart2(start)` keeps `// 10 SYS2064 ($0810)` in the BASIC colour and is not folded; `hello.prg` (`10 PRINT"{CLR}HELLO"`, `20 POKE53280,0`, `30 SYS2088`) opens with *BASIC · $0801-$0827* folded and the cursor on `$0828 · start`; unfolded, the three lines stand above their `.byte` rows (`080f` starts `.byte $1c, $08, $14, $00, $97`) in `--syn-basic`, not the comment colour of *the end of the BASIC program*; *Data as code* on and off (a new analysis) leaves the block unfolded |
| exclude a block from the build | right-click on `sine_09b5` → *Block* → *Exclude block from the build*: the header says *not built*, the listing shows `#if INCLUDE_sine_09b5`, `.label sine_09b5 = $09b5`, `#endif` and `// #define INCLUDE_sine_09b5`; `F7` verifies with '(256 bytes left out of the build)'; the inspector's *Include in the build* puts it back |
| text in mixed case | the inspector turns `txt_0985` from *Text (screen codes)* into *Text (screen codes, mixed case)*: `.encoding "screencode_mixed"` and `.text "hello from the mimir studio demo!   enjoy!!"`, the preview follows, `F7` verifies |
| open a PRG, save and export through stubbed file dialogs | `dialog.showOpenDialog`/`showSaveDialog` are replaced in the main process (`electronApp.evaluate`), then `Ctrl+O` loads `fixtures/prg/raster-demo.prg`, `Ctrl+S` makes a project of the work in a temp folder and `Ctrl+E` verifies and exports it to the project's `source` (no `NOTES.html`: nothing to put in it) |
| the export writes NOTES.html, or NOTES.txt when set, with the bookmarks and comments | a bookmark on `start` (with `<raster>` in its note) and a comment line above it; the export's `NOTES.html` has the title, the escaped note, `raster-demo.asm, line N` for the `jsr CLRSCR` line, the export time and the comment line; the bookmark is not in the `.asm`, the comment is, and README.md names `NOTES.html`; after Settings → *Bookmarks and comments in the export* → NOTES.txt the export writes `NOTES.txt` instead (the note as written, `>` on line N) and README.md names it |
| the Terminal button opens a terminal in the project folder | `child_process.spawn` is wrapped in the main process so no window opens: before any dialog the terminal starts in the home folder (`cmd.exe` with `start "Mimir Studio" /D … powershell.exe -NoLogo -NoExit -Command …`), after `Ctrl+E` in the exported folder |
| edit build.bat in the source view: the export writes it, Restore generated takes it back | the source view says *read-only* for the `.asm` and *Editable* for `build.bat`; typing `rem my own step` at its end makes it *Edited by you*; the export writes that `build.bat` (and keeps it in the `.mimir`) while `build.sh` stays generated; *Restore generated* brings the generated script back |
| build templates: Pack with Exomizer, a template of my own from the original build.bat, the export writes them | *Build template* → *Pack with Exomizer*: `build.bat`/`build.sh` pack `out\raster-demo.prg` (`sfx sys`) and start `raster-demo-exo.prg`; *Templates…* → *New template* pastes the original `build.bat` with placeholders, typing a `copy {out}\{name}.prg …` line and renaming it *Copy to D*, *Filled in for raster-demo* shows it filled in, *Use in this project*; a change to it in the editor reaches the project when the editor closes (toast); the export writes it, README names it, the `.mimir` keeps it; *Generated (the settings)* goes back |
| pack with Brokkr: checked in an emulated C64, effort max on threads, crunched data, and its own format | the Pack view packs with Brokkr by default and shows `brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg`; *Pack* builds, packs in the main process's worker thread and reports *Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810*, with the command in the build output; *Max* (`--effort max`, a pool of threads) shows, while it packs, the *Packing* card with *Build and verify the program* and *Crunch and check with Brokkr*, a disabled *Packing…* button and `aria-busy` on the activity bar's Pack button, all gone when it is done, and gives no larger file; only the settings that take effect are shown: no *More options* or *Load address*, no *$01 after* with *Start: RUN*, and *Flash the border while decrunching* unticked adds `--no-effect`; *Crunched data* (`brokkr mem …`, then `brokkr decruncher -o raster-demo-brokkr-decrunch.asm` and `.prg`) has no *Start* or border flash and *Write the decruncher too* ticked; *Decruncher's memory* then says *Takes … bytes: $c000–… in the PRG; the source goes where you #import it.*, *$0334–$03cf* and *$f7–$ff*, without *Keep free*; *No literal sequences* adds `-T 5` and `--no-literal-sequences`; *Pack* reports *Decrunched by raster-demo-brokkr-decrunch.prg in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes* and lists the three files written (the decruncher's entry and `stream`, the source to #import); unticked, the commands are one, *Decruncher's memory* goes, and it reports where the stream loads in place; *Chosen blocks* $0900–$0fff and $2000–$27ff (two selections) offer *A file for each block — 2 files, one decruncher for all*, which shows four commands (`raster-demo-brokkr-0900.prg`, `-2000.prg`, the decruncher's two) and packs *2 crunched files*, *each of the 2 files gives the same bytes* (toast: *Packed 3840 bytes into 2 files … with the decruncher*), four files listed, no *Save as…* but one for each file (stubbed save dialog, *Save raster-demo-brokkr-2000.prg*); *Format: Brokkr's own* hides *Crunch forward* and *No literal sequences*, shows `--format brokkr` (no `-T` in a self-extracting file) and packs a file whose layout has *Probabilities*, checked the same way; *Brokkr fast* shows `--format fast`, has no border flash and packs a file with the decruncher at $0100–$01d2; *Auto — the smallest* says it packs in all three formats, shows `--format auto`, rejects 0 seconds in *At most, seconds to decrunch* and with 2 shows `--max-seconds 2`, then packs and lists what each format made (three, one *(taken)*); with *Crunched data* the format is Exomizer's and *Auto* is not offered; *Decruncher's memory* (closed at first): *Decruncher at* says *Takes 201 to 229 bytes, where Brokkr finds room.*, *$0334: tape buffer* says it takes up to 229 bytes and the tape buffer has 204, *$c000: free RAM* says *$c000–$c0e4 at most*; *Tables at* → *An address of your own…* shows *Tables address*, $c080 says it overlaps the decruncher, $c400 says *Takes 156 bytes: $c400–$c49b.*; *Zero page at* *$22: BASIC temp pointers* says *$22–$2a*; *Keep free* $0334-$03ff says *Keeps 204 bytes free* (`$d000-$c000` says *the last address comes before the first*); all this shows `--zp $22 --at $c000 --table $c400 --keep $0334-$03ff` and packs a file with the decruncher at $c000–$c0c8 and its table at $c400–$c49b; no *Folder* or *Choose…* in the view, *Save as…* on the result |
| pack with Exomizer: the whole build or chosen blocks, checked with desfx, saved with a dialog | Exomizer chosen in the Pack view; Settings shows an Exomizer (the installed app's `resources\exomizer\exomizer.exe`); the Pack view shows `exomizer sfx sys -o raster-demo-exo.prg raster-demo.prg`, *Pack* builds, packs and reports *Decrunched by desfx: $0801–… has the same … bytes, and it starts at $0810*, the build output has the command, and *Save as…* (stubbed dialog) writes a PRG loading at `$0801`. *Chosen blocks*: right-click → *Program* → *Pack block with Exomizer* on `$0810`, a warning that the BASIC line is left out, *Selection* `$0810–$37ff` from *Go to*, a block unticked and ticked again, *Jump to* `$0810` and no effect give `sfx $0810 -n … raster-demo.prg,$0810,15,12272`, packed and checked again; `Ctrl+Z` undoes the effect and the saved project keeps `pack` |
| a VICE quicksave (Alt+F11 in VICE) opens by itself, F9 opens it again, Ctrl+Z goes back; the newest are kept, named, saved and made favourites | Settings → *VICE quicksave snapshot* set to a file in the test's folder (every test's profile already points it at a file of its own, so the user's VICE folder is never read); the Explorer's *VICE quicksave* section explains Alt+F11, says *None yet* and its *Open the latest quicksave* button is disabled, then shows *Latest: today hh:mm:ss* after the save; `F9` says *No VICE quicksave yet …* with that path; copying `fixtures/vsf/raster-demo.vsf` there opens `quicksave.prg` by itself (*Opened the VICE quicksave from … traced from $08c7, $08b7. Ctrl+Z goes back to the project before*); `Ctrl+Z` brings `raster-demo.prg` back and `Ctrl+Y` the quicksave; with *Open each new one* unticked a new quicksave is only announced and `F9` opens it; both are then in the list of kept quicksaves, the newest first (`quicksave 2026-…`), the newest renamed *intro* and saved through the save dialog as `intro.vsf` with the snapshot's bytes, and the older one opened with a click; the star (*Add the quicksave intro to the favourites*, `aria-pressed`) moves *intro* to the *Favourite VICE quicksaves* list above the newest, where it opens, and taking the star off brings it back among the newest |
| the Demo button opens the showcase: every block type and a guided tour in the Bookmarks view | *Demo* loads `mimir-showcase.prg` with the toast about the tour; the Bookmarks view lists 15 stops starting with *Welcome to the showcase* and `F2` goes to the next one; the Blocks view has BASIC, Code, Text, Data, Word table, Table, Lo/Hi table, Sprites, Charset, Bitmap, Screen matrix, Music (SID) and Fill; `F7` verifies |
| Shift+click on a block in the Blocks view shows it, selected, in its type's own view | in the showcase each row's tip says where (*Shift+click: show it in Graphics, drawn as a bitmap*); Shift+click on `bitmap_4000` opens Graphics as *Bitmaps*, *Multicolor* on, `$4000–$5f3f (8000 bytes)` selected and `$4000` at the top; with Graphics open `spr_2000` switches to *Sprites* with `$2000` at the top and `charset_2800` to *Characters*; `txt_0f95` opens Memory as *Screen codes (ii)* with the rows starting at it (`*C:0f95` at the top), `txt_0f51` as *PETSCII (i)* (`>C:0f51`), the word table `fx_table` as *Hex and text (m)* (`>C:0b5a`); `setup_screen` selects `$087d–$0902` in the listing, and a plain click on a block only goes to it |
| Ctrl+C copies the selected lines of the listing as source, and the line at the cursor without one | `fx_091e` and Shift+Down ×3 (*sel $091e–$0926*): Ctrl+C says *Copied 6 lines to the clipboard*, and the clipboard holds the block header, `fx_091e:`, `lda SID_OSC3` with its comment, `and #$0f`, `sta COLOR_RAM+24*40+39` and `rts`, indented as in the source; right-click in the selection offers *Copy 6 selected lines*; with no selection, Ctrl+C on `$0923` copies `sta COLOR_RAM+24*40+39` |
| the Memory tab shows the program as the VICE monitor does: m, i and ii | the `$0801` row reads `>C:0801  0b 08 0a 00  9e 32 30 36  34 00 00 00  00 00 00 20   .....2064...... ` and `MIMIR ST` shows at `$0941`; a click on `$0810` puts the cursor there (`$0810 = $20 · 32 · %00100000`), → moves to `$0811`, Shift+↓ selects `$0811–$0821`, Esc clears; `m 0985 09a4` selects `txt_0985`, *Copy selection* puts its two rows on the clipboard as VICE writes them; `ii 0985` shows the hex and then `HELLO FROM THE M` as screen codes (lower case with *Lower case*), `HELLO FROM THE MIMIR STUDIO DEMO` with *Per row* 64, `i 0801` hex and PETSCII 64 a row, `m nowhere` an error; `m 3000 3007` → *Mark as Bytes*, `m 0810` starts a row at `$0810`, and a double-click goes to `$0810` in the listing |
| the Graphics tab draws a font per row | *Font per row*: the codes at `$0400` are not loaded (`not loaded: 0–39`); the block menu next to *Screen codes* lists the Text blocks first and Code last, and picking `$0985 txt_0985 · 48 bytes` sets the field; *Previous block* steps to `$0960`, `$0949`, `$0400` (then it is disabled), *Next block* and the mouse wheel step down again (a typed `$0990` shows *Blocks…*; after `$0985` comes the data at `$092d`); with `txt_0985` and the first font at `$3000` the picture has 22 rows (`skipped $9000, $9800, $d000, $d800`), then 4 (`$3000`, `$3800`, `$4000`, `$4800` in the margin); hovering says `row 0, column 0: char $08 of the font at $3000`; a click selects a row's font (`$3800–$3fff`, then `$3000–$37ff · Charset charset_3000`), *All 4 rows* all of them; row 0 saved as a 320 × 8 PNG; from `$0800` the rows are `$0800`, `$2000`, `$2800`, `$3000` (`skipped $1000, $1800`: the VIC sees the character ROM there), without *Skip where no font can be* `$0800`, `$1000`, `$1800`, `$2000`; a first font at `$1000` starts at `$2000` |
| the Graphics tab finds screens and saves them like the other graphics | *Screens* draws a screen per 1 KB; the charset can be the C64 ROM (from VICE), the built-in letters, `$3000 charset_3000` or any 2 KB; going to `txt_0985` moves the grid so a screen starts there (offset 389), hovering says `row 0, column 2 of the screen at $0985`, `$0400` says `$d018 = $1x in VIC bank 0`; *Save…* gives .bin (the 1000 bytes), .prg (`$0985`), .png (320 × 200) and .asm (25 rows of 40), *With the sprite pointers (1 KB)* takes 1024 bytes |
| the Graphics tab saves its selection: bytes, with a load address, a Koala picture, a PNG image and .byte source | the whole charset at `$3000`: *Save…* lists Raw bytes (.bin), Charset with its load address (.64c), Image as shown here (.png) and Kick Assembler source (.asm), `Esc` closes it; the .bin is the 2048 bytes, the .64c starts with `$3000`, the .asm has `charset_3000:` and one binary `.byte` a line (stubbed save dialog, suggested name `charset_3000.bin`); the sprite at `$2000` as a 24 × 21 PNG; the bitmap at `$2000` in multicolour as a 10003-byte Koala picture (`$6000`, screen `$fc`, colour RAM `$01`, black) |
| the Graphics tab keeps the address you scrolled to at the top when the view changes | Characters scrolled 1600 px down shows `$7d00` at the top; Sprites shows the row with it, Bitmaps `$6000`, Screens `$7c00`, Characters again `$7d00`, 16 a row still `$7d00`; scrolling to 160 px sets `$0500`, which Sprites and back keep |
| the Graphics tab shows memory as characters, sprites or bitmaps, and marks what it finds | *Characters*: 40 a row by default; *Go* `$3000` selects `$3000–$3007` (in `charset_3000`), *Whole charset (2 KB)* makes it `$3000–$37ff` (7 row rectangles), *Mark as Charset* marks it; the picture is 640 px wide at zoom 2, *Other…* with 48 and Enter makes it 768 px, ↓ 752 px, 500 is not taken (the field turns red), 16 hides the field; *Sprites*: hovering the sprite at `$2000` names sprite pointer `$80` in VIC bank 0, a click selects `$2000–$203f`, Shift+click the next sprite `$2000–$207f`, *Mark as Sprite data*; *Bitmaps*: *Go* `$2000` selects the 8000-byte frame, *Show in listing* goes to the user-set Sprite block and `F7` verifies |
| Unmark in the Graphics tab makes the graphics in the selection data, in every view | *Characters*: *Unmark* is grey on the fill at `$2040` ("Nothing in the selection is marked as graphics"); the whole charset at `$3000` becomes `Data ($3000–$37ff)` (toast `$3000–$37ff is data now (was Charset)`) and `Ctrl+Z` takes it back; *Sprites*: the sprite at `$2000` becomes data; *Bitmaps*: the 8000 bytes from `$2000` make the sprite and the charset data (`2 stretches of graphics …`) and leave the fill between them; *Screens*: the screen at `$3000` cuts the charset, whose rest is `charset_33e8 ($33e8–$37ff)`; *Font per row*: the font of the row clicked |
| a click on a character or a sprite in the inspector's preview shows it enlarged with its bytes, and the keys step to another | *Chars* on `charset_3000`: the second character is *Char $01* (the A, `3008 7c 01111100` …), `→` `↓` `←` `End` step, and on through memory past the charset: `→` from `$ff` to `$3800` (`After this block: not loaded`), `Home`, `←` to `$2ff8` (`Before this block: Fill at $2040`), multicolour gives 4 × 8 pixels, its address goes to `$3008`, `Esc` closes it, and the address of `$2ff8` goes there with the fill previewed as Chars and the character still enlarged (`→` on into the charset); *Sprite* at `$2000`: *Sprite $80* (pointer in VIC bank 0), the ball's 24 × 21 pixels, 21 rows of 3 bytes and `203f 00 not drawn`, the pointer over row 4 of the bytes marks that row of pixels; `→` steps through memory past the block to *Sprite $81* (`After this block: Fill at $2040`), `←` back to `$1fc0`, `Home` to the block's, and the address of `$2040` goes there with the fill previewed as Sprite and the sprite still enlarged; the charset as sprites: 32 of them 4 a row (`↓` from `$c1` is `$c5`), multicolour 12 × 21, *Chars* closes it |
| the enlarged sprite gives its block colours, which the listing draws it in; undo and the Graphics tab's take them back | the ball at `$2000`: *BG* black and *Sprite* white (the Graphics tab's, hires: no *MC1*/*MC2*), as the listing's picture; *Sprite* → red: the zoom's middle pixel and the listing's are red, *Undo: $2000-$203f: sprite colours red on black*; in the palette `→` `↓` move from red to cyan to dark grey with the sprite still *Sprite $80*, `Esc` closes the palette with the focus on its swatch; *BG* blue: the listing's corner pixel blue; *Multicolor* adds *MC1* and *MC2* with the colours kept, Undo takes it and the blue back; *as the Graphics tab* gives white again in both |
| Build & Run restarts a VICE snapshot as it was taken | with a stand-in for VICE (`where.exe`): the Build & Run button's tip says it restarts the snapshot; F5 after opening `fixtures/vsf/raster-demo.vsf` gives *VICE restarted the snapshot as it was taken (PC $08c7, $01 = $37), with the built program in its RAM*, and the `.vsf` in the build log is the snapshot that was opened (the program is byte-identical) |
| Build & Run in a debugger (Shift+F5): Settings picks Retro Debugger or C64 Debugger, which gets the program with start code at its load address | with a stand-in for the debuggers (`where.exe`): Shift+F5 with no path says *Where Retro Debugger is, is not set: set it in Settings → Toolchain*; Settings → Toolchain → Debuggers shows *Retro Debugger* chosen and a wait of `3000`, and with its path set Shift+F5 gives *Retro Debugger started…* and a build log with `-wait 3000 -prg …debugger.prg -jmp x…` (the load address of that PRG, which holds the built program at its own addresses) and *(start code at $…; it types run* or *sys…)*; with *C64 Debugger* chosen the command palette names it with `Shift+F5`, and the log has `-prg …debugger.prg -alwaysjmp` |
| the side panel's sections say what they hold, start closed, stay open for the run and are closed again after a restart | Files says *1 file*, Loaders *none found*, Program start *$0810*, every Explorer section closed (`aria-expanded` false, the summaries kept); the Loaders title opens the section, it is still open after Blocks and back, and folds up again; the Pack view's sections start closed too; after a reload of the window every section is closed again, also the one opened |
| the side panel collapses so the listing gets its room, and comes back with a view's button or Ctrl+Shift+B; it stays collapsed after a restart | *Collapse side panel* hides the panel and its button, no activity button is pressed and the listing is 276 px wider (the panel and its splitter); *Blocks* brings it back with the Blocks view and the listing's width as before; *Blocks* again collapses it, `Ctrl+Shift+B` shows and hides it, `Ctrl+B` still shows the Bookmarks view; *Toggle side panel* in the palette hides and shows it; collapsed, it is still collapsed after a reload of the window, and *Explorer* brings it back |
| the inspector folds into a strip at the right edge (Settings → General): it opens over the editor when needed and folds in at a click outside it | Settings → General → *Folded in* hides the inspector, shows the *Inspector* strip (`aria-expanded` false) and makes the listing 288 px wider; a click on the strip opens the inspector over the editor (the listing keeps its width), and a click on its *Bytes* keeps it open; a click on `jsr sub_0866` folds it in and puts the cursor on `$0813`; `Esc` folds it in without going back; *Show the inspector* in the palette opens it and the strip closes it; a click on the header of `$0949` opens it with `$0949–`, on the header of `$0939` it stays open with `$0939–$0948`, and a click on a line of `$0949` folds it in; *Keep the inspector open* puts it beside the editor again, and *Fold in the inspector* folds it in; after a reload it is still folded in and Settings says *Folded in*; *Always open* brings it back at the width it had |
| the memory map zooms with the wheel around the pointer, a right-drag moves it and Whole map shows it all again | the inspector's map starts whole, `$0800`, `$1400`, `$2000` and `$2c00` down its side; the wheel over a byte zooms in with that byte still under the pointer (the tooltip keeps its address), up to ×32, without scrolling the inspector, and then each row has its address beside it, a page apart; a right-drag moves the map with the pointer (the byte grabbed is under it where it is let go) without jumping or a context menu, and a right-click that does not move jumps there; a left click still jumps and a left drag selects (`sel $…–$…`); `G` to `charset_3000` and then `start` brings each into view; *Zoom to the loaded pages* off and on keeps the zoom and the bytes in view; *Whole map*, and the wheel turned back, show the whole map again |
| loaders: the Explorer names the loader and lists its parts, which the listing and the source mark | the raster demo has none; `fixtures/prg/loader-demo.prg` shows *Spindle (lft)* (2-bit + ATN …) with its installer, two drive commands, `$0c00–$0cff` on the C64 and its drive code at `$3000`; a part goes to the listing, where `// ==== Spindle (lft): resident page (jsr here to load the next part) ====` and the header's *Spindle* mark it; the analysis log names it and `F7` verifies |
| the Spindle script: a tab when Pefchain drivers are in memory, a row per script line that goes to its driver | the demo has no *Spindle script* tab; `fixtures/prg/spindle-demo.prg` (the drivers pefchain 3.1 built for five test parts) has one with 6 rows: `part1.pef space`, `part2.pef f0 = 05`, `\| f0 = 20`, `part3.pef -`, `part4.pef @`, `- stay`, then *its \| line* and *the end of the demo*; a row goes to `$1201 · part3_driver`, marked `// ==== Spindle part 3: its driver (script line "part3.pef -") ====`, and `part4_fadeout` to `$1314`; *Copy script* copies the script with `part1.pef     space      # driver $108c: …`; `F7` verifies; the demo again has no such tab and shows the log |
| a tape in the datasette: its files in the Explorer and the Tape tab, TapeTool's command lines, the boot file with its header, Build & Run and Sindri reading the tape | *File → Insert tape images (TAP, T64)…* puts `fixtures/tap/mimir-demo.tap` in the datasette (*4 files (1 KERNAL, 3 TapeTool)*); the *Tape* section lists `"MIMIR TAPE" +header PRG`, the TinyHeader file and files 1 and 2 with their times; the Tape tab lists their addresses and notes (*name byte 1, 2 blocks, in random order*, *3 RLE packed*), a row opens `tinyheader.prg` at `$0801` (the raster demo) and is marked as in the project, *Copy script* copies TapeTool's five command lines, *Save files…* writes the six files (`boot.bin`, `build.bat`, the PRGs; `tinyheader.prg` is the raster demo); the boot file opens with `MIMIR TAPE-header.prg` at `$033c`; Build & Run (a Windows program stands in for VICE) autostarts a `.tap` whose end is the fixture's; Sindri plays the tape (*packed*, the program starts at `$0810`), *Unpack* gives `$0801-$37ff` *in place of MIMIR TAPE.prg and MIMIR TAPE-header.prg* (the header goes with the boot file, so the unpacked program is the only file) and the layer report's `Tape:` line; *Eject* takes the section and the tab away |
| a Cyberload tape: its four stages read as files in the Explorer and the Tape tab, the fourth stage's file opens | `fixtures/tap/cyberload-demo.tap` (written by `test/helpers/cyberload-tape.ts`) goes in with *5 files (1 KERNAL, 4 Cyberload)*; the *Tape* section lists `"CYBER DEMO" +header PRG`, `"file_0002"`, `"file_c000"`, `"file_e000"` and `"DEMO"` as *Cyberload*, with no turbo data left; the Tape tab has `$0002–$0394`, `$c000–$c257`, `$e000–$e257`, `$0801–$37ff`, the second stage's keys (*XOR $9c, its bytes XOR $7a*), *third stage, 3 blocks; the loader calls $e003 after it* and *fourth stage (LOAD by name), sync $aa, 48 blocks, read with a timer of 510 cycles*; the `DEMO` row opens `DEMO.prg` at `$0801` (the raster demo) |
| a tape with Firebird's loader: its first stage's chain and a file of the second kind in the Explorer and the Tape tab, a file opens | `fixtures/tap/firebird-demo.tap` (written by `test/helpers/tapetool-tape.ts`) goes in with *5 files (1 KERNAL, 4 Firebird)*; the *Tape* section lists `"FIREBIRD DEMO" +header PRG`, `"file_0200"`, `"file_0801"`, `"file_bf00"` and `"file_c000"` as *Firebird*, with no turbo data left; the Tape tab has `$0200–$023f`, `$0801–$3800`, `$bf00–$bfff`, `$c000–$c1ff` and the notes *first stage, 48 blocks*, *first stage, 1 block; the loader jumps to $bf00 after it*, *pilot $34, 2 blocks; the loader returns after it*; the `file_0801` row opens `file_0801.prg` at `$0801` (the raster demo) |
| a Burner tape: the files its boot file's loader reads in the Explorer and the Tape tab, a file opens | `fixtures/tap/burner-demo.tap` (written by `test/helpers/tapetool-tape.ts`; the boot's tape header holds only the bytes the reader takes from Burner's loader, no loader code) goes in with *3 files (1 KERNAL, 2 Burner)*; the *Tape* section lists `"BURNER DEMO" +header PRG`, `"file_c000"` and `"file_0801"` as *Burner*, with no turbo data left; the Tape tab has `$c000–$c257` and the notes *the 1st of the 2 files the boot file's loader reads; no checksum* and *the last of the 2 files … then it RUNs the BASIC program; no checksum*; the `file_0801` row opens `file_0801.prg` at `$0801` (the raster demo) |
| an Ocean tape: the blocks its boot file's loader reads as files in the Explorer and the Tape tab, a file opens | `fixtures/tap/ocean-demo.tap` (written by `test/helpers/tapetool-tape.ts`; the boot file is bytes of our own over the vectors from `$0316`, no loader) goes in with *4 files (1 KERNAL, 3 Ocean)*; the *Tape* section lists `"OCEAN DEMO"`, `"file_c000"`, `"file_d800"` and `"file_0800"` as *Ocean*, with no turbo data left; the Tape tab has `$0316–$06ff`, `$c000–$c1ff`, `$d800–$dbff`, `$0800–$37ff` and the notes *the boot file's loader reads it, 2 pages; no checksum* and *… 4 pages, into the I/O (the colour RAM); no checksum*; the `file_0800` row opens `file_0800.prg` at `$0800` (a byte, then the raster demo) |
| a Wildload tape: the blocks of its chains in the Explorer and the Tape tab, with what the loader does with each, a file opens | `fixtures/tap/wildload-demo.tap` (written by `test/helpers/tapetool-tape.ts`) goes in with *6 files (1 KERNAL, 5 Wildload)*; the *Tape* section lists `"WILD DEMO" +header`, `"file_033c"`, `"file_d011"`, `"file_d800"`, `"file_0801"` and `"file_c000"` as *Wildload*, with no turbo data left; the Tape tab has `$033c–$03fb`, `$d011–$d011`, `$d800–$d9ff`, `$0801–$37ff`, `$c000–$c1ff` and the notes *stored with the I/O in ($01 = 5) …*, *stored with $01 = 0: into the RAM under the I/O*, *the loader looks for the next pilot after it (flag $ff)*, *the end of the chain: the loader stops after it (flag $fe)*; the `file_0801` row opens `file_0801.prg` at `$0801` (the raster demo) |
| Unpack on a turbo file its loader starts elsewhere runs the tape from its boot file, as Delta's `file_1000` needs (13.5f) | `fixtures/tap/loader-start-demo.tap` (written by `test/helpers/tapetool-tape.ts`) goes in with *3 files (1 KERNAL, 2 TapeTool)*; the Tape tab has `$02a7–$0303`, `$0800–$390c` and `$4000–$40ff`; the TinyHeader row opens `tinyheader.prg` at `$0800` (a JAM, then the raster demo packed by fakePack, which the boot's loader starts at `$080d`); the packed bar says *A loader on the tape loads it: Sindri ran the tape's boot file "LOADER DEMO", and after its loader had loaded it peels off 2 layers* and *the program starts at $0810*; *Unpack* gives `tinyheader-unpacked.prg, $0800-$37ff, starting at $0810`, with *(alone, from $0800, it stopped: jam)*, and the layer report has *Alone, started at $0800 …* and *layer 1 on started after its loader had loaded the file* |
| a Microload tape: its files in the Explorer and the Tape tab, a file opens | `fixtures/tap/microload-demo.tap` (written by `test/helpers/tapetool-tape.ts`) goes in with *4 files (1 KERNAL, 3 Microload)*; the *Tape* section lists `"MICRO DEMO" +header`, `"file_e000"`, `"file_0801"` and `"file_c000"` as *Microload*, with no turbo data left; the Tape tab has `$02a7–$0303`, `$e000–$e3ff`, `$0801–$37ff`, `$c000–$c1ff`; the `file_0801` row opens `file_0801.prg` at `$0801` (the raster demo) |
| a T64 in the datasette: its directory in the Explorer and the Tape tab, Save files…, Build & Run writing it again and Sindri reading it | *File → Insert tape images (TAP, T64)…* puts `fixtures/t64/mimir-demo.t64` in the datasette (*a T64, "MIMIR T64": 3 files*); the *Tape* section lists `1 "MIMIR BOOT" PRG`, `2 "MIMIR DEMO"`, `3 "MIMIR SINE"` (its tip: the `$c3c6` end) and *3 files · T64 "MIMIR T64"*; the Tape tab has *Entry*, `T64 PRG`, the addresses and the note; *Save files…* writes the three PRGs (`MIMIR DEMO.prg` is the raster demo); Build & Run (a Windows program stands in for VICE) autostarts a `.t64` with three entries, the demo's bytes and the sine table's end `$4200`; Sindri runs the boot file (*packed*, the program starts at `$0810`), *Unpack* and the layer report's *a T64 of 3 files* line; *Eject* takes the section and the tab away |
| a mounted Bitfire disk: its files in the Bitfire script tab, unpacked, and d64write's command line | `fixtures/d64/bitfire-demo.d64` (written by `test/helpers/bitfire-disk.ts`) mounts with *a Bitfire disk with 3 files of its own*; the Explorer's *Bitfire script* opens the tab (count 3) with *Bitfire 1.2 or later, side 1: 3 files, 2 unpacked*, the names `file00_0801.lz`, `file01_4000.lz`, `file02_2ed4.lz`, *Unpacks to* `$0801–$37ff`, — and `$2ed4–$2fff`, and the notes *not packed · from 1/…* and *packed with dali, in place*; a row opens `file00_0801.prg` at `$0801` (the raster demo: `BasicUpstart2(start)`, `jsr music.init`) and its row is marked as in the project (`aria-current`), + adds `file01_4000.prg` (both marked); *Copy script* copies the comment lines and `d64write -c bitfire-demo.d64 -h "bitfire demo" -i bf --side 1` with `--boot boot.prg`, a `-b` per file and `-s note.prg`; *Eject* takes the tab away |
| a mounted Spindle 3 disk: its load script in the Spindle script tab, each chunk opened as a PRG | `fixtures/d64/spindle-demo.d64` (written by `test/helpers/spindle-disk.ts`) mounts with *a Spindle 3 disk with 4 jobs*; the Explorer's *Load script* opens the tab with *4 jobs, 6 chunks*, the chunks `job01_0800.bin` … `job04_cf00.bin`, job 3's labels `02:` and `1f:` and job 4's *then jumps to $307a · loads under I/O*; a row opens `job01_0800.prg` at `$0800` and its row is marked as in the project, + adds `job02_4000.prg` (both marked); *Copy script* copies `# spin -e 0800` and a line per chunk; *Eject* takes the tab away |
| the Raster IRQs panel lists every IRQ handler with its $d012 and $d011 and goes to it | the demo: *1 raster interrupt, 1 handler*, the row `98 ($062)`, `$62`, `$1b`, `irq_08b7`, `$0836`, *main code via $0314*; clicking `irq_08b7` and `$0836` moves the cursor there |
| the Memory tab finds text as PETSCII and as screen codes, and bytes, and steps through the hits | `mimir` gives *2 matches*; Enter selects `$0949–$094d` (*1 of 2 matches · PETSCII*), Enter again `$0994–$0998` (*screen codes*), Shift+Enter goes back, and 10 bytes are coloured; *Bytes* `8d ?? d0` has hits and *Next match* steps; `8d 2` says *is not a byte* in red; Esc empties the field |
| the inspector writes a table in binary or decimal and words as numbers, several a row | the colour table at `colors_0939` is *Hex*; *Bin* gives `.byte %00000110, %00001110, %00000011…`, *Bytes per row* 4 gives `.byte %00000110, %00001110, %00000011, %00000001`; `W` makes it words (*Addr*: `.word $0e06`), *Dec* and *Words per row* 4 give `.word 3590, 259, 3587, 6`; `F7` verifies, `Ctrl+Z` twice goes back to `.word $0e06` |
| the tab row fits a small window: the listing tools lose their labels, then move into the ⋯ menu | at the default size every tool is in the row; at 1366 px *Listing tools* (⋯) holds them and the row does not overflow, *Cycles* is checked in it after a click, and the button closes the menu again; at 1100 px the tabs show only icons and *Graphics* still opens by name |
| open a VICE snapshot like a PRG | *File → Open a VICE snapshot (.vsf)…* (stubbed dialog) on `fixtures/vsf/raster-demo.vsf` (x64sc 3.10, stopped in the demo's raster IRQ) loads `raster-demo.prg` at `$0200`: the toast names the snapshot, the entry points `$08c7` and `$08b7` and the program start `$0810` (from its BASIC line), the Explorer says Build & Run restarts the snapshot as it was taken (PC `$08c7`, `$01 = $37`), `irq_08b7` is code and `F7` verifies; with *include the zero page and the stack* ticked the same snapshot opens at `$0002–$ffff` and `F7` verifies again |
| pack a VICE snapshot: Pack from leaves out the start of its RAM, so the decruncher has room | the same snapshot in the Pack view: *Pack from* is empty (placeholder `$0200`) and a note says the build fills memory from $0200 up, where the decruncher works, so there is no room for it; *Pack* fails with *There is no room for the decruncher … next to the program $0200–$ffff. The program fills memory from $0200 up …: leave out its start with Pack from, under What to pack*; the failure's *Pack from $0800* fills the field, which says *Leaves out $0200–$07ff (1536 bytes)*, the note goes, the command ends in `raster-demo.prg,$0800,1536,63488`, and *Pack* makes a file that decrunches to *$0800–$ffff has the same 63488 bytes, and it starts at $0810*; *$0900* says it leaves out the BASIC line, *$ffff* leaves out $0200–$fffe, and an empty field packs all of it again with the note back |
| deep analysis from the Problems tab | `fixtures/vsf/raster-demo.vsf` shows 4 problems (*BRK at $ffd2 …*: the snapshot's RAM under the ROMs is traced); ticking *Deep analysis* over the list gives *4 → 0 problems in 3 rounds, … s*, *No problems found.*, the log line *The JSR at $088f to $ffd2 reaches the KERNAL ROM there …*, and `F7` verifies; *Settings → Analysis* shows it ticked, and unticked there the 4 problems are back |
| cycle counting: cycles per line, a block's total, and branches taken or not | *Cycles* shows `6` on `inc VIC_IRQ_STATUS`, `4+` on `lda colors_0939,y` and `2/3` on `beq loop_08c2`; the `sub_0866` header counts `$0866–$08ad`: 104 cycles (status bar too); clicking `beq skip_0895`'s `2/3` marks it taken: 95, the skipped lines are dimmed and the inspector's box is ticked; unticking it gives 104 again; *Cycles* off removes the column and the section |
| timing code: a delay a timer sets the branch into is marked, and what it reads gets no label | a PRG written by the test (`lda $dc06 / eor #$07 / sta smc+1 / bpl * / lda #$a9 / lda #$a9 / lda $eaa5`, loaded up to `$eaff`) shows `bpl delay_0817` with *0-7 bytes into the delay, by CIA1_TB_LO ($dc06)*, the comment line *delay: the bpl at $0815 goes 0-7 bytes into it … 8 down to 0 cycles*, three rows marked *delay*, `lda $eaa5` and no `data_eaa5`; `F7` verifies |
| a view offset shows code at the address it runs at, in the listing only: the .asm keeps it where it is loaded (10.4) | on `fixtures/prg/moved-demo.prg`, `$1000` marked as code (`C`), `O` opens *Show at another address* with `$1000`/`$1010`; `$1008` is refused (over themselves), `+$1000` says *shown at $2000–$2010 (offset +$1000)* and *5 references go to $2000–$2010, 3 of them from these bytes; of the jumps and calls there, 3 of 3 land on an instruction*; then `lda $1000,x`, `sta code_2000,x`, `jmp code_2000`, the header *· shown at $2000-$2010*, the `==== shown at …` mark, `jsr sub_2009` and `lda l_200d,x` at the addresses shown; Go to `$2009` gives *$2009 (loaded at $1009) · sub_2009*, the stripe, the slanted address and the inspector's notice; `blink` named there is `jsr blink`, the `.asm` tab still has `.pc = $1000 "Code"` and `jsr $2009`, `F7` verifies; the *View offsets* list shows *$1000–$1010 · at $2000 · +$1000 · 17 B · code_2000*, its cross removes it (`jmp $2000`, `jsr $2009`) and `Ctrl+Z` brings it back |
| the overview says while Sindri is still looking for packing, and then what it found (14.1b) | two PRGs written by the test write a byte every ~2 600 cycles from `$0900` to `$bfff` (Sindri takes about 4.5 s over each): `slow-packed.prg` then decodes `inc $d020 / jmp $c000` (EOR `$55`) to `$c000` and jumps there, `slow-plain.prg` waits with `jmp *`; with the overview turned on in Settings, *Looking for packing* shows *slow-packed.prg: Sindri is running it to see whether it unpacks itself…* with a spinner and *(N s)*, and no *Packed* card; then *Packed* (*slow-packed.prg is packed*, `$c000`, *Unpack* enabled) takes its place; `slow-plain.prg` ends in *Not packed* (*… nothing unpacked itself (N s).*), and the overview opened again from the title bar shows neither card |
| a routine named in one project is suggested in the next one that has it (10.5) | on `fixtures/prg/loader-demo.prg`, `N` on `sub_0814` → `send_drive_command` says *Mimir knows the routine now* and `kr.routineLibrary` holds `a90820b1ffa96f2093ffa200bd....20a8ffe8e006d0f520aeff60` from *loader-demo*; `start` named `begin` teaches nothing (3 instructions); the file opened again as new work shows *Known routines* in the overview (`$0814 send_drive_command loader-demo`), *Name it* names it and `Ctrl+Z` takes it back; the palette's *Name the 1 routine known from other projects (send_drive_command)* and the right-click *Name it send_drive_command (known from loader-demo)* do the same, *Forget send_drive_command: not this routine* empties the library; with Settings → General → *Learn the routines I name* off a rename teaches nothing, and the palette's *Learn the routines named in this project* learns it |
| relocate code the program copies elsewhere: Problems finds the copy, the listing reads it where it runs, names go along | `fixtures/prg/moved-demo.prg` copies `$1000-$1010` to `$2000` and jumps there: Problems' hint (*The loop at $080f copies … the jmp at $0818 goes there*) has *Relocate…*, which fills in the dialog (start, end, runs at `$2000`; `$0900` is refused as loaded); then `lda reloc_1000,x`, `sta l_2000,x`, `jmp l_2000`, a *Relocated* header, `.pseudopc $2000 {` at `$1000` and `inc VIC_BORDER_COLOR` at `$2000` with the stripe and the inspector's notice; the *Relocated* tab lists it (`reloc_1000`, `$1000–$1010`, `$2000–$2010`, 17 bytes, the file) and no copy loop, and its row goes to `$2000`; a name given at `$2009` goes along when `R` makes it run at `$c000` (the tab then shows the loop copying it to `$2000`, with *Run it there…*), `F7` verifies, `Ctrl+Z`, and *Stop relocating* puts the name back at `$1009`; the tab then offers the copy loop again, and its *Relocate…* fills in the dialog |
| Problems warns when bank tracking is off and I/O is written as labels, and turns it on | a dump from `$0801` over `$d000-$d02f` (written by the test) with *Follow the memory configuration* unticked shows `sta …_d020` and a Problems row *Bank tracking is off … 2 I/O addresses … written as labels* (address `$d020`); its *Turn on* button ticks the setting, the row goes away, the listing shows `sta VIC_BORDER_COLOR`, and `Ctrl+Z` brings the row back |
| the installed app unpacks with Sindri: no unp64 comes with it | only with `MIMIR_E2E_EXE`: there is no `resources\unp64`, a fresh profile has an empty external unpacker and `{in}` in Settings, and *Unpack* turns `packed-demo.prg` back into the demo (12287 bytes at `$0801-$37ff`) starting at `$0810` |
| a packed PRG is reported and unpacked with Sindri, or an external unpacker | `fixtures/prg/packed-demo.prg` (the demo packed by `fakePack`, a real 6502 decruncher) shows *packed-demo.prg is packed.* with Sindri's layers (*an unknown mover at $080d …, then an unknown decoder at $0340 …; the program starts at $0810*), the *packed* badge and a Problems entry; *Unpack* opens `packed-demo-unpacked.prg` with the start `$0810`, the *Layer report* lists layers 0-2, and `F7` verifies; with Node and `packages/core/test/helpers/fake-unp64.cjs {in}` (a stand-in that writes and prints like unp64) as the external unpacker in Settings, *Unpack with node* does the same, names the packer (FakePack) and shows its output |
| a program that waits for a key in front of more packing: Unpack again runs it from the start the first one set | `fixtures/prg/packed-menu.prg` (the demo packed by `fakePack`, behind a wait for a key at `$07f8` packed by `fakePack` again; JAMs at `$07f0` and `$0800`, so neither `SYS` to where it loads nor `RUN` starts it): *Unpack* gives `packed-menu-unpacked.prg`, `$07f0-$390c`, starting at `$07f8`; Sindri runs it from that start, presses keys past the wait and reports *an unknown mover at $07f8 …, then an unknown decoder at $0340 …; the program starts at $0810*; *Unpack* again gives the demo as `packed-menu-unpacked_2.prg` (12287 bytes at `$0801-$37ff`) and no packed notice |
| a VICE snapshot that still holds packed data: Sindri goes on from it, and Unpack gives the program | needs VICE's ROMs: `fixtures/vsf/packed-menu.vsf` (packed-menu.prg in x64sc, stopped at its wait for a key at `$07f8`) opens as `packed-menu.prg` at `$0200`, is *packed* with *Going on from the snapshot (the CPU at $07f8), Sindri peels off 2 layers: an unknown mover at $07f8 …, then an unknown decoder at $0340 …; the packed data was at $090e-$390c; the program starts at $0810*; *Unpack* gives `packed-menu-unpacked.prg`, `$0200-$ffff`, starting at `$0810`, the *Layer report* has the `Snapshot:` line, and no packed notice is left |
| a file opened from a mounted disk is unpacked with the disk in a 1541 | needs VICE's ROMs: `fixtures/d64/kernal-load.d64` mounted, its `BOOT` (it loads `PART2` with `LOAD "PART2",8,1` and jumps to `$c000`) shows *BOOT.prg is packed.* with *Sindri peels off 1 layer … the program starts at $c000*; *Unpack* opens `BOOT-unpacked.prg` (609 bytes at `$c000-$c260`, start `$c000`), and the *Layer report* has the `Drive: 1541 with "LOADER DISK" LD` line |
| file dialogs open in the folder they were last used in | the stubbed dialogs record their options: the first Open PRG (`Ctrl+O`) has no start folder, File → Mount D64 then starts in the PRG's folder, Open PRG again in `fixtures/prg` and Mount D64 in `fixtures/d64`; `recent-folders.json` in the profile holds both for the next start |
| open a cartridge: every bank in the listing, verify, export and run the rebuilt .crt | *File → Open a cartridge (.crt)…* (stubbed dialog) on `fixtures/crt/mimir-demo.crt` gives *Opened the cartridge mimir-demo.crt: Magic Desk (Domark, HES Australia), 2 banks of 8 KB (16 KB), 8K mode; bank00_8000.prg at $8000, bank01_8000.prg at $8000*, a *Cartridge* section right under Files (`"MIMIR DEMO"`, both banks marked in the project), the file bars `bank00_8000.asm · bank 0` and `bank01_8000.asm · bank 1`, `cart_vectors:`, `.text "CBM80"` and `warm_start:` in the listing and `bank 0 · $8009 · start` in the status bar; a click on bank 1 goes there (*bank 1 · $8000*, *Memory map · bank 1* in the Inspector), *Go to* `0:8009` back; `$8000` of bank 1 named `bank1_text` (once in the listing, bank 0's `cart_vectors` stays); × leaves bank 1 out and + adds it again (the name stays); `F7` verifies both banks, with *Built-in cartridge OK: mimir-demo.crt 16480 / 16480 bytes identical*; `Ctrl+E` exports both banks' sources (`bank1_text:` in bank 1's), `mimir-demo.crt.asm`, no `banks/`, `out/mimir-demo.crt` and `original/mimir-demo.crt` (both the fixture's bytes) and a `build.bat` that assembles the `.crt.asm` last and starts VICE with `-cartcrt out\mimir-demo.crt`; `F5` with a stand-in for VICE (`where.exe`) attaches a `.crt` with the fixture's bytes |
| a new project: its folder, the work saved there as it changes, and the next start goes on with it (`projects.spec.ts`) | the first start shows *New project…*, *Open project…* and *Without a project*, no *Continue*; a name with `:` is refused, `scroller` in a stubbed folder makes `scroller\scroller.mimir` and an empty project (*scroller has no files yet*); *Open PRG…* there loads the demo, a rename reaches the project file, `Ctrl+E` writes `source\raster-demo.asm` without a dialog; after a restart *Continue with the project scroller* has the focus and Enter opens it with the rename, a reload goes on without the start screen, *Close the project* shows the start screen again |
| New project asks for the kind of project first (`projects.spec.ts`) | *New project…* opens a dialog with *Re-assembler project* (in focus) and *Assembler project*; Escape leaves the start screen as it was, Enter shows the form of the kind in focus with the name field in focus, *Back* asks again with the kind chosen in focus; *Assembler*, `intro`, 64tass in a stubbed folder makes `intro\intro.mimir` with `asm: { lang: '64tass', main: 'main.asm' }` and `main.asm`, and opens on the *Assembler* tab |
| the start screen turned off goes on with the project at the next start; Settings turns it on again (`projects.spec.ts`) | *Show this window when Mimir starts* unticked on the first start, a new project `quiet`; after a restart the window opens the project at once (*Opened the project quiet*, no start screen), *Close the project* still shows the start screen with the box unticked, and *Settings → General → Show the start screen when Mimir starts* ticked brings it back at the next start |
| without a project as before, next to the project worked on last (`projects.spec.ts`) | *Without a project*, a rename, a restart: *Continue with the work without a project* brings it back; a new project `other` made from the start screen and closed again leaves both on the start screen, and the work without a project is still there |
| a project's file, `.mimir` (13.10c, `project-file.spec.ts`) | Mimir started with a project file opens it; a second start with another file ends at once (exit code 0) and the first window opens it, also from the start screen; the project that is open already is only said; a `.mimir.json` opens, saves a rename in itself, and *Rename the project file to older.mimir* in the project's menu renames it, the next change going to the new file |
| another program opened in a project is work without a project (`projects.spec.ts`) | the demo made a project `keep`, a rename saved there; `Ctrl+O` on `loader-demo.prg` says *without a project (keep is saved as it was; …)*, the title bar *No project*, and `keep.mimir` still holds the rename and `raster-demo.prg`, not `loader-demo.prg`; the start screen offers the work without a project (`loader-demo`), and `keep` from its list opens with the rename |
| work without a project, with changes, asks before a file takes its place (`projects.spec.ts`) | a rename marks the title bar (*No project, changes not saved*); `Ctrl+O` on `loader-demo.prg` asks *The work is not saved* (*raster-demo is work without a project, … Opening loader-demo.prg takes its place*): *Cancel* keeps the rename, *Save as a project…* makes `raster` with the rename and then opens `loader-demo.prg` without a project (not in `raster.mimir`); a rename there keeps the mark over a reload; `raster` opened from the start screen and `Ctrl+O` on `raster-demo.prg` asks *The work without a project is not saved* (*… Mimir keeps, loader-demo, …*), and *Do not save* opens it without a project, the rename only in the project file |
| work without a project kept by an older Mimir asks nothing (`projects.spec.ts`) | a new project `bacchus` from the start screen takes `loader-demo.prg`; the window still keeps the demo (`raster-demo`) as the work without a project, and with `kr.projectChanged` gone (as an older Mimir left it) `Ctrl+O` on `raster-demo.prg` opens it without a question (*without a project (bacchus is saved as it was; …)*), and `bacchus.mimir` keeps `loader-demo.prg` |
| Settings: pages by group, More, a search over every page, and the page it was on (`settings.spec.ts`) | the dialog lists *General*, *Analysis*, *Assembler output*, *Assemblers*, *VICE & music*, *Debuggers* and *Packers & editor* under *App*, *Project* and *Toolchain*, opens at *General* with the search focused, and each page says where it is kept; on *Debuggers* *More* shows the rest of what Shift+F5 does and *Less* hides it, and ↓ goes to *Packers & editor*; *zero page* finds *Include the zero page and the stack* under *Project › Analysis* (1 on that page); *snapshot* finds settings on three pages, the debugger's *More* open with the word marked; a search with no match says so, and Esc empties the box and leaves the dialog open; the page heading *Toolchain › VICE & music* goes to that page, DeepSID chosen there is saved, and Settings opens again at *VICE & music* |
| blocks go into the library as files named after where they were found; the Library tab shows and plays them (10.6, `library.spec.ts`) | on the showcase, the `$1800` header's right-click *Add to library (SIDs)…* fills in *music_1800* and *mimir-showcase*, shows `SIDs\mimir-showcase - music_1800 ($1800-$19cc).sid` and writes it with the author *Mimir Studio* in the .sid and its entry in `library.json` (in the test's profile); the inspector adds `charset_2800` as a `.64c` (`00 28` first, 2050 bytes), the palette's *Add the block at the cursor to the library* the sprites at `$2000`; the tune again says *These bytes are in the library already* (*Add again*); the activity bar has no *Library* button and the side panel no list of the library; the *Library* tab in the tab row folds the side panel in while it is shown, back with the Bookmarks view after it (opened again beside the tab it stays); the tab has 3 cards (*SIDs 1, Sprites 1, Chars 1*, the tune's with *Mimir Studio* and `mimir-showcase · $1800-$19cc`), the kinds and the filter narrow them; a double-click on the tune's card writes `library.prg` for VICE (a stand-in), the charset shown large keeps *Multicolor* and a background colour in `library.json`, a click on a character shows *Char $00*; *Rename* renames the file, *Move to the Recycle Bin* (stubbed to a folder) takes it out; a `.64c` put in `Chars` by hand shows after *Read the library again* |
| Import puts files of every kind in the library, and asks what plain bytes are (10.6, `library-import.spec.ts`; core's and the app's `library-import.test.ts` for what a file can be and what is said) | *Import…* (stubbed dialog) with a `.sid`, a `.kla`, a `.64c` and a `.vsf` puts each in its folder; two `.bin` files are asked about, one changed to a table, a tune there already and a `.txt` said; in *Colour tables* a `.bin` is one without asking; *Cancel* puts nothing in |
| a song and its instruments go in the library, are heard there, moved between folders and used again (10.6, `library-tracker.spec.ts`; core's `tracker-kinds.test.ts` and `library-tracker.test.ts`, the app's `tracker-library.test.ts`) | *Add to library* makes the song a `.mtrk` of the library, which *Save* writes; instruments marked with Ctrl, Shift and the keys, *Delete* right after a click takes them and no row, undone; four marked go to four folders, all of them later without the four; a press on a card sends one `try` and, when it is let go, one `untry`, and is heard; moved from the card, beside the cards and by the right button; renamed in its file; one in a folder made by hand; a double-click puts one in the song and opens a song; the open song renamed in the library. A second test imports `.mtrk` and `.mins` files |
| Open in SidTracker beside a SID's play buttons (10.6, `library-tracker.spec.ts`) | a `.sid` with three songs opens *Import a .sid* at the song it starts with, and at song 3 when that is picked in the library; the demo song's `.sid` opens as the song it was made from, with no dialog |
| a picture of characters and one of sprites in the library, each one file with its colours: `.mchr`, `.mspr` (10.6, `library-gfx-pic.spec.ts`; core's `gfx-pic.test.ts` for the file and the blocks, `gfx-pic.integration.test.ts` for the assemblers and VICE; the app's `gfxpic.test.ts`) | put in the folder by hand, the card and the details have the picture's own pixels; *Charset* and *Layer 2* those alone; a click says which character or sprite is there; *Export…* writes `cat.64c`, `cat.scr` and `cat.col`, asks when one is there and writes none on No; the layer shown as a `.spr`; the same file imported again is known, one with another background is not; Insert block writes the charset, `title_screen`, `title_screen_colors` and the backgrounds, *Insert at…* counts the charset alone as what the VIC reads, the screen editor shows the picture; one layer goes in as a file of the project |
| a click on a picture of the library shows it in its real size, as a C64 shows it; an interlaced one flickers (10.6, `library-picture.spec.ts`; the app's `interlace.test.ts` for how long each frame is held, `library.test.ts` for the frames) | a `.kla` and a `.gun` put in the folder by hand; the picture clicked is 320 × 200 of the display's pixels (a whole number of times on a scaled one), the same pixels as in the pane; *2×* and *Fill* are whole numbers of them too; Esc closes it alone, *Real size* has the focus and opens it at *1×* again; the IFLI picture has its two frames and nothing else over 120 refreshes, each about half the time; *Flicker* off shows them blended, and stays off |
| a new song says where to begin: the demo song, or a sound that the keys then play as it was heard (10.10, `sidtracker.spec.ts`; core's `tracker-*.test.ts` for the engine, the 6510 player, the import and the takes, the app's `tracker-*.test.ts` for the keys, the recording, MIDI, the drawing and the files) | the empty song played says that it has no notes, and the card *Where to begin* stays; *Play the demo song* opens *Ratatosk* and plays it, with *Pluck* shown; in a new song *Pick a sound* adds *Acid bass*, says *The keys play it in octave 2*, and `Z` writes `C-2` with it |
| the tracker has its keys with the focus outside it, and is stopped from another tab (10.10, `sidtracker.spec.ts`) | with the focus on nothing and on the tab row `F2`, `F1` and *Space* play and stop; `F5`, `F7` and `F9` do nothing of Mimir's and the song goes on; `F3` goes to the *Piano roll*, to *Live* and back; on *Listing*, pointing at the SidTracker tab opens the box *SidTracker plays*, and its *Stop* stops the song |
| the song may get shorter than the scene that plays: scenes deleted, or another song (10.10, `sidtracker.spec.ts`) | the demo song's last scene plays in *Edit* and is deleted, and the one that is last then too; it plays again and *New song* is chosen: the song stops, one scene is left, and the tab is as it should |
| Scene and Pattern beside File change the scene and the pattern one is in, and delete one or all of them (10.10, `sidtracker-menus.spec.ts`; core's `tracker-edit.test.ts` for what is left of the song, the app's `tracker-scenes.test.ts` for the menus) | the demo song: with *Scene* open the pointer on *Pattern* opens that one, and the arrow keys go round the three; a scene is made, named in the box under the menu, moved and deleted; *Delete the pattern* takes it out of the three scenes that have it, and *Undo* has it back; the patterns no scene has are deleted; all patterns go as the song plays, then all scenes, and *Undo* has them back; in *Live* the menus are for the clip in the frame of the keys |
| the bar has room for its menus in every window, with one SID or two, and the piano roll for its tools and the pattern's name (10.10, `sidtracker-menus.spec.ts`) | seven widths of the window from 1635 to 760, and every width of the bar from 1800 to 760 (`tracker-files.css`), in *Edit*, the *Piano roll* and *Live* and with two SIDs; the two rows of the piano roll at every width from 1700 to 330 (`tracker-roll.css`): nothing in a row lies over another or outside it |
| the octave is said to be the keys', *Follow the song* is beside the magnifying glasses of the piano roll, and the pattern that is drawn in is named as one (10.10, `sidtracker-menus.spec.ts`) | the demo song: in all three views the foot reads *Keys play … in octave 4* and the bar says nothing of an octave; the wheel over it makes it 5 and `,` makes it 4 again; *Edit* and *Piano roll* in the bar stay where they are from one to the other; *Follow the song* is right beside *Zoom out* and *Zoom in*, which show more and less of the scene; *Pattern* has the number, the name and its menu, and *in 3 places* beside it makes a copy of its own; a voice without a pattern says *No pattern yet* |
| up and down among the keys the piano roll goes on along with the song, also to the next scene; sideways it stays (10.10, `sidtracker.spec.ts`; the app's `tracker-roll-view.test.ts` for what the wheel does) | the demo song's first scene goes round, a bar at a time in the *Piano roll*: the wheel up, `PageDown`, `↑`, a finger that slips to the side on its way and the chip to notes out of sight all move the view, *Follow the song* stays lit and the pages turn by themselves at the height that was gone to; the wheel sideways puts *Follow the song* out and shows the orange button, and `F8` is the way back; played on from its last beat, scene 2 is shown at the same height |
| a scene clicked as the song plays is shown, and there are many ways back to the song (10.10, `sidtracker.spec.ts`; the app's `tracker-typing.test.ts` for the rules) | the demo song's first scene goes round, in *Edit* and in the *Piano roll*: another scene clicked is shown, *Follow the song* (in *Edit* in the bar, in the *Piano roll* among its tools) is not lit and the orange button says *now in 1 Intro*; that button, *Follow the song*, `F8` and a click on the scene that plays each bring the view back at once; turned off, the orange button is there all the same, also after *Space* and `F1`; played from a scene by its number, by a double-click and by `F1` the view goes along; the folded list's numbers do the same |
| a song is typed, played, shaped with a handle, saved, opened, exported as a .sid and taken back from it (10.10, `sidtracker.spec.ts`) | a note typed in a new song and undone, which leaves nothing to save; *Space* plays and stops it; the envelope's release dragged and undone as one step; the export's dialog has the keys while it is open; *Save* and *Open* (stubbed dialogs), and `Ctrl+S` once more with no dialog, in the song's own file; *Export* as a `.sid` at `$2000`, and the same song when that file is imported |
| an instrument gets a pitch curve: a ready shape, moved by its handle, which its strip tells of and the song keeps (10.10, `sidtracker.spec.ts`) | *Pluck* in the panel *Pitch curve* makes the note fall from two octaves above it; its first handle dragged down by whole semitones, and moved one more by an arrow key; a handle that stands between two semitones is drawn sideways and keeps its pitch; with *Steps* in the whole width the strip *Pitch curve* says that the instrument has one, and shows it; the saved `.mtrk` has the curve |
| notes are drawn in the piano roll, put on the beat, and seen shaded behind another voice's (10.10, `sidtracker.spec.ts`; core's `tracker-roll.test.ts` and `tracker-heard.test.ts` for what the edits make of the rows and what is heard, the app's `tracker-roll*.test.ts` for the mouse, the keys and the layout) | in a new song a click draws *C4* of a beat, and its right end drawn on makes it two; with `Alt` *E4* in row 9, for which *Quantize* shows an outline and which it puts in row 8 (*1 note put on ½ beat*); *G4* where *C4* begins takes its place, which the foot says, and *G4 to Voice 2* puts it there and has *C4* back; in voice 2 the two notes of voice 1 are shaded, and the marked note goes by the keys and comes back with `Ctrl+Z`; the right button takes it away; *Space* plays the scene, and the rows in *Edit* have the three notes |
| the effects are seen in the piano roll and set there: a slide is dragged, each has its sign and its box, and a button hides them (10.10, `sidtracker.spec.ts`; core's `tracker-effects.test.ts` and `tracker-heard.test.ts` for the rows and the way the pitch takes, the app's `tracker-fx.test.ts` for the signs and `tracker-roll-fx.test.ts` for the mouse, the lane, the keys and Undo) | a note of two beats in a new song; the dashed knob at its end dragged four lines up shows *E4 +4* and draws *Slide up, row 4: C4 to E4*; its end dragged down and to the left makes it *Slide down … A3* of ½ beat, the arrow keys take it a semitone and a row further; a click in the lane has the list, without *Glide*, for no note begins there, and *Vibrato* opens its box, whose knob goes deeper with an arrow key; a press beside the box puts it away and draws no note; the sign is dragged to another row, taken away with the right button and back with `Ctrl+Z`; `Esc` in a drag puts the slide back with nothing to undo; a second note right after gets a glide from its knob; *Effects* off hides the lane and the lines, also after *Edit* and back, where the glide's `3xx` is in the rows |
| rows of the scene are picked on the bars over the piano roll, the left button where they begin and the right one where they end: they go round, and are written in (10.10, `sidtracker.spec.ts`; core's `tracker-engine.test.ts` for what goes round, the app's `tracker-range.test.ts` for the bars and `tracker-worker.test.ts` for the notes by hand) | in a new song the left button on bar 2 and the right one on bar 3: *Space plays bar 2 round and round*, no menu, and the green band is over those rows; *Space* plays only that bar, and `Q` held over its end writes one note that ends there; both ends dragged as it plays, which the song follows; the loop beside the bars has all of the scene again; `Ctrl+Space` plays all of it with the rows still picked, and *Loop the scene* those rows |
| the knobs of the effects are in the way of no notes, and a sign opens its box by a click, with a note marked, and by a double click (10.10, `sidtracker.spec.ts`) | four clicks draw a scale, each a semitone up right after the note before, by the dashed knob that note has at its end, and no slide is made; *Vibrato* from the list has its knob in focus in the box, and `Esc` puts that away; with the third note marked a click on the sign opens the box and marks the note no longer; the box's knob dragged away and back leaves the value there was; a double click on the sign has the box open too, and draws no note |
| the instruments are moved to the left side, beside the scenes, in all three views, and back (10.10, `sidtracker.spec.ts`) | the demo song; a double-click on the arrow over the list puts it between the scenes and the patterns, once, and the samples' *Mute* and *Solo*, which are under the pointer then, are not pressed; *F2* after it plays the scene; Tab goes to it from the scenes, also when the cursor has moved; its right edge drawn 40 px makes it as much wider, and *Ready-made sounds* opens at the right of it and goes with it to *Live* and back, and to the other side with a double-click on the arrow, which presses nothing in them, and *Escape* puts them away after an instrument beside them was pressed; so it stands in the *Piano roll*, in *Live* (at the edge), where a double-click folds it and changes no tempo, and when the page is loaded again; and the arrow has it at the right again |
| clips are started live, and unsaved work is asked about before another song is opened (10.10, `sidtracker.spec.ts`) | *Live*: two pads started, the head of voice 2 shows its instrument (*Voice 2: shape Pluck*), *Space* stops all at the next bar and the large *Stop* at once; then a new song with changes that are not saved: *Cancel*, and without saving |
| a set is recorded live: its sound is saved, and its clips become a scene (10.10, `sidtracker.spec.ts`) | `F4` records, *Space* starts the scene, `F4` ends the set and the music goes on; *The set you recorded* says its bars and its time; *Save the sound (.wav)…* writes 16 bits that are not silent; *Add it to the song as scenes* makes scene 11, *Take 1*, while the music goes on, and *Space* plays it once all is stopped |
| the wheels beside the piano bend and sweep what the keys play, and what they do can be changed, without a MIDI device (10.10, `sidtracker-midi.spec.ts`; core's `tracker-engine.test.ts` for the sound, the app's `tracker-turns.test.ts` and `tracker-midi.test.ts` for the controls) | read off the SID's registers with `Q` held: the *Pitch wheel* drawn up is two semitones, and none as it is let go; the *Modulation wheel* sweeps the filter, stays where it is put, and all the way back lets it go; the right button opens *MIDI controls*, where the pitch wheel is given *Filter cutoff*: drawn down it closes the filter from wide open and leaves the pitch |
| a MIDI keyboard's wheels and knobs do what they are set to, its pads what they are taught, also after a restart (10.10, `sidtracker-midi.spec.ts`) | a keyboard of our own in place of a real one; the pitch wheel set to an octave with the arrow keys is heard as that at once, and the note played in the window is not written; a knob comes in the list as it is turned and is given the attack, and all of its turning is one step to undo; one given the pulse width is said in the bar as it is left turned, and a click there has the song's own again; a pad is taught *Mute voice 2* and does it; all of it is there after a restart, and *Reset* leaves the pad |
| what the wheels and the knobs do as a scene is recorded is written in the song: seen in the piano roll, heard again, drawn over, taken away, and there the next time (10.10, `sidtracker-moves.spec.ts`; core's `tracker-moves.test.ts`, `tracker-moves-record.test.ts`, `tracker-engine-moves.test.ts`, `tracker-take-moves.test.ts` and `tracker-6510-moves.test.ts` for the lines, what is made of the hand, the sound, the recorded sets and the 6510 player, the app's `tracker-moves.test.ts` for the lanes and the mouse and `tracker-worker.test.ts` for what is told as it plays) | a keyboard of our own in place of a real one; a new song's scene goes round in the *Piano roll*, a note is held, the pitch wheel goes up and back and the modulation wheel opens and closes the filter: the lanes *Pitch* and *Filter* come as it is done, and played again with the wheels at rest the SID's registers have the bend of two semitones and the sweep; the filter's lane says its value at the pointer, a line drawn over it is one step to undo, and `Esc` as it is drawn puts the old one back; the right button takes the pitch away, the menu of the lane's name all of them; the signs in *Edit* and in *Live*, whose menu goes back to the lanes; saved, and the same lines after the window is loaded again |
| a knob that is left turned is written on to the end of the scene, and is let go of as the song comes round to it (10.10, `sidtracker-moves.spec.ts`) | CC 71 set to *Pulse width* for *The voices the keys play*, turned as a note is held and left there: *Pulse width* in the bar is there until the scene comes round and goes out by itself, the lane has one line to the pattern's end, and one *Undo* takes it away |
| undone as the song plays, what a wheel has turned is over, and the notes have steps of their own (10.10, `sidtracker-moves.spec.ts`; the app's `tracker-steps.test.ts` for the steps) | the modulation wheel opens the filter and is left there: `Ctrl+Z` takes the lane away while the song plays, the SID's registers have no filter a second later, nothing is written and there is nothing to undo; the wheel moved again writes again, a note is a step of its own over that, and the wheel, moved on after it, is still in the step before |
| what is turned in *Live* is written in the clip that plays, and a recorded set has it in its scenes (10.10, `sidtracker-moves.spec.ts`) | a clip of the demo song: the modulation wheel leaves no sign on its pad until *Write what I play* (`F6`) is on; a set recorded with the wheel and added as a scene has the filter in the clip of the voice the keys play, and the song's own scenes are as they were |
| with *Write notes* off, what is turned is heard and not written (10.10, `sidtracker-moves.spec.ts`) | *Write notes* pressed off in the bar: the filter is heard with the modulation wheel, and there is nothing to undo |
| Add to library as a .sid in File puts the song among the library's SIDs, once (10.10, `sidtracker.spec.ts`) | a song without notes is not added, and it is said why; the demo song is an RSID in the library's *SIDs*, and added again it is said that it is there already; the *Library* tab shows it |
| an AI client composes in SidTracker: shown first, made in one step, measured, played, saved and exported (13.11, `mcp-tracker.spec.ts`; core's `mcp-tracker.test.ts` for the notation, the plan and the measuring) | the six tools; a tune of three instruments, three patterns and three scenes declined with `Esc`, then applied, undone and made again; a scene measured; a loop with one voice, stopped; saved, saved over its file, exported as a `.sid`, added to the library; an unsaved song asked about even with *Change without asking*; *Read only* reads and measures, and refuses the rest |
| SidTracker has the MCP tab's terminal beside the song, where one talks to the client and sees what it makes (10.10 and 13.11, `mcp-tab.spec.ts`) | *MCP* in the bar opens it at the right and the client of the settings starts; what is typed there, `F1` and `Esc` write no note and play nothing; a tune a client makes is applied and seen beside it, and the next words go to the terminal again, also after *Save the song first?*; its edge dragged 60 px and put back; the same text in the panel under the listing and back; at 1000 px the instruments and the scenes are folded, one is asked for, and closed both are as they were; closed with a double-click it stays closed, and *Space* plays |
| The MCP terminal moved to a place of another height (13.11, `mcp-tab.spec.ts`) | with a browser that is always late to say that the terminal is in view and late with its idle time, as on a busy computer: from beside the song to the panel under the listing it shows its last lines, the wheel goes to the first ones and back, and it is right again beside the song and when it goes from one to the other at once |
| an AI client draws in Paint: seen, drawn, animated, played, saved and exported (13.11, `mcp-paint.spec.ts`; core's `mcp-paint.test.ts`, `mcp-paint-draw.test.ts` and `mcp-paint-edit.test.ts` for the tools, each step and what is read) | the seven tools; the picture read before the tab was ever shown; a call with three things wrong is told of them all and changes nothing; a picture declined with `Esc`, then applied with what it was and what it would be seen in the dialog, undone and done again; the client's own *undo*, and its no after a stroke by the user; a layer of sprites, frames and a clip; played and stopped; saved, exported, added to the library; a new picture for which Paint asks *Save the picture first?*; *Change without asking* and *Read only* |
| an AI client and the user draw at the same time (13.11, `mcp-paint.spec.ts`) | a call in the middle of a stroke waits until the button is let go, and both are in the picture; five calls at once are made one after the other; with *Change without asking* the tab comes forward once and not again when the user has gone to another; with *Adjust and dither* open nothing is changed and the client is told so |
| an AI client opens the program's graphics in Paint, draws in an Assembler project's picture, and is told of the start screen (13.11, `mcp-paint.spec.ts`) | a block of the program as a picture of its own; in an Assembler project a file opened, drawn in and saved where it was, and another exported in the project's folder, not outside it and not over one that is there unless it says so; from the start screen the answer says what the user can do |
| Paint has the MCP tab's terminal beside the picture (10.12 and 13.11, `mcp-tab.spec.ts`) | *MCP* in the bar opens it at the right; what is typed there takes no tool; what a client draws is applied and seen beside it, and the next words go to the terminal again; in a narrow window the colours and the layers are folded, and one press shows them; the notices stand beside it; closed, all is as it was |
| a .sid by someone else is listened to and written down (10.10, `sidtracker.spec.ts`) | a `.sid` with a player of a few bytes opened in the tracker: it is listened to at once, with nothing to set; the report says when it went round, *Enter* opens the song, and its notes are in the pattern |
| of a .sid with several songs the one that is picked is listened to (10.10, `sidtracker.spec.ts`; core's `tracker-import-end.test.ts` for how long Mimir listens) | a `.sid` with three songs: the first is listened to as the dialog opens, the third is silent and the dialog says why there is nothing to take, and the second is opened, with its own note |
| a picture is drawn in Paint with the tools, by hand and by key, undone, saved and opened again (10.12, `paint.spec.ts`; core's `paint*.test.ts` for the document, the limits, the tools, the files and the program, the app's `paint-made.test.ts` for what Convert picture made) | a new hires picture from *New picture*; `B` and `3`, a stroke, a line with `L`, a filled rectangle with `R`, a fill and the eraser; `Ctrl+S` asks where, and the file read by core has each pixel; undone and done again, and saved with no dialog; another picture asks *Save the picture first?* only when this one is not saved; both are under *Open recent* |
| the picture in Paint is there at the next start, saved or not (10.12, `paint.spec.ts`) | a stroke that is not saved, a restart, and *Paint* on the start screen: the stroke, the name and the sign that it is not saved are there |
| every mode is drawn in and saved as the C64's own file (10.12, `paint.spec.ts`) | a stroke in each of the modes, *Export* as the picture's own file, and the file opened again has the stroke; a Koala picture opened, changed in one cell and saved is the same file but for that cell, and with a second layer *Save* asks for a `.mpnt` |
| what a cell has no room for is marked, said and put right (10.12, `paint.spec.ts`) | three colours in a hires cell: the bar says *1 place too full*; *Draw as the C64 shows it* makes it *Fits the C64*, and the file has two colours there; with *Full cell* on *Nearest colour* one more colour changes nothing of that |
| the other tools: pick, erase, a cell's colour, the clone stamp, smear, the wand, the lasso, a gradient, text and a curve (10.12, `paint-tools.spec.ts`) | each is used once over a picture made by the test, saved, and its pixels read from the file |
| mirrors, over the edges, mixed colours, the quick wheel, a tool held, the hand and the zoom (10.12, `paint-tools.spec.ts`) | one stroke is four with both mirrors on; one over the right edge comes in at the left, and so does a rectangle; with *Mixed* both colours are there, half of each; `Q` opens the wheel at the pointer, a colour and a tool pressed in it are taken; `E` held erases and lets go to the brush; *Space*, the wheel and *Home* |
| another mode and another size keep what is drawn (10.12, `paint-tools.spec.ts`) | hires made multicolour; the background and the border chosen in the panel; a mat of sprites made larger |
| sprites in a layer over the border, and the program that shows them (10.12, `paint-motion.spec.ts`; core's `paint-show.test.ts` for Mimir's C64, `paint-show.integration.test.ts` for KickAss.jar, 64tass and VICE) | a layer of sprites moved out to the left is said to be hidden there, and *Open it* opens the border; the `.prg` is the one core makes, byte for byte, and so are the sources for both assemblers; the sprites alone, and a PNG with the border |
| where a layer's sprites are: the frame, X and Y as the VIC counts them, and *Point it out* (10.12, `paint-motion.spec.ts`; `paint-place.test.ts` for the frames and all that leaves it; core's `paint.test.ts` for the numbers, against those the program writes) | the frame is found on the canvas by its colour: at 24, 50 it is round the screen's corner; 0 and a step down is 503; `Shift+S` takes it away and puts it back; after *Point it out* the fields follow the pointer and a press leaves them there with nothing drawn; `Esc` leaves it; one *Undo* |
| an animation: frames, onion skin, effects, a movement, a clip, and what it is saved as (10.12, `paint-motion.spec.ts`) | a copied frame and an empty one; `,` `.` and *Play*; *Roll* seen as it plays, *Cancel* leaves the picture as it was and *Done* makes the frames with one *Undo* for them all; what is selected moved over new frames; the frames marked made a clip; the `.prg`, the GIF opened again, the sheet, a file for each frame |
| an animation of sprites from Paint, played by a program of one's own (10.8 and 10.12, `sprite-anim.spec.ts`; core's `sprite-anim.test.ts` for the file and for the macro in Mimir's C64 against what Paint shows, `asm-templates.integration.test.ts` for KickAss.jar and 64tass) | *Sprite animation macro* says where an animation comes from; a sprite of two frames is exported and is the one chosen there; `$1000` for its graphics stops it; added, the program shows one frame and the other; a third frame exported over the project's file is in the next run with the source as it was |
| brushes that move (10.12, `paint-motion.spec.ts`) | one stroke of *Fire* into every frame has another picture in each; four pictures drawn side by side made a brush, which is there after a restart; a line *Along the frames* grows from one to the next |
| a palette of one's own, its files, and the C64 Ultimate (10.12, `paint-around.spec.ts`; core's `ultimate-palette.test.ts` against the made device) | a colour changed in *Pepto* makes *My palette*; saved as `.vpl` and `.gpl`; without an address it is said why it cannot be sent; with one (the made device and its FTP server) the file is in its folder, chosen, and kept with the box ticked; `Alt+F5` and `F5` start the same program there and in VICE's place |
| Convert picture from Paint, frames from files, and what asks first (10.12, `paint-around.spec.ts`) | a PNG as a picture of its own and as a layer, which *Convert again…* makes anew in its place; a GIF's pictures as frames, each as long as in the GIF; *Frames from files…* after the one that is shown |
| Open in Paint from Files, the library, the Graphics tab, the listing, the recent ones, a drop and the Assembler's files (10.12, `paint-around.spec.ts`) | each opens a copy or the file with the colours it had where it was; a picture of an Assembler project is saved where it was, and the project sees it |
| what is selected is moved, turned, made larger and stamped; cut, copied and pasted, also to and from another program (10.12, `paint-edit.spec.ts`) | a rectangle dragged, given a size and a turn in the strip and put down; the same pasted into another picture; the clipboard's PNG read as another program does, and one put there by the test pasted in the C64's colours |
| layers, Adjust and dither, Room for the colours, a charset in its sheet (10.12, `paint-edit.spec.ts`) | layers hidden, locked, moved, copied, merged, named and deleted, with what the saved file has of each; a picture made lighter and dithered, all of it and what is selected, and left with *Cancel*; what has no room lifted to sprites, the cells right after it; a letter of the C64's own in character 1 of a charset, saved as `.64c` |
| Paint from the start screen and from Disk tools; `F1` (10.12, `paint-edit.spec.ts`) | the button, the keys with a search, *Open the manual* at part 18; a Koala picture opened in Disk tools is in Paint |
| what lies over the picture, a text, a bent line and a shape of corners are done by what is done next and left by *Undo* (10.12, `paint-hold.spec.ts`; the app's `paint-store.test.ts` for the steps and what is held) | a piece lifted, then another tool, another layer, another frame, another palette, a save: each puts it down once; *Delete* and *Cut* take it alone, *Copy* has it as it is turned; filled to what is seen, mirrored around the middle of a mat of sprites |
| a locked layer stays as it is; what is only tried holds the rest back (10.12, `paint-hold.spec.ts`) | each thing that would change the layer says ‘is locked’ and the file is the same; with an effect open a stroke draws nothing and says why, a tool is taken all the same, and *Undo* leaves the effect; the arrows are the picture's with the pointer over it, and the list's over the list |
| into every frame: moved, cut, pasted, adjusted (10.12, `paint-hold.spec.ts`) | something that goes to the right through four frames, moved down in them all, still goes to the right; marked frames dragged are still marked; *Adjust* over all the frames |
| a picture is saved as the kind of file it is named as, or it is said why not (10.12, `paint-hold.spec.ts`; the app's `paint-files.test.ts` for what goes in which file, `main.test.ts` for the dialog's kinds) | two layers named `.kla`: nothing is written and the reason is said; `.mpnt` is written; a name with an ending of its own writes nothing; *Enter* in a field of *Export* saves what the field says |
| colour tables and a sine go into the library from the listing, the Inspector, Memory and the live code of the debugger; the Assembler's tables from its lines and from its debugger, and they come back with Insert block or pasted (10.6, `library-table.spec.ts`) | on the raster demo, the colour table at `$0939` from the listing's menu with 8 colours a frame (16 bytes in `Colour tables`, `row: 8` in `library.json`), `sine_09b5` from the inspector, then with a Debug going on 8 bytes and 32 of the zero page from Memory; the tab's cards, a change of the colours a frame kept, no *Insert in the source…* without an Assembler project; in an Assembler project a block marked `colours=4`, two `.word` lines (kept as words) and a table the program has written to, taken as the debugged machine has it (`05 1e 28`); *Insert in the source…* gives `// @block table colours=4` and its rows, *From the library* words as `_lo` and `_hi` tables, *Copy as source* is pasted; the dialog's list keeps its height |
| the library is in its tab alone: no choice of a place for it in Settings, the palette and a card's menu show the one picked; the side panel folded for the tab comes back after a restart (10.6, `library.spec.ts`) | a `.64c` and a `.spr` put in the library's folders by hand; Settings → General has *Library folder* and no *Show the library in*, the activity bar no *Library* button; the palette's *Show the library* shows the tab (2 cards) with the side panel folded in; a click on *my font* shows it beside the cards (*Multicolor*, 16 characters a row, `Chars\my font.64c`), the right-click *Show it beside the cards* shows *my sprites* (8 a row), *Close* takes it away, the Listing brings the Explorer back; after a reload on the Library tab the side panel is still folded and comes back on the Listing, also with `kr.libFolded` removed (as the version that kept no fold left it) and `kr.libraryIn` *panel* left from the version with the choice (the tab shown, 2 cards); folded by hand (Ctrl+Shift+B) on the Listing it stays folded after a reload and on Graphics |
| the Scripts dashboard (10.3, `app-scripts.spec.ts`; `test/scriptdash.test.ts` for what a row says, the lists' order and the favourite keys) | on `raster-demo.prg` the activity bar has no *Scripts* button and the Scripts tab in the tab row shows the dashboard (no view in the side panel): five tiles, *No scripts yet*, the folders *JavaScript templates* (38), *Python templates* (38) and *Assembler templates* (6) over the project's scripts, closed and with no tabs, the Assembler folder opened shows its six templates in the alphabet's order, the Python one its 38, a click closes it; *New script* opens the editor and *Dashboard* goes back, where the row has the comment the code starts with, *Kick Assembler* and *ready to run*; *Run* on the row changes 4 bytes (the row and the second tile say it); a script with an unknown symbol says *Line 1: …* in red and cannot run; the search narrows every list, opens every folder (*0 of 6*, *0 of 38* on a folder without a match) and Esc empties it; a script named *Alpha* made last is listed first; `xor` typed with the focus on a button goes to the search, the templates that start with it first and *Several steps* (it has it in what it does) last, the JavaScript folder's *XOR key byte* picked first, ↓ and ↑ move the picked row, `script` typed picks the project's row and not a template over it, `script2` typed and Enter opens that script; the star makes `script2` a favourite (the *Favourites* list at the top), `Ctrl+Z` takes the star back, the star in *Favourites* takes the row out, the search narrows the favourites, and the templates' rows have no star; *Fold In this project* folds the list in, the search shows it while something is typed, the tile shows it again; the Assembler folder closed opens while something is typed (its line disabled) and closes with Esc, the templates' tile goes to the folders, an open folder stays open with the tab shown again; a click on a row and *Edit* open the editor, the tab row's tab shows what it showed last, *Dashboard* the dashboard, the palette's *Show the scripts dashboard* the dashboard; the bookmark saves to the library, whose row (its name and the comment its code starts with) is starred into the favourites with the project's, adds a copy and, opened, is removed (its star with it); × deletes the script with its change and `Ctrl+Z` brings both back |
| the library's list of scripts is made as the macro and code libraries' list, the same on the dashboard and beside the editor (10.3, `app-build.spec.ts`; `test/scriptdash.test.ts` for its search, core's `script-file.test.ts` for `color` in the file) | four scripts put in the library's folder by hand (one *red*, one in JavaScript, one in Python with its file's time set to 2026-08-24, one named `2nd pass` with no comment): on the dashboard the groups *D2*, *M1*, *#1*, the names in that order with their languages, what they are for (the first code line where there is no comment) and the Python one's day; the red one tinted; *Go to M* enabled, *Go to A* not, the # letter brings `2nd pass` into view; a row has its `+` and no *Remove*; opened, *muppo* shows its code and `Python · muppo.py`, *Teal* writes `"color":"teal"` in its file's first line with the file's time kept and tints the row; the three colour dots show the red one alone, those without a colour, and *All colours* all four; `mupp` typed picks *muppo* and Enter adds it; beside the editor the same list with *muppo* still open, its own search finds `0x5a` in the JavaScript one's code (*found in the code*) and Esc empties it; the right-click menu has *Add to the project*, *Copy the code*, *Colour* (*Red* ticked), *Show it in the folder* and *Remove … (to the Recycle Bin)*, *No colour* takes `color` out of the file; a double-click adds a script; *Remove* in the opened `2nd pass` takes its file away |
| the library of scripts says so when a script could not be saved, coloured or removed, and a script whose file another program holds is not taken for gone (10.3, `app-scripts.spec.ts`; `test/script-library.test.ts` for the main process's store and the window's on a folder of the test's own) | `fill.js` and `held.js` put in the library's folder by hand, `held.js` held as another program holds it (point 76) and the window loaded again: the list has *fill* alone, and under it *held.js cannot be read: another program has it open* with *Try again*; a new JavaScript script named `held` has *Update library*, which says *Could not save "held" in the library: held.js is there already…*, and the file is as it was; let go of, *Try again* lists it and the script takes its place; *fill* given a star and opened, its file held: *Teal* and *Remove* each say why not, and the row is open, without a colour and a favourite as before; let go of, *Remove* takes the file, the row and the star away |
| an Assembler project's macro and code libraries are at the foot of the Assembler's file list, opened upward over the files (10.8, `codelib.spec.ts`) | two macros and a piece of code put in the library's folders by hand; the activity bar has *Explorer*, *Blocks*, *Symbols*, *Bookmarks*, *Pack* and the palette and the side panel no libraries; the file list's foot has the line *Macros and code 3*, folded down; a click opens them to 60 % of the list with *DelayCycles* under D, the *Code 1* tab and the view's buttons in place of the count, the name whole, *main.asm* still in view; the edge dragged up 120 px gives them more (kept in `kr.codeLibPart`), dragged to the top no more than 85 %, a double-click 60 % again; a click folds them down to the line; with the list folded in, `Ctrl+Shift+M` on the Graphics tab shows the Assembler, the list unfolded, the libraries open and their search focused; after a restart they are open at the height dragged, and folded down after the next |
| music moved in memory: the map, a place clicked, dragged to, typed and stepped to, the calls by number, Ctrl+Z, the Inspector's button, and music moved as Insert block puts it in (10.7, `move-music.spec.ts`; `test/music-move.test.ts` for what a place is worth) |
| sprites, charsets, bitmaps and screens moved in memory: the places the VIC can show, its registers for each, the lines that show them, another bank, Ctrl+Z, the Inspector's button, and the map in Insert block (10.7, `move-gfx.spec.ts`; `test/gfx-place.test.ts`) |
| Spindle in an Assembler project: the loads, the disk and its room, addresses, the macros put in, the example run and stopped in the part it loads, two sides, spin scripts, files dropped (10.7, `spindle.spec.ts`; core `test/spindle-*.test.ts`, of which `spindle-vice` runs the disks in VICE and `spindle-build.integration` compares with `spin.exe`) |
| a cartridge project: the type chosen in New project with what it is built from, the tab Cartridge, a second bank built, run and stopped in with its own lines, the cartridge's contents changed, a program made a cartridge and back, a pretend C64 Ultimate (10.7, `cartridge-project.spec.ts`; core `test/cart-project*.test.ts`, of which `cart-project.integration` builds all six types with KickAss.jar and 64tass and runs them in VICE) |
| the script blocks of the sources at the foot of the Assembler's file list, over Macros and code: go to one, run it (10.7, `script-block.spec.ts`; `test/dockparts.test.ts` for the parts the two take of the list) | `main.asm` imports `tables.asm`, which has a block written by hand calling `table_sine`, a script the project does not have yet; the line *Scripts in the code 1* is folded over *Macros and code*, with a red *1* for the block that cannot run; opened, about 30 % of the list, the row *table_sine, tables.asm line 2: cannot run* says in its tooltip that no script has that name and has its `@in` and `@out`; its **+** opens Insert block with the kind Script, and the template *Sine table* in JavaScript puts a block in `main.asm` (the script is the project's now); the list has `main.asm`'s block first, *up to date*, and `tables.asm`'s *not run yet* with its output *wave*, each under its file's name; a click on the second shows `tables.asm` with the caret on line 2; its ▶ writes `wave:` with eight bytes of the sine and a `@generated` line, and the row says *up to date*; the first row's right-click has *Run*, *Go to the block*, *Edit…* and *Show the script table_sine*, and *Edit…* opens the block's dialog in `main.asm` with `count` 4; with *Macros and code* opened too, both are over the files and the files keep their part; folded, the line says *Scripts in the code 2* with nothing to run |
| drive 8 in the Assembler's debugger, as in the re-assembler's: the timeline's disk and memory lanes, where a load went, stops on loads (10.7, `assembler.spec.ts`; core's `asm-disk.test.ts` for the project's disk) | needs VICE's ROMs: a folder with `main.asm` (it LOADs "LEVEL" with the KERNAL, then loops), `level.prg` (600 bytes at `$4000`), `notes.txt` and `levels.d64` (its LEVEL, 300 bytes at `$5000`), all written by the test; with no disk mounted, Debug in the whole C64 says *Drive 8 has the project's disk: MAIN, LEVEL (2 files)*, and once the load has brought its bytes the screen's *Views* has *Disk drive*, *Memory* and *Disk map* (*Disk map of drive (the project's disk)*); the pointer finds *reading "LEVEL"* in the drive's lane and *Memory: $4000–$4257 (600 bytes) from "LEVEL" off the drive* in the Memory lane, whose click shows the Memory tab with `$4001` = `01`; the right-click there has *When the drive reads "LEVEL"* and *Going back in time (Rewind)*, and *At the next KERNAL LOAD of "LEVEL"* makes the next Debug stop with *Stopped: the program calls the KERNAL's LOAD of "LEVEL" (device 8, secondary address 1)*, its row in the panel's *Stops on loads* taking it away; *Mount in drive 8* in `levels.d64`'s menu mounts it, and the next run's Memory lane says `$5000–$512b (300 bytes)` and its disk map *levels.d64* |
| the drive's code beside the code in the Assembler's debugger (C64 + drive): the program's own drive code on its lines, breakpoints in it, a step of the drive's, its RAM written over (10.7, `assembler.spec.ts`; core's `asm-moved.test.ts` for where `.pseudopc`/`.logical` code runs and its lines) | needs VICE's ROMs: `main.asm`, written by the test, sends its drive code (a `.pseudopc $0500` block, lines 32-35) with M-W and starts it with M-E; *C64 + drive* in the toolbar shows the column, the drive in its DOS; `$0500` typed in the column's breakpoint field and Continue give *Stopped: drive 8 is at its breakpoint at $0500…*, the head *Drive 8: $0500 main.asm line 32*, the rows with their source lines and links (`main.asm:35`), the drive's line marked in the editor (`.asm-drive-pc-line`) and the editor at least 280 px wide; *Step the drive* goes to line 33; the pencil on `$0503` writes `lda $0301` (*Wrote ad 01 03 at $0503 in drive 8's RAM*, the row no longer the program's), and `jmp nowhere` on `$0506` is said under the field (*Unknown symbol "nowhere"*) and left with Esc; the dot on `$0509` sets the breakpoint on line 35 (one `.scr-bp` in the editor, the chip's title *On main.asm line 35*) and Continue stops there; the chip of `$0500` takes it away, and the line's breakpoint stays after Stop |
| the program's drive code beside the code when nothing is debugged (Drive code): its lines written over in the source, breakpoints on them, dimmed while it does not assemble (10.7, `assembler.spec.ts`; core's `asm-moved.test.ts` for `asmDriveCode`, `asm-format.test.ts` for `asmLineStatement`) | no ROMs: the live column's `main.asm` (line 33 with `// the count`); *Drive code* in the toolbar (`aria-pressed`) shows *Drive code: $0500-$050b 12 bytes, as built*, the block's head *$0500-$050b · at $08xx in the program* and the rows `0500`-`0509` with their lines and links; the pencil on `$0503` has `lda $0300`, `lda $0301` gives *Wrote main.asm line 33: lda $0301 (ad 01 03 at $0503 in the drive)* and the line in the file with its comment, `inc $0302` on `$0500` keeps `dloop:`; `jmp nowhere` is said under the field (*Unknown symbol "nowhere"*), `ea ea ea ea` is `.byte $ea, $ea, $ea, $ea` with the jmp moved to `$050a` (13 bytes), and Ctrl+Z in the editor takes it back; the dot on `$0509` is line 35's breakpoint (shown in the editor with the link `main.asm:35`, the chip *On main.asm line 35*, its × takes it away); an `x` typed at line 1 dims the column under *The program does not assemble now* with no pencils, Ctrl+Z brings them back; × closes it |
| Convert… in the Tools menu (`picture-convert.spec.ts`) | *Files* opens with the left side showing folders and pictures alone (*Show only pictures* pressed, *3 pictures, other files hidden*), the right side every file; still so in a folder gone into and after a picture is converted; a folder with none says so with *Show every file*; with the left side in a disk image the right side is used, with both in one the left goes to the image's folder |
| a part of a picture marked in Convert picture (13.5w, `picture-convert.spec.ts`; `test/picture-convert.test.ts` for what a drag makes, the shapes and the settings kept) | on a drawing of eight bars, 320 × 200, written by the test: a drag marks 80, 40, 80 × 50 and the C64's picture has bars 2 and 3 alone, off by 0.00; dragged inside it moves, the arrow keys move it by 1 and 8, `Ctrl` and an arrow changes its size, `Esc` in a drag puts it back; the four numbers; the C64's shape kept; a double-click has the whole picture again; a second picture has a mark of its own, *The same in all 2* and *Convert all 2* write both parts |
| a picture with sprites in its borders (13.5w, `picture-convert.spec.ts`; core's `picture-border.test.ts`, `asm-border.test.ts` for the pictures drawn by Mimir's C64, `asm-border.integration.test.ts` for the assemblers and VICE) | off, the C64's picture is 320 × 200; *Side borders* makes it 384 × 272 with the closed border in its colour and 40 sprites, and says that a 640 × 400 picture does not reach them; *Upper and lower border* on its own and both; FLI says it has no time for them; a white box dragged from the middle into the border, `Esc` puts it back, let go it is there; the arrow keys, the numbers, *Centre*, `Ctrl` and the wheel, *Size*, *Reset*; the `.prg`, the `.kla` with its `.spr`, three items in the library; sprites of 48 × 42 above and below have pixels 4 × 2 |
| a mat of sprites over the whole screen and its borders (13.5w, `picture-convert.spec.ts`; core's `picture-sprites.test.ts`, `asm-border.test.ts`, `asm-border.integration.test.ts`) | *Over the whole screen and its borders* ticks *Twice as wide* (locked) and *Twice as high*: 56 sprites, 8 × 7, the C64's picture 384 × 272 with the screen's outline and every pixel 4 × 2; without *Twice as high* 112, 8 × 14; a white box dragged into the corner lies on whole pixels, the arrow keys move it 4 and 2, `Shift` 32, `Home` puts it back; the `.prg`, the `.spr` of 3584 bytes, one item in the library; unticked, *Columns* is there again |
| Convert picture to sprites (13.5w, `picture-convert.spec.ts`; core's `picture-sprites.test.ts`, `asm-converted.test.ts` for the mats drawn by Mimir's C64, `asm-converted.integration.test.ts` for the assemblers and VICE) | a sheet of four sprites in magenta, which is clicked as see-through: 2 × 2 sprites, off by 0.00; the `.spr` with nothing where the sheet is seen and each sprite's colour in its 64th byte, the `.prg`, the `.asm`; one sprite in two layers, each shown alone; *8 of 8 on each line* stops the columns; both layers one item in the library; no source into a D64, the `.spr` at `$2000`; the settings kept for the next picture; 8 × 10 sprites are 192 × 210 pixels |
| Convert picture to characters (13.5w, `picture-convert.spec.ts`; core's `picture-chars.test.ts`) | a drawing of cells: its charset and screen, off by 0.00; *Charset* shows the characters; `.64c`, `.scr` and `.col` written and read back as the drawing; the same three in one file in the library; a photograph keeps to *Chars at most* and says how many it asked for |
| a picture clicked once in *Files* shown small in a corner of its side (13.5u, `files-preview.spec.ts`; `test/filepreview.test.ts` for what is a picture, every C64 format and the sizes) | a PNG of eight bars: the bars' colours in the picture, *640 × 400 pixels*, the row where it was; a Koala, a FLI, a `.mspr` and a `.prg` that is a Koala; nothing for a `.prg` of the same length that is none; the arrow keys take it along, a broken PNG says why; a click puts it away, a click on the row shows it again; the last row has it in the upper corner; a program in a D64; a double click opens *Convert picture*; on the made C64 Ultimate a Koala is fetched and a JPEG over 1 MB is not |
| Disk tools on the start screen (`start-files.spec.ts`) | *Disk tools…* opens *Files* over the start screen; a folder is made, a file Mimir does not open is said, `Esc` is back on the start screen; *Open in Mimir* opens a program, a disk, a source and its project file |
| pack a PRG, or a Kick Assembler source, with Pack a file (`quickpack.spec.ts`) | *Smart attach…* on a source opens *Pack a file*; *PRG files…* with a copy of `raster-demo.prg` (stubbed dialog): *SYS 2064*, start *sys*, no *Folder* or *Choose…*, Brokkr writes a smaller `raster-demo-brokkr.prg` next to it; *Address ranges* offers the file's range and *Back to the work* goes back. With KickAss.jar, `my border.asm` builds to `out\my border.prg` and packs; a source with an unknown label shows Kick Assembler's problem |
| a project made afterwards from the work without one (`projects.spec.ts`) | after a rename and an export to a stubbed folder, *Create a project from this work…* lists what moves there (the export *copied from* that folder), makes `projects\raster` with the rename in `raster.mimir` and the export in `source` (the picked folder keeps its files); `Ctrl+S` then saves to the project file, a reload goes on in the project, and a second project called `raster` there is refused |
| Smart attach opens each file by its extension | *File → Smart attach…* (stubbed dialog, titled *Smart attach*, every kind in one filter, several files): a PRG and a D64 together (the PRG opens, the disk is mounted), a `.vsf`, a `.crt`; `my border.asm` opens *Pack a file* over the work with Brokkr chosen (a second `.asm` is left, said in a toast), and with KickAss.jar it assembles and packs; `g` does not reach the listing meanwhile, *Back to the work* leaves the files as they were; a project file opens the project (a PRG picked with it is left) |
| mount a .d64 and open its PRG files | *File → Mount D64 disk image…* (stubbed dialog) lists `fixtures/d64/mimir-demo.d64`: `"MIMIR DEMO"`, `49 "RASTER DEMO" PRG`, `1 "SPRITE" PRG`, `1 "NOTES" SEQ` (not openable), 613 blocks free, in a *Disk* section right under Files (above *VICE quicksave*); a click opens RASTER DEMO, + adds SPRITE at `$c000`, `F7` verifies; *Eject* removes the disk and keeps the project |
| Add PRG file… adds PRGs beside the open ones | after *File → Open PRG files…* on `raster-demo.prg`, the Explorer's Files section has no *Open PRG…* or *Mount D64…*; *Add PRG file…* (stubbed dialog, titled *Add PRG files to the project*) adds `spindle-demo.prg` at `$0400` beside it, and `Ctrl+Z` takes it out again |

The e2e tests are not part of `pnpm test`. Build & Run (`F5`) is not covered because it starts VICE. Failures
attach a screenshot of the window; results go to `apps/desktop/test-results/`.

The tests are in one file per part of the app. What was one file of 13,700 lines is five since 2026-12-13:
`app.spec.ts` (the listing and the window), `app-media.spec.ts` (disks, tapes, cartridges, snapshots, loaders),
`app-graphics.spec.ts` (Graphics, Memory, graphics in the listing), `app-build.spec.ts` (export, Verify, Build & Run,
packing, music, the library) and `app-scripts.spec.ts` (the Scripts tab); `app-helpers.ts` has what they share.

**A test that fails only in a full run** is found by running it under load, many times at once:

```bash
pnpm --filter @mimir/desktop exec playwright test --fully-parallel --workers=8 --repeat-each=30 -g "<part of its title>"
```

The suite itself runs one test at a time (`workers: 1`); eight apps at once make the analysis come late and the page
answer slowly, which is what a full run does now and then. Tried on the whole suite 2026-12-13, this found four
faults of the app's (a project file read half written, a jump lost when an analysis came in after it, an edit undone
that still scrolled the listing back, keys to the C64 Ultimate lost when typed fast) and a handful of tests that
took something for granted (a row's place before the listing had scrolled to it, a picture before it was drawn, the
whole canvas where only the rows on screen are the same each time). With eight workers two tests still fail now and
then, and are left so: *the speed of the whole C64* and *Run back in the whole C64 shows the run's pictures* measure
real time, which eight emulated C64s at once do not leave; and tests that read the clipboard share it with the
others. To see what a failing run did, record in the page (`window.rec.push(...)` from a timer or from events) from
before the step, and print the record in a `catch` around the failing expectation.

### Windows package (electron-builder)

```bash
pnpm --filter @mimir/desktop package
```

The script runs `electron-vite build` and `electron-builder --win` with `apps/desktop/electron-builder.yml`. It
writes to `apps/desktop/release/<version>/`:

- `Mimir-Studio-<version>-setup.exe`: NSIS installer (per user, installation folder can be changed, Start menu
  and desktop shortcuts)
- `Mimir-Studio-<version>-portable.exe`: single exe that runs without installing
- `win-unpacked/`: the unpacked app (`Mimir Studio.exe`)

The installer contains Exomizer 3.1.1 (Magnus Lind) in `resources\exomizer\`. It comes unchanged from
`apps/desktop/vendor/exomizer` via `extraResources`, with its `LICENSE.txt` notice (free distribution for
non-commercial use only). Settings → Toolchain → Exomizer points at it unless another one is set;
a setting that points at a file that is gone gets the bundled one, and an empty setting is kept.

The package holds `out/` and the production dependencies (only `zod`; `@mimir/core` is bundled into `out/` by
electron-vite, so it is a dev dependency). Electron is taken from `node_modules/electron/dist`. Electron 44 has no install
script: it fetches its binary the first time it is required, so the package script does `node -e "require('electron')"`
before electron-builder (a fresh clone has no binary until then). The NSIS tools are downloaded once into the electron-builder cache. The exe is not code-signed. Its icon is the Mimir Studio logo:
`apps/desktop/build/logo.jpg` is the picture and `build/icon.svg` the same logo drawn as a vector, and
`npx electron scripts/make-icons.cjs` (in `apps/desktop`) draws them into `build/icon.png` and `build/icon.ico`
(16-256 px) with Electron's own Chromium: from 48 px up a square of the picture around the rune, below that the vector,
where the picture would blur. It draws the icon of a project file too, `build/project.ico` (`build/project.svg` below
48 px; `make-icons.cjs project` draws only that one), which the installer registers with the extension `.mimir`
(`fileAssociations`), so that a double-click opens the project. The title bar draws the vector (`src/components/Logo.tsx`). Like `pnpm dev`, the packaged app keeps its settings in
`%APPDATA%\@mimir\desktop\settings.json` (the app name comes from `package.json`); KickAss.jar and x64sc are found the
same way as in development.

The program was called KickReasm Studio before. On its first start, Mimir Studio copies that name's settings once
from `%APPDATA%\@kickreasm\desktop` (`settings.json`, `recent-folders.json` and the window's preferences in
`Local Storage`, not the caches; `electron/main/migrate.ts`), and it opens projects saved then (`.krproj.json`, format
`kickreasm-project`). Project files are called `<name>.mimir`; those of 0.15.1 and older, `.mimir.json`, open too, are
saved where they are, and are renamed from the project's menu (spec 13.10c).

The e2e tests also run against a packaged app: set `MIMIR_E2E_EXE` to its exe, for example
`release/0.21.0/win-unpacked/Mimir Studio.exe` (relative to `apps/desktop`) or an installed copy, and run
`pnpm --filter @mimir/desktop exec playwright test`.

## Layout

```
packages/core    @mimir/core: pure TypeScript engine (no DOM, no I/O)
  src/cpu        opcode table, decoder
  src/c64        symbols, BASIC, PRG, PSID
  src/analyze    memory, trace, evidence, pointers, music, vic, classify, labels, diagnostics
  src/render     line model -> Kick Assembler (kick.ts, lines.ts, include.ts)
  src/tracker    SidTracker: song, engine, sound, 6510 player and export, .sid import, recorded sets, ready sounds (spec 10.10)
  src/paint      Paint: the document, the C64's limits cell by cell, drawing, brushes, animation, palettes, files and the program that shows it (spec 10.12)
  src/verify     Kick-subset assembler, round-trip verify, KickAss output parser
  src/node       '@mimir/core/node': spawn KickAss.jar / x64sc (argv arrays, no shell)
  test/          Vitest + fast-check; reference/ holds the original prototype engine as an oracle
packages/cli     mimir command line (tsup bundle)
packages/sindri  @mimir/sindri: Sindri, the built-in unpacker, an emulated C64 (6510, VIC-II raster, CIAs) that follows a
                 packed program through its layers; data/signatures.json names packers by fingerprint (see its README)
packages/brokkr  @mimir/brokkr: Brokkr, the built-in cruncher (Exomizer 3 streams, its own adaptive format or its fast one,
                 self-extracting files checked in an emulated C64, D64 packing, 6502 decrunchers in Kick Assembler
                 source; see its README). Like Sindri a copy of its own project (C:\Users\mikae\brokkr, public at
                 github.com/MikaelEriksson072/Brokkr): src/, test/ and README.md are kept the same
apps/desktop     Electron app
  electron/main  window, IPC allowlist (zod), path policy, toolchain runner, settings, file watcher
  electron/preload  contextBridge -> window.kr
  shared/ipc.ts  the typed IPC contract (spec 13.4)
  src/           React 18 renderer: components, Zustand + Immer stores, analysis and unpacker Web Workers (Comlink), Monaco
  test/          Vitest: main-process logic, undo/redo
  e2e/           Playwright for Electron: UI flows in the built (or packaged) app
  electron-builder.yml  Windows packaging (NSIS installer + portable exe)
docs/spec.md     technical specification
fixtures/prg     test programs (raster-demo.prg, and the loader, packed and Spindle demos)
fixtures/d64     disk images (mimir-demo.d64, spindle-demo.d64, a Spindle 3 disk, bitfire-demo.d64, a Bitfire one,
                 krill-demo.d64, one for Krill's loader, dloc-demo.d64, one for DLoC's loader, petscii-anim.d64, a Spindle
                 disk whose job 2 plays a PETSCII animation, and others)
fixtures/tap     mimir-demo.tap: a boot file whose own loader reads the raster demo in TapeTool's TinyHeader format, and
                 TapeTool files in blocks (written by packages/core/test/helpers/tapetool-tape.ts)
fixtures/crt     mimir-demo.crt, a Magic Desk cartridge of 2 banks made from source (packages/core/test/crt.test.ts)
```

## Architecture notes

- **One line model, two views.** `render()` produces `Line[]`; the listing renders the tokens interactively and the
  `.asm` files are the same lines as text.
- **Worker.** The renderer posts the project to `analysis.worker.ts` (debounced 30 ms). `analyze()` re-runs only when
  files, overrides, entries, bank zones, relocated blocks or settings change; renames and comments only re-render.
- **Relocated blocks.** `Project.relocs` (`{ start, end, to }`, spec 8.1b) are bytes the program copies elsewhere to run
  there. `placeRelocs()` (`analyze/memory.ts`) puts a copy of them at `to`, owned during the analysis by
  `files.length + k` (so no instruction or block runs from it into other bytes) and by their file in the result
  (`fileOwners`); where they are loaded `applyOverrides` makes them one `reloc` block (`T.RELOC`), which tracing does
  not enter. One is placed once its bytes are one piece of a file or of another one's copy (relocated again, in
  rounds) and nothing is loaded where it runs; otherwise the log says why. `render()` writes the blocks of a copy where
  it is loaded, inside `.pseudopc to { … }` (no `.pc` there; music without its `.pc`); Kick Assembler cannot nest
  `.pseudopc`, so one relocated from inside another pauses that one (`}`, its label a `.label`, then `.pseudopc` where
  the other goes on). Lines inside come in load order (`lpos`) for the notes, and `Line.reloc` marks the
  `.pseudopc`/`}` lines for folding. The subset assembler knows `.pseudopc`. `relocs.ts` has what the UI and the CLI
  share: `relocAt`/`loadAddress` (the offset column, patches: `Patch.at` is where a patch's bytes are in the file),
  `relocProblem` (the dialog's checks), `codeWhereLoaded`, and `addReloc`/`moveReloc`/`removeReloc`, which move the
  user's work on the bytes with them (`moveKeys`: names, comments, notes, bookmarks, overrides and bank zones cut at the
  edges, entries, the start, excluded and binary blocks, patches, blocks relocated from there). `findCopies()`
  (`analyze/copies.ts`) finds `lda src,x / sta dst,x` loops whose index start and end are known and a jump or call into
  where nothing is loaded, with a routine where it goes in (not text, not NOPs), without code the program enters where
  it is loaded; of copies to one place the one the jump follows. On 284 programs from the CSDB intro collection
  (unpacked with Sindri first) it suggests 101 in 98 of them, and every one, relocated, assembles byte for byte. A run of Sindri whose
  only layers move code to relocated or suggested blocks is no packing notice (`onlyRelocates`, `src/lib/packing.ts`).
  The app: R or right-click → *Program* → *Relocate…* (`components/Relocate.tsx`), the hint's *Relocate…* button in Problems, the
  bottom panel's *Relocated* tab (`RelocPanel` in `components/BottomPanel.tsx`: the relocated blocks, those not placed
  with why, and the copy loops found, each with its buttons), the inspector's notice, a stripe beside the gutter of
  lines where a block runs.
- **View offsets** (spec 10.4). `Project.viewOffsets` (`{ start, end, to }`) are bytes the listing shows at `to`, for
  manual analysis; nothing else sees them, so they are not in `aKey` and an edit only re-renders. `render()` with
  `RenderOptions.viewOffsets` (the app's listing render) renders twice when one is usable (`usableViewOffsets`): the
  files, `fileLines`, problems and everything verify and the export use come from the plain render, the listing's
  `lines` and `labels` from `renderWith(…, offs)`, and `RenderResult.viewOffsets` says which offsets those show. There
  the analysis's labels in the bytes are renamed by the address shown (`shownLabelName`), references into the area
  shown get labels on the bytes they reach (from `A.xrefs`, not from code loaded in that area, which keeps its own),
  `addrTokens` sends targets in the area shown to them (`shownTokens`, `label+n` inside the bytes) and writes targets
  where the bytes are loaded as the address, a branch inside the bytes goes where they are shown, `.pc`, `.label`
  lines and headers have the address shown, and marks (the loader marks' maps) say where they start and end. The
  listing's lines keep the loaded address in `a`, so selection, marks, names and comments work as everywhere; the
  address column, the status bar, Go to, the inspector and the cross-references map through `shownAddress` /
  `shownTarget` / `refsShown` (`packages/core/src/viewoffsets.ts`). The app: O or right-click → *Program* (dialog
  `components/ViewOffset.tsx`, which shows `viewOffsetFit`), the inspector's *Show at…* and notice, the Explorer's
  *View offsets* section. A cartridge's banks split them like relocated blocks (`splitProject`, `mergeRenders`).
- **Routines known from other projects** (spec 10.5). `packages/core/src/routines.ts`: `routineAt` (a routine's
  extent and fingerprint: its bytes with the absolute operands into $0400-$cfff and the immediates the analysis read
  as address halves masked), `learnable` (`ROUTINE_MIN`), `learnRoutine` / `learnProject` (the library with a name in
  it), `knownRoutines` (the program's routine starts looked up by their opcodes, then compared where the fingerprint
  is not masked) and `routineSuggestions`. The library is the app's, not the project's (`store/routines.ts`,
  localStorage `kr.routineLibrary`, like the scripts' library), so the analysis and `aKey` do not see it: `App.tsx`
  learns in `rename` (`learnName`, when `ui.learnRoutines` is on) and works the suggestions out from `A` and the
  library (`knownHere`, `suggested`), for the overview's *Known routines* card, the palette (`name-known`,
  `learn-project`) and the listing's context menu. Thresholds were set from a run over 428 unpacked programs (spec
  10.5, *Mätt*); judge a change to the masking or the thresholds the same way, by how many fingerprints recur and
  what the most common short ones are.
- **Build & Run with a program start.** When the program start is set by hand (Explorer → Program start), VICE loads
  the PRG without RUN and types `sys <start>` (`-autoload … -keybuf "sys2150\n"`); without it (or after *Clear*) the PRG is autostarted as
  before. A PRG that overwrites BASIC's work area ($0002-$03ff, a memory dump say) leaves no BASIC to type into (nor
  to RUN it), so VICE stops at READY (`-initbreak ready`) and runs `out/<name>.start.mon` instead: the labels, then
  `bank ram`, `l "<prg>" 0`, `bank cpu` and `g <start>` in the monitor. The PRG goes straight into RAM, under the I/O
  area and the ROMs too, as `-autoload` puts it: a program Sindri saved can hold its data at `$d000-$dfff`, which a
  load through the CPU's view wrote into the VIC, SID and CIAs (Cybernoid II +17HDF crashed). With a disk in drive 8,
  `> C:00ba 08` first makes 8 the last device used, as loading from the disk leaves it. Without a program start such a
  PRG gets a warning to set one.
  `packages/core/test/vice.integration.test.ts` checks all of this in the real x64sc when it is installed
  (headless, with its own config file, so nothing is written to your `vice.ini`).
- **Patches.** `P` (or right-click) on selected lines opens the patch dialog (`components/Patch.tsx`) with their code.
  `assemblePatch` in `packages/core/src/patch.ts` assembles it at the range's start with the built-in Kick-subset
  assembler, with the program's labels and zero-page variables and the hardware include at hand (names the code
  defines win), a label before each line telling where the line goes: the editor's address and bytes column.
  `planPatch` checks the length, the file and the other patches. `withPatch` writes it over the file's bytes and keeps
  the bytes it wrote over, so `withoutPatch`, `switchPatch` (off and on) and an edit put them back; `Project.patches`
  keeps them (base64 in `.mimir`, `off` for one switched off). The render marks each one that is on with
  `==== patch` lines; the export writes each patch's source to `patches/<name>.asm` (`patchSource`: the names it uses
  as `.label` lines, `.pc`, the code and the NOP fill, or its bytes as `.byte` lines when a name is gone), which
  assembles on its own, and the unpatched files to `original/`. See spec 10.2.
- **Disk images.** *File → Mount disk images (D64, G64)…* (or drop a `.d64` or a `.g64`) lists the disk's directory in the Explorer, right under Files, the way the 1541 lists it. Several picked or dropped together are mounted in the order they go in, with buttons to put a specific one or the next into drive 8, in the Explorer and over the C64's screen while the whole C64 is debugged (Alt+N the next); tapes likewise (spec 13.5r).
  Click a PRG to open it, or + to add it to the project. `packages/core/src/c64/d64.ts` reads 35/40/42-track images,
  with or without error bytes, and follows each file's sector chain. While a disk is mounted, Build & Run puts a copy
  of it in VICE's drive 8 (`-8`), so programs that load more parts from disk find them, and types the disk command
  `I` before `run` (or `sys`): the drive reads the disk first, as loading from it would have made it, which fast
  loaders such as Sparkle need. It is typed without a string (`DRIVE_INIT` in `packages/core/src/node/toolchain.ts`:
  the KERNAL's CHKOUT/CHROUT/CLRCHN send it), because BASIC copies a string typed at READY into string space, and a
  program loaded up to `$a000` or beyond leaves none: `open15,8,15,"i"` stopped there with ?OUT OF MEMORY. See spec 13.5.
- **Tape images.** *File → Insert tape images (TAP, T64)…* (or drop a `.tap` or `.t64`) puts a tape in the datasette, beside the disk:
  the Explorer's *Tape* section lists its files (`packages/core/src/c64/tap.ts`: KERNAL, Turbo Tape 64, Freeload, US
  Gold's, Mega-Save, Melbourne House's (Double Dragon), Burner, Novaload's files and the pages its boot loader reads, Ocean's blocks, Cyberload's four stages, Firebird's first
  stage and second loader, TapeTool; and where this side is blank, files of the tape's other side read backwards,
  `backwardsFiles`, marked ◂) and the *Tape* tab everything on it. A file opens with the tape in Sindri's datasette (the
  renderer's `tapeOf` map, as `diskOf` for disks); a KERNAL boot file with code in its header opens with the header as
  a second file, which Sindri does not run. Build & Run writes the built boot file back on the tape when the project's first file came from it,
  else puts a copy in VICE's datasette. A T64 (`packages/core/src/c64/t64.ts`, `readTape` reads it when its header is
  one) is its directory's files: Sindri's datasette sends no pulses for it and only LOAD reads it, and Build & Run
  writes the built files back into it (`writeT64`); VICE gets `-trapdevice1`, as it reads a T64 only through its tape
  traps. See spec 13.5e-g and 13.5j.
- **VICE snapshots.** *Open PRG…* and drag and drop also take `.vsf` files. `openC64File()`
  (`packages/core/src/c64/vsf.ts`) reads the snapshot's C64MEM and MAINCPU modules and opens its RAM from `$0200` as
  `<name>.prg`, or from `$0002` (zero page and stack included) with Settings → Analysis → *VICE snapshots: include
  the zero page and the stack*. The PC and the IRQ/NMI handlers its vectors point to in RAM become entry points. A BASIC line at
  `$0801` gives the program start for the analysis. The snapshot is kept with the project, and Build & Run restarts it as
  it was taken: `patchSnapshot()` puts the built program in its RAM and VICE loads it with `-autostart <name>.vsf`, so the
  CPU, `$01`, VIC, SID, CIAs, colour RAM and drives are as they were and the program goes on from the PC. Checked
  against an x64sc 3.10 snapshot in `fixtures/vsf`; see spec 13.7.
  The VIC-II module is read too (`Snapshot.vic`: registers, colour RAM, raster; x64sc's layout and x64's).
  `c64/vicscreen.ts` works out what the VIC was showing (`vicState`: mode, bank, screen, charset or bitmap, sprites) and
  draws it as VICE does (`vicScreen`, 384 x 272); the overview's *Snapshot screen* card shows it
  (`components/SnapshotScreen.tsx`), and the analysis takes the screen, charset or bitmap and sprites as VIC evidence
  (`analyze/vic.ts`). `vicscreen.test.ts` compares the drawing with VICE's own screenshots (`fixtures/vsf/vic-*.bmp`).
- **Cartridges.** *Open PRG…*, drag and drop and the CLI also take `.crt` files (known by their header). `parseCrt()`
  (`packages/core/src/c64/crt.ts`) reads VICE's format; the chips of the boot bank open as `bank00_8000.prg` and so on,
  at the addresses the CPU sees them at (an EasyFlash's boot ROMH at `$e000`), each with its CHIP packet
  (`LoadedFile.chip`), and the image is kept in `Project.cart`. EXROM/GAME give the memory map (`CartMode` in
  `c64/memconfig.ts`: 8K, 16K, Ultimax), so the cartridge's ROM counts as the program's bytes, not BASIC or the KERNAL;
  `analyze/cartridge.ts` makes the CBM80 vectors (or Ultimax's CPU vectors) a word block and traces from them. The
  Explorer's *Cartridge* section lists the banks: a click opens one (Ctrl+Z goes back), + adds the chips that fit. The
  export writes `<name>.crt.asm`, which rebuilds the whole image with `.file`/`.import binary` from the chips' PRGs and
  `banks/*.bin`; F7 checks the rebuilt image byte for byte (`builtCartridge`, `compareCrt`), KickAss.jar assembles the
  `.crt.asm` too, and Build & Run starts it with `-cartcrt`. Checked against 309 cartridges of the reference archive;
  see spec 13.9.
- **Offset column.** As in SourceGen, the listing shows left of the address where each byte is in the file it was
  opened from (`+000050`): a PRG's after its load address, a cartridge chip's in its CHIP packet of the `.crt`, a
  snapshot's RAM in its C64MEM module (`fileOffsetBases`, `packages/core/src/offsets.ts`). *Offset* in the listing
  toolbar turns it off and on (`useUi.offsets`, kept with the other choices; on by default).
- **Every bank in one source.** *All banks in one .asm* in the Explorer's Cartridge section (`Settings.cartOneSource`)
  makes the cartridge one Kick Assembler source, `<name>.crt.asm` (`oneSource` in `spaces.ts`, spec 13.9c), from the
  render per chip: a segment per chip, a namespace per bank (the same names in several banks), what every chip's head
  defined once at the top (the render marks head lines, `Line.head`), and the image last with `.segmentout`. The listing
  shows it under one file bar; the built-in verify still checks the chips (`RenderResult.parts`), KickAss.jar assembles
  the one source, and the build scripts build only it.
- **Every bank at once.** The banks share addresses, so each is a 64 KB space of its own (`packages/core/src/spaces.ts`,
  spec 13.9b): an address in space *s* is *s* · `$10000` + the address (a bank address; bank 0's are the plain ones, so
  a project without banks is unchanged). `analyze`, `render` and `verify` (core's public ones) split the project per
  space, run the engine on each and merge the results, so the listing shows every bank one after the other and the
  export re-assembles them all. An address a bank lacks resolves to the first bank that has it, as in SourceGen: what
  one bank calls in another is traced there (`ProjectInput.calls`) and named with that bank's label
  (`ProjectInput.foreign`). The worker keeps each space's analysis (`SpaceCache`) and does not send the per-space
  results to the window. The UI works on bank addresses; the 64 KB views (Graphics, Memory, the heatmaps) get the
  cursor's bank through `spaceView`/`spaceRender` (Graphics and Memory pick it with `BankPick`, which moves the cursor
  to the same address in the other bank), and *Go to* takes `3:8000`. Patches are written in bank 0 only.
- **Tabs that follow each other** (spec 14.6b). The listing, Graphics and Memory each report where they were scrolled
  (`ViewAt`: the top and bottom address, and the listing's own scroll position and lines) to `seeAt` in `App.tsx`; the
  tab opened next starts there unless the last `ScrollReq` (a jump) is newer. A tab's own scroll as it opens is not
  reported (`quietly`), so going back to a tab not scrolled meanwhile lands exactly where it was. Graphics and Memory show
  `viewSpace`, the bank the listing was in (the cursor's while it is on screen), which a jump also sets. A file opened
  from a loader's script or the tape (`addFiles(…, { gfx: true })`) sets `gfxGo`: `MemoryGfx` gets its start as `goTo`
  and puts it in the top row at once or as it opens, ahead of `start`, then reports the view, which clears `gfxGo`.
  The address the tab puts at the top itself (`pin`) stays `topAt` while its row is at the top, so another view has
  that address in its top row rather than the start of the row it was in.
- **The Explorer after a load** (spec 14.1). `addFiles` calls `afterLoad` with the ids of the files loaded: it folds
  *Files* up (`sideOpen`) and keeps them in `loaded`. An effect waits for the analysis of that project
  (`rProject === project`) and opens *Loaders* when a loader has a part in them (any loader when they make a new
  project) and *Program start* when `A.entry` is known: the start set, a BASIC SYS or a cartridge's vectors, not the
  first file's load address taken for want of one. A cartridge always shows the Explorer with *Cartridge*
  (`showSection('cart')`). The e2e tests read the Files section with `expectFiles` (`e2e/helpers.ts`), which opens it
  again until the names are there. `takeUnpacked` calls `afterLoad` too, with `unpacked` so the result is not unpacked
  again.
- **Unpack on open** (spec 8.11b). With `autoUnpack` (the UI store, Settings → General) `afterLoad` puts the ids in
  `toUnpack`; an effect takes them one at a time once the analysis is of the project (`rProject === project`) and
  Sindri's run is in `runs`, and calls `unpackFile(i, true)` when `packing[i]` says *packed* and the run saved a
  program (an external unpacker: the verdict alone). `unpacking` keeps a second one from starting meanwhile.
- **Messages and the status bar** (spec 14.1). `toast` also appends to `messages` (the last 200), which the Messages
  bottom tab (`MessagesPanel`) lists; an `err` toast has no timeout and a dismiss button, the only part of `.toasts`
  that takes clicks. `StatusBar` gets `actions` (files, Go to, log, messages, Verify, Settings) and renders those items
  as `.sb-btn` buttons with the old text, so the e2e tests' status bar texts still match.
- **Disk and tape lists** (spec 13.5). `listKeys` in `Sidebar.tsx` moves the focus between the rows that open and stops
  the event, so the window's key handler does not move the listing's cursor too. `diskOpen` / `tapeOpen` (the
  `diskFileOf` / `tapeOf` entries of the project's files) mark the rows; `lastFrom` remembers the file opened last
  from either, and `openNextFrom` (Alt+↓ / Alt+↑, commands `medium-next` / `medium-prev`) steps from it. As on a C64
  (`ui.diskLook`), both are drawn by `C64Screen.tsx` from rows of core's screen editor (`ScreenEditor` in
  `c64/dirlist.ts`): the disk's `directoryScreen` (DiskScreen.tsx) and the tape's `tapeScreen` (`c64/tapelist.ts`,
  in `TapeSection`); `screenItems` makes a file's consecutive rows one item. To check either against VICE, run x64sc
  with `-remotemonitor` and a `-keybuf` (`load"$",8\nlist\n`, or `load"zzz"\n` and `tapectrl 1` from the monitor for a
  tape), `bsave` `$0400-$07e7` and `$d800-$dbe7`, and always `quit`. On a tape VICE's search now and then misses a
  block after a FOUND, a different one each run (also with the monitor entered only every 20 s): run a tape a few times
  and take each row from a run that read it.
- **All banks in Graphics and Memory** (spec 13.9b). With *All banks in one .asm* (`settings.cartOneSource`) and more
  than one bank, the two tabs get the merged `AnalysisResult` at bank addresses instead of `spaceView`'s 64 KB:
  `MemoryDump` puts a line over each bank (`spaces`), `MemoryGfx` lays out only the banks' loaded memory
  (`gfxLayout(…, parts)`, rows found with a binary search) and draws a band of rows on a canvas the size of the window.
  `fmt` writes `1:$8000`, `resolve` takes typed addresses into a bank. The bank list's *All banks* sets the same setting.
- **Music.** `detectMusic()` (`packages/core/src/analyze/music.ts`) finds a player by its jump table (`JMP init`, then
  `JMP play`, up to four JMPs, or the play code right after them; or an init that does nothing, an `rts` at the start of
  a page with play right after, when that plays) and decodes the code its entries reach where the trace did not get to
  it. A snapshot taken after init ran, a play called from an interrupt the trace missed and a player
  nothing traced reaches are found too. Play is the entry the IRQ calls (traced, or the vectors in a snapshot), else one
  the program or untraced code calls. The note frequency table every tracker player has counts. The program's start-up
  table, a routine that calls init and play, and a JMP pair in other code are not taken for players. On 57 real
  releases with a `.sid` next to them it finds 54 right (30 before). See spec 8.6.
- **Raster IRQs.** The bottom panel's *Raster IRQs* tab lists every IRQ handler with the raster line it runs at:
  `$d012` and `$d011` (bit 7 is bit 8 of the line, followed through `and #$7f` / `ora #$80`) where its vector is set,
  who sets it (the main code, the handler before it in a raster chain, or the handler itself) and where. A row goes to
  the handler. `rasterIrqs()` in `packages/core/src/analyze/raster.ts`; see spec 8.11d.
- **Loaders.** `findLoaders()` (`packages/core/src/analyze/loaders.ts`) names the loader a program uses: Spindle (2 and
  3), Krill's loader, Bitfire, Sparkle, the Covert Bitops loader and DLoC's loader by their own receive loops and install commands (the
  byte patterns come from their sources), the Action Replay's fastload, Warp*25, tape backups and turbo tape, Novaload,
  the big tape publishers' loaders (Freeload, US Gold's, Mega-Save, Melbourne House's, Cyberload, Interceptor Micros', Mastertronic's, Burner, Ocean's, Firebird's,
  Novaload's IRQ version, learned from the code Sindri ran from their tapes), the Super Snapshot's turbo and copiers
  and the split freeze loader by their code (the patterns come from the
  cartridges' ROMs and what they ran and saved in VICE; a `span` sign marks code the ROM keeps for the drive or the stack
  page, a `weak` one counts only with the loader's own code, `claims` makes another make's code a loader's own when its
  own is there, and a `kernal` loader takes no drive code), any other disk loader by its 1541 drive code, `M-W`/`M-E`/`M-R`
  commands (alone only when one puts code into the drive or starts it), KERNAL serial calls and `$dd00` receive loop, a
  tape turbo by CIA1's FLAG line and a timer, and the KERNAL's LOAD. Explorer →
  Loaders lists them with their parts; the listing and the exported source mark where each part starts and ends
  (`// ==== Bitfire (Bitbreaker/Oxyron): … ====`). A packed program's loader shows once it is unpacked. See spec 8.11c.
- **Packed programs.** `detectPacking()` (`packages/core/src/packing.ts`) reports a decruncher in front of compressed
  data. The signs are 1 KB windows with at least 7.2 bits/byte, almost no code that can be traced, and packer names in
  the bytes. The app shows a notice above the listing, a *packed* badge in the Explorer and a Problems entry, and
  `analyse` prints a `[pack]` line. Sindri, the built-in unpacker (`packages/sindri`, run through `unpackPrg()` in
  `packages/core/src/sindri.ts`) runs every file opened, in a Web Worker of its own (`src/workers/unpack.worker.ts`),
  with the C64 ROMs of the VICE in the settings (`findC64Roms()`, read by the main process, `toolchain:roms`) or its
  stand-ins. A file it peels a layer off is packed even when the signs missed it, and the notice lists the layers with
  the packers their fingerprints name (`unpackSummary()`). **Unpack** opens the program it saved, with its start, and
  the *Layer report* (`unpackLog()`, as Sindri's own command line prints it); `mimir unpack` does the same on
  the command line. A run with one layer that settled or went back to READY without a BRK the KERNAL took
  (`notPacked()` in Sindri, `UnpackResult.brk`) is a program that is not packed: Unpack says so as a plain notice, and
  the report ends with `not packed: …` instead of `nothing was unpacked`, which is kept for runs that prove nothing (a
  limit, a load, a reset, a crash). A file opened from a mounted D64 is unpacked with that disk in an emulated 1541 (the main process
  reads VICE's DOS ROM with the C64 ROMs): the drive runs behind the C64 and catches up at every access to the serial
  port, so the program's own fast loader goes on loading its next parts, and the report has a `Drive:` line. A VICE
  snapshot is not loaded and started: Sindri goes on from its machine (`vsfMachine()` in `packages/sindri/src/vsf.ts`
  reads its RAM, colour RAM, CPU, VIC-II and CIAs; `UnpackOptions.resume`; `unpackPrg(…, vsf)`), so a game stopped in
  its trainer menu unpacks on to the game; the notice needs a decruncher or decoder that read packed data
  (`packedData()`) and says where it was, and the report has a `Snapshot:` line. An external unpacker set in Settings → Toolchain (unp64) runs instead: **Unpack with unp64** runs it
  on a copy of the PRG with `{in}`/`{out}` in its arguments, picks up the file it wrote with its start address
  (`name.prg.xxxx`, or "return to mem: $xxxx"), and `unp64 file -i` names the packer of every file opened. See spec 8.11b.
- **Terminal.** The title bar's Terminal button opens PowerShell (through `cmd /c start`, so it gets a console of its
  own) in the last export folder, else the project's folder, else the folder last picked in a dialog. VICE is on PATH
  there and `kickass <file.asm>` runs KickAss.jar with the configured Java (`packages/core/src/node/terminal.ts`, spec 13.6).
- **Memory configuration.** `analyze/banks.ts` follows `$01` and the VIC bank (`$dd00`, the `$dd02` trick) along the
  traced code, through subroutines and into interrupt handlers, and the user can set them for a range (right-click →
  *Memory banking*: *Memory configuration ($01)* / *VIC bank*). Operands in `$a000-$bfff` and `$d000-$ffff` are named by what the instruction
  reaches: `sta VIC_BORDER_COLOR` with I/O banked in, `sta $d020` with RAM there, `jsr $ffd2` with the KERNAL out. Such
  an access to I/O or ROM makes no label in the program's bytes below either, so a block over `$d000-$dfff` in a memory
  dump is not split by `charset_d020:` lines (or `.label` lines when it is a binary file). Names never change bytes. Details in `docs/spec.md` 8.7b; the setting `bankTracking` turns it off.
- **Zero-page variables.** Their `.label name = $xx` lines in the file head can be renamed (`N`) and commented like a
  block: `;` at the end of the line, `/` or `*` above it, or the inspector's *Zero-page variable* section after a click on
  the line. The comments are kept at the variable's address and written only on its `.label` line (spec 10).
- **Renaming from a line.** `N` renames the line's own label (or gives the line one), `Shift+N` the label or zero-page
  variable its operand names, so `lda l_3000,y` renames `l_3000` without going there: `operandName` in
  `src/lib/rename.ts` reads it from the operand's tokens (a `lbl` token whose text is the name at its `to`; in a data line
  the clicked byte's, or the one at the cursor). The editor opens under the line (`Editing.line`) and commits through the
  same `rename()` as at the label. The context menu has an item for each, named after what it renames (`renameText`:
  *Rename smc_0450…*, *Rename l_3000…*, *Rename zero-page variable ptr_fb…*, *Add label at $0453…*), spec 10.
- **Bookmarks.** `Project.bookmarks` holds a title and a note per address. They are saved in the project file and never
  reach the source (`render()` does not read them). `B` adds or edits the one on the cursor line in an editor at the top of the Bookmarks view, beside the code, and the line gets a
  mark in the left margin. The Bookmarks view (`Ctrl+B`) lists them by address: a click shows the note, a double-click
  goes there, and `F2` / `Shift+F2` step through them (`src/components/Bookmarks.tsx`, spec 10). A bookmark can be on
  an area: `end` (exclusive) is where it ends, set as *End address* in the editor, and `B` on a selection of more
  than one line makes a new one on the selection. The listing draws a stripe in its colour down the left margin from
  its mark to the area's last line (`.bm-area`), a jump goes to its first line and shows as much of the area as fits,
  and `moveKeys` (relocation) and `splitProject` (a cartridge's banks) move the end along with the address. The export writes
  `NOTES.html` (`packages/core/src/notes-doc.ts`, spec 11.4). It is a self-contained page with the bookmarks and the
  comments, each with the code around it. Line numbers and syntax colours come from the exported `.asm` files.
  Settings → Kick Assembler output → *Bookmarks and comments in the export* writes `NOTES.txt` (plain text) instead,
  or no document.
- **Packing with Brokkr or Exomizer.** The Pack view packs the PRG that Build & Run builds, whole or the blocks you tick
  (or add from the listing's selection or right-click menu), as a self-extracting program (`sfx`: start by the BASIC
  line's SYS, RUN or a jump; effect, `$01` and interrupts after decrunching) or as crunched data for a decruncher in the
  program (`mem`). Brokkr, the built-in cruncher, packs by default, in Exomizer 3's format or (*Format*) its own,
  smaller and slower to decrunch, or its fast one, larger and faster to decrunch: the main process runs it in a worker thread
  (`electron/main/brokkr-worker.ts`, built as `out/main/brokkr-worker.js`), which for effort *Max* starts more threads
  running the same file. Its sfx files are checked in Brokkr's emulated C64, its mem files by running each through the
  decruncher it writes next to them (`decruncherFile`, `checkDecruncher` in `packages/brokkr/src/decrunch-file.ts`), or
  without it by decrunching the stream again (`packages/core/src/brokkr.ts`; `brokkrPlan` says which files a pack writes,
  one or, with `split`, one for each range or PRG, and `brokkrCommands` the standalone Brokkr's commands for them). With Exomizer the main process runs Exomizer in a folder of its own and checks an sfx
  with Exomizer's `desfx`. The view shows the exact command (`file.prg,$addr,offset,length` for a range); for Brokkr it is
  the standalone Brokkr's, which makes the same file from the inputs in the pack folder. The result can be run in VICE or
  saved (`packages/core/src/pack.ts`, `src/components/Pack.tsx`, spec 13.8). The view shows only the settings that take
  effect, in cards: *What to pack*; *Packed file* (kind, Brokkr's *Format* and *Effort* or Exomizer's *Crunch faster* and
  *More options*, *File name*); *Self-extracting* (*Start*, *Jump to*, *$01 after* and *Interrupts after* side by side, the
  border flash, not in the fast format; no `$01` with RUN) or *Crunched data* (*Load address*, and for Exomizer's format
  *Crunch forward* and *No literal sequences*; for Brokkr *A file for each block* and *Write the decruncher too*);
  *Decruncher's memory* (Brokkr: where a self-extracting file's decruncher works, or where the one written goes);
  *Command*. `packOptions` says what is shown; `packEffective` puts the
  hidden settings at their defaults before the command is written, the file packed and the result's key made, so a
  hidden setting never changes the packed file. While it packs, the button says *Packing…* with a spinner, a card with
  the steps and the time since Pack was pressed takes the result's place (scrolled into view, as the button sits low),
  and the activity bar's Pack button spins; the new result is scrolled into view when it comes. There is no folder
  to choose: the Pack view's packed file goes in the project's `packed` folder (`projectPack` in `src/lib/pack.ts`
  leaves out a `PackPrefs.dir` an older project kept), *Pack a file*'s (opened by Smart attach) next to what it
  packs (QuickPack sends that folder, picked in a dialog this session, as `PackPrefs.dir`; `keepPacked` in
  `electron/main/toolchain.ts` writes the file there too), and *Save as…* on the result saves it elsewhere.
- **Build scripts.** In the source view `build.bat` and `build.sh` can be edited; everything else is read-only (it is
  rendered from the listing). The edit is kept in the project (`Project.scripts`, undoable) and the export writes it
  (`projectScripts`). *Restore generated* goes back to the script made from the toolchain settings.
- **Build templates** (spec 11.4b, `packages/core/src/build-template.ts`). `build.bat`/`build.sh` with placeholders
  (`{source}` repeats its line per source, `{name}`, `{out}`, `{start}`, `{entry}`, the tools and their arguments); the
  generated scripts are the original template filled in (`originalTemplate` → `renderTemplate`). The app's library is
  `localStorage` `kr.buildTemplates` (`store/buildTemplates.ts`); a project keeps a copy (`Project.buildTemplate`), which
  `templateScripts` fills in before the user's edits. Mimir's own *Pack with Exomizer* is made from the same lines and
  follows the assembler. The editor is `components/BuildTemplates.tsx` (Monaco, placeholders marked); the source view's
  *Build template* select and *Templates…* open it. `build-template.test.ts` runs the exported Pack with Exomizer
  `build.bat` with KickAss.jar and Exomizer and the packed file in headless VICE when they are found.
- **VICE quicksave.** Alt+F11 in VICE (Snapshot → Quicksave snapshot) writes `C64SC.vsf` in VICE's settings folder
  (`%APPDATA%\vice`). The app watches it and opens each new one as a snapshot, undoably (Ctrl+Z goes back); `F9` or the
  Explorer's *VICE quicksave* section opens the newest, and *Open new quicksaves automatically* there turns the watching off (`electron/main/quicksave.ts`, spec 13.7b).
  The newest 5 are kept in the app's own folder (`QuicksaveHistory`), with names; a star makes one a favourite, which
  newer ones never push out.
- **Showcase demo.** *Demo* in the Explorer opens `showcaseProject()` (`packages/core/src/showcase.ts`), a C64 intro built from
  source. It has a multicolor bitmap logo in VIC bank 1 above a text screen in bank 0, raster bars, eight sprites, a scroller
  and three-voice music, with one block of every type the analysis finds. Its 15 bookmarks are a guided tour (F2), and it has
  names for the main routines and a few comments. The first start still shows the raster demo the tests use (spec 14.7).
- **Memory tab.** The loaded memory as the VICE monitor prints it, every mode laid out as `m` (hex, then text): `m` and `i`
  with the text as PETSCII, `ii` as screen codes (inverse ones inverted), in either character set, 8, 16, 32, 40 or 64
  bytes a row in every mode. Its field takes VICE's commands (`m 0801 08ff`,
  `ii 0400`); the cursor and selection are the listing's, and *Copy* writes the rows as VICE does. *Find* searches text
  (as PETSCII and as screen codes, in any case) or bytes (`a9 00 8d`, `??` for any byte) with `findInMemory()`, colours
  every hit and steps through them (Enter, Shift+Enter, F3). Checked against x64sc's own output
  (`packages/core/src/c64/monitor.ts`, spec 14.6).
- **Graphics tab.** It draws all 64 KB as characters (40 a row by default, 16, 32, 64 or any count up to 128 typed in),
  sprites, 8 KB bitmaps or 1 KB screens (hires or multicolor, C64 colours, zoom, byte offset), whatever the blocks say, to find graphics by eye as in ICU64. Screens are drawn with
  VICE's character ROM (read from the VICE in the settings, never shipped), the built-in letters or a charset in memory,
  and *Go* moves the grid so a screen starts there. *Font per row* draws a picture whose character rows each have their
  own font, 2 KB after the one above (passing over memory where no font can be: `$0000`, the character ROM the VIC sees
  at `$1000-$1fff` and `$9000-$9fff`, I/O at `$d000-$dfff`), and the same 40 screen codes (the first row of the screen). A click, `Shift`+click or a drag selects cells. The selection is the
  listing's, and *Mark as Charset / Sprite data / Bitmap / Screen matrix* sets the block. *Save…*
  saves it as raw bytes, with a load address (.prg/.64c), as a Koala or Art Studio picture, as a PNG image or as Kick
  Assembler `.byte` source shaped like the graphics (`packages/core/src/c64/gfxfiles.ts`). Bitmaps can be
  drawn in colours taken from memory (*Colours in memory* in the view's box: the screen matrix and the table that goes
  to colour RAM, `$d800`), which *Find* looks for (`findBitmapColors` in `packages/core/src/c64/picture-colors.ts`). The
  geometry and drawing are in `src/lib/gfxview.ts`; see spec 14.5.
- **Cycle counting.** *Cycles* in the listing toolbar shows each instruction's 6510 cycles: `4`, `4+` (one more across a
  page) and, for branches, a `2/3` button that marks the branch as taken. `cyclePath()`
  (`packages/core/src/cpu/cycles.ts`) counts the selection, or the code block at the cursor, along one path. Taken
  forward branches skip their lines, and a loop shows what one more pass costs. The inspector's Cycles section and the
  status bar show the total. See spec 10.1.
- **Moving a byte to the next block.** A line at a block's edge, dragged by its address or bytes into the block above or below, gives
  that block its byte (the whole instruction in code, both bytes of a `.word`); a drag in the source text still selects.
  `moveBytes()` (`packages/core/src/edit.ts`) writes the overrides: the neighbour grows and keeps its type and settings, and the block
  the byte leaves keeps its type. Right-click → *Block* → *Move $xxxx into the previous/next block* does the same.
- **Number formats.** The inspector's *Format* (Hex, Dec, Bin, and for words Addr: labels, the default) and *Bytes per
  row* / *Words per row* set how a data, table or word block writes its numbers (`.byte %00000110`, `.word 3590, 259`).
  `formatOverride()` (`packages/core/src/edit.ts`) writes the override, from the project's last override over the block
  so that quick changes in a row add up; the renderer writes words several a row, broken at labels and notes.
- **Undo/redo** stores Immer patches per edit (`src/store/history.ts`).
- **Security.** `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, no remote code (Monaco and fonts are
  bundled). Every IPC request is checked for a trusted sender and validated with zod. File access is limited to folders
  picked in a dialog this session and to build folders the main process creates. Java and VICE come from the main
  process' settings and are started with argument arrays.
- **Verification.** Verify (F7) re-assembles with the built-in Kick-subset assembler and, when KickAss.jar is configured,
  with the real Kick Assembler in a temporary folder, comparing every byte with the original. Build & Run (F5) then starts
  x64sc with the PRG and the `-vicesymbols` label file.

## Kick Assembler compatibility (checked against KickAss 5.25)

- Forced addressing: `.abs` works on plain, `,x` and `,y` operands; `.zp` works on plain, `,x`, `,y` and `(zp,x)`.
  `.zp` on `(zp),y` is **rejected** by KickAss, so the generator writes no suffix there (none is needed).
- Upper-case mnemonics are **rejected** (`Pseudo command 'SEI' not defined`), so mnemonics are always lower case;
  the old "Mnemonics: UPPER CASE" setting is ignored.
- All undocumented mnemonics the generator emits (`slo rla sre rra sax lax dcp isc alr arr axs anc`) assemble to the
  expected opcodes. Ambiguous or unstable ones (NOP variants, `$2b`, `$eb`, XAA, AHX, TAS, SHX, SHY, LAS, LAX #imm)
  are emitted as `.byte` with the mnemonic in a comment.

## Behaviour changes from the prototype engine

The core is a line-by-line port of the original prototype, whose engine is kept as `packages/core/test/reference/core.prototype.cjs`;
`packages/core/test/differential.test.ts` proves it
produces identical analysis, listing, files and verification, except for these deliberate fixes (each is applied to
the reference as a patch in `test/helpers/reference.ts`):

1. No `.zp` on `(zp),y` operands (KickAss rejects it).
2. Mnemonics always lower case (KickAss rejects upper case).
3. A 1-byte Word table no longer writes its label twice.
4. Word tables keep offsets in `label+n` (they were widened to `label+$xxxx`, a wrong value).
5. "Mark as code" no longer starts inside an earlier instruction, claims bytes a later override owns, or crosses files.
6. Tracing never lets an instruction cross from one file into the next.
7. One music entry per final Music block, so the `.sid` file always holds the block's bytes.
8. A user music override replaced by a later code override no longer paints over the new instructions.
9. Branches that wrap around `$ffff/$0000` are written as `.byte` (no assembler accepts them as mnemonics).
10. Blocks whose layout would hide a referenced label (inside a word, sprite row or BasicUpstart2 stub) fall back to `.byte` rows.
11. "Mark as Bytes" (D) now works on data the heuristics detect: the marked bytes become their own plain user Data block
    instead of being detected again as a table, text and so on. Detection still runs on the unmarked bytes around them.
12. Only overrides that still win count: one that later overrides cover completely no longer splits the new block, leaks
    its props into it or (for code) stays an entry point and sweep. Marking a range therefore merges the blocks inside it
    into one, and "Clear override" (U) now really returns marked code to automatic analysis.
13. A block comment with a line break (the inspector field is multi-line) is one `//` line per text line; it used to be a
    single `//` line whose second half was read as code. Line breaks in a line comment become spaces.
14. The demo program now runs. Its `sei` came before the KERNAL text output, which ends with `cli`. So the raster IRQ
    fired while `$0314` still pointed at the KERNAL handler, which never acknowledges it, and the C64 hung after
    printing the text. The `sei` now comes after the text output. The raster bars no longer cover the title, and the
    second text line no longer breaks inside "C64". All addresses are unchanged.
15. With "raw addresses" (Settings → Kick Assembler output → *Real addresses*), an access to a hardware register or a
    KERNAL routine keeps its description as a comment (`sta $d020 // Border color`); it used to lose it. The unused
    `include/c64-hardware.asm` is no longer written then.
16. The CPU vectors `$fffa-$ffff` keep their names (`sta IRQ_VECTOR`, or `sta $fffe // Hardware IRQ/BRK vector`) even
    when the program's own bytes cover them, as a memory dump's do; setting the IRQ vector used to come out as
    `sta charset_fffe`, a label of the data there.
17. Renaming a zero-page pointer (`ptr_fb`) renames its high byte too: `sta ptr_fb+1` used to keep the old name, an
    undefined symbol. The app could not rename zero-page variables before, so it never showed.
18. Music detection was rewritten (spec 8.6): it needed both JMPs of the table traced, so most players went unseen (a
    snapshot taken after init ran, play called from an interrupt the trace did not find, play at +6, play code right
    after JMP init). The reference calls the production detector, and `test/music.test.ts` tests it on its own.
19. A graphics window ($d018's charset or screen, a sprite pointer's 64 bytes, a bitmap) only takes the bytes that are
    still data when most of what is loaded there is data, and a piece of it between code shorter than 8 bytes stays
    data. A variable between two routines in the window used to become a 1-byte Charset or Screen matrix block with no
    reason; every piece now gets the window's reason.
20. Memory configuration tracking: a VICE snapshot goes on with the `$01` it holds (from its PC and its live interrupt
    vectors) instead of the `$37` of a fresh start, and an interrupt handler that acknowledges its interrupt (`$d019`,
    `$dc0d`, `$dd0d`) runs with I/O visible. In a snapshot whose loader banks I/O out with `dec $01`, the IRQ's VIC
    stores came out as `sta var_d012 // RAM or I/O` (the differential test runs with bank tracking off). Where `$01`
    still cannot be told, `$d000-$dfff` counts as I/O, so a register keeps its name and gets no RAM label.
21. Code islands (`Settings.codeIslands`, on by default): a data block nothing traced reaches that starts with a
    routine (6+ documented instructions ending in RTS or JMP, no BRK, every branch inside it, not 1541 drive code) is
    traced as code, entry kind `guess`; marking it as data (D) undoes that. The differential test runs with it off.
22. A hardware name with an offset after `<`/`>` (a lo/hi pointer table, an immediate hint) keeps its parentheses:
    `>VIC_IRQ_ENABLE+$c0` is `(>VIC_IRQ_ENABLE)+$c0` to KickAss. 10 of 1060 real programs did not round-trip
    because of it.
23. Deep analysis (`Settings.deepAnalysis`, off by default, spec 8.11e) is new in the production engine: guesses
    traced on trial, branches decided by known flags, `$01` followed through the stack and variables, and rounds that
    do not follow calls into ROM, through operands code writes, or past routines that never return. With it off,
    nothing changes; the differential test runs with it off, and the fuzz test turns it on at random.
24. The VIC bank of a VICE snapshot comes from its CIA2 module ($dd00 and $dd02), as `$01` does from C64MEM. It used
    to be bank 0, so a snapshot showing bank 3 got its `$d018=$30` charset at $0000, over the zero page. A `$d018`
    store also counts in the bank that a `$dd00`/`$dd02` store right after it selects, and no graphics window goes
    over the zero page and the stack ($0000-$01ff). In 47 of 1060 real programs a guessed bitmap at $0000 had made
    the program's own bytes from $0800 a bitmap.
25. Timing code (spec 8.3b) is new in the production engine: a branch whose offset the code sets from a CIA timer or
    the raster enters a delay, which is decoded from its start, marked, and reads nothing the program has (no labels
    such as `data_eaa5`). A constant less the timer (`lda #c / sec / sbc $dc06`, Spindle's jitter correction)
    counts too, the delay then ending where its ways in first meet. 15 delays in 11 real programs (7 in 6 before the
    constant form), all round-tripping.
26. Spindle's effect drivers (spec 8.11f) are new in the production engine: the code Pefchain 3.x builds from each
    line of its script is read back into the line (the part's routines, its condition, what comes next), its drivers
    are entry points, and the Spindle script tab lists them. None in the 1078 programs of the test corpus.
27. A VICE snapshot opened from `$0200` still names a known loader whose code is in its zero page or stack (Sparkle's
    receive loop is at `$0160`): the part is marked `outside`, and the Explorer says how to open it. A later Sparkle
    (`inx` for `dex`, `ora #$01`) is known too.
28. Spindle 3 disks (spec 13.5b) are new: `readSpindleDisk` reads a disk's jobs and decrunches them (disk.c and
    pack.c of Spindle 3.1), and the Spindle script tab lists them for a mounted disk. Checked against disks spin.exe
    and pefchain.exe built (every chunk byte-identical with its file) and the four sides of Mojo.
29. Bitfire disks (spec 13.5c) are new: `readBitfireDisk` reads the files a Bitfire disk keeps in its own directory on
    track 18 (the four formats of d64write 0.x to 1.2) and unpacks the ones bitnax (0.x, `unpackBitnax`) and dali
    (1.x, `unpackDali`) packed; the Bitfire script tab lists them, and `d64writeScript` writes the command line that
    builds the disk. bitnax is read as lz.c and resident.asm of Bitfire 0.7 have it (the same from 2016), and as
    Bitfire's first demos (2014-2015, Comaland) pack, with the offsets in another order: a disk takes the order that
    unpacks more of its files. Checked against the reference archive: of 276 419 disks, 1 476 are Bitfire disks; the
    files of the 1.x ones unpack, and on the 916 0.x ones 23 466 of 24 836 files do (the rest are not packed, or a few
    copy from memory before them).
30. BoozeLoader (spec 8.11c, 13.5d) is new: HCL's loader for Booze Design (2008-2025, also Hitmen and Genesis Project)
    is a known loader by its receive loop, the way it sends a bit and its M-E (its drive code is never in the C64's
    memory: the drive reads it from 18/18, 18/15 and 18/12). `readBoozeDisk` reads a disk's file table (18/9, 18/6 on
    Edge of Disgrace; none on its oldest disks, whose files are found as the chains the BAM holds) and unpacks the files
    with ByteBoozer 1 (`unpackByteBoozer1`) or 2 (`unpackByteBoozer2`), read from the loader's decrunchers in the demos
    as the source is not public. `findBoozeScript` reads the script, which is the program's own code: the loads, disk
    sides and calls of the stretches of code that call the loader, traced or (often, as the script is copied before it
    runs) in bytes not traced. The Booze script tab lists both. Checked against the reference archive: of
    276 414 disks, 379 are BoozeLoader disks (57 different), and 1 267 of their 1 281 files unpack; on Codeboys &
    Endians side 1 the files Sindri loaded land where the reader says. Of 865 boot programs (CSDB Top500 and Booze
    Design) 30 loader findings changed, all from an unknown fast loader to BoozeLoader, and 26 of those get a script.
31. Tapes (spec 13.5e-g) are new. `readTape` (`packages/core/src/c64/tap.ts`) reads TAP versions 0-2 and the files in
    the KERNAL's format (both copies, the cleaner taken or the two merged byte by byte; a relocatable program at `$0801`),
    Turbo Tape 64 and Martin Piper's TapeTool (TinyHeader, full headers, checksum blocks of a page in any order, RLE),
    and lists what is left as unknown turbo data. `tapeToolScript` writes TapeTool's command lines (the leader pairs
    TapeTool writes itself were measured on its output: 4 before a TinyHeader or whole file, 2 around each block, 8
    after an RLE packed one; another speed with `ft`); they rebuild TapeTool 1.0.0.10's `ExampleBuild.bat` tape and four
    SEUCK Redux releases from the archive byte for byte. Sindri has a
    datasette (`packages/sindri/src/tape.ts`, see its README), the app a Tape section and tab, Smart attach and drag
    and drop take `.tap`, Build & Run writes the re-assembled boot file back on the tape (`replaceTapeFile`) or puts
    the tape in VICE's datasette (`-1`), and the analysis knows TapeTool's loaders. Measured on the user's archive: 921
    tapes read in 50 s, 1 295 KERNAL files (one with a damaged block), 46 Turbo Tape files, no false TapeTool file; on
    the boot files of the first 98 first sides, 80 play the tape for more than 5 s and 67 save a later layer than the
    boot file (median 2.0 s a tape for 118 s of C64 time on average).
32. The big publishers' tape loaders (spec 8.11c) were learned from their tapes: 6 tapes each of the 30 publishers with
    the most in the archive's Preservers collection ran in Sindri with the tape in the datasette, the code that read
    the FLAG line while the motor ran was grouped by its instructions, and what each group's tapes share became the
    signs. The bytes a loader stored while the motor ran, found in the tape's bits, gave Freeload's and US Gold's formats
    (`pilotFiles` in `tap.ts`). Sindri's tape LOAD now leaves the pointers the KERNAL's does (`$c1`, `$ac`, `$ae`):
    Mastertronic's and Codemasters' boot files clear memory from (`$ac`) and stopped at once without them.
    Measured: of 167 of those tapes (144 with turbo data) a known tape loader is named in 98, against 10 (Novaload)
    before; C64Tapes-org's tapes hold 723 Freeload and 613 US Gold files, and the tapes with unknown turbo data fell from
    765 to 639; on the first 98 boot files 93 play the tape for more than 5 s (80 before); no loader finding changed on
    600 disk programs.
33. G64 disk images and Pirate Slayer (spec 13.5, 13.5h; the analysis is `docs/pirateslayer.md`) are new. Sindri reads a
    G64 (`packages/sindri/src/g64.ts`): `g64ToD64` decodes its standard sectors into a D64 with error bytes (core's
    `diskSectors`, so `parseD64`, `readD64File` and the Spindle, Bitfire and BoozeLoader readers take a G64 as they
    are), `writeG64Sectors` encodes data blocks again in place (core's `writeDiskFile` writes a built file back into
    its own sectors of a D64 or a G64; Build & Run does so in the disk's copy and autostarts it when the project starts
    with the disk's first program), and the drive reads a G64's tracks bit by bit (a D64's still a byte at a time).
    `readPirateSlayerDisk` reads Electronic Arts' protection: the key track (version 2 on track 2: no SYNC, D7 … D7,
    EB, CC AD × 512, 55 AE 9B 55 AD 55 CB AE 6B AB AD AF; framed off the image's bytes), the boot (EA and LOADER, the
    stack-page EA at `$0102`, or a game's own) and where the drive's check is; `pirateslayer` is a known loader. The app
    mounts `.g64` (dialogs, drop, Smart attach) and has a Pirate Slayer tab; `mimir unpack` and Sindri's CLI take G64.
    Running the boots of the archive's five Pirate Slayer disks (all version 2, in Preservers/Disc; Dan Dare's image is
    damaged, in VICE too) against VICE 3.10 took eight Sindri fixes: the bit-level head (a track with no SYNC slips a
    bit a turn, as a real disk's framing does), CIA timers read in the instruction's last cycle and counting from the
    third cycle after the write (`STA $DC0E / LDA $DC04` gives the latch minus 2), a running timer never reading 0
    (LOADER decrypts 36 771 bytes with CIA 2's timer A; 32 are read as it reloads), badline DMA from cycle 11 to 54
    of the line and only from the CPU's first read on, CLK and DATA the C64 lets go reaching the drive a cycle later
    (ATN at once: Krill's loader clocks with it), the stepper's phase tied to the head (UJ moves it off the key track),
    LOAD storing through its pointer at `$ae/$af` (Ferrari's boot loads at `$00ae`), and talk with the drive counting
    as progress (an M-W upload a byte at a time). Arctic Fox, Chuck Yeager's Advanced Flight Trainer, Demon Stalkers
    and Ferrari Formula One now unpack into their games, and the 59 064 bytes Arctic Fox's loader receives up to the
    game are the same as in VICE. Measured old against new Sindri on 200 disk and tape boots (CSDB Top200 games and
    demos, Preservers tapes and disks): 196 the same, 4 changed (The Violators 7 layers to 11, Asterix's tape and Bard's
    Tale 3 now unpack where they stopped at a JAM and a reset; Barnsley Badger's FLOAD v2.1 fails its load either way,
    waiting before and crashing now, from the badline timing); 255 CSDB intros without a disk: 254 the same. A uniform
    one-cycle delay on every line (VICE's `maincpu_clk + 1`) changed 12 of the 200, 7 for the worse (Scramble
    Infinity's Krill installer among them), which is why only CLK and DATA rising are delayed. A D64's tracks are still
    read a byte at a time (bit by bit took three times as long); disk runs take about 2 % longer per emulated second.
    The files outside the directory came after: `looseChains` (d64.ts) finds the sector chains no entry starts, and
    `readPirateSlayerDisk` reads them as EA's loader does (the load address first, the last sector's second byte its
    number of bytes, every byte XOR `$EA` with EA's own boot; the stack-page boot's chain on 3/0 XOR `$A5`). Traced in
    Sindri (the drive's commands and DOS jobs) and checked against the game's memory: Arctic Fox's 3/0 is its first
    file at `$8F1F`-`$97FF` (the drive sends it as soon as it has found the key; the `LDA #$17` boot call takes it
    without a command), 19/0 its main code at `$39BD`; Demon Stalkers' 3/0 loads at `$1800`, Yeager's at `$9700`. The
    Pirate Slayer tab lists them and opens one decoded; 3/0, 9/0, 19/0 and 23/0 of Arctic Fox re-assemble byte for byte.
34. Sparkle disks (spec 13.5i) are new. `readSparkleDisk` (`packages/core/src/c64/sparkle-disk.ts`) reads the
    bundles of a disk built with Sparkle (Sparta/OMG), read from Memento Mori (2020), All Hallows Eve (2022) and
    5 Shades of Grey (2020) with Sindri probes on the C64's received blocks and the drive's zero page, and confirmed by
    Sparkle's sources: the drive's sector walk (`sparkleBlockOrder`; the interleave from the drive's zero page in
    18/14, where the walk's setup on track 18 takes it), three kinds of block items (`SparkleItems`: `f8`, `old`, `84`,
    with copies from up to 64K above), three codings of the drive's counts in byte 1 (`SparkleCountCode`: `raw`,
    `bits`, `eor`), and Memento Mori's directory in 18/17-18/18 that loading a bundle by number uses. That every bundle
    ends in the block the counts say is the check that the walk, the items and the counts are right; the reader tries
    the kinds and takes the one that unpacks to the end of the side. The Sparkle script tab lists the bundles' files
    to open or add, copies the loader script (`sparkleScript`) and saves every file as a PRG with it. The loader is
    also known by Memento Mori's loop (`ldy #$00`) and by both kinds of unpacker in a part saved from `$0200`. Checked
    against the loader in Sindri (every write of its unpacker on nine disks of four kinds, nearly 1.7 million in all,
    The Machine loading 83 bundles by number) and against each disk's own unpacker run on Sindri's 6502 with the blocks
    in the reader's order (every bundle of 240 disks). Of 142 different disks with Sparkle's M-E in CSDB's
    Year-top20, 133 are read to the end of the side (1 794 bundles, 4 459 files, 4 ms a disk); not read are Lethargy's
    modified Median and Padawans Awakening. None is taken for another loader's disk. The newest disks (2026-12-06,
    read from Lethargy's Colors; `SparkleStored` `sent`) keep the same `84` blocks another way, which the reader tries
    after the old one: a sector holds its block in the order the drive sends it (byte 0, then 255 down to 1), the
    side's first block says in its byte 255 where its first bundle starts, the drive's zero page is 18/15 (18/14 in
    Wavemode and Aloft), the directory is backwards as the blocks, the BAM has twice the side's number (from 0) at
    `$ff` and twice the next one's at `$fb`, and Aloft's walk goes one more sector back on every track
    (`sparkleBlockOrder`'s `back`). `api.load` is the newest resident part's call that sends a bundle's number and
    loads it (`$019c`). Checked against the loader in Sindri at each bundle's end: Colors (68 bundles, 703 670 bytes),
    Wavemode (29), Aloft (69 of its first two sides' 71); and against the reader as it was over 1 879 different disks:
    the 134 read before give the same bundles, 13 are new (Colors, Wavemode, Aloft, Abstracto, Green Demo, Krakrz
    Kräktro 2). Median and Padawans Awakening (2021, drive code of their own) are read too (2026-12-06): Median's
    walk starts afresh on each track, two sectors before the last one taken on the track before and eight before it
    on track 19 (`sparkleBlockOrder`'s `fresh`), and Padawans Awakening's counts have bit 7 turned (`SparkleCountCode`
    `eorhi`). Found with it: the drive's directory is backwards in its sectors on every disk but the first builds of
    Memento Mori (the drive reads a sector into its stack), so `indexed` is now true on 142 of the 152 disks read (16
    before); the count codes read small counts alike, so when more than one reads a side to its end the directory
    says which it is; and `api.load` is found in every resident part that has a `jsr` to the send right before the
    load the boot program jumps to (`$0182` All Hallows Eve, `$0184` Median, `$019c` Colors). Checked against the
    loader in Sindri at each bundle's end: Median 41 of its 43 bundles with the change of side (253 806 bytes),
    Padawans Awakening all 29 (1 073 511 bytes over 320 loads); the 147 disks read before give the same bundles.
35. T64 tape archives (spec 13.5j) are new. `readT64` (`packages/core/src/c64/t64.ts`; `readTape` takes a T64 by its
    header, so every place a TAP goes takes one) reads the directory as VICE does: every entry of type 1 is a file,
    whatever the header says is used, in the directory's order; a file is as long as its end says only when its bytes
    are there and the end is not `$c3c6` (an old converter's), else up to the next file's bytes. Measured on the 63 175
    `.t64` files of the reference archive in 28 s: 63 090 T64s with 67 249 files, 54 `$c3c6` ends, 37 more too long, 3
    entries past the end; the rest are web pages, PRGs and 8 TAPs, which are read as TAPs. Sindri's `t64Files`
    (`packages/sindri/src/tape.ts`) reads the same files and bytes in all of them; its datasette has no pulses for a
    T64 (`Datasette.t64`: no FLAG edges, and the run is not kept going as loading), and LOAD from the tape searches on
    from the start after the last file, as VICE 3.10 does (tried with `LOAD"PART2",1,1`). The app shows entry numbers
    for times; Build & Run autostarts a T64 written again from the project's first file on (`writeT64`) or puts a copy
    with the built files in VICE's datasette, with `-trapdevice1` (a default VICE configuration has the tape traps off,
    and a T64 has nothing else to read). `fixtures/t64/mimir-demo.t64` is ours: a boot file that loads the raster demo
    with LOAD from the tape and starts it, the demo, and a sine table whose entry ends at `$c3c6`.
36. Disks for Krill's loader (spec 13.5k) are new. `readKrillDisk` (`packages/core/src/c64/krill-disk.ts`) reads a disk
    whose directory files are packed with the ZX0 of Krill's loader, as Artline Designs' Nightfall has them: the format
    was read from the loader's resident part in Nightfall's memory (Sindri probes on its calls: the first file by name,
    then empty names for the next file in the directory), and is dali's stream with the bits taken from the bottom of a
    byte and the address high byte first (`unpackKrillZx0`). A file packed in place must leave less than a quarter of
    itself as it is: without that rule the whole archive gave old disks whose files "unpack" in place after a few bytes
    (Underground, Pac Runner), and BASIC programs at `$0801` are not tried (Kings Size has two whose bytes unpack with
    an end). There is no load script, so the Krill script tab lists the files in the
    directory's order (the order the loader loads them in), opens them unpacked, copies cc1541's command line
    (`cc1541Script`: names as PETSCII with `#xx`, `-B` for the blocks a dirart shows, `-L` for its lines, `-l` for loop
    files) and saves every file packed and unpacked with it. In the whole reference archive 100 disks are read (28
    different, 472 packed files, 5.2 MB unpacked), and every file is byte for byte what Nightfall's own unpacker gives
    when it runs on Sindri's 6502. Builds of the loader with other unpackers (Exomizer: Still Standing, Meetro 2024) are
    not read.
37. A release's next sides (spec 8.11b, 13.5) are new: `nextSides` (`packages/core/src/c64/sides.ts`) finds the disk
    images in a disk's folder whose names differ only in the side mark, `readDiskImage` reads them with the disk, and
    the mounted disk passes them to Sindri (`UnpackOptions.disks`), which turns the disk when the program asks for it.
    It came from running Sindri on every year's #1 demo of CSDB's Year-top20: Mathematica and Tower Power 100% waited
    for side 2. The same run found three timing faults, each measured in VICE with test programs and fixed in Sindri:
    IRQs were taken an instruction early, a timer started with a force load counted a cycle early, and ATN reached the
    drive a cycle early (VICE delays every line by a cycle); and a program back at READY with its own IRQ running
    (Uncensored) was taken as ended. Sprites taking the bus are still not emulated (Party Elk 2).
38. Music whose `JMP` the program writes into place (spec 8.6): Mathematica's music did not play. Its demo writes
    `JMP $081d` over BASIC's zero byte at `$0800`, the player's `JMP init`, before `lda #0 / jsr $0800`, and its NMI
    calls play at `$0803`; the analysis took the table from `$0803` (init `$0803`, play `$0809`, a voice start) and it
    played nothing. `writtenJmps()` now gives the music search the JMPs the program writes with constants before it calls
    them, and an entry that is one becomes its target (init `$081d`). On 428 programs (Year-top20 ranks 1-6 of every
    year and Onefile-top200, unpacked with Sindri) two change, both from silent to playing in VICE: Mathematica and What
    Is The Matrix 2 (2024, which writes both its init and play JMPs at `$0c00`). The other 426 are the same, at the same
    speed.
39. Build & Run in a debugger (spec 13.2b) is new: Shift+F5 starts the program in Retro Debugger or C64 Debugger as F5
    starts it in VICE. The debuggers take none of VICE's `-keybuf` or monitor commands, so `debuggerStart`
    (`packages/core/src/c64/debugger-start.ts`) puts start code at the load address of a copy of the PRG that types
    what VICE types (through BASIC's input buffer and `$a486`) or does what VICE's monitor does, and
    `prepareDebugger` (`packages/core/src/node/debugger.ts`) writes it and makes the command line. What each takes was
    found by starting both on test programs and reading their screens (Retro Debugger 1.0.0: `-jmp` after `-wait`,
    `-crt` with `-reset`; its `-autojmp` crashes it and a disk or a tape on its command line stops its emulation.
    C64 Debugger 0.64.58.6: `-alwaysjmp`, which waits for READY, `-d64`, `-tap`; its `-jmp` is lost and it does not
    start a cartridge. Neither reads a VICE 3.10 snapshot.) Both load into RAM under the I/O area and the ROMs, as the
    monitor path needs. `test/debugger-start.test.ts` runs the start code in Sindri's C64 the way they do.
    A VICE snapshot in C64 Debugger came later (2026-11-15): `snapshotForC64Debugger` (`c64/vsf-c64d.ts`) writes a
    VICE 3.10 snapshot again as VICE 3.1 reads one. The layouts are from the debugger's source (github.com/slajerek/
    RetroDebugger, tag v0.64.60.04E: `c64-snapshot.c` and each module's `*_snapshot_read_module`) against VICE 3.10's
    writers (github.com/VICE-Team/svn-mirror, tag 3.10.0); Retro Debugger 1.0.0's VICE is neither (its header check
    wants format 1.1 while its modules are newer), so it stays refused. What the real debugger showed: the snapshot
    loads only when its VIC-II model byte is the debugger's own (a C64C's snapshot stayed at READY until the byte said
    6569); at its start the debugger loads the PRG it remembers *after* a `-snapshot`, which resets the C64 (the
    snapshot's RAM is still there, which looks like a failed load), and takes no `-d64` next to a snapshot, so the
    snapshot is passed to the running debugger (`-pass -snapshot`, given twice) and the disk is written into it as a
    `GCRIMAGE0` module. Checked by hand: `fixtures/vsf/raster-demo.vsf` goes on in the debugger, and a snapshot taken
    in a delay loop before a KERNAL LOAD (x64sc with a D64 in drive 8, true drive emulation) loaded its file in the
    debugger from the disk Mimir wrote into it, through `launchDebugger`. The debugger's window was read with
    PrintWindow; posted key messages reach its monitor but not its shortcuts (Ctrl+S), so it was not made to save a
    snapshot of its own.
    Retro Debugger's labels are no longer given with `-symbols` (2026-11-15): with a `-prg` it stopped the debugger
    with imgui's assertion "Missing End()" whenever its Data watch window was open in the saved layout (every
    program, one label is enough; a fresh settings folder hides it, as the default layout has no Data watch). Its
    command line empties the symbols outside its lock (`C64CommandLine.cpp`: `DeleteAllSymbols`, then
    `ParseSymbols`), and `CViewDataWatch::RenderImGui` returns after `PreRenderImGui` without `PostRenderImGui`
    when `currentSegment` is NULL (tag v1.0.0, still so on master); `-debuginfo` does the same. The labels are now
    copied next to what it loads (`labelsBeside`: `name.debugger.labels`, `name.labels` for a cartridge), which
    its PRG and cartridge loaders read by themselves (`CMainMenuHelper::LoadLabelsAndWatches`: `.labels`, `.vs`,
    `.watch`, `.dbg` with the file's name; its settings for loading them are on by default); a run without labels
    removes the file. Checked on the real debugger with the user's layout (Data watch open): 6 of 6 starts without
    the assertion where `-symbols` gave it 6 of 6, a label at `$c000` shown in Data watch, and through
    `launchDebugger` the raster demo and Uncensored's unpacked program. Back up `%LOCALAPPDATA%\RetroDebugger`
    before such tests: a killed debugger has written its layout, and `Copy-Item` into a folder that is still
    there nests the copy.
    Debug info, breakpoints, watches and the reuse of a running debugger came the same day. The `.dbg` is Kick
    Assembler's `-debugdump` format as `CDebugAsmSource.cpp` reads it: its lines are split at every comma with the
    commas kept as words (a source line must be exactly `INDEX,PATH`, a PC breakpoint `SEGMENT,$ADDR,` with the
    comma at its end), every segment named must be a `<Segment>` of the file, and the sources are read from the
    paths as UTF-8. `debugSources` takes the map from `RenderResult.fileLines` (line i of the file is `fileLines[i]`,
    its `a` and `n` the bytes it made), so no assembler has to write one. Both debuggers read `name.dbg` next to the
    PRG by themselves (`LoadLabelsAndWatches`, under the lock the Data watch window takes: this path cannot give
    the assertion). Checked on the real ones with the raster demo: Retro Debugger's Source code window shows
    Mimir's source by the code, PC Breakpoints lists the breakpoint and the C64 stops there, Data watch lists the
    watches; C64 Debugger 0.64.58.6 stopped at the same breakpoint. Retro Debugger's Ctrl+Shift+F3 did nothing
    when sent to it; its windows were opened with clicks in its C64 menu (SetCursorPos and mouse_event at window
    coordinates, PrintWindow to see).
    `-pass`: the passed command line is carried out in the order of `C64DebuggerPassConfigToRunningInstance`
    (reset, wait, cartridge, disk, unpause, PRG, jump), whatever its order on the command line. A debugger stopped
    at a breakpoint did the reset and nothing after it (frame 0, the old screen) with `-pass -reset -wait … -prg`;
    `-unpause` in the same command line comes after the wait, so the C64 would get the program before it has
    started. Two command lines do it: `-pass -reset -unpause`, then the program's. A debugger started with `-pass`
    when none runs opens a console window of its own, so the first is started without it, and `launchDebugger`
    remembers the pid of the debugger it started (`process.kill(pid, 0)` says whether it still runs). Checked
    through `launchDebugger`: three runs in a row in one window, the second stopped at its breakpoint, the third
    running. `test/debugger-dbg.test.ts` has node standing in for the debugger and recording its command lines.
    A disk in Retro Debugger (the same day, asked with Uncensored's disk refused): what 2026-11-12 measured as
    "stops its emulation with a disk" was two things. With the user's settings a start with `-d64` ended with
    0xC0000374 about every other time; with a fresh settings folder never. Found by leaving out one settings file
    at a time (settings.hjson), then groups of its keys, then one key, five starts each: `viceViciiBorderMode: 2`
    (the Debug border; 1, Full, does it too; 0 and 3 do not), and the layout, recents and the File browser's folder
    make no difference. `retroDiskRefusal` reads the file and says what to change; the menu's names are from
    `CMainMenuBar.cpp` (Settings, C64, VIC, VIC Border mode). And with a normal border `-d64 D -wait 3000 -prg P
    -jmp A` in one command line stops at frame 28 at READY (the disk's attach resets the C64 after the wait, and
    the PRG and the jump come at once), while `-d64 D` alone runs, `-d64 D -autorundisk` starts the disk's first
    program by the debugger's own loading, and a disk passed to a running debugger (`-pass -d64 D`) was taken 4
    of 4 times. So the disk goes first and the program after it by the passes above, which keeps the start code
    (the same as C64 Debugger's and VICE's typing, and a real LOAD from the drive). When testing with the user's
    settings folder, write its settings.hjson without the border line for the run and restore the backup after.
40. Disks for the Covert Bitops loader (spec 13.5l) are new, and GoatLight is read. `readCovertDisk`
    (`packages/core/src/c64/covert-disk.ts`) reads a disk whose directory files the loader loads by name (version 2: two
    letters or a whole name; version 3: two hex digits), unpacked the ways the loader unpacks them: exomizer level
    (Exomizer 1/2, protocol 0, backwards or with -f forwards; Exomizer 3, protocol 7), exomizer3 raw (version 3, to where
    the program says) and pucrunch -c0 in Pucrunch's old format (31 RLE bytes), the streams read with Brokkr's
    `readStream` and an own Pucrunch reader. It reads the load calls in the code on the disk (`ldx #"A" / ldy #"B" /
    jsr`, a pointer to a name, `lda #n / ldx / ldy / jsr`), which also place raw files, and tells which of Cadaver's
    tools laid the disk out by laying the files out as each does (makedisk: from the directory out, in the command
    file's order; maked64: from track 1, in its own order, with a file's own interleave), for the Covert script tab:
    the files, loaded into Mimir unpacked, the calls, and the tool's command file and command line (`covertScript`). It
    was checked against the example disks of the loader's 16 releases (2.05 to 3.06, from Cadaver's own pages): all 28
    packed files are byte for byte what the loader's own unpacker, from the test programs on the same disk, makes of
    them on Sindri's Cpu with openfile/getbyte trapped, and the 15 laid out by makedisk are written again byte for
    byte by the test helper from what the reader read back. Mimir's loader search knew only version 3; it now knows
    version 2 (2.05, 2.12 and 2.29's test programs). GoatLight, the example the user gave, turned out not to be a
    Covert disk: its credits, sd2iec's list and its boot's own text say Krill's loader, version 146, built with Doynax
    LZ. `readKrillDisk` now reads that build too (`unpackKrillDoynax`, in place as the loader does: GoatLight's C1
    writes over three bytes of its own stream before it reads them), and every packed file of both sides (32) is byte
    for byte what the demo's own unpacker, taken from its boot and run on Sindri's Cpu, makes of it; the loader search
    knows version 146 by its installer's version text. `mimir disks <folder> [--list] [--json]` counts the disks each
    reader takes, for checking the archive. Not done in the cloud: Sindri's 1541 needs the DOS ROM, so GoatLight was not
    run with the disk in Sindri's drive, and the archive was not scanned.
41. Sample players (digis, spec 8.6, 5.8b) are new: Voodoo People (1995) had no music found. Its player has no JMP
    table and no play routine: init copies an NMI to `$0080`, points `$fffa` at it and starts CIA 2's timer, and the NMI
    mixes four channels of sample pages into two voices' pulse widths 6158 times a second, from an order list at `$ff00`.
    `samplePlayers()` in `music.ts` runs the routines that switch a CIA timer's interrupt on (in a program that sets a
    timer faster than `$800` cycles) with `runDigi()` (`c64/sidrun.ts`): init, then the handler the vector it leaves
    gives, as often as the timer calls it. A handler that writes at least 8 different values to a SID register in at
    least a quarter of its interrupts is a sample player: `MusicInfo.digi` (rate, handler, registers, the bytes outside
    the block it plays from, `parts`), play 0. The samples are data blocks. Playing it, init is wrapped (`$01`, init,
    the demo's raster interrupt off) and the player's PRG puts the parts where they run (in place when they fit,
    the rest in the room left), with no raster interrupt; DeepSID gets an RSID. Voodoo People's player in VICE gives
    the same sound as the demo itself (RMS and zero crossings per second alike). On 1785 programs (Year-top20 of every
    year and Onefile-top200, unpacked with Sindri) four demos get a sample player, all playing in VICE as the demos
    do (The Megademo, Kalle Kloakk, Amiga Works, Voodoo People), and nothing else gets music; the export still rebuilds
    them byte for byte, and the step costs 0.8 % of the analysis time. Then two more kinds: an init that never returns
    (the program's start sets the player up and loops: Youthquake, Jerkland II, Wonderland V) is taken where it is after
    400,000 cycles, and plays from what it left (`MusicInfo.resume`: the bytes the handler reads that init changed, the
    vector, `$01`, the SID) with its timer started again; samples a sequencer in the program's raster IRQ starts
    (Wonderland IV) are found by running that IRQ once a frame, and init is wrapped to install it. The run now reads the
    vector at every interrupt (an NMI in two halves that point it at each other), and a handler that reads bytes nothing
    loaded (a table the program builds as it runs, Macho Programming's) is not taken: alone it plays a tone. On the
    corpus nine demos now get a sample player (Just Dance 64's writes voice 2 and 3's frequency and control registers),
    each playing in VICE as the demo itself does, and every other program's music is the same as before.
42. Krill's loader built with TinyCrunch (spec 13.5k) is read: Fossil's Space Beer (Year-top20 2019, #1) said Krill's
    loader but gave no Krill script tab, so its files could not be opened one by one. Its loader (revision 166) unpacks
    with ChristopherJam's TinyCrunch from a resident routine at `$0374`, read from the demo's memory after its boot
    installed the loader (Sindri, `onStep`): the last byte first, where it unpacks to less 1, then a token a byte (end,
    far copy, literal, near copy). `unpackKrillTinyCrunch` follows that routine, in place over the file as the loader
    does: Space Beer's J reads its end from a 0 its own unpacking wrote over the stream's last bytes. All 15 packed
    files are byte for byte what the demo's routine makes of them on Sindri's Cpu and what the demo had in memory after
    each load when Sindri ran it from its disk with the 1541 (3 billion cycles). Any byte is a token, so the first rule
    (the stream ends with the file, or the unpacking ends past it) took 889 disks of the archive, mostly old demos
    whose boot "ends" on its first byte; now an end read from the unpacking has to be one it wrote over the file, and a
    literal of fewer than 64 bytes is never followed by another (a packer makes them one; none of the files checked
    against the demos' own unpackers has one). That leaves 76 disks (of the 403 the Krill reader takes; ZX0 and Doynax
    LZ still 327, the other readers the same), 11 releases. Krill's loader (its receive loop in memory after the boot,
    most printing "KRILL'S LOADER, REVISION 164/166/184" as they install it) is on Space Beer, Limbo Living, 1981,
    Pixels 35, Artificial Intelligence, Seaworld, Secam, Strawberry Strings and Attitude #1 (IDE64); on HeartMix side B
    it is not confirmed (Sindri found no loader from the side's first file); Hardhat Construction Co's game has a
    TinyCrunch unpacker of its own and loads its levels itself (read all the same, as Krill's). Checked in Sindri runs
    at the moment the loader's unpacker returns: Secam 70/70, 1981 8/8, Pixels 35 10/10 and the 32 files Strawberry
    Strings loaded before it reset, byte for byte. Fixture `fixtures/d64/krill-tc-demo.d64` (the raster demo packed
    with the test helper's TinyCrunch writer), unit tests in `test/krill-disk.test.ts`, an e2e test that mounts it.
43. Cyberload's tape formats (spec 13.5e) are read: Tusker said "turbo data no format here reads" for all but its boot
    file, so its files and levels could not be opened one by one. Its four stages were read from the code Sindri ran
    with the tape (`onStep` snapshots at each stage's first store, the stores logged with the tape's position): the
    tape header's loader stores bytes with a bit after each (`cyberFirst`), the code it leaves in the zero page reads
    the next stage with two XOR keys (`cyberSecond`; the code decrypts itself with the bytes at `$0314`, which the
    KERNAL's LOAD put back from `$029f/$02a0`, so `cyberKeys` runs it on Sindri's `Cpu` until it calls the byte reader),
    the third reads blocks with an address of their own in an IRQ (`cyberBlocks`, grouped into files up to one after
    which it calls code), the fourth is a LOAD by name (`cyberNamedFiles`; The Last Ninja's header has no speed, Tusker's
    has, Myth's sync byte is `$55`, Accolade pads names with zeros). Every file Sindri's run loaded is byte for byte what
    the reader gives (Tusker's stages 1-4, D, E, F). A stretch whose blocks are almost all 0 bits has too few long
    pulses for `twoLengths`; it now takes the stretch before's lengths (`sameLengths`), which also gave 6 US Gold files.
    The fourth stage's sync byte is any but `$0f`, `$cc` and `$f0`, so a header must have a typed name: data of one
    byte over and over has XOR 0 and was taken for headers without it. Measured old against new on all 1 931 tapes of
    C64Tapes-org and Preservers: 1 980 Cyberload files on 131 tapes (3 with blocks that do not check, on clean pulses),
    unknown stretches 23 811 to 16 782, 108 tapes with none left, no file of another format lost. The analysis names
    the third and fourth stages (their IRQ's bit reading and pilot search). Fixture `fixtures/tap/cyberload-demo.tap`,
    unit tests in `test/tap.test.ts`, an e2e test that inserts it.

Fixes 3–10 were found by the fast-check fuzz test, which covers more inputs (entries, comments, renames, every override
kind, every setting, two-file projects) than the prototype harness did. Fix 11 was found while writing the e2e tests,
fix 12 while making large selections merge into one block, fix 13 while adding comment lines and blocks. Fix 18 came
from a VICE snapshot whose music was not found, and was measured on real releases with their `.sid` files. Fix 19 came from
1-byte Charset blocks in the same snapshot.

Comment lines and blocks (`/` and `*` in the listing, `Project.notes`) are new in the production engine, so the
reference never sees them; the round-trip, fuzz and real KickAss.jar tests cover them. The same goes for following the
memory configuration and VIC bank (`bankTracking`, `Project.bankZones`): the differential test runs with it off, and
`test/banks.test.ts`, the fuzz test (random zones, on and off) and the KickAss.jar test cover it.

44. IFFL files (spec 13.5m) are new: the second file of The Last Ninja +10DI (Cryonix) "could not be unpacked". It is
    no program but an IFFL file: its first sector is a table of 42 lengths (127 low bytes, then 127 high bytes) and the
    parts the game loads by number follow, so opening it gave a "program" at `$3a9f` (the table's first two bytes) that
    Sindri ran into a JAM. `readIfflDisk` (`packages/core/src/c64/iffl-disk.ts`) takes a file whose lengths end exactly
    where it ends; a part is a chain of `exomizer level` pieces (end address high byte first, the stream read forwards
    and written from the end backwards), Exomizer 2 (protocol 0) or 3 (protocol 39) per file, read with Brokkr's
    `readStream`. The first reading had the address as a start and the data forwards: every stream ended where its part
    did all the same, and only the round start addresses the other way gave (`$0800`, `$b000`) and Hokuto Force's
    crack of the same game showed it. The app has an *IFFL parts* tab (a row a part, opened as a PRG a piece), an
    Explorer line, and a click on the file in the directory shows the tab instead of opening a program. On the archive's
    games: 28 disks of 9 releases, parts unpacked in 7.
45. Krill's loader built with Exomizer, and loading by track and sector (spec 13.5k), is read: Triad's Continuum
    (Year-top20 2014, #5) said "A fast loader (not one of the known ones)" and its disk gave nothing (every file a DEL
    entry under a dirart). Its boot installs *Krill's Loader, version 146*, built to take a track and sector in X and Y
    (`ldx #track / ldy #sector / jsr $020b`) and to unpack `exomizer mem -f` files while their blocks come in. Now:
    the analysis knows version 146 and older by `pollblock` (the same in every build met; it also names Trick and Treat,
    Demolicious, Eclectic, Better, Revolved and Solaris, which were unknown), `findKrillScript` (`analyze/krill.ts`,
    `AnalysisResult.krill`) reads the program's calls of the loader from traced code and from bytes not traced
    (Continuum's loads are jobs its own script engine queues), and `readKrillDisk` reads Exomizer files (protocols 0,
    7 and 39 with Brokkr's `readStream`; one unpacked in place must have Brokkr's safety margin), the calls in the files'
    own code (`krillCallRegs`: immediates, a table of tracks and sectors, a zero-page address with the carry set), and
    the chains outside the directory they load (entry -1). `KrillDisk.found` says whether the loader's code is in a file
    (`loaderCodeIn`) or only its files show it, and `by` is null for an Exomizer disk whose files call nothing. Checked:
    Continuum's 26 packed files against the demo's own unpacker on Sindri's Cpu, and all 27 loads Sindri ran in the
    whole demo against the reader's files (Sindri stopped after 92 s before its CIA interrupt and NMI timing was fixed). Year-top20: 179 Krill
    disks (was 77), the 102 new ones read by no reader before; Sindri and the analysis found Krill's loader in 34 of the
    40 new releases (the other six stopped in an intro). The whole reference archive: 870 Krill disks (was 403), the
    467 new ones Exomizer disks (73 different, 1 540 packed files), none of them read by another reader before; 79 (13
    different) load by track and sector. The Krill script tab got the program's script, the files outside
    the directory, who loads each file and the calls in the files; tests in `test/krill-exomizer.test.ts`, the fixtures
    `krill-ts-demo.d64` and `krill-ts-script.prg`, and an e2e test.
46. Firebird's tape loader (spec 13.5e) is read: Bubble Bobble (Firebird) was a KERNAL boot, the loader at `$1c00`
    and 93 stretches of unknown turbo data. The analysis already knew the loader by its IRQ; its formats were read from
    the loader's code and the one its first stage decrypts (`$4900`), run in Sindri with the tape. Each block is a pilot
    byte, its complement and the pilot; the first stage's blocks (`firebirdBlocks`, `first`) name the next block's
    pilot, carry a number, an address, 256 bytes (64 in block 0), bytes the loader skips, an XOR and where the loader
    jumps after the block; the second loader's (`first: false`) have a 7-byte header with the page the file ends before
    and where it jumps after the file. `firebirdFiles` makes chains (each block the pilot and number the one before
    named) into files of the memory they fill, a page loaded again counted (Bubble Bobble's loader loads its own page
    five times), and the second kind into files by pilot, end and jump; two blocks that check are needed (or one that
    is a whole file), as data of one byte over and over and chance sums give single blocks, and a pilot does not reach
    back into the block before (whose sum can be the pilot byte). The last first-stage block decrypts what was loaded,
    each game its own way, so the files are the bytes as loaded. Measured old against new on all 1 931 tapes: 371
    Firebird files on 57 tapes, none with an error, unknown stretches 14 181 to 9 333, tapes with none left 988 to
    1 045, no file of another format changed. Sindri loaded every file of 48 of the 57 tapes, and all 2 604 288 bytes
    are the reader's (RAM writes logged while the motor ran). Of the nine others, three were Sindri's and are fixed
    (51 tapes, 2 720 704 bytes): Thrust's jingle waits in countdowns in RAM (a wait for time now), and on the
    Preservers' Seabase Delta a CIA timer loaded again lost an underflow (CIA reloads, stops and ICR reads now as in
    VICE). The six left stop in the games' own code as in VICE: levels loaded while playing (Blood Money, Flying
    Shark), menus (Captain Fizz, Revs Gold's track selector), a title shown for 2 150 frames (Star Trek), and a Revs
    dump without the track and main files its loader asks for next. Fixture `fixtures/tap/firebird-demo.tap`, unit
    tests in `test/tap.test.ts`, an e2e test that inserts it.
47. Wildload (spec 13.5e) is read: Delta (Thalamus) was a KERNAL boot, a 208-byte data block and one stretch of 445 744
    pulses no format here read. The analysis already knew the loader (as Interceptor Micros', now *Wildload
    (Interceptor Micros)*), but described Microload's format; the format was read from the loader the boot decrypts into
    the stack page, run in Sindri with the tape. LSB first, a 1 a pulse over about 480 cycles (bit 1 of CIA1's timer A
    high byte, restarted from `$03e0`), a pilot of `$a0`, the sync bytes `$0a` … `$01`, then blocks back to back: the
    address of the last byte, a count and a flag, the bytes from the last one down XOR the address's low byte, their
    XOR; the flag `$fe` ends a chain, `$ff` makes the loader look for the next pilot, 0 stores under the I/O (else a
    block at `$d000`-`$dfff` writes the registers: the chain sets up the loading picture that way). Each chain's first
    block fills the tape buffer with "WILD SAVE (C) INTERCEPTOR MICROS 1987 WRITTEN BY ANDREW CHALLIS JANUARY 1987".
    `wildFiles` and `wildChain` in `tap.ts`: a file per block, `file_<start>`, notes for I/O blocks and the chain's end;
    the first block's sum has to match, as Microload (Interceptor's own tapes, 224/432 cycles) and Rainbow Arts' loader
    have the same pilot and sync. The scan once hung on Joystick 10's tape: three bits 1, 0, 1 at the start of a stretch
    make `$a0` before a byte is whole (`k < 7`), and the pilot then started before the stretch. Measured old against new
    on 3 286 tapes: 1 064 files on 63 tapes, no errors, unknown stretches 10 119 to 9 880, tapes with none left 1 668 to
    1 730, no file of another format changed. Sindri on the 59 tapes with a boot: 48 load every block, and all
    3 142 703 bytes the loader stored are the reader's in order; the rest load levels while playing or wait. Fixture
    `fixtures/tap/wildload-demo.tap`, unit tests in `test/tap.test.ts`, an e2e test that inserts it.
48. Microload (spec 13.5e) is read, Interceptor Micros' own format (Bigtop Barney, Front Line, Guzzler), on Electric
    Dreams', Epyx's and Players' tapes too. Its loader is the IRQ in the boot's tape header (`$0351`): each FLAG pulse
    restarts CIA2's timer A from `$014d`, its underflow a 1, LSB first; Wildload's pilot `$a0` and sync `$0a` … `$01`
    (both scans share `a0Pilots`), then the start, the length as a negative number, the data up and their XOR, one file
    per pilot (`microFiles`, `microFile`). A file whose sum does not fit is taken only where its stretch ends with it
    (the tape stops after each file), as Rainbow Arts' blocks (a block number before the start, pilots of 857–993) have
    the same pilot and sync. Wildload's chains and Microload's files now take their pulses in `readTape`: another
    format's file inside them is dropped (Ronald Rubberduck's `$0800` held a chance Freeload file at `$8040`).
    loaders.ts has a `microload` entry: the bit read and the pilot/sync wait are weak (Rainbow Arts', Magic Bytes' and
    Golden Goblins' boots have them), the store that counts the negative length up is its own. Measured: 185 files on
    35 tapes, no errors, unknown stretches 9 880 to 9 699, tapes with none left 1 730 to 1 763, only that Freeload file
    changed; Sindri on the 34 tapes with a boot: 28 load every file, all 1 481 929 bytes the reader's in order. Fixture
    `fixtures/tap/microload-demo.tap`, unit tests in `test/tap.test.ts` and `test/loaders.test.ts`, an e2e test.
49. A turbo loader's file that does not run from where it loads is run from the tape's boot file (spec 13.5f). Delta's
    `file_1000`, the packed game its Wildload chain loads at `$1000-$beff`, hit a JAM at `$1005` when Sindri SYSed it,
    and Unpack said Sindri found nothing to unpack. `tapeBoot()` (tap.ts) names the KERNAL program before a turbo
    file; `unpackPrg` with `UnpackTape.boot` runs the file alone first and, when that neither unpacks nor ends as not
    packed, runs the boot with the tape (the last boot run is kept for the next file of the tape). Sindri records where
    the tape stood when each layer began (`LayerReport.tape`); the first layer that began past the file's end is the
    first after its loader loaded it (`BootRun.after`), and layers during which the tape passed another file's end are
    the loader going on (`BootRun.loading`). The run is then the boot's: unpacked when a layer from there to the saved
    program, the loader's aside, unpacked something, else not packed when it ended where programs end; a boot whose
    loader never gets past the file leaves the file's own run with a note. Delta: `$02a1-$ffff` from `$1770`, byte for
    byte VICE's RAM at `$1770`. App (`tapeOf` keeps the boot; Unpack's texts), CLI (`mimir unpack x.tap --file`), core
    `notPacked`/`unpackSummary`/`unpackLog` for such runs, `onlyRelocates` leaves them out. Measured on 4 132 turbo
    files on 441 tapes: of the 3 479 that failed alone, 919 now unpack, 1 089 are not packed, 1 459 are never loaded by
    their boot, 12 unpack nothing after loading; tapes with both answers 87 -> 27 with the loader rule. Fixture
    `fixtures/tap/loader-start-demo.tap`, unit tests in `test/tap.test.ts` (with a two-stage loader) and desktop
    `test/packing.test.ts`, an e2e test.
50. Sindri starts a program at an address (`entry`, `-e`: a program it saved, a project's start) with the file in
    memory as it has it, as Build & Run's monitor load leaves it in VICE (spec, *Hur Sindri startar filen*). It types
    `LOAD` and `SYS` at the prompt, and `READY.` and the typed line went onto the screen (`$0540`, `$0568`) over a
    program that covers it: Delta's game (`$02a1-$ffff` from `$1770`) keeps its sound routine at `$0403-$059a` and ran
    into a BRK at its first sound. The trap at SYS's `JMP ($0014)` (`$e144`) now puts back the file's bytes the KERNAL
    and BASIC wrote since the load (`putBack`, all but `$0014-$0015`) and counts the program's use of them from there.
    Delta now plays on in Sindri; in x64sc the program started from the monitor plays after fire, and with the 13 bytes
    written in it crashes. Measured on 655 archive files (Top200 game D64s, Preservers and C64Tapes-org tapes,
    Onefile-top200, OneLoad64): the 501 saved programs started at an address, each run alone old and new; from `$0800`
    up 186/186 the same, below 297 of 315; 6 JAMs in the typed bytes now run, 3 "unpacked" that were the IRQ vector
    into `$0000` (Great Gurianos twice now reaches the game, Way of the Exploding Fist JAMs after RETURN instead), 4 next
    layers' saves lose `READY.` and the SYS line, 5 go on differently in their own code. Test in Sindri's
    `test/unpack.test.ts`.
51. Disks for DLoC's loader (spec 13.5n) are new: Halloween 2026 (Dark Lords of Chaos, Six's code, own assembler,
    packer and loader) was "a fast loader (not one of the known ones)" in its installer and nothing in its resident
    part. Read from the demo itself (its source is not public): the boot unpacked by Sindri, the drive code where the
    installer keeps it, and a Sindri run with the disk that logged every call of the loader. `readDlocDisk`
    (`packages/core/src/c64/dloc-disk.ts`) reads the ordinary DOS files the loader asks for by name (A the length, X/Y
    the name; the drive takes the first closed PRG whose name starts so), unpacks a part as `$fc00` does (where it
    goes, where it starts, a ZX0 stream in ZX0's first format: `unpackDlocFile`, `unpackZx0`), the boot as Six's
    self-extracting packer does (`unpackDlocBoot`, by its code's pattern and pointers), the calls in the parts' code
    (`jsr`/`jmp` to the table at `$fc00` with A, X, Y and the carry set right before; an immediate load is preferred to
    a `sec` its operand ends in, and the carry is taken only right before the call, as a branch's operand can be `$18`),
    the names of the disk's files in a part that opens them through a table of its own, and from those the order they
    load in. The DLoC script tab lists the files in that order, opens them unpacked, copies the script (each file with
    its calls, and c1541's command line: the disk is a plain DOS disk) and saves the files. The loader search knows it
    (`dloc`: receive loop, the name's send, the table of jumps, the drive's nibble send; the directory search and the
    ZX0 unpacker weak), and Sindri's signature list names the boot's two layers (12% like the nearest). Checked: the
    three parts' `$fc00` loads in a 25-minute Sindri run are byte for byte what the reader unpacks, the boot's image
    is too but for the 7 bytes the installer rewrites, and on the archive's 277 829 D64/G64 the reader takes only the
    5 copies of Halloween 2026 (one disk in five folders). Tests: `test/dloc-disk.test.ts` (own ZX0 writer, a boot
    laid out as Six's packer lays it out, the fixture `fixtures/d64/dloc-demo.d64`), `loaders.test.ts`, an e2e test.
52. PETSCII animations are new (the view was taken away again, see 64). Breadbin of Horror's `job0d_8000.bin` (side 1, Spindle job 13) "could not
    be unpacked": it is no packed program but the stream a player in the part draws one frame at a time (Sindri ran it
    from `$8000` into a JAM). Read from the part's code: `findPetsciiAnims` (`packages/core/src/c64/petscii-anim.ts`)
    finds the player by its run loop and the run's header, the stream pointer's settings, the frame counter the code
    counts down after each call and the state it sets with each start (the order the sequences play in), tells the
    colour table by its values, and reads the frames as the player draws them (the changes to the frame before; a skip
    of 15 takes bytes after it while they are `$ff`). Graphics has a sixth mode, *Animations*
    (`components/AnimGfx.tsx`, `lib/animview.ts`): the frames in a grid, a frame's bytes selected by a click, Ctrl over
    a frame, Play, and Save… as bytes, a PNG or an animated GIF (`gifAnimation`, `packages/core/src/util/gif.ts`). The
    Spindle script tab opens a whole job (*Open job N*) and says when a job's code plays an animation. Checked: from job
    13's code alone, 105 frames in four sequences, the last ending one byte past the job; at the player's 31st and
    71st call the screen and colour RAM in VICE are the reader's frames 30 and 70 (counted from 1); the other 25 jobs
    have none, and of
    161 120 demo and intro files in the archive only Breadbin's 12 copies have the player's loop. Tests:
    `test/petscii-anim.test.ts` (own encoder and a player of the same shape, the fixture `fixtures/d64/petscii-anim.d64`,
    a GIF reader in `test/helpers/gif.ts`), `apps/desktop/test/animview.test.ts`, an e2e test.
53. Animation data stored frame by frame is recognised (spec 13.5b). Bliss Machine's `job06_8000.bin` and
    `job07_a000.bin` (disk 1) "could not be unpacked", and the analysis called them packed (7.2 bits a byte, almost no
    code): with `job08_c000.bin` they are one stream, `$8000–$cced`, 448 frames of lightning that the player at `$1f9d`
    in job 5 stores into the screens `$4000–$47ff` and colour RAM, a frame per raster interrupt. `spindleStoreAnims`
    (`packages/core/src/c64/store-anim.ts`) lays the jobs into memory in load order, finds the player in each job's
    chunks by its code, reads the stream from the code that sets the pointer while the player's code is still there,
    and keeps a reading only when it ends where a chunk ends (and has two frames or more). The Spindle tab says which
    jobs are animation data and which job plays them (`lib/storeanim.ts`); a chunk of the stream opened from the tab
    is not called packed (no Sindri run, no packing verdict): a bar above the listing and an *Animation data* card in
    the overview say what it is. Nothing shows the frames (the user did not want that). Checked: the reader's stream
    is byte for byte what the player reads in VICE (screens, bitmap and colour RAM at frames 1, 30, 100, 200, 300 and
    447 matched a decoder of the same format; the bitmap comes from a second stream of 8-byte cells in job 9, not read
    here). On the archive's 277 295 D64 (638 Spindle disks, at most 25 ms a disk) it finds the stream on the 6
    copies of Bliss Machine's disk 1 and nothing else. Tests: `test/store-anim.test.ts` (a player of the same shape and an own encoder, the fixture
    `fixtures/d64/store-anim.d64`), an e2e test.
54. Music that takes its song in X (spec 8.6): Cybernoid II (C64com, unpacked all the way) played in DeepSID but not
    in VICE. Its init (`$a620` → `$a6ca`) reads `lda $aeed,x`, and the game calls it with `ldx #$00 / jsr $a620`.
    The VICE player's driver silenced the SID with a loop that leaves X at `$ff` just before `jsr init`, so the
    player started a song that does not exist and was silent (RMS 0); the analysis's run and DeepSID have X = 0. The
    driver now gives init the song in A, X and Y; VICE plays it (RMS about 2 600 a second). The sample-player test
    read `$d418` once a frame and, with init 4 cycles later, met 7 values instead of 9 (the samples played the same):
    it now reads the volume 7 times a frame. Tests: `test/sidplayer.test.ts` (the song in X and Y, at the start and
    after a key).
55. The Last Ninja 3 +6 Censor (C64com, side A) unpacked as far as it went crashed in Build & Run, and no loader was
    found. Three things in Sindri (`session.ts`), found on its way through the boot, the intro, the trainer and the
    loader to the game:
    - Its decruncher at `$0100` ends `jsr $a659 / jmp $0f00` (CLR, then the trainer menu). CLR takes its return
      address off the stack, sets the stack to `$01fa` and pushes it again, so Sindri lost the call and kept the
      "BASIC RUN" layer: the trainer was saved as a program to start with RUN (`$0801` holds its text), which the next
      Unpack ran from `$0347` into a BRK and VICE could not start. `clrMoves`/`clrMoved` (traps at `$a67e` and `$a687`)
      move the call with it when CLR returns into RAM, so the layer joins its caller again as with the stand-ins;
      into the ROM (BASIC's own `RUN`) nothing changes.
    - The trainer's stub at `$0338` loads `01.L3*` (Censor's loader: KERNAL serial reads with a decruncher between)
      at `$0400`, calls it, copies the game's `$0400-$07ff` back from `$c400` and returns into the game at `$0400`.
      Sindri had run `$0400` in that layer already, so the return was no layer, and the run ended in the game's
      wait-for-frames routine at `$0d19`, saved as the start (an RTS into nothing in VICE). A JMP, RTS or RTI into code
      the layer ran before and wrote anew now starts a layer (`rewritten`: 12 of the 16 bytes written since, and at
      least half of the bytes where instructions began now other). Not a JSR or an interrupt: That Thing I Hate About
      Myself and Planet Golf copy a routine before each call and were saved inside it; not the same code copied again
      (Sentinel's intro at `$2550`).
    - A start with a `$01` that banks the KERNAL out (`$35`, the game at `$0400`) put `$01` at SYS's `JMP ($0014)` on
      `$e144`, so the CPU ran the RAM there. The trap now makes the jump itself.
    Unpack now goes intro `$0804` → trainer `$0f00` → game `$0400` (`$02a1-$ff40`, `$01 = $35`); in x64sc, started as
    Build & Run starts it, the trainer asks its questions and the game plays its title. The analysis of the game finds
    its loader: KERNAL LOAD at `$0358`. Measured old against new on 1 112 releases (CSDB Games Top200 187, C64com
    games 341, CSDB Demos Top200 190, Onefile-top200 200, CSDB intros 194), each unpacked up to three times in a row
    from its own saved start as the app does: 970 save the same programs at every step (94 without the false BASIC
    layer), 47 the same with other layers. Of 122 runs from a saved start with `$01` banking the KERNAL out, 55 never
    started and 22 ran into a JAM; 92 now run. The CLR change gives 10 games their start instead of RUN, whose next
    run now plays (Max Torque's title in x64sc where it ended at READY; 500cc Grand Prix, Implosion, Judge Dredd,
    Snap Dragon, Times of Lore, Sanxion, Murder off Miami, Pub Games, Win Lose or Draw); it loses Subway Arts, whose
    Exomizer stub enables interrupts before CLR: in Sindri CIA 1's timer underflows while CLR is deep in the stack,
    and the interrupt's `jsr $ea87` writes `$ea7d` over the stub's `jmp $a7ae` (the moment Sindri typed `RUN`, not
    its timing: item 56; the false BASIC layer had hidden it). The rewrite rule changes 7 saved starts in trackmos and
    games (Remission's next part at `$7600`). Tests: Sindri's `test/unpack.test.ts` (a game over its loader, an opcode
    changed, the same code again, `jsr $a659` then a jump, `$01 = $35`), `test/drive.test.ts` (a split freeze's second
    file is a layer).
56. Subway Arts (Onefile-top200 #1, Exomizer 3) unpacked into a BRK after item 55. Its stub at `$01be-$01ec` in the
    stack page ends `cli / jsr $a659 / jsr $a533 / jmp $a7ae` with timer A's interrupt pending; should the timer run
    out again while CLR is deep in the stack, the KERNAL interrupt's pushes write `$ea33` over the `jmp`. It does
    with 236-410 cycles of timer A left at the `cli` (swept in Sindri); Sindri had 355. Sindri's emulation was not it:
    x64sc's monitor (`trace exec` with `command N "io dc00"`, `-monlog`) gave timer A `$0854`, raster line 112 cycle 27
    at `$080d`, and Sindri started from that state reaches the `cli` 8 066 044 cycles later on VICE's raster cycle
    with VICE's timer A (`$3d60`). The difference was where Sindri typed `RUN`: the line and RETURN went into the
    keyboard buffer at the first poll of the READY prompt after its instant LOAD. VICE's autostart is no fixed
    reference either (two runs started the demo on lines 112 and 146; it puts `RUN` and RETURN in separately). A
    person's RETURN is found by the KERNAL's keyboard scan, so now (`typeThenReturn`) the line goes into the buffer
    and RETURN down in the keyboard matrix until the scan (`$ea7e`) has taken it; with no scan in 40 000 cycles it
    goes into the buffer. With the real key press 14 730-15 526 cycles are left at the `cli` over all 168 raster
    start positions tried; RETURN put into the buffer after the scan (without SCNKEY's ~1 500-cycle walk of the
    matrix) crashes on 19 of them. Measured on item 55's 1 112 releases, up to three Unpacks each: 985 save the same
    bytes at every step, 112 the same layers, starts and stops with other saved bytes (memory saved at another
    moment), 15 end otherwise. Subway Arts is the only first Unpack among them (now `$06f0-$ff68`, BASIC `RUN`,
    entry `$080d`, as unp64); the rest are saved programs started again with `SYS`, or paths after key presses, where
    a start a moment later flips races both ways: 3 better (Cosmodrome, Locators Synd), 3 worse (Official X2018
    Report's own init banks `$01 = $34` with interrupts on for ~70 cycles; Lovecats, Arcadia's intro 3), Great
    Gurianos and Agent X 2 a level shorter (their crack intro reads joystick 2 every 6th frame, longer than Sindri
    holds a key: `HOLD`). Test: `test/unpack.test.ts` (`$c5` = 1, RETURN, when the program starts).
57. The Last Ninja (C64com, Triad's crack, side A) unpacked twice to its trainer menu (`$0400-$fff7`, start `$c857`, the
    whole game in memory) showed no loader, and its music did not play. Music (spec 8.6): the game calls its player
    with the song's address in X and Y (`ldx #$28 / ldy #$b7 / jsr $b000`); the run gave init X = Y = 0, so it read its
    song from `$0000` (25 SID registers, 0 notes), and VICE was silent too (RMS 0). Now a table that does not play with
    the song number alone is run (3 s) with what each call of init loads into A, X and Y right before it, where X or Y
    is set (`regsAtCall`, `MusicInfo.initRegs`; A alone, a song or a sound effect's argument, only made the analysis
    slower: up to 23 tries in one program's inner `JMP` pairs), and playing it gives init the same: the first song in
    A, X and Y through a routine next to the block (`ldx #$28 / ldy #$b7 / jmp $b000`, `MusicPlayData.regs`) in VICE
    and DeepSID. The block is
    `$b000-$bc49`, 2 467 notes in three minutes; VICE RMS 500-1 900 a second, vsid 1 000-2 600. Loader (spec 8.1b,
    5.15): the trainer's start copies the loader (`jsr $ffd5`, its own error channel read and level decruncher) from
    `$ca00` to `$0400` (`$c845`), where the game calls it (`jsr $0400` at `$cf6c`, the name set in `$bb/$bc`, `$b7`,
    `$ba`, `$b9`). `$0400` holds the intro's screen in the saved image, so the copy was not found (nothing may be loaded
    there) and the trace ran into the spaces. A copy over the file's bytes now counts where those bytes are no code,
    the copied code points into where it runs (or they are a fill), and nothing the program runs itself is there
    (`RelocCopy.over`); its hint and *Relocate…* make those bytes junk in the same step. KERNAL LOAD is also found in
    copied code not yet relocated (`copiedCode`): at `$ca0a`, running at `$040a`. Measured on 428 unpacked programs
    (Year-top20 ranks 1-6 and Onefile-top200): no music changed; the first rule for copies over loaded bytes gave 31,
    some wrong (Micro Sleep's charset, Mathematica's and Vicious Sid 2's own code, Eldorado's start at `$0812`), the
    final one 8, all loaders and movers with code pointing where it runs. Time over the corpus, run after run with
    nothing else going: 159 s before, 168 s after, and per program within the noise of cold runs (0332: 1 270-1 390 ms
    with the new parts on or off); with A-alone tries and their minute runs it was 30-70 % more for some programs.
    Tests: `music.test.ts` (init given X and Y,
    `regsAtCall`), `sidplayer.test.ts` (the routine next to the block, the screen, the `.sid`'s start song),
    `reloc.test.ts` (a copy over the screen, KERNAL LOAD in it, relocated with the screen as junk).
58. Barry Boomer Trapped Again (Onefile-top200 #8, TSJ, both D64s) did not unpack: Sindri peeled off the first Exomizer
    and the intro at `$c000`, then stopped in the second Exomizer at `$015d` (settled) and would have saved it, the
    decruncher's own start at `$013e` in a range without `$0100`. The intro waits 11 s (a countdown in its main loop
    that waits for the raster), carried by the drive's motor patience (10 s); the decruncher started 1.3 s after that
    patience ended, and its first 88 instructions rebuild tables the first run left with the same values, so nothing
    was fresh. A new layer was progress only at the end of the window (a third of the settle time) it started in,
    while the settle check runs at every check: it fired 0.17 s into the layer. Now the run is not settled while the
    layer is not the one that made progress last (`cur !== progressLayer`), so the window ends first and the new layer
    counts. Measured old against new on 870 archive programs (Onefile-top200, 250 of Onefile-year-top20, 120 Top200
    disks, 300 CSDB intros): 868 the same, and two get further, Barry Boomer (`$0400-$ff3f` from `$9ca0`) and La
    Alumbrada (Onefile-top200 #43, settled in Exomizer 3 at `$016f` 1.5 s after RETURN was let go; now `$0400-$cdb2`
    from `$c000`); both are byte for byte unp64's in the range unp64 saves and run in VICE. Without its disk Barry
    Boomer's PRG still stops in the intro: a countdown that reads `$d011` is not a wait for time. Test:
    `unpack.test.ts` (a jump into copied code 1.5 s after a key was let go, the screen off so the delay is exact).
59. Para-Protect (spec 13.5o; the analysis is `docs/paraprotect.md`) is new. Bangkok Knights (System 3, G64) stopped
    in Sindri on a JAM at `$033c` after 45 instructions. Its boot loads at `$00ae`, over LOAD's pointer and the STOP
    vector, and the KERNAL's serial LOAD calls STOP before every byte after the first: from `$033b` on the boot's code
    decodes each byte as it comes in. Sindri stored a disk's first file all at once. Now it stores it a byte at a time
    with the STOP vector called as the KERNAL calls it (`diskLoadOn`, as `tapeLoadOn` does for a tape; `$ae/$af` kept
    in RAM, the call coming back to `$f4fc`, none after the last byte). Bangkok Knights then loads to its game. Old
    against new on 200 random archive disks: 199 the same, and Planet Golf Extras (Triad), whose boot starts itself
    from the STOP vector, gets further. The disk: the drive code is read in stages from track 18 (an M-E command whose
    bytes are a DOS job). One stage wipes itself with DOS ROM bytes and runs `$c029` (`TAX` + `BRK` on a 1541, `JMP
    $c000` on a 1541-II: VICE's default drive resets and the game crashes). Its loader takes requests (pages, track,
    sector) and reads the data block after each header whatever its first byte; Bangkok Knights marks them with the
    sector's number, which the DOS cannot read. It goes 8 sectors on, with the DOS's counts or a table of its own, and
    the boot's table names the requests. The game reads a page from 40/14 itself, and a directory of its own on 11/0
    (18 files) whose data blocks follow their headers with no SYNC. `readParaProtectDisk` reads all of it: the boot
    decoded on Sindri's `Cpu`, the table, the files, pages past track 35 (their load address from their own calls),
    and the game's directory. The Para-Protect tab (open, add, Export, Save files…, Copy list), an Explorer line,
    `mimir disks`, and `paraprotect` in `loaders.ts`. The archive's eight Para-Protect disks: every request Sindri made
    on the seven that load is byte for byte what the reader gives. Buggy Boy's image has three bad sectors, and Sindri's
    drive gets `$c0` pages for `$ce` there: a race in the boot, not in Sindri. The send table at `$0092-$00a1` ends on
    the KERNAL's jiffy clock, and the boot copies it before its SEI; an IRQ in that window sees a clock past 24 hours
    and clears `$a0-$a2`, so nibbles `$e` and `$f` go as 0. VICE does the same with its start moved
    (`-keybuf-delay 12`). Tests: `paraprotect.test.ts` (own disks, no code of Paranoid's), Sindri's `g64.test.ts`.
60. Music with no jump table (spec 8.6, 5.8c): Bomb Jack (Elite, Preservers' D64, unpacked with Sindri) gave two music
    blocks and neither played its music. Its IRQ calls play at `$7448`, and the game starts each of its five songs
    with a routine of its own (`$08f1`, `$08ff`, `$090e`, `$092c`, `$093b`: the song's set-up at `$8400`… and a copy of
    its pointers to `$7e2f`). The analysis knew players by their JMP tables only and took a `JMP` inside play
    (`$7735`, silent: its variables were outside the block) and one in the sound effects (`$7ec3`). Now a routine the
    IRQ calls that writes 8 SID registers or more, and is no table's, is play; the program's routines that write what
    it reads are run as init, and those that play notes that can be heard are its songs (`MusicInfo.songs`: the
    routine, and the bytes it leaves for play). Where the block plays, a routine next to it writes song A's bytes
    (`musicPlayData(…, songs)`; with bytes under a ROM, play is called with `$01 = $35`), so the block plays alone in
    VICE and DeepSID: `$73a0-$96e5`, five songs, keys 1-5. `runPlayer()` gives what init left (`state`) and the notes
    that can be heard (`heard`). Old against new on 444 programs unpacked with Sindri: 431 the same, 13 changed, all
    played in VICE; none plays worse, 12 play where they did not (spec 8.6 has the list), time within noise. Tests:
    `test/music.test.ts` (a player with no table and two songs; a routine that starts a sound effect only).
61. Disk-Speed (spec 13.5p; the analysis is `docs/diskspeed.md`) is new: Morse Technology's copy protection and loader
    on Elite (Firebird) and Fighter Pilot (Digital Integration). Elite's G64 stopped in Sindri at `$044a`, waiting for
    the drive. The boot (`GAME`, 3 blocks at `$0308` over the KERNAL's vectors) decodes itself and sends `B-E 2 0 14 0`;
    that drive code has the DOS read 14/3 and 14/14, whose wrong data checksums give status `$05`, the key for the next
    stage (36/11 and 36/1, which it reads itself). That stage calls itself at `$2303` and `$234e`: the 1541 decodes
    A15 and A10-A12 only, so its RAM and VIAs are there again at `$2000`, `$4000` and `$6000`, and Sindri gave open bus.
    Sindri's drive now mirrors them (`drive.ts`), and Elite loads to its game (`$886f`), Fighter Pilot to `$0c00`. Old
    against new on 297 random disks of `Games` and `Demos`: four touch `$2000-$7fff` in the drive (BeachHead II from
    Bitnappers, Hoaxagon, Seaworld, Panda Lovers), and all four give the same layers and saved bytes as before. The
    stage reads a table from 14/4 (files: load address, bytes of the last sector, pages, checksum; the start; names
    from `$60`) and sends the files from 14/15 on, 11 sectors on, the next track down at sector 0, every byte inverted
    on the disk. `readDiskSpeedDisk` follows the code on the disk (the boot run on Sindri's `Cpu` for its B-E and its
    call between files, both drive stages instruction by instruction), takes the key from the image's error bytes or,
    on a copy without them, from the next stage's first `JMP`, and checks each file's sum. The Disk-Speed tab (open,
    add, Export, Save files…, Copy list), an Explorer line, `mimir disks`, and `diskspeed` in `loaders.ts`. 139 036
    game disks scanned: four have it (the two G64s, two German Elite D64s with error bytes), all sums right. Elite's
    52 254 bytes the C64 side stored in Sindri, and its RAM in VICE at `$0346` and `$ce27`, are the reader's byte for
    byte. Tests: `diskspeed.test.ts` (own disks, no code of Morse's), Sindri's `drive.test.ts` (the mirror).
62. Elite's files from the Disk-Speed tab looked packed (2NDBIT 71 % and 3RDBIT 80 % high entropy, FILE1 "may be"),
    and Unpack on them found nothing: 2NDBIT from `$6a00` stops in a JAM at `$6aa6`, the others BRK to READY. They are
    not packed by a packer: the game decodes 2NDBIT and 3RDBIT itself (`$1d22`, once all five files are in), and FILE1
    moves itself (`$7596`). A file opened from the tab now carries the disk and its boot file (`UnpackDiskBoot`, the
    last argument of `unpackPrg`), and one that does not unpack alone and is not "not packed" is run from the boot, as
    a tape's turbo file is (spec 13.5f): `BootRun.from = 'disk'`, `after` the first layer once the layers before had
    written or (after the boot's own layer 0) run more than half of the file. All five give the game, `$0308-$ffff`
    from `$886f` with `$01 = $3c`; Fighter Pilot's three "not packed"; the German Elite its game at `$8ed3`. Sindri's
    save left out the decoder's IRQ/NMI vectors at `$fffa-$ffff` (a six-byte part far from the rest), and the game
    starts with the KERNAL out: `saveRange` now keeps them when `$01`'s HIRAM is low (spec 8.11b). Old against new on
    696 programs: 4 saves change, each with a real handler where the vectors point. The saved game is VICE's RAM at
    `$886f` but does not start alone: OVER and the game's init set the VIC bank, bitmap mode, the raster IRQ and turn
    the CIA IRQs off, and a PRG has no I/O state (`docs/diskspeed.md`). Tests: core `sindri.test.ts` (an own disk whose
    boot loads an encrypted file and decodes it), Sindri `unpack.test.ts` (the vectors with `$35` and `$37`).
63. A program Sindri saves starts in the I/O it started in (spec 8.11b, 13.2, 13.2b). Elite's unpacked game, started
    at `$886f` from a C64 at READY, ran its raster handler on a screen of garbage: OVER had turned the CIAs' interrupts
    off and picked VIC bank 1, the game's init had set bitmap mode, the raster interrupt and the colour RAM, and a PRG
    holds none of that. Sindri (`io.ts`) now takes the VIC's registers, the CIAs' masks, timer latches, control and
    ports, the SID's filter and volume and the colour RAM when each layer starts, against READY's, and saves the
    difference as steps from READY (`Saved.io`: masks off first, the registers, the acknowledgements, the interrupts
    the program has last; the I flag; the colour RAM as 1000 hex digits). Unpack keeps it with the start
    (`Project.entryIo`), Sindri's next run from the start sets it (`UnpackOptions.io`), and Build & Run starts such a
    program from the monitor through a routine that sets it (`startCode`: SEI, the steps, VIC registers from a table
    when six or more, `$01`, CLI only if interrupts were on, the jump; at `$02a7` or in the stack page,
    `startCodeAt`), the colour RAM written by the monitor in `bank io`. The debuggers' start code sets the registers
    too, not the colour RAM. Elite now shows its title screen in VICE from Build & Run (the re-assembled game, the
    disk in drive 8) as when loaded from the disk; without the colour RAM the frame's top line was light blue.
    696 programs: 267 of 562 saved start in I/O of their own (median one step: the border a decruncher flashed; 132
    with their own colour RAM, 32 in another VIC bank); run again from their start, 227 settle with and without it,
    39 neither, one (Happy Fathers Day) takes Sindri's SPACE with the screen off and resets, as it does on SPACE.
    Tests: Sindri `unpack.test.ts` (saved and restarted, both ROM modes), core `vice.integration.test.ts` (the
    routine's bytes, the monitor script, and real VICE: four starts exit $42, without the I/O it does not),
    `sindri.test.ts` (`fixtures/prg/start-io.prg`), e2e (Unpack, the Program start card, Build & Run's monitor file).
64. Graphics → Animations is gone (it was entry 52's view; one demo used it): the view (`AnimGfx.tsx`,
    `lib/animview.ts`), its settings, the animated GIF writer (`util/gif.ts`), the drawing of frames in core and the
    Spindle tab's *Open job N*. What stays is the recognition (spec 13.5b): `findPetsciiAnims` still finds the player
    and reads where each frame starts and ends (not the screens they leave), and the Spindle script tab says which
    job plays a PETSCII animation and labels every file that holds an animation's frames *animation*, this kind and
    entry 53's (`lib/storeanim.ts`: `spinPetsciiAnims`, `chunkAnimData`). A file of a PETSCII animation's stream
    opened from the tab is treated as entry 53's are: no Sindri run, no packing verdict, the bar above the listing
    and the *Animation data* card. Saved Graphics settings with the view picked open on Characters.
65. A tape's other side is read backwards where this side is blank (spec 13.5e). Preservers' *Ik+ system 3.tap* had
    a KERNAL boot, a Novaload copy of the game (an Action Replay backup packed with SuperCrunch) and then 122 s of
    "turbo" no format read. Read forwards its bytes were 6502 code in reverse order, and every 257 bytes XORed to 0:
    the stretch is the cassette's side B heard last pulse first, a Cyberload LOAD-by-name file "M" ($0200, $be00
    bytes) with its pilot and header at the tape's end, 109 of its 190 blocks before side A's recording covers it
    (the five nearest it with a bit wrong each). `backwardsFiles` reads each unknown stretch through `backwardsPulses`
    with `cyberNamedFiles`, whose new `cut` keeps a file the stretch ends in as far as its whole blocks go (two have to
    check; forwards such a file is still not taken); the files take their pulses from the stretch, `TapeFile.backwards`
    marks them (`◂` in the Explorer, *other side ◂* in the Tape tab), `tapeBoot` gives them no boot file and Sindri
    runs them without the tape. Only Cyberload's files are read backwards: with every format, Freeload took 64 bytes
    of Rockin Roll's music for a file. Old against new on 1 931 tapes: only IK+ changed (unknown stretches 8 912 to
    8 911). Tests in `test/tap.test.ts` (a file cut short, a whole one, a forward one cut short), fixture
    `fixtures/tap/other-side-demo.tap` (`otherSideDemoTape`), an e2e test that inserts it.
66. Burner (Mastertronic's tape loader, TAPClean's name) is read (spec 13.5e). Domark's Star Wars was a KERNAL boot and
    six stretches of unknown turbo data, grey in the Explorer. The boot file ($02a7, started through $0302) turns its
    `jmp $03a2` into `jmp $0351` (`lsr $02c8`) and decrypts the tape header from $0351 with the bytes at $0308 and $0317
    ($a7 ^ $fe = $59); the loader starts CIA2's timer A one shot from $0180 at each FLAG pulse (a 1 if it ran out),
    finds the pilot bit by bit, then reads whole bytes: pilot, sync, start, end, data, no sum, then as many files as
    `$03bb` says and RUNs the BASIC program (the boot's $02f0) or jumps to what it pushed. Pilot, sync and bit order
    differ per tape and are read from the decrypted loader where TAPClean reads them (`burnerLoader`: cmp #pilot at
    header offset $88, cmp #sync at $93, rol/ror at $83); `burnerFiles` reads only after such a boot, needs 16 pilot
    bytes (Star Wars has 208) and its files take their pulses from every other format. On the archive's 1 935 tapes
    (C64Tapes-org, Preservers) 100 have a Burner boot, all the same loader (87 boots pilot $e3, sync $ed, lowest bit
    first; 12 $61/$de; the rest one of a kind), two kinds of boot (59 hide the decrypt loop among skipped bytes):
    607 files on 98 tapes, unknown stretches 8 911 to 8 566, tapes with none left 1 144 to 1 241, no other format's
    file changed. Sindri ran the 98 tapes (each `sta (zp),y` logged): on 88 the loaders load every file, and 560 of the
    607 files are stored byte for byte as the reader has them (Star Wars' 65 823 bytes, both halves, in order); the
    other ten wait in the program before the tape's next part (Jungle Story's "PRESS A KEY TO CONTINUE" before the
    second game; Eureka's games; Heist, whose boot has no data block on the image). The analysis names it (`burner` in loaders.ts: the boot's decrypt loop, both kinds; the decrypted loader's
    pilot wait), 120 of 121 boots (Heist's tape has no data block for its boot). Tests in `test/tap.test.ts` and
    `test/loaders.test.ts`, fixture `fixtures/tap/burner-demo.tap` (`burnerDemoTape`: only the bytes the reader takes
    from the loader, encrypted), an e2e test that inserts it.
67. Ocean's own tape loader (TAPClean's Ocean/Imagine) is read (spec 13.5e). Rambo (Ocean) was a KERNAL boot and the
    rest of the tape unknown turbo data. The boot loads over the vectors from $0316, starts through CHRIN at READY and
    copies $0400-$06ff, its loader, to $4000: an IRQ on the FLAG line starts CIA2's timer A again from $03e0 at each pulse
    and takes bit 1 of its high byte (`eor #$02 / lsr / lsr / ror`), the lowest bit first; a pilot of 0 bits, a 1, $aa,
    then blocks back to back: a flag byte (border, picture, music; bit 0: into the I/O), the page, 256 bytes, no sum, up
    to a page 0. The second kind (Arkanoid, Imagine: the loader in the zero page and the stack page) has no $aa; some
    tapes end with one byte over and over instead of the page 0 (Hyper Sports, Frankie: $02; The Neverending Story: $77,
    $97). `oceanFiles` makes files of blocks whose pages follow on (`file_<start>`, notes: pages, into the I/O, a later
    file loads over it). With no sum it needs a pilot of 3 000 zero bits, 16 blocks, half of them going on from the page
    before and zero bits after the page 0; Novaload's pages at the same 1 win (Racing Destruction Set has a pilot of
    4 348). On the 1 931 tapes of C64Tapes-org and Preservers: 457 files on 43 tapes, none with an error, unknown
    stretches 8 566 to 8 521, tapes with none left 1 241 to 1 284, no other format's file changed. Sindri ran the 39
    with a boot file (each `sta (zp),y` logged): on 37 the loader stores every byte the reader has, in order (Rambo's
    78 848 in 17 files); Highlander's parts 2-3 have boot files of their own, and the Preservers dump of Comic Bakery
    slips a bit at block 183 (the C64Tapes-org dump of it is whole). Two Sindri fixes on the way: the KERNAL's tape LOAD
    messages are printed by the ROM's own routines (`tapeMessages`, `kernalCall`), so READY. lands on row 14 as in VICE,
    not on row 8 over Rambo's copied main loop (the game never started), Ping Pong's (it restarted its loader up to 500
    layers) and Hyper Sports' (a JAM at $033f); and the cassette motor runs while bit 5 of the 6510 port is an input
    (VICE's `$00 & $01` rule: Hyper Sports, Imagine, sets $00 = $07, $01 = $25); the tape stands still while the
    messages are printed (moving, Space Crusade's boot started 49 pulses later and its loader read its header wrong).
    Old against new Sindri on the first KERNAL program of each tape (1 778): 1 753 as before, 14 get further (Rambo ×4,
    Ping Pong ×3, The Neverending Story, Hyper Sports, Rambo III side 2 ×2 reach their games; Dominion, Fire Ant,
    Frogger 64), four no longer end in a JAM or a reset, seven save the same program or settle elsewhere after other
    keys (Barbarian 2 and Ikari Warriors byte for byte with a layer fewer; SDI hits the time limit). The analysis names it
    (`ocean` in loaders.ts: the IRQ's bit reading, both kinds) on all 41 boot files of the 39 tapes and on none of the
    other 2 391 KERNAL programs. Tests in `test/tap.test.ts`, `test/loaders.test.ts`, Sindri's `test/tape.test.ts` (the
    screen rows as VICE has them), fixture `fixtures/tap/ocean-demo.tap` (`oceanDemoTape`), an e2e test that inserts it.
68. Sindri prints the KERNAL's messages for the LOAD at the prompt from a disk too, and for a file alone (spec 13.5f):
    `diskMessages` in session.ts runs the ROM's `$f5af` (SEARCHING FOR and the name LOAD was given: the file's name on
    the disk that Sindri puts at the top of string space, `*` without one) and `$f5d2` (LOADING) through `kernalCall`
    before the file's bytes go in, as the serial LOAD prints them (direct mode only), with the real ROMs only. READY.
    now lands on row 10 and RUN or SYS on row 11, as VICE has them after `LOAD"*",8,1` (autostart of a D64 or a PRG, and
    typed with `-keybuf`: LOAD 6, SEARCHING FOR 8, LOADING 9; checked with x64sc's remote monitor, `bsave` of
    $0400-$07e7 at the program's start), not on rows 8 and 9. `putBack` already restores what READY. and SYS write over
    for an entry start; its test moved to rows 10 and 11. Old against new Sindri on 626 programs (Onefile-top200, the
    first program of 174 Games/CSDB/Top200 and 200 Games/C64com D64s with the disk, 52 intros and demos that load over
    rows 8-11): 580 the same (416 settle on another instruction of the same wait), no unpack gained or lost, no real
    program's layers changed; 29 save the screen rows as a C64 has them (Color Buster's rows 10-11 byte for byte as in
    VICE, row 8 with the file's name where VICE's autostart has `*`), 12 differ in a few time-dependent bytes (music,
    counters, how far the drive got), Gold Quest 6 (BASIC, started through a vector) saves from $0314 instead of
    $0546, 7 Cities of Gold differs at $4000-$5fff (old and new Sindri both differ from VICE there as much), and three
    data files from The Other Lines' source that load at $0000 crash differently. Test in Sindri's
    `test/drive.test.ts` (the rows for a BASIC program and a machine-code file on a disk, and a file alone).
69. That LOAD also leaves the zero page as the KERNAL's serial LOAD does (spec 13.5f): `serialLoadZp` in session.ts
    sets `$b9` to $60 (the KERNAL's `$f4c4`, never put back; Sindri left the 1 of `LOAD"name",8,1`), shifts `$94` and
    `$a3` as sending the name does ($40 both after boot), sets `$95` to $ff and `$a4` to the load address's high byte;
    `fileBytes(true)` puts each byte in `$a4` before it stores it (ACPTR) and `$95` back to $ff at the end (UNTALK,
    CLOSE). Checked against x64sc's RAM at the program's start (autostart of a D64 and of a PRG, `LOAD"name",8` typed
    with `-keybuf`, with `-drive8truedrive +trapdevice8` and without): these bytes match now. Still different then:
    BASIC's leftovers from a typed `LOAD"name",8,1` (item 70), the RETURN Sindri presses in the matrix (`$c5`, `$cb`,
    `$f5/$f6`, `$028c`) and timing. Old against new
    on the same 626 programs: 618 the same byte for byte; 8 save the same program with a copy of the zero page that now
    has these bytes (Rodents in the Attic's at $0f00 as VICE has it). Tests: `test/drive.test.ts` (the bytes at the
    start, from a disk and for a file alone), `test/g64.test.ts` (`$a4` when LOAD calls the STOP vector).
70. Sindri types the LOAD line as VICE does (spec 13.5f): `typeLoad` in session.ts, after `attachDrive` (the name comes
    from the disk), types `LOAD"name",8,1` with the file's name on the disk (`*` for a file alone or one the disk does
    not have, as VICE's autostart of a D64; `LOAD` for a tape), ten keys at a time into the keyboard buffer as the
    screen editor takes them (`feedKeys`, from the READY_WAITS trap; VICE's kbdbuf does the same). BASIC then sets `$ba`,
    `$b9` (1, made $60 by item 69), `$b8`, `$49`, `$b7`, `$bb/$bc`, copies the name to `$a000-len` and leaves the rest of
    the line in the input buffer; the `$f4a5` trap no longer plants the name but records what BASIC left (`loadName`),
    putting back who wrote those bytes when (`nameBefore`), so a saved program gets what was there as before. A name
    byte that typing does not give back is typed as `?` (`TYPED_BACK`, found by typing all 256 between two letters:
    `$00`, `$0d`, `$14`, `$22`, `$60-$7f`, `$83`, `$8d`, `$de`, `$e0-$fe`). After `LOAD"MY PROGRAM",8,1` the screen and
    $0002-$03ff at the program's start are VICE's (`-keybuf`, with true drive emulation and without) but for the jiffy
    clock, the cursor blink and RETURN in the matrix. `diskMessages` lost its no-name branch. Old (item 69, `LOAD` typed)
    against new on the same 626 programs: 597 the same (404 settle on another instruction of the same wait), no unpack
    gained or lost, no layers changed; 29 save other bytes: 11 the typed line on row 6, 12 a zero-page copy with BASIC's
    bytes (Rodents' as VICE but for the jiffy clock and the name: VICE's PRG autostart types the file's name, Sindri
    `*`), Bone Made It ×2 a copy of the name's `*`, 3 time-dependent bytes (Forester, Adventure Construction Set, Hit
    and Run Baseball), 7 Cities of Gold in $4000-$5fff as before. Tests: `test/drive.test.ts` (row 6 for a disk and a
    file alone, BASIC's bytes and the input buffer as VICE's, a name with a lowercase letter and a DEL typed as `?`).
71. Rambo's music plays (spec 8.6, 5.8d): both tunes on Rambo's tape were found and neither played, in VICE or DeepSID.
    The game's (`file_8000`) is Martin Galway's player, which the program calls with a command in A: `jsr $8100` jumps
    through a table by A, `lda #3` starts the title tune, `lda #0` once a frame from the main loop plays it; the
    analysis took a JMP pair inside it (`$8715`, 0 notes). `commandPlayers()` in music.ts: a routine called with three
    numbers or more in A (all below 64), whose code writes 8 SID registers, is run with each number from 0 up as init
    and one of those it is called with as play; the songs are the numbers that start more than 8 notes, one of them 30
    in a minute (`MusicInfo.commands`), and such a player ranks above the tables (after Sindri, an IRQ reaches a JMP
    pair in its play code). The loading tune (the first `file_2000`) has its table the other way round, `JMP play /
    JMP init / JMP busy`: when no entry plays after the first as init, each later JMP is tried as init with the first
    as play (not one the first's code reaches: an init that calls play). It also never writes `$d418`, which the boot
    sets, so the player's PRG (which zeroes the SID) and DeepSID played it at volume 0: a block whose run never writes
    the volume (`PlayerRun.mask`) gets `MusicInfo.volume`, what the program stores there most, else `$0f`.
    `musicPlayData(…, { commands, volume })` puts routines next to the block: init that calls the routine with song A's
    A/X/Y from three tables and play with the frame's (`MusicPlayData.commands`), and `lda #v / sta $d418 / jmp init`
    (`.volume`; `pha`/`pla` around it since item 72); `runPlayer` takes `playRegs`. The inspector, the play toasts and
    `tune.plays.routine` in scripts say so. Old against new on 438 programs unpacked with Sindri (CSDB Top200 games, Preservers' disks, Onefile-top200, the
    43 Ocean-loader tapes) and the 498 files of those tapes alone: 891 the same, 45 changed; all 62 blocks played in
    VICE with both (WAV RMS): 24 play where they were silent, none worse, 35 the same (sound effects silent with both);
    Platoon's table moves to `$1000` (RMS 200 → 3 300). 30 get a volume (Yie Ar Kung-Fu, The Great Escape, Gunship, Top
    Gun …). Time +2.5 % in all, about +0.4 s the first time a command player is found. Tests: `test/music.test.ts` (a
    command player with two songs and an effect, numbers it is not called with, effects only, fewer than three
    numbers; a JMP play-first table without the volume, with the program's and alone; `fixtures/prg/command-tune.prg`),
    e2e *a player the program calls with a command in A …* (the inspector, the toasts, the routines in the PRG).
72. Music blocks whose analysis run plays but VICE was silent (spec 8.6): Sindri-unpacked Yie Ar Kung-Fu (`$8070`, 3 002
    notes in the run), The Great Escape (`$9418`), Dig Dug +6DH (`$0d2e`, 4 540 notes) and New 30 Years Low Resolution
    (`$0e6e`), silent with the core before and after item 71. Three causes. (1) **Bytes outside the block**: Yie Ar
    Kung-Fu's player reads tables at `$8d5b-$8d60` and its song at `$8f4d-$8f8a` (through `$16`), past the game's own
    code from `$82d4` where the block stops; the tape's `file_8070` alone has no traced code there and its block runs to
    `$9fff`. A player that plays with its init now gets `MusicInfo.reads`: the bytes outside the block its run used
    before writing them (not the stack, `$0314-$0319`, the I/O area, the CPU vectors or bytes no file loads; at most
    4 096). `musicPlayData(…, { reads })` puts a routine next to the block (`MusicPlayData.reads`) that keeps A and X in
    its own `lda #`/`ldx #`, copies each run of six bytes or more from its values after the routine
    (`ldx #n / lda v-1,x / sta at-1,x / dex / bne`), stores the shorter ones, and jumps to init (with some under a ROM:
    init and play through `$01 = $35` routines); `busy` keeps the driver off them and `alone` counts them. A player with no
    table keeps them in its songs' `state` as before, a snapshot's in `resume`. (2) **An IRQ chain set through the
    registers**: Dig Dug's raster IRQs end in `lda #$ba / ldx #$59 / ldy #$42 / jmp $429f`, which stores them in `$d012`,
    `$fffe` and `$ffff`; the trace finds only the first handler, so `$4259`, which calls play `$0d21`, was unknown and the
    analysis took `$0d2e` (`jmp $0f25`, the jump to the third voice inside play) with the player's three `$ff` variables
    at `$0d31` as play code: `isc $ffff,x` with X = 0 in the run, but in VICE X = 2 incremented `$01` to `$38` (all RAM)
    and the SID writes went to memory. `fromIrq()` now follows such chains (`chainedHandlers()`: a JMP or JSR in IRQ code
    with A/X/Y set right before it, `regsAtCall()`, into straight code that stores them in both bytes of a vector; eight
    rounds) and decodes the new handlers' code; 5.8c takes play from that code even where the trace did not decode it.
    Dig Dug: play `$0d21`, init `$0d48`. (3) **Not music**: New 30 Years' `$0e6e` plots into a charset under the I/O area
    (`sta $d040,y`, `sta $d2c5,y`, `sta $d400,y`-`sta $d407,y`, 184 addresses in `$d000-$d7ff`), which the run folded onto
    the SID's registers and counted as notes. `runPlayer` now counts registers and notes only at `$d400-$d41f`, and code
    with two stores or more (`sta`/`stx`/`sty`) that can only reach the VIC's mirrors `$d040-$d3ff` is no player
    (`mirrorStores()`, for tables run or judged, 5.8c and 5.8d). Not the SID's mirrors: The Tuneful Eight writes a second
    SID at `$d420`, and players write `sta $d3fb,y` with Y from 5; a first version that counted those lost Galway's
    players (Rambo, Yie Ar Kung-Fu, The Great Escape) and The Tuneful Eight's.
    The demo's tune (`$ac00`, the `.sid` beside it) is unpacked by the demo where Sindri does not get to. Fixed on the
    way: item 71's volume routine did `lda #v / sta $d418 / jmp init`, giving init the volume in A instead of the song;
    now `pha / … / pla` (the reads routine first did the same, and Yeti Mountain went silent with song `$78`). Old
    against new on 771 programs and files (379 unpacked with Sindri: CSDB Top200 games, every third Preservers disk,
    Onefile-top200, the 43 Ocean-loader tapes; their 388 tape files alone; the four examples): 715 the same, 56 changed,
    only Dig Dug's and New 30 Years' blocks moved; all 70 blocks in them played in VICE with both (WAV RMS): 15 play where
    they were silent (Yie Ar Kung-Fu ×3, The Great Escape ×2, Dig Dug ×2, Hyper Sports' `$2003` ×3, The Tuneful Eight,
    Castle Shadowgate, Robot Not Human, Listen to Your Eyes, Arkanoid), none worse, 20 the same, 35 silent with both
    (sound effects, JMP pairs inside players). Time the same (−1.7 %, median −2 ms). Tests: `test/music.test.ts` (a song past a routine of the program's: `reads`, the routine's bytes,
    41 notes alone and 0 without, short runs and a byte under the KERNAL; the song in A and X through the reads and
    volume routines; play in an IRQ chained through `ldx`/`ldy` and a vector routine; a charset plotter is no player, a
    stereo player and `sta $d3fc,x` are, mirror writes not counted), e2e: the volume routine's bytes.
73. A table that is a part of a player found before it (spec 8.6): Hyper Sports (Ocean's tapes, `file_2000`, and
    unpacked) had Galway's player `$2003-$24da` (RMS 2 260 in VICE) and three silent blocks, `$24e7-$2834` (init
    `$2687`), `$284d-$2b80` (init `$2927`) and `$2b8b-$3fff`: JMPs in the middle of the player's own commands, which the
    trace does not reach (`ldx #$05 / jmp $26ab` at `$2685`, the next command's code after the JMP). `$26ab` does
    `jmp $22a7`, into the player at `$2003`, so the run of `$2687` as init and `$268a` as play played that player (150
    notes in 3 s) and nothing like music in VICE. The order loop in `detectMusic()` already skipped a table whose code
    (`sub`) reaches into a player found after it; now also into one found before it (`m.end <= a`) when that player
    plays in its run (`m.run`): a player that plays nothing in its own run can have a table that is the way to play it,
    one of the program's routines that sets it up (Xmas Live 2025's `$fe41`, which plays `$1003-$253a` through 4 849
    bytes of the program; Arkanoid's `$2eed`), and those stay. Measured on the same 771 programs and files, HEAD against
    new: 759 the same, 12 changed, only tables gone (no block moved, none new); all 21 blocks in them played in VICE: the
    ones gone are silent (Hyper Sports' `$2687`, `$2927`, `$2b8b` in two tape files and two unpacked games, Green Beret's
    `$e859` ×2, `$a6c0` in Imagine's tape's second copy of the player at `$a000`, whose block `$a025` it touched: now
    `$a025-$a5f7`, silent with both) or sound effects (Yie Ar Kung-Fu's `$890c` ×3, the game's `jsr $890f` each frame, 3
    notes in 60 s; Ooze The Escape's `$329d`, 4 notes). Yie Ar Kung-Fu's tune on the tape (`file_8070`) no longer has the
    effects' code in its block (`$8070-$82e5`, not `$8070-$9fff`) and plays the same (RMS 3 844). Time the same (−1.3 %,
    median −1 ms). A first version without `m.run` also dropped Xmas Live's and Arkanoid's, whose players play nothing
    in their runs. Tests: `test/music.test.ts` (a command past the song with `ldx #5 / jmp cmd` into the middle of the
    player's init: its run plays the song, but it is no block; with a player that plays nothing in its run it is found
    and its block joins the player's).
74. Routine names from what the code does (`Settings.nameRoutines`, on by default, spec 8.9b,
    `packages/core/src/analyze/names.ts`) are new: a routine nobody named (`sub_`, `fx_`, `code_`, `ran_`) whose code
    plainly does one thing is `clear_screen`, `copy_mem`, `wait_raster`, `setup_irq` … (`LabelInfo.why` says why,
    `plain` is the address name it falls back to where the user gives the name to another address), and music written
    as bytes gets `music_init` and `music_play`. The differential test runs with it off. On the same 1 000 programs as
    spec 8.11h, 1 078 of 21 028 routine starts with an address name get one (5.1 %); 4 of 260 hand-checked names were
    wrong, all fixed, and none of 60 on the final rules. Tests: `test/routine-names.test.ts`, e2e
    `routine-names.spec.ts`.

75. Mimir's own SID player (spec 8.6, `Settings.musicPlayer` = `'mimir'`, what the setting comes with): a place to play music blocks, the
    library's tunes and a script's `sid.play`, in a window of the app, with no VICE and no internet. `TunePlayer`
    (`packages/core/src/c64/tune-player.ts`) runs the PRG VICE gets (`sidPlayer()`: the driver and the block's bytes)
    in a bare Sindri `C64` and gives the SID's writes to `SidChip`; with no ROM files it uses Sindri's stand-ins, with
    VICE set its ROMs. `SidPlayer.marks` are the driver's addresses the player goes by: `start` (the driver's own start
    is run unheard up to it) and `call`/`back` round `jsr play` (the raster time of play). In the app the tune's C64
    runs in a worker (`src/workers/sid-player.worker.ts`) and an AudioWorklet (`src/workers/sid-out.worklet.js`, plain
    JavaScript: the page's CSP) asks it for samples over a `MessageChannel` of their own, so the sound does not go
    through the window's thread; `src/lib/sid-player.ts` is the store and `components/SidPlayerWindow.tsx` the window.
    The worklet must be a file of its own in the build (`build.assetsInlineLimit` in `electron.vite.config.ts`): Vite
    makes a file that small a `data:` URL, which the CSP stops, and only the built app shows it.
    Two more things to know when changing it: a `Float32Array` posted with its buffer in the transfer list is empty
    afterwards in the worker (copy what the scope shows before), and the worker answers every request for samples,
    with none when it has no tune for that start (`gen`), or the worklet waits for ever. The renderer preview plays
    real sound: set a low volume (`localStorage` `kr.sidPlayer`) before trying it there; the e2e runs are muted.
    Tests: core `test/tune-player.test.ts`, `script-sid.test.ts`; e2e `app-build.spec.ts` (the window: time, voices,
    raster time, pause, songs, mute, the chip and the volume kept, minimised to a strip, the strip's place and the
    whole window's each kept). An e2e test that plays in
    VICE picks VICE first with `playMusicIn(page, 'vice')` (`e2e/helpers.ts`), before it gives the main process a
    `vicePath` of its own: the Settings dialog's Save writes the dialog's settings.
76. Playlists of the library's SIDs (spec 10.6) and the player's two tune arrows (8.6). A playlist is a name and
    tunes in order (`LibraryPlaylist`, `PlaylistTune { file, hash, song? }` in core `library.ts`, with the pure
    changes `addPlaylist`, `renamePlaylist`, `removePlaylist`, `addPlaylistTunes`, `movePlaylistTune`,
    `removePlaylistTune`); they are in `playlists.json` in the library's folder, a file of their own, since
    `library.json` is written whole at every change. `LibraryStore.read()` gives them in `LibraryListing.playlists`
    as the SIDs are now (`playlistsNow`: a file renamed by hand is found by its hash, one that is gone stays in its
    list), or null while another program holds the file: they are written whole, so none may be made of a listing that
    could not read them. `update()` and `remove()` of a .sid keep them in step, and `library:playlists` writes them
    all. An IPC request is an object, never a bare array (the preload's `invoke` refuses it: "expected an object
    argument"), so the request is `{ playlists }`. The window changes them through
    `useLibrary().editPlaylists(change)`, a queue: each change is given the playlists as they are when its turn comes.
    Changes worked out from what a component showed lost each other when three tunes were added quickly (the e2e test
    found it). The view is `components/LibraryPlaylists.tsx` (the Library tab's kind `'playlists'`). The player's list is
    `SidPlayerState.list` (`PlayerList` in `lib/player-tune.ts`, which has what needs no window: `tuneOfLibrary`,
    `playlistTunes`, `stepOf`; the tests' TypeScript project has no DOM, so a test cannot import
    `lib/sid-player.ts`); `sidPlayList` starts one, `sidStep` goes on in it, `sidPlay` of another tune drops it.
    The player goes on to the next tune by itself (`SidPlayerState.auto`, one of `AUTO_NEXT`; `nextDue` and
    `quietNow` in `lib/player-tune.ts`, asked in `told` at each state the worker sends): after the time picked, when
    the SID has been silent for `QUIET_SECONDS` of the tune's time, or `STOPPED_MS` after the tune stopped or failed
    (`afterStop`). A test whose tunes are silent (an rts for init and play) therefore sees them change after five
    seconds unless it picks *Next: by hand* first.
    The tune and a run of Mimir's C64 are not heard together (`soundRun` in `lib/c64-sound.ts`): each frame says
    whether the run is heard now (Sound on, 100%, and not `sidOverRun()`), and a change calls `sidGiveWay` (the
    tune pauses, `byRun`) or `sidRunOver` (it goes on `RUN_OVER_MS` later, unless a run is heard again before or the
    user paused it). The player's C64 button (`quietRuns`, `sidQuietRuns`) mutes the run instead while a tune
    plays; e2e `assembler.spec.ts`.
    The manual's picture `lib-playlists` writes its tunes and playlists into the profile's library in `prepare`.
    Tests: core `test/library.test.ts`, desktop `test/main.test.ts`, `test/library.test.ts` and
    `test/library-store.test.ts` (the window's store on the main process's), e2e `library.spec.ts` (the player's window
    is dragged off the playlist first: where it comes at first it covers the playlist's buttons). A file or a folder is
    held in them as another program holds it with `openSync(path, O_RDONLY | 0x10000000)`, libuv's O_EXLOCK, which
    Node has no name for: what reads it gets EBUSY until it is closed.
77. The sound of Mimir's C64 played (spec 13.2m): `lib/c64-sound.ts` hands each animation frame's samples to an
    AudioWorklet (`src/workers/c64-out.worklet.js`, plain JavaScript and a module, built as a file of its own as the
    SID player's is), which plays them as one stream (`C64Stream`, exported for `test/c64-out.test.ts`; its types in
    `c64-out.worklet.d.ts`). Do not go back to an `AudioBufferSourceNode` a block started at its time: the output
    puts each at the sample frame the time rounds to, and joins lose or add a sample (clicks several times a second in
    a loud tone, Catch It's Basil part; a pure sine in blocks at the app's pace had 224 bad samples in 4.4 s). To
    look at what a run really plays, an e2e test can tap the worklet's `GainNode` with a `ScriptProcessorNode`
    (patch `AudioNode.prototype.connect` before Debug starts: the output opens 300 ms after the C64 screen shows).
78. Colour tables in the re-assembler's listing (spec 10, Färgtabeller i listningen): Mark as → Colour table is a table
    of kind `colors`, the kind the analysis gives one stored to the VIC's colour registers (so `markIdOf` says
    `colours` for both). `lib/colourlines.ts` puts a `GraphLine` with `colours` under the header (after `gfxListing`,
    before `graphListing`, which then gives it no graph); its row is `.row.k-colours`, not `.row.k-graph`, so tests
    that count graphs are not changed by the colour tables of the demo program. The `.byte` lines stay under the box:
    tests that pick cells of `colors_0939` keep working. The Assembler's Type leaves the choice out
    (`ASM_TYPE_CHOICES`): its Colours box does it there.
79. A program of a .d64 or .g64 opened from Files (spec 13.5u) mounts its disk: `read` with `disk: true` gives the
    image and the file's first sector (`ContainerItem.start`), and `diskPrograms` in `App.tsx` mounts it (or keeps
    the one in drive 8) and opens the programs through `fileOfDisk`, the part of `openFromDisk` that ties a file to
    its disk. The file is matched in the mounted disk by track and sector, not by its place in the list: core's
    `DiskEdit.files` and `readD64`'s files are two readings of the directory.
80. Scripts in series in a script block (spec 10.7, Skript i serie): `AsmScriptBlock.then` holds the scripts after
    the first (`// @then name`, `// @in input <- output`), `ScriptBlockJob.then` the same for a run, and
    `scriptBlockRun`'s callback is given a third argument, `step` (`BlockRunStep`): run `step.script` and ask it
    for `step.outputs`, never the job's own script and outputs. `scriptBlockJob` takes a `find` to look the
    series' scripts up; without it they count as missing. A block of one script must keep its head lines and its
    `@generated` sums byte for byte (the series' part is added to the sum only when there is one). In the desktop the
    lists of a series are called *Then 2*, *Then another* and so on, without the word Script: the e2e tests find the
    first script's list by `{ name: 'Script' }`. A graphics input named `before` (`GFX_BEFORE`) is a series' only:
    `gfxSourceInput` (what the Inspector gives the block's drawn graphics to) leaves it out, `gfxSeriesInput` takes
    it. The five sprite templates that draw get it, `join` and the kit's `joined` in `template()` of
    `sprite-anims.ts`, which rewrites the two lines that give their sprites (it throws when a body lacks them).
    The dialog's lists of a series (`seriesOptions` in `AsmScriptBlock.tsx`) have only the scripts that `carries`
    says can go on; the one a step stands at is kept in its list when it cannot. `anim_invert` (an `Anim` with
    `each`) gives a sprite for each sprite of its source and has no `frames`: tests that go through every
    animation's frames leave it out. `anim_mask` is another with `each`: two inputs of sprites, where `source`
    must stand before `mask` (the first gets the block's drawn sprite and the series' sprites). `chars_invert` (a `CharAnim` with `each`, its own kit `EACH`) and
    `bitmap_invert` (a `BitmapAnim` with `moves`, kit `MOVE`) are the same for chars and a bitmap; they pass
    `colorram` and `cycle` on. `chars_mask` and `bitmap_mask` stand beside them as `anim_mask` does; the three share
    `MASK_OP_IN` and `MASK_OP` of `anim-kit.ts`. The `mask` of the ones that invert is a word (spec 10.7, Masken är ett word): `rowMask(row)` in each
    body gives the high byte for the even rows and the low byte for the odd ones, a row being three bytes of a
    sprite and one byte of a char or of a bitmap's cell (`i & 7`), so `$aa55` is a checkerboard. An output of graphics whose type says neither multicolor nor hires is marked
    multicolor when the script ran with its input `multicolor` true (`outputText`); `blockChainMulticolor` gives
    that input `true` in the dialog when the graphics taken are multicolour by their type. A script put between two
    (spec 10.7, Ett skript mellan två; Before → the Between list, in the dialog and the Inspector) is wired as one
    put last there, and the script after it is given what `blockChainRetake` says (core): the dialog's `putStep`
    with `insert`, the Inspector's `then`/`thenTemplate` with `insert` (`gfxSeriesDo`). The dialog's Remove
    (`dropStep`) uses the same for what the next script took of the one taken out. An input with alternatives
    is a list in the three places a block's inputs are given (spec 10.7, Alternativ i en lista): `InputChoice.tsx`
    wraps the old field (its child, shown after Another value…), `blockChoices` gives a bool's two or the type's
    `choices` (`text of a|b`, `byte of 1|2`), `blockChoiceOf` which of them a written value is, and
    `BlockInputInfo.choices/choice/own` carry them to the Inspector (`AsmScriptIn`). The list keeps the field's
    aria-label, so an e2e test that typed in such an input (`getByRole('textbox', { name: 'Input join' })`) must
    use the combobox and `selectOption`; the type does not check a value against the list (`blockValue`), and
    types are compared without their choices where a value is kept under another script (`blockTypeBase`). A
    template whose input gets `of …` changes the declaration tests (`asm-script-blocks.test.ts`,
    `color-tables.test.ts`). A new template changes the counts in `script-templates-js/py.test.ts`,
    `app-build.spec.ts`, `app-scripts.spec.ts`, `assembler.spec.ts` and `script-series.spec.ts`.
81. Script blocks over MCP (spec 13.11, Skriptblock): `script_blocks` (read) and `script_block` (write) in core's
    `mcp-blocks.ts`, two of `MCP_TOOLS`. The tools are pure functions as the others; what only the
    Assembler's view knows goes over `useAsmLink`: `blockInfo()` (the blocks with their states and the scripts a
    block can call: the project's, the library's, the templates as `McpBlockScript`) and `blockRun(ask)`, which
    makes the job (`mcpBlockJob`) and runs the scripts with `runBlockScript` and writes nothing. `App.tsx`
    (`mcpBlocks`) turns the run into the change of one file (`mcpBlockPlan`, an `McpAsmWritePlan` of the whole
    new text, so the dialog and the write are `asm_write`'s: `McpApproveWrite` with `block`, `scriptDo`), adds the
    templates the block calls (`addBlockScript`) and answers (`mcpBlockAnswer`). `mcpBlockJob` mirrors the block's
    dialog (`AsmScriptBlock.tsx`): a series wired with `blockChainTakes`, `multicolor` from
    `blockChainMulticolor`, the labels kept when the last script changes (same name, or the only one of its kind:
    `outKind` is the dialog's `outClass`). A rule changed in one of the two is changed in the other. A new MCP tool
    changes the counts in core's `mcp.test.ts`, `mcp-script.test.ts`, `mcp-library.test.ts` and
    `mcp-blocks.test.ts`, the lists of write and act tools in `mcp-live.test.ts`, and e2e `mcp.spec.ts` (the names in
    order), `mcp-script.spec.ts`, `mcp-library.spec.ts`, `mcp-blocks.spec.ts`, `mcp-tracker.spec.ts` and `mcp-paint.spec.ts`.
82. Code colours (spec 13.1, Kodens färger): `lib/codecolors.ts` has the schemes (`CODE_PRESETS`, Mimir's `null` =
    the theme's; `MIMIR_DARK`/`MIMIR_LIGHT` must equal tokens.css, which `codecolors.test.ts` checks), the three own
    slots and `codeColorsOf`. The listing takes a scheme as CSS variables on `.listing` from a stylesheet `App.tsx`
    writes (`#mimir-code-colors`): the `--syn-*` of tokens.css and `--code-fg/-punct/-bg/-gutter/-note`, which the
    listing's rules read with the theme's colour as fallback (`.listing`, `.adr`, `.hex`, `.off`, `.syn-p`,
    `.cmt.user`, `.syn-comment.note`). A new coloured part of the listing should read one of them. Monaco has one
    theme for every editor: `monaco/theme.ts` reads the scheme from `useUi` and draws again on a change of
    `codeColors`. The page is `CodeColors.tsx` (classes `cc-*`), the `extra` of the Code colours page's section.
83. The window a script is chosen in (spec 10.7, Skriptväljaren): where the script block's dialog
    (`AsmScriptBlock.tsx`) and the Inspector's Script (`AsmBlockType.tsx`) had pull-down lists of every script and
    template, they have a `ScriptPickButton` that opens `ScriptPicker` (`components/ScriptPicker.tsx`, classes
    `spk-*`). The category of a script is not stored: core's `scriptCategory` (`script-category.ts`) reads it from
    the source each time (a line `@category`, else the first graphics output, the first graphics input, a word of
    the name, else other), with what the script does (`does`, `tag`) and why (`why`); `scriptSortCompare` is the
    order. `lib/scriptpick.ts` makes the rows (`ownPick`, `templatePick`, `scriptPickInfo` cached by the source)
    and the lists (`pickList`: tab, the templates' language, category, search; `pickStart`: where the window
    opens). A new place that offers scripts gives the window rows and takes a row back: it does not filter by
    category itself. When all the rows given are in one category (`pickOneKind`: a block of sprites) the window has
    no categories and no group headings; `openScriptPicker` in e2e allows for that. The Inspector gets its rows over `useAsmLink` (`blockScript.choices/starters/movers/
    moverStarters`, each with `row`), since only the Assembler's view knows the scripts. The window is a portal of
    its own over the dialog that opened it: `Modal.tsx` closes on Escape at the window, so the picker takes Escape
    in the capture phase and stops it, and reads what had the focus at its first drawing (in an effect the search
    field already has it). In e2e a script is chosen with `pickScript(button, 'Title · JavaScript')` and the window
    opened with `openScriptPicker(button, tab?, language?)` (helpers.ts); the button says the script in
    `data-value`, a row in `data-name`, `data-label`, `data-code` and `data-key`. Taking the script away is the
    ✕ button `No script`, a step of a series `Take step N out of the series`; a script put between two is the
    step's `Before`, which opens the window.
84. A block is asked about in the same way where it is made and where it is changed (spec 10.7, Samma val i Insert
    block och i inspektorn): `components/AsmGfxScript.tsx` has what both show of a block of graphics,
    `GfxScriptFields` (the script's button and window, its inputs, the series) and `CountStepper` (− n +). They
    only draw and ask: the Inspector (`AsmBlockType.tsx`) answers with requests to the Assembler's view, which
    changes the source and runs; Insert block (`AsmBlockDialog.tsx`) keeps the choices as state (`gfxKey`,
    `gfxIns`, `gfxThen`) and passes `typing`, so a value goes as it is typed. A choice added to one of the two
    belongs in the shared component, not in either file. The dialog wires a series for a block that is not in the
    source yet with `asmGfxSeries({ outs: [] }, …)` (only the block's output labels are read of it) and plays it
    with core's `scriptBlockSeries` (the series run without the block's lines being made); its runner may change
    the first script's inputs in place (the block's own graphics), and a later script that takes one takes it as
    it was run with. The block goes in with `AsmBlockInsert.script.then`, which `attachGfxScript`'s `more`
    wires on the block just wrapped. The dialog's own rows have their heads above their choices only inside
    `.ab-fields` (the main pane): the script block's and the comment's panes and the colour table's editor keep
    theirs. In e2e the dialog's script is chosen as the Inspector's is (`pickScript(dialog.getByRole('button',
    { name: 'Script', exact: true }), …)`), and how many sprites is the textbox `Sprites` in the group `Sprites
    in the block`, not `How many`.
85. Colours of kinds and steps (spec 10.7, Färg och steg): `lib/kindcolor.ts` has the colour of each kind of block
    (`kindColor`, `kindStyle` sets `--kind`), of each step of a block's scripts (`stepColor`, `STEP_COLORS`)
    and what an input's type is for its colour (`typeTone`). `GfxScriptFields` draws the scripts as a chain:
    `.gfs-step` (its colour in `--gfs`; `.gfs-head` with `.gfs-num`, `.gfs-title`, `.gfs-does`; `.gfs-body`),
    `.gfs-link` between two (`--gfs-a`, `--gfs-b`; `.gfs-link-add` before the last), `.gfs-step.gfs-add` for one
    more, `.gfs-off` with no script. The Then step keeps its class `insp-asm-then` and its group `Step N of the
    series`. Every colour is one of the theme's variables mixed with `color-mix`, never a hex of its own (the C64's
    strip beside Colours is the C64's palette), so the light theme follows. A new kind of block gets a line in
    `KIND`; a kind it does not know is grey. The script block's own dialog (`AsmScriptBlock.tsx`) draws the same chain
    with the exported `StepHead`, `StepLink`, `TypeWord`, `hue` and `hueFrom`; its fields are `.scb-port` (`wide`: the
    whole row), its outputs a step in the last script's colour. A change of the steps' look goes in the shared ones.
86. Colour tables and tables in the library (spec 10.6, Färgtabeller och tabeller): the kinds `colours` and `tables` of
    core `library.ts`, their files the bare bytes, what they are in `library.json` (`row`, `as`; `tidyLibraryTable`
    is the one place that says what is allowed). `library-tables.ts` has everything between a library table and a
    source (`libraryTableBlock` for Insert block, `libraryTableText` for the clipboard), so the two give the same lines.
    A draft of one has `table` (`TableDraft`: the program's bytes, the machine's, which is shown first), made by
    `tableDraft` (addresses) or `asmTableDraft` (lines of a source; `asmScriptDrafts`: everything a script block wrote, which
    `LibraryAddModal` gets as `others` to pick one of); the machine's bytes come from `liveBytesAt` in
    App.tsx, whichever debugger runs. A new kind of thing in the library needs a line in `LIB_KIND` and in the scripts'
    `KIND_TEXT`; scripts and MCP list the kinds they take themselves. In e2e, Monaco's context menu takes no click:
    hover the item and press Enter.
87. A script for every kind of block (spec 10.7, Skript för alla blocktyper): `AsmMadeKind` (`asm-made-kinds.ts`) is the
    graphics and the data kinds, and says of each what it is called, which outputs make it and which input gets what
    it has; ask `isBlockGfx` where only graphics have something (the frame player, a screen's colour RAM). Graphics are
    wrapped with `asmGfxWrap` (their copy before the block), data with `asmDataWrap` and `asmDataSwitch`
    (`asm-data-scripts.ts`: the copy after it, tried by assembling the program with it); both end in the same
    `scriptBlockRun`. The copy's lines are `data.lines`, put before line `data.at` of the source as it was:
    `applyScriptBlock` writes them in the same undo step (`extra`). A run writes a block's mark as it was
    (`scriptBlockMarks`), unless its output's type says another. Insert block has the same choice for them: `made` in
    `AsmBlockDialog.tsx` is what the block is to a script (null: low/high tables), `drawer` a script that takes nothing in
    (the values' rows go), and the preview puts the block in a copy of the source (`asmDataPut`, `asmDataGives`), which
    assembles it a few times for each run. A file the block imports is passed on (`AsmBlockInsert.script.reads`): the
    Assembler has not read it when the script runs.

88. SidTracker (spec 10.10, `packages/core/src/tracker`): `TrkEngine` is what a song sounds like, and `export-source.ts`
    has to leave the same registers after every frame. Change one and the other must follow:
    `tracker-6510.test.ts` plays random songs on both (`TRK_SONGS` and `TRK_SEED` for more of them), and every export
    compares itself and says so when they differ. The song is plain data that is never changed in place: an edit
    makes new objects for what changed and keeps the rest, `trkPatch` sends only that to the worker, and the engine
    sees by identity which instrument that sounds was changed. Anything read from a file goes through `tidySong`. The
    take converter's test plays 300 random live sets and the songs made of them, register by register. A voice's gate
    is written before its envelope, in `player.ts` and in the 6510 player: the other way round the SID's rate counter
    has passed the attack's value, and a note begins up to 33 ms late.
    The piano roll has no notes of its own: `roll.ts` takes a pattern's rows apart into notes with a length and puts them
    together again, and `heard.ts` says what a scene sounds like, which is what is drawn. An edit has to leave what is not
    in the hand sounding as it did; `tracker-roll.test.ts` and `tracker-heard.test.ts` hold random patterns to that, and to
    what the engine plays. A drag is worked out from the rows as they were when the notes were taken hold of (`Run` in
    `lib/tracker-roll.ts`), never from the step before: that is why what a note goes over comes back.
    The effects in it are the rows' commands, and there is one command to a row. `heard.ts` gives the way the pitch takes
    (`bends`, `swings`) frame by frame as the engine plays it, and `tracker-heard.test.ts` compares the two: a change to
    how a command sounds has to be made in the engine, the 6510 player and there. A bend is one run of rows that slide the
    same way, over a row with another command but not over a free one or the pattern's beginning, and its registers go on
    past 16 bits from one bend of a note to the next: `inRegister` wraps what is shown. `trkDrawSlides` works out the
    speeds of a slide's rows from the pitch it is to come to, and `trkPutEffects` puts, moves and takes away the others;
    both leave the other notes as they sounded. A cut that never came, for the next note began first, is one the engine
    counts on over a glide: `Roll.put` takes it away where a note is made to glide.
    `lib/tracker-roll-fx.ts` is the hand. Whatever is done to one slide of a note the others go to where they went
    (`redraw`), also those in its tail, in the pattern's next round and after the scene has broken off the round in the
    hand; a slide is taken hold of in the first round that has all of it (`mine`), for the lengths of the rows
    (`TrkRollIn.each`) are those of that round. `tracker-roll-fx.test.ts` drives it at random: after any press, drag, key
    or choice the notes are where they were, so are the slides that were not in the hand, a drag is one step to undo, and
    one drawn back to where it began leaves the very rows it began with. Its 220 songs found most of what was wrong, and
    some thousands more the rest: raise the number there after a change to any of this. That module and
    `tracker-roll.ts` import each other, so neither may use the other while it is loaded. The song's marks (`marksIn`)
    have the picked effect too, for Undo.
    A part of a scene that goes round (`TrkSpan`, the engine's `span`) is no part of the song: the store has one a scene
    (`ranges`), by the scene's place, and `rangesIn` moves them along when scenes are moved or deleted, as the engine does
    with its own. The row read next is then not the one after the last (`turn`): whoever wants the row that sounds asks for
    `rowNow` (`sounds` in what the worker tells) and never counts back from `row`. A round is as the first one, which
    `tracker-engine.test.ts` holds 200 random songs to: a command that lasts past its row has to be put back in `asAt`,
    or let go. The worker counts rounds (`nearestRound`) to end a note by hand where the part ends.
    What a wheel or a knob turns (`TrkTurned`, the engine's `knobs`) is a layer over the song, as the filter of Live is:
    with all of it at nothing (`NOT_TURNED`) the registers are the song's own, which `tracker-engine.test.ts` checks. It
    comes in the song as movements (below), and only there has the 6510 player it. A new thing to turn goes in `TURNS`
    (`lib/tracker-learn.ts`): one with `move` is added to what the song has, and has its place in `TrkTurned`, in the
    engine and in `tell` (`lib/tracker-turns.ts`); the others are put where the control is, in `turnControl`. A wheel
    says where it is a hundred times a second, so that is no part of the tracker's state (`turnedNow`), and the worker is
    told only what is another than before. A computer without a MIDI device has no MIDI port, and Windows makes none: the
    tests give the page a keyboard of their own (`navigator.requestMIDIAccess` in `e2e/sidtracker-midi.spec.ts`), and the
    wheels drawn beside the piano go the same way as a device's, from `turnControl` on.
    What was turned is kept as movements (`moves.ts`): lines in a pattern, their places in parts of a row, so that a frame's
    value comes of its place alone. The engine says each frame what the hand has (`turning`, only while somebody listens),
    `TrkMoveRecorder` makes lines of that in the worker, and the window writes them (`trkWriteMove`) and sends the song
    back. The song has them a little later than the hand did them, so a knob that stays where it is would then lie over
    itself: the recorder says when the hand is thought to be gone (`letgo`), and that rule has most of the cases in
    `tracker-moves-record.test.ts`. Each line is of a *hold*, one hand on one control for as long as it is there, and a hold
    is one step to undo: `goesOn` in `store/tracker.ts` puts what comes later in that step and in the songs of those after
    it, and the worker is told of the holds that were undone or drawn over (`drop`), for each is told whole as it goes on.
    `tracker-steps.test.ts` has a model of the steps, which says what every song there is to be. A set is recorded the
    same way, `take.ts` puts the lines in its scenes, and 150 random ones are played back against what was heard.
    Whatever moves, copies, cuts or joins rows has to say what becomes of the movements: `trkOpenMoves`, `trkCloseMoves`,
    `trkClearMoves`, `trkMovesPart` and `trkPutMoves` are for that. A new kind goes in `TRK_MOVE_KINDS`, last (its place
    there is a bit in the 6510 player's data), in `TrkEngine.moved`, in `export-moves.ts` and `export-source.ts`, and in
    `MOVES` of `lib/tracker-moves.ts`. In a `.sid` they are the values of every frame, for the 6510 has no time to work
    out lines: `export-moves.ts` writes them as steps, `decode-sid.ts` makes lines of them again. A song without
    movements must be the same file as before there were any, byte for byte. In the app, `atWork`
    (`lib/tracker-clips.ts`) is the one place that says whether the tracker plays: the sign on its tab, the Play button,
    the sound output's rest and the silence of Mimir's C64 ask it, and a clock that goes on with no clip is not playing
    unless a set is recorded. A key goes in `lib/tracker-keys.ts`: `App.tsx` hands the tab's keys over through
    `lib/tab-keys.ts` wherever the focus is, and takes only a few back, so a new shortcut of the window does nothing on
    that tab until it is let through there. What is held (a note, the last rows, the filter) has to be let go in `letGo`,
    or it stays on when the window loses the focus. A recorded set is rows and sound. The rows have the numbers of the
    song they were played in: whatever moves or removes an instrument, a sample or a pattern is followed by `trkSetMoved`
    (core `set.ts`), and `trkSetResult` makes the scenes, with whole bars (`bars`). The sound comes from the worker in
    blocks of four seconds (`tracker-record.ts`) and is written 8 MB at a time through `file:save` with `more` and
    `file:save-more` (`electron/main/save-parts.ts`): never gather it in one array, a long set is some hundred megabytes.
    What would be lost when Mimir closes is told to `askClosing`, and what only has to be written first to `beforeClosing`
    (`lib/closing.ts`), which the window waits for at most 1.5 s.
89. SidTracker over MCP (spec 13.11, SidTracker): six tools in core's `mcp-tracker.ts`, with how notes and instruments
    are written in `mcp-tracker-form.ts`. `mcpTrackerPlan` makes the song a call comes to and a line for each change,
    or the list of all that is wrong, and touches nothing; `lib/mcp-tracker.ts` asks, makes it one step of the
    tracker's Undo, plays and saves. What `tracker_song` writes has to be read by `tracker_edit` as the same rows and
    the same instrument: a field added to `TrkInstrument` goes in `trkInstrumentForm` and `trkInstrumentOf` both, and
    in the tool's schema, and the test that writes every instrument back finds the one that was forgotten. A new thing
    in a song that a client could get wrong is refused with where it stands, never brought in range quietly. How
    `tracker_listen` hears is `tracker/listen.ts`: the SID's sound is taken out 25 frames at a time, for `SidChip`
    keeps only so much that is not taken, and a voice is measured above 100 Hz, for the click as a gate opens is as loud
    as a weak note. `lib/mcp-tracker.ts` always waits for `loadKept` first, since the tab may never have been shown,
    and imports nothing of the tab's components; `App.tsx` loads those beside it, for the sign that a song plays.
90. The MCP terminal beside the song (spec 10.10): `TrkMcp.tsx` holds the terminal `App.tsx` hands to `SidTracker`, and
    `lib/tracker-mcp.ts` whether it is open and what room it leaves. The terminal is inside `.trk`, whose keys are
    notes: `lib/terminal.ts` stops its keys at its own element, and whatever takes the focus from it and closes again
    (`TrkDialog`, `McpApprove`) has to give it back, else the next words are written as notes; a new dialog over the
    tab does the same. The terminal is given a size only while xterm knows that it is in view (`watchSight`): out of the
    page it holds its drawing until an `IntersectionObserver` tells it, and a size given before that leaves its scrolling
    with the old height, now and then and mostly when the computer is busy.
    What a part of the tab folds or measures by the window's width asks `trkRoom` or `trkTight`,
    not `innerWidth`. A hook over two stores (`useInsOff`) makes its selector anew each time: zustand keeps what a
    selector that stays the same gave until its own store changes. The bar's widths in `tracker-files.css` are measured
    with the button in it: something more in the bar moves them. So are those of the piano roll's two rows in
    `tracker-roll.css`, and `sidtracker-menus.spec.ts` goes through every width of all three. What only *Edit* has in the
    bar (*Step*, *Follow the song*) keeps its room in the piano roll (`.trk-bar-hand.kept`), so that the buttons of the
    views stay under the pointer.
91. Tunes for several SIDs (spec 13.2m, Flera SID:ar): `c64/program-sids.ts` says which SIDs a program's music is for,
    from what the assemblers took in (`AssembleResult.sids`) and from SidTracker's player in the memory. Whatever starts
    a program hands them on: `AsmC64Options.sids` (left out: the music's; `[]`: one SID), `RunRequest.sids` for VICE,
    `viceArgsWithSids` for a script. A new way to start VICE has to do so too, or the second half of such a tune is
    played over the first. A box that makes a file for a VICE the user starts shows `ViceSids`
    (`components/ViceSids.tsx`), which says how VICE is set for them; for the files of a disk they are `asmDiskSids`
    (core `asm-disk.ts`). A new song has its second SID at `SECOND_SID` (`tracker/song.ts`: `$de00`, where VICE has an
    extra one), so a test about `$d420` says `address2` itself. Cartridges have their registers there too:
    `C64.writeChip` hands what is written to a SID from `$de00` up on to the one attached, as VICE does, and
    `cartridgeSays` (`lib/c64-sids.ts`) is what Release says of the one it makes.
    A program object a test makes up needs `check.mem` and `check.written`, which are searched for the player. The
    player's head (`MSTRK`, its version, its list of tables) is read there, by the macro of `asm-templates.ts` and by the
    import: change it in `export-source.ts` and all three follow.
    The macro (`sidTune`) is one text for both assemblers but for its head. `sid-tune-macro.test.ts` plays it in a bare
    C64 beside `TrkEngine`, and `asm-templates.integration.test.ts` has KickAss.jar and 64tass make the same bytes. To
    try the search for a second SID in VICE, do not use `-sounddev dummy`: the SID is not clocked between writes there and
    `$d41b` reads wrong. `-sounddev wav -soundarg x.wav` without `-warp` is right.
92. SidTracker in the library (spec 10.6): an instrument's kind is the folder its file is in and is written nowhere else,
    so `file` of the kind `instruments` is `Lead/Acid.mins`, the only library file name with a slash. Split it with
    `libraryFolderOf` and show it with `libraryPlace`; main checks it with `isLibraryFileName` and `isLibraryFolderName`.
    What decides the folder is `trkInstrumentKind`, one function: a new group of ready-made sounds gets a kind there, and
    `tracker-kinds.test.ts` says what the guess makes of every one. The sound in the Library tab is SidTracker's:
    `loadKept` first, or the song kept from last time is written over by an empty one. A press that is heard until it is
    let go listens on the window for `blur`, which with capture also hears every element's: ask `e.target === window`.
    In the tracker's tab a `pointerup` gives the keys to the notes (`giveKeys`); a part that wants to keep them stops it.
93. Music moved in memory (spec 10.7, Flytta musiken): `c64/sid-relocate.ts` finds which bytes of a tune are the high
    bytes of addresses by playing it (`sidMoveMap`: `Follow` keeps, for each register and byte of memory, the image bytes its value is a
    sum of; `solve` settles the equations), `moveSid` moves them and `checkMovedSid` plays the result against what was heard.
    `map.high` are offsets in the image, not addresses. All of it is slow (0.1-10 s): the desktop runs it in
    `workers/music-move.worker.ts`, a worker for each question, ended when another place is chosen. `asm-music-move.ts` changes the
    sources and assembles them before anything is written: `problem` says why it was not done. Change the relocator only with a
    corpus of real tunes at hand; the unit tests' player has each kind of address, but real ones mix them.
94. Pictures made sprites and characters (spec 13.5w): `picture-convert.ts` has what all three kinds share (the part, the
    fit, the dither, how colours are compared, `seenDiff`), `picture-sprites.ts` and `picture-chars.ts` the choice of colours,
    `asm-converted.ts` the programs. What is drawn best is judged by `seenDiff`, the number *Off by* shows: the costs the
    colours are chosen by are quick guesses, and a choice that looked 60 % dearer in them came out nearer. So the
    background that suits the screen around the picture is compared with the best one after both are drawn (`AS_GOOD`).
    A change of the choices is tried on photographs and on drawings: made of a mat's or a cell's own colours, a drawing
    has to come out as it was, pixel for pixel, which is what most of the tests ask.
    The mat's interrupts are made from a plan (`c64/sprite-mat.ts`), a cycle for each write, and the tests draw every
    shape of mat in Mimir's C64 against `matPixels`. With more to do between two rows `matPlan` gives null for the shapes
    it no longer fits. Mimir's C64 is a 6569, and so is the VICE of the integration test: on an 8565 a colour shows light
    grey as it is written, which is why the mat is a pixel to the right of the middle. After a change of the plan, look at
    a mat in VICE with `-model c64c` too.
    In the window the mark is in the picture's own whole pixels (`lib/picarea.ts`, no DOM: test it there), and the worker
    answers only the newest question, so a test waits for `data-fresh="true"` before it reads what is shown.
    Sprites in the borders: `c64/border-plan.ts` is the same idea with a harder rule, one write on cycle 55 of every line. A
    change there is tried on all 9390 shapes, not only on the one in 61 `asm-border.test.ts` takes (its loop without the `if`,
    split over eight test files that run at once: two or three minutes): a shape whose writes do not fit throws, it is never written late. `borderPixels` is what a C64 shows, and three things are held against it: Mimir's C64, VICE, and the
    window. A hires picture's side shows the last cell's low colour, on the left the line above's (`hiresBack`): it is the
    chip's, not a mistake. In the window the picture is moved without the worker (`PictureBorder.tsx`): `data-over` has where
    it lies, `data-fresh` is false until the C64's picture is there again.
    A mat over the whole screen (`SpriteOptions.whole`) is a `SpriteMat` converted by `picture-sprites.ts` and shown by the border's
    program: `wholePlan` is one zone, `wholeSource` goes through the same `lines` as `borderSource`. What the programs share (labels, the
    key, the interrupt set up and taken away) is in `asm-show.ts`. Sprites twice as high have two raster lines to a pixel, so `ownOn` and
    `pairOn` give a list: with more than one colour in it the converter leaves that colour alone there. In the window, what a
    picture with sprites in its borders and such a mat have in common goes through `liesFree` and `overJobOf` (`lib/picconv.ts`).
95. Graphics moved in memory (spec 10.7, Flytta grafiken): `asm-gfx-place.ts` has the VIC's rules and nothing of the sources
    (which places each kind can have, `asmVicSetup` for the registers, `asmVicCode` for the lines to copy); `asm-gfx-move.ts` finds
    the lines that set the VIC (`asmVicWrites`) and changes the block, with the helpers it shares with `asm-music-move.ts`.
    `MemoryMap.tsx` is the map for both, `AsmGfxPlace.tsx` the choice of a place with the registers beside it (Move and Insert
    at…). A line with a number is changed only within a bank: over to another one, $dd00 and all else shown change too, and those
    lines are listed. `asm-gfx-move.integration.test.ts` compares VICE's picture before and after for every bank.
96. Insert at… (spec 10.7): `AsmInsertAt.tsx` is Move's window for a block that is not in the program yet, opened over Insert block by
    `AsmBlockDialog.tsx` and `AsmScriptBlock.tsx`. `asm-insert-at.ts` tries the block's lines bare first, and only when the rest of the program
    moves does it add a `* =` after them, with the address a probe label there has. `lib/program-memory.ts` reads the memory and the VIC banks
    for both windows. `AsmBlockInsert.placed` makes `insertBlock` use the line the program was checked with, and `asmGfxWrap`'s `placed`
    puts the graphics a script moves after its block; the Inspector's Script still puts them before it.
97. Paint (spec 10.12, `packages/core/src/paint`): a `PaintDoc` is what was drawn, colours and not the C64's bytes, and is never changed
    in place: a cel that is the same object is the same cel. `compile` (the bytes, and where there is no room) and `paintView` (what is
    seen) keep what they worked out by those objects, so a stroke costs the cells it goes over and no more. Whoever changes `px` in
    place breaks undo, what is kept and the file, which writes the same pixels once. `cells.ts` is the one place that knows what each
    mode has room for: a new mode is a row in `PAINT_MODES`, a `case` there, and its file in `from.ts` and `export.ts`.
    A tool is a *hand* (`lib/paint-draw.ts`, `paint-select.ts`, `paint-float.ts`): pressed, moved, let go, left. What it draws is in
    `usePaintLive` until it is let go, as cels laid over the picture's (`over`), so one stroke is one step to undo however many frames
    it goes into. Everything that can be done is a row in `lib/paint-commands.ts`: the menus, the keys and the help
    come from it. A new key goes there and in the manual (parts 15 and 18); `App.tsx` hands the tab's keys over through
    `tabKeys.take`, as SidTracker's.
    The field is two canvases in whole pixels of the display (`lib/paint-view.ts`), drawn once a refresh at most. A test reads where a
    pixel is off the line under the field (`places` in `e2e/paint-helpers.ts`), and what was drawn from the saved file, never from the
    canvas. What takes longer than a refresh is in `workers/paint.worker.ts`, and is given one frame or the frames it is about.
    What is begun and not done yet (a piece that floats, a text, a line that is bent, an effect that is tried) is told of with
    `settleWith` (`store/paint.ts`): `put` does it, `drop` leaves it, and `tried` is the picture as it was, for what has a part of its
    own open. `doPaint` settles it before it changes anything, so a command need not think of it; what has to wait for a part that is
    open asks `heldBack` (`lib/paint-ui.ts`), which also says so. What comes from elsewhere while a stroke is drawn (the clipboard, a
    picture that is read) waits for the button with `whenLetGo`.
98. The program that shows a picture (spec 10.12, Export; `show.ts`, `show-plan.ts`, `show-code.ts`): what has sprites used twice on
    the way down, or the side border open, keeps time with the beam as `border-plan.ts` does, and the plan throws for what does not
    fit rather than write late. What a C64 has no time for is left as near as it can be and counted in `off`, which Export says. So a
    change there is held against three things: `off` is the number of pixels that Mimir's C64 shows otherwise than `paintView`
    (`paint-show.test.ts`, random pictures), VICE shows what Mimir's C64 does, and the sources make the same bytes in KickAss.jar and
    64tass (`paint-show.integration.test.ts`). The pixels are compared with the main program busy in instructions of every length, for an
    interrupt then comes as late as it can (`busy` in `test/helpers/paint-show.ts`). The C64 Ultimate's palette is
    `node/ultimate-palette.ts`: the file over FTP, the choice over REST, and the made device in `test/helpers/fake-ultimate.ts`, as
    the device's manual has it; it is not tried on a real one.
    An animation of characters can have every frame in memory (`show-fast.ts`, `fast` in `ShowHow`): `ROOM` is where the VIC sees RAM
    and a `.prg` can load, and the step of the list has `$d018` and the bank in place of what is new. It shares the clock, the clips and
    the colours with the other way, so a change to `pic_step` is tested with both.
99. The workers' bundles are made one at a time (`oneWorkerAtATime` in `electron.vite.config.ts`): each has most of core in it, and
    twelve at once were more than the 4 GB Node gives itself (*JavaScript heap out of memory*). A thirteenth costs time, not memory.
100. Paint over MCP (spec 13.11, Paint): seven tools in core's `mcp-paint.ts`. What a step of `paint_draw` does is a row in `PNT_DRAWS`
    (`mcp-paint-draw.ts`), of `paint_edit` one in `PNT_EDITS` (`mcp-paint-edit.ts`): a new step is a row there, and what it takes
    is described in the tool's schema; the test that holds the two against each other finds what was forgotten. The arguments are
    read with `PntArgs` (`mcp-paint-form.ts`), which writes down what is wrong and goes on, so that a client is told of everything at
    once; a step must therefore not stop at the first thing that is missing. The plan is made on a `PaintDoc` of its own and touches
    nothing: `lib/mcp-paint.ts` asks, makes it one step of Paint's Undo, and makes it anew when the picture was changed meanwhile
    (up to five times, and only when the user is not asked).
    The tools for the hand and for a client are the same functions, `paint/tools.ts`. `roomy` is for a shape that goes over an edge with
    *Over the edges*: it is drawn on a larger sheet first, for what is outside the layer is otherwise lost before it can come in at the other side.
    What is said to the client and what the user reads in the dialog are both `lines` and `notes` of the plan: a tool's name belongs in
    `mcpPaintAnswer` only.
    The terminal beside the picture (`PntMcp.tsx`, `lib/paint-mcp.ts`) is 90's, with the same rules for the focus and the keys. Whether the
    colours are folded is counted from the whole width (`room`), since the terminal gives way first and what is left is otherwise always
    enough. The widths in `paint.css` where the bar drops its words are measured with *MCP* in it. A notice with `of` takes the place
    of the one about the same thing (`toast` in `App.tsx`): what comes often says what it is about.

101. An animation of sprites for a program's own code (spec 10.8 and 10.12): Paint works it out in `paint/sprite-anim.ts`, the file is in
    `sprite-anim-file.ts` (apart from Paint, as the templates read it too and would otherwise import each other in a ring) and the
    macro is `asm-sprite-anim.ts`. What is in the file is found by numbers in its first 32 bytes, in three places that have to agree:
    `writeSpriteAnim`, `readSpriteAnim` and the offsets at the top of both macros. A change that an older macro cannot read needs a new
    version in byte 8, which the template refuses but a source that is written already does not look at.
    The macro is one text for both assemblers, made 64tass's by `toTass`. Two things to know of it: names that differ only in capitals
    are the same in 64tass (`PLACES` and `places`), and in Kick Assembler a label in an `.if { }` is not seen outside it, so a table's
    label is written always and only its bytes are in the `.if`. Raw registers with something added (`$d000 + 2 * FIRST`) are named
    by `namedLines` as the others are.

## Roadmap

M3 VICE binary monitor (`vice:attach` / `vice:command` already exist as stubs), M4 structs/macros/local labels,
M5 `.d64`/`.sid`/`.crt` import, M6 other assemblers. Packaging covers Windows only (unsigned, default icon);
macOS/Linux targets and code signing are not set up yet.
