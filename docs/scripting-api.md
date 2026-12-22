# Script API reference

<!-- Made by apps/desktop/src/lib/guide.ts from what the script editor suggests (monaco/providers.ts JS_API, lib/jsmembers.ts) and from core's
     templates and limits. Do not edit it by hand: `pnpm --filter @mimir/desktop docs:api` writes it again, and a test says when it is out of date. -->

Everything a JavaScript or a Python script is given, with what each value has. The editor suggests the same as you type (after a dot, the members of the value before it). For what scripts are, how a run works and how to share them, read the [scripting guide](scripting.md).

The members are written as JavaScript writes them. A Python script has the same names and the same members: what is given in a last `{ … }` is given by name (`cpu.call("decrypt", a=1)`), a name may be written the way Python writes names (`set_word` for `setWord`), a stretch of bytes is a slice (`mem[a:b]`), and `hex` is `mimir.hex`. [Python scripts](scripting.md#g-python) says the rest.

Addresses are numbers (`0xc000`) or names in quotes (`"tbl_001"`, a label, a variable, a hardware register or a scratchpad); an `end` is always the address after the last byte. **Ask** in a description means the thing is done when the run has ended well, not during it (see [What a run asks for](scripting.md#g-requests)); in safe mode it is only listed.

## What a script is given

| Name | What it is |
|---|---|
| [`mem`](#api-g-mem) | the program's memory, with the scratchpads in it: a Uint8Array of 65536 bytes |
| [`files`](#api-g-files) | the program's files in memory: [{ start, end }], end the address after the last byte |
| [`addr("name")`](#api-g-addr) | the address of a label, a variable or a scratchpad |
| [`pad("pad1")`](#api-g-pad) | a scratchpad's bytes, a view of mem |
| [`word(address)`](#api-g-word) | the 16-bit value there, low byte first |
| [`setWord(address, value)`](#api-g-setWord) | a 16-bit value, low byte first |
| [`print(...)`](#api-g-print) | a line under Last run |
| [`hex(value, digits)`](#api-g-hex) | "$1a2b" |
| [`save("name.prg", bytes, load)`](#api-g-save) | a file the run made, listed under Last run (To the project…, Save…) |
| [`mark(start, end, "text")`](#api-g-mark) | the bytes are of this type, as Mark as makes them |
| [`name(address, "label")`](#api-g-name) | the address gets this label |
| [`note(address, "text")`](#api-g-note) | the line at the address gets this comment |
| [`junk(start, end)`](#api-g-junk) | the bytes are junk, left out of everything |
| [`cpu`](#api-g-cpu) | the 6510: cpu.call("name", { a, x, y, c }) runs the program's own code until it returns; cpu.limit is how many instructions one call may take |
| [`screen`](#api-g-screen) | the script's C64 screen (Scripts → C64 screen): screen.print("HELLO"), screen.at(col, row), screen.color = "white", screen.poke(col, row, code); also in mem at $0400 (characters), $d800 (colours), $d020/$d021 (border, background) |
| [`disk`](#api-g-disk) | the mounted disk, or null: disk.files, disk.read("NAME"), disk.sector(track, sector) |
| [`disks`](#api-g-disks) | disk images made and changed: disks.create("d64" or "d81", { name, id }), disks.open(bytes), disks.mounted (a copy of the mounted disk); a disk's files, add("name", bytes), remove, rename, sector(t, s), validate(), save("name.d64") and mount() |
| [`tapes`](#api-g-tapes) | tape images made and changed: tapes.create("tap" or "t64", { name }), tapes.open(bytes), tapes.mounted (a copy of the tape in the datasette); a tape's files, add("name", bytes, { load }), remove, rename, toT64(), toTap(), save("name.tap") and insert(); a TAP's pulses, pause() and cut() |
| [`cartridges`](#api-g-cartridges) | cartridge images made and changed: cartridges.create("normal", { name, size, data }) with the standard structures as templates (cartridges.layouts), cartridges.fromProgram(bytes), cartridges.open(bytes), cartridges.project (a copy of the project's cartridge); a cartridge's chips, add(bank, load, bytes), read, write, peek and poke by bank, setStart(cold), save("name.crt") and run() |
| [`blocks`](#api-g-blocks) | the program's blocks: blocks.all, blocks.at(address), blocks.mark(start, end, type, { fmt, row }), blocks.struct("name", ["x: byte", "name: text[8]"]) for records of fields, blocks.define("name", …) for a custom type, a block's bytes, records, format() and split() |
| [`sid`](#api-g-sid) | SID music: sid.tunes (the program's music, each with sid(), player() and run()), sid.parse(file), sid.make(bytes, { load, init, play }), sid.run({ init, play }) frame by frame, sid.play(tune) in Mimir, VICE or DeepSID |
| [`library`](#api-g-library) | the library of SIDs, sprites, charsets and bitmaps: library.items (and sids, sprites, chars, bitmaps), library.find("name"), an item's bytes, put(at) and asFile(), library.add(kind, bytes, { name }) |
| [`loader`](#api-g-loader) | the loader of the mounted disk or tape, as its loader tab shows it, or null: loader.files, loader.groups, loader.find("name"), loader.load("name"), loader.script |
| [`loaders`](#api-g-loaders) | the loaders of the mounted disk and the tape: a list (empty when Mimir knows none) |
| [`sindri`](#api-g-sindri) | Sindri, Mimir's C64 and unpacker: sindri.unpack(prg), sindri.c64(), sindri.disassemble(at), sindri.basic() |
| [`brokkr`](#api-g-brokkr) | Brokkr, Mimir's cruncher: brokkr.pack(prg) for a file that unpacks itself, brokkr.crunch(bytes), brokkr.decrunch(stream), brokkr.mem(bytes, start) |
| [`debug`](#api-g-debug) | a debugger: debug.start(address, a name or a check) gives a session that steps code in the script's memory, debug.c64() one in a whole C64 of the script's own (the raster, the screen, keys, joystick, disk and tape, and steps back: back(), backOver(), backOut()); a session is kept as it stands and set back to with takeSnapshot(name) and restoreSnapshot(which): step(), over(), out(), loop(), run(), runTo(), breakAt(address or file, line, { when, every }), watch(address), stopOnAccess(address), the registers (pc, a, x, y, sp, p, flags), line, calls(), stack(), code(), trace(), profile(), coverage(); debug.live is the app's debugger as it stood (the re-assembler's, or the Assembler's) with step(), continue(), runTo() … for it to do, and its snapshots (debug.live.snapshots, takeSnapshot(name), restoreSnapshot(which)); debug.breakpoints, setBreakpoints, addBreakpoint, addAccessStop, addWatch and debug.open({ go, machine, from, to }) are the app's own, done when the run has ended well |
| [`pictures`](#api-g-pictures) | pictures of the C64's screen, as the camera of the C64 screen takes them: pictures.save(pic, "title.png") (or .kla, .ocp, .art, .dd, .bin, .prg, .asm), pictures.file(pic, format) for the bytes, pictures.bitmap(pic) the picture made a C64 bitmap, pictures.compare(a, b), pictures.crop, pictures.read(bytes) a paint program's file, pictures.draw(bitmap); a picture is what debug.live.picture(), a session's, a snapshot's or a sindri.c64() machine's picture() gives |
| [`assembler`](#api-g-assembler) | the Assembler: in an Assembler project its files (assembler.files, read, lines), changed in the script's copy and written when the run has ended well (write, insert, replaceLines, remove, rename, setMain), the program they make (assembler.check(): problems, names, lineAt, addrOf, cycles, export, release), patch(), names and refs, build() and run(); in any project assembler.assemble(text) assembles a source of the script's own |
| [`build`](#api-g-build) | building and running: build.last (the last build), build.verify(), build.run({ debugger }), build.start(prg) for a file of the script's own in the emulator |
| [`exporter`](#api-g-exporter) | the export: exporter.files, exporter.read("name"), exporter.add("name", content), exporter.edit("name", text => …), exporter.remove("name"), exporter.write() to have it written |
| [`scripts`](#api-g-scripts) | the scripts: scripts.all, scripts.library and scripts.templates; scripts.call("name", { setting: value }) runs another JavaScript script's code here and gives what it returns (a library); scripts.add, scripts.edit and scripts.run are done when the run has ended |
| [`snapshot`](#api-g-snapshot) | the VICE snapshot the project was opened from, or null: snapshot.cpu, port, ram, cia1, cia2, sid, vic (registers, colour RAM, sprites) and drive (its CPU, RAM, VIAs and head) as they were saved, read and set; snapshot.write() has the project keep it as changed |
| [`block`](#api-g-block) | what a script block of an Assembler project's source gives the script and takes from it. The script declares it in comments: @in name: type = value and @out name: type (byte, sbyte, word, sword, bool, number, text, textsc, a series type[], type[8], type[input], word[] lohi, a record { x: byte, name: textsc[8] }; an output can be code: lines of source and bytes the block writes as assembler code; an input or output can be graphics: sprite, char, bitmap or screen, multicolor or hires after it, alone or a series sprite[frames], given as bytes or as rows of pixels, and written as a block of sprites, a charset, a bitmap or a screen). block.inputs.name is an input's value (the declaration's own when the script is run by itself: block.run says which), block.output("name", value) gives an output, checked against its type; the block writes the outputs into the source as tables |
| [`gui`](#api-g-gui) | windows of the script's own in Mimir: gui.window("Title") with buttons, fields, lists, tables, a hex view and a canvas (w.button("Go", () => …)); the run goes on until the windows are closed. Dialogs the script waits for: gui.alert, confirm, prompt, choose, form, openFile, saveFile, menu. Timers (gui.every), gui.toast, gui.progress, pictures of sprites, characters and bitmaps, and Mimir's own window (gui.app) |

## Functions

Called by name, anywhere in the code.

| Function | What it does | Gives |
|---|---|---|
| <a id="api-g-addr"></a>`addr("name")` | the address of a label, a variable or a scratchpad |  |
| <a id="api-g-pad"></a>`pad("pad1")` | a scratchpad's bytes, a view of mem | [bytes](#api-t-bytes) |
| <a id="api-g-word"></a>`word(address)` | the 16-bit value there, low byte first |  |
| <a id="api-g-setWord"></a>`setWord(address, value)` | a 16-bit value, low byte first |  |
| <a id="api-g-print"></a>`print(...)` | a line under Last run |  |
| <a id="api-g-hex"></a>`hex(value, digits)` | "$1a2b" | [text](#api-t-text) |
| <a id="api-g-save"></a>`save("name.prg", bytes, load)` | a file the run made, listed under Last run (To the project…, Save…) |  |
| <a id="api-g-mark"></a>`mark(start, end, "text")` | the bytes are of this type, as Mark as makes them |  |
| <a id="api-g-name"></a>`name(address, "label")` | the address gets this label |  |
| <a id="api-g-note"></a>`note(address, "text")` | the line at the address gets this comment |  |
| <a id="api-g-junk"></a>`junk(start, end)` | the bytes are junk, left out of everything |  |

## Common values

What the rest of the API gives most: bytes (a `Uint8Array`, as `mem` is), texts, stretches of memory and lists. These have more than is listed (they are JavaScript's own); the editor suggests these.

### <a id="api-t-bytes"></a>Bytes

<a id="api-g-mem"></a>`mem` is bytes: the program's 64 KB with the scratchpads in it. So are a scratchpad (`pad("pad1")`, a view of `mem`), a file read from a disk and most of what makes or reads a file.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-bytes-length"></a>`length` | how many bytes |  |
| <a id="api-t-bytes-fill"></a>`fill(value, from, to)` | the same byte in each |  |
| <a id="api-t-bytes-set"></a>`set(bytes, at)` | bytes copied in, from position at |  |
| <a id="api-t-bytes-subarray"></a>`subarray(from, to)` | a part of it that is still the same memory |  |
| <a id="api-t-bytes-slice"></a>`slice(from, to)` | a copy of a part of it |  |
| <a id="api-t-bytes-indexOf"></a>`indexOf(value, from)` | where the byte first is, or -1 |  |
| <a id="api-t-bytes-includes"></a>`includes(value)` | whether the byte is there |  |
| <a id="api-t-bytes-forEach"></a>`forEach((b, i) => …)` | once for each byte |  |
| <a id="api-t-bytes-every"></a>`every((b, i) => …)` | whether it is true for all |  |
| <a id="api-t-bytes-some"></a>`some((b, i) => …)` | whether it is true for any |  |
| <a id="api-t-bytes-reduce"></a>`reduce((sum, b) => sum + b, 0)` | one value of them all (a checksum) |  |
| <a id="api-t-bytes-join"></a>`join(" ")` | the bytes as one text |  |

### <a id="api-t-text"></a>A text

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-text-length"></a>`length` | how many characters |  |
| <a id="api-t-text-padEnd"></a>`padEnd(width)` | spaces after it, up to a width |  |
| <a id="api-t-text-padStart"></a>`padStart(width, "0")` | filled in front, up to a width |  |
| <a id="api-t-text-trim"></a>`trim()` | without the spaces around it |  |
| <a id="api-t-text-startsWith"></a>`startsWith("…")` | whether it begins so |  |
| <a id="api-t-text-includes"></a>`includes("…")` | whether it has it |  |
| <a id="api-t-text-toLowerCase"></a>`toLowerCase()` | in small letters |  |
| <a id="api-t-text-toUpperCase"></a>`toUpperCase()` | in capitals |  |
| <a id="api-t-text-slice"></a>`slice(from, to)` | a part of it |  |
| <a id="api-t-text-charCodeAt"></a>`charCodeAt(i)` | the code of its character i |  |
| <a id="api-t-text-split"></a>`split(" ")` | a list of its parts |  |

### <a id="api-t-file"></a>A stretch of memory

<a id="api-g-files"></a>`files` is a list of them: the program's files in memory.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-file-start"></a>`start` | the address of the file's first byte |  |
| <a id="api-t-file-end"></a>`end` | the address after its last byte |  |

### <a id="api-t-list"></a>A list

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-list-length"></a>`length` | how many there are |  |
| <a id="api-t-list-forEach"></a>`forEach(x => …)` | once for each |  |
| <a id="api-t-list-map"></a>`map(x => …)` | a list of what each gives |  |
| <a id="api-t-list-filter"></a>`filter(x => …)` | those for which it is true |  |
| <a id="api-t-list-find"></a>`find(x => …)` | the first for which it is true |  |
| <a id="api-t-list-some"></a>`some(x => …)` | whether it is true for any |  |
| <a id="api-t-list-every"></a>`every(x => …)` | whether it is true for all |  |
| <a id="api-t-list-findIndex"></a>`findIndex(x => …)` | where the first such one is, or -1 |  |
| <a id="api-t-list-slice"></a>`slice(from, to)` | a part of it, as a list of its own |  |
| <a id="api-t-list-join"></a>`join(", ")` | one text of them all |  |

## <a id="api-g-cpu"></a>cpu

The 6510: cpu.call("name", { a, x, y, c }) runs the program's own code until it returns; cpu.limit is how many instructions one call may take.

<a id="api-t-cpu"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cpu-call"></a>`call("name" or address, { a, x, y, c })` | run the program's code until it returns; gives { a, x, y, p, c, z, n, brk } | [what a call leaves in the registers](#api-t-regs) |
| <a id="api-t-cpu-limit"></a>`limit` | the instructions one call may take before it is stopped (50 million): set it lower for code that may not return |  |

### <a id="api-t-regs"></a>What a call leaves in the registers

From `cpu.call(…)`, `sindri.c64(…).call(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-regs-a"></a>`a` | A as the code left it |  |
| <a id="api-t-regs-x"></a>`x` | X as the code left it |  |
| <a id="api-t-regs-y"></a>`y` | Y as the code left it |  |
| <a id="api-t-regs-p"></a>`p` | the status register (N V - B D I Z C) |  |
| <a id="api-t-regs-c"></a>`c` | the carry flag: true or false |  |
| <a id="api-t-regs-z"></a>`z` | the zero flag: true or false |  |
| <a id="api-t-regs-n"></a>`n` | the negative flag: true or false |  |
| <a id="api-t-regs-brk"></a>`brk` | true when the code ended at a BRK, not an RTS |  |

## <a id="api-g-screen"></a>screen

The script's C64 screen (Scripts → C64 screen): screen.print("HELLO"), screen.at(col, row), screen.color = "white", screen.poke(col, row, code); also in mem at $0400 (characters), $d800 (colours), $d020/$d021 (border, background).

<a id="api-t-screen"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-screen-print"></a>`print(...values)` | a line on the C64 screen, then RETURN (the cursor goes to the next row; the screen scrolls) |  |
| <a id="api-t-screen-write"></a>`write(...values)` | text on the C64 screen where the cursor is, without RETURN |  |
| <a id="api-t-screen-chrout"></a>`chrout(byte or bytes)` | PETSCII as CHROUT prints it: colour codes, RVS ON $12/OFF $92, CLR $93, HOME $13, cursor moves |  |
| <a id="api-t-screen-at"></a>`at(col, row)` | the cursor to a column and a row, from 0 |  |
| <a id="api-t-screen-clear"></a>`clear()` | CLR, the screen in the cursor's colour, the cursor home |  |
| <a id="api-t-screen-home"></a>`home()` | the cursor to the top left |  |
| <a id="api-t-screen-poke"></a>`poke(col, row, code, color)` | a screen code (and its colour) into a cell, as POKE does |  |
| <a id="api-t-screen-peek"></a>`peek(col, row)` | the screen code in a cell |  |
| <a id="api-t-screen-show"></a>`show(at, colorsAt)` | 1000 screen codes of the program (an address, a name or bytes) and their colours at the top left; show(c64) the screen of a C64 of sindri.c64() |  |
| <a id="api-t-screen-charset"></a>`charset(at)` | the program's own character set (2 KB) in place of the ROM's; charset(null) for the ROM's |  |
| <a id="api-t-screen-color"></a>`color` | the colour text is printed in: 0-15 or a name ("light blue"), read and set |  |
| <a id="api-t-screen-border"></a>`border` | the border's colour: 0-15 or a name, read and set (also mem[0xd020]) |  |
| <a id="api-t-screen-background"></a>`background` | the background's colour: 0-15 or a name, read and set (also mem[0xd021]) |  |
| <a id="api-t-screen-reverse"></a>`reverse` | RVS ON: true or false |  |
| <a id="api-t-screen-lower"></a>`lower` | the lower case character set: true or false |  |
| <a id="api-t-screen-cols"></a>`cols` | how many columns it has (40; more in extended mode) |  |
| <a id="api-t-screen-rows"></a>`rows` | how many rows it has (25; more in extended mode) |  |
| <a id="api-t-screen-col"></a>`col` | the cursor's column, read and set |  |
| <a id="api-t-screen-row"></a>`row` | the cursor's row, read and set |  |
| <a id="api-t-screen-codes"></a>`codes` | every cell's screen code, a row after another (cols bytes a row); the top left 40×25 are also mem at $0400 | [bytes](#api-t-bytes) |
| <a id="api-t-screen-colors"></a>`colors` | every cell's colour, a row after another; the top left 40×25 are also mem at $d800 | [bytes](#api-t-bytes) |

## <a id="api-g-disk"></a>disk

The mounted disk, or null: disk.files, disk.read("NAME"), disk.sector(track, sector).

<a id="api-t-disk"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-disk-name"></a>`name` | the disk's name, as its directory heads it | [text](#api-t-text) |
| <a id="api-t-disk-id"></a>`id` | the disk's ID (two characters) and DOS type | [text](#api-t-text) |
| <a id="api-t-disk-tracks"></a>`tracks` | how many tracks the image holds (35, or 40) |  |
| <a id="api-t-disk-files"></a>`files` | its directory: a list of { name, type, blocks, track, sector } | a list of [file of the mounted disk](#api-t-diskFile) |
| <a id="api-t-disk-read"></a>`read(file or "NAME")` | the file's bytes, its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-disk-sector"></a>`sector(track, sector)` | the sector's 256 bytes | [bytes](#api-t-bytes) |

### <a id="api-t-diskFile"></a>A file of the mounted disk

From `disk.files[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-diskFile-name"></a>`name` | the file's name in the directory | [text](#api-t-text) |
| <a id="api-t-diskFile-type"></a>`type` | its type: "PRG", "SEQ", "USR", "REL" or "DEL" | [text](#api-t-text) |
| <a id="api-t-diskFile-blocks"></a>`blocks` | how many blocks the directory says it has |  |
| <a id="api-t-diskFile-track"></a>`track` | the track its first sector is on |  |
| <a id="api-t-diskFile-sector"></a>`sector` | its first sector |  |

## <a id="api-g-disks"></a>disks

Disk images made and changed: disks.create("d64" or "d81", { name, id }), disks.open(bytes), disks.mounted (a copy of the mounted disk); a disk's files, add("name", bytes), remove, rename, sector(t, s), validate(), save("name.d64") and mount().

<a id="api-t-disks"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-disks-create"></a>`create("d64" or "d81", { name, id })` | a new, formatted disk (a 1541 disk or a 1581 disk) | [disk image](#api-t-diskImage) |
| <a id="api-t-disks-open"></a>`open(bytes)` | a disk image's bytes to work on (a D64, a G64's sectors, a D81) | [disk image](#api-t-diskImage) |
| <a id="api-t-disks-mounted"></a>`mounted` | the mounted disk to work on, a copy (a D81 that was mounted is kept for scripts), or null | [disk image](#api-t-diskImage) |
| <a id="api-t-disks-kinds"></a>`kinds` | the kinds of disk: "d64" and "d81" | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-disks-blocksFor"></a>`blocksFor(bytes or a length)` | how many blocks they take as a file |  |

### <a id="api-t-diskImage"></a>A disk image

From `disks.create(…)`, `disks.open(…)`, `disks.mounted`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-diskImage-kind"></a>`kind` | "d64" or "d81" | [text](#api-t-text) |
| <a id="api-t-diskImage-name"></a>`name` | the disk's name (set: up to 16 characters) | [text](#api-t-text) |
| <a id="api-t-diskImage-id"></a>`id` | the disk's ID (set: two characters) | [text](#api-t-text) |
| <a id="api-t-diskImage-dosType"></a>`dosType` | its DOS type: "2A", "3D" | [text](#api-t-text) |
| <a id="api-t-diskImage-tracks"></a>`tracks` | how many tracks it has |  |
| <a id="api-t-diskImage-sectors"></a>`sectors` | how many sectors it has |  |
| <a id="api-t-diskImage-size"></a>`size` | how many bytes the image is |  |
| <a id="api-t-diskImage-free"></a>`free` | blocks free, as the drive counts them |  |
| <a id="api-t-diskImage-files"></a>`files` | its directory: a list of { name, type, blocks, size, track, sector, locked, closed } | a list of [file on a disk image](#api-t-diskEntry) |
| <a id="api-t-diskImage-find"></a>`find("name")` | a file's entry, or null | [file on a disk image](#api-t-diskEntry) |
| <a id="api-t-diskImage-has"></a>`has("name")` | whether a file is on it |  |
| <a id="api-t-diskImage-read"></a>`read("name")` | a file's bytes (a PRG's with its load address first) | [bytes](#api-t-bytes) |
| <a id="api-t-diskImage-add"></a>`add("name", bytes, { type, load, replace })` | a file added in free sectors; type "prg", "seq", "usr" or "del"; load: a load address put in front | [file on a disk image](#api-t-diskEntry) |
| <a id="api-t-diskImage-remove"></a>`remove("name")` | a file taken off, its sectors free again |  |
| <a id="api-t-diskImage-rename"></a>`rename("name", "new name")` | the file under a new name |  |
| <a id="api-t-diskImage-lock"></a>`lock("name", on)` | the file locked (< in a listing) or not |  |
| <a id="api-t-diskImage-setType"></a>`setType("name", "seq")` | the file's type |  |
| <a id="api-t-diskImage-sector"></a>`sector(track, sector)` | its 256 bytes in the image: what is written there is on the disk | [bytes](#api-t-bytes) |
| <a id="api-t-diskImage-sectorsOn"></a>`sectorsOn(track)` | how many sectors a track has |  |
| <a id="api-t-diskImage-isFree"></a>`isFree(track, sector)` | whether the BAM has it as free |  |
| <a id="api-t-diskImage-allocate"></a>`allocate(track, sector)` | taken in the BAM |  |
| <a id="api-t-diskImage-release"></a>`release(track, sector)` | free in the BAM |  |
| <a id="api-t-diskImage-chain"></a>`chain("name")` | a file's sectors in order, a list of { track, sector } | [a list](#api-t-list) |
| <a id="api-t-diskImage-validate"></a>`validate()` | the BAM worked out again from the files, as the drive's V command; gives what was wrong, a text each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-diskImage-format"></a>`format("name", "id")` | everything off the disk |  |
| <a id="api-t-diskImage-list"></a>`list()` | the directory as LOAD"$" lists it, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-diskImage-bytes"></a>`bytes` | the image, as it is now | [bytes](#api-t-bytes) |
| <a id="api-t-diskImage-file"></a>`file()` | the image's bytes, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-diskImage-save"></a>`save("name.d64")` | the image a file of the run (Last run: Save…) | [text](#api-t-text) |
| <a id="api-t-diskImage-mount"></a>`mount()` | the image mounted when the run has ended well (a D81: kept for scripts) |  |

### <a id="api-t-diskEntry"></a>A file on a disk image

From `disks.create(…).files[i]`, `disks.create(…).find(…)`, `disks.create(…).add(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-diskEntry-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-diskEntry-type"></a>`type` | "prg", "seq", "usr", "del", "rel" or "cbm" | [text](#api-t-text) |
| <a id="api-t-diskEntry-blocks"></a>`blocks` | its size in blocks |  |
| <a id="api-t-diskEntry-size"></a>`size` | its size in bytes |  |
| <a id="api-t-diskEntry-track"></a>`track` | the track of its first sector |  |
| <a id="api-t-diskEntry-sector"></a>`sector` | its first sector |  |
| <a id="api-t-diskEntry-locked"></a>`locked` | true when it is locked |  |
| <a id="api-t-diskEntry-closed"></a>`closed` | false for a file that was never closed |  |

## <a id="api-g-tapes"></a>tapes

Tape images made and changed: tapes.create("tap" or "t64", { name }), tapes.open(bytes), tapes.mounted (a copy of the tape in the datasette); a tape's files, add("name", bytes, { load }), remove, rename, toT64(), toTap(), save("name.tap") and insert(); a TAP's pulses, pause() and cut().

<a id="api-t-tapes"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-tapes-create"></a>`create("tap" or "t64", { name })` | a new, empty tape (a tape's pulses, or a tape archive) | [tape image](#api-t-tapeImage) |
| <a id="api-t-tapes-open"></a>`open(bytes)` | a tape image's bytes to work on (a TAP or a T64) | [tape image](#api-t-tapeImage) |
| <a id="api-t-tapes-mounted"></a>`mounted` | the tape in the datasette to work on, a copy, or null | [tape image](#api-t-tapeImage) |
| <a id="api-t-tapes-kinds"></a>`kinds` | the kinds of tape: "tap" and "t64" | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-tapeImage"></a>A tape image

From `tapes.create(…)`, `tapes.create(…).toT64(…)`, `tapes.create(…).toTap(…)`, `tapes.open(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-tapeImage-kind"></a>`kind` | "tap" or "t64" | [text](#api-t-text) |
| <a id="api-t-tapeImage-name"></a>`name` | a T64's name (set: up to 24 characters); a TAP's file name | [text](#api-t-text) |
| <a id="api-t-tapeImage-files"></a>`files` | its files: a list of { number, name, format, type, load, end, size, seconds, errors } | a list of [file on a tape](#api-t-tapeEntry) |
| <a id="api-t-tapeImage-find"></a>`find("name" or a number)` | a file, or null | [file on a tape](#api-t-tapeEntry) |
| <a id="api-t-tapeImage-has"></a>`has("name")` | whether a file is on it |  |
| <a id="api-t-tapeImage-read"></a>`read("name" or a number)` | a file's bytes, without a load address | [bytes](#api-t-bytes) |
| <a id="api-t-tapeImage-prg"></a>`prg("name" or a number)` | a file's bytes with its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-tapeImage-add"></a>`add("name", bytes, { load, basic, header })` | a file after the last one; on a TAP in the KERNAL's format, as SAVE writes it | [file on a tape](#api-t-tapeEntry) |
| <a id="api-t-tapeImage-remove"></a>`remove("name" or a number)` | a file taken off the tape |  |
| <a id="api-t-tapeImage-rename"></a>`rename("name" or a number, "new name")` | the file under a new name |  |
| <a id="api-t-tapeImage-list"></a>`list()` | the files, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-tapeImage-size"></a>`size` | how many bytes the image is |  |
| <a id="api-t-tapeImage-bytes"></a>`bytes` | the image as it is now, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-tapeImage-file"></a>`file()` | the image's bytes | [bytes](#api-t-bytes) |
| <a id="api-t-tapeImage-save"></a>`save("name.tap")` | the image a file of the run (Last run: Save…) | [text](#api-t-text) |
| <a id="api-t-tapeImage-insert"></a>`insert()` | the image in the datasette when the run has ended well |  |
| <a id="api-t-tapeImage-toT64"></a>`toT64("name")` | a TAP's files (turbo ones too) as a T64 | [tape image](#api-t-tapeImage) |
| <a id="api-t-tapeImage-toTap"></a>`toTap()` | a T64's files written as a TAP in the KERNAL's format | [tape image](#api-t-tapeImage) |
| <a id="api-t-tapeImage-version"></a>`version` | a TAP: its version (1) |  |
| <a id="api-t-tapeImage-seconds"></a>`seconds` | a TAP: how long it plays |  |
| <a id="api-t-tapeImage-pulses"></a>`pulses` | a TAP: its pulses' lengths in cycles, a copy |  |
| <a id="api-t-tapeImage-unknown"></a>`unknown` | a TAP: the stretches no format reads: a list of { from, to, pulses, seconds, short, long } | [a list](#api-t-list) |
| <a id="api-t-tapeImage-pause"></a>`pause(seconds)` | silence at its end (a TAP) |  |
| <a id="api-t-tapeImage-addPulses"></a>`addPulses([cycles, …])` | pulses of your own at its end (a TAP) |  |
| <a id="api-t-tapeImage-cut"></a>`cut(from, to)` | the pulses from one up to another taken out; gives how many (a TAP) |  |
| <a id="api-t-tapeImage-endOfTape"></a>`endOfTape()` | the KERNAL's end-of-tape marker at its end (a TAP) |  |

### <a id="api-t-tapeEntry"></a>A file on a tape

From `tapes.create(…).files[i]`, `tapes.create(…).find(…)`, `tapes.create(…).add(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-tapeEntry-number"></a>`number` | its number on the tape, from 0 |  |
| <a id="api-t-tapeEntry-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-tapeEntry-format"></a>`format` | the loader it is in: "cbm" (the KERNAL's), "t64", "turbotape", "freeload", … | [text](#api-t-text) |
| <a id="api-t-tapeEntry-type"></a>`type` | "prg", "basic", "seq", "end" or "data" | [text](#api-t-text) |
| <a id="api-t-tapeEntry-load"></a>`load` | where it loads, or null |  |
| <a id="api-t-tapeEntry-end"></a>`end` | the address after its last byte, or null |  |
| <a id="api-t-tapeEntry-size"></a>`size` | how many bytes it is |  |
| <a id="api-t-tapeEntry-seconds"></a>`seconds` | a TAP: when it starts |  |
| <a id="api-t-tapeEntry-errors"></a>`errors` | what went wrong reading it, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

## <a id="api-g-cartridges"></a>cartridges

Cartridge images made and changed: cartridges.create("normal", { name, size, data }) with the standard structures as templates (cartridges.layouts), cartridges.fromProgram(bytes), cartridges.open(bytes), cartridges.project (a copy of the project's cartridge); a cartridge's chips, add(bank, load, bytes), read, write, peek and poke by bank, setStart(cold), save("name.crt") and run().

<a id="api-t-cartridges"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cartridges-create"></a>`create(structure, { name, size, fill, data })` | a new cartridge with a standard structure ("normal", "ulti", "ocean", "md", "easy", … or a hardware type's number), its chips filled with data in the image's order; create("custom", { name, hw, exrom, game }) is one with no chips yet | [cartridge image](#api-t-cartImage) |
| <a id="api-t-cartridges-fromProgram"></a>`fromProgram(bytes, { load, start, basic, name })` | a Magic Desk cartridge that copies the program to where it loads and starts it (RUN at $0801, else a jump) | [cartridge image](#api-t-cartImage) |
| <a id="api-t-cartridges-open"></a>`open(bytes)` | a cartridge image's bytes to work on (a .crt) | [cartridge image](#api-t-cartImage) |
| <a id="api-t-cartridges-project"></a>`project` | the project's cartridge to work on, a copy, or null | [cartridge image](#api-t-cartImage) |
| <a id="api-t-cartridges-layouts"></a>`layouts` | the standard structures: { key, id, name, sizes } | a list of [standard cartridge structure](#api-t-cartLayout) |
| <a id="api-t-cartridges-layout"></a>`layout(key, size)` | a structure with its EXROM and GAME lines, banks and chips | [standard cartridge structure](#api-t-cartLayout) |
| <a id="api-t-cartridges-types"></a>`types` | the hardware types: { id, name } | [a list](#api-t-list) |
| <a id="api-t-cartridges-structs"></a>`structs` | the fields of a cartridge's structures for blocks.struct: cbm80, vectors, header, chip |  |
| <a id="api-t-cartridges-cbm80"></a>`cbm80(cold, warm)` | the nine bytes a cartridge starts with at $8000 (the vectors and "CBM80") | [bytes](#api-t-bytes) |

### <a id="api-t-cartImage"></a>A cartridge image

From `cartridges.create(…)`, `cartridges.fromProgram(…)`, `cartridges.open(…)`, `cartridges.project`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cartImage-name"></a>`name` | the cartridge's name in the header, 32 characters at most (set too) | [text](#api-t-text) |
| <a id="api-t-cartImage-fileName"></a>`fileName` | the name its file has | [text](#api-t-text) |
| <a id="api-t-cartImage-hw"></a>`hw` | the hardware type's number (set too) |  |
| <a id="api-t-cartImage-type"></a>`type` | the hardware type's name | [text](#api-t-text) |
| <a id="api-t-cartImage-revision"></a>`revision` | the hardware revision (set too) |  |
| <a id="api-t-cartImage-version"></a>`version` | the header's version, "1.0" | [text](#api-t-text) |
| <a id="api-t-cartImage-exrom"></a>`exrom` | the EXROM line at reset: 0 active, 1 inactive (set too) |  |
| <a id="api-t-cartImage-game"></a>`game` | the GAME line at reset: 0 active, 1 inactive (set too) |  |
| <a id="api-t-cartImage-mode"></a>`mode` | the memory map the lines give: "8k", "16k", "ultimax" or "none" | [text](#api-t-text) |
| <a id="api-t-cartImage-chips"></a>`chips` | the chips, in the image's order | a list of [chip of a cartridge](#api-t-cartChip) |
| <a id="api-t-cartImage-banks"></a>`banks` | the bank numbers, in order | [a list](#api-t-list) |
| <a id="api-t-cartImage-bootBank"></a>`bootBank` | the bank the C64 starts in |  |
| <a id="api-t-cartImage-total"></a>`total` | the bytes in the chips |  |
| <a id="api-t-cartImage-size"></a>`size` | the image's size in bytes |  |
| <a id="api-t-cartImage-bytes"></a>`bytes` | the image as it is now, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-cartImage-start"></a>`start` | how the C64 starts it: { kind: "cbm80", cold, warm }, { kind: "vectors", nmi, reset, irq } or null | [how a cartridge starts](#api-t-cartStart) |
| <a id="api-t-cartImage-chip"></a>`chip(number)` | a chip | [chip of a cartridge](#api-t-cartChip) |
| <a id="api-t-cartImage-find"></a>`find(bank, address)` | the chip of a bank at an address (the bank's first without one), or null | [chip of a cartridge](#api-t-cartChip) |
| <a id="api-t-cartImage-read"></a>`read(chip)` | a chip's bytes, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-cartImage-write"></a>`write(chip, bytes, at)` | bytes into a chip, from its start or from at |  |
| <a id="api-t-cartImage-fill"></a>`fill(chip, value)` | every byte of a chip ($ff) |  |
| <a id="api-t-cartImage-peek"></a>`peek(bank, address)` | the byte a bank has at an address |  |
| <a id="api-t-cartImage-poke"></a>`poke(bank, address, value)` | set it |  |
| <a id="api-t-cartImage-get"></a>`get(bank, address, length)` | bytes of a bank from an address | [bytes](#api-t-bytes) |
| <a id="api-t-cartImage-put"></a>`put(bank, address, bytes)` | bytes into a bank from an address, over its chips |  |
| <a id="api-t-cartImage-add"></a>`add(bank, load, bytes or size, { type, fill, at })` | a new chip (a CHIP packet); type "rom", "ram", "flash" or "eeprom" | [chip of a cartridge](#api-t-cartChip) |
| <a id="api-t-cartImage-remove"></a>`remove(chip)` | take a chip out |  |
| <a id="api-t-cartImage-resize"></a>`resize(chip, size, fill)` | make a chip another size |  |
| <a id="api-t-cartImage-set"></a>`set(chip, { bank, load, type })` | a chip's bank, address and type |  |
| <a id="api-t-cartImage-setStart"></a>`setStart(cold, warm, bank)` | the CBM80 vectors and signature at $8000 (warm: $fe5e when left out) |  |
| <a id="api-t-cartImage-setVectors"></a>`setVectors({ nmi, reset, irq }, bank)` | the CPU's vectors at $fffa of an Ultimax cartridge |  |
| <a id="api-t-cartImage-list"></a>`list()` | the header and the chips, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-cartImage-file"></a>`file()` | the image's bytes | [bytes](#api-t-bytes) |
| <a id="api-t-cartImage-save"></a>`save(fileName)` | the image as a file of the run (Last run: Save…); gives the name | [text](#api-t-text) |
| <a id="api-t-cartImage-run"></a>`run(fileName)` | start the cartridge in VICE when the run has ended well |  |

### <a id="api-t-cartChip"></a>A chip of a cartridge

From `cartridges.create(…).chips[i]`, `cartridges.create(…).chip(…)`, `cartridges.create(…).find(…)`, `cartridges.create(…).add(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cartChip-number"></a>`number` | its number among the chips, from 0 |  |
| <a id="api-t-cartChip-bank"></a>`bank` | its bank |  |
| <a id="api-t-cartChip-load"></a>`load` | the address the image maps it at |  |
| <a id="api-t-cartChip-address"></a>`address` | the address the CPU sees it at |  |
| <a id="api-t-cartChip-size"></a>`size` | its size in bytes |  |
| <a id="api-t-cartChip-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-cartChip-type"></a>`type` | "rom", "ram", "flash" or "eeprom" | [text](#api-t-text) |
| <a id="api-t-cartChip-typeId"></a>`typeId` | its type's number |  |

### <a id="api-t-cartStart"></a>How a cartridge starts

From `cartridges.create(…).start`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cartStart-kind"></a>`kind` | "cbm80" or "vectors" |  |
| <a id="api-t-cartStart-cold"></a>`cold` | the cold start (cbm80) |  |
| <a id="api-t-cartStart-warm"></a>`warm` | the warm start, where RESTORE goes (cbm80) |  |
| <a id="api-t-cartStart-reset"></a>`reset` | the reset vector (vectors) |  |
| <a id="api-t-cartStart-nmi"></a>`nmi` | the NMI vector (vectors) |  |
| <a id="api-t-cartStart-irq"></a>`irq` | the IRQ vector (vectors) |  |

### <a id="api-t-cartLayout"></a>A standard cartridge structure

From `cartridges.layouts[i]`, `cartridges.layout(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-cartLayout-key"></a>`key` | its key, cartconv's: "normal", "md", "easy", … | [text](#api-t-text) |
| <a id="api-t-cartLayout-id"></a>`id` | the hardware type's number |  |
| <a id="api-t-cartLayout-name"></a>`name` | the hardware type's name | [text](#api-t-text) |
| <a id="api-t-cartLayout-sizes"></a>`sizes` | the sizes it comes in, in bytes (in cartridges.layouts) | [a list](#api-t-list) |
| <a id="api-t-cartLayout-size"></a>`size` | its bytes of ROM (of layout(key, size)) |  |
| <a id="api-t-cartLayout-exrom"></a>`exrom` | the EXROM line at reset |  |
| <a id="api-t-cartLayout-game"></a>`game` | the GAME line at reset |  |
| <a id="api-t-cartLayout-banks"></a>`banks` | how many banks |  |
| <a id="api-t-cartLayout-chips"></a>`chips` | its chips: { bank, load, size, type } | [a list](#api-t-list) |

## <a id="api-g-blocks"></a>blocks

The program's blocks: blocks.all, blocks.at(address), blocks.mark(start, end, type, { fmt, row }), blocks.struct("name", ["x: byte", "name: text[8]"]) for records of fields, blocks.define("name", …) for a custom type, a block's bytes, records, format() and split().

<a id="api-t-blocks"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-blocks-all"></a>`all` | every block of the program, in address order: a list of blocks (as they were when the run started) | a list of [block](#api-t-block) |
| <a id="api-t-blocks-count"></a>`count` | how many blocks there are |  |
| <a id="api-t-blocks-at"></a>`at(address)` | the block that has an address, or null | [block](#api-t-block) |
| <a id="api-t-blocks-in"></a>`in(start, end)` | the blocks in a range | a list of [block](#api-t-block) |
| <a id="api-t-blocks-of"></a>`of("type")` | the blocks of a type ("code", "bytes", "text", "struct", …) or of a custom type | a list of [block](#api-t-block) |
| <a id="api-t-blocks-find"></a>`find("label")` | the block with a label, or null | [block](#api-t-block) |
| <a id="api-t-blocks-mark"></a>`mark(start, end, type, { fmt, row, mc, colors, init, play, label, comment })` | as Mark as; type a type's name, a custom type or a struct | [stretch of memory](#api-t-file) |
| <a id="api-t-blocks-struct"></a>`struct("name", ["x: byte", "hp: byte dec", "handler: addr", "name: text[8]"])` | a struct, a series of fields; it reads records and marks them | [struct](#api-t-struct) |
| <a id="api-t-blocks-define"></a>`define("name", { as: "bytes", row: 40, fmt: "dec" }) or define("name", fields)` | a custom block type; mark takes its name | [block type of your own](#api-t-customType) |
| <a id="api-t-blocks-split"></a>`split(address)` | the block there cut in two at the address |  |
| <a id="api-t-blocks-auto"></a>`auto(start, end)` | what was marked there taken away: as the analysis reads it |  |
| <a id="api-t-blocks-comment"></a>`comment(address, "text")` | the comment above the block there ("" takes it away) |  |
| <a id="api-t-blocks-exclude"></a>`exclude(address, on)` | the block there left out of the build (false: in it again) |  |
| <a id="api-t-blocks-binary"></a>`binary(address, on)` | the block there saved as a binary file (false: written in the source) |  |
| <a id="api-t-blocks-text"></a>`text(start, end, "textsc")` | the bytes of a range as text, in a text type's encoding | [text](#api-t-text) |
| <a id="api-t-blocks-encode"></a>`encode("HELLO", "textsc")` | a text's bytes in a text type's encoding | [bytes](#api-t-bytes) |
| <a id="api-t-blocks-types"></a>`types` | the types mark takes: a list of names | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-blocks-defined"></a>`defined` | the custom types the script has defined so far | a list of [block type of your own](#api-t-customType) |

### <a id="api-t-block"></a>A block

From `blocks.all[i]`, `blocks.all[i].next`, `blocks.all[i].prev`, `blocks.at(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-block-start"></a>`start` | the address of its first byte |  |
| <a id="api-t-block-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-block-size"></a>`size` | how many bytes it is |  |
| <a id="api-t-block-type"></a>`type` | what it is: "code", "data", "text", "words", "table", "lohi", "sprite", "charset", "bitmap", "screen", "music", "fill", "basic", "reloc" | [text](#api-t-text) |
| <a id="api-t-block-as"></a>`as` | the type mark takes for it: "bytes", "textsc", …, or "struct" | [text](#api-t-text) |
| <a id="api-t-block-custom"></a>`custom` | the name of its custom type, or null | [text](#api-t-text) |
| <a id="api-t-block-label"></a>`label` | the label at its start, or null | [text](#api-t-text) |
| <a id="api-t-block-comment"></a>`comment` | the comment above it, or null | [text](#api-t-text) |
| <a id="api-t-block-file"></a>`file` | the program's file it is in | [text](#api-t-text) |
| <a id="api-t-block-user"></a>`user` | true when it was marked (by you or a script), false as the analysis found it |  |
| <a id="api-t-block-confidence"></a>`confidence` | how sure the analysis is, 0 to 1 |  |
| <a id="api-t-block-why"></a>`why` | what the analysis found it by | [text](#api-t-text) |
| <a id="api-t-block-entropy"></a>`entropy` | bits a byte |  |
| <a id="api-t-block-excluded"></a>`excluded` | true when it is left out of the build |  |
| <a id="api-t-block-binary"></a>`binary` | true when it is saved as a binary file |  |
| <a id="api-t-block-fmt"></a>`fmt` | how its numbers are written: "hex", "dec", "bin", or null |  |
| <a id="api-t-block-row"></a>`row` | how many go on a line, or null |  |
| <a id="api-t-block-enc"></a>`enc` | a text's encoding, else null |  |
| <a id="api-t-block-mc"></a>`mc` | graphics: true multicolour, false hires, null as the VIC registers say |  |
| <a id="api-t-block-colors"></a>`colors` | sprites: the colours they are drawn in, or null | [colours](#api-t-libColors) |
| <a id="api-t-block-init"></a>`init` | music: its init routine, else null |  |
| <a id="api-t-block-play"></a>`play` | music: its play routine, else null |  |
| <a id="api-t-block-struct"></a>`struct` | a struct block's struct, else null | [struct](#api-t-struct) |
| <a id="api-t-block-records"></a>`records` | a struct block's records: a list of { field: value }, else null | [a list](#api-t-list) |
| <a id="api-t-block-bytes"></a>`bytes` | its bytes, as mem has them now | [bytes](#api-t-bytes) |
| <a id="api-t-block-text"></a>`text` | a text block's text, else null | [text](#api-t-text) |
| <a id="api-t-block-words"></a>`words` | its bytes as 16-bit values, low byte first | [a list](#api-t-list) |
| <a id="api-t-block-next"></a>`next` | the block after it, or null | [block](#api-t-block) |
| <a id="api-t-block-prev"></a>`prev` | the block before it, or null | [block](#api-t-block) |
| <a id="api-t-block-mark"></a>`mark(type, { fmt, row, … })` | the block marked as a type, a custom type or a struct | [stretch of memory](#api-t-file) |
| <a id="api-t-block-format"></a>`format({ fmt, row, mc, colors })` | how it is written changed, its type kept | [stretch of memory](#api-t-file) |
| <a id="api-t-block-setLabel"></a>`setLabel("name")` | the label at its start |  |
| <a id="api-t-block-setComment"></a>`setComment("text")` | the comment above it ("" takes it away) |  |
| <a id="api-t-block-split"></a>`split(address)` | cut in two at an address inside it |  |
| <a id="api-t-block-auto"></a>`auto()` | what was marked taken away: as the analysis reads it |  |
| <a id="api-t-block-exclude"></a>`exclude(on)` | left out of the build (false: in it again) |  |
| <a id="api-t-block-asBinary"></a>`asBinary(on)` | saved as a binary file (false: written in the source) |  |
| <a id="api-t-block-junk"></a>`junk()` | its bytes are junk, left out of everything |  |

### <a id="api-t-libColors"></a>Colours

From `blocks.all[i].colors`, `library.items[i].colors`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-libColors-bg"></a>`bg` | the background, a C64 colour 0-15 |  |
| <a id="api-t-libColors-fg"></a>`fg` | a set pixel (hires), or the pair 11 |  |
| <a id="api-t-libColors-mc1"></a>`mc1` | the pair 01 |  |
| <a id="api-t-libColors-mc2"></a>`mc2` | the pair 10 |  |

### <a id="api-t-struct"></a>A struct

From `blocks.all[i].struct`, `blocks.struct(…)`, `blocks.define(…).struct`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-struct-name"></a>`name` | its name, or null | [text](#api-t-text) |
| <a id="api-t-struct-size"></a>`size` | how many bytes a record is |  |
| <a id="api-t-struct-fields"></a>`fields` | its fields: a list of { name, type, count, fmt, enc, offset, size, text } | a list of [field of a struct](#api-t-structField) |
| <a id="api-t-struct-text"></a>`text` | its fields in a line: "x: byte, name: text[8]" | [text](#api-t-text) |
| <a id="api-t-struct-read"></a>`read(address)` | the record there: { field: value }, a text field a text, a field with a count a list |  |
| <a id="api-t-struct-records"></a>`records(address, count)` | that many records from there, a list |  |
| <a id="api-t-struct-write"></a>`write(address, { field: value })` | the fields given written into mem; gives the address after the record |  |
| <a id="api-t-struct-offset"></a>`offset("field")` | where a field is in the record |  |
| <a id="api-t-struct-mark"></a>`mark(start, end, { label, comment })` | the range marked as records of the struct, a line a field in the listing | [stretch of memory](#api-t-file) |
| <a id="api-t-struct-markRecords"></a>`markRecords(start, count, { label, comment })` | that many records marked | [stretch of memory](#api-t-file) |

### <a id="api-t-structField"></a>A field of a struct

From `blocks.all[i].struct.fields[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-structField-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-structField-type"></a>`type` | "byte", "word", "addr" or "text" | [text](#api-t-text) |
| <a id="api-t-structField-count"></a>`count` | how many |  |
| <a id="api-t-structField-fmt"></a>`fmt` | the number format, when it has one |  |
| <a id="api-t-structField-enc"></a>`enc` | a text's encoding |  |
| <a id="api-t-structField-offset"></a>`offset` | where it is in the record |  |
| <a id="api-t-structField-size"></a>`size` | how many bytes it is |  |
| <a id="api-t-structField-text"></a>`text` | its type as it is written: "byte[40] dec" | [text](#api-t-text) |

### <a id="api-t-customType"></a>A block type of your own

From `blocks.define(…)`, `blocks.defined[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-customType-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-customType-as"></a>`as` | the type it is: "bytes", "textsc", … | [text](#api-t-text) |
| <a id="api-t-customType-struct"></a>`struct` | its struct, or null | [struct](#api-t-struct) |
| <a id="api-t-customType-size"></a>`size` | a struct's record size, else null |  |
| <a id="api-t-customType-mark"></a>`mark(start, end, { label, comment })` | the range marked as this type | [stretch of memory](#api-t-file) |

## <a id="api-g-sid"></a>sid

SID music: sid.tunes (the program's music, each with sid(), player() and run()), sid.parse(file), sid.make(bytes, { load, init, play }), sid.run({ init, play }) frame by frame, sid.play(tune) in Mimir, VICE or DeepSID.

<a id="api-t-sid"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sid-tunes"></a>`tunes` | the program's music blocks: a list of tunes (empty when it has none) | a list of [tune of the program](#api-t-tune) |
| <a id="api-t-sid-tune"></a>`tune` | the first tune, or null | [tune of the program](#api-t-tune) |
| <a id="api-t-sid-at"></a>`at(address)` | the tune that covers an address, or null | [tune of the program](#api-t-tune) |
| <a id="api-t-sid-parse"></a>`parse(file)` | a .sid file read: { name, author, released, start, end, size, init, play, songs, song, rsid, bytes } | [.sid file read](#api-t-sidFile) |
| <a id="api-t-sid-make"></a>`make(bytes, { load, init, play, name, author, released, song, songs, rsid })` | a .sid file of bytes | [bytes](#api-t-bytes) |
| <a id="api-t-sid-load"></a>`load(file, at)` | a .sid file's bytes copied into mem where they load (or at an address) | [.sid file read](#api-t-sidFile) |
| <a id="api-t-sid-run"></a>`run({ init, play, song, a, x, y, frames })` | a player run in a copy of mem: init, then play once a frame; gives what it wrote to the SID | [player run frame by frame](#api-t-sidRun) |
| <a id="api-t-sid-player"></a>`player(tune, .sid file or { bytes, load, init, play }, { song, title })` | the PRG that plays it in VICE | [player prg](#api-t-sidPlayer) |
| <a id="api-t-sid-play"></a>`play(tune, .sid file or { bytes, load, init, play }, { song, in })` | played when the run has ended well, in Mimir's SID player, VICE or DeepSID (in: "mimir", "vice", "deepsid") |  |
| <a id="api-t-sid-note"></a>`note(frequency, { ntsc })` | a voice's frequency value as { name, octave, hz, cents }, or null for 0 | [note](#api-t-sidNote) |
| <a id="api-t-sid-voices"></a>`voices(registers)` | a dump's 25 registers read: the three voices, with volume, cutoff, resonance and filtered | [sid's three voices](#api-t-voices) |
| <a id="api-t-sid-noteTables"></a>`noteTables()` | where note frequency tables are in mem: a list of { start, end } | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-sid-musicPlayer"></a>`musicPlayer` | where music plays (Settings → Toolchain): "Mimir", "VICE" or "DeepSID" | [text](#api-t-text) |
| <a id="api-t-sid-requests"></a>`requests` | what the script has asked to be played so far, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-tune"></a>A tune of the program

From `sid.tunes[i]`, `sid.tune`, `sid.at(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-tune-name"></a>`name` | the block's label | [text](#api-t-text) |
| <a id="api-t-tune-file"></a>`file` | the program's file it is in | [text](#api-t-text) |
| <a id="api-t-tune-start"></a>`start` | the address of the block's first byte |  |
| <a id="api-t-tune-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-tune-size"></a>`size` | how many bytes the block is |  |
| <a id="api-t-tune-bytes"></a>`bytes` | the block's bytes | [bytes](#api-t-bytes) |
| <a id="api-t-tune-init"></a>`init` | the player's init routine |  |
| <a id="api-t-tune-play"></a>`play` | the player's play routine (0: a sample player, nothing is called each frame) |  |
| <a id="api-t-tune-song"></a>`song` | the song the program starts (0: the first) |  |
| <a id="api-t-tune-songs"></a>`songs` | how many songs its .sid says it has |  |
| <a id="api-t-tune-samples"></a>`samples` | a sample player's { nmi, hz }, else null |  |
| <a id="api-t-tune-why"></a>`why` | what the analysis found it by, a text each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-tune-score"></a>`score` | how sure the analysis is |  |
| <a id="api-t-tune-plays"></a>`plays` | what it plays with in Mimir, in VICE, in DeepSID and as a .sid: { start, end, bytes, init, play, parts, routine, problem, alone } | [what a tune plays with](#api-t-tunePlays) |
| <a id="api-t-tune-sid"></a>`sid({ name, author, released })` | its .sid file, as the export writes it | [bytes](#api-t-bytes) |
| <a id="api-t-tune-player"></a>`player({ song, title })` | the PRG that plays it in VICE: { prg, port, driver, screen, warnings } | [player prg](#api-t-sidPlayer) |
| <a id="api-t-tune-run"></a>`run({ song, frames })` | it run on its own: init, then play once a frame; gives what it wrote to the SID | [player run frame by frame](#api-t-sidRun) |

### <a id="api-t-tunePlays"></a>What a tune plays with

From `sid.tunes[i].plays`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-tunePlays-start"></a>`start` | where the bytes that play go |  |
| <a id="api-t-tunePlays-end"></a>`end` | the address after their last byte |  |
| <a id="api-t-tunePlays-bytes"></a>`bytes` | the bytes that play: the block, and a routine of Mimir's next to it when it needs one | [bytes](#api-t-bytes) |
| <a id="api-t-tunePlays-init"></a>`init` | what is called to start a song: the player's init, or Mimir's routine that calls it |  |
| <a id="api-t-tunePlays-play"></a>`play` | what is called each frame (0: nothing) |  |
| <a id="api-t-tunePlays-parts"></a>`parts` | a sample player's bytes outside the block (its samples and song): a list of { start, end, bytes } |  |
| <a id="api-t-tunePlays-routine"></a>`routine` | what Mimir's routine next to the block does, a text; null when init is the player's own | [text](#api-t-text) |
| <a id="api-t-tunePlays-problem"></a>`problem` | why it may not play as the program plays it, or null | [text](#api-t-text) |
| <a id="api-t-tunePlays-alone"></a>`alone` | why it does not play with only these bytes in memory, or null | [text](#api-t-text) |

### <a id="api-t-sidPlayer"></a>A player PRG

From `sid.tunes[i].player(…)`, `sid.player(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sidPlayer-prg"></a>`prg` | the PRG that plays the tune when it is run: start it with build.start(prg) or save it | [bytes](#api-t-bytes) |
| <a id="api-t-sidPlayer-port"></a>`port` | the processor port ($01) while it plays |  |
| <a id="api-t-sidPlayer-driver"></a>`driver` | where the player's own code runs: { start, end } | [stretch of memory](#api-t-file) |
| <a id="api-t-sidPlayer-screen"></a>`screen` | true when its screen shows the addresses and the song |  |
| <a id="api-t-sidPlayer-warnings"></a>`warnings` | what may not play as on the C64 the program ran on, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-sidRun"></a>A player run frame by frame

From `sid.tunes[i].run(…)`, `sid.run(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sidRun-plays"></a>`plays` | true when it ran as music does: init and every play call returned, and the SID was written |  |
| <a id="api-t-sidRun-samples"></a>`samples` | true for a sample player's run (from its timer interrupt) |  |
| <a id="api-t-sidRun-init"></a>`init` | true when init returned |  |
| <a id="api-t-sidRun-played"></a>`played` | the play calls (frames) that returned |  |
| <a id="api-t-sidRun-frames"></a>`frames` | the frames asked for |  |
| <a id="api-t-sidRun-stop"></a>`stop` | why the run stopped early, or null | [text](#api-t-text) |
| <a id="api-t-sidRun-registers"></a>`registers` | how many SID registers were written (a sample player: a list of { register, writes, values }) |  |
| <a id="api-t-sidRun-notes"></a>`notes` | the notes started (a voice's gate switched on) |  |
| <a id="api-t-sidRun-heard"></a>`heard` | the notes started that can be heard |  |
| <a id="api-t-sidRun-dump"></a>`dump` | the SID's 25 registers after init (dump[0]) and after each play call: a list of bytes | [a list](#api-t-list) of [bytes](#api-t-bytes) |
| <a id="api-t-sidRun-used"></a>`used` | the bytes the player ran or read: a list of { start, end } | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-sidRun-ran"></a>`ran` | the bytes it ran as code: a list of { start, end } | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-sidRun-initCycles"></a>`initCycles` | the cycles init took |  |
| <a id="api-t-sidRun-maxCycles"></a>`maxCycles` | the most cycles one play call took |  |
| <a id="api-t-sidRun-hz"></a>`hz` | a sample player: samples a second |  |

### <a id="api-t-sidFile"></a>A .sid file read

From `sid.parse(…)`, `sid.load(…)`, `library.items[i].tune`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sidFile-name"></a>`name` | the tune's name | [text](#api-t-text) |
| <a id="api-t-sidFile-author"></a>`author` | its author | [text](#api-t-text) |
| <a id="api-t-sidFile-released"></a>`released` | the year and who released it | [text](#api-t-text) |
| <a id="api-t-sidFile-start"></a>`start` | where its bytes load |  |
| <a id="api-t-sidFile-end"></a>`end` | the address after their last byte |  |
| <a id="api-t-sidFile-size"></a>`size` | how many bytes |  |
| <a id="api-t-sidFile-init"></a>`init` | its init routine |  |
| <a id="api-t-sidFile-play"></a>`play` | its play routine (0: init starts the interrupts that play) |  |
| <a id="api-t-sidFile-songs"></a>`songs` | how many songs it has |  |
| <a id="api-t-sidFile-song"></a>`song` | the song it starts with (0: the first) |  |
| <a id="api-t-sidFile-rsid"></a>`rsid` | true for an RSID: it runs as on a real C64 |  |
| <a id="api-t-sidFile-bytes"></a>`bytes` | its bytes, without the header and the load address | [bytes](#api-t-bytes) |

### <a id="api-t-sidNote"></a>A note

From `sid.note(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sidNote-name"></a>`name` | the note, such as "A-4" | [text](#api-t-text) |
| <a id="api-t-sidNote-octave"></a>`octave` | its octave |  |
| <a id="api-t-sidNote-hz"></a>`hz` | the frequency in Hz |  |
| <a id="api-t-sidNote-cents"></a>`cents` | how far from the note it is, in cents |  |

### <a id="api-t-voices"></a>The SID's three voices

From `sid.voices(…)`, `sid.voices(…).filter(…)`, `sid.voices(…).slice(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-voices-length"></a>`length` | how many there are |  |
| <a id="api-t-voices-forEach"></a>`forEach(x => …)` | once for each |  |
| <a id="api-t-voices-map"></a>`map(x => …)` | a list of what each gives | [a list](#api-t-list) |
| <a id="api-t-voices-filter"></a>`filter(x => …)` | those for which it is true | [sid's three voices](#api-t-voices) |
| <a id="api-t-voices-find"></a>`find(x => …)` | the first for which it is true | [voice of the sid](#api-t-voice) |
| <a id="api-t-voices-some"></a>`some(x => …)` | whether it is true for any |  |
| <a id="api-t-voices-every"></a>`every(x => …)` | whether it is true for all |  |
| <a id="api-t-voices-findIndex"></a>`findIndex(x => …)` | where the first such one is, or -1 |  |
| <a id="api-t-voices-slice"></a>`slice(from, to)` | a part of it, as a list of its own | [sid's three voices](#api-t-voices) |
| <a id="api-t-voices-join"></a>`join(", ")` | one text of them all | [text](#api-t-text) |
| <a id="api-t-voices-volume"></a>`volume` | the volume, 0-15 |  |
| <a id="api-t-voices-cutoff"></a>`cutoff` | the filter's cutoff, 0-2047 |  |
| <a id="api-t-voices-resonance"></a>`resonance` | the filter's resonance, 0-15 |  |
| <a id="api-t-voices-filtered"></a>`filtered` | which voices go through the filter: true or false for each |  |

### <a id="api-t-voice"></a>A voice of the SID

From `sid.voices(…).find(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-voice-note"></a>`note` | the note its frequency is, such as "A-4" ("---" for 0) | [text](#api-t-text) |
| <a id="api-t-voice-frequency"></a>`frequency` | its frequency value (registers 0 and 1) |  |
| <a id="api-t-voice-pulse"></a>`pulse` | its pulse width, 0-4095 |  |
| <a id="api-t-voice-wave"></a>`wave` | its waveform: "triangle", "sawtooth", "pulse", "noise", or several with + | [text](#api-t-text) |
| <a id="api-t-voice-gate"></a>`gate` | true while its note is held |  |
| <a id="api-t-voice-control"></a>`control` | its control register |  |
| <a id="api-t-voice-attack"></a>`attack` | attack, 0-15 |  |
| <a id="api-t-voice-decay"></a>`decay` | decay, 0-15 |  |
| <a id="api-t-voice-sustain"></a>`sustain` | sustain, 0-15 |  |
| <a id="api-t-voice-release"></a>`release` | release, 0-15 |  |

## <a id="api-g-library"></a>library

The library of SIDs, sprites, charsets and bitmaps: library.items (and sids, sprites, chars, bitmaps), library.find("name"), an item's bytes, put(at) and asFile(), library.add(kind, bytes, { name }).

<a id="api-t-library"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-library-items"></a>`items` | everything in the library: a list of items | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-sids"></a>`sids` | its SID music | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-sprites"></a>`sprites` | its sprites | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-chars"></a>`chars` | its charsets | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-bitmaps"></a>`bitmaps` | its pictures | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-find"></a>`find("name", kind)` | an item by its name or its file's name, or null | [item of the library](#api-t-libItem) |
| <a id="api-t-library-search"></a>`search("text", kind)` | the items whose name, file or source has the text | a list of [item of the library](#api-t-libItem) |
| <a id="api-t-library-same"></a>`same(kind, bytes)` | the item that holds these bytes already, or null | [item of the library](#api-t-libItem) |
| <a id="api-t-library-add"></a>`add(kind, bytes, { name, from, mc, colors, load, format, author })` | added when the run has ended well; kind "sid", "sprites", "chars" or "bitmaps" |  |
| <a id="api-t-library-folder"></a>`folder` | the library's folder on the PC | [text](#api-t-text) |
| <a id="api-t-library-requests"></a>`requests` | what the script has asked to be added so far, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-libItem"></a>An item of the library

From `library.items[i]`, `library.sids[i]`, `library.sprites[i]`, `library.chars[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-libItem-kind"></a>`kind` | its kind: "sid", "sprites", "chars" or "bitmaps" | [text](#api-t-text) |
| <a id="api-t-libItem-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-libItem-file"></a>`file` | its file's name in its kind's folder | [text](#api-t-text) |
| <a id="api-t-libItem-bytes"></a>`bytes` | its bytes: a .sid whole, sprites and a charset without a load address, a picture as bitmap, screen, colour RAM and background | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-size"></a>`size` | how many bytes |  |
| <a id="api-t-libItem-load"></a>`load` | the load address its file has, or null |  |
| <a id="api-t-libItem-count"></a>`count` | how many sprites or characters it has (else 1) |  |
| <a id="api-t-libItem-mc"></a>`mc` | true when it is multicolour |  |
| <a id="api-t-libItem-colors"></a>`colors` | the colours it is drawn in: { bg, fg, mc1, mc2 }, or null | [colours](#api-t-libColors) |
| <a id="api-t-libItem-from"></a>`from` | where it was taken from: { text, project, file, disk, start, end }, or null | [where a library item came from](#api-t-libFrom) |
| <a id="api-t-libItem-added"></a>`added` | when it was added (ms, for new Date) |  |
| <a id="api-t-libItem-hash"></a>`hash` | its bytes' hash | [text](#api-t-text) |
| <a id="api-t-libItem-own"></a>`own` | true for a file put in the folder by hand |  |
| <a id="api-t-libItem-put"></a>`put(at)` | its bytes copied into mem (a SID and a charset with a load address where they load; a picture with put({ bitmap, screen, colorRam })); gives { start, end } | [stretch of memory](#api-t-file) |
| <a id="api-t-libItem-asFile"></a>`asFile(format)` | it as a file: the .sid, the sprites, the charset with its load address, the picture in a format | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-tune"></a>`tune` | a SID: { name, author, released, start, end, size, init, play, songs, song, rsid, bytes } | [.sid file read](#api-t-sidFile) |
| <a id="api-t-libItem-sprite"></a>`sprite(i)` | one sprite's 64 bytes (sprites) | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-char"></a>`char(i)` | one character's 8 bytes (a charset) | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-bitmap"></a>`bitmap` | a picture: its 8000 bytes of bitmap | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-screen"></a>`screen` | a picture: its 1000 bytes of screen | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-colorRam"></a>`colorRam` | a picture: its 1000 bytes of colour RAM | [bytes](#api-t-bytes) |
| <a id="api-t-libItem-background"></a>`background` | a picture: its background colour |  |

### <a id="api-t-libFrom"></a>Where a library item came from

From `library.items[i].from`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-libFrom-text"></a>`text` | what its name says about where it is from | [text](#api-t-text) |
| <a id="api-t-libFrom-project"></a>`project` | the project | [text](#api-t-text) |
| <a id="api-t-libFrom-file"></a>`file` | the file the bytes were in | [text](#api-t-text) |
| <a id="api-t-libFrom-disk"></a>`disk` | the disk or tape the file was on | [text](#api-t-text) |
| <a id="api-t-libFrom-start"></a>`start` | where the bytes were in memory |  |
| <a id="api-t-libFrom-end"></a>`end` | the address after their last byte |  |

## <a id="api-g-loader"></a>loader

The loader of the mounted disk or tape, as its loader tab shows it, or null: loader.files, loader.groups, loader.find("name"), loader.load("name"), loader.script.

<a id="api-t-loader"></a>

<a id="api-g-loaders"></a>`loaders` is a list of these: the loaders of the mounted disk and the tape: a list (empty when Mimir knows none).

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-loader-name"></a>`name` | which loader: "Spindle", "Sparkle", "Krill's loader", "Tape", … | [text](#api-t-text) |
| <a id="api-t-loader-disk"></a>`disk` | the name of the disk image or tape it is on | [text](#api-t-text) |
| <a id="api-t-loader-files"></a>`files` | every file the loader loads, in the order they load: a list of { name, group, index, start, end, size, bytes, prg } | a list of [file of a loader](#api-t-loaderFile) |
| <a id="api-t-loader-groups"></a>`groups` | what one call of the loader loads together (a job, a bundle, a part; else a file each): a list of { name, what, files, start, end, size } | a list of [group of a loader's files](#api-t-loaderGroup) |
| <a id="api-t-loader-find"></a>`find("name" or number)` | a file by its name (with or without its extension) or its number; null when there is none | [file of a loader](#api-t-loaderFile) |
| <a id="api-t-loader-group"></a>`group("name" or number)` | a group by its name or its number; null when there is none | [group of a loader's files](#api-t-loaderGroup) |
| <a id="api-t-loader-load"></a>`load(file or group, at)` | its bytes copied into mem where it loads (a file elsewhere with at); gives { start, end } | [stretch of memory](#api-t-file) |
| <a id="api-t-loader-at"></a>`at(address)` | the files that cover an address when they are loaded | a list of [file of a loader](#api-t-loaderFile) |
| <a id="api-t-loader-script"></a>`script` | the loader script as the tab writes it, one text | [text](#api-t-text) |
| <a id="api-t-loader-lines"></a>`lines` | the loader script, a line each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-loaderFile"></a>A file of a loader

From `loader.files[i]`, `loader.groups[i].files[i]`, `loader.find(…)`, `loader.at(…)[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-loaderFile-name"></a>`name` | the file's name, as the loader tab names it | [text](#api-t-text) |
| <a id="api-t-loaderFile-group"></a>`group` | the name of the group it is in | [text](#api-t-text) |
| <a id="api-t-loaderFile-index"></a>`index` | its number in loader.files |  |
| <a id="api-t-loaderFile-start"></a>`start` | where it loads |  |
| <a id="api-t-loaderFile-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-loaderFile-size"></a>`size` | how many bytes |  |
| <a id="api-t-loaderFile-bytes"></a>`bytes` | its bytes, without a load address (unpacked where the tab unpacks it) | [bytes](#api-t-bytes) |
| <a id="api-t-loaderFile-prg"></a>`prg` | it as a PRG, its load address first | [bytes](#api-t-bytes) |

### <a id="api-t-loaderGroup"></a>A group of a loader's files

From `loader.groups[i]`, `loader.group(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-loaderGroup-name"></a>`name` | the group's name: "job03", "bundle01", a file's name | [text](#api-t-text) |
| <a id="api-t-loaderGroup-what"></a>`what` | what it is, in words | [text](#api-t-text) |
| <a id="api-t-loaderGroup-files"></a>`files` | its files: a list of { name, start, end, size, bytes, prg } | a list of [file of a loader](#api-t-loaderFile) |
| <a id="api-t-loaderGroup-start"></a>`start` | the lowest address its files load at |  |
| <a id="api-t-loaderGroup-end"></a>`end` | the address after the highest byte they load |  |
| <a id="api-t-loaderGroup-size"></a>`size` | its files' bytes together |  |

## <a id="api-g-sindri"></a>sindri

Sindri, Mimir's C64 and unpacker: sindri.unpack(prg), sindri.c64(), sindri.disassemble(at), sindri.basic().

<a id="api-t-sindri"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-sindri-unpack"></a>`unpack(prg, { disk, entry, port })` | Sindri's unpacker run on a PRG (the program's first file when none is given); gives { unpacked, packer, start, end, entry, bytes, prg, layers, … } | [what sindri's unpacker gave](#api-t-unpacked) |
| <a id="api-t-sindri-c64"></a>`c64({ disk, program })` | a whole C64 at READY, the program in its RAM and the disk in its 1541 (the ROMs are needed) | [whole c64](#api-t-machine) |
| <a id="api-t-sindri-disassemble"></a>`disassemble(at, count, bytes)` | so many instructions of mem (or of bytes) from an address, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-sindri-basic"></a>`basic(at)` | the BASIC program at an address ($0801 when none is given) as its lines | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-sindri-sys"></a>`sys(at)` | the address the BASIC program's SYS goes to, or null |  |
| <a id="api-t-sindri-prg"></a>`prg(start, end)` | the bytes of mem from start up to end as a PRG, its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-sindri-roms"></a>`roms` | where the C64's ROMs are from, or "stand-ins" when there are none | [text](#api-t-text) |

### <a id="api-t-unpacked"></a>What Sindri's unpacker gave

From `sindri.unpack(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-unpacked-unpacked"></a>`unpacked` | true when Sindri got to a program under a packer |  |
| <a id="api-t-unpacked-packer"></a>`packer` | the packers it went through, by name ("" when it knew none) | [text](#api-t-text) |
| <a id="api-t-unpacked-start"></a>`start` | the address of the unpacked program's first byte |  |
| <a id="api-t-unpacked-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-unpacked-entry"></a>`entry` | where the unpacked program starts |  |
| <a id="api-t-unpacked-port"></a>`port` | the value of $01 it starts with |  |
| <a id="api-t-unpacked-basic"></a>`basic` | true when it starts with RUN, not at an address |  |
| <a id="api-t-unpacked-bytes"></a>`bytes` | the unpacked program's bytes, from start | [bytes](#api-t-bytes) |
| <a id="api-t-unpacked-prg"></a>`prg` | the unpacked program as a PRG, its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-unpacked-layers"></a>`layers` | what ran, layer by layer: a list of { index, entry, kind, packer, instructions, written, what } | a list of [layer of an unpacking](#api-t-layer) |
| <a id="api-t-unpacked-listing"></a>`listing` | the BASIC lines the file starts with | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-unpacked-stop"></a>`stop` | why Sindri stopped, as a text | [text](#api-t-text) |
| <a id="api-t-unpacked-drive"></a>`drive` | what the 1541 did, when the disk was used |  |
| <a id="api-t-unpacked-cycles"></a>`cycles` | the cycles the run took |  |
| <a id="api-t-unpacked-ms"></a>`ms` | the milliseconds the run took |  |

### <a id="api-t-layer"></a>A layer of an unpacking

From `sindri.unpack(…).layers[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-layer-index"></a>`index` | its number, from 0 |  |
| <a id="api-t-layer-entry"></a>`entry` | where it started |  |
| <a id="api-t-layer-kind"></a>`kind` | what it is: a packer's stage, a loader, the program … | [text](#api-t-text) |
| <a id="api-t-layer-packer"></a>`packer` | the packer's name, or null | [text](#api-t-text) |
| <a id="api-t-layer-instructions"></a>`instructions` | how many instructions it ran |  |
| <a id="api-t-layer-written"></a>`written` | the memory it wrote: a list of { start, end } | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-layer-what"></a>`what` | what it did, as a sentence | [text](#api-t-text) |

### <a id="api-t-machine"></a>A whole C64

From `sindri.c64(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-machine-mem"></a>`mem` | the C64's RAM (64 KB): its own, not the script's mem | [bytes](#api-t-bytes) |
| <a id="api-t-machine-run"></a>`run({ until, cycles })` | run on from its PC until an address (or one of several), or for so many cycles; gives { reason, pc, cycles } | [what a machine's run gave](#api-t-ran) |
| <a id="api-t-machine-call"></a>`call("name" or address, { a, x, y, c })` | call a routine with the ROMs, the I/O and the interrupts there; gives { a, x, y, p, c, z, n } | [what a call leaves in the registers](#api-t-regs) |
| <a id="api-t-machine-type"></a>`type("RUN\r")` | keys into the keyboard buffer (at most 10; \r is RETURN) |  |
| <a id="api-t-machine-screen"></a>`screen()` | the text screen as its 25 lines | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-machine-picture"></a>`picture()` | its screen as the VIC shows it now, the border with it: { width, height, pixels, x, y } (384 × 272, a C64 colour a pixel; pictures.save(pic, "shot.png") and the rest take it) | [picture](#api-t-picture) |
| <a id="api-t-machine-load"></a>`load(bytes, at)` | bytes into its RAM |  |
| <a id="api-t-machine-loadPrg"></a>`loadPrg(prg)` | a PRG into its RAM; gives its load address |  |
| <a id="api-t-machine-peek"></a>`peek(address)` | a byte as the CPU reads it (a ROM where one is mapped in) |  |
| <a id="api-t-machine-pc"></a>`pc` | the program counter, read and set |  |
| <a id="api-t-machine-a"></a>`a` | A, read and set |  |
| <a id="api-t-machine-x"></a>`x` | X, read and set |  |
| <a id="api-t-machine-y"></a>`y` | Y, read and set |  |
| <a id="api-t-machine-s"></a>`s` | the stack pointer, read and set |  |
| <a id="api-t-machine-p"></a>`p` | the status register (N V - B D I Z C), read and set |  |
| <a id="api-t-machine-cycles"></a>`cycles` | the cycles it has run |  |

### <a id="api-t-ran"></a>What a machine's run gave

From `sindri.c64(…).run(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-ran-reason"></a>`reason` | why it stopped: "until" (it got to the address), "cycles" or "jam" |  |
| <a id="api-t-ran-pc"></a>`pc` | where it is |  |
| <a id="api-t-ran-cycles"></a>`cycles` | the cycles this run took |  |

### <a id="api-t-picture"></a>A picture

From `sindri.c64(…).picture(…)`, `debug.start(…).takeSnapshot(…).picture(…)`, `debug.c64(…).picture(…)`, `debug.live.picture(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-picture-width"></a>`width` | how many pixels wide |  |
| <a id="api-t-picture-height"></a>`height` | how many pixels high |  |
| <a id="api-t-picture-pixels"></a>`pixels` | a C64 colour (0-15) a pixel, row by row | [bytes](#api-t-bytes) |
| <a id="api-t-picture-x"></a>`x` | where the 40 × 25 characters start: the column of their first pixel |  |
| <a id="api-t-picture-y"></a>`y` | the row of their first pixel |  |
| <a id="api-t-picture-mc"></a>`mc` | read and draw: true for a multicolour bitmap |  |
| <a id="api-t-picture-bitmap"></a>`bitmap` | read and draw: its 8000 bytes of bitmap | [bytes](#api-t-bytes) |
| <a id="api-t-picture-screen"></a>`screen` | read and draw: its 1000 bytes of screen | [bytes](#api-t-bytes) |
| <a id="api-t-picture-colorRam"></a>`colorRam` | read and draw: its 1000 bytes of colour RAM | [bytes](#api-t-bytes) |
| <a id="api-t-picture-background"></a>`background` | read and draw: its background colour |  |
| <a id="api-t-picture-format"></a>`format` | read: the paint program's format it was in | [text](#api-t-text) |

## <a id="api-g-brokkr"></a>brokkr

Brokkr, Mimir's cruncher: brokkr.pack(prg) for a file that unpacks itself, brokkr.crunch(bytes), brokkr.decrunch(stream), brokkr.mem(bytes, start).

<a id="api-t-brokkr"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-brokkr-pack"></a>`pack(prg, { format, start, effect, effort, port, irq })` | a PRG (the program's first file when none is given) as a file that unpacks itself; gives { prg, bytes, load, end, size, from, saved, format, entry, … } | [packed program](#api-t-packed) |
| <a id="api-t-brokkr-crunch"></a>`crunch(bytes, { format, backward, effort })` | a bare stream of the bytes; gives { bytes, size, from, saved, format } | [crunched stream](#api-t-crunched) |
| <a id="api-t-brokkr-decrunch"></a>`decrunch(stream, { format, backward })` | the bytes of a bare stream again | [bytes](#api-t-bytes) |
| <a id="api-t-brokkr-mem"></a>`mem(bytes, start, { format, forward, load, effort })` | a stream with the data's address, loaded where it decrunches in place; gives { bytes, start, end, inPlace, size, … } | [stream crunched in place](#api-t-memFile) |
| <a id="api-t-brokkr-decruncher"></a>`decruncher({ format, zp, at })` | the 6510 source (Kick Assembler) of the routine that decrunches a mem file | [text](#api-t-text) |
| <a id="api-t-brokkr-formats"></a>`formats` | the formats: "exomizer" (Exomizer 3's), "brokkr" (smaller, slower to unpack) and "fast" (a little larger, quick) | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-packed"></a>A packed program

From `brokkr.pack(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-packed-prg"></a>`prg` | the packed file as a PRG, its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-packed-bytes"></a>`bytes` | the packed file's bytes, without the load address | [bytes](#api-t-bytes) |
| <a id="api-t-packed-load"></a>`load` | where the packed file loads ($0801) |  |
| <a id="api-t-packed-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-packed-size"></a>`size` | the packed file's size in bytes, with its load address |  |
| <a id="api-t-packed-from"></a>`from` | the size of the file it was made from |  |
| <a id="api-t-packed-saved"></a>`saved` | how much smaller it is, in per cent |  |
| <a id="api-t-packed-format"></a>`format` | the format it is in: "exomizer", "brokkr" or "fast" | [text](#api-t-text) |
| <a id="api-t-packed-entry"></a>`entry` | where the program starts when it is unpacked |  |
| <a id="api-t-packed-basic"></a>`basic` | true when the program starts with RUN |  |
| <a id="api-t-packed-port"></a>`port` | the value of $01 the program starts with |  |
| <a id="api-t-packed-cycles"></a>`cycles` | the cycles the C64 takes to unpack it |  |
| <a id="api-t-packed-seconds"></a>`seconds` | the seconds a PAL C64 takes to unpack it |  |
| <a id="api-t-packed-areas"></a>`areas` | where everything is while it unpacks: a list of { name, start, end } | a list of [area of a packed program](#api-t-area) |
| <a id="api-t-packed-warnings"></a>`warnings` | what Brokkr warns of, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-area"></a>An area of a packed program

From `brokkr.pack(…).areas[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-area-name"></a>`name` | what is there: "Crunched data", "Decruncher", … | [text](#api-t-text) |
| <a id="api-t-area-start"></a>`start` | its first address |  |
| <a id="api-t-area-end"></a>`end` | the address after its last |  |

### <a id="api-t-crunched"></a>A crunched stream

From `brokkr.crunch(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-crunched-bytes"></a>`bytes` | the stream | [bytes](#api-t-bytes) |
| <a id="api-t-crunched-size"></a>`size` | its size in bytes |  |
| <a id="api-t-crunched-from"></a>`from` | the size of the bytes it was made from |  |
| <a id="api-t-crunched-saved"></a>`saved` | how much smaller it is, in per cent |  |
| <a id="api-t-crunched-format"></a>`format` | the format it is in | [text](#api-t-text) |

### <a id="api-t-memFile"></a>A stream crunched in place

From `brokkr.mem(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-memFile-bytes"></a>`bytes` | the file: its load address first, unless load was "none" | [bytes](#api-t-bytes) |
| <a id="api-t-memFile-start"></a>`start` | where the file lies when it is loaded (null without a load address) |  |
| <a id="api-t-memFile-end"></a>`end` | the address after its last byte there |  |
| <a id="api-t-memFile-inPlace"></a>`inPlace` | where it decrunches in place: { start, end } | [stretch of memory](#api-t-file) |
| <a id="api-t-memFile-size"></a>`size` | the file's size in bytes |  |
| <a id="api-t-memFile-from"></a>`from` | the size of the bytes it was made from |  |
| <a id="api-t-memFile-saved"></a>`saved` | how much smaller it is, in per cent |  |
| <a id="api-t-memFile-format"></a>`format` | the format it is in | [text](#api-t-text) |
| <a id="api-t-memFile-warnings"></a>`warnings` | what Brokkr warns of, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

## <a id="api-g-debug"></a>debug

A debugger: debug.start(address, a name or a check) gives a session that steps code in the script's memory, debug.c64() one in a whole C64 of the script's own (the raster, the screen, keys, joystick, disk and tape, and steps back: back(), backOver(), backOut()); a session is kept as it stands and set back to with takeSnapshot(name) and restoreSnapshot(which): step(), over(), out(), loop(), run(), runTo(), breakAt(address or file, line, { when, every }), watch(address), stopOnAccess(address), the registers (pc, a, x, y, sp, p, flags), line, calls(), stack(), code(), trace(), profile(), coverage(); debug.live is the app's debugger as it stood (the re-assembler's, or the Assembler's) with step(), continue(), runTo() … for it to do, and its snapshots (debug.live.snapshots, takeSnapshot(name), restoreSnapshot(which)); debug.breakpoints, setBreakpoints, addBreakpoint, addAccessStop, addWatch and debug.open({ go, machine, from, to }) are the app's own, done when the run has ended well.

<a id="api-t-debug"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-debug-start"></a>`start(where, { at, a, x, y, p, c, breakpoints, limit })` | a session that steps code in the script's memory: where is an address or a name, a check (assembler.check(), assembler.assemble(text)), or nothing in an Assembler project (its program, with the Assembler's breakpoints) | [debugger session](#api-t-dbgSession) |
| <a id="api-t-debug-c64"></a>`c64(where, { at, disk, tape, tapeAt, breakpoints, limit, rewind })` | a session in a whole C64 of the script's own (the VIC, the SID, the CIAs, the drive, the datasette): where is nothing (the program from its start, as Debug starts it), an address or a name, or a check | [debugger session in a whole c64](#api-t-dbgC64) |
| <a id="api-t-debug-live"></a>`live` | the app's debugger as it stood when the script started (debug.live.on: it is debugging), and what it is asked to do: step(), over(), continue(), runTo() … | [app's debugger as it stands](#api-t-dbgLive) |
| <a id="api-t-debug-project"></a>`project` | whose debugger the app's is: "assembler", "reassembler", or null | [text](#api-t-text) |
| <a id="api-t-debug-assembler"></a>`assembler` | true in an Assembler project: its own debugger is there to ask |  |
| <a id="api-t-debug-breakpoints"></a>`breakpoints` | the app's breakpoints: { file, line } in an Assembler project, { address, when, every } in the re-assembler | [a list](#api-t-list) |
| <a id="api-t-debug-machine"></a>`machine` | where the app's Debug runs: "memory" or "c64" | [text](#api-t-text) |
| <a id="api-t-debug-accessStops"></a>`accessStops` | the re-assembler's stops on access: { start, end, on } | [a list](#api-t-list) |
| <a id="api-t-debug-watches"></a>`watches` | the re-assembler's watches: their addresses | [a list](#api-t-list) |
| <a id="api-t-debug-stopWritten"></a>`stopWritten` | true: the re-assembler's Debug stops where the run jumps into code the program wrote |  |
| <a id="api-t-debug-requests"></a>`requests` | what the script has asked of the app's debugger so far, in words | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-debug-setBreakpoints"></a>`setBreakpoints([{ file, line }]) or ([address or { address, when, every }])` | the app's breakpoints, all of them, when the run has ended well |  |
| <a id="api-t-debug-addBreakpoint"></a>`addBreakpoint(file, line) or (address, { when, every })` | one more of the app's breakpoints |  |
| <a id="api-t-debug-removeBreakpoint"></a>`removeBreakpoint(file, line) or (address)` | one taken away |  |
| <a id="api-t-debug-clearBreakpoints"></a>`clearBreakpoints(file)` | all of them (a file's) taken away |  |
| <a id="api-t-debug-setCondition"></a>`setCondition(address, { when, every })` | a breakpoint of the re-assembler's gets a condition (null: none) |  |
| <a id="api-t-debug-addAccessStop"></a>`addAccessStop(start, end, "write", "read", "access" or "change")` | a watchpoint; the re-assembler's Debug stops before a write (a read, any access) to those bytes, or after a write that left another value in one |  |
| <a id="api-t-debug-removeAccessStop"></a>`removeAccessStop(start, end)` | one taken away |  |
| <a id="api-t-debug-clearAccessStops"></a>`clearAccessStops()` | all of them taken away |  |
| <a id="api-t-debug-addWatch"></a>`addWatch(address)` | a byte the re-assembler's debugger shows while it debugs |  |
| <a id="api-t-debug-removeWatch"></a>`removeWatch(address)` | one taken away |  |
| <a id="api-t-debug-clearWatches"></a>`clearWatches()` | all of them taken away |  |
| <a id="api-t-debug-setStopWritten"></a>`setStopWritten(on)` | the re-assembler's Debug stops where the run jumps into code the program wrote |  |
| <a id="api-t-debug-open"></a>`open({ go, machine, from, to })` | start the app's Debug when the run has ended well (go: run to the first breakpoint; machine: "memory" or "c64"; from: where it starts; to: an address, or { file, line }, it runs to) |  |
| <a id="api-t-debug-checkCondition"></a>`checkCondition(text)` | null when a breakpoint's condition can be read, else why not | [text](#api-t-text) |

### <a id="api-t-dbgSession"></a>A debugger session

From `debug.start(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgSession-pc"></a>`pc` | the program counter (set too: an address or a name) |  |
| <a id="api-t-dbgSession-a"></a>`a` | A (set too) |  |
| <a id="api-t-dbgSession-x"></a>`x` | X (set too) |  |
| <a id="api-t-dbgSession-y"></a>`y` | Y (set too) |  |
| <a id="api-t-dbgSession-sp"></a>`sp` | the stack pointer (set too) |  |
| <a id="api-t-dbgSession-p"></a>`p` | the status register (set too) |  |
| <a id="api-t-dbgSession-flags"></a>`flags` | the flags: { n, v, b, d, i, z, c } |  |
| <a id="api-t-dbgSession-cycles"></a>`cycles` | the cycles it has run |  |
| <a id="api-t-dbgSession-instructions"></a>`instructions` | the instructions it has run |  |
| <a id="api-t-dbgSession-entry"></a>`entry` | where it started |  |
| <a id="api-t-dbgSession-ended"></a>`ended` | how the code ended: "rts", "brk", "jam", or null while it goes on | [text](#api-t-text) |
| <a id="api-t-dbgSession-stopped"></a>`stopped` | why it stopped last: { why, pc, line, where, … } | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-line"></a>`line` | the line of the source at the PC: { file, line }, or null |  |
| <a id="api-t-dbgSession-where"></a>`where` | the PC in words: its address, its label, its line | [text](#api-t-text) |
| <a id="api-t-dbgSession-next"></a>`next` | the instruction at the PC | [text](#api-t-text) |
| <a id="api-t-dbgSession-machine"></a>`machine` | what it runs in: "memory" (debug.start) or "c64" (debug.c64) | [text](#api-t-text) |
| <a id="api-t-dbgSession-loopAt"></a>`loopAt` | the loop the PC is in: { from, at, end } (its start, the branch back, the address after it), or null |  |
| <a id="api-t-dbgSession-step"></a>`step(n)` | run one instruction (or n); gives why it stopped | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-over"></a>`over()` | one instruction, a call (JSR) with all it calls | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-out"></a>`out()` | on until the routine it is in returns | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-loop"></a>`loop()` | on until the loop the PC is in is done, from anywhere in it (the debuggers' Over does it at the loop's branch); null when it is in none | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-run"></a>`run(max)` | on until a breakpoint, a watch, a stop or its end (at most max instructions; in a whole C64: cycles) | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-runFor"></a>`runFor(cycles)` | on for so many cycles (a breakpoint stops it sooner) | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-runTo"></a>`runTo(address) or runTo(file, line)` | on until the PC is there | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-breakAt"></a>`breakAt(address) or breakAt(file, line), with { when, every, once }` | a breakpoint; when is s => … or a condition as the debugger writes them ("a == $20 && x > 2"), every: only each n-th time; gives its id |  |
| <a id="api-t-dbgSession-watch"></a>`watch(address, length)` | stop after a byte there is written with another value; gives its id |  |
| <a id="api-t-dbgSession-stopOnAccess"></a>`stopOnAccess(address, length, "write", "read" or "access")` | stop before the instruction that writes (reads) there; gives its id |  |
| <a id="api-t-dbgSession-stopOnWritten"></a>`stopOnWritten` | true: stop where the code jumps into code it wrote itself (set too) |  |
| <a id="api-t-dbgSession-remove"></a>`remove(id or address)` | a breakpoint, a watch or a stop taken away |  |
| <a id="api-t-dbgSession-clear"></a>`clear()` | all of them taken away |  |
| <a id="api-t-dbgSession-breakpoints"></a>`breakpoints` | its breakpoints: { id, address, file, line, once, hits, conditional, when, every } | [a list](#api-t-list) |
| <a id="api-t-dbgSession-watches"></a>`watches` | its watches: { id, address, length, hits } | [a list](#api-t-list) |
| <a id="api-t-dbgSession-stops"></a>`stops` | its stops on access: { id, address, length, on, hits } | [a list](#api-t-list) |
| <a id="api-t-dbgSession-peek"></a>`peek(address)` | a byte of the memory it runs in |  |
| <a id="api-t-dbgSession-get"></a>`get(address, length)` | bytes of it | [bytes](#api-t-bytes) |
| <a id="api-t-dbgSession-poke"></a>`poke(address, value or bytes)` | set them |  |
| <a id="api-t-dbgSession-stack"></a>`stack()` | the stack from its top down to the stack pointer: { addr, value } | [a list](#api-t-list) |
| <a id="api-t-dbgSession-calls"></a>`calls()` | the calls it is in, the outermost first: { from, to, returnsTo, line, name } | [a list](#api-t-list) |
| <a id="api-t-dbgSession-code"></a>`code(address, count)` | instructions disassembled, a line each (at the PC when no address is given) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgSession-history"></a>`history(count)` | the addresses of the last instructions run | [a list](#api-t-list) |
| <a id="api-t-dbgSession-trace"></a>`trace(count)` | the last instructions run with the registers they ran with: { n, pc, bytes, text, a, x, y, sp, p, interrupt } | a list of [instruction that ran](#api-t-dbgTrace) |
| <a id="api-t-dbgSession-profile"></a>`profile()` | where the time went: { total, own, kernal, basic, other, routines, lines, spots } | [where a run's time went](#api-t-dbgProfile) |
| <a id="api-t-dbgSession-resetProfile"></a>`resetProfile()` | count the time anew from here |  |
| <a id="api-t-dbgSession-coverage"></a>`coverage()` | what ran, as ranges: [{ start, end }] | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgSession-ran"></a>`ran(address)` | whether the instruction there ran |  |
| <a id="api-t-dbgSession-written"></a>`written()` | what the code wrote, as ranges: [{ start, end }] | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgSession-save"></a>`save()` | the session as it stands (its memory, registers and counts), to go back to |  |
| <a id="api-t-dbgSession-restore"></a>`restore(state)` | back to what save() gave |  |
| <a id="api-t-dbgSession-takeSnapshot"></a>`takeSnapshot(name)` | the session kept as it stands (its memory, registers and counts); gives the snapshot. No name: "Snapshot 1" …; a name taken again takes the place of the snapshot that had it | [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgSession-restoreSnapshot"></a>`restoreSnapshot(which)` | the session set back to a snapshot (the snapshot, its name, or nothing: the one taken last); gives { why: "snapshot", snapshot, pc, … } | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgSession-snapshots"></a>`snapshots` | the snapshots taken, in the order taken | a list of [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgSession-snapshot"></a>`snapshot(which)` | one of them by its name, or the one taken last; null when there is none | [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgSession-removeSnapshot"></a>`removeSnapshot(which)` | a snapshot let go (the snapshot, or its name); true when it was there |  |
| <a id="api-t-dbgSession-clearSnapshots"></a>`clearSnapshots()` | all of them let go; gives how many |  |

### <a id="api-t-dbgStop"></a>Why a session stopped

From `debug.start(…).stopped`, `debug.start(…).step(…)`, `debug.start(…).over(…)`, `debug.start(…).out(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgStop-why"></a>`why` | "step", "reached", "loop", "raster", "cycles", "breakpoint", "watch", "access", "written", "ended", "limit", "back" or "snapshot" | [text](#api-t-text) |
| <a id="api-t-dbgStop-pc"></a>`pc` | where it stopped |  |
| <a id="api-t-dbgStop-line"></a>`line` | the line there: { file, line }, or null |  |
| <a id="api-t-dbgStop-where"></a>`where` | the place in words | [text](#api-t-text) |
| <a id="api-t-dbgStop-ended"></a>`ended` | how the code ended (when it did) | [text](#api-t-text) |
| <a id="api-t-dbgStop-id"></a>`id` | the breakpoint's, the watch's or the stop's id |  |
| <a id="api-t-dbgStop-hits"></a>`hits` | how many times it has stopped the run |  |
| <a id="api-t-dbgStop-address"></a>`address` | the byte written or read (a watch, a stop on access) |  |
| <a id="api-t-dbgStop-value"></a>`value` | what was written |  |
| <a id="api-t-dbgStop-old"></a>`old` | what was there |  |
| <a id="api-t-dbgStop-by"></a>`by` | the instruction that wrote it |  |
| <a id="api-t-dbgStop-on"></a>`on` | "write" or "read" (a stop on access) | [text](#api-t-text) |
| <a id="api-t-dbgStop-from"></a>`from` | where the jump into written code came from |  |
| <a id="api-t-dbgStop-raster"></a>`raster` | the raster line (a whole C64) |  |
| <a id="api-t-dbgStop-cycle"></a>`cycle` | the cycle of the line (a whole C64) |  |
| <a id="api-t-dbgStop-seconds"></a>`seconds` | the C64's time (a whole C64) |  |
| <a id="api-t-dbgStop-steps"></a>`steps` | the instructions gone back (a step back in a whole C64) |  |
| <a id="api-t-dbgStop-snapshot"></a>`snapshot` | the name of the snapshot gone back to (restoreSnapshot) |  |
| <a id="api-t-dbgStop-how"></a>`how` | a whole C64 set back to a snapshot: "new" (the run is a new one from it) or "line" (what was recorded after it stays) |  |

### <a id="api-t-dbgTrace"></a>An instruction that ran

From `debug.start(…).trace(…)[i]`, `debug.c64(…).trace(…)[i]`, `debug.live.trace(…)[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgTrace-n"></a>`n` | which instruction of the run it was |  |
| <a id="api-t-dbgTrace-pc"></a>`pc` | where it is |  |
| <a id="api-t-dbgTrace-bytes"></a>`bytes` | its bytes |  |
| <a id="api-t-dbgTrace-text"></a>`text` | the instruction | [text](#api-t-text) |
| <a id="api-t-dbgTrace-a"></a>`a` | A before it ran |  |
| <a id="api-t-dbgTrace-x"></a>`x` | X |  |
| <a id="api-t-dbgTrace-y"></a>`y` | Y |  |
| <a id="api-t-dbgTrace-sp"></a>`sp` | the stack pointer |  |
| <a id="api-t-dbgTrace-p"></a>`p` | the status register |  |
| <a id="api-t-dbgTrace-interrupt"></a>`interrupt` | "irq" or "nmi" when an interrupt was taken before it, else null | [text](#api-t-text) |

### <a id="api-t-dbgProfile"></a>Where a run's time went

From `debug.start(…).profile(…)`, `debug.c64(…).profile(…)`, `debug.live.profile(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgProfile-total"></a>`total` | all the cycles counted |  |
| <a id="api-t-dbgProfile-own"></a>`own` | those in the program's own code |  |
| <a id="api-t-dbgProfile-kernal"></a>`kernal` | those in the KERNAL |  |
| <a id="api-t-dbgProfile-basic"></a>`basic` | those in BASIC |  |
| <a id="api-t-dbgProfile-other"></a>`other` | those anywhere else |  |
| <a id="api-t-dbgProfile-routines"></a>`routines` | the routines, the heaviest first: { address, name, cycles, runs, calls, share, file, line } | [a list](#api-t-list) |
| <a id="api-t-dbgProfile-lines"></a>`lines` | the lines of the source, the heaviest first: { file, line, cycles, runs, share } | [a list](#api-t-list) |
| <a id="api-t-dbgProfile-spots"></a>`spots` | the hottest instructions: { address, cycles, runs, share } | [a list](#api-t-list) |

### <a id="api-t-dbgSnap"></a>A snapshot of a debugger

From `debug.start(…).takeSnapshot(…)`, `debug.start(…).snapshots[i]`, `debug.start(…).snapshot(…)`, `debug.c64(…).takeSnapshot(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgSnap-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-dbgSnap-where"></a>`where` | where the run stood, in words | [text](#api-t-text) |
| <a id="api-t-dbgSnap-pc"></a>`pc` | the program counter then |  |
| <a id="api-t-dbgSnap-a"></a>`a` | A then |  |
| <a id="api-t-dbgSnap-x"></a>`x` | X then |  |
| <a id="api-t-dbgSnap-y"></a>`y` | Y then |  |
| <a id="api-t-dbgSnap-sp"></a>`sp` | the stack pointer then |  |
| <a id="api-t-dbgSnap-p"></a>`p` | the status register then |  |
| <a id="api-t-dbgSnap-flags"></a>`flags` | the flags then: { n, v, b, d, i, z, c } |  |
| <a id="api-t-dbgSnap-cycles"></a>`cycles` | the cycles the run had run |  |
| <a id="api-t-dbgSnap-instructions"></a>`instructions` | the instructions it had run |  |
| <a id="api-t-dbgSnap-seconds"></a>`seconds` | the C64's time then, in seconds (null in memory only) |  |
| <a id="api-t-dbgSnap-raster"></a>`raster` | where the beam was: { line, cycle } (null in memory only) |  |
| <a id="api-t-dbgSnap-port"></a>`port` | the processor port ($01) then (null in memory only) |  |
| <a id="api-t-dbgSnap-io"></a>`io` | the chips then: { vic, sid, colour, cia1, cia2 } (null in memory only) |  |
| <a id="api-t-dbgSnap-mem"></a>`mem` | the 64 KB as the machine had them: the RAM, with a cartridge's ROM where it was mapped | [bytes](#api-t-bytes) |
| <a id="api-t-dbgSnap-peek"></a>`peek(address)` | a byte of it |  |
| <a id="api-t-dbgSnap-get"></a>`get(address, length)` | bytes of it, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-dbgSnap-word"></a>`word(address)` | two bytes of it as an address |  |
| <a id="api-t-dbgSnap-screen"></a>`screen()` | the text screen's 25 lines then (null in memory only) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgSnap-picture"></a>`picture()` | the VIC's picture then: { width, height, pixels }, a C64 colour a pixel (null in memory only) | [picture](#api-t-picture) |
| <a id="api-t-dbgSnap-diff"></a>`diff(other, start, end)` | the bytes that are not the same as in another snapshot, a session as it stands, debug.live or 64 KB of bytes (mem), as ranges { start, end }; start and end keep it to a part of memory | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgSnap-earlier"></a>`earlier` | true: it is of a Debug of the app's that was stopped since; going to it takes that Debug up again |  |

### <a id="api-t-dbgC64"></a>A debugger session in a whole C64

From `debug.c64(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgC64-pc"></a>`pc` | the program counter (set too: an address or a name) |  |
| <a id="api-t-dbgC64-a"></a>`a` | A (set too) |  |
| <a id="api-t-dbgC64-x"></a>`x` | X (set too) |  |
| <a id="api-t-dbgC64-y"></a>`y` | Y (set too) |  |
| <a id="api-t-dbgC64-sp"></a>`sp` | the stack pointer (set too) |  |
| <a id="api-t-dbgC64-p"></a>`p` | the status register (set too) |  |
| <a id="api-t-dbgC64-flags"></a>`flags` | the flags: { n, v, b, d, i, z, c } |  |
| <a id="api-t-dbgC64-cycles"></a>`cycles` | the cycles it has run |  |
| <a id="api-t-dbgC64-instructions"></a>`instructions` | the instructions it has run |  |
| <a id="api-t-dbgC64-entry"></a>`entry` | where it started |  |
| <a id="api-t-dbgC64-ended"></a>`ended` | how the code ended: "rts", "brk", "jam", or null while it goes on | [text](#api-t-text) |
| <a id="api-t-dbgC64-stopped"></a>`stopped` | why it stopped last: { why, pc, line, where, … } | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-line"></a>`line` | the line of the source at the PC: { file, line }, or null |  |
| <a id="api-t-dbgC64-where"></a>`where` | the PC in words: its address, its label, its line | [text](#api-t-text) |
| <a id="api-t-dbgC64-next"></a>`next` | the instruction at the PC | [text](#api-t-text) |
| <a id="api-t-dbgC64-machine"></a>`machine` | what it runs in: "memory" (debug.start) or "c64" (debug.c64) | [text](#api-t-text) |
| <a id="api-t-dbgC64-loopAt"></a>`loopAt` | the loop the PC is in: { from, at, end } (its start, the branch back, the address after it), or null |  |
| <a id="api-t-dbgC64-step"></a>`step(n)` | run one instruction (or n); gives why it stopped | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-over"></a>`over()` | one instruction, a call (JSR) with all it calls | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-out"></a>`out()` | on until the routine it is in returns | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-loop"></a>`loop()` | on until the loop the PC is in is done, from anywhere in it (the debuggers' Over does it at the loop's branch); null when it is in none | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-run"></a>`run(max)` | on until a breakpoint, a watch, a stop or its end (at most max instructions; in a whole C64: cycles) | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-runFor"></a>`runFor(cycles)` | on for so many cycles (a breakpoint stops it sooner) | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-runTo"></a>`runTo(address) or runTo(file, line)` | on until the PC is there | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-breakAt"></a>`breakAt(address) or breakAt(file, line), with { when, every, once }` | a breakpoint; when is s => … or a condition as the debugger writes them ("a == $20 && x > 2"), every: only each n-th time; gives its id |  |
| <a id="api-t-dbgC64-watch"></a>`watch(address, length)` | stop after a byte there is written with another value; gives its id |  |
| <a id="api-t-dbgC64-stopOnAccess"></a>`stopOnAccess(address, length, "write", "read" or "access")` | stop before the instruction that writes (reads) there; gives its id |  |
| <a id="api-t-dbgC64-stopOnWritten"></a>`stopOnWritten` | true: stop where the code jumps into code it wrote itself (set too) |  |
| <a id="api-t-dbgC64-remove"></a>`remove(id or address)` | a breakpoint, a watch or a stop taken away |  |
| <a id="api-t-dbgC64-clear"></a>`clear()` | all of them taken away |  |
| <a id="api-t-dbgC64-breakpoints"></a>`breakpoints` | its breakpoints: { id, address, file, line, once, hits, conditional, when, every } | [a list](#api-t-list) |
| <a id="api-t-dbgC64-watches"></a>`watches` | its watches: { id, address, length, hits } | [a list](#api-t-list) |
| <a id="api-t-dbgC64-stops"></a>`stops` | its stops on access: { id, address, length, on, hits } | [a list](#api-t-list) |
| <a id="api-t-dbgC64-peek"></a>`peek(address)` | a byte of the memory it runs in |  |
| <a id="api-t-dbgC64-get"></a>`get(address, length)` | bytes of it | [bytes](#api-t-bytes) |
| <a id="api-t-dbgC64-poke"></a>`poke(address, value or bytes)` | set them |  |
| <a id="api-t-dbgC64-stack"></a>`stack()` | the stack from its top down to the stack pointer: { addr, value } | [a list](#api-t-list) |
| <a id="api-t-dbgC64-calls"></a>`calls()` | the calls it is in, the outermost first: { from, to, returnsTo, line, name } | [a list](#api-t-list) |
| <a id="api-t-dbgC64-code"></a>`code(address, count)` | instructions disassembled, a line each (at the PC when no address is given) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgC64-history"></a>`history(count)` | the addresses of the last instructions run | [a list](#api-t-list) |
| <a id="api-t-dbgC64-trace"></a>`trace(count)` | the last instructions run with the registers they ran with: { n, pc, bytes, text, a, x, y, sp, p, interrupt } | a list of [instruction that ran](#api-t-dbgTrace) |
| <a id="api-t-dbgC64-profile"></a>`profile()` | where the time went: { total, own, kernal, basic, other, routines, lines, spots } | [where a run's time went](#api-t-dbgProfile) |
| <a id="api-t-dbgC64-resetProfile"></a>`resetProfile()` | count the time anew from here |  |
| <a id="api-t-dbgC64-coverage"></a>`coverage()` | what ran, as ranges: [{ start, end }] | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgC64-ran"></a>`ran(address)` | whether the instruction there ran |  |
| <a id="api-t-dbgC64-written"></a>`written()` | what the code wrote, as ranges: [{ start, end }] | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgC64-seconds"></a>`seconds` | the C64's time since it was switched on, in seconds |  |
| <a id="api-t-dbgC64-raster"></a>`raster` | where the beam is: { line, cycle, compare, irq } |  |
| <a id="api-t-dbgC64-port"></a>`port` | the processor port ($01) |  |
| <a id="api-t-dbgC64-io"></a>`io` | the chips with no read's side effect: { vic, sid, colour, cia1, cia2 } (peek gives 0 for a register) |  |
| <a id="api-t-dbgC64-ram"></a>`ram` | the C64's RAM itself, under the ROMs and the I/O | [bytes](#api-t-bytes) |
| <a id="api-t-dbgC64-typed"></a>`typed` | what was typed at READY to start the program ("RUN", "SYS 2064"), or null | [text](#api-t-text) |
| <a id="api-t-dbgC64-loadFailed"></a>`loadFailed` | true: the program's own LOAD did not find its file |  |
| <a id="api-t-dbgC64-place"></a>`place` | where the PC is: { kind: "listing", "copy", "live" or "rom", address, at } |  |
| <a id="api-t-dbgC64-canFreeze"></a>`canFreeze` | true: the cartridge has a freeze button |  |
| <a id="api-t-dbgC64-frozen"></a>`frozen` | true: the freeze button was pressed |  |
| <a id="api-t-dbgC64-disk"></a>`disk` | true: a disk is in the drive |  |
| <a id="api-t-dbgC64-tape"></a>`tape` | the datasette: { pos, length, motor }, or null with no tape |  |
| <a id="api-t-dbgC64-runFrames"></a>`runFrames(n)` | on for n frames of the picture (a breakpoint stops it sooner) | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-runSeconds"></a>`runSeconds(s)` | on for s seconds of the C64's time | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-runToRaster"></a>`runToRaster(line)` | on until the beam is at the start of the raster line | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-memory"></a>`memory()` | the 64 KB as the CPU sees them now, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-dbgC64-rasterTime"></a>`rasterTime()` | the interrupts' routines on the raster: { frames, routines, busy, warnings } |  |
| <a id="api-t-dbgC64-findings"></a>`findings()` | what ran that the listing does not have as code | [a list](#api-t-list) |
| <a id="api-t-dbgC64-screen"></a>`screen()` | the text screen's 25 lines | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgC64-picture"></a>`picture()` | the VIC's picture: { width, height, pixels }, a C64 colour a pixel | [picture](#api-t-picture) |
| <a id="api-t-dbgC64-sprites"></a>`sprites()` | the sprites as the VIC drew them in the last frame | [a list](#api-t-list) |
| <a id="api-t-dbgC64-vicLines"></a>`vicLines()` | what the VIC had on each raster line of the last frame: the cycles it took (bad, sprites, waited) and what it showed (gfx: border, display, d011, d016, d018, bank, vc, rc, screen, colours, sprites) | [a list](#api-t-list) |
| <a id="api-t-dbgC64-vicWrites"></a>`vicWrites()` | the writes to the VIC in the last frame, each with its line and cycle | [a list](#api-t-list) |
| <a id="api-t-dbgC64-type"></a>`type(text)` | into the keyboard buffer (10 characters at most) |  |
| <a id="api-t-dbgC64-keys"></a>`keys(["a", "space"])` | the keys held down from now on (none: let go) |  |
| <a id="api-t-dbgC64-press"></a>`press(keys, frames)` | the keys held for so many frames (5), then let go; gives why it stopped | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-joystick"></a>`joystick(port, "up fire")` | what the joystick in port 1 or 2 does from now on (nothing: let go) |  |
| <a id="api-t-dbgC64-insertDisk"></a>`insertDisk(bytes or null)` | another disk in the drive |  |
| <a id="api-t-dbgC64-insertTape"></a>`insertTape(bytes or null, at)` | another tape in the datasette |  |
| <a id="api-t-dbgC64-loads"></a>`loads()` | the loads and saves the KERNAL was asked for so far | [a list](#api-t-list) |
| <a id="api-t-dbgC64-freeze"></a>`freeze()` | press the cartridge's freeze button |  |
| <a id="api-t-dbgC64-back"></a>`back(n)` | one instruction back (or n), the whole C64 as it was then; gives { why: "back", steps, pc, … }, steps 0 when it goes no further back | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-backOver"></a>`backOver()` | a step back, and over the whole routine or interrupt whose RTS or RTI it goes back over | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-backOut"></a>`backOut()` | back to before the routine the PC is in was called: its JSR, or the instruction its interrupt was taken after | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-rewind"></a>`rewind` | true: the run's past is kept, so that it can be stepped back (debug.c64(where, { rewind: false }) keeps none) |  |
| <a id="api-t-dbgC64-canBack"></a>`canBack` | true: a step back can be taken |  |
| <a id="api-t-dbgC64-canBackOut"></a>`canBackOut` | true: the routine the PC is in was called within the past kept |  |
| <a id="api-t-dbgC64-takeSnapshot"></a>`takeSnapshot(name)` | the whole C64 kept as it stands (its CPU, memory, the VIC and its picture, the CIAs, the drive and the disk under its head, the datasette); gives the snapshot. No name: "Snapshot 1" …; a name taken again takes the place of the snapshot that had it | [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgC64-restoreSnapshot"></a>`restoreSnapshot(which, { replay })` | the C64 set back to a snapshot (the snapshot, its name, or nothing: the one taken last), as a new run from there: what was done to it after the snapshot is not done again. replay: true keeps what the run recorded after it, as the app's debugger goes to one. Gives { why: "snapshot", snapshot, how, pc, … } | [why a session stopped](#api-t-dbgStop) |
| <a id="api-t-dbgC64-snapshots"></a>`snapshots` | the snapshots taken, in the order taken | a list of [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgC64-snapshot"></a>`snapshot(which)` | one of them by its name, or the one taken last; null when there is none | [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgC64-removeSnapshot"></a>`removeSnapshot(which)` | a snapshot let go (the snapshot, or its name); true when it was there |  |
| <a id="api-t-dbgC64-clearSnapshots"></a>`clearSnapshots()` | all of them let go; gives how many |  |

### <a id="api-t-dbgLive"></a>The app's debugger as it stands

From `debug.live`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-dbgLive-on"></a>`on` | true: the app's debugger was debugging when the script started |  |
| <a id="api-t-dbgLive-running"></a>`running` | true: its run was going on (what is read is as of that moment) |  |
| <a id="api-t-dbgLive-project"></a>`project` | whose it is: "reassembler" or "assembler" | [text](#api-t-text) |
| <a id="api-t-dbgLive-machine"></a>`machine` | what it runs in: "memory" or "c64" | [text](#api-t-text) |
| <a id="api-t-dbgLive-pc"></a>`pc` | the program counter |  |
| <a id="api-t-dbgLive-a"></a>`a` | A |  |
| <a id="api-t-dbgLive-x"></a>`x` | X |  |
| <a id="api-t-dbgLive-y"></a>`y` | Y |  |
| <a id="api-t-dbgLive-sp"></a>`sp` | the stack pointer |  |
| <a id="api-t-dbgLive-p"></a>`p` | the status register |  |
| <a id="api-t-dbgLive-flags"></a>`flags` | the flags: { n, v, b, d, i, z, c } |  |
| <a id="api-t-dbgLive-cycles"></a>`cycles` | the cycles it has run |  |
| <a id="api-t-dbgLive-instructions"></a>`instructions` | the instructions it has run |  |
| <a id="api-t-dbgLive-seconds"></a>`seconds` | the C64's time in seconds (null in memory only) |  |
| <a id="api-t-dbgLive-ended"></a>`ended` | how the run ended, or null while it goes on | [text](#api-t-text) |
| <a id="api-t-dbgLive-where"></a>`where` | the PC in words | [text](#api-t-text) |
| <a id="api-t-dbgLive-place"></a>`place` | where the PC is: { kind: "listing", "copy", "live" or "rom", address, at } |  |
| <a id="api-t-dbgLive-line"></a>`line` | the line of the source at the PC: { file, line } (the Assembler), or null |  |
| <a id="api-t-dbgLive-next"></a>`next` | the instruction at the PC | [text](#api-t-text) |
| <a id="api-t-dbgLive-raster"></a>`raster` | the whole C64: where the beam is, { line, cycle, compare, irq } |  |
| <a id="api-t-dbgLive-port"></a>`port` | the whole C64: the processor port ($01) |  |
| <a id="api-t-dbgLive-io"></a>`io` | the whole C64: the chips, { vic, sid, colour, cia1, cia2 } |  |
| <a id="api-t-dbgLive-mem"></a>`mem` | the machine's memory as the CPU sees it, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-dbgLive-peek"></a>`peek(address)` | a byte of it |  |
| <a id="api-t-dbgLive-get"></a>`get(address, length)` | bytes of it | [bytes](#api-t-bytes) |
| <a id="api-t-dbgLive-word"></a>`word(address)` | two bytes of it as an address |  |
| <a id="api-t-dbgLive-stack"></a>`stack()` | the stack from its top down to the stack pointer | [a list](#api-t-list) |
| <a id="api-t-dbgLive-calls"></a>`calls()` | the calls it is in, the outermost first | [a list](#api-t-list) |
| <a id="api-t-dbgLive-code"></a>`code(address, count)` | the memory disassembled, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgLive-trace"></a>`trace(count)` | the last instructions that ran, with their registers | a list of [instruction that ran](#api-t-dbgTrace) |
| <a id="api-t-dbgLive-profile"></a>`profile()` | where the time went, or null | [where a run's time went](#api-t-dbgProfile) |
| <a id="api-t-dbgLive-rasterTime"></a>`rasterTime()` | the whole C64: the interrupts' routines on the raster, or null |  |
| <a id="api-t-dbgLive-findings"></a>`findings()` | the re-assembler: what ran that the listing does not have as code | [a list](#api-t-list) |
| <a id="api-t-dbgLive-coverage"></a>`coverage()` | what ran, as ranges | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-dbgLive-ran"></a>`ran(address)` | whether the instruction there ran |  |
| <a id="api-t-dbgLive-screen"></a>`screen()` | the whole C64's text screen, its 25 lines (null in memory only) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgLive-picture"></a>`picture()` | the whole C64's screen as the debugger's C64 screen shows it: { width, height, pixels, x, y } (384 × 272, a C64 colour a pixel; running, the last frame drawn whole; null in memory only), for pictures.save and the rest | [picture](#api-t-picture) |
| <a id="api-t-dbgLive-loads"></a>`loads()` | the loads and saves the KERNAL was asked for | [a list](#api-t-list) |
| <a id="api-t-dbgLive-tape"></a>`tape` | the datasette: { pos, length, motor }, or null |  |
| <a id="api-t-dbgLive-typed"></a>`typed` | what was typed to start the program, or null | [text](#api-t-text) |
| <a id="api-t-dbgLive-has"></a>`has` | what the C64 was given: "disk", "tape", "cartridge" … | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgLive-hits"></a>`hits` | how many times each breakpoint was reached: { address, hits } | [a list](#api-t-list) |
| <a id="api-t-dbgLive-canFreeze"></a>`canFreeze` | true: the cartridge has a freeze button |  |
| <a id="api-t-dbgLive-frozen"></a>`frozen` | true: it was pressed |  |
| <a id="api-t-dbgLive-step"></a>`step(n)` | the debugger steps one instruction (or n), when the run has ended well |  |
| <a id="api-t-dbgLive-over"></a>`over()` | steps over a call, and at the branch or JMP that closes a loop runs the loop to its end: Over |  |
| <a id="api-t-dbgLive-out"></a>`out()` | runs out of the routine |  |
| <a id="api-t-dbgLive-loop"></a>`loop()` | runs the loop it is in to its end, from anywhere in it |  |
| <a id="api-t-dbgLive-back"></a>`back(n)` | Debug in the whole C64 (the re-assembler's or the Assembler's) steps one instruction back (or n): Back |  |
| <a id="api-t-dbgLive-backOver"></a>`backOver()` | a step back, and over the routine whose RTS it goes back over: Back over |  |
| <a id="api-t-dbgLive-backOut"></a>`backOut()` | back to before the call of the routine the PC is in: Back out |  |
| <a id="api-t-dbgLive-canBack"></a>`canBack` | true: a step back can be taken (the whole C64, with its past kept) |  |
| <a id="api-t-dbgLive-canBackOut"></a>`canBackOut` | true: the routine the PC is in was called within the past kept |  |
| <a id="api-t-dbgLive-continue"></a>`continue()` | runs on (to a breakpoint) |  |
| <a id="api-t-dbgLive-pause"></a>`pause()` | stops a run that goes on |  |
| <a id="api-t-dbgLive-stop"></a>`stop()` | ends debugging |  |
| <a id="api-t-dbgLive-runTo"></a>`runTo(address) or runTo(file, line)` | runs until the PC is there |  |
| <a id="api-t-dbgLive-runToRaster"></a>`runToRaster(line)` | the whole C64 runs until the beam is at the raster line |  |
| <a id="api-t-dbgLive-set"></a>`set("a", value)` | a register set (pc, a, x, y, sp, p) |  |
| <a id="api-t-dbgLive-poke"></a>`poke(address, value or bytes)` | the machine's memory set |  |
| <a id="api-t-dbgLive-freeze"></a>`freeze()` | the cartridge's freeze button pressed |  |
| <a id="api-t-dbgLive-resetProfile"></a>`resetProfile()` | the time counted anew |  |
| <a id="api-t-dbgLive-commands"></a>`commands` | what the script has asked it to do so far, in words | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-dbgLive-snapshots"></a>`snapshots` | the snapshots the debugger has (its Snapshots box), in the order taken, as they stood when the script started: there after Stop too in the re-assembler | a list of [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgLive-snapshot"></a>`snapshot(which)` | one of them by its name, or the one taken last; null when there is none | [snapshot of a debugger](#api-t-dbgSnap) |
| <a id="api-t-dbgLive-takeSnapshot"></a>`takeSnapshot(name)` | the debugger takes a snapshot of the whole C64 as it stands, running or stopped, when the run has ended well. A name a snapshot has already: that one is let go |  |
| <a id="api-t-dbgLive-restoreSnapshot"></a>`restoreSnapshot(which)` | the debugger sets the C64 back to a snapshot (one of snapshots, a name, or nothing: the one taken last); one of an earlier Debug takes that Debug up again |  |
| <a id="api-t-dbgLive-renameSnapshot"></a>`renameSnapshot(which, name)` | a snapshot of the debugger's gets another name |  |
| <a id="api-t-dbgLive-removeSnapshot"></a>`removeSnapshot(which)` | the debugger lets a snapshot go |  |
| <a id="api-t-dbgLive-clearSnapshots"></a>`clearSnapshots()` | the debugger lets all of them go |  |

## <a id="api-g-pictures"></a>pictures

Pictures of the C64's screen, as the camera of the C64 screen takes them: pictures.save(pic, "title.png") (or .kla, .ocp, .art, .dd, .bin, .prg, .asm), pictures.file(pic, format) for the bytes, pictures.bitmap(pic) the picture made a C64 bitmap, pictures.compare(a, b), pictures.crop, pictures.read(bytes) a paint program's file, pictures.draw(bitmap); a picture is what debug.live.picture(), a session's, a snapshot's or a sindri.c64() machine's picture() gives.

<a id="api-t-pictures"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-pictures-save"></a>`save(picture, "title.png", { format, mode })` | the picture as a file the run made, listed under Last run, in the format its name's extension says (.png, .kla, .ocp, .art, .dd, .bin, .prg, .asm) or format; gives { name, format, size, off } | [picture saved](#api-t-picSaved) |
| <a id="api-t-pictures-file"></a>`file(picture, format, { mode, load, label })` | the picture as a file's bytes: "png", "koala", "ocp", "art", "doodle", "bin", "prg" (at load, $2000 when not said) or "asm" (Kick Assembler source under label's labels) | [bytes](#api-t-bytes) |
| <a id="api-t-pictures-bitmap"></a>`bitmap(picture, { mode })` | the picture made a C64 bitmap as the camera of the C64 screen makes it: { mc, bitmap, screen, colorRam, background, off } (mode "auto", "multicolour" or "hires"; off: the pixels that came out another colour); library.add("bitmaps", …) takes it | [picture made a bitmap](#api-t-picBitmap) |
| <a id="api-t-pictures-compare"></a>`compare(a, b)` | what differs between two pictures of the same size: { same, pixels, box, cells, border } | [what differs between two pictures](#api-t-picCompare) |
| <a id="api-t-pictures-crop"></a>`crop(picture, x, y, width, height)` | a part of a picture; with no part said the 40 × 25 characters' 320 × 200 | [picture](#api-t-picture) |
| <a id="api-t-pictures-read"></a>`read(bytes, format)` | a paint program's file (Koala, Advanced Art Studio, Art Studio, Doodle) as a picture of 320 × 200, its bitmap's parts with it; its format by its length and load address when not said | [picture](#api-t-picture) |
| <a id="api-t-pictures-draw"></a>`draw(bitmap)` | a bitmap's parts ({ mc, bitmap, screen, colorRam, background }) drawn as a picture of 320 × 200 | [picture](#api-t-picture) |
| <a id="api-t-pictures-formats"></a>`formats` | the formats file() writes: "png", "koala", "ocp", "art", "doodle", "bin", "prg", "asm" | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-picSaved"></a>A picture saved

From `pictures.save(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-picSaved-name"></a>`name` | the file's name | [text](#api-t-text) |
| <a id="api-t-picSaved-format"></a>`format` | the format it was written in | [text](#api-t-text) |
| <a id="api-t-picSaved-size"></a>`size` | its size in bytes |  |
| <a id="api-t-picSaved-off"></a>`off` | how many pixels came out another colour (a bitmap's format) |  |

### <a id="api-t-picBitmap"></a>A picture made a bitmap

From `pictures.bitmap(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-picBitmap-mc"></a>`mc` | true for a multicolour bitmap, false for a hires one |  |
| <a id="api-t-picBitmap-bitmap"></a>`bitmap` | its 8000 bytes of bitmap | [bytes](#api-t-bytes) |
| <a id="api-t-picBitmap-screen"></a>`screen` | its 1000 bytes of screen (the colours of each cell) | [bytes](#api-t-bytes) |
| <a id="api-t-picBitmap-colorRam"></a>`colorRam` | its 1000 bytes of colour RAM (multicolour: each cell's %11 colour) | [bytes](#api-t-bytes) |
| <a id="api-t-picBitmap-background"></a>`background` | the background ($d021; a hires picture's: the border) |  |
| <a id="api-t-picBitmap-off"></a>`off` | how many of its 64,000 pixels came out another colour than the picture's |  |

### <a id="api-t-picCompare"></a>What differs between two pictures

From `pictures.compare(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-picCompare-same"></a>`same` | true when no pixel differs |  |
| <a id="api-t-picCompare-pixels"></a>`pixels` | how many pixels differ |  |
| <a id="api-t-picCompare-box"></a>`box` | the box round them: { x, y, width, height }, or null |  |
| <a id="api-t-picCompare-cells"></a>`cells` | the characters they are in: { col, row } of the 40 × 25 | [a list](#api-t-list) |
| <a id="api-t-picCompare-border"></a>`border` | how many of them are outside the characters |  |

## <a id="api-g-assembler"></a>assembler

The Assembler: in an Assembler project its files (assembler.files, read, lines), changed in the script's copy and written when the run has ended well (write, insert, replaceLines, remove, rename, setMain), the program they make (assembler.check(): problems, names, lineAt, addrOf, cycles, export, release), patch(), names and refs, build() and run(); in any project assembler.assemble(text) assembles a source of the script's own.

<a id="api-t-assembler"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-assembler-open"></a>`open` | true in an Assembler project (the project's things here are null or empty outside one; assemble() works in any) |  |
| <a id="api-t-assembler-name"></a>`name` | the project's name | [text](#api-t-text) |
| <a id="api-t-assembler-lang"></a>`lang` | its assembler: "kickass" or "64tass" | [text](#api-t-text) |
| <a id="api-t-assembler-main"></a>`main` | its main file, which Run and Build build | [text](#api-t-text) |
| <a id="api-t-assembler-args"></a>`args` | the arguments the build gives the assembler | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-files"></a>`files` | the folder's files: { path, kind, size, lines, main, read, changed } | a list of [file of the assembler project](#api-t-asmFileRow) |
| <a id="api-t-assembler-sources"></a>`sources` | the paths of its sources | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-outside"></a>`outside` | the files its sources import from outside the folder (read-only) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-caret"></a>`caret` | the caret in the editor: { file, line }, or null |  |
| <a id="api-t-assembler-selection"></a>`selection` | the lines selected: { file, from, to }, or null |  |
| <a id="api-t-assembler-selectedText"></a>`selectedText` | their text, or null | [text](#api-t-text) |
| <a id="api-t-assembler-has"></a>`has(path)` | whether the project has the file |  |
| <a id="api-t-assembler-read"></a>`read(path)` | a text file's text | [text](#api-t-text) |
| <a id="api-t-assembler-lines"></a>`lines(path)` | its lines | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-bytes"></a>`bytes(path)` | a file's bytes | [bytes](#api-t-bytes) |
| <a id="api-t-assembler-write"></a>`write(path, text or bytes)` | a file written (a new one, or all of one there is), in the script's copy: the Assembler takes it when the run has ended well | [text](#api-t-text) |
| <a id="api-t-assembler-append"></a>`append(path, text)` | text after a file's last line |  |
| <a id="api-t-assembler-insert"></a>`insert(path, line, text)` | lines put in before a line (1 is the first) |  |
| <a id="api-t-assembler-replaceLines"></a>`replaceLines(path, from, to, text)` | lines from to to replaced ("" takes them out) |  |
| <a id="api-t-assembler-remove"></a>`remove(path)` | a file taken out (the Recycle Bin, when the run has ended well) |  |
| <a id="api-t-assembler-rename"></a>`rename(path, to)` | a file under another name or in another folder | [text](#api-t-text) |
| <a id="api-t-assembler-setMain"></a>`setMain(path)` | the main file |  |
| <a id="api-t-assembler-setLang"></a>`setLang("kickass" or "64tass")` | the project's assembler |  |
| <a id="api-t-assembler-changes"></a>`changes` | what the run has asked for so far, a line each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-check"></a>`check()` | the program the sources make, as the script has them now, checked with Mimir's own assembler | [checked program](#api-t-asmChecked) |
| <a id="api-t-assembler-assemble"></a>`assemble(text or { path: text }, { lang, main, args })` | a source of the script's own assembled; gives a check | [checked program](#api-t-asmChecked) |
| <a id="api-t-assembler-patch"></a>`patch(address, bytes) or patch([{ addr, value }])` | bytes of the program written back into the .byte lines (or the data file) that write them |  |
| <a id="api-t-assembler-names"></a>`names(path)` | the names the sources define, where they are defined and used: { file, name, line, col, def, how } |  |
| <a id="api-t-assembler-refs"></a>`refs(name)` | where a name is, in every source |  |
| <a id="api-t-assembler-renameName"></a>`renameName(name, to)` | a name renamed in every source; gives how many places |  |
| <a id="api-t-assembler-marks"></a>`marks` | the blocks marked in the sources (@block … @end): { file, line, end, kind } | [a list](#api-t-list) |
| <a id="api-t-assembler-blockKinds"></a>`blockKinds` | the kinds of block: sprite, charset, bitmap, screen, music, data, table, text, fill | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-assembler-blockText"></a>`blockText(kind, bytes, { name, at, mc, lang, as, enc, end })` | the lines of a block with these bytes, as Insert block writes them (data and table as: bytes, words or lohi; text enc: petscii, screen, petscii-mixed or screen-mixed, and end: none, zero, length or bit7; fill: bytes of one value) | [text](#api-t-text) |
| <a id="api-t-assembler-template"></a>`template(lang, name)` | the program a new Assembler project starts with | [text](#api-t-text) |
| <a id="api-t-assembler-oneSource"></a>`oneSource()` | the program as one source, its imports put in: { text, inlined, problems } |  |
| <a id="api-t-assembler-build"></a>`build()` | build the main file when the run has ended well |  |
| <a id="api-t-assembler-run"></a>`run()` | build it and start it in VICE |  |
| <a id="api-t-assembler-show"></a>`show(path, line)` | show a line in the editor |  |
| <a id="api-t-assembler-langs"></a>`langs` | the assemblers: "kickass" and "64tass" | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-asmFileRow"></a>A file of the Assembler project

From `assembler.files[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-asmFileRow-path"></a>`path` | its path in the project's folder | [text](#api-t-text) |
| <a id="api-t-asmFileRow-kind"></a>`kind` | "source", "text" or "data" | [text](#api-t-text) |
| <a id="api-t-asmFileRow-size"></a>`size` | its size in bytes |  |
| <a id="api-t-asmFileRow-lines"></a>`lines` | a text file's lines, else null |  |
| <a id="api-t-asmFileRow-main"></a>`main` | whether it is the main file |  |
| <a id="api-t-asmFileRow-read"></a>`read` | whether the Assembler has read it (a data file no source loads is not) |  |
| <a id="api-t-asmFileRow-changed"></a>`changed` | whether the script has changed it |  |

### <a id="api-t-asmChecked"></a>A checked program

From `assembler.check(…)`, `assembler.assemble(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-asmChecked-ok"></a>`ok` | it assembles and has code to run |  |
| <a id="api-t-asmChecked-problems"></a>`problems` | what is wrong: { file, line, message, text } | a list of [problem a check found](#api-t-asmProblem) |
| <a id="api-t-asmChecked-warnings"></a>`warnings` | what is likely a mistake but assembles | a list of [problem a check found](#api-t-asmProblem) |
| <a id="api-t-asmChecked-prints"></a>`prints` | what .print printed | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-asmChecked-lang"></a>`lang` | the assembler it was checked as | [text](#api-t-text) |
| <a id="api-t-asmChecked-main"></a>`main` | the file it starts from | [text](#api-t-text) |
| <a id="api-t-asmChecked-entry"></a>`entry` | where a run starts |  |
| <a id="api-t-asmChecked-entryFrom"></a>`entryFrom` | "basic" (the SYS of its BASIC line), "label" (start, main …) or "first" | [text](#api-t-text) |
| <a id="api-t-asmChecked-start"></a>`start` | its first byte's address |  |
| <a id="api-t-asmChecked-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-asmChecked-size"></a>`size` | how many bytes it writes |  |
| <a id="api-t-asmChecked-ranges"></a>`ranges` | the memory its bytes are in: { start, end, size } | [a list](#api-t-list) |
| <a id="api-t-asmChecked-prg"></a>`prg` | the PRG the build writes (load address and bytes), or null | [bytes](#api-t-bytes) |
| <a id="api-t-asmChecked-memory"></a>`memory` | the 64 KB it is assembled into, a copy | [bytes](#api-t-bytes) |
| <a id="api-t-asmChecked-names"></a>`names` | its labels and constants: { name: value } |  |
| <a id="api-t-asmChecked-files"></a>`files` | the sources whose lines write its bytes | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-asmChecked-outputs"></a>`outputs` | the other files its segments and disks make: { name, type, segments, bytes } | [a list](#api-t-list) |
| <a id="api-t-asmChecked-programFile"></a>`programFile` | the file the program is when the sources say (segments), or null |  |
| <a id="api-t-asmChecked-cpus"></a>`cpus` | the processors other than the 6502 it is written for (64tass) | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-asmChecked-missing"></a>`missing` | the files the sources name that are not there | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-asmChecked-exports"></a>`exports` | the formats export() takes: { kind, label, ext, what } | [a list](#api-t-list) |
| <a id="api-t-asmChecked-written"></a>`written(address)` | whether the program writes that byte |  |
| <a id="api-t-asmChecked-get"></a>`get(address, length)` | its bytes from an address (a name of its own is an address too) | [bytes](#api-t-bytes) |
| <a id="api-t-asmChecked-name"></a>`name(n)` | a name's value, or null |  |
| <a id="api-t-asmChecked-nameAt"></a>`nameAt(address)` | the label there, or null | [text](#api-t-text) |
| <a id="api-t-asmChecked-lineAt"></a>`lineAt(address)` | the line that writes the byte: { file, line }, or null |  |
| <a id="api-t-asmChecked-addrOf"></a>`addrOf(file, line)` | where the line's first byte goes, or null |  |
| <a id="api-t-asmChecked-lineBytes"></a>`lineBytes(file, line)` | the bytes the line writes | [bytes](#api-t-bytes) |
| <a id="api-t-asmChecked-lineCycles"></a>`lineCycles(file)` | the cycles of the instruction on each line: { line, addr, cycles, taken, page } |  |
| <a id="api-t-asmChecked-cycles"></a>`cycles(file, from, to, taken)` | the cycles of the lines' code along one path, the branches at the addresses in taken taken | [cycles along a path](#api-t-asmCycles) |
| <a id="api-t-asmChecked-export"></a>`export(kind, { file, from, to, name })` | the program (a source's bytes, or a range) as "prg", "bin" (bytes) or "bytes", "vs", "sym", "c", "bas", "hex", "lst", "one" (text) |  |
| <a id="api-t-asmChecked-release"></a>`release("d64", "d81", "tap", "crt" or "prg", { name, disk, id })` | the image of a release of it | [bytes](#api-t-bytes) |
| <a id="api-t-asmChecked-releaseStarts"></a>`releaseStarts(kind)` | null when LOAD and RUN start such a release, else why not |  |
| <a id="api-t-asmChecked-load"></a>`load()` | its bytes put in the script's memory (cpu.call runs them); gives how many |  |

### <a id="api-t-asmProblem"></a>A problem a check found

From `assembler.check(…).problems[i]`, `assembler.check(…).warnings[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-asmProblem-file"></a>`file` | the file it is in | [text](#api-t-text) |
| <a id="api-t-asmProblem-line"></a>`line` | its line (0: none known) |  |
| <a id="api-t-asmProblem-message"></a>`message` | what is wrong | [text](#api-t-text) |
| <a id="api-t-asmProblem-text"></a>`text` | the file, the line and the message in one | [text](#api-t-text) |

### <a id="api-t-asmCycles"></a>The cycles along a path

From `assembler.check(…).cycles(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-asmCycles-start"></a>`start` | where the code starts |  |
| <a id="api-t-asmCycles-end"></a>`end` | the address after it |  |
| <a id="api-t-asmCycles-total"></a>`total` | the cycles along the path |  |
| <a id="api-t-asmCycles-straight"></a>`straight` | the cycles with no branch taken |  |
| <a id="api-t-asmCycles-calls"></a>`calls` | the calls on the path: their subroutines are not counted |  |
| <a id="api-t-asmCycles-pageMax"></a>`pageMax` | instructions that can take a cycle more across a page |  |
| <a id="api-t-asmCycles-steps"></a>`steps` | the instructions on the path |  |
| <a id="api-t-asmCycles-branches"></a>`branches` | its branches: { addr, line, taken, onPath, back, other, pass } | [a list](#api-t-list) |

## <a id="api-g-build"></a>build

Building and running: build.last (the last build), build.verify(), build.run({ debugger }), build.start(prg) for a file of the script's own in the emulator.

<a id="api-t-build"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-build-last"></a>`last` | the last build, or null before one: { ok, fresh, by, files, log } | [last build](#api-t-lastBuild) |
| <a id="api-t-build-verify"></a>`verify()` | the round-trip check when the run has ended well, as F7 |  |
| <a id="api-t-build-run"></a>`run({ debugger })` | Build & Run when the run has ended well, as F5 (debugger: true as Shift+F5) |  |
| <a id="api-t-build-start"></a>`start(prg, { name, start, debugger })` | a PRG of the script's own started in the emulator: RUN, or SYS at start |  |
| <a id="api-t-build-requests"></a>`requests` | what the script has asked for so far, a text each | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-build-assembler"></a>`assembler` | the assembler the project builds with: "kickass" or "64tass" | [text](#api-t-text) |
| <a id="api-t-build-emulator"></a>`emulator` | the emulator Build & Run starts | [text](#api-t-text) |
| <a id="api-t-build-debugger"></a>`debugger` | the debugger Build & Run in a debugger starts | [text](#api-t-text) |

### <a id="api-t-lastBuild"></a>The last build

From `build.last`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-lastBuild-ok"></a>`ok` | true when every file came out byte for byte |  |
| <a id="api-t-lastBuild-fresh"></a>`fresh` | true when it is of the project as it is now |  |
| <a id="api-t-lastBuild-by"></a>`by` | what built it: "built-in" (Verify) or the assembler | [text](#api-t-text) |
| <a id="api-t-lastBuild-files"></a>`files` | the built files: a list of { name, source, ok, same, total, start, end, bytes, prg, errors } | a list of [built file](#api-t-builtFile) |
| <a id="api-t-lastBuild-log"></a>`log` | the build log, a text | [text](#api-t-text) |

### <a id="api-t-builtFile"></a>A built file

From `build.last.files[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-builtFile-name"></a>`name` | the built file's name | [text](#api-t-text) |
| <a id="api-t-builtFile-source"></a>`source` | the source it was built from | [text](#api-t-text) |
| <a id="api-t-builtFile-ok"></a>`ok` | true when it came out byte for byte |  |
| <a id="api-t-builtFile-same"></a>`same` | how many of its bytes are as in the original |  |
| <a id="api-t-builtFile-total"></a>`total` | how many bytes were compared |  |
| <a id="api-t-builtFile-start"></a>`start` | where it loads (null when it did not assemble) |  |
| <a id="api-t-builtFile-end"></a>`end` | the address after its last byte |  |
| <a id="api-t-builtFile-bytes"></a>`bytes` | its bytes, without the load address | [bytes](#api-t-bytes) |
| <a id="api-t-builtFile-prg"></a>`prg` | it as a PRG, its load address first | [bytes](#api-t-bytes) |
| <a id="api-t-builtFile-errors"></a>`errors` | what the assembler said, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

## <a id="api-g-exporter"></a>exporter

The export: exporter.files, exporter.read("name"), exporter.add("name", content), exporter.edit("name", text => …), exporter.remove("name"), exporter.write() to have it written.

<a id="api-t-exporter"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-exporter-files"></a>`files` | every file the export writes: a list of { name, kind, size, text, bytes } | a list of [file of the export](#api-t-exportFile) |
| <a id="api-t-exporter-names"></a>`names` | the names of the export's files | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-exporter-sources"></a>`sources` | the names of the sources, in the order they are built | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-exporter-main"></a>`main` | the name of the first source | [text](#api-t-text) |
| <a id="api-t-exporter-read"></a>`read("name")` | a file's text (a binary's bytes) |  |
| <a id="api-t-exporter-has"></a>`has("name")` | whether the export has a file |  |
| <a id="api-t-exporter-add"></a>`add("name", content)` | a file added, or put in place of one: a text or bytes |  |
| <a id="api-t-exporter-edit"></a>`edit("name", text => …)` | a text file changed: the function gets the text and gives the new one |  |
| <a id="api-t-exporter-replace"></a>`replace("name", from, to)` | every place a text (or a regular expression) is found in a text file, replaced; gives how many |  |
| <a id="api-t-exporter-remove"></a>`remove("name")` | a file left out of the export |  |
| <a id="api-t-exporter-rename"></a>`rename("from", "to")` | a file under another name |  |
| <a id="api-t-exporter-write"></a>`write({ elsewhere })` | the export written when the run has ended well, verified first; elsewhere: true asks for the folder | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-exporter-changes"></a>`changes` | what the script has done to the export so far: { added, changed, removed } | [what the script changed in the export](#api-t-exportChanges) |
| <a id="api-t-exporter-name"></a>`name` | the project's name | [text](#api-t-text) |
| <a id="api-t-exporter-assembler"></a>`assembler` | the assembler the sources are for: "kickass" or "64tass" | [text](#api-t-text) |
| <a id="api-t-exporter-folder"></a>`folder` | where the export goes (the project's source folder, else the last one); null when a folder will be asked for |  |
| <a id="api-t-exporter-outDir"></a>`outDir` | the folder of the built PRGs in the export | [text](#api-t-text) |

### <a id="api-t-exportFile"></a>A file of the export

From `exporter.files[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-exportFile-name"></a>`name` | the file's name in the export's folder (folders with /) | [text](#api-t-text) |
| <a id="api-t-exportFile-kind"></a>`kind` | what it is: "source", "script", "text" or "binary" | [text](#api-t-text) |
| <a id="api-t-exportFile-size"></a>`size` | its size in bytes |  |
| <a id="api-t-exportFile-text"></a>`text` | its text; null for a binary | [text](#api-t-text) |
| <a id="api-t-exportFile-bytes"></a>`bytes` | its bytes | [bytes](#api-t-bytes) |

### <a id="api-t-exportChanges"></a>What the script changed in the export

From `exporter.changes`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-exportChanges-added"></a>`added` | the names of the files the script added | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-exportChanges-changed"></a>`changed` | the names of the export's files it changed | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-exportChanges-removed"></a>`removed` | the names of the files it left out | [a list](#api-t-list) of [texts](#api-t-text) |

## <a id="api-g-scripts"></a>scripts

The scripts: scripts.all, scripts.library and scripts.templates; scripts.call("name", { setting: value }) runs another JavaScript script's code here and gives what it returns (a library); scripts.add, scripts.edit and scripts.run are done when the run has ended.

<a id="api-t-scripts"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scripts-all"></a>`all` | the project's scripts: a list of { name, code, source, settings, … } | a list of [script](#api-t-scriptOne) |
| <a id="api-t-scripts-names"></a>`names` | their names | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-scripts-self"></a>`self` | the script that runs | [script](#api-t-scriptOne) |
| <a id="api-t-scripts-find"></a>`find("name")` | a script of the project, or null | [script](#api-t-scriptOne) |
| <a id="api-t-scripts-library"></a>`library` | the scripts of the library folder: a list, as all | a list of [script](#api-t-scriptOne) |
| <a id="api-t-scripts-templates"></a>`templates` | the templates: a list of { name, title, about, code, source, safe, settings } | a list of [template](#api-t-scriptTemplate) |
| <a id="api-t-scripts-call"></a>`call("name", { setting: value })` | another script's code run here, in this run (the same mem and print); gives what its code returns. A JavaScript script calls JavaScript scripts, a Python script both |  |
| <a id="api-t-scripts-use"></a>`use("name")` | as call: a script that ends with return { … } is a library |  |
| <a id="api-t-scripts-add"></a>`add("name", source, { code, safe, when, key })` | a new script in the project, when the run has ended well; code "js", "py" or "asm" (left out: the language of the script that adds it) |  |
| <a id="api-t-scripts-edit"></a>`edit("name", { source, settings, safe, when, key, name })` | a script of the project changed, when the run has ended well |  |
| <a id="api-t-scripts-run"></a>`run("name", { settings })` | another script run when this run has ended, as Run runs it |  |
| <a id="api-t-scripts-requests"></a>`requests` | what the script has asked for so far, a text each | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-scriptOne"></a>A script

From `scripts.all[i]`, `scripts.self`, `scripts.find(…)`, `scripts.library[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptOne-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-scriptOne-code"></a>`code` | what it is written in: "js", "py" or "asm" | [text](#api-t-text) |
| <a id="api-t-scriptOne-lang"></a>`lang` | the assembler its assembler code is for: "kickass" or "64tass" | [text](#api-t-text) |
| <a id="api-t-scriptOne-source"></a>`source` | its code | [text](#api-t-text) |
| <a id="api-t-scriptOne-lines"></a>`lines` | how many lines its code is |  |
| <a id="api-t-scriptOne-safe"></a>`safe` | true when it runs in safe mode |  |
| <a id="api-t-scriptOne-when"></a>`when it runs by itself` | "build", "load" or null | [text](#api-t-text) |
| <a id="api-t-scriptOne-key"></a>`key` | the key that runs it, or null | [text](#api-t-text) |
| <a id="api-t-scriptOne-machine"></a>`machine` | "c64" when it runs in the whole C64, else null |  |
| <a id="api-t-scriptOne-pads"></a>`pads` | its scratchpads: a list of { name, start, end, size } | [a list](#api-t-list) of [stretches of memory](#api-t-file) |
| <a id="api-t-scriptOne-settings"></a>`settings` | its settings: a list of { name, value, line, comment } | a list of [setting of a script](#api-t-scriptSetting) |
| <a id="api-t-scriptOne-self"></a>`self` | true for the script that runs |  |
| <a id="api-t-scriptOne-setting"></a>`setting("name")` | a setting's value as its code writes it, or null | [text](#api-t-text) |
| <a id="api-t-scriptOne-withSettings"></a>`withSettings({ setting: value })` | its code with settings set, a text | [text](#api-t-text) |
| <a id="api-t-scriptOne-call"></a>`call({ setting: value })` | its code run here, in this run; gives what it returns (JavaScript only) |  |

### <a id="api-t-scriptSetting"></a>A setting of a script

From `scripts.all[i].settings[i]`, `scripts.templates[i].settings[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptSetting-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-scriptSetting-value"></a>`value` | its value as the code writes it | [text](#api-t-text) |
| <a id="api-t-scriptSetting-line"></a>`line` | the line it is on |  |
| <a id="api-t-scriptSetting-comment"></a>`comment` | what its line says it is | [text](#api-t-text) |

### <a id="api-t-scriptTemplate"></a>A template

From `scripts.templates[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptTemplate-name"></a>`name` | the name a copy gets | [text](#api-t-text) |
| <a id="api-t-scriptTemplate-title"></a>`title` | what the list of templates shows | [text](#api-t-text) |
| <a id="api-t-scriptTemplate-about"></a>`about` | what it does, in a line | [text](#api-t-text) |
| <a id="api-t-scriptTemplate-code"></a>`code` | "js", "py" or "asm" | [text](#api-t-text) |
| <a id="api-t-scriptTemplate-source"></a>`source` | its code | [text](#api-t-text) |
| <a id="api-t-scriptTemplate-lines"></a>`lines` | how many lines |  |
| <a id="api-t-scriptTemplate-safe"></a>`safe` | true when a copy starts in safe mode |  |
| <a id="api-t-scriptTemplate-settings"></a>`settings` | its settings: a list of { name, value, line, comment } | a list of [setting of a script](#api-t-scriptSetting) |

## <a id="api-g-snapshot"></a>snapshot

The VICE snapshot the project was opened from, or null: snapshot.cpu, port, ram, cia1, cia2, sid, vic (registers, colour RAM, sprites) and drive (its CPU, RAM, VIAs and head) as they were saved, read and set; snapshot.write() has the project keep it as changed.

<a id="api-t-snapshot"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapshot-name"></a>`name` | the snapshot's file | [text](#api-t-text) |
| <a id="api-t-snapshot-machine"></a>`machine` | the machine VICE ran: "C64SC" (x64sc) or "C64" | [text](#api-t-text) |
| <a id="api-t-snapshot-vice"></a>`vice` | the VICE version that wrote it | [text](#api-t-text) |
| <a id="api-t-snapshot-format"></a>`format` | the snapshot format, "2.0" | [text](#api-t-text) |
| <a id="api-t-snapshot-size"></a>`size` | how many bytes the .vsf is |  |
| <a id="api-t-snapshot-cpu"></a>`cpu` | the 6510 as it was: { pc, a, x, y, sp, status, flags }, read and set | [cpu in the snapshot](#api-t-snapCpu) |
| <a id="api-t-snapshot-port"></a>`port` | the 6510 port: { data ($01), dir ($00), config } | [6510's port in the snapshot](#api-t-snapPort) |
| <a id="api-t-snapshot-ram"></a>`ram` | all 64 KB of RAM as saved: the zero page, the stack and the RAM under ROM and I/O too | [bytes](#api-t-bytes) |
| <a id="api-t-snapshot-cia1"></a>`cia1` | CIA 1: { pra, prb, ddra, ddrb, timerA, timerB, latchA, latchB, tod, sdr, mask, cra, crb, flags } | [cia in the snapshot](#api-t-snapCia) |
| <a id="api-t-snapshot-cia2"></a>`cia2` | CIA 2 (its port A has the VIC bank): as cia1 | [cia in the snapshot](#api-t-snapCia) |
| <a id="api-t-snapshot-sid"></a>`sid` | the SID: { regs ($d400-$d418 as last written), volume } | [sid in the snapshot](#api-t-snapSid) |
| <a id="api-t-snapshot-vic"></a>`vic` | the VIC-II: its registers, colour RAM and raster, and what they come to (mode, screenAt, sprites, …) | [vic-ii in the snapshot](#api-t-snapVic) |
| <a id="api-t-snapshot-drive"></a>`drive 8 as it was` | { type, model, halfTrack, track, cpu, ram, via1, via2, motor, led }, or null | [disk drive in the snapshot](#api-t-snapDrive) |
| <a id="api-t-snapshot-modules"></a>`modules` | the modules the snapshot is made of: a list of { name, version, size, offset } | a list of [module of the snapshot](#api-t-snapModule) |
| <a id="api-t-snapshot-module"></a>`module("MAINCPU")` | a module's bytes, to read and to write | [bytes](#api-t-bytes) |
| <a id="api-t-snapshot-has"></a>`has("REU")` | whether it has a module |  |
| <a id="api-t-snapshot-changes"></a>`changes` | what the script has changed so far, a text a module | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-snapshot-changed"></a>`changed` | true when it has changed something |  |
| <a id="api-t-snapshot-file"></a>`file()` | the snapshot as the script has it now, the bytes of a .vsf | [bytes](#api-t-bytes) |
| <a id="api-t-snapshot-reset"></a>`reset()` | the script's changes taken back |  |
| <a id="api-t-snapshot-write"></a>`write()` | the project keeps the snapshot as the script has it now, when the run has ended well; Build & Run restarts that one | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-snapCpu"></a>A CPU in the snapshot

From `snapshot.cpu`, `snapshot.drive.cpu`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapCpu-pc"></a>`pc` | where it was (set: an address or a name) |  |
| <a id="api-t-snapCpu-a"></a>`a` | the accumulator |  |
| <a id="api-t-snapCpu-x"></a>`x` | the X register |  |
| <a id="api-t-snapCpu-y"></a>`y` | the Y register |  |
| <a id="api-t-snapCpu-sp"></a>`sp` | the stack pointer |  |
| <a id="api-t-snapCpu-status"></a>`status` | the status register |  |
| <a id="api-t-snapCpu-flags"></a>`flags` | the status as a text: "N.-..I.C" | [text](#api-t-text) |

### <a id="api-t-snapPort"></a>The 6510's port in the snapshot

From `snapshot.port`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapPort-data"></a>`data` | $01: the port's data |  |
| <a id="api-t-snapPort-dir"></a>`dir` | $00: its direction |  |
| <a id="api-t-snapPort-config"></a>`config` | the memory configuration it gives, 0-7 (7: BASIC, KERNAL and I/O) |  |

### <a id="api-t-snapCia"></a>A CIA in the snapshot

From `snapshot.cia1`, `snapshot.cia2`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapCia-pra"></a>`pra` | port A |  |
| <a id="api-t-snapCia-prb"></a>`prb` | port B |  |
| <a id="api-t-snapCia-ddra"></a>`ddra` | port A's direction |  |
| <a id="api-t-snapCia-ddrb"></a>`ddrb` | port B's direction |  |
| <a id="api-t-snapCia-timerA"></a>`timerA` | timer A as it counts now |  |
| <a id="api-t-snapCia-timerB"></a>`timerB` | timer B as it counts now |  |
| <a id="api-t-snapCia-latchA"></a>`latchA` | timer A's latch |  |
| <a id="api-t-snapCia-latchB"></a>`latchB` | timer B's latch |  |
| <a id="api-t-snapCia-tod"></a>`tod` | the time of day: tenths, seconds, minutes, hours (4 bytes) | [bytes](#api-t-bytes) |
| <a id="api-t-snapCia-sdr"></a>`sdr` | the serial register |  |
| <a id="api-t-snapCia-mask"></a>`mask` | the interrupts that are on |  |
| <a id="api-t-snapCia-cra"></a>`cra` | control register A |  |
| <a id="api-t-snapCia-crb"></a>`crb` | control register B |  |
| <a id="api-t-snapCia-flags"></a>`flags` | the interrupts that are waiting |  |

### <a id="api-t-snapSid"></a>The SID in the snapshot

From `snapshot.sid`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapSid-regs"></a>`regs` | the registers $d400-$d418 as last written: 25 bytes | [bytes](#api-t-bytes) |
| <a id="api-t-snapSid-volume"></a>`volume` | the volume, 0-15 |  |

### <a id="api-t-snapVic"></a>The VIC-II in the snapshot

From `snapshot.vic`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapVic-regs"></a>`regs` | the registers $d000-$d03f as last written: 64 bytes, read and set | [bytes](#api-t-bytes) |
| <a id="api-t-snapVic-colorRam"></a>`colorRam` | the colour RAM ($d800-$dbff): 1024 bytes, read and set | [bytes](#api-t-bytes) |
| <a id="api-t-snapVic-border"></a>`border` | the border colour, 0-15 |  |
| <a id="api-t-snapVic-background"></a>`background` | the background colour, 0-15 |  |
| <a id="api-t-snapVic-displayOn"></a>`displayOn` | true when the screen is on ($d011 bit 4) |  |
| <a id="api-t-snapVic-mode"></a>`mode` | the mode: "text", "mc-text", "ecm-text", "bitmap", "mc-bitmap" or "invalid" | [text](#api-t-text) |
| <a id="api-t-snapVic-bank"></a>`bank` | the VIC bank, 0-3 (from CIA 2) |  |
| <a id="api-t-snapVic-screenAt"></a>`screenAt` | where the screen is in memory |  |
| <a id="api-t-snapVic-charsetAt"></a>`charsetAt` | where the character set is |  |
| <a id="api-t-snapVic-bitmapAt"></a>`bitmapAt` | where the bitmap is |  |
| <a id="api-t-snapVic-charRom"></a>`charRom` | true when the characters come from the ROM |  |
| <a id="api-t-snapVic-rows"></a>`rows` | 24 or 25 |  |
| <a id="api-t-snapVic-cols"></a>`cols` | 38 or 40 |  |
| <a id="api-t-snapVic-sprites"></a>`sprites` | the 8 sprites: a list of { n, on, x, y, color, mc, wide, tall, behind, pointer, dataAt } | a list of [sprite of the snapshot's vic-ii](#api-t-snapSprite) |
| <a id="api-t-snapVic-line"></a>`line` | the raster line the VIC was at |  |
| <a id="api-t-snapVic-cycle"></a>`cycle` | the cycle in that line |  |
| <a id="api-t-snapVic-irqLine"></a>`irqLine` | the raster interrupt's line |  |
| <a id="api-t-snapVic-irqFlags"></a>`irqFlags` | the interrupts that are waiting ($d019) |  |
| <a id="api-t-snapVic-model"></a>`model` | VICE's model number (0: 6569 PAL, 3: 6567 NTSC), or null |  |

### <a id="api-t-snapSprite"></a>A sprite of the snapshot's VIC-II

From `snapshot.vic.sprites[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapSprite-n"></a>`n` | which sprite, 0-7 |  |
| <a id="api-t-snapSprite-on"></a>`on` | true when it is shown |  |
| <a id="api-t-snapSprite-x"></a>`x` | its x, 0-511 |  |
| <a id="api-t-snapSprite-y"></a>`y` | its y |  |
| <a id="api-t-snapSprite-color"></a>`color` | its colour, 0-15 |  |
| <a id="api-t-snapSprite-mc"></a>`mc` | true when it is multicolour |  |
| <a id="api-t-snapSprite-wide"></a>`wide` | true when it is twice as wide |  |
| <a id="api-t-snapSprite-tall"></a>`tall` | true when it is twice as tall |  |
| <a id="api-t-snapSprite-behind"></a>`behind` | true when it is behind the graphics |  |
| <a id="api-t-snapSprite-pointer"></a>`pointer` | its pointer (in the screen's last bytes) |  |
| <a id="api-t-snapSprite-dataAt"></a>`dataAt` | where its 64 bytes are |  |

### <a id="api-t-snapDrive"></a>The disk drive in the snapshot

From `snapshot.drive`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapDrive-unit"></a>`unit` | 8 |  |
| <a id="api-t-snapDrive-type"></a>`type` | the drive's type as VICE numbers it: 1541, 1542 (a 1541-II), 1571, 1581 |  |
| <a id="api-t-snapDrive-model"></a>`model` | the type's name: "1541-II" | [text](#api-t-text) |
| <a id="api-t-snapDrive-track"></a>`track` | the track the head is on, in halves (18.5): read and set |  |
| <a id="api-t-snapDrive-halfTrack"></a>`halfTrack` | the half track the head is on (track 18 is 36) |  |
| <a id="api-t-snapDrive-cpu"></a>`cpu` | the drive's 6502: { pc, a, x, y, sp, status, flags } | [cpu in the snapshot](#api-t-snapCpu) |
| <a id="api-t-snapDrive-ram"></a>`ram` | the drive's 2 KB of RAM ($0000-$07ff), read and set; null for a drive it is not read from | [bytes](#api-t-bytes) |
| <a id="api-t-snapDrive-via1"></a>`via1` | VIA 1 ($1800, the serial bus): { pra, ddra, prb, ddrb, latch1, timer1, timer2, sr, acr, pcr, ifr, ier } | [via of the drive in the snapshot](#api-t-snapVia) |
| <a id="api-t-snapDrive-via2"></a>`via2` | VIA 2 ($1c00, the head and the motor): as via1 | [via of the drive in the snapshot](#api-t-snapVia) |
| <a id="api-t-snapDrive-motor"></a>`motor` | true when the motor is on |  |
| <a id="api-t-snapDrive-led"></a>`led` | true when the LED is on |  |

### <a id="api-t-snapVia"></a>A VIA of the drive in the snapshot

From `snapshot.drive.via1`, `snapshot.drive.via2`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapVia-pra"></a>`pra` | port A |  |
| <a id="api-t-snapVia-ddra"></a>`ddra` | port A's direction |  |
| <a id="api-t-snapVia-prb"></a>`prb` | port B |  |
| <a id="api-t-snapVia-ddrb"></a>`ddrb` | port B's direction |  |
| <a id="api-t-snapVia-latch1"></a>`latch1` | timer 1's latch |  |
| <a id="api-t-snapVia-timer1"></a>`timer1` | timer 1 as it counts now |  |
| <a id="api-t-snapVia-timer2"></a>`timer2` | timer 2 as it counts now |  |
| <a id="api-t-snapVia-sr"></a>`sr` | the shift register |  |
| <a id="api-t-snapVia-acr"></a>`acr` | the auxiliary control register |  |
| <a id="api-t-snapVia-pcr"></a>`pcr` | the peripheral control register |  |
| <a id="api-t-snapVia-ifr"></a>`ifr` | the interrupt flags |  |
| <a id="api-t-snapVia-ier"></a>`ier` | the interrupts that are on |  |

### <a id="api-t-snapModule"></a>A module of the snapshot

From `snapshot.modules[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-snapModule-name"></a>`name` | its name: "MAINCPU", "C64MEM", "VIC-II", "DRIVECPU0", … | [text](#api-t-text) |
| <a id="api-t-snapModule-version"></a>`version` | its version, "1.4" | [text](#api-t-text) |
| <a id="api-t-snapModule-size"></a>`size` | how many bytes it has |  |
| <a id="api-t-snapModule-offset"></a>`offset` | where its bytes start in the file |  |

## <a id="api-g-block"></a>block

What a script block of an Assembler project's source gives the script and takes from it. The script declares it in comments: @in name: type = value and @out name: type (byte, sbyte, word, sword, bool, number, text, textsc, a series type[], type[8], type[input], word[] lohi, a record { x: byte, name: textsc[8] }; an output can be code: lines of source and bytes the block writes as assembler code; an input or output can be graphics: sprite, char, bitmap or screen, multicolor or hires after it, alone or a series sprite[frames], given as bytes or as rows of pixels, and written as a block of sprites, a charset, a bitmap or a screen). block.inputs.name is an input's value (the declaration's own when the script is run by itself: block.run says which), block.output("name", value) gives an output, checked against its type; the block writes the outputs into the source as tables.

<a id="api-t-scriptBlock"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptBlock-run"></a>`run` | true when a script block runs the script, false when it is run by itself (the inputs are then the values its declarations give) |  |
| <a id="api-t-scriptBlock-about"></a>`about` | what the script says it does: its // @about line | [text](#api-t-text) |
| <a id="api-t-scriptBlock-inputs"></a>`inputs` | the inputs' values by name (block.inputs.count): a number, a text, a list of them, a record { x, y }, as each one's type says |  |
| <a id="api-t-scriptBlock-input"></a>`input("name")` | an input's value |  |
| <a id="api-t-scriptBlock-output"></a>`output("name", value)` | an output given; the value is checked against the output's type at once, and what is wrong with it stops the run. An output of the type code takes lines of source (a text, or a list of them), bytes (a list of numbers, written as the instructions they are) or a list of both |  |
| <a id="api-t-scriptBlock-writes"></a>`writes("name")` | whether the block writes the output (gives it a label), so a script can make only what is written; true for every one when the script is run by itself |  |
| <a id="api-t-scriptBlock-assembler"></a>`assembler` | the assembler of the source the block is in: "kickass" or "64tass" (a script that gives code writes its lines for it; "kickass" when the script is run by itself) |  |
| <a id="api-t-scriptBlock-room"></a>`room` | how many bytes the block's lines can be where it is in the program: from where its bytes start (after the .align of a block of graphics) up to the next bytes that stay where they are, else $ffff, less those of the lines after it that move with it; a script can make less when there is not room for more. null when the script is run by itself, or the block is where nothing is assembled |  |
| <a id="api-t-scriptBlock-outputs"></a>`outputs` | the outputs given so far, by name |  |
| <a id="api-t-scriptBlock-declared"></a>`declared` | what the script declares: { inputs, outputs }, each { name, type, comment, default } | [what a script declares for a block](#api-t-scriptBlockPorts) |

### <a id="api-t-scriptBlockPorts"></a>What a script declares for a block

From `block.declared`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptBlockPorts-inputs"></a>`inputs` | the inputs declared: { name, type, comment, default } | a list of [input or an output declared](#api-t-scriptBlockPort) |
| <a id="api-t-scriptBlockPorts-outputs"></a>`outputs` | the outputs declared: { name, type, comment } | a list of [input or an output declared](#api-t-scriptBlockPort) |

### <a id="api-t-scriptBlockPort"></a>An input or an output declared

From `block.declared.inputs[i]`, `block.declared.outputs[i]`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-scriptBlockPort-name"></a>`name` | its name | [text](#api-t-text) |
| <a id="api-t-scriptBlockPort-type"></a>`type` | its type as written: "byte[]", "{ x: byte, name: textsc[8] }[]" | [text](#api-t-text) |
| <a id="api-t-scriptBlockPort-comment"></a>`comment` | what its line says it is | [text](#api-t-text) |
| <a id="api-t-scriptBlockPort-default"></a>`default` | the value its declaration gives it (an input) | [text](#api-t-text) |

## <a id="api-g-gui"></a>gui

Windows of the script's own in Mimir: gui.window("Title") with buttons, fields, lists, tables, a hex view and a canvas (w.button("Go", () => …)); the run goes on until the windows are closed. Dialogs the script waits for: gui.alert, confirm, prompt, choose, form, openFile, saveFile, menu. Timers (gui.every), gui.toast, gui.progress, pictures of sprites, characters and bitmaps, and Mimir's own window (gui.app).

<a id="api-t-gui"></a>

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-gui-available"></a>`available` | whether windows can be shown here (false: a run with nobody to show them, as a run on files) |  |
| <a id="api-t-gui-window"></a>`window(title, { width, height, x, y, modal, resizable, closable, status, pad, gap, scroll, onClose, onKey })` | a window of the script's own; the run goes on until its windows are closed | [window](#api-t-guiWindow) |
| <a id="api-t-gui-windows"></a>`windows` | the windows that are open | a list of [window](#api-t-guiWindow) |
| <a id="api-t-gui-app"></a>`app` | Mimir's own window: the tab shown, the cursor's address, the selection; goto(address), select(start, end), show(tab) | [mimir's own window](#api-t-guiApp) |
| <a id="api-t-gui-run"></a>`run()` | what is done in the windows is handled until they are all closed (done by itself at the script's end) |  |
| <a id="api-t-gui-update"></a>`update()` | shows what changed and handles what was done since, without waiting; false when no window is left (for a loop of the script's own) |  |
| <a id="api-t-gui-sleep"></a>`sleep(ms)` | waits, with the windows alive |  |
| <a id="api-t-gui-after"></a>`after(ms, fn)` | fn is called once, in ms milliseconds; gives a timer with cancel() | [timer](#api-t-guiTimer) |
| <a id="api-t-gui-every"></a>`every(ms, fn)` | fn is called every ms milliseconds until the timer's cancel() | [timer](#api-t-guiTimer) |
| <a id="api-t-gui-quit"></a>`quit()` | closes all the windows (the run ends when the code that called it returns) |  |
| <a id="api-t-gui-alert"></a>`alert(text, { title, ok })` | a message, waited for until it is closed |  |
| <a id="api-t-gui-confirm"></a>`confirm(text, { title, yes, no })` | a question; true for yes |  |
| <a id="api-t-gui-prompt"></a>`prompt(text, value)` | a line of text asked for; null when it was cancelled | [text](#api-t-text) |
| <a id="api-t-gui-choose"></a>`choose(text, items)` | one of a list asked for; gives the item, or null |  |
| <a id="api-t-gui-form"></a>`form(title, { key: value, … })` | several values asked for at once: a text, a number, true/false, a list to choose from, or { label, value, hex, min, max, type }; gives { key: value }, or null |  |
| <a id="api-t-gui-openFile"></a>`openFile({ title, filters, many })` | a file of the user's choice: { name, bytes } (a list with many), or null |  |
| <a id="api-t-gui-saveFile"></a>`saveFile(name, bytes, { title })` | the bytes saved where the user chooses; gives the file's name, or null |  |
| <a id="api-t-gui-menu"></a>`menu(items, { x, y })` | a menu at the pointer: texts, "-" for a line, { text, checked, enabled, children }; gives the index chosen (or its value), or null |  |
| <a id="api-t-gui-toast"></a>`toast(text, kind)` | a message in the corner of Mimir's window ("info", "ok", "warn", "err") |  |
| <a id="api-t-gui-progress"></a>`progress(value, text)` | how far the script has come, 0 to 1, shown at the bottom with Stop (null: going on); progress() takes it away |  |
| <a id="api-t-gui-sprite"></a>`sprite(bytes, { multicolor, color, mc1, mc2, background })` | the 63 bytes of a sprite as a picture of 24×21 | [picture](#api-t-guiPicture) |
| <a id="api-t-gui-chars"></a>`chars(bytes, { columns, multicolor, color, mc1, mc2, background })` | characters (8 bytes each) as a picture | [picture](#api-t-guiPicture) |
| <a id="api-t-gui-bitmap"></a>`bitmap(bytes, { screen, colors, multicolor, background })` | a bitmap of 8000 bytes as a picture of 320×200 (160×200 in multicolour) | [picture](#api-t-guiPicture) |
| <a id="api-t-gui-image"></a>`image(width, height, pixels, { palette })` | a picture of the script's own, a colour a pixel (255: nothing) | [picture](#api-t-guiPicture) |
| <a id="api-t-gui-rgb"></a>`rgb(r, g, b)` | a colour as "#rrggbb" | [text](#api-t-text) |
| <a id="api-t-gui-color"></a>`color(value)` | which of the C64's 16 colours a name is ("light blue" is 14) | [text](#api-t-text) |
| <a id="api-t-gui-colors"></a>`colors` | the names of the C64's 16 colours, in their order: "black", "white", "red" … | [a list](#api-t-list) of [texts](#api-t-text) |

### <a id="api-t-guiWindow"></a>A window

From `gui.window(…)`, `gui.window(…).focus(…)`, `gui.window(…).center(…)`, `gui.window(…).find(…).window`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiWindow-title"></a>`title` | its title | [text](#api-t-text) |
| <a id="api-t-guiWindow-status"></a>`status` | the line at its bottom ("": none) | [text](#api-t-text) |
| <a id="api-t-guiWindow-width"></a>`width` | its width |  |
| <a id="api-t-guiWindow-height"></a>`height` | its height, or null: as high as what is in it |  |
| <a id="api-t-guiWindow-x"></a>`x` | where it is from the left of Mimir's window, or null: in the middle |  |
| <a id="api-t-guiWindow-y"></a>`y` | where it is from the top |  |
| <a id="api-t-guiWindow-modal"></a>`modal` | whether nothing behind it can be used while it is open |  |
| <a id="api-t-guiWindow-resizable"></a>`resizable` | whether its corner sizes it |  |
| <a id="api-t-guiWindow-closable"></a>`closable` | whether it has a close button |  |
| <a id="api-t-guiWindow-open"></a>`open` | whether it is still open |  |
| <a id="api-t-guiWindow-gap"></a>`gap` | the room between its widgets |  |
| <a id="api-t-guiWindow-pad"></a>`pad` | the room around them |  |
| <a id="api-t-guiWindow-scroll"></a>`scroll` | whether what does not fit scrolls |  |
| <a id="api-t-guiWindow-align"></a>`align` | how its widgets are placed across: "stretch", "start", "center", "end" |  |
| <a id="api-t-guiWindow-close"></a>`close()` | the window is closed (the run ends when the last one is) |  |
| <a id="api-t-guiWindow-focus"></a>`focus(widget)` | it comes to the front, the keys going to the widget | [window](#api-t-guiWindow) |
| <a id="api-t-guiWindow-center"></a>`center()` | back to the middle | [window](#api-t-guiWindow) |
| <a id="api-t-guiWindow-menu"></a>`menu(title)` | a menu in a row under its title: item(text, fn, { key, checked, enabled }), separator(), submenu(text) | [menu of a window](#api-t-guiMenu) |
| <a id="api-t-guiWindow-find"></a>`find(name)` | the widget with the name (its option id), or null | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-values"></a>`values()` | { name: value } of every widget with a name and a value |  |
| <a id="api-t-guiWindow-set"></a>`set({ name: value })` | values given to the widgets with those names |  |
| <a id="api-t-guiWindow-on"></a>`on(event, fn)` | fn is told of "close", "key", "resize" or "move" |  |
| <a id="api-t-guiWindow-onClose"></a>`onClose` | a function asked when the user closes it: giving false keeps it open |  |
| <a id="api-t-guiWindow-onKey"></a>`onKey` | a function told of the keys pressed in it: { key, shift, ctrl, alt } |  |
| <a id="api-t-guiWindow-onResize"></a>`onResize` | a function told when the user has sized it: (width, height) |  |
| <a id="api-t-guiWindow-onMove"></a>`onMove` | a function told when the user has moved it: (x, y) |  |
| <a id="api-t-guiWindow-row"></a>`row({ gap, align, justify, wrap })` | widgets beside each other | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiWindow-column"></a>`column({ gap, pad, scroll, align })` | widgets under each other | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiWindow-group"></a>`group(title, { gap })` | a frame with a title around widgets | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiWindow-grid"></a>`grid(columns, { gap })` | widgets in columns (a number, or widths: ["120px", "1fr"]); span on a widget takes several | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiWindow-tabs"></a>`tabs({ selected, onChange })` | pages with a tab each: tabs.tab(title) makes one | [tabs](#api-t-guiTabs) |
| <a id="api-t-guiWindow-label"></a>`label(text, { bold, dim, mono, color, wrap })` | a line of text | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-heading"></a>`heading(text)` | a heading | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-text"></a>`text(text, { lines, mono, wrap })` | text of several lines, in a box that scrolls when it has lines; append() adds a line | [text of several lines](#api-t-guiText) |
| <a id="api-t-guiWindow-button"></a>`button(text, fn, { primary, danger })` | a button; fn(button) is called when it is pressed | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-link"></a>`link(text, fn)` | a text that is pressed as a button | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-checkbox"></a>`checkbox(text, { value, onChange })` | a box to tick; value is true or false | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-radio"></a>`radio(label, options, { value, row, onChange })` | one of several, all shown; an option is a text or { text, value } | [choice: radio buttons or a select](#api-t-guiChoice) |
| <a id="api-t-guiWindow-select"></a>`select(label, options, { value, onChange })` | one of several, in a list that drops down | [choice: radio buttons or a select](#api-t-guiChoice) |
| <a id="api-t-guiWindow-input"></a>`input(label, { value, placeholder, password, mono, onChange, onEnter })` | a line of text to type | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-number"></a>`number(label, { value, min, max, step, hex, digits, onChange })` | a number to type, as $5a with hex; kept within min and max | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-address"></a>`address(label, { value, onChange })` | an address to type, as hex or a name of the program's; value is the address or null | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-textarea"></a>`textarea(label, { value, lines, mono, onChange })` | several lines of text to type | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-slider"></a>`slider(label, { value, min, max, step, show, onChange })` | a number set by dragging | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiWindow-progress"></a>`progress(value, { text })` | how far something has come, 0 to 1 (null: going on, how far is not known) | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-list"></a>`list(items, { selected, lines, mono, onChange, onOpen })` | a list to choose a row in; an item is a text or anything with text or name | [list](#api-t-guiList) |
| <a id="api-t-guiWindow-table"></a>`table(columns, rows, { selected, lines, sortable, onSelect, onOpen })` | rows in columns; a column is a title or { title, key, width, align, mono } | [table](#api-t-guiTable) |
| <a id="api-t-guiWindow-tree"></a>`tree(nodes, { lines, onSelect, onOpen })` | nodes in nodes: { text, open, children } with anything else of the script's own | [tree](#api-t-guiTree) |
| <a id="api-t-guiWindow-hex"></a>`hex(start, length, { columns, text, lines, onSelect })` | bytes of the program's memory as hex and text, shown anew as the script changes them; or bytes of the script's own | [hex view](#api-t-guiHex) |
| <a id="api-t-guiWindow-canvas"></a>`canvas(width, height, { scale, background, cursor, onClick, onMove, onDown, onUp, onWheel })` | a picture the script draws: pixel, line, rect, circle, text, image | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiWindow-image"></a>`image(picture, { scale, onClick })` | a picture (gui.sprite, gui.chars, gui.bitmap, gui.image) | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-separator"></a>`separator()` | a line across | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-space"></a>`space(size)` | empty room, in pixels | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiWindow-children"></a>`children` | the widgets in it, in order |  |
| <a id="api-t-guiWindow-clear"></a>`clear()` | everything in it is taken out |  |

### <a id="api-t-guiMenu"></a>A menu of a window

From `gui.window(…).menu(…)`, `gui.window(…).menu(…).separator(…)`, `gui.window(…).menu(…).submenu(…)`, `gui.window(…).menu(…).clear(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiMenu-item"></a>`item(text, fn, { key, checked, enabled })` | an item; fn is called when it is chosen, or its key ("Ctrl+S") pressed in the window | [menu item](#api-t-guiMenuItem) |
| <a id="api-t-guiMenu-separator"></a>`separator()` | a line between items | [menu of a window](#api-t-guiMenu) |
| <a id="api-t-guiMenu-submenu"></a>`submenu(text)` | a menu in the menu | [menu of a window](#api-t-guiMenu) |
| <a id="api-t-guiMenu-clear"></a>`clear()` | no items | [menu of a window](#api-t-guiMenu) |
| <a id="api-t-guiMenu-text"></a>`text` | its title |  |
| <a id="api-t-guiMenu-enabled"></a>`enabled` | whether it can be opened |  |

### <a id="api-t-guiMenuItem"></a>A menu item

From `gui.window(…).menu(…).item(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiMenuItem-text"></a>`text` | its text |  |
| <a id="api-t-guiMenuItem-key"></a>`key` | the key that does the same in the window ("Ctrl+S") |  |
| <a id="api-t-guiMenuItem-enabled"></a>`enabled` | whether it can be chosen |  |
| <a id="api-t-guiMenuItem-checked"></a>`checked` | true or false: shown with a tick (null: none) |  |
| <a id="api-t-guiMenuItem-onClick"></a>`onClick` | the function called when it is chosen |  |

### <a id="api-t-guiWidget"></a>A label, a heading, a button, a link, a progress or an image

From `gui.window(…).find(…)`, `gui.window(…).row(…).label(…)`, `gui.window(…).row(…).heading(…)`, `gui.window(…).row(…).button(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiWidget-text"></a>`text` | the text it shows (a label, a heading, a button, a link, a progress) |  |
| <a id="api-t-guiWidget-value"></a>`value` | what it holds, when it holds something |  |
| <a id="api-t-guiWidget-onClick"></a>`onClick` | a function called when it is pressed (a button, a link, an image) |  |
| <a id="api-t-guiWidget-primary"></a>`primary` | a button: the one meant to be pressed |  |
| <a id="api-t-guiWidget-danger"></a>`danger` | a button: one that removes or overwrites |  |
| <a id="api-t-guiWidget-bold"></a>`bold` | a label: in bold |  |
| <a id="api-t-guiWidget-dim"></a>`dim` | a label: less bright |  |
| <a id="api-t-guiWidget-mono"></a>`mono` | a label: in the code's letters |  |
| <a id="api-t-guiWidget-color"></a>`color` | a label: its colour |  |
| <a id="api-t-guiWidget-image"></a>`image` | an image: its picture |  |
| <a id="api-t-guiWidget-scale"></a>`scale` | an image: how many times enlarged |  |
| <a id="api-t-guiWidget-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiWidget-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiWidget-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiWidget-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiWidget-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiWidget-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiWidget-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiWidget-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiWidget-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiWidget-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiWidget-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiWidget-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiWidget-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiWidget-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiBox"></a>A row, a column, a group, a grid or a tab

From `gui.window(…).row(…)`, `gui.window(…).row(…).row(…)`, `gui.window(…).row(…).column(…)`, `gui.window(…).row(…).group(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiBox-row"></a>`row({ gap, align, justify, wrap })` | widgets beside each other | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiBox-column"></a>`column({ gap, pad, scroll, align })` | widgets under each other | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiBox-group"></a>`group(title, { gap })` | a frame with a title around widgets | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiBox-grid"></a>`grid(columns, { gap })` | widgets in columns (a number, or widths: ["120px", "1fr"]); span on a widget takes several | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiBox-tabs"></a>`tabs({ selected, onChange })` | pages with a tab each: tabs.tab(title) makes one | [tabs](#api-t-guiTabs) |
| <a id="api-t-guiBox-label"></a>`label(text, { bold, dim, mono, color, wrap })` | a line of text | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-heading"></a>`heading(text)` | a heading | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-text"></a>`text(text, { lines, mono, wrap })` | text of several lines, in a box that scrolls when it has lines; append() adds a line | [text of several lines](#api-t-guiText) |
| <a id="api-t-guiBox-button"></a>`button(text, fn, { primary, danger })` | a button; fn(button) is called when it is pressed | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-link"></a>`link(text, fn)` | a text that is pressed as a button | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-checkbox"></a>`checkbox(text, { value, onChange })` | a box to tick; value is true or false | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-radio"></a>`radio(label, options, { value, row, onChange })` | one of several, all shown; an option is a text or { text, value } | [choice: radio buttons or a select](#api-t-guiChoice) |
| <a id="api-t-guiBox-select"></a>`select(label, options, { value, onChange })` | one of several, in a list that drops down | [choice: radio buttons or a select](#api-t-guiChoice) |
| <a id="api-t-guiBox-input"></a>`input(label, { value, placeholder, password, mono, onChange, onEnter })` | a line of text to type | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-number"></a>`number(label, { value, min, max, step, hex, digits, onChange })` | a number to type, as $5a with hex; kept within min and max | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-address"></a>`address(label, { value, onChange })` | an address to type, as hex or a name of the program's; value is the address or null | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-textarea"></a>`textarea(label, { value, lines, mono, onChange })` | several lines of text to type | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-slider"></a>`slider(label, { value, min, max, step, show, onChange })` | a number set by dragging | [field: a checkbox, an input, a number, an address, a text area or a slider](#api-t-guiField) |
| <a id="api-t-guiBox-progress"></a>`progress(value, { text })` | how far something has come, 0 to 1 (null: going on, how far is not known) | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-list"></a>`list(items, { selected, lines, mono, onChange, onOpen })` | a list to choose a row in; an item is a text or anything with text or name | [list](#api-t-guiList) |
| <a id="api-t-guiBox-table"></a>`table(columns, rows, { selected, lines, sortable, onSelect, onOpen })` | rows in columns; a column is a title or { title, key, width, align, mono } | [table](#api-t-guiTable) |
| <a id="api-t-guiBox-tree"></a>`tree(nodes, { lines, onSelect, onOpen })` | nodes in nodes: { text, open, children } with anything else of the script's own | [tree](#api-t-guiTree) |
| <a id="api-t-guiBox-hex"></a>`hex(start, length, { columns, text, lines, onSelect })` | bytes of the program's memory as hex and text, shown anew as the script changes them; or bytes of the script's own | [hex view](#api-t-guiHex) |
| <a id="api-t-guiBox-canvas"></a>`canvas(width, height, { scale, background, cursor, onClick, onMove, onDown, onUp, onWheel })` | a picture the script draws: pixel, line, rect, circle, text, image | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiBox-image"></a>`image(picture, { scale, onClick })` | a picture (gui.sprite, gui.chars, gui.bitmap, gui.image) | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-separator"></a>`separator()` | a line across | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-space"></a>`space(size)` | empty room, in pixels | [label, a heading, a button, a link, a progress or an image](#api-t-guiWidget) |
| <a id="api-t-guiBox-children"></a>`children` | the widgets in it, in order |  |
| <a id="api-t-guiBox-clear"></a>`clear()` | everything in it is taken out |  |
| <a id="api-t-guiBox-gap"></a>`gap` | the room between its widgets |  |
| <a id="api-t-guiBox-pad"></a>`pad` | the room around them (a column, a tab) |  |
| <a id="api-t-guiBox-align"></a>`align` | how its widgets are placed across |  |
| <a id="api-t-guiBox-title"></a>`title` | its title (a group, a tab) |  |
| <a id="api-t-guiBox-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiBox-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiBox-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiBox-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiBox-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiBox-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiBox-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiBox-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiBox-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiBox-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiBox-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiBox-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiBox-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiBox-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiTabs"></a>Tabs

From `gui.window(…).row(…).tabs(…)`, `gui.window(…).tabs(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiTabs-tab"></a>`tab(title, { pad, gap, scroll })` | a new page, to put widgets in | [row, a column, a group, a grid or a tab](#api-t-guiBox) |
| <a id="api-t-guiTabs-selected"></a>`selected` | which page is shown (0 is the first) |  |
| <a id="api-t-guiTabs-pages"></a>`pages` | its pages |  |
| <a id="api-t-guiTabs-onChange"></a>`onChange` | a function told when another page is chosen: (index) |  |
| <a id="api-t-guiTabs-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiTabs-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiTabs-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiTabs-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiTabs-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiTabs-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiTabs-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiTabs-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiTabs-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiTabs-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiTabs-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiTabs-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiTabs-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiTabs-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiText"></a>A text of several lines

From `gui.window(…).row(…).text(…)`, `gui.window(…).row(…).text(…).append(…)`, `gui.window(…).row(…).text(…).clear(…)`, `gui.window(…).text(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiText-text"></a>`text` | its text | [text](#api-t-text) |
| <a id="api-t-guiText-append"></a>`append(...values)` | a line more at the end, which is scrolled to | [text of several lines](#api-t-guiText) |
| <a id="api-t-guiText-clear"></a>`clear()` | no text | [text of several lines](#api-t-guiText) |
| <a id="api-t-guiText-lines"></a>`lines` | how many lines high its box is (0: as high as its text) |  |
| <a id="api-t-guiText-mono"></a>`mono` | in the code's letters |  |
| <a id="api-t-guiText-wrap"></a>`wrap` | whether long lines go on on the next |  |
| <a id="api-t-guiText-tail"></a>`tail` | whether it stays scrolled to its end |  |
| <a id="api-t-guiText-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiText-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiText-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiText-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiText-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiText-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiText-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiText-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiText-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiText-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiText-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiText-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiText-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiText-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiField"></a>A field: a checkbox, an input, a number, an address, a text area or a slider

From `gui.window(…).row(…).checkbox(…)`, `gui.window(…).row(…).input(…)`, `gui.window(…).row(…).number(…)`, `gui.window(…).row(…).address(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiField-value"></a>`value` | what it holds; setting it shows the new value |  |
| <a id="api-t-guiField-label"></a>`label` | the text over it |  |
| <a id="api-t-guiField-text"></a>`text` | a checkbox: the text beside it |  |
| <a id="api-t-guiField-error"></a>`error` | a number or an address: why what was typed is none ("" when it is one) |  |
| <a id="api-t-guiField-min"></a>`min` | a number, a slider: the least |  |
| <a id="api-t-guiField-max"></a>`max` | the most |  |
| <a id="api-t-guiField-step"></a>`step` | how much an arrow key or a notch changes it |  |
| <a id="api-t-guiField-hex"></a>`hex` | a number: shown and typed as hex |  |
| <a id="api-t-guiField-digits"></a>`digits` | a number in hex: at least so many digits |  |
| <a id="api-t-guiField-placeholder"></a>`placeholder` | the text shown while it is empty |  |
| <a id="api-t-guiField-lines"></a>`lines` | a text area: how many lines high |  |
| <a id="api-t-guiField-onChange"></a>`onChange` | a function told when it is changed: (value, widget) |  |
| <a id="api-t-guiField-onEnter"></a>`onEnter` | a function called when Enter is pressed in it |  |
| <a id="api-t-guiField-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiField-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiField-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiField-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiField-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiField-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiField-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiField-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiField-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiField-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiField-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiField-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiField-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiField-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiChoice"></a>A choice: radio buttons or a select

From `gui.window(…).row(…).radio(…)`, `gui.window(…).row(…).select(…)`, `gui.window(…).radio(…)`, `gui.window(…).select(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiChoice-value"></a>`value` | the option chosen: its value (its text when it has no other), or null |  |
| <a id="api-t-guiChoice-index"></a>`index` | which option is chosen (-1: none) |  |
| <a id="api-t-guiChoice-text"></a>`text` | the text of the option chosen | [text](#api-t-text) |
| <a id="api-t-guiChoice-options"></a>`options` | the options: texts, or { text, value } |  |
| <a id="api-t-guiChoice-label"></a>`label` | the text over it |  |
| <a id="api-t-guiChoice-onChange"></a>`onChange` | a function told when another is chosen: (value, widget) |  |
| <a id="api-t-guiChoice-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiChoice-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiChoice-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiChoice-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiChoice-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiChoice-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiChoice-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiChoice-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiChoice-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiChoice-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiChoice-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiChoice-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiChoice-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiChoice-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiList"></a>A list

From `gui.window(…).row(…).list(…)`, `gui.window(…).row(…).list(…).add(…)`, `gui.window(…).list(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiList-items"></a>`items` | its items |  |
| <a id="api-t-guiList-selected"></a>`selected` | which row is chosen (-1: none) |  |
| <a id="api-t-guiList-value"></a>`value` | the item chosen, or null |  |
| <a id="api-t-guiList-add"></a>`add(item)` | one more at the end | [list](#api-t-guiList) |
| <a id="api-t-guiList-lines"></a>`lines` | how many rows high |  |
| <a id="api-t-guiList-onChange"></a>`onChange` | a function told when a row is chosen: (item, index) |  |
| <a id="api-t-guiList-onOpen"></a>`onOpen` | a function told when a row is double-clicked or Enter is pressed: (item, index) |  |
| <a id="api-t-guiList-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiList-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiList-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiList-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiList-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiList-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiList-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiList-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiList-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiList-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiList-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiList-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiList-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiList-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiTable"></a>A table

From `gui.window(…).row(…).table(…)`, `gui.window(…).row(…).table(…).add(…)`, `gui.window(…).table(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiTable-columns"></a>`columns` | its columns |  |
| <a id="api-t-guiTable-rows"></a>`rows` | its rows: lists, or things with the columns' keys |  |
| <a id="api-t-guiTable-selected"></a>`selected` | which row is chosen (-1: none) |  |
| <a id="api-t-guiTable-value"></a>`value` | the row chosen, or null |  |
| <a id="api-t-guiTable-add"></a>`add(row)` | one more at the end | [table](#api-t-guiTable) |
| <a id="api-t-guiTable-lines"></a>`lines` | how many rows high |  |
| <a id="api-t-guiTable-sortable"></a>`sortable` | whether a click on a column's title sorts by it |  |
| <a id="api-t-guiTable-onSelect"></a>`onSelect` | a function told when a row is chosen: (row, index) |  |
| <a id="api-t-guiTable-onOpen"></a>`onOpen` | a function told when a row is double-clicked: (row, index) |  |
| <a id="api-t-guiTable-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiTable-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiTable-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiTable-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiTable-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiTable-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiTable-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiTable-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiTable-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiTable-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiTable-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiTable-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiTable-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiTable-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiTree"></a>A tree

From `gui.window(…).row(…).tree(…)`, `gui.window(…).tree(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiTree-nodes"></a>`nodes` | its nodes: { text, open, children } and anything else of the script's own |  |
| <a id="api-t-guiTree-value"></a>`value` | the node chosen, or null |  |
| <a id="api-t-guiTree-lines"></a>`lines` | how many rows high |  |
| <a id="api-t-guiTree-onSelect"></a>`onSelect` | a function told when a node is chosen: (node) |  |
| <a id="api-t-guiTree-onOpen"></a>`onOpen` | a function told when a node is double-clicked: (node) |  |
| <a id="api-t-guiTree-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiTree-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiTree-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiTree-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiTree-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiTree-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiTree-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiTree-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiTree-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiTree-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiTree-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiTree-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiTree-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiTree-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiHex"></a>A hex view

From `gui.window(…).row(…).hex(…)`, `gui.window(…).hex(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiHex-show"></a>`show(start, length)` | other bytes of the program's memory, or bytes of the script's own |  |
| <a id="api-t-guiHex-bytes"></a>`bytes` | the bytes shown | [bytes](#api-t-bytes) |
| <a id="api-t-guiHex-start"></a>`start` | the address of the first |  |
| <a id="api-t-guiHex-columns"></a>`columns` | how many bytes a row |  |
| <a id="api-t-guiHex-text"></a>`text` | the text column: "petscii", "screen", "ascii" or "none" |  |
| <a id="api-t-guiHex-selected"></a>`selected` | the address of the byte chosen, or null |  |
| <a id="api-t-guiHex-lines"></a>`lines` | how many rows high |  |
| <a id="api-t-guiHex-onSelect"></a>`onSelect` | a function told when a byte is clicked: (address) |  |
| <a id="api-t-guiHex-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiHex-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiHex-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiHex-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiHex-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiHex-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiHex-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiHex-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiHex-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiHex-window"></a>`window` | the window it is in |  |
| <a id="api-t-guiHex-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiHex-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiHex-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiHex-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiCanvas"></a>A canvas

From `gui.window(…).row(…).canvas(…)`, `gui.window(…).row(…).canvas(…).clear(…)`, `gui.window(…).row(…).canvas(…).pixel(…)`, `gui.window(…).row(…).canvas(…).line(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiCanvas-clear"></a>`clear(color)` | everything drawn is taken away (to its background, or the colour) | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-pixel"></a>`pixel(x, y, color)` | one pixel | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-line"></a>`line(x1, y1, x2, y2, color, { width })` | a line | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-rect"></a>`rect(x, y, width, height, color, { fill, width })` | a rectangle | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-fill"></a>`fill(x, y, width, height, color)` | a filled rectangle | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-circle"></a>`circle(x, y, radius, color, { fill, width })` | a circle | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-text"></a>`text(x, y, text, color, { size, mono, bold, align })` | text | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-image"></a>`image(x, y, picture, { scale })` | a picture (gui.sprite, gui.chars, gui.bitmap, gui.image) | [canvas](#api-t-guiCanvas) |
| <a id="api-t-guiCanvas-scale"></a>`scale` | how many times enlarged it is shown |  |
| <a id="api-t-guiCanvas-background"></a>`background` | its colour where nothing is drawn |  |
| <a id="api-t-guiCanvas-cursor"></a>`cursor` | the pointer over it: "default", "crosshair", "pointer", "move" … |  |
| <a id="api-t-guiCanvas-smooth"></a>`smooth` | whether it is smoothed when enlarged (false: sharp pixels) |  |
| <a id="api-t-guiCanvas-onClick"></a>`onClick` | a function told of a click: ({ x, y, button, shift, ctrl, alt }) in the canvas' own pixels |  |
| <a id="api-t-guiCanvas-onDown"></a>`onDown` | a function told when a button goes down |  |
| <a id="api-t-guiCanvas-onMove"></a>`onMove` | a function told as the pointer moves (buttons says which are held) |  |
| <a id="api-t-guiCanvas-onUp"></a>`onUp` | a function told when a button is let go |  |
| <a id="api-t-guiCanvas-onWheel"></a>`onWheel` | a function told of the wheel: delta is -1 or 1 |  |
| <a id="api-t-guiCanvas-enabled"></a>`enabled` | whether it can be used (false: shown greyed) |  |
| <a id="api-t-guiCanvas-visible"></a>`visible` | whether it is shown |  |
| <a id="api-t-guiCanvas-tooltip"></a>`tooltip` | the text shown when the pointer rests on it |  |
| <a id="api-t-guiCanvas-width"></a>`width` | its width in pixels, or null: as wide as it needs or is given |  |
| <a id="api-t-guiCanvas-height"></a>`height` | its height in pixels, or null |  |
| <a id="api-t-guiCanvas-grow"></a>`grow` | how much of the room left over in its row or column it takes (0: none) |  |
| <a id="api-t-guiCanvas-span"></a>`span` | how many columns of a grid it takes |  |
| <a id="api-t-guiCanvas-name"></a>`name` | its name (the option id): window.find(name) gives it, window.values() has its value under it |  |
| <a id="api-t-guiCanvas-kind"></a>`kind` | what it is: "button", "input", "list" … |  |
| <a id="api-t-guiCanvas-window"></a>`window` | the window it is in | [window](#api-t-guiWindow) |
| <a id="api-t-guiCanvas-parent"></a>`parent` | what it is in: a row, a column, a group, a grid, a tab, or the window |  |
| <a id="api-t-guiCanvas-focus"></a>`focus()` | the keys go to it |  |
| <a id="api-t-guiCanvas-remove"></a>`remove()` | it is taken out of its window |  |
| <a id="api-t-guiCanvas-on"></a>`on(event, fn)` | fn is told of "click", "change", "enter", "open", "select" … (the same as setting onClick, onChange …) |  |

### <a id="api-t-guiApp"></a>Mimir's own window

From `gui.app`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiApp-tab"></a>`tab` | the tab Mimir shows: "listing", "source", "gfx", "mem", "scripts" …; setting it shows another | [text](#api-t-text) |
| <a id="api-t-guiApp-tabs"></a>`tabs` | the tabs' names | [a list](#api-t-list) of [texts](#api-t-text) |
| <a id="api-t-guiApp-address"></a>`address` | where the cursor is, or null |  |
| <a id="api-t-guiApp-selection"></a>`selection` | what is selected: { start, end } (end the address after the last byte), or null |  |
| <a id="api-t-guiApp-theme"></a>`theme` | "dark" or "light" | [text](#api-t-text) |
| <a id="api-t-guiApp-width"></a>`width` | the width of Mimir's window in pixels |  |
| <a id="api-t-guiApp-height"></a>`height` | its height |  |
| <a id="api-t-guiApp-project"></a>`project` | the project's name | [text](#api-t-text) |
| <a id="api-t-guiApp-file"></a>`file` | the name of the program's first file | [text](#api-t-text) |
| <a id="api-t-guiApp-show"></a>`show(tab)` | the tab is shown |  |
| <a id="api-t-guiApp-goto"></a>`goto(address)` | the cursor goes there, in the listing |  |
| <a id="api-t-guiApp-select"></a>`select(start, end)` | the bytes are selected in the listing |  |

### <a id="api-t-guiTimer"></a>A timer

From `gui.after(…)`, `gui.every(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiTimer-active"></a>`active` | whether it will still call its function |  |
| <a id="api-t-guiTimer-cancel"></a>`cancel()` | it calls no more |  |

### <a id="api-t-guiPicture"></a>A picture

From `gui.sprite(…)`, `gui.chars(…)`, `gui.bitmap(…)`, `gui.image(…)`.

| Member | What it is | Gives |
|---|---|---|
| <a id="api-t-guiPicture-width"></a>`width` | its width in pixels |  |
| <a id="api-t-guiPicture-height"></a>`height` | its height |  |
| <a id="api-t-guiPicture-pixels"></a>`pixels` | a colour each pixel, row by row (255: nothing there) | [bytes](#api-t-bytes) |
| <a id="api-t-guiPicture-palette"></a>`palette` | the colours the pixels' numbers stand for, or null: the C64's 16 |  |

## <a id="api-templates"></a>Templates

The scripts Mimir comes with, under **Templates** in the Scripts tab's list: `+` adds a copy to the project, with its settings on the Settings tab. Each starts with a comment that says what it does.

### Assembler

Written in Kick Assembler (a 64tass project gets them in 64tass). The decryptions that games in the reference archive were found to do (`docs/encryption.md`).

| Template | Added as | What it does | Settings |
|---|---|---|---|
| XOR key byte | `xor_key` | Every byte EORed with one key byte (EOR #$FF: every bit turned over). The same run encrypts. | `source`, `dest`, `length`, `key` |
| XOR key string | `xor_key_string` | Each byte EORed with the next byte of a key (a string, a table); after the last key byte the first again. | `source`, `dest`, `length`, `keys`, `keyLength`, `keyStart` |
| XOR rolling | `xor_rolling_key` | Each byte EORed with a key that changes after every byte (key + step, then EOR), or with its page. | `source`, `dest`, `length`, `key`, `keyAdd`, `keyEor`, `pageKey`, `backwards` |
| XOR chain | `xor_chain` | Each byte EORed with the one before it (a chain): one changed byte changes all after it. Encrypts too. | `source`, `dest`, `length`, `first`, `withDecrypted`, `backwards`, `encrypt` |
| Add/subtract | `add_key` | A key added to (ADC) or taken from (SBC) each byte, INC/DEC as a key of 1; the key may change. Encrypts too. | `source`, `dest`, `length`, `key`, `subtract`, `keyAdd`, `encrypt` |
| Several steps | `steps` | Each byte through up to four steps in a row: add, subtract, XOR, rotate the bits. Encrypts too (backwards). | `source`, `dest`, `length`, `step1`, `key1`, `step2`, `key2`, `step3`, `key3`, `step4`, `key4`, `encrypt` |

### JavaScript

| Template | Added as | What it does | Settings |
|---|---|---|---|
| XOR key byte | `xor_js` | Every byte EORed with one key byte, into the scratchpad result (or in place). The same run encrypts. | `source`, `length`, `key`, `dest` |
| Find text | `find_text` | The texts in the program: every run of letters, digits and punctuation, with its address. It can mark them as text. | `minLength`, `screenCodes`, `markThem` |
| Find bytes | `find_bytes` | Every place in the program where a pattern of bytes is, ?? for any byte: a routine's opcodes, an address, a value. | `pattern` |
| Name a jump table | `jump_table` | The routines a table of addresses points at (low bytes and high bytes apart), printed, and named when asked. | `lo`, `hi`, `count`, `prefix`, `plusOne`, `nameThem` |
| Unpack RLE | `rle_unpack` | Run-length data unpacked into the scratchpad result: a count and a byte at a time. The loop is the place to write your packer's format. | `source`, `dest` |
| Read the disk | `disk_files` | The mounted disk's directory with where each file loads, or one of its files copied into the scratchpad file. | `fileName` |
| Call a routine | `call_many` | A routine of the program called with every value of A from first to last: what it gives back each time, printed. (starts in safe mode) | `routine`, `first`, `last`, `x`, `y` |
| Unpack with Sindri | `sindri_unpack` | Sindri's unpacker run on the program's file or a file of the disk: what it went through, and the unpacked program as a file. | `fileName`, `saveAs` |
| Run in a C64 | `sindri_run` | The program started in a whole C64 of Sindri's and run for some seconds or to an address: the screen it leaves, and a stretch of its memory as a file. | `start`, `seconds`, `stopAt`, `saveFrom`, `saveTo` |
| Pack with Brokkr | `brokkr_pack` | The program's file packed with Brokkr to a file that unpacks itself: its size in each format, checked by unpacking it with Sindri, and made a file. | `format`, `effect`, `check`, `saveAs` |
| List the loader's files | `loader_files` | The files the loader of the mounted disk or tape loads, as its loader tab lists them: each with its group, where it loads and its size; one or all of them made files. | `saveFile`, `showScript` |
| Export with a header and a file list | `export_own` | The export written by a script: a comment line first in every source, a list of the export's files added, and the export written as Export writes it. | `header`, `listFile`, `elsewhere` |
| Pack and start | `build_packed` | The program packed with Brokkr and the packed file started in VICE or the debugger, after the round-trip check. | `format`, `verifyFirst`, `inDebugger` |
| List the music and make .sid files | `sid_files` | The program's music listed, each tune made a .sid file, and one of them played in Mimir, VICE or DeepSID. | `makeFiles`, `author`, `playTune`, `playSong` |
| Print the notes a tune plays | `sid_notes` | A player run frame by frame, and what it wrote to the SID printed: each voice's note, waveform and gate. | `tune`, `init`, `play`, `song`, `frames` |
| List the library and add the music | `library_items` | The library's SIDs, sprites, charsets and bitmaps listed, and the program's music added to it. | `kind`, `search`, `addMusic`, `author` |
| List the blocks and mark a table of records | `block_records` | The program's blocks listed, and a table of records marked as a struct: a line a field in the listing. | `type`, `table`, `count`, `typeName`, `fields` |
| Print the snapshot and change it | `snapshot_state` | The C64, the VIC-II and the disk drive as the VICE snapshot saved them, printed; and the snapshot changed. | `showSprites`, `showDrive`, `border`, `background`, `goOnAt`, `track` |
| List the scripts and use one as a library | `script_tools` | The project's scripts listed with their settings; a script of helpers made and used from this one; another script run after. | `showSettings`, `helpers`, `runAfter` |
| Make a disk of the program | `disk_make` | A new D64 or D81 with the program's files on it, and the mounted disk's when wanted: listed, saved as a file, mounted. | `kind`, `diskName`, `diskId`, `fileName`, `copyMounted`, `saveAs`, `mountIt` |
| Make a tape of the program | `tape_make` | A new TAP or T64 with the program's files on it, and the datasette's tape's when wanted: listed, saved as a file, put in the datasette. | `kind`, `tapeName`, `fileName`, `copyMounted`, `pause`, `saveAs`, `insertIt` |
| Make a cartridge of the program | `cart_program` | A Magic Desk cartridge that copies the program to where it loads and starts it: listed, saved as a .crt, started in VICE. | `cartName`, `startAt`, `saveAs`, `runIt` |
| Make a cartridge of a standard structure | `cart_make` | A new cartridge with the structure of a hardware type (normal 8K or 16K, Ultimax, Ocean, Magic Desk, EasyFlash, …), the program's bytes in its boot bank: listed, saved as a .crt, started in VICE. | `structure`, `romSize`, `cartName`, `fromMemory`, `coldStart`, `listStructures`, `saveAs`, `runIt` |
| List the cartridge | `cart_list` | The project's cartridge: its header, its chips, how it starts and what each bank has; a copy of the image saved when wanted. | `maxBanks`, `saveAs` |
| Check the Assembler project | `asm_check` | An Assembler project's files, the program its sources make, its problems and names, the cycles of the lines selected, an export of it; in another project: a routine assembled and called. | `listNames`, `exportAs`, `sizeComment`, `routineAt` |
| Step through code | `debug_trace` | Code started in the script's memory and stepped with the debugger: run to a breakpoint, then each instruction with the registers after it, a watched byte, the calls it is in. | `startAt`, `breakAt`, `steps`, `stepOver`, `watchAt`, `openDebug` |
| Profile code | `debug_profile` | Code run in the script's memory with the debugger and where its time went: the routines, the lines and the hottest instructions, what ran, the last instructions with their registers. | `startAt`, `most`, `breakAt`, `breakWhen`, `stopOnWrite`, `top`, `showCoverage`, `showTrace` |
| Debug in a whole C64 | `debug_c64` | The program started in a whole C64 of the script's own, as Debug starts it: run to a breakpoint, a raster line or for some frames, then the screen, the interrupts' raster time and the chips. | `startAt`, `breakAt`, `breakWhen`, `rasterLine`, `frames`, `typeText`, `joystick`, `useBreakpoints`, `showScreen`, `showRaster`, `showChips` |
| Ask the debugger | `debug_live` | The app's own debugger read as it stands (where it is, the registers, the calls, the last instructions, the breakpoints' hits) and told what to do next: step, run to an address, continue; or started. | `showTrace`, `showCalls`, `memoryAt`, `showScreen`, `thenDo`, `times`, `runTo`, `startIt` |
| Snapshots: tries from the same moment | `debug_snapshots` | A whole C64 of the script's own run to a moment and kept as a snapshot, then set back to it for each try with the joystick held another way: the bytes each try leaves that a run with nothing held does not are where the program keeps what the joystick moves. The app's debugger's snapshots are listed too. | `frames`, `tries`, `port`, `tryFrames`, `from`, `to`, `showMost`, `appSnapshots`, `takeInApp` |
| Show a screen | `screen_show` | A screen of the program's (1000 screen codes, their colours, its own character set) shown on the C64 screen as the C64 shows it. | `screenAt`, `colorsAt`, `charsetAt`, `lowerCase`, `textColor`, `border`, `background` |
| Hex dump on the screen | `screen_hexdump` | Memory as a hex dump on the C64 screen: addresses, bytes and their text, as many bytes a row as the screen is wide (extended mode gives more). | `start`, `screenCodes` |
| Try XOR keys in a window | `gui_xor` | A window of the script's own: the key set with a field or a slider, the bytes shown decrypted as it changes, the keys that give most text listed, and a button that writes the result into the program. | `source`, `length`, `key`, `screenCodes` |
| Sprites in a window | `gui_sprites` | A window that draws the sprites from an address on a canvas: a click chooses one, its bytes are shown, the colours and multicolour are set in the window, and buttons page through memory, go to the sprite in the listing and mark the sprites. | `start`, `count`, `multicolor`, `color`, `color1`, `color2` |
| Find bytes, with dialogs | `gui_find` | A dialog asks for the bytes to look for, and a window lists where they are in a table: a row chosen shows the bytes around it, a double click goes there in the listing, and the places can be given names. | `pattern`, `most`, `prefix` |
| Sine table, for a script block | `table_sine` | A script for a script block of the Assembler (Insert block → Script): it declares what it takes and gives, and makes a sine table of as many values as the block asks for. | `phase` |
| Waveforms, for a script block | `waveform` | A script for a script block of the Assembler: a wave as a table, of 24 shapes (sine, triangle, saw, square, half sines, harmonics, noise, easing curves …) with waves, phase, duty, an envelope, steps, noise and rounding, as bytes, words or low/high tables. Insert block → Table → A curve puts in a block that calls it. | `steep` |
| Colour tables, for a script block | `colortable` | A script for a script block of the Assembler: a table of C64 colours (raster bars, a colour wash, colour RAM) turned, mirrored, stretched, repeated and animated as frames: cycle, ping-pong, fades, a flash, a pulse, grow, sparkle, shine. Insert block → Table → Colours puts in a block that calls it. | `SHINE`, `SPARKS` |
| Records sorted, for a script block | `table_records` | A script for a script block with mixed types: a table of records (numbers and a text each) read from the source and sorted, their names as texts, and where each name starts. | `by`, `descending` |
| Code written out, for a script block | `code_unrolled` | A script for a script block that gives code: a copy of some bytes written out, a lda and a sta for each, as lines of source, and its rts as a byte, which the block writes as the instruction it is. | `comments` |
| Sprite animation: spinning star | `anim_star` | Sprites of a star of a few points turning round, filled or its edge only, for a sprite block of the Assembler (the Inspector's Script). | `turn` |
| Sprite animation: bouncing ball | `anim_ball` | Sprites of a ball bouncing, flattened where it lands, for a sprite block of the Assembler (the Inspector's Script). | `shine` |
| Sprite animation: explosion | `anim_explosion` | Sprites of an explosion: a ball of fire that becomes a ring, and sparks flying out and dying away, for a sprite block of the Assembler (the Inspector's Script). | `fire` |
| Sprite animation: turning cube | `anim_cube` | Sprites of a wire cube turning round, leaned towards you, for a sprite block of the Assembler (the Inspector's Script). | `distance` |
| Sprite animation: walking figure | `anim_walk` | Sprites of a stick figure walking, a step of each leg, for a sprite block of the Assembler (the Inspector's Script). | `arms` |
| Sprite animation: sprite turned round | `anim_rotate` | Sprites of a sprite of the source turned round, a little more each frame, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `centreX`, `centreY` |
| Sprite animation: sprite zoomed | `anim_zoom` | Sprites of a sprite of the source growing and shrinking round its middle, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `back` |
| Sprite animation: sprite flipped over | `anim_flip` | Sprites of a sprite of the source turning over like a coin, or like a sign round its level axis, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `mirror` |
| Sprite animation: sprite dissolving | `anim_dissolve` | Sprites of a sprite of the source going pixel by pixel in an order of chance, or coming, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `pingpong` |
| Sprite animation: sprite inverted | `anim_invert` | The sprites of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a sprite block of the Assembler. After another script in a series it inverts what that one made. | `emptyToo` |
| Sprite animation: sprite masked | `anim_mask` | The sprites of the source with another sprite as a mask over them, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a sprite block of the Assembler. After another script in a series it masks what that one made. | `radius` |
| Char animation: water waves | `chars_water` | Chars of waves moving sideways in a loop, for a charset block of the Assembler (the Inspector's Script). | `filled`, `perframe` |
| Char animation: flames | `chars_flames` | Chars of flames flickering, from a seed, for a charset block of the Assembler (the Inspector's Script). | `cooling`, `perframe` |
| Char animation: spinning coin | `chars_coin` | Chars of a coin spinning round its upright axis, for a charset block of the Assembler (the Inspector's Script). | `edge`, `perframe` |
| Char animation: twinkling star | `chars_twinkle` | Chars of a star twinkling, its rays growing and shrinking, for a charset block of the Assembler (the Inspector's Script). | `diagonal`, `perframe` |
| Char animation: dither fade | `chars_fade` | Chars from empty to full in an ordered dither, for fades and wipes, for a charset block of the Assembler (the Inspector's Script). | `bayer`, `perframe` |
| Char animation: moving stripes | `chars_stripes` | Chars of stripes moving sideways in a loop, a conveyor belt or a warning sign, for a charset block of the Assembler (the Inspector's Script). | `diagonal`, `perframe` |
| Char animation: chars scrolled | `chars_scroll` | Chars of the source scrolled a pixel each frame, round and round: water, lava, a conveyor, a parallax background (the Inspector keeps the chars drawn in the block as its source). | `wrap` |
| Char animation: chars turned | `chars_turn` | Chars of the source turned a quarter (or a half) turn each frame: a fan, a propeller (the Inspector keeps the chars drawn in the block as its source). | `quarter` |
| Char animation: chars dissolving | `chars_dissolve` | Chars of the source going pixel by pixel in an order of chance, or coming: a block that breaks, a pick-up that goes (the Inspector keeps the chars drawn in the block as its source). | `pingpong` |
| Char animation: chars inverted | `chars_invert` | The chars of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, reverse chars; $aa55 for a checkerboard), for a charset block of the Assembler. After another script in a series it inverts what that one made. | `emptyToo` |
| Char animation: chars masked | `chars_mask` | The chars of the source with other chars as a mask over them, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a charset block of the Assembler. After another script in a series it masks what that one made. | `size` |
| Bitmap animation: tunnel | `bitmap_tunnel` | A multicolour bitmap of a tunnel whose rings come towards you as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `aspect`, `hole` |
| Bitmap animation: spiral | `bitmap_spiral` | A multicolour bitmap of a spiral whose arms turn as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `clockwise` |
| Bitmap animation: ripples | `bitmap_ripples` | A multicolour bitmap of ripples round drops in water, which spread as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `blend` |
| Bitmap animation: plasma | `bitmap_plasma` | A multicolour bitmap of a plasma of waves added up, which flows as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `layers` |
| Bitmap animation: waves | `bitmap_waves` | A multicolour bitmap of bands bent into waves, which flow down as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `cross` |
| Bitmap animation: bitmap inverted | `bitmap_invert` | The bitmap of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a bitmap block of the Assembler. After another script in a series it inverts what that one made, and its colour cycle goes on. | `ring` |
| Bitmap animation: bitmap masked | `bitmap_mask` | The bitmap of the source with another bitmap as a mask over it, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a bitmap block of the Assembler. After another script in a series it masks what that one made, and its colour cycle goes on. | `ring`, `radius` |
| Screen animation: plasma | `screen_plasma` | Screens of a plasma of waves in shades of chars, flowing in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `layers`, `perframe` |
| Screen animation: fire | `screen_fire` | Screens of fire flickering up from the bottom in shades of chars, from a seed, and its colours, for a screen block of the Assembler (the Inspector's Script). | `cooling`, `perframe` |
| Screen animation: tunnel | `screen_tunnel` | Screens of a tunnel whose rings of chars come towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `hole`, `perframe` |
| Screen animation: stars flying | `screen_stars` | Screens of stars flying out from the middle as you go through them, from a seed, in a loop, and their colours, for a screen block of the Assembler (the Inspector's Script). | `spread`, `perframe` |
| Screen animation: checker floor | `screen_checker` | Screens of a checker floor (and ceiling) in perspective coming towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `ceiling`, `perframe` |
| Screen animation: Life | `screen_life` | Screens of Conway's Game of Life, a generation a frame, from a seed, and their colours, for a screen block of the Assembler (the Inspector's Script). | `wrap`, `alive`, `perframe` |
| Screen animation: screen scrolled | `screen_scroll` | Screens of the source's screen scrolled a few cells each frame, round and round (the Inspector keeps the screen drawn in the block as its source). | `wrap` |
| Screen animation: screen wiped in | `screen_wipe` | Screens of the source's screen coming cell by cell, from the middle, aslant, in blinds or by chance, or going: a transition (the Inspector keeps the screen drawn in the block as its source). | `shape` |
| Screen animation: shine across a screen | `screen_shine` | Screens of a band of reversed cells sweeping across the source's screen, a shine on a logo (the Inspector keeps the screen drawn in the block as its source). | `slant` |

### Python

The JavaScript templates written in Python, one for one: each does what the JavaScript one does. Their settings are names in capitals.

| Template | Added as | What it does | Settings |
|---|---|---|---|
| XOR key byte | `xor_py` | Every byte EORed with one key byte, into the scratchpad result (or in place). The same run encrypts. | `SOURCE`, `LENGTH`, `KEY`, `DEST` |
| Find text | `find_text` | The texts in the program: every run of letters, digits and punctuation, with its address. It can mark them as text. | `MIN_LENGTH`, `SCREEN_CODES`, `MARK_THEM` |
| Find bytes | `find_bytes` | Every place in the program where a pattern of bytes is, ?? for any byte: a routine's opcodes, an address, a value. | `PATTERN` |
| Name a jump table | `jump_table` | The routines a table of addresses points at (low bytes and high bytes apart), printed, and named when asked. | `LO`, `HI`, `COUNT`, `PREFIX`, `PLUS_ONE`, `NAME_THEM` |
| Unpack RLE | `rle_unpack` | Run-length data unpacked into the scratchpad result: a count and a byte at a time. The loop is the place to write your packer's format. | `SOURCE`, `DEST` |
| Read the disk | `disk_files` | The mounted disk's directory with where each file loads, or one of its files copied into the scratchpad file. | `FILE_NAME` |
| Call a routine | `call_many` | A routine of the program called with every value of A from first to last: what it gives back each time, printed. (starts in safe mode) | `ROUTINE`, `FIRST`, `LAST`, `X`, `Y` |
| Unpack with Sindri | `sindri_unpack` | Sindri's unpacker run on the program's file or a file of the disk: what it went through, and the unpacked program as a file. | `FILE_NAME`, `SAVE_AS` |
| Run in a C64 | `sindri_run` | The program started in a whole C64 of Sindri's and run for some seconds or to an address: the screen it leaves, and a stretch of its memory as a file. | `START`, `SECONDS`, `STOP_AT`, `SAVE_FROM`, `SAVE_TO` |
| Pack with Brokkr | `brokkr_pack` | The program's file packed with Brokkr to a file that unpacks itself: its size in each format, checked by unpacking it with Sindri, and made a file. | `FORMAT`, `EFFECT`, `CHECK`, `SAVE_AS` |
| List the loader's files | `loader_files` | The files the loader of the mounted disk or tape loads, as its loader tab lists them: each with its group, where it loads and its size; one or all of them made files. | `SAVE_FILE`, `SHOW_SCRIPT` |
| Export with a header and a file list | `export_own` | The export written by a script: a comment line first in every source, a list of the export's files added, and the export written as Export writes it. | `HEADER`, `LIST_FILE`, `ELSEWHERE` |
| Pack and start | `build_packed` | The program packed with Brokkr and the packed file started in VICE or the debugger, after the round-trip check. | `FORMAT`, `VERIFY_FIRST`, `IN_DEBUGGER` |
| List the music and make .sid files | `sid_files` | The program's music listed, each tune made a .sid file, and one of them played in Mimir, VICE or DeepSID. | `MAKE_FILES`, `AUTHOR`, `PLAY_TUNE`, `PLAY_SONG` |
| Print the notes a tune plays | `sid_notes` | A player run frame by frame, and what it wrote to the SID printed: each voice's note, waveform and gate. | `TUNE`, `INIT`, `PLAY`, `SONG`, `FRAMES` |
| List the library and add the music | `library_items` | The library's SIDs, sprites, charsets and bitmaps listed, and the program's music added to it. | `KIND`, `SEARCH`, `ADD_MUSIC`, `AUTHOR` |
| List the blocks and mark a table of records | `block_records` | The program's blocks listed, and a table of records marked as a struct: a line a field in the listing. | `TYPE`, `TABLE`, `COUNT`, `TYPE_NAME`, `FIELDS` |
| Print the snapshot and change it | `snapshot_state` | The C64, the VIC-II and the disk drive as the VICE snapshot saved them, printed; and the snapshot changed. | `SHOW_SPRITES`, `SHOW_DRIVE`, `BORDER`, `BACKGROUND`, `GO_ON_AT`, `TRACK` |
| List the scripts and use one as a library | `script_tools` | The project's scripts listed with their settings; a script of helpers made and used from this one; another script run after. | `SHOW_SETTINGS`, `HELPERS`, `RUN_AFTER` |
| Make a disk of the program | `disk_make` | A new D64 or D81 with the program's files on it, and the mounted disk's when wanted: listed, saved as a file, mounted. | `KIND`, `DISK_NAME`, `DISK_ID`, `FILE_NAME`, `COPY_MOUNTED`, `SAVE_AS`, `MOUNT_IT` |
| Make a tape of the program | `tape_make` | A new TAP or T64 with the program's files on it, and the datasette's tape's when wanted: listed, saved as a file, put in the datasette. | `KIND`, `TAPE_NAME`, `FILE_NAME`, `COPY_MOUNTED`, `PAUSE`, `SAVE_AS`, `INSERT_IT` |
| Make a cartridge of the program | `cart_program` | A Magic Desk cartridge that copies the program to where it loads and starts it: listed, saved as a .crt, started in VICE. | `CART_NAME`, `START_AT`, `SAVE_AS`, `RUN_IT` |
| Make a cartridge of a standard structure | `cart_make` | A new cartridge with the structure of a hardware type (normal 8K or 16K, Ultimax, Ocean, Magic Desk, EasyFlash, …), the program's bytes in its boot bank: listed, saved as a .crt, started in VICE. | `STRUCTURE`, `ROM_SIZE`, `CART_NAME`, `FROM_MEMORY`, `COLD_START`, `LIST_STRUCTURES`, `SAVE_AS`, `RUN_IT` |
| List the cartridge | `cart_list` | The project's cartridge: its header, its chips, how it starts and what each bank has; a copy of the image saved when wanted. | `MAX_BANKS`, `SAVE_AS` |
| Check the Assembler project | `asm_check` | An Assembler project's files, the program its sources make, its problems and names, the cycles of the lines selected, an export of it; in another project: a routine assembled and called. | `LIST_NAMES`, `EXPORT_AS`, `SIZE_COMMENT`, `ROUTINE_AT` |
| Step through code | `debug_trace` | Code started in the script's memory and stepped with the debugger: run to a breakpoint, then each instruction with the registers after it, a watched byte, the calls it is in. | `START_AT`, `BREAK_AT`, `STEPS`, `STEP_OVER`, `WATCH_AT`, `OPEN_DEBUG` |
| Profile code | `debug_profile` | Code run in the script's memory with the debugger and where its time went: the routines, the lines and the hottest instructions, what ran, the last instructions with their registers. | `START_AT`, `MOST`, `BREAK_AT`, `BREAK_WHEN`, `STOP_ON_WRITE`, `TOP`, `SHOW_COVERAGE`, `SHOW_TRACE` |
| Debug in a whole C64 | `debug_c64` | The program started in a whole C64 of the script's own, as Debug starts it: run to a breakpoint, a raster line or for some frames, then the screen, the interrupts' raster time and the chips. | `START_AT`, `BREAK_AT`, `BREAK_WHEN`, `RASTER_LINE`, `FRAMES`, `TYPE_TEXT`, `JOYSTICK`, `USE_BREAKPOINTS`, `SHOW_SCREEN`, `SHOW_RASTER`, `SHOW_CHIPS` |
| Ask the debugger | `debug_live` | The app's own debugger read as it stands (where it is, the registers, the calls, the last instructions, the breakpoints' hits) and told what to do next: step, run to an address, continue; or started. | `SHOW_TRACE`, `SHOW_CALLS`, `MEMORY_AT`, `SHOW_SCREEN`, `THEN_DO`, `TIMES`, `RUN_TO`, `START_IT` |
| Snapshots: tries from the same moment | `debug_snapshots` | A whole C64 of the script's own run to a moment and kept as a snapshot, then set back to it for each try with the joystick held another way: the bytes each try leaves that a run with nothing held does not are where the program keeps what the joystick moves. The app's debugger's snapshots are listed too. | `FRAMES`, `TRIES`, `PORT`, `TRY_FRAMES`, `FROM`, `TO`, `SHOW_MOST`, `APP_SNAPSHOTS`, `TAKE_IN_APP` |
| Show a screen | `screen_show` | A screen of the program's (1000 screen codes, their colours, its own character set) shown on the C64 screen as the C64 shows it. | `SCREEN_AT`, `COLORS_AT`, `CHARSET_AT`, `LOWER_CASE`, `TEXT_COLOR`, `BORDER`, `BACKGROUND` |
| Hex dump on the screen | `screen_hexdump` | Memory as a hex dump on the C64 screen: addresses, bytes and their text, as many bytes a row as the screen is wide (extended mode gives more). | `START`, `SCREEN_CODES` |
| Try XOR keys in a window | `gui_xor` | A window of the script's own: the key set with a field or a slider, the bytes shown decrypted as it changes, the keys that give most text listed, and a button that writes the result into the program. | `SOURCE`, `LENGTH`, `KEY`, `SCREEN_CODES` |
| Sprites in a window | `gui_sprites` | A window that draws the sprites from an address on a canvas: a click chooses one, its bytes are shown, the colours and multicolour are set in the window, and buttons page through memory, go to the sprite in the listing and mark the sprites. | `START`, `COUNT`, `MULTICOLOR`, `COLOR`, `COLOR1`, `COLOR2` |
| Find bytes, with dialogs | `gui_find` | A dialog asks for the bytes to look for, and a window lists where they are in a table: a row chosen shows the bytes around it, a double click goes there in the listing, and the places can be given names. | `PATTERN`, `MOST`, `PREFIX` |
| Sine table, for a script block | `table_sine` | A script for a script block of the Assembler (Insert block → Script): it declares what it takes and gives, and makes a sine table of as many values as the block asks for. | `PHASE` |
| Waveforms, for a script block | `waveform` | A script for a script block of the Assembler: a wave as a table, of 24 shapes (sine, triangle, saw, square, half sines, harmonics, noise, easing curves …) with waves, phase, duty, an envelope, steps, noise and rounding, as bytes, words or low/high tables. Insert block → Table → A curve puts in a block that calls it. | `STEEP` |
| Colour tables, for a script block | `colortable` | A script for a script block of the Assembler: a table of C64 colours (raster bars, a colour wash, colour RAM) turned, mirrored, stretched, repeated and animated as frames: cycle, ping-pong, fades, a flash, a pulse, grow, sparkle, shine. Insert block → Table → Colours puts in a block that calls it. | `SHINE`, `SPARKS` |
| Records sorted, for a script block | `table_records` | A script for a script block with mixed types: a table of records (numbers and a text each) read from the source and sorted, their names as texts, and where each name starts. | `BY`, `DESCENDING` |
| Code written out, for a script block | `code_unrolled` | A script for a script block that gives code: a copy of some bytes written out, a lda and a sta for each, as lines of source, and its rts as a byte, which the block writes as the instruction it is. | `COMMENTS` |
| Sprite animation: spinning star | `anim_star` | Sprites of a star of a few points turning round, filled or its edge only, for a sprite block of the Assembler (the Inspector's Script). | `TURN` |
| Sprite animation: bouncing ball | `anim_ball` | Sprites of a ball bouncing, flattened where it lands, for a sprite block of the Assembler (the Inspector's Script). | `SHINE` |
| Sprite animation: explosion | `anim_explosion` | Sprites of an explosion: a ball of fire that becomes a ring, and sparks flying out and dying away, for a sprite block of the Assembler (the Inspector's Script). | `FIRE` |
| Sprite animation: turning cube | `anim_cube` | Sprites of a wire cube turning round, leaned towards you, for a sprite block of the Assembler (the Inspector's Script). | `DISTANCE` |
| Sprite animation: walking figure | `anim_walk` | Sprites of a stick figure walking, a step of each leg, for a sprite block of the Assembler (the Inspector's Script). | `ARMS` |
| Sprite animation: sprite turned round | `anim_rotate` | Sprites of a sprite of the source turned round, a little more each frame, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `CENTRE_X`, `CENTRE_Y` |
| Sprite animation: sprite zoomed | `anim_zoom` | Sprites of a sprite of the source growing and shrinking round its middle, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `BACK` |
| Sprite animation: sprite flipped over | `anim_flip` | Sprites of a sprite of the source turning over like a coin, or like a sign round its level axis, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `MIRROR` |
| Sprite animation: sprite dissolving | `anim_dissolve` | Sprites of a sprite of the source going pixel by pixel in an order of chance, or coming, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source). | `PINGPONG` |
| Sprite animation: sprite inverted | `anim_invert` | The sprites of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a sprite block of the Assembler. After another script in a series it inverts what that one made. | `EMPTY_TOO` |
| Sprite animation: sprite masked | `anim_mask` | The sprites of the source with another sprite as a mask over them, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a sprite block of the Assembler. After another script in a series it masks what that one made. | `RADIUS` |
| Char animation: water waves | `chars_water` | Chars of waves moving sideways in a loop, for a charset block of the Assembler (the Inspector's Script). | `FILLED`, `PERFRAME` |
| Char animation: flames | `chars_flames` | Chars of flames flickering, from a seed, for a charset block of the Assembler (the Inspector's Script). | `COOLING`, `PERFRAME` |
| Char animation: spinning coin | `chars_coin` | Chars of a coin spinning round its upright axis, for a charset block of the Assembler (the Inspector's Script). | `EDGE`, `PERFRAME` |
| Char animation: twinkling star | `chars_twinkle` | Chars of a star twinkling, its rays growing and shrinking, for a charset block of the Assembler (the Inspector's Script). | `DIAGONAL`, `PERFRAME` |
| Char animation: dither fade | `chars_fade` | Chars from empty to full in an ordered dither, for fades and wipes, for a charset block of the Assembler (the Inspector's Script). | `BAYER`, `PERFRAME` |
| Char animation: moving stripes | `chars_stripes` | Chars of stripes moving sideways in a loop, a conveyor belt or a warning sign, for a charset block of the Assembler (the Inspector's Script). | `DIAGONAL`, `PERFRAME` |
| Char animation: chars scrolled | `chars_scroll` | Chars of the source scrolled a pixel each frame, round and round: water, lava, a conveyor, a parallax background (the Inspector keeps the chars drawn in the block as its source). | `WRAP` |
| Char animation: chars turned | `chars_turn` | Chars of the source turned a quarter (or a half) turn each frame: a fan, a propeller (the Inspector keeps the chars drawn in the block as its source). | `QUARTER` |
| Char animation: chars dissolving | `chars_dissolve` | Chars of the source going pixel by pixel in an order of chance, or coming: a block that breaks, a pick-up that goes (the Inspector keeps the chars drawn in the block as its source). | `PINGPONG` |
| Char animation: chars inverted | `chars_invert` | The chars of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, reverse chars; $aa55 for a checkerboard), for a charset block of the Assembler. After another script in a series it inverts what that one made. | `EMPTY_TOO` |
| Char animation: chars masked | `chars_mask` | The chars of the source with other chars as a mask over them, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a charset block of the Assembler. After another script in a series it masks what that one made. | `SIZE` |
| Bitmap animation: tunnel | `bitmap_tunnel` | A multicolour bitmap of a tunnel whose rings come towards you as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `ASPECT`, `HOLE` |
| Bitmap animation: spiral | `bitmap_spiral` | A multicolour bitmap of a spiral whose arms turn as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `CLOCKWISE` |
| Bitmap animation: ripples | `bitmap_ripples` | A multicolour bitmap of ripples round drops in water, which spread as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `BLEND` |
| Bitmap animation: plasma | `bitmap_plasma` | A multicolour bitmap of a plasma of waves added up, which flows as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `LAYERS` |
| Bitmap animation: waves | `bitmap_waves` | A multicolour bitmap of bands bent into waves, which flow down as its colours cycle, for a bitmap block of the Assembler (the Inspector's Script). | `CROSS` |
| Bitmap animation: bitmap inverted | `bitmap_invert` | The bitmap of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a bitmap block of the Assembler. After another script in a series it inverts what that one made, and its colour cycle goes on. | `RING` |
| Bitmap animation: bitmap masked | `bitmap_mask` | The bitmap of the source with another bitmap as a mask over it, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a bitmap block of the Assembler. After another script in a series it masks what that one made, and its colour cycle goes on. | `RING`, `RADIUS` |
| Screen animation: plasma | `screen_plasma` | Screens of a plasma of waves in shades of chars, flowing in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `LAYERS`, `PERFRAME` |
| Screen animation: fire | `screen_fire` | Screens of fire flickering up from the bottom in shades of chars, from a seed, and its colours, for a screen block of the Assembler (the Inspector's Script). | `COOLING`, `PERFRAME` |
| Screen animation: tunnel | `screen_tunnel` | Screens of a tunnel whose rings of chars come towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `HOLE`, `PERFRAME` |
| Screen animation: stars flying | `screen_stars` | Screens of stars flying out from the middle as you go through them, from a seed, in a loop, and their colours, for a screen block of the Assembler (the Inspector's Script). | `SPREAD`, `PERFRAME` |
| Screen animation: checker floor | `screen_checker` | Screens of a checker floor (and ceiling) in perspective coming towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector's Script). | `CEILING`, `PERFRAME` |
| Screen animation: Life | `screen_life` | Screens of Conway's Game of Life, a generation a frame, from a seed, and their colours, for a screen block of the Assembler (the Inspector's Script). | `WRAP`, `ALIVE`, `PERFRAME` |
| Screen animation: screen scrolled | `screen_scroll` | Screens of the source's screen scrolled a few cells each frame, round and round (the Inspector keeps the screen drawn in the block as its source). | `WRAP` |
| Screen animation: screen wiped in | `screen_wipe` | Screens of the source's screen coming cell by cell, from the middle, aslant, in blinds or by chance, or going: a transition (the Inspector keeps the screen drawn in the block as its source). | `SHAPE` |
| Screen animation: shine across a screen | `screen_shine` | Screens of a band of reversed cells sweeping across the source's screen, a shine on a logo (the Inspector keeps the screen drawn in the block as its source). | `SLANT` |

## <a id="api-limits"></a>Limits

| What | The most |
|---|---|
| An assembler script's run in memory | 200,000,000 instructions (about 2.5 seconds) |
| An assembler script's run in the whole C64 | 600,000,000 cycles (ten minutes of C64 time) |
| One `cpu.call` (`cpu.limit`) | 50,000,000 instructions |
| All the 6510 code a JavaScript or Python run calls (`cpu.call`, `debug`) | 400,000,000 instructions |
| One run of a Sindri machine (`machine.run()`) or of a debugger session in a whole C64 (`debug.c64`) | 20,000,000 cycles unless it says more |
| All a run does in Sindri and in `debug.c64` together | 1,200,000,000 cycles (twenty minutes of C64 time) |
| Files a run makes with `save` (and images saved) | 64 |
| Scripts calling scripts (`scripts.call`) | 8 deep |
| Scripts a run asks for (`scripts.add`, `edit`, `run`) | 16 |
| Scripts running scripts after each other (`scripts.run`) | 8 in a chain |
| Builds and starts a run asks for (`build`) | 8 |
| Tunes a run asks to play (`sid.play`) | 4 |
| Frames of `sid.run` | 30,000 at most, 500 when it does not say |
| Items a run adds to the library (`library.add`) | 32 |
| Files a run writes in an Assembler project (`assembler.write`) | 200 new files, 4 MB each |
| Breakpoints, watches and stops on access of a debugger session | 256 |
| Commands a run gives the app's debugger (`debug.live`) | 64, each waiting 30 seconds at most for the run before it to stop |
| Windows a script has open at once (`gui.window`), and widgets in one | 12 windows, 4,000 widgets |
| Rows of a list, a table or a tree, and timers going (`gui.every`) | 20,000 rows, 64 timers |
| A canvas: its sides, and what is drawn on it before the next `clear()` | 4,096 pixels a side, 200,000 drawing commands |
| A file a script opens (`gui.openFile`) or saves (`gui.saveFile`) | 16 MB opened, 4 MB saved |
| Fields of a struct, and its size | 64 fields, 4,096 bytes a record |
| A script's file in the library | 2 MB |
| Keys a script can have | Alt+1 to Alt+9 |
