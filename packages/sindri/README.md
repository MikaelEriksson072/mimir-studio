# Sindri (@mimir/sindri)

**Sindri is a generic unpacker for Commodore 64 programs.** It runs a packed PRG in an emulated C64, follows it
through its layers (coders, movers, decrunchers, intros in front of them) and saves the unpacked program at the moment
it starts.
With the disk the program came from, an emulated 1541 is on the serial bus, so it can go on loading: through the
KERNAL, or with a fast loader of its own. With the tape it came from, an emulated datasette plays it from after the
file, for its own turbo loader (a T64's files, which have no pulses, are read by LOAD from the tape).
It needs no knowledge of the packer: it works for old and unknown crunchers as well as for known ones, and it reports
what each layer did so that new packers can be recognised and named.

It is written in TypeScript and runs on Node 22.18 or newer, which runs the sources as they are. It was made for
[Mimir Studio](https://github.com/MikaelEriksson072/mimir-studio), whose built-in unpacker it is: this package is a copy
of the standalone project, [MikaelEriksson072/Sindri](https://github.com/MikaelEriksson072/Sindri), and `src/`, `data/`
and `test/` are kept the same as there. Mimir runs it through
`unpackPrg()` and reports it with `unpackLog()` (`packages/core/src/sindri.ts`), in the app's unpacker worker and in
`mimir unpack`.

## How it works

The C64 is emulated with what unpacking needs: a 6510 with all 256 opcodes (the undocumented ones as VICE runs them)
and exact instruction timing, the memory banked by `$01`, the VIC-II's raster line, raster interrupts and the cycles it
takes from the CPU (badlines, also made in the middle of a line, and sprite fetches),
both CIAs with timers, interrupts and the keyboard and joysticks, and the SID registers a program can read (voice 3's
oscillator at `$d41b` as an 8580 makes it). With the
C64 ROMs it starts the machine, types `LOAD"name",8,1` (the file's name on the disk, `*` for a file alone, as VICE's
autostart types it; `LOAD` for a tape), loads the file and types `RUN`, as a real C64 does; so BASIC start lines,
autostarts through the vectors or the stack, and packers that call the KERNAL work as they do on the real machine.
The load is Sindri's own, but the KERNAL's messages for it are printed by the KERNAL's own routines before the file's
bytes go in, so `READY.` and `RUN` land on the rows they take on a C64 and in VICE's autostart: from a disk, or a
file alone, `SEARCHING FOR` and the name (`*` without one) and `LOADING` (`READY.` on row 10, `RUN` on row 11); from a
tape, `PRESS PLAY ON TAPE`, `OK`, `SEARCHING`, `FOUND` and the name, `LOADING` (`READY.` on row 14). Without them
`READY.` was on row 8, over the bytes of a file that loads there that a C64 leaves alone. The zero page is left as
the KERNAL's serial LOAD leaves it too: `$b9` is `$60` after a load from a disk (the channel it read the file on, not
the `1` of `LOAD"name",8,1`), and `$94`, `$95`, `$a3` and `$a4` (the byte it took last) are as VICE has them when
the program starts. As the line is typed, ten keys at a time as VICE's autostart puts them in the keyboard buffer,
BASIC leaves what it leaves on a C64 (`$b8`, `$49`, the name at the top of string space, the rest of the line in the
input buffer); a byte of the name that typing does not give back (a quote, DEL, a lowercase letter) is typed as `?`.
When BASIC would get text after `RUN` from the screen row it is typed on, Sindri types `RUN:`, as VICE's autostart
does with `-autostartwithcolon`: RETURN hands BASIC the whole row, and a file that loads into the screen can have its
text there. Channel 42 Intro (FBI Crew) loads at `$0450` with its text over rows 2-24, and `RUN` followed by that text
is `RUN` to a line number, `?UNDEF'D STATEMENT ERROR`, on a C64 too (VICE says so when `RUN` is typed, and with its
autostart's default); `RUN:` starts its line `6000 SYS2061`. Graphics and reversed spaces are no text to BASIC (the
screen editor reads a reversed space as a space, the tokenizer drops `$80-$fe`), and there, as on an empty row, `RUN`
is typed without the colon. `SYS` never gets one: the number ends at the first letter and the program starts, and a
colon would be one more of the file's bytes typed over (Coop Demo by Digitech keeps its loader's table on that row).
Started at an address (`entry`, `-e`), as a program Sindri saved is, it types `SYS` instead, and the file is in memory
as it has it when the jump comes, as Mimir's Build & Run puts it in VICE (loaded from the monitor, nothing typed after
it): LOAD's relinking of BASIC's lines at `$0801` is left out, and right before the jump the file's bytes that
`READY.` and the typed line wrote over (on the screen at `$0590` and `$05b8`, in the input and keyboard buffers) are
put back. Delta's game, which Sindri saves as `$02a1-$ffff` from `$1770`, has its sound routine on the screen's
`$0403-$059a`; with 13 of its bytes typed over it ran into a BRK at its first sound.

The line goes into the keyboard buffer, and then RETURN goes down in the keyboard matrix until the KERNAL's interrupt
scans the keyboard and finds it, as when a person types `RUN`: so the program starts where it does on a C64 in timer
A's period, the KERNAL's interrupt. A packer can race that interrupt. Subway Arts (Exomizer 3) ends its decrunching in
a stub at `$01be-$01ec` in the stack page: `CLI` with the interrupt pending, `JSR $A659` (CLR), `JMP $A7AE`. Should
timer A run out again while CLR is deep in the stack, the interrupt's pushes write `$ea33` over the `JMP`, and the demo
ends in a BRK: it does with 236-410 cycles of timer A left at the `CLI`. Until November 2026 Sindri put RETURN into the
buffer with the line, where the prompt happened to wait after the load, and 355 were left. With RETURN found by the
scan 14 730-15 526 are, whatever the raster line the program starts on (168 tried). The emulation's timing was not it:
started from VICE's state at `$080d` (timer A, raster line and cycle), Sindri is at the `CLI` 8 066 044 cycles later
on the same raster cycle with the same timer A as VICE. VICE's autostart puts `RUN` and RETURN into the buffer at
moments of its own, not the same from one run to the next. A line typed when no keyboard scan comes (no KERNAL
interrupt) gets its RETURN in the buffer after two frames.

The RAM powers on as VICE (x64sc 3.10) fills it by default (`POWER_ON`): four bytes of `$00` and four of `$ff` from
`$0002` on, inverted in every other 16 KB; the start-up then clears `$0002-$0101` and `$0200-$03ff` and leaves the rest
(its RAM test puts back every byte it tries). A real C64 has stripes of its own, never one byte everywhere, and
loaders look: Cyberload's second stage (Tusker, System 3) compares the RAM under the KERNAL at `$f37a-$f478` with
itself and wipes the zero page, itself with it, when it is all one byte. Before November 2026 Sindri's RAM started out
all `$00`, and Tusker stopped there with nothing but the loader's first stage. A saved program has `$00`, not the
stripes, where nothing wrote before its layer started (nor loaded while it ran), as before: the C64 is started twice,
once from empty RAM, and the bytes that end otherwise are the ones the start-up left as they powered on.

Raster code that times itself to the cycle needs the CPU to take an IRQ in the same cycle as a C64 does, measured in
VICE 3.10 with test programs after a cycle-exact raster sync (`test/timing.test.ts`). The 6510 polls the IRQ line in
an instruction's last cycle with the level it had a cycle before, so a raster IRQ that comes in the last cycle waits
for the next instruction, and a taken branch that stays in its page polls a cycle earlier still: held by the VIC in
its last cycle (the sprites' fetches at a line's end), it has polled already, and an interrupt that comes while it
waits is taken an instruction later, where any other instruction goes on polling while it waits (3 December 2026,
from VICE's trace of The Pumpkins' Breadbin of Horror, whose main loop of `LDA` and `BEQ` is held at the end of
every line under the logo's sprites: three scenes, 15 000 instructions each, now have VICE's PC, line and cycle at
every instruction). The VIC compares the raster line in every cycle and raises its flag as a match begins, so the line
the beam is on, written to `$D012` or completed by bit 7 of `$D011`, raises it at once, once; until then the flag
came up only where a line began, and the same demo's chain of raster interrupts, which sets its next line inside that
line, stopped at line 185. A CIA timer started
by a write counts from the third cycle after it, and from the fourth when the write also loads it (force load); an
indexed read across a page reads I/O in its extra last cycle. A write to a control register that loads a running timer
again or stops it keeps an underflow the old count reached up to two cycles after the write (a load) or one (a stop):
measured in VICE with timer A one-shot from 562 started by `STA $DD0E`, loaded again 563 cycles or more after that
write, or stopped 564 or more after it, `LDA $DD0D` right after shows the underflow. Until 17 November 2026 the timer
was set anew before the C64 counted the writing instruction's earlier cycles, and an underflow in them was lost (up to
568 cycles): Firebird's tape loader restarts the timer at each pulse and takes an underflow for a 1, and on the
Preservers' dump of Seabase Delta a FLAG edge came just after the handler had read `$dc0d` for a timer A interrupt, the
next restart came 96 cycles late, and a long pulse (664 cycles) read as a 0; the loader then never found its next
block. A read of `$dc0d`/`$dd0d` sees, the same way, an underflow the timer reaches in the reading instruction's own
cycles up to the read's, and takes it: the flag does not come up again after the read. Measured in VICE: `LDA $DD0D`
reading 565 cycles or more after the start shows the underflow, and a second read 8 cycles later shows it only when
it came after the first. Sindri saw it from 569 cycles before, an underflow in the reading instruction coming up after
the read and staying for the next one. Before November 2026 an IRQ was taken after the
instruction in which it came and a forced load counted as a start: The Wild Bunch (#1 of 2006), which corrects its IRQ
jitter with CIA timer A, read its timer a few cycles off and branched past the end of its delay into a JAM, and a
copy of Royal Arte (#1 of 2001) took a stray IRQ at the one place in a copy loop where it breaks the demo. A CIA
timer's interrupt follows the same rule, counted from the cycle in which the timer runs out, and so does an NMI (CIA 2's
interrupt; the 6510 latches the line's edge and takes it as an IRQ) and an interrupt a write lets through (`$d01a`,
`$dc0d` or `$dd0d` with its flag already up), counted from the write's cycle, the instruction's last, so it comes after
the next instruction. Until 16 November 2026 those were taken right after the instruction in which they came, a cycle
or an instruction early, and NMIs at once: Continuum (#5 of 2014), whose NMI handler jumps through CIA 1's timer B (a
counter of the raster line's cycles) to code for the cycle it came in, read a value it has no code for, jumped into
data and ended in a copy of its drive code at `$0e2f` after 92 seconds; it now loads its parts in VICE's order to the
end. Over 1359 releases (Year-top20 2005-2026, the one-file top 200, 160 intros) 1346 runs are as before; Error 23
(2006) and Cauldron (2008, and its 101% version twice in 2014) no longer stop on a JAM (VICE never runs those
addresses), Battle Stations (2023) spends three quarters of its time waiting for its loader as in VICE (a third before)
and runs to the time limit instead of settling, and six demos save the same program with other bytes in their
variables.

The VIC takes the bus from the CPU in the cycles a 6569 does, measured in VICE the same way: while BA is low the 6510
stops at its next read until BA is high again, and its writes go on. BA is low in a badline's cycles 11-53, with YSCROLL
as it is in each cycle, so a `$d011` write in the middle of a line makes it a badline from the next cycle on (the CPU
waits until cycle 54) and one before cycle 11 undoes it; and for each sprite whose DMA is on, in its two fetch cycles and
the three before them (sprite 0 in cycles 54-58, sprite 7 in 5-9 of the next line; all eight cost 19 cycles a line).
A sprite's DMA goes on in cycle 54 or 55 of the line whose low byte is its Y, if it is enabled, and stays on as the VIC
counts the sprite's rows: in cycle 15 MCBASE takes MC where the Y expansion flip-flop is set, and the DMA ends when it
comes to 63; in cycle 55 the flip-flop turns for a sprite whose `$D017` bit is set, and clearing the bit sets it. That
is 21 lines, 42 Y-expanded, and as many as the program makes of it: `$D017` cleared and set again in every line holds
the sprite's row (a stretched sprite) and cleared in cycle 14 with the flip-flop clear it makes MC of MC and MCBASE (a
sprite crunch), as VICE has them. Until 3 December 2026 the DMA was 21 or 42 lines from its start, and the code of
Breadbin of Horror's second side, timed under stretched sprites, ran ahead of the raster beam.
Before each instruction Sindri knows how many cycles it takes (page crossing and taken branch counted) and which of them
write, and walks them against BA. Until 16 November 2026 a line was a badline or not from its start, a badline took 40
cycles from the instruction that read in it, and sprites took nothing: Continuum's main program got the cycles of the
seven sprites one part multiplexes and of the badline another part's NMI handler makes every eighth line (FLI-like), and
it called the loader for track 11 sector 17 4.2 seconds before VICE does; now its loader calls come within 0.3 seconds of VICE's over 265
seconds. Party Elk 2 (the one-file top 200, #9), whose IRQ handler times itself with sprites on, no longer stops on a
JAM. Over the same 1359 releases 131 runs end otherwise, most (117) saving the same program with other bytes in its
variables; a few that settle on a quiet stretch or a choice the timing makes do so elsewhere: Subway Arts' decruncher
(the one-file #1) turns interrupts on with its last `JMP $A7AE` on the stack page, and the KERNAL's IRQ, whose timer
phase the start-up and LOAD leave and VICE's autostart varies, now overwrites it (it then returns to READY with the
program unpacked); Eclectic's intro (2014) reads oscillator 3 to tell the SID model, which Sindri did not emulate then
(noise), and showed its 2-second message (see below). Sprite-heavy demos run about a fifth slower.

SID voice 3's oscillator is emulated as a program reads it at `$d41b` (OSC3), as VICE's default SID does it (reSID's
8580; `Osc3` in `c64.ts`, after reSID's `wave.cc`): a 24-bit accumulator, `$555555` at power-on, adds the frequency each
cycle, and the read gives the top 8 bits of the selected waveform: the sawtooth and the triangle as they were a cycle
before (the 8580's delay), the pulse width compared a cycle late, and 8 bits of the 23-bit noise register (`$7ffffe` at
power-on), which shifts two cycles after accumulator bit 19 rises. The test bit holds the accumulator at 0; let go, it
shifts the noise register once, and held for 2.5 million cycles it fills it with ones. Measured in VICE with the test bit
let go before a read moved one cycle at a time and with noise read every 20 cycles (`test/sid.test.ts`): sawtooth,
triangle, pulse and noise give VICE's values cycle for cycle (at a low frequency VICE now and then shifts the noise a
few cycles early: reSID loses the delay where it clocks the SID many cycles at once). Not emulated: waveforms combined
with each other (an 8580 has its own values for them; here the AND of them) and the noise register they write back, the
output fading while no waveform is on, ring modulation and sync only roughly, the 6581, and the envelope (`$d41c` reads
0). Until 16 November 2026 `$d41b` gave noise whatever the waveform: SID-model checks took a branch by chance, and
Eclectic's intro now goes on to the demo without its message, as in VICE. Over the same 1359 releases 1298 runs are as
before and 53 save the same program with other bytes (values drawn from the noise); seven get further, Eclectic and four
of Atlantis' demos (In Surgery, Ooops, Aullido, Mu Mu Land), which settled in their intros; Rust (Onslaught 2013) now
leaves its intro as in VICE, and since the change below plays on as there.

Code may run in the I/O registers, and Sindri gives it the bus cycles a 6510 makes there. A one-byte instruction reads
the byte after it in its second cycle (a dummy read), and where that is an I/O register the register sees it: Rust ends
its raster interrupt with `JMP $dc0c`, CIA 1's serial data register holding `$40`, and the RTI's dummy read of `$dc0d`
acknowledges the timer interrupt. An opcode and its operand bytes are fetched in the instruction's cycles 0, 1 and 2,
and an indirect jump reads its pointer in cycles 3 and 4 (other reads are in an instruction's last cycle): Rust points
its IRQ vector at `$dc05`, where timer A's high byte `$6c` is `JMP ($xxxx)` and timer B's value, fetched in cycles 1 and
2, the pointer, so the interrupt lands in a table of entries that take away its jitter. Measured in VICE (an RTI from
`$dc0c` with timer B's interrupt pending, `JMP $dc05` and `JMP ($dc04)` landing in an INX slide; `test/timing.test.ts`).
Until 16 November 2026 neither was there: the RTI left the interrupt pending, it came again at once through `$dc05`
read two cycles late, and Rust ended on a JAM at `$2033` (then `$4f00`) 30 seconds in; it now takes VICE's entries,
cycle for cycle, and plays on. Sample players that end their NMI the same way through CIA 2 (`JMP $dd0c`) got only
their first NMI before, the line never let go. Some take it from timer B counting timer A's underflows, which sees each
a cycle late (measured in VICE: its interrupt comes a cycle after timer A's would): with that, Dame Kitty and the
Mushrooms takes its first 60 NMIs in VICE's cycles and reaches its parts at VICE's times to the hundredth of a second.
SSDPCM1 Super does so for 78 NMIs, until its loader gets an answer from the 1541 at another moment than in VICE (the
drive's disk turns in another phase), and later it ends on a JAM where a copy into the stack page meets its own return
address, which in VICE it does not.

An NMI and an IRQ that are both due after an instruction: the NMI is taken first. An NMI whose line goes low in the
first cycles of an IRQ's sequence takes the sequence over: the three bytes pushed are the IRQ's, the vector is the
NMI's (`C64.takeIrq`, `hijacked`), and the IRQ is taken once the NMI's routine has returned. One that comes later in
the sequence is not taken right after it: an interrupt's sequence and a BRK do not look at the lines, so the first
instruction of the routine runs first (`nmiDue`). Code that stands in a CIA's registers waits for the VIC as the
instruction it is (`peekCode`): an RTI in `$dd0c` was taken for the BRK a zero would be, whose three writes go on
with BA low, and waited three cycles too few. A read of a CIA's ICR that sees a timer's underflow in the reading
instruction's own cycles takes the flag, but the line was low for those cycles: the 6510 has the NMI's edge and takes
the NMI as with no read, and it takes CIA 1's IRQ when the line was low a cycle or more before the read (`Cia.pulse`,
`letGo`); a read in the cycle before the underflow makes the interrupt a cycle late. All of it measured in VICE 3.10
with test programs (`test/timing.test.ts`: an NMI from 4 cycles before an IRQ to 7 after it; a one-shot timer from
latch 2 to 13 read 8, 10 and 11 cycles after its start, on both CIAs). Codeboys & Endians (Booze Design 2025) needs
every one: its NMI routine is CIA 2 itself (`$dd04` timer A's low byte `$4c`, timer B's value the jump's target,
`$dd0c` an RTI) beside a raster IRQ, and it finds the cycle it is in by starting a one-shot timer and reading
`$dd0d` as it runs out, the NMI's routine being the code that follows, which pulls the three bytes off the stack.
Before 4 December 2026 it ran 12 seconds in the whole C64 and jumped into a BRK; with the first four it ran 195
seconds, until the read of `$dd0d` swallowed that NMI and the stack pointer was three too high. It now runs both
sides, the CPU where VICE's is over 103 907 traced instructions.

A read of timer B while it counts timer A's underflows sees those of the reading instruction's own cycles (`Cia.aheadB`):
timer B counts an underflow the cycle after it, a read shows the new count from the cycle after that, and the latch it
loads again from 0 a cycle sooner (it reads 0 a cycle less than its other counts). A read of the ICR shows timer B's
flag from the cycle after the underflow that ran it out, and a timer that counts the clock never reads 0, also when it
runs out more than once before the read. Measured in VICE 3.10 (timer A from 1, 3, 4 and 20, timer B from 7, read with
LDA 2 to 69 cycles after the start; `test/timing.test.ts`). Next Level (Performers) needs it: in its greetings an NMI
every fourth raster line changes `$D011` and `$D018`, so that a row of characters is 16 lines high, and jumps
through `JMP ($DC05)`, CIA 1's timer B (counting timer A, two lines) the page of its routine. An NMI taken a cycle
later than the others reads timer B after it has counted and gets the next page's routine, the same without its
`BIT $DD0D`, so that `DEC $D011` still writes before the sprites' fetches take the bus. Until 18 December 2026 the
count was read as it was when the JMP began: the DEC waited for the sprites, its write came 20 cycles late in the
next line, a bad line was lost, and seven raster lines of idle graphics (`$3FFF` in black: stripes) went across the
scroll in four frames of ten. From a VICE snapshot there the 56 882 instructions traced are now VICE's (PC, line and
cycle), and the picture is VICE's pixel for pixel 2, 7 and 13 seconds on.

A raster line that begins in the cycles of an instruction has begun for the VIC register the instruction reads or writes
(`Vic.begin`), though the VIC's time moves on after it. The compare is made in the line's first cycle, in line 0's second
(`$d011` and `$d012` still read 311 in its first): a read of `$d019` in that cycle sees the flag, a write in it clears
the flag, and a compare line written over in it has matched. The 6510 looks at the IRQ line in the cycle before an
instruction's last, so an instruction that acknowledges the interrupt itself (`$d019`, or its bit of `$d01a` cleared) is
still followed by it when the line was low by then; the routine reads the flag as 0. Measured in VICE 3.10 with
`fixtures/vic-frames/rasterack.asm`: LDA, STA and ASL on `$d019`, STA and ASL on `$d01a`, STA and LDA on `$d012`, each
begun in twenty cycles in a row round the start of line 100 and of line 0. The Hat (Fairlight and Genesis Project 2026)
keeps the border open from its interrupts with DEN off, and its `ASL $d019` began in line 0's first cycle: until 31
December 2026 the interrupt was lost, the frame wrote no `$d011`, and the border closed over all of its sprites for good.

The sprites' collisions (`$d01e`, `$d01f`, and their flags, bits 1 and 2 of `$d019`) need the picture's pixels, which
Sindri does not draw: by itself it reads the two registers as 0. A host that draws the VIC along with the run (Mimir's
C64 screen, core's `VicBeam`) sets `C64.onVicRead`, asked before each read of `$d019`, `$d01e` or `$d01f` with the
register and the cycle of the read, and gives the collision register's value (null: read as the registers have it); it
tells of a collision that began with `C64.collided(flags, cycle)`, which raises the flags and, with their bits of
`$d01a`, pulls the IRQ line low from that cycle. Measured in VICE 3.10 with `fixtures/vic-frames/collisions.asm`: a
read sees the pixels of the cycles before its own, clears the register after the pixels of its own cycle, and the
flag is up in the cycle after the pixels the collision began in. lft's Lunatico (2016) reads `$d01f` on every raster
line of its greetings part and picks its `$d017` by the answer.

The light pen latches where the beam is: its line is CIA 1's PB4 (driven low by the port's own output, a key of its row
pressed in a column port A drives low, or joystick port 1's fire button), and in the cycle after it goes low the VIC
puts the X position halved plus one in `$d013` (whole cycles: 4 more a cycle, `$01` in cycle 13, `$c9` in cycle 0)
and the raster line in `$d014`, and raises bit 3 of `$d019`, an interrupt with bit 3 of `$d01a`. It latches once a
frame; a line still low as a frame begins latches `$d1` and line 0 there, and on the last line only its first cycle
latches. Measured in VICE 3.10 (x64sc -default) with a stable raster and PB4 driven low one cycle later each frame,
across lines and the frame's end (`test/timing.test.ts`). Arsenic's Incoherent Nightmare (2016) syncs to the raster
with it, PB4 driven low on line `$fe` until `$d014` says `$fe`; before 5 December 2026 the VIC latched nothing and it
waited for ever with the screen black after its first part.

Where nothing drives the data bus in the CPU's half of the cycle, the CPU reads the byte the VIC read in the first half
of the same cycle (VICE's `vicii_read_phi1`): the expansion port's I/O at `$de00-$dfff` with no cartridge in the port,
and the top four bits of a colour RAM read. The VIC reads one in every cycle: in cycles 15-54 the graphics' byte (in
idle state `$3fff`, `$39ff` with ECM), in a sprite's first cycle its pointer and in its second the middle one of its
three bytes (`$3fff` with its DMA off), in cycles 10-14 the DRAM's refresh at `$3f00` plus a counter that is `$ff` as
the frame begins and goes down by one each time (five a line, eight bits), and `$3fff` in cycles 55 and 56. A host
that fetches as the VIC does (core's `VicBeam`) gives the byte through `C64.onOpenBus`, asked with the read's cycle;
by itself Sindri works it out from where the beam is (`Vic.phi1`), as VICE has it but for the graphics' byte in
display state, which it takes as a screen of 25 rows with no tricks has it (not FLD, a line buffer kept or FLI).
Measured in VICE 3.10 with `fixtures/vic-frames/openbus.asm` (a read in each cycle of lines in the borders, in display
state in text, ECM and bitmap, with sprites taking cycles, and of colour RAM): Sindri by itself and with VicBeam give
VICE's tables. Martech's Tarzan (1986) reads `$de00-$dfff` twice and takes every byte the same as a cartridge in the
port; before 5 December 2026 they read 0, and it cleared the screen over its own code and crashed once the first part
of its loader was done.

For every byte of RAM it records which layer wrote it last and when, when it was last read as data and when it was
last run. **A new layer begins when the CPU jumps into code that the running layer wrote and has not run yet**: the
depacker a stub copied to `$0100`, the program a decruncher wrote, the code a decoder decrypted. Jumping into BASIC's
`RUN` counts too. So does a `JMP`, `RTS` or `RTI` into code the layer ran before and then wrote anew (12 of the 16
bytes from there written since that code last ran): The Last Ninja 3 +6 Censor calls its loader at `$0400`, copies
the game it loaded over it and returns into the game there. A `JSR` into such code stays a call, as many loaders
copy a routine into place before each call. Memory is copied at the start of every layer, together with the bytes that belong to the program
that layer starts:

- what the layer before it wrote and did not run itself;
- untouched parts of the loaded file;
- parts of an earlier layer's program (or of the loaded file) that it goes on running, as a trackmo's part plays the
  music an earlier part loaded and calls the loader the boot file left: when it ran at least 16 bytes of code there
  that it did not write itself, the part's bytes that still hold what they held when that program started join it,
  except those run or read since by others (that part's start-up code, data a depacker copied from there). They are
  known when the layer ends, and `LayerReport.kept` lists them;
- with a disk, the parts the layer loaded itself after it started and then ran, as a trackmo's framework loads its
  parts and the music and calls them (subroutine calls into code it loaded, which return to it: no layers of their
  own). Memory at the layer's start cannot hold them, and the saved program could not make them again. When the drive
  changed its DATA or CLK line at least 256 times while the layer ran (it loaded; the end of a transfer begun before
  is a few), stretches of bytes the layer wrote after it started, outside the program it started with and the parts
  it kept (gaps up to 256 bytes), in which it ran at least 16 bytes after writing them, join it as memory held them
  when the layer ended: for the newest layer, when the run stopped. The bytes of the program it started with and of
  the kept parts keep their values from its start. `LayerReport.loaded` lists them. Without a disk nothing changes:
  what a program writes later it makes from what it holds;
- not the packed data the depackers consumed (a copy they moved and read), its unread rest, the stub's leftovers,
  the depackers' own code and variables, or what the C64 wrote itself (the screen editor, the clock, the keyboard).

Layers begun inside a subroutine call or an interrupt that returns to where it was called from were temporary and join
the caller again: a decruncher called with `JSR`, speedcode a program generates, an interrupt handler it writes.
BASIC's CLR (`$a659`, `$a660`) moves its own return address to a fresh stack at `$01fa` before it returns; a
depacker that calls it with `JSR $A659` to clear BASIC's variables gets back all the same, so the code it jumps to
next is the layer, not a BASIC program (until November 2026 that call stayed a "BASIC RUN" layer, and The Last Ninja
3's trainer menu at `$0f00` was saved as a program to start with `RUN`). When CLR returns into the ROM, BASIC is
running a program anew (`RUN`) and the BASIC layer stays.

A BASIC program that jumps back into BASIC goes on with itself: the commands of a BASIC extension end in a jump to
NEWSTT, and a program may `RUN` itself again and again. That starts a layer only when BASIC goes on with text written
since BASIC last went on from there: from the first line, a program a depacker it called wrote, or one not run yet
(`POKE 44` and `RUN`); in the middle of the program, what the program rewrote itself. Until November 2026 every such
jump was a layer, so a Loadstar program with an extension made thousands and took minutes; on the 550 files of the
comparison with unp64 (with the ROMs and with the stand-ins) and on a sample of 1978 files of the archive (intros,
demos and games) every layer, name and saved program stayed.

The run stops when the newest layer settles (it stops streaming new data through memory), loads a file (without a
disk), returns to BASIC, crashes or runs out of time. A program back at the READY prompt with its IRQ vector at `$0314`
still leading into code of its own (and the interrupt on) has not ended: it goes on there. Uncensored (#1 of 2014)
sets its own handler and returns to READY; a second later the handler takes over and loads the demo. The newest layer is then the unpacked program.
A layer that starts is progress, though it counts as such only where the third of the settle time it started in ends:
until then the run is not taken for settled. A decruncher that starts just as the waiting before it has used up its
time (the drive's motor patience, or the 1.5 s after a key was let go) builds its tables over the ones an earlier run
of it left, writing nothing new; Barry Boomer Trapped Again (TSJ's second Exomizer, after its intro) and La Alumbrada
(Exomizer 3, after the story's RETURN) settled in it at `$015d` and `$016f`, and now get to their demos at `$9ca0` and
`$c000`, byte for byte what unp64 saves. Of 870 archive programs (Onefile-top200, Onefile-year-top20, Top200 disks,
CSDB intros) only these two changed.

A program that waits for time is not settled for half a minute after it last made progress: its code outside the
interrupt handlers reads the clock (the KERNAL's jiffy clock at `$a0-$a2`, a CIA's time of day), or BASIC goes round a
FOR loop (its NEXT at `$ad1e`), and none of that code reads the keyboard, a joystick, the paddles or the keyboard
buffer. Boulder Dash's tape shows its picture until the jiffy clock's middle byte is 3 (`lda $a1 / cmp #$03 / bne`,
12.8 s), and Kennedy Approach counts `FOR I=0 TO 7000` (7 s) before they load on; both used to settle there. A menu
that counts a short FOR loop between its GETs reads the keyboard and settles as before. A wait that has had its half
minute without progress settles, and the next one gets the time only after the program made progress again (a key
pressed and let go is not progress here). A program that reads its input in its interrupt handler and looks at what
the handler left in a FOR loop gets the half minute too: Pirates' menu (`FOR I=0 TO 20:IF PEEK(VB+14) THEN I=999`)
settles where it did, 30 s later. A main loop that waits for a byte its interrupt handler counts (a frame counter) is
not taken for a wait for time: on 491 programs of the archive that rule waited 429 times, most of them in demos that
wait for the next frame between their effects, made the C64 time 2.5 times as long and ran five demos to the time
limit, though seven programs got further (Dominion and Super Slalom to their games). Measured against the version
before on 703 programs of the archive (Games Top200's 229 disks, the 161 one-file demos of Onefile-top200, 213 intros,
100 Year-top20 disks), 6 runs waited for time and one result changed: a BASIC intro (Fuck 'Em All) whose setup counts
FOR loops now gets to its GET loop, and the saved program has the code at `$c000-$c730` it calls; the C64 time grew by
1.5 %. On the tapes see below. A program that counts down in a few bytes of RAM waits for time too: its code outside
the interrupt handlers wrote 1 to 8 bytes of RAM in the window (the stack left out), read no I/O register and no byte
an interrupt handler wrote last, and ran into no BRK, in the last window or the one before (the count may have run
out in the last one, the work after it not yet progress). Thrust's Firebird jingle waits between its notes in three
nested `dec abs / bne` loops at `$6118` (3 bytes, 12 s in all) before the loader reads on; Sindri settled there after
1.5 s, now both Thrust tapes load whole and reach the game. A main loop that counts while it waits for the raster or
for its interrupt handler reads an I/O register or what the handler wrote, and a crash going round a BRK through a
vector in RAM (I.C.U.P.S: `$ffff ISC $252f,X` / `$0002 BRK`) writes a byte each time but runs into a BRK: they settle
as before. Measured on 17 November 2026 against the version before on the same 703 programs: 15 waited for a count,
72.7 s more C64 time (1.1 %), and one result changed: RaytraceNightmare (No Bounds, 2023) counts on and its saved
layer reaches `$ffff` instead of `$c7df`. Sindri's speed per instruction is the same. Of the 57 tapes with Firebird's
loader 51 now load whole (48 before: both Thrust tapes and the Preservers' Seabase Delta), none fewer. When an intro waits before anything
was unpacked, keys are pressed in turn (space and fire first, then return, N, F1, Y, F7, 1) until it reacts to one;
then the list goes round again, from space when a new program started, else from the key it took. A trainer menu that
asks its questions one after another ("Unlimited lives (Y/N)") takes N with little: it puts the next question up. That
counts when the program wrote more than it does when left alone and the screen shows a line it had not shown at a
press, standing still: not the same complaint about a wrong key, the same "insert side 2" on the next line, or a scroll
text. Cybernoid 2's trainer (C64com, cracked by Ikari and trained by Powerplant) gets N for its nine questions and 1
for its two digit ones, and the game behind it is unpacked; before, each key was pressed once and the run stopped in the
menu. At most 24 keys are pressed, and one more for each question answered. On 1013 games and intros of the archive,
each unpacked up to three times (as Mimir's *Unpack* goes on from the saved program's start), 14 runs now unpack a
game that stayed behind its trainer menu, and one stops unpacking: a run whose earlier "program" started at `$0001`;
the C64 time grew by 2.6 %.

Compared with unp64, which stops at the first jump back to `$0800` or higher, this finds the end of depackers that never
go below `$0800`, goes through every layer of a program packed several times (unp64 does with `-c`), and needs no
packer-specific scanners. It also saves only the program's own bytes, where unp64 saves to the end of memory or to a
packer's end pointer.

## The disk drive

With a disk (a D64 or G64 image, given instead of the file or with `--disk`) a 1541 is on the serial bus:

- its own 6502 with 2 KB of RAM and the DOS ROM, taken from VICE's `DRIVES` folder like the C64's ROMs;
- VIA 1 on the serial bus: ATN, CLK and DATA as open-collector lines either side pulls low, the drive's automatic
  answer to ATN (DATA pulled low while ATN and the acknowledge bit differ), and the ATN interrupt;
- VIA 2 on the head: the stepper moving it half a track at a time (its phase tied to where the head is: phase 0 on
  track 1, 2 on track 2; the opposite phase moves it a whole track in, as VICE has it), the motor, the density (the bit
  rate of the speed zone), SYNC, and byte ready, which also sets the CPU's overflow flag as the DOS and fast loaders
  wait for it;
- the D64 as the 1541 formats it, GCR-encoded with its SYNC marks, headers and gaps, turning at 300 rpm. The error
  bytes of a D64 that has them become missing headers or data blocks, missing SYNC, bad checksums and wrong IDs;
- or a G64 (`src/g64.ts`): the tracks as a bit copier read them, half tracks and copy protection included. The head
  reads them bit by bit: a SYNC is ten 1 bits in a row, a byte every 8 bits after it, and on a track with no SYNC at
  all (a copy protection's key) the framing slips a bit every turn, as it moves on a real disk whose bits in a turn
  are rarely a multiple of 8. Electronic Arts' Pirate Slayer boots get through with it, into the games.

Weak bits are what neither image holds. A stretch of a track with no flux changes on it is read as noise by the 1541's
amplifier: other bits on every turn, and not the same number of them. A copy protection reads the place twice and
wants two answers; a copy has ordinary bits there and gives the same one twice. A D64 has no such stretch, and a G64
has what the bit copier happened to read (Thunder Blade's has the 58 bits as zeros, Out Run's as the noise of one
turn, Indiana Jones and the Last Crusade's has the stretch cut short). So Sindri puts the stretch back where it knows
that a protection looks for it (`src/weak.ts`; `driveDisk` makes the drive's disk of a D64 or a G64). The one
protection it knows is US Gold's, whose boot has the DOS run sector 5/5 with `B-E:2 0 5 5`: the sector with the
stretch is read from the check's own code on the disk (sector 5/5 starts with the stub that decodes it, and sector
3/0, EORed with `$0f`, has the job on the sector and the compare of two reads; the protection's older checks, a read
error or a byte on track 40, have no compare and give nothing). From 20 bits before the data block's end (its two
last bytes, which the DOS does not check) come 58 bits with no flux and then a gap of `1010...`, 44 bits at least, up
to the next sector's SYNC; what the image had there is replaced, so the track gets a few bits longer or shorter, and
every sector reads as before. A track with such a stretch is read bit by bit on a D64's disk too, and the head reads
random bits there, the same sequence in every run so that a run can be done again: the bit clock goes into the
stretch at any phase and loses the cell after a 1 half of the times, so what follows the stretch is framed
differently on every turn. The run's report says it of the disk: `weak bits after sector 32/1 (US Gold's protection
reads them twice; no image holds them)`. US Gold's check (two reads that must differ in one of four tries) gets
through with 32 of 32 noise seeds, 25 in the first try, 5 in the second and 2 in the third, and Out Run, Thunder
Blade, Indiana Jones and the Last Crusade and Italy 1990 load their game from the originals' images, D64 and G64
alike. A disk without the protection, or with one of its older checks, is left as it is.

The drive runs behind the C64 at its own 1 MHz. Whenever the C64 reads or writes the serial port it first catches up
to that cycle, running every instruction whose bus access comes before the C64's; its reads of the head, the timers
and the overflow flag see them as they are in the cycle of the access. What the C64 does to ATN, CLK and DATA reaches
the drive a cycle after its write, as in VICE (`maincpu_clk + 1`). Until November 2026 only CLK and DATA let go were a
cycle late and ATN was at once (a delay on ATN broke Krill's loader then; with the IRQ and timer timing above it no
longer does, Scramble Infinity's installer included);
Megaparts 2 (#1 of 1990), whose drive sends a byte's four bit pairs 16 to 40 cycles after the C64 lets ATN go, got
every tenth byte of its second part wrong. On 675 files (the first disk of the 364 demos and games of CSDB's top 200
lists, 311 one-file demos and intros), with the IRQ and timer timing above: 8 runs that crashed or stopped early now get
to their program (Barnsley Badger, Commando Arcade SE, Hit and Run Baseball, International Karate Ultimate, Ghosts'n
Goblins Arcade, Wavemode, Uncensored, a Padua intro), Comaland and Yogi's Big Clean Up get a layer further, none got
worse, and 26 are saved with the same range and start but other bytes (where the run stopped); the Pirate Slayer boots
are saved as before, byte for byte. So transfer protocols that count cycles work:
Bitfire, Krill's loader, Sparkle, Spindle, the Booze loader and plain KERNAL loads all get through. The file is put in
memory as `LOAD"*",8,1` would leave it (`$ba` is 8, and the drive has read the disk's ID), a byte at a time through
LOAD's pointer at `$ae/$af` (a file that loads over the pointer goes on where it now points); the program then loads
the rest itself. A program that waits while the drive's motor runs is loading, not settled, for up to 10 seconds, and
one that talks with the drive (drive code sent with M-W a byte at a time, the motor off) is not settled either.

Every run starts at the same moment: the C64 at the READY prompt after its start-up, and the drive started up a
while before, with the disk's ID just read and its motor still running, as after the LOAD. The first run in a process
starts both up once, each on its own, and every run, the first too, goes on from what that left; so a disk unpacks the
same way whichever run it is. Before, the first run's drive was on the bus through the C64's start-up and ran out of
step with later runs: Xcusemo got a layer further, Multiverse saved from `$0611` instead of `$06be`, I'm Back stopped
at 4.1 instead of 5.3 s. Now every run gives what later runs gave: on 144 demo disks from CSDB's top lists and 641
intros and demos without their disks, the layers, the stop and the saved program are the same as a later run's before,
and the same in the first run and the next. Against a first run before, 34 demos are saved differently, 28 of them in
1 to 81 bytes the program changes as it runs (sprite pointers, operands, a player's variables); two load on where the
first run stopped (Out of Contex, Continuum), and two stop in their framework where the first run reached the next
part (Abstracto, Xcusemo).

On the first disk of each of the 190 top-rated demos at CSDB, 151 get further than the boot file with the drive: the
loader loads the next part and starts it. Without the drive, 151 waited in the boot, 35 went back to READY when
their drive code got no answer and 4 crashed; with it 186 run until a part settles, 3 end at READY and 1 runs out of
time. A disk takes about 0.3 s.

A demo on more than one disk or side asks for the next one when it gets there ("PLEASE TURN DISK...", "INSERT
DISKSIDE 2 AND PRESS SPACE"). Given the release's other disks (`UnpackOptions.disks`, `--next FILE` once for each, in
order), Sindri turns the disk when the program waits, every key was tried, and the text screen asks for it (turn or
flip the disk, insert one, disk 2, side B): the disk in the drive slides out past the write protect sensor, the drive
stands empty half a second, and the next slides in, so the DOS sees a new disk; then the keys are tried again. Mathematica (#1 of 1995) waits for
side B after its first file and unpacks with it (SuperCrunch, the intro at `$b000`); Tower Power 100% (#1 of 1994)
gets to its program at `$902d`; Edge of Disgrace's disk 0 goes on to disk 1A, and a part that just runs a while with
no such text on the screen keeps its disk. When the screen asks for the disk the program started from by what it is
(the boot disk or side, disk 1, side A, the game disk) while another is in the drive, the first one goes back in (the
trace says `put disk 1 back in`; four times in a run at most): Questron II reads its character disk and then wants
the boot side again ("INSERT THE BOOT SIDE OF THE QUESTRON II DISK AND PRESS A KEY").

In such a demo the part that settles keeps what earlier parts left that it runs (see above): Fairlight's 1337 is saved
as `$0200-$ffff`, with the loader at `$0200` and the music at `$1000` that the first part loaded, where it was
`$7400-$ffff` before; Viva Las Vegas as `$0b01-$9473` with its music at `$0c00`. Of 103 demo disks from CSDB's top
lists, 42 are saved differently, all of them demos in several parts whose program runs its loader or music from an
earlier layer; none got smaller.

A framework that loads the parts and the music itself is saved with what it loaded and ran (see above). No Bounds'
framework at `$ff40` loads its music to `$0900` and plays it from the parts it calls; it is saved as `$0200-$fffb`
as before, but `$02ff-$2aff` and `$3fff-$a446` now hold memory as the run left it, where 2180 of the 2304 bytes at
`$0900-$11ff` (where the SID writes come from) were what was there before the music was loaded. Mimir now finds the
music at `$0900-$1fff`. Of 138 demo disks from CSDB's top lists, 18 are saved differently (4 end higher, 6 start
lower, 8 have the same range with other bytes; none got smaller, and no layer, stop or time changed); 741 intros and
demos without their disks are saved as before.

## The datasette

With a tape (a TAP image, given instead of the file or with `--tape`) a datasette is plugged in, PLAY held down
(`src/tape.ts`):

- its pulses reach CIA1's FLAG line (the ICR's bit 4, and an IRQ when the mask has it) while the motor runs, that is
  while the 6510's port drives bit 5 low; bit 4 of the port reads 0 (a button is down);
- the tape stands where the file ended (after the KERNAL file that holds the file's bytes, or at `tapeAt`), so the
  program's own tape loader reads on from there: Novaload, Cyberload, Martin Piper's TapeTool and the rest are not
  known by Sindri, they just run;
- LOAD from the tape (device 1) is done by Sindri, not by the KERNAL's routines, which would take minutes of C64 time:
  the next KERNAL file from where the tape stands whose name starts with the one asked for (any without a name), its
  header into the tape buffer at `$033c`, its data where it goes (a relocatable one with secondary address 0 at the
  start of BASIC), the tape wound to after it. The first file is loaded so as well, its header in the tape buffer,
  where many tape loaders keep their code;
- as the KERNAL does, the IRQ vector is kept at `$029f/$02a0` during the load and put back after it. A boot file that
  loads over `$029f/$02a0` starts through the next interrupt, which comes at once (the KERNAL ends the load in its tape
  IRQ and enables CIA1's timer A there, whose underflow is waiting), before BASIC goes on with vectors the file may
  have loaded over. The motor interlock `$c0` is set as the KERNAL sets it when it starts the motor, or the KERNAL's
  IRQ would turn the motor on as soon as PLAY is down. The pointers a tape LOAD leaves are set too: the start in
  `$c1/$c2`, the end in `$ae/$af` and `$ac/$ad` (Mastertronic's and Codemasters' boot files clear memory from (`$ac`)
  up to `$0800`, and stopped at once without them);
- the KERNAL calls STOP (`JSR $FFE1` at `$f8be`, through the vector at `$0328`) all the time while its interrupt stores
  a file's bytes, so a file that loads over that vector with an address in RAM is called there before the rest of it is
  in. Such a load stores a byte at a time and calls the vector after each one; when it returns (to `$f8c1`) the load
  goes on, and one that does not has started the program, as the KERNAL never ends that LOAD. Novaload's older boot
  files start so (Turbo Esprit, Airborne Ranger, Boulder Dash: `$02ed`, which jumps into the file once a byte further
  on has loaded), and went to READY or reset without it, their loader searching the tape with no name set up;
- the KERNAL stores a data block's bytes up to the end its header says and only reads the rest: a boot file whose
  block is a whole tape buffer of 192 bytes for the 12 or 52 its header says (the vectors at `$0300`, as Incentive's
  Zodiac and Epyx's Summer Games have it) loads only those, its other bytes (spaces, which would take the IRQ and STOP
  vectors to `$2020`) not;
- a program waiting while the tape plays is loading, not settled, until a while (5 s) after the tape's end, and the
  time limit grows to the rest of the tape and half a minute more. One that stopped the motor with more on the tape is
  not settled for 5 s after either: Cyberload fades the sound out for 2.5 s between loading Tusker and starting it,
  and Sindri took that for the program, saving the loader at `$fd03` (which loads the parts again from the tape) in
  place of the game at `$6440`. The report's `Tape:` line says where the tape stood
  and how far it played; pulses read count as loading for the parts a layer loaded and ran. The saved port is the
  program's: bit 4, which PLAY holds low, is left out;
- each layer says where the tape stood when it began (`LayerReport.tape`, the next pulse): a layer that began once the
  tape had passed a turbo file began after the loader had loaded that file. Mimir uses it to run a turbo loader's file
  that does not run from where it loads (a Wildload chain's block) from the tape's boot file, and to tell the layers
  that unpack it from the loader reading on.

A T64 (the C64S emulator's tape archive, given instead of the file or with `--tape`) holds a tape's files, not its
pulses: a 64-byte header (a signature line such as `C64S tape image file`, the version, the directory's room and the
entries it says are used, the tape's name), then 32 bytes a directory entry (the C64S type, the 1541 file type, the
start and end address, the offset of the file's bytes, the name). `t64Files` reads it as VICE does: every entry of type
1 is a file, whatever the header says is used, and a file is as long as its end says only when its bytes are there and
the end is not `$c3c6` (an old converter wrote that for every file), else up to the next file's bytes. In the datasette
a T64 sends no pulses (no edges on the FLAG line, and no waiting for them counts as loading), the tape stands before a
directory entry (`Datasette.t64`), and LOAD from the tape reads its files as above, each with a header as the KERNAL's
would be (type 3, start, end, the name) in the tape buffer; a name not found from where the tape stands is searched for
from the start again, as VICE does. The report's `Tape:` line says which file the tape stood before and stands before.
Read on the 63 090 T64s of a collection (67 249 files) in 28 s, with the same files and bytes as Mimir's own reader.

On the boot files of 98 commercial tapes (the first sides among the first 100 of a tape collection), 93 play the
tape for more than 5 s and get to the game's code (Novaload, Cyberload and other turbo loaders, none known to Sindri;
80 before the LOAD pointers were set, the 13 being budget tapes such as Mastertronic's, Codemasters' and
Zeppelin's), 81 end in a running program, 9 at READY, 5 in a reset and 2 on a JAM after loading, and one is a BASIC
game that reads its data with the KERNAL's own routines; 80 save a later layer than the boot file (67 before). A tape
takes 2.1 s (median, 10.0 s at most) for 163 s of C64 time on average. Without the IRQ vector at `$029f/$02a0` and
the motor interlock, only 14 of the first 25 got further than the boot file. Of the 103 tapes of the archive whose boot
file loads over the STOP vector with an address in RAM (93 of them Novaload's), 5 saved a later layer than the boot
file before (65 ended in a reset, 12 at READY, 8 on a JAM) and all 103 do now: 100 settle in a program, one stops on a
JAM after 272 s of tape (Barry McGuigan's Boxing) and two run to the time limit. Since Sindri waits for time (see
above), Boulder Dash gets past its picture to the game at `$599e` (its title screen in VICE) and Kennedy Approach past
its FOR loop: it loads its game from the tape (with no drive on the bus, as its BASIC checks) and settles in the game's
options menu, as VICE shows it without a drive. Of those 103 tapes those two and Pirates (its menu, 30 s later)
changed, of the 76 below none, and the C64 time grew by 2.3 %. Of 76 other tapes 74 run as before; the two others are among the 18 boot files whose
header says fewer bytes than their block holds, which now load those (Cricket Crazy, Zodiac, Quake Minus 1 get to their
games; Epyx's own Summer Games tape, which hangs in VICE as well, stops on a JAM).

## VICE snapshots

A VICE snapshot (`.vsf`, as x64sc writes it; recognised by its header, whatever its name) is not loaded and started:
Sindri goes on from the machine it holds, where it was taken (`vsfMachine()` in `src/vsf.ts`, the `resume` option).
It reads the RAM (all of it counts as loaded, a depacker in the zero page and the data it has yet to unpack too), the
colour RAM, the CPU's registers and port, the VIC-II's registers, raster line and cycle, compare line and interrupt
flags (and what the VIC was in beyond them: its border flip-flops, counters and line buffer, and the sprites' DMA, MC,
MCBASE and Y expansion flip-flops, so that sprites on when it was taken go on taking their cycles), and both CIAs (ports, timers, latches, control registers, interrupt mask and flags), from the modules `C64MEM`,
`MAINCPU`, `VIC-II` (1.3; `VIC-IISC` from 1.4) and `CIA1`/`CIA2` (2.x). The run then goes on as any other: layers, and
keys when the program waits before anything was unpacked. The file is the snapshot's RAM from `$0200`, and the report
says where the CPU was. It needs the ROMs.

A snapshot taken in a cracked game's intro or trainer menu still holds the game packed behind it. Of 125 snapshots
x64sc 3.10 took of 60 games from CSDB's top 200 while they ran (about 8 and 20 s after autostarting the first disk,
in warp), Sindri unpacked packed data in 73 (39 games), naming the packer in 44 (Exomizer, ByteBoozer); in 10 of 14
checked, the program was the one unpacking the original file twice gives (95-100% of the bytes). The 1541 is not taken
from the snapshot: one taken while a program loads from disk stays in the KERNAL's wait for the drive (60 of 270), and
trackmos that load their next part while a part runs go wrong (2 of 85 demo snapshots unpacked, 23 in a JAM).

## A cartridge in the expansion port

The C64 can have a cartridge in its expansion port (`src/cart.ts`, `C64.attachCart`). It is for programs that use
the machine: the unpacker and its CLI take no cartridge image. A cartridge is its ROM in 8 KB banks (ROML, which the
C64 can show at `$8000`-`$9fff`, and ROMH, at `$a000`-`$bfff` or in Ultimax mode at `$e000`-`$ffff`), the EXROM and
GAME lines that tell the PLA what to show, and its own logic at the expansion port's I/O (`$de00`-`$dfff`), which
chooses a bank or changes the lines. The memory map follows the lines and `$01` as the PLA has it: 8K (ROML while
LORAM and HIRAM are high), 16K (ROMH in BASIC's place while HIRAM is high) and Ultimax (ROMH with the reset vector at
`$e000`, nothing from `$1000` to `$7fff`: a read gives `$ff` and a write is lost). `C64.reset()` starts the machine
from its reset vector with the cartridge as it powers on, so the KERNAL's start-up finds a cartridge by `CBM80` at
`$8004`, and an Ultimax cartridge starts by its own vector.

| type | cartridge | what its I/O does |
|---|---|---|
| 0 | plain 8 KB, 16 KB or Ultimax | nothing: the lines stay as the image has them |
| 5 | Ocean | a write to `$de00` chooses the bank (bits 0-5); ROML and ROMH show the same bank |
| 7 | Fun Play | a write to `$de00` chooses the bank (bits 3-5 and bit 0: the image numbers its chips by this value), `$86` takes the cartridge away |
| 8 | Super Games | a write to `$df00` chooses a 16 KB bank (bits 0-1), bit 2 takes the cartridge away, bit 3 locks the register |
| 15 | C64 Games System (System 3) | a write to `$de00`+n chooses bank n, and so does a read of it |
| 17 | Dinamic | a read of `$de00`+n chooses bank n |
| 19 | Magic Desk | a write to `$de00` chooses the bank (bits 0-6), bit 7 takes the cartridge away |
| 32 | EasyFlash | `$de00` is the bank, `$de02` the mode (EXROM and GAME), 256 bytes of RAM at `$df00`; it starts in Ultimax mode |
| 1 | Action Replay (4.2 to 6, and the 7s) | a freezer: 4 banks that show as ROML and as ROMH, 8 KB of RAM; a write to `$de00`-`$deff`: bit 0 GAME low, bit 1 EXROM high, bit 2 takes the register away, bits 3-4 the bank, bit 5 the RAM at ROML, bit 6 ends the freeze; I/O 2 is the last page of the bank, or of the RAM |
| 9 | Atomic Power (Nordic Power) | an Action Replay, but RAM with EXROM high is 16K with the ROM at ROML and the RAM at `$a000` |
| 20 | Super Snapshot V5 | a freezer: 4 banks of 16 KB, 8 KB of RAM; `$de00`: bit 0 GAME high (and the freeze ends), bit 1 EXROM low (clear: the RAM at ROML), bits 2 and 4 the bank, bit 3 takes the register away; it starts in Ultimax mode |
| 3 | The Final Cartridge III | a freezer: 4 banks of 16 KB; `$dfff` alone: bits 0-1 the bank, bit 4 EXROM, bit 5 GAME, bit 6 the NMI line, bit 7 hides the register; the bank's pages at `$9e00` and `$9f00` in I/O 1 and 2 |
| 2 | KCS Power | a freezer: 16 KB, 128 bytes of RAM at `$df00`; an access of I/O 1 switches by bit 1 of its address: a read to 8K (set: none), a write to 16K (set: Ultimax) |
| 50 | Action Replay MK2 | a freezer: 2 banks, the last page at ROML the C64's RAM; 162 accesses of I/O 2 take it away, 65 of I/O 1 bring it back |
| 35 | Action Replay MK3 | a freezer: 2 banks; `$de00`: bit 0 the bank, bit 3 the cartridge in, bit 2 takes the register away |
| 30 | Action Replay MK4 | a freezer: 4 banks; `$de00`: bits 0 and 4 the bank, bit 1 GAME high, bit 3 EXROM low, bit 2 takes the register away |
| 13 | The Final Cartridge | a freezer: 16 KB; any access of I/O 1 takes it away, any of I/O 2 brings it back |
| 45 | Freeze Frame | a freezer: 8 KB as ROML and as ROMH; a read of `$de00` is 16K mode, of `$df00` no cartridge |
| 46 | Freeze Machine | a freezer: one or two halves of 16 KB, the other half after each reset; a read of I/O 1 is 16K mode, of I/O 2 no cartridge |
| 40 | Super Snapshot V4 | a freezer: 2 banks of 16 KB, 8 KB of RAM; `$df00` the mode and the bank, `$df01` the RAM in and out |
| 42 | Game Killer | a freezer: 8 KB at `$e000` over the C64's own memory; the second write to its I/O takes it away |
| 47 | Snapshot 64 | a freezer: 4 KB, not there until its button; a write to I/O 2 takes it away |
| 6 | Expert (its switch at ON) | a freezer: 8 KB of RAM, which the image fills, at `$8000` and `$e000` over the C64's own memory; an access of `$de00` takes it out or brings it in; any NMI brings it in |
| 36 | Retro Replay (no jumper set) | a freezer: an Action Replay with 8 banks (bit 7 the third bank bit) and 32 KB of RAM in banks; `$de01` has the bank bits and, once, bit 1 (the RAM's bank in the I/O), bit 2 (no freeze) and bit 6 (the page in I/O 1); its flash is read only |

A freezer has a freeze button: `C64.freeze()`. It pulls the NMI line low, and as the CPU takes that NMI, after the
instruction it is in, the cartridge goes into Ultimax mode: the NMI's vector is read from the cartridge's ROM, which
has the machine from there (its register back, bank 0 but for a Final Cartridge III, its RAM at ROML), and the
cartridge holds the NMI line low until its own software ends the freeze through its register. The button does nothing
(`freeze()` is false) with no freezer in the port, when the cartridge is frozen already, and when the NMI line is low
as it is: a program that locks the NMI out with CIA 2 leaves no edge for the CPU to see. The real Action Replay 5.1
and 7.5 and Super Snapshot V5 start with their menus here, and the button brings their freezers' menus. Most of the
older freezers let the NMI line go as soon as the CPU has taken the button's NMI: nothing of theirs ends a freeze,
the cartridge has the machine until its software switches it away. A Game Killer and an Expert are in Ultimax mode by
their lines only: the C64's own memory stays where it is under their 8 KB.

Each kind was measured against VICE 3.10 with a test cartridge that reads through a list of bank and mode changes and
ends with a checksum of what it read (in Mimir Studio's tests, which have a cartridge image writer and start VICE); the
freeze button too, pressed in VICE with its monitor's `cartfreeze`. Where a freezer's RAM takes a write is as
measured: an Action Replay's at ROML whenever it is in (the C64's RAM gets the byte too outside Ultimax mode), a Super
Snapshot's and a Retro Replay's in Ultimax mode only.
Other kinds (Capture, the Final Cartridge Plus, Simons' BASIC and the rest) are refused when the cartridge is made.

## Use

```
node src/cli.ts game.prg
```

```
game.prg: $0801-$2122 (6.3 KB), 2003 SYS2059
ROMs: C:\C64\vice\GTK3VICE-3.10-win64\C64
layer 0  $080b  start           mover
         ran $0101-$012c $080b-$081a $20c9-$2101 (61 instructions), read $1ff9-$2122 (239 bytes), wrote ...
         unknown depacker, fingerprint 7984a862
         called code it wrote: $0101 (jsr)
layer 1  $0143  jmp from $2101  decruncher
         ...
layer 4  $1000  jmp from $0040  program
stopped after 5.2 s of C64 time (137 ms): settled, waits at $1149
saved layer 4: $0800-$e1ff (54.5 KB), start with SYS 4096 = $1000
  -> game.1000.prg
```

A program that never jumps into code it wrote has one layer, itself, and nothing is saved. When the run ended where
programs end up, settled or back at READY, without a BRK that the KERNAL took on the way (with the ROMs a crash goes
on to READY), the last line is `not packed: it ran as it is and never jumped into code it wrote`: a one-block intro
that loops in its raster wait, say. Code it wrote and called as a subroutine, or bytes it changes in its own
instructions, make no new layer. A run that stopped on a limit, a load, a reset or a crash ends with
`nothing was unpacked`: the program may still have unpacked later. Both exit with 1. Of 1086 intros, demos and games
from a C64 archive (the first program of each release, with its disk), 120 are not packed (60 of them 256 bytes or
less), and unp64 unpacks none of them; before the BRK rule there were 7 more, and one of those, started at the wrong
address, unp64 unpacks.

| option | |
|---|---|
| `-o FILE` | save here (default: `<name>.<start address>.prg` next to the file) |
| `--file NAME` | the file on the D64, G64, TAP or T64 to unpack (default: its first program; `*` and `?` as the DOS takes them) |
| `--disk FILE` | put this D64 or G64 in the drive for a PRG given on its own |
| `--next FILE` | the disk to turn to when the program asks for it and waits (a demo's next side); once for each, in order |
| `--tape FILE` | put this TAP or T64 in the datasette for a PRG given on its own |
| `-e ADDR` | start with `SYS ADDR` instead of `RUN`, with the file in memory as it has it (nothing typed over it) |
| `--port VALUE` | with `-e`: `$01` as the program starts there, set right before the jump (a saved program's start hint, `$36` say: a game that starts under the BASIC ROM; with `$35` or `$34`, under the KERNAL too, Sindri makes SYS's jump itself) |
| `-l ADDR` | load the file at `ADDR` instead of its own load address |
| `--layer N` | save layer N instead of the newest (the report lists them) |
| `--all` | save every layer |
| `-i` | report only |
| `--clean` | clear the bytes in the saved range that are not part of the program |
| `--deep` | also press keys when a later layer waits (an intro after the decrunching) |
| `--no-keys` | never press keys |
| `--cycles N` | give up after N million cycles (default 400, about 7 minutes of C64 time) |
| `--roms DIR`, `--no-roms` | the C64 ROM files to use, or the built-in stand-ins |
| `--json` | the whole result as JSON |
| `--trace` | every layer change and key press as it happens |
| `--learn NAME` | add the depackers' fingerprints to the signature list as `NAME` |

`node src/cli.ts demo.d64` unpacks a disk's first PRG with the disk in the drive. `node src/cli.ts game.vsf` goes on from a VICE
snapshot. Addresses can be written `$080d`,
`0x080d` or `2061`. In this folder, `pnpm unpack game.prg` does the same, and
`pnpm --filter @mimir/sindri unpack game.prg` anywhere in the repository.

The disk is given on its own, and `--file` names a file on it. A path with spaces goes in quotes, or the shell gives
it in pieces:

```
sindri "C:\C64\Demos\001. The Lab\side1.d64" -o lab.prg
sindri "C:\C64\Demos\001. The Lab\side1.d64" --file "PART*" -o part.prg
```

When the arguments do not name one file, Sindri says what is wrong before anything runs: a path that came in pieces,
the disk given to `--file`, more files than one, or none.

### ROMs

The ROM files are not included. Sindri looks for a VICE installation (in `C:\C64`, Program Files and the usual
Linux and macOS places) and takes `kernal-*.bin`, `basic-*.bin` and `chargen-*.bin` from its `C64` folder, or from the
folder in `$C64_ROMS` or `--roms`, and the 1541's `dos1541-*.bin` from the same folder or VICE's `DRIVES` folder next
to it (without it a disk is not used). Without the C64 ROMs it runs with stand-ins: small replacements for the KERNAL routines packers
call (the interrupt entry, CHROUT, GETIN, clear screen, the jump table) and a BASIC that runs start lines made of `SYS`
and `POKE`. That is enough for nearly all packers, but not for BASIC programs or packers that use ROM code or data.

## Analysis: finding new packers

For every layer the report says what it did:

- **kind**: a *mover* copies (a stub moving packed data, a linker), a *decoder* rewrites data in place (a coder, an
  encryption), a *decruncher* writes more than it reads, a *jump* only passes control on, and the last layer is the
  *program*;
- the code it ran, the data it read and what it wrote;
- the code it wrote and called (subroutines, interrupt handlers);
- the text in and around its code (credits, packer names) and what it printed;
- a **fingerprint**: the opcodes of the instructions it ran, in address order, as they were when it ran them. Operands
  are left out, so the same depacker matches wherever it runs and whatever it unpacks, and one that is written over
  before the next layer starts (a depacker in the zero page that the program's own zero page replaces) keeps its
  fingerprint. `data/signatures.json` holds the known ones with their
  names, and a layer that matches one by 80% or more is named. An unknown depacker is listed with the short id of its
  fingerprint, so files packed with the same unknown packer show the same id; `--learn NAME` adds it to the list.

The list was built from about 6000 intros, demos and games: each file was unpacked, and the depacker layer at the
address unp64 names was given unp64's packer name. That gave 321 fingerprints of 135 packers (Exomizer, ECA
Compactor, PuCrunch, the CruelCrunch and Dali versions, ByteBoozer, 1001 CardCruncher, NSU Packer, ...). On 473 other
files Sindri names 429 packers exactly as unp64 does, 2 by the same family and none wrongly; it names nothing
where unp64 knows no name either.

Until November 2026 a fingerprint was read from memory when the next layer started. The depackers of four packers run
in the zero page and were written over by then (Dali's fast decruncher, 1001 CardCruncher New Packer, NuCrunch and Datel
UltraCompander), so their 35 entries held the C64's zero page rather than their code. They were learned again, as 8
entries, from the 418 files of the archive's intros and demos that unp64 names with Dali, 1001 CardCruncher New
Packer, NuCrunch or UltraCompander. Sindri now gives 403 of them unp64's name, where it did 215 before (it often took
Dali 0.3.1 for 0.3.2 and the reverse); a Dali 0.3.5 file gets the name of 0.3.3, whose decruncher it nearly has. On a
sample of 1978 files of the archive (intros, demos and games) the change kept every layer and every name, and named
35 more layers.

The Action Replay's freezer backups are named *Datel Action Replay backup* (unp64 calls them Action Replay v3.x and
v4.x). *DISK SAVE - TURBO* and *STANDARD* both write one PRG at `$0801` with two layers: the depacker at `$080d` moves
the packed data to the top of memory, restores the VIC, SID and CIAs and turns the cartridge off; the one at `$008e`
unpacks the memory, restores the zero page over itself and starts the frozen program. AR 5.1 and 7.5 write the same
depacker, AR 7.2 a slightly different one, and other versions others again: 17 entries name both layers of 2640 of the
2700 backups in the archive. In 31 of the rest the run ends inside the second layer, and in 23 the BASIC line was
changed so that `RUN` starts nothing (`-e 2061` starts them).

The Freeze Machine's backups (Evesham's freezer cartridge) begin with the same instructions and are named *Evesham
Freeze Machine backup*. The depacker at `$080d` moves the packed data up, puts the zero page, the stack and the colours
back from the file and restores the SID, CIAs and VIC; the one at `$007e` unpacks the memory, puts the zero page back
from the stack page and returns into the frozen program. A *Split Freeze* is two files: the first holds the top of
memory and a loader that loads the second, a whole backup, over itself, so it is unpacked only with its disk. 13
entries were learned from the archive's 133 backups (124 that unp64 calls Freeze Machine, 9 Split Freeze), run with
and without their disk. With the disk both layers of 99 of the 124 are named. In 24 the run ends inside the second
layer, which as the last one (the program) gets no name: 22 of them are BASIC programs, which go on in the BASIC ROM,
so no new layer starts. One has a changed BASIC line, and `-e 2061` names both. Of the Split Freezes, 6 get both names
with the disk (3 of them only with `-e 2061`: their BASIC line was cleared), and in 3 the run ends inside the
second layer. Without the disk 98 of the 124 get both names and no Split Freeze gets one: they stop at the load. No
layer of the 2700 Action Replay backups is named after the Freeze Machine, nor the reverse, and on the sample of 1978
files every layer and name stayed. A backup on a Kick Off disk that unp64 does not name has the same depacker; its
first layer is named (82% alike), its second not (78%). That gives 324 fingerprints of 137 packers.

The Super Snapshot's backups (LMS Technologies' freezer cartridge, SNAPSHOT in its menu) are named *LMS Super Snapshot
backup* (unp64 calls them Super Snapshot). They are one PRG at `$0801` with two layers: the depacker at `$080d` turns
off both CIAs' interrupts, moves the packed data to the top of memory, puts the zero page, the stack page and the
colours back and restores the SID, the VIC and the CIAs; the one at `$008e`, the Action Replay's depacker with another
end, unpacks the memory and starts the frozen program. 3 entries were learned from the 250 backups in the archive (249
that unp64 names and a game saved as "snap") and 3 saved with a Super Snapshot V5 in VICE: the first layer ran the same
in all of them, the second in two ways. Both layers of 252 of the 253 are named, and of the last one with `-e 2061`
(its BASIC line is gone). None of them is named after the Action Replay, nor the reverse.

A backup saved as two files (the Super Snapshot's BREAK INTO 2 FILES, the Action Replay 4's split freeze; unp64 calls
the first file an Action Replay v4.x Split Freeze) starts with a loader that copies the top of memory it holds to
`$d000` and loads its second file over itself: "1" and the name it was itself loaded by, which it takes from where
BASIC's LOAD left it. A file from a disk is now loaded as `LOAD"name",8,1` leaves things (since 2026-11-28 the line is
typed, and BASIC copies the name): its name, from the disk's directory, is below `$a000` with `$b7`, `$bb` and `$bc`
set to it (the saved program gets back what was there before,
unless the program loaded a file by the name or wrote those bytes itself). With their disks, 104 of the archive's 106
Action Replay split freezes and 29 of its 31 Super Snapshot ones are unpacked with both layers named (5 entries for
the first layer, where the loader and the backup's depacker ran as one). Of the other four, two have a BASIC line that
starts nothing, one's first layer runs on into code of the frozen program, and one goes on in the KERNAL. Before, the
loader got no name (Sindri stopped at the load in the ones tried). On 100 demo disks from CSDB's Top 200 the change
kept every layer and start; 92 saved the same bytes, and in 8 the saved program has the name below `$a000`, where the
program itself moved memory out and back again, as it would on a C64. That gives 332 fingerprints of 138 packers.

Brokkr's self-extracting files are named too, by their format: `Brokkr / Exomizer format`, `Brokkr / own format` and
`Brokkr / fast format`, each with its start (`stage 1`) and its resident decruncher (`depacker`). Brokkr packed 151
programs in each format that had room for them, with and without the border flash, and Sindri unpacked all 737 files
to the program they were made from, with its start and its `$01`; the code that ran gave 23 fingerprints, each at least
85% like every run of its kind. The nearest of them is 15% like any other packer's, so no name given before changes.
That gives 355 fingerprints of 141 packers.

## Compared with unp64

On 550 intros and demos from a C64 archive, with VICE's ROMs:

| | files |
|---|---|
| the same start address and the same bytes as unp64 | 488 |
| a different start address: a layer deeper, after a second packer, a mover or a decoder (unp64 with `-c` agrees on 11 of them) | 17 |
| nothing to unpack for either (programs that are not packed) | 42 |
| unpacked by unp64 only (an intro that waits for keys it does not read, a reset) | 2 |
| unpacked by this only | 1 |

The saved range differs in 30 of the 488: usually by a few bytes the depacker wrote just below `$0800`, which unp64
always cuts off; once it is shorter, where unp64 saves leftover packed data up to the packer's end pointer. With the
stand-ins instead of the ROMs, 487 files give the same result. A file takes about 80 ms.

Saving what earlier layers left that the program runs (November 2026) changed 2 of 617 intros and demos run without
their disks, and no layer, stop or time: one intro now has the same bytes as unp64 (`$0801-$3fff`; it was cut at
`$22fe`), and in one, where this goes a layer deeper than unp64 as before, the program's code at `$8000-$eaff` is now
saved with it.

`--json` gives all of it (with the full fingerprints) for scripts.

## API

```ts
import { C64, Cart, notPacked, unpack } from './src/index.ts';
import { findRoms } from './src/node.ts';

const result = unpack(prg, { roms: findRoms() });
unpack(prg, { roms: findRoms(), disk: d64 });  // with the disk it came from in a 1541
if (result.saved) save(result.saved.prg);   // load address first; result.saved.entry is the start
result.layers;                              // the report per layer
result.save(2);                             // another layer's PRG
notPacked(result);                          // one layer that ended settled or at READY, without a BRK (result.brk)
result.fileUse[a] & FILE_RAN;               // what the run did with the loaded byte at a

// the machine itself, with a cartridge in its port (hw: the .crt file's hardware type; 0: the line is pulled low)
const c64 = new C64(findRoms());
c64.attachCart(new Cart({ hw: 19, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom }] }));
c64.reset();                                // the KERNAL's start-up finds the cartridge
c64.freeze();                               // a freezer's button: true when the CPU will take its NMI
```

`fileUse` tells, for every address, what the run did with the loaded file's byte there while it still held what was
loaded: `FILE_RAN` (executed as an opcode), `FILE_ARG` (as an operand), `FILE_READ` (read as data), and `FILE_WRITTEN`
once it was written (nothing after that is of the loaded byte). A disassembler can check itself against it: what ran is
code, what was only read is most likely data. A run covers the paths it took, so an untouched byte proves nothing.

`src/index.ts` has no file-system access; `src/node.ts` finds and reads the ROM files, and `src/d64.ts` lists a D64's
directory and reads its files. `driveDisk(image)` gives the drive's disk of a D64 or a G64 with the weak bits put back
(see The disk drive) and a line for the report when it did; `usGoldWeakSector`, `weakAfter` and `restoreWeakBits` are
its steps.

## Tests

```
pnpm test
```

The tests build packed programs with a small 6502 assembler (an RLE cruncher whose decruncher runs at `$0100`, stays in
high memory, is called with `JSR` or ends in BASIC's `RUN`, an XOR coder in front of it, an intro that waits for space,
an autostart over the BASIC vectors, a depacker in the zero page that wipes its own code before it starts the program)
and run them with the stand-ins and, when VICE's ROMs are found, with the real ROMs. With the ROMs, small BASIC
programs with an extension go on with themselves and RUN themselves again without new layers, packed or not, and one
that RUNs another program starts a layer. When Exomizer is installed, an Exomizer 3 self-extracting file is unpacked
too. The signature list is checked as well: no entry may hold the BRKs and
JAMs of code that was written over, no Action Replay, Freeze Machine or Super Snapshot entry may name other code, nor
the reverse, and both layers of each backup get their names, as they ran in backups whose fingerprints are close to an
entry but not the same. The drive tests check the GCR tracks sector by sector, have the DOS read sectors all over a
disk, have a split freeze load its second file by the name it was loaded by, and,
with VICE's ROMs, follow a boot file that loads the next file through the KERNAL and one that sends drive code of its
own with `M-W`, starts it with `M-E` and receives a sector over the serial bus bit by bit; a framework that loads its
music and plays it is saved with the music as the run left it, and a part that only makes code of its own after the
load is saved as it started. A boot file that reads the drive's clock with `M-R` and runs it as code gets the same
layers, stop and saved program in the first run in a process, which starts the C64 and the drive up, and in the next.
The weak-bit tests read the sector from a check built as US Gold's (and none from a disk without it or with an older
check), put the stretch on a D64's and a G64's track, and, with the 1541's ROM, have drive code read the place after
the sector as the check does: the same bytes on every pass where the disk has its ordinary gap, other bytes on other
passes over the stretch, the track's sectors as before, and the line in the run's report.
The datasette tests build a tape (a KERNAL boot file with a loader in its header, then a program as turbo data) and run
its boot file with the stand-ins and the ROMs, started through `$0302` and through the IRQ vector at `$029f`: its loader
reads the program from the tape and starts it, with the pointers a tape LOAD leaves, and starts it after a pause of
3.3 s with the motor off too; started through the STOP vector the boot file loads over, once a byte after it has
loaded (with the ROMs); and from a 192-byte block of which the header says 12 bytes. Programs that look at the RAM under the KERNAL go on as on a C64, and a program saved
with a gap nothing wrote has `$00` there and the `$ff` it wrote where the RAM powered on with `$ff`. A T64's tests read a directory
with an end of `$c3c6`, one past its bytes, 0 entries said used and a slot of text, and run a boot file that loads
`PART2` with LOAD from the tape, once after it and once before it on the T64, with the stand-ins and the ROMs.
The cartridge tests check the memory map of an 8 KB, a 16 KB and an Ultimax cartridge by the lines and `$01`, and what
each kind of cartridge does with its banks and lines when its I/O is read or written, as measured in VICE; for the
sixteen freezers also where their RAM shows and is written, and the freeze button: the NMI taken from the cartridge's ROM
in Ultimax mode after the running instruction, the line held until the cartridge's register ends the freeze.

## Limits

- Without a disk, a program that loads more files (a linker with a loader, a multi-part demo) stops at the load; the
  layer it reached is saved. With one it goes on through the parts until a part settles.
- Memory is saved as it was when the newest layer started, but with a disk what the layer loaded and ran after it
  started is saved as the run left it: the saved program holds two moments. A loader's pointer may lead into what
  was there at the start, and a part loaded over the program it started with is not saved (those bytes keep their
  start). What the layer loaded but ran no code in or near (data far from code) is left out.
- A program on several disks waits when it asks for the next one (its drive code reads track 18 again and again to see
  the disk change): only one disk is in the drive.
- Copy protections that check what a D64 cannot hold (custom formats, half tracks, timing on the disk) need the
  disk's G64; a G64 holds whole bytes a track, so bit counts per turn are not there. No image holds weak bits: they
  are put back for the one protection Sindri knows (US Gold's), so another protection that reads a place twice and
  wants two answers does not get through. The VIC takes the
  bus in its badlines' and sprite fetches' cycles, but draws nothing: a program that reads what is on the screen (a
  sprite collision, unless the host draws the picture and answers through `onVicRead`) or relies on the VIC's own odd states (sprite crunching, the DMA delay shifting the
  screen) may not get through; CIA timers are read in the instruction's last cycle (fetched as an opcode or operand, or
  as an indirect jump's pointer, in their own) and never read 0; of the 6510's dummy accesses only a one-byte
  instruction's read of the byte after it is made, and only in I/O. What the drive writes stays in memory; the image is
  not changed.
- A run stops at 500 layers (`budget`, *500 layers: it keeps jumping into code it wrote*): programs have a few dozen at
  most, but a loader that starts itself over and over makes two each time, each slower than the last. Ping Pong
  (Konami, tape) did while Sindri's LOAD from the tape printed none of the KERNAL's messages: READY. landed on row 8
  of the screen, not on row 14 as in VICE, over the boot file's bytes there, which its loader copies to `$7000` and
  runs.
- Of a cartridge, an EasyFlash's and a Retro Replay's flash is read only (a write to it does nothing), a Retro
  Replay has no clock port, and the VIC does not see a cartridge's ROM in Ultimax mode. A read of an Action Replay's
  register, which on the hardware puts what is on the bus into it, changes nothing. An Expert's switch is at ON (PRG
  and OFF are not there), and VICE never lets the NMI line go after a freeze of an Action Replay MK3 or MK4, where
  here the write that ends the freeze does. Capture and the Final Cartridge Plus are not there.
- An intro that waits for something other than the keys it tries stays where it is; `-e` can start the program behind
  it. A trainer menu that shows an answer only in colour, or with fewer than eight characters in a row (a marker that
  moves, a YES), is taken as one that does not react: each key is pressed once there.

## License

GPL-3.0-only, as Mimir Studio.
