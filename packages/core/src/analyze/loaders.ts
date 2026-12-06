/* 5.15 Loaders (spec 8.11c): the fast, IRQ and tape loaders in the program.
 *
 * Spindle, Krill's loader, Bitfire, Sparkle and the Covert Bitops loader are known by their own receive loops, install
 * commands and texts; the byte patterns come from their sources (Spindle 3.1 stage1.s, Krill's loader v194
 * hal-c64-c128.inc and install.s, Bitfire resident.asm, Sparkle sl.asm, the Covert Bitops loader's loader.s of versions
 * 2.05 to 2.29 and 3.x, checked against the test programs its releases come with); version 146 of Krill's loader by the
 * version text its installer keeps (GoatLight's boot); BoozeLoader's
 * (HCL) come from Booze Design's demos, 2008 to 2025, as its source is not public; Pirate Slayer's (Electronic Arts) from
 * the drive code and loaders its boots upload and run (Sindri with the G64s of four EA disks); TurboDisk's (COMPUTE!),
 * Mindscape's, SSI's and Kwik-Load's (Datamost) from the loader files on the games' disks, 133 disks of the archive
 * and the cracks of Mindscape's games. The Action
 * Replay's loaders (Datel) come from its ROMs (5.1, 7.2 and 7.5 keep the same code in other places; 7.2's turbo tape differs), the backups and loader files
 * they saved in VICE, and the MK4's loader file; Novaload is in the 7.2, whose Nova transfer reads such tapes with
 * Novaload's own code. TapeTool's loaders (Martin Piper) come from its sources (TapeLoaderCIACommon.a, TapeLoaderCIAIRQ.a,
 * the TinyHeader loaders TapeLoaderCIASmall/Novaish/MartyLoad.a). The Super Snapshot's (LMS) come from the V5's ROM and what it ran and saved in VICE: its turbo
 * reads Warp*25 files with the Action Replay's code, and its split backups start with the Action Replay's loader. Any other
 * loader is known by what every disk loader has (Spindle 2.3 and an older Bitfire were read from their releases' binaries): code for the 1541 (it reads and writes the drive's VIA registers at
 * $1800 and $1c00, and waits for GCR bytes with bvc *), drive commands that upload and start it (M-W, M-E, M-R) and a
 * receive loop that reads the serial bus at $dd00 again and again. A tape turbo loader reads CIA1's FLAG line and times
 * the pulses with a CIA timer; the KERNAL's own LOAD is a call to $ffd5. */
import type { Addr, Block, LoaderFinding, LoaderId, LoaderPart, RelocCopy } from '../types';
import type { Ctx } from './context';
import { $4 } from '../util/hex';
import { decode } from '../cpu/decode';
import { copiedCode } from './copies';
import { parseVsf } from '../c64/vsf';

type Pattern = (Set<number> | null)[];
/** hex bytes, `..` for any byte, `a|b` for either */
const pat = (s: string): Pattern => s.trim().split(/\s+/).map(t => (t === '..' ? null : new Set(t.split('|').map(x => parseInt(x, 16)))));

interface Sign {
  pat: Pattern; role: LoaderPart['role']; what: string;
  /** the match starts the resident page: the part is that page */
  page?: boolean;
  /** a resident part at a fixed place: the part is all of it when the match is inside */
  fixed?: [Addr, Addr];
  /** code kept to be copied elsewhere (to the drive, the stack page): the part is these bytes from the match, unless it
   *  is traced code here */
  span?: [number, number];
  /** other loaders have it too: it counts only with the loader's own code */
  weak?: boolean;
  /** a weak part that keeps its text when the loader's own code is found inside it (drive code that other loaders have
   *  builds of, whose text says where it runs) */
  keep?: boolean;
  /** the part is not one with the part of the same kind that ends where it starts (a second piece of drive code, for
   *  another address, kept right after the first) */
  apart?: boolean;
}
interface Known {
  id: LoaderId; name: string; how: string; signs: Sign[];
  /** a name it writes somewhere */
  text?: string;
  /** loaders of one make (the Action Replay's): what every disk loader has goes to the main one of them */
  group?: string; main?: boolean;
  /** another make's loader whose code this one has too (the Super Snapshot reads Warp*25 files with the Action
   *  Replay's code): found with this one's own code, its parts are this one's */
  claims?: LoaderId[];
  /** it loads through the KERNAL: drive code and drive commands are not its */
  kernal?: boolean;
  /** a copy protection that loads nothing itself: a fast loader's code beside it is a loader of its own */
  protection?: boolean;
}

/** how the drive code of Ocean's disk loader starts, in both its versions: the job that reads a sector (lda #$03 / sta $31 /
 *  jsr $f50a, then the GCR bytes into $0300 and $01ba, and jsr $f8e0) */
const OCEAN_DRIVE = 'A9 03 85 31 20 0A F5 50 FE B8 AD 01 1C 99 00 03 C8 D0 F4 A0 BA 50 FE B8 AD 01 1C 99 00 01 C8 D0 F4 20 E0 F8';

/** the stack-page loader's bootstrap as the drive has it from $0180: the routine that takes a byte from the C64, a bit
 *  on DATA at each edge of CLK ($29 bytes), and the start of the code M-E runs at $01a9, up to the store of a byte of
 *  the main code (its page is the next byte) */
const STACK_GET = 'A0 04 A9 04 2C 00 18 30 1D F0 F9 AD 00 18 4A 66 14 A9 04 2C 00 18 30 0E D0 F9 AD 00 18 4A 66 14 88 D0 DF A5 14 60 68 68 60';
const STACK_BOOT = STACK_GET + ' 78 A9 08 8D 00 18 A9 01 2C 00 18 F0 FB 8D 00 18 A2 00 20 80 01 9D 00';
/** how the stack-page loader's main drive code starts in the builds for $0400: the LED, the head's timer, the seek and
 *  the read of a sector as jobs with ten tries, up to the SEI before the build's own answer */
const STACK_MAIN = 'A9 08 8D 00 18 AD 00 1C 09 08 8D 00 1C A9 01 85 1C A9 08 8D 00 18 AD 07 1C A0 01 8C 05 1C 8D 07 1C A0 0A 84 8B 58 A9 B0 85 00 A5 00 30 FC 58 A9 80 85 00 A5 00 30 FC C9 01 F0 18 C6 8B 30 E4 D0 04 A9 C0 85 00 A5 16 85 12 A5 17 85 13 A5 00 30 FC 10 DB 78';

const KNOWN: Known[] = [
  {
    id: 'spindle', name: 'Spindle (lft)', how: '2-bit + ATN, synchronous; one resident page that the program calls with jsr, the VIC bank set through $dd02',
    signs: [
      { pat: pat('A9 18 80 01 C9 38 F0 .. 8D 00 DD 2C 00 DD 30 .. 50'), role: 'resident', what: 'resident page (jsr here to load the next part)', page: true },
      { pat: pat('4D 00 DD 8F 00 DD 4A 4A C8 8C'), role: 'resident', what: 'receive loop (eor $dd00 / sax $dd00)' },
      // Spindle 2: two resident pages at $0c00-$0dff, loading with jsr $0c90, bytes decoded through a table
      { pat: pat('AE 00 DD 8C 00 DD 5D'), role: 'resident', what: 'Spindle 2 receive loop (ldx $dd00 / sty $dd00 / eor table,x)', fixed: [0x0c00, 0x0e00] },
    ],
  },
  {
    id: 'krill', name: "Krill's loader (Krill/Plush)", how: '2-bit + ATN, the serial bus driven through $dd02 ($37 and $3f)',
    signs: [
      { pat: pat('1D C9 DC 8E 02 DD 6A 6A A2 3F 87|8F'), role: 'resident', what: 'receive loop (ora $dcc9,x / stx $dd02)' },
      { pat: pat('6D|7D 00|C9 DD|DC 8E 02 DD C8 F0 .. 4A 4A A2 3F'), role: 'resident', what: 'receive loop (adc $dd00 / stx $dd02 / iny)' },
      // version 146 and older (2010-2016): pollblock waiting for the drive's next block, the same in every build met
      // (Triad's Continuum and Revolved, GoatLight, Trick and Treat, Demolicious, Eclectic), whose receive loops differ
      // by their configuration
      { pat: pat('A2 03 8E 02 DD C9 FE F0 .. 18 69 .. 38 60 A9 .. A2 33|37 2C 00 DD 50 FB 30 .. 8E 02 DD'), role: 'resident', what: 'version 146 and older: waiting for a block (ldx #$03 / stx $dd02 / bit $dd00 / bvc / stx $dd02)' },
      // "Krill's Loader, version 146, configuration …" in PETSCII upper and lower case (GoatLight, 2015)
      { pat: pat('CB 52 49 4C 4C 27 53 20 CC 4F 41 44 45 52 2C 20 56 45 52 53 49 4F 4E 20'), role: 'install', what: "its installer's version text: \"Krill's Loader, version …, configuration …\"" },
    ],
    text: 'KRILL.',
  },
  {
    id: 'bitfire', name: 'Bitfire (Bitbreaker/Oxyron)', how: '2-bit + ATN, the serial bus driven through $dd02 ($3f)',
    signs: [
      { pat: pat('6D 00 DD 8E 02 DD 4A 4A 88 C0 01 A2 3F'), role: 'resident', what: 'receive loop (adc $dd00 / stx $dd02 / dey)' },
      { pat: pat('0D 00 DD 8E 02 DD 6A 6A A2 3F 8F'), role: 'resident', what: 'receive loop (ora $dd00 / stx $dd02)' },
      // an older Bitfire: lda $dcc9,y / sty $dd02 (Krill's loader indexes with x)
      { pat: pat('A0 37 B9 C9 DC 8C 02 DD 4A 4A'), role: 'resident', what: 'receive loop (lda $dcc9,y / sty $dd02)' },
    ],
  },
  {
    id: 'sparkle', name: 'Sparkle (Sparta/OMG)', how: '2-bit + ATN; the resident part lives at $0160-$02ff (the oldest at $0180); a part loads the next bundle of files with jsr ($01f9 in Memento Mori, $01fc in Median, $0200 in All Hallows Eve, $021c in Colors), or sends the drive the number of the bundle to load first (lda #number / jsr $0160); most have a call that sends it and loads the bundle too ($0182 in All Hallows Eve, $0184 in Median, $019c in the newest ones, which start with an interrupt handler at $0160)',
    signs: [
      // dex or inx, ldy #$c0 or #$00, ora #$00 or #$01: the versions differ there (Memento Mori's: inx, #$00)
      { pat: pat('AD 00 DD 8C 00 DD 4A 4A CA|E8 EA A0 C0|00 0D 00 DD 8C 00 DD 4A 4A'), role: 'resident', what: 'receive loop (lda $dd00 / sty $dd00)' },
      { pat: pat('2D 00 DD 8D 00 DD 09 00|01 9D .. .. 50'), role: 'resident', what: 'receive loop (and $dd00 / sta buffer,x)' },
      // the block unpacker at $0200, which a part saved from $0200 keeps without the receive loop at $0160: Memento
      // Mori's (and the old one's) items, and All Hallows Eve's (Sparkle 3's too)
      { pat: pat('BD 00 03 F0 .. C9 F8 B0 .. 4A 4B FE A8 49 FF 65'), role: 'resident', what: 'block unpacker (an item byte from the block at $0300: 0 ends the block, $f8 0 the bundle, $fc gives a new address)' },
      { pat: pat('BD 00 03 10 .. 8C .. 02 4B 7C 4A C9 02'), role: 'resident', what: 'block unpacker (an item byte from the block at $0300: 0 ends the block, from $80 a near copy, $84 0 the bundle, $80 a new address)' },
    ],
    text: 'SPARKLE',
  },
  {
    // HCL's loader for Booze Design (2008 on, also Hitmen, Genesis Project): read from the demos' own code, as the
    // source is not public; the drive code is never in the C64's memory (the drive reads it from track 18)
    id: 'boozeloader', name: 'BoozeLoader (HCL/Booze Design)',
    how: '2-bit + ATN, the C64 writing ATN to $dd00 as the clock (the VIC bank set through $dd02); a file is asked for by its number (or its track and sector) and unpacked with ByteBoozer while it loads; the drive reads its own code from 18/18, 18/15 and 18/12',
    signs: [
      { pat: pat('88 A2 08 AD 00 DD 8E 00 DD 4A 4A C8 EA A2 00 4D 00 DD 8E 00 DD 4A 4A'), role: 'resident', what: 'receive loop (lda $dd00 / stx $dd00 … eor $dd00 / stx $dd00: ATN clocks each bit pair)' },
      { pat: pat('A9 C0 2D 00 DD 8D 00 DD 09 00 99'), role: 'resident', what: 'receive loop, its fourth read (and $dd00 / sta $dd00 / ora / sta buffer,y)' },
      { pat: pat('A0 00 90 02 A0 10 A9 08 8D 00 DD 2C 00 DD 10 FB 8C 00 DD 60'), role: 'resident', what: 'sends a bit of the file number (CLK, ATN as the strobe)' },
      // the packers' tables are in other decrunchers too: they count with the loader's own code
      { pat: pat('DF FB 00 80 EF FD 80 F0'), role: 'resident', what: 'ByteBoozer 2 offset table: the files are unpacked while they load', weak: true },
      { pat: pat('04 02 02 02 05 02 02 03'), role: 'resident', what: 'ByteBoozer 1 offset table: the files are unpacked while they load', weak: true },
      { pat: pat('4D 2D 45 0B 02 12 12 12 0F 12 0C A2 05 BD 05 02 95 06'), role: 'command', what: 'drive command M-E $020b: its own bytes have the DOS read the drive code from 18/18, 18/15 and 18/12 and start it' },
    ],
  },
  {
    // Electronic Arts' copy protection and loader (1986-1989): read from the boots of Arctic Fox, Chuck Yeager's
    // Advanced Flight Trainer, Demon Stalkers and Ferrari Formula One run from their G64s (spec 13.5h)
    id: 'pirateslayer', name: 'Pirate Slayer (Electronic Arts)',
    how: "EA's copy protection and loader: the drive looks for a key on a track with no SYNC (track 2 in version 2: D7 … D7, EB, CC AD 512 times, then 55 AE 9B 55 AD 55 CB AE 6B AB AD AF), as its own code or as a DOS job; the C64 receives with the classic 2-bit loop (lda $dd00 / lsr / lsr / eor $dd00 …), each byte started by letting DATA go on a line that is not just before a badline. A call has the command in A, the track in Y and the sector in X: $1x takes the file the drive sends anyway (the first, once the key is found), $80 reads a sector into the buffer that A = 0 sets (X low, Y high), $90 writes one, $F0 resets the drive, and anything else loads the sector chain there, the load address first; bit 0 starts the file at its load address, bit 1 flashes $d021 a block at a time. EA's own boot has its files stored XOR $EA, which the transfer undoes",
    signs: [
      { pat: pat('50 FE B8 AD 01 1C C9 D7 D0 .. 50 FE B8 AD 01 1C C9 D7 F0 .. C9 EB D0'), role: 'drivecode', what: 'code for the 1541: it looks for the key on the track with no SYNC (D7 … D7, EB, CC AD 512 times, then 12 bytes)', span: [0, 0x48] },
      { pat: pat('55 AE 9B 55 AD 55 CB AE 6B AB AD AF'), role: 'drivecode', what: "the key's last 12 bytes, which the drive code compares" },
      // (the send is other publishers' too: Interplay's sector loader, Terrorpods, Security Alert, Double Dragon)
      { pat: pat('A9 01 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte, waiting for the C64 to let DATA go, then two bits at a time on DATA and CLK', weak: true },
      { pat: pat('38 A6 02 AD 12 D0 E9 .. 90 04 29 07 F0 F5 8E 00 DD'), role: 'resident', what: 'receives a byte: waits for a line that is not just before a badline, lets DATA go and reads the serial bus four times' },
      // the stack-page boots (Chuck Yeager's Advanced Flight Trainer, Demon Stalkers) and their games
      { pat: pat('AD 00 DD 29 07 09 08 8D 00 DD AD 00 DD 30 .. 88 F0 .. 2C 00 DD 70 F8 88 F0 .. 2C 00 DD 50 F8'), role: 'resident', what: 'starts a transfer: pulls ATN and gives the drive a while to answer on DATA and then CLK' },
    ],
    text: 'PIRATESLAYER',
  },
  {
    // Interplay's sector loader, on the disks Interplay wrote for Activision (Borrowed Time, 1985: file 1.0; Tass Times
    // in Tonetown: 1.1), for Electronic Arts (Bard's Tale III, Wasteland: file 2.0) and under its own name (Neuromancer,
    // Battle Chess, Dragon Wars, whose C64 part is not in a file as it is). The directory
    // has only the boot and the loader; the drive's part is in sectors of track 18 that no file owns (18/13-18/17 in
    // 2.0), so a file has only the C64's part. The drive's send is the one Pirate Slayer has too, and the stub that
    // B-E starts is on Epyx's and other publishers' disks: both weak
    id: 'interplay', name: "Interplay's sector loader (Bard's Tale III, Wasteland, Neuromancer, Battle Chess)",
    how: "a sector loader for a disk whose directory has only the boot and the loader itself, a file named by its version: 1.0 on Borrowed Time (1985), 1.1 on Tass Times in Tonetown, 2.0 on Bard's Tale III, Wasteland and Battle Chess (Neuromancer has it in a file named A). The boot (1 block, over BASIC's vectors) loads the loader with the KERNAL; the loader opens a buffer (\"#\" on channel 2) and sends B-E 2 0 18 and a sector (13 in Bard's Tale III and Battle Chess, 9 in 1.0), so the DOS reads that sector and runs it. The code there finds out where it is (a JSR to an RTS of its own, then the return address from the stack), copies itself to $0700 and has the DOS read the next sectors of track 18 into the buffers at $0300-$06ff: the drive's part, which then serves sectors until the drive is reset. A request is three bytes, the command, the track and the sector, which the C64 sends a bit on each edge of CLK, the bit on DATA: 1 reads the sector (the drive reads the GCR bytes itself, has the DOS decode them, and tries again when the checksum is wrong) and sends its 256 bytes and a status byte; 2 takes 256 bytes from the C64 and writes the sector; in Bard's Tale III's, 3 formats the whole disk. The C64 takes a byte two bits at a time (lda $dd00 / lsr / lsr / eor $dd00, three times), starting each on a raster line that a table of the lines allows, so that no badline comes in the middle, and puts the bits in their places with a table of 256 bytes. Bard's Tale III has a ProDOS disk on top of it: a block of 512 bytes is two sectors, the directory starts in block 2, and the loader finds BARD64.SYSTEM there by its name",
    signs: [
      { pat: pat('AC 12 D0 B1 .. F0 .. 2D 00 DD 8D 00 DD 09 20 A8 EA EA EA EA AD 00 DD 4A 4A EA 4D 00 DD 4A 4A EA 4D 00 DD 4A 4A EA 4D 00 DD 8C 00 DD 45 .. A8 B9 00 ..'), role: 'resident', what: 'receives a byte: waits for a raster line that its table allows (not just before a badline), lets DATA go, reads the serial bus four times (lda $dd00 / lsr / lsr / eor $dd00) and puts the bits in their places with a table of 256 bytes' },
      { pat: pat('2C 00 DD 50 .. 85 .. A0 04 EA EA EA A9 .. 06|46 .. 90 02 A9 .. 8D 00 DD EA EA EA EA A9 .. 06|46 .. 90 02 A9 .. 8D 00 DD'), role: 'resident', what: "the transfer: sends a request's bytes to the drive, a bit on DATA at each edge of CLK, and receives a byte two bits at a time (lda $dd00 / lsr / lsr / eor $dd00), each started on a raster line that its table allows and its bits put in their places with a table of 256 bytes" },
      { pat: pat('AD 11 D0 29 07 49 07 85 .. A9 .. 85 .. A9 .. 8D 00 DD AD 00 DD 4A 4A 29 03 4D 00 DD 29 0F 49 FF 85 ..'), role: 'resident', what: "starts a request: sets the table of raster lines by the screen's vertical scroll ($d011), keeps what the serial bus reads at rest, and sends the command, the track and the sector" },
      { pat: pat('E8 E0 23 F0 0B E0 12 90 01 E8 8E .. .. 4C'), role: 'resident', what: 'works out the track and sector of a ProDOS block: two sectors a block, the tracks counted by their number of sectors, track 18 left out' },
      { pat: pat('A9 04 2C 00 18 F0 FB AD 00 18 4A 26 14 A9 04 2C 00 18 D0 FB AD 00 18 4A 26 14'), role: 'drivecode', what: 'code for the 1541: it takes a byte of a request, a bit on DATA at each edge of CLK' },
      { pat: pat('42 2D 45 20 32 20 30 20 31 38 20'), role: 'command', what: 'drive command B-E 2 0 18 and a sector: the DOS reads that sector of track 18 into the buffer of channel 2 and runs it', weak: true },
      { pat: pat('78 D8 A9 08 8D 00 18 A9 60 8D 00 03 20 00 03 BA BD 00 01 85 15 A0 00 84 14 B1 14 99 00 07 C8 D0 F8 4C 24 07'), role: 'drivecode', what: "code for the 1541, where B-E starts it: it finds out where it is (a JSR to an RTS, then the return address from the stack), copies itself to $0700 and has the DOS read the drive's part into the buffers", weak: true },
      { pat: pat('A9 01 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte, waiting for the C64 to let DATA go, then two bits at a time on DATA and CLK', weak: true },
    ],
  },
  {
    // Chessmaster 2000 (The Software Toolworks, published by Electronic Arts, 1986): a boot in the stack page, drive
    // code in the BAM sector and in 18/16, a check of track 29, and five pages from sectors of track 19, which are
    // the Kwik sector routines (the next entry). Only the boot is a file; the drive's code is here for a memory dump
    id: 'chessmaster', name: "Chessmaster 2000's boot and copy protection (The Software Toolworks)",
    how: "a copy protection in front of the game's loader. The directory's one file (1 block) loads over the stack page, so that LOAD's own return starts it. It sends I, so that the DOS has the BAM sector in its buffer at $0700, and M-E $07a8: the bytes after the disk's name in that sector are code, which has the DOS read 18/16 and 18/17 to $0300 and runs them. That code steps to track 29 and reads the bytes as they come until one is $88, and stays there if none comes (the track has no sectors: a D64 says so with an error 20 for each, and has none of its bytes); then it reads a sector of track 19 and leaves it in the buffer of the command channel, where the C64 takes it with the KERNAL (TALK with secondary address 15, 256 bytes). Five such pages, from $0900 on, are the loader: the Kwik sector routines, with which it loads the game as three stretches of sectors, each sector four back from the last on its track and the next track when that comes to 0",
    signs: [
      { pat: pat('20 A8 FF CA 10 F7 20 AE FF A0 00 A5 BA 20 B4 FF A9 FF 20 96 FF A0 00 20 A5 FF 99 00 .. C8 D0 F7 20 AB FF'), role: 'install', what: 'takes the loader from the drive, a page a turn: M-E $07a8 through the KERNAL (CIOUT, UNLSN), then TALK with secondary address 15 and the 256 bytes that the drive code left in the buffer of the command channel' },
      { pat: pat('07 A8 45 2D 4D'), role: 'command', what: "drive command M-E $07a8, stored backwards: the code is in the BAM sector (18/0, after the disk's name), which the DOS has in its buffer at $0700", weak: true },
      { pat: pat('78 A9 00 8D 00 18 A2 12 86 06 86 08 CA 86 09 CA 86 07 A9 80 85 01 85 00 58 24 01 30 FC 4C 00 03'), role: 'drivecode', what: 'code for the 1541 at $07a8, in the BAM sector: it has the DOS read 18/16 and 18/17 into the buffers at $0300 and $0400 and jumps there' },
      { pat: pat('A0 00 A2 40 A9 88 B8 50 FE B8 CD 01 1C F0 09 88 D0 F5 CA D0 F2'), role: 'drivecode', what: "code for the 1541, the copy protection's check: on track 29 it reads the bytes as they come until one is $88, and stays in a loop if none of 16 384 is" },
    ],
  },
  {
    // The sector routines that are a file of their own, KWIKBASROT.O at $8a00, on Great American Folk Heroes and
    // Strange Encounters, and inside the program on Mabel's Mansion, Scooby Doo and Chessmaster 2000 (the five pages its
    // protection hands over). Caveman Ugh-Lympics has the C64's part with other drive code. The send and the drive's
    // two halves of the handshake are in other loaders too (The Cave of Time, MicroLeague Wrestling, Right Again):
    // weak. Not Kwik-Load's LOAD of whole files (kwikload), though of that family by its name
    id: 'kwiksector', name: 'Kwik sector routines (KWIKBASROT.O; Chessmaster 2000)',
    how: "sector routines for a program's own loader, not a LOAD: a call reads or writes one sector. The first call sends two pages of drive code to $0300 with M-W, 32 bytes at a time through the KERNAL, and starts them with M-E $0433; after that a request is three bytes, the command (0 reads, 2 writes), the track and the sector, sent a bit on DATA at each edge of CLK. The drive's code runs as a job in its buffer and has the DOS read or write the sector; it sends the 256 bytes a bit at a time on DATA, each when the C64 turns CLK (lda $dd00 / sty $dd00 / asl / rol), and a status byte last. Where it is a file of its own it is KWIKBASROT.O, at $8a00, which follows a file's chain of sectors (Great American Folk Heroes, Strange Encounters); Mabel's Mansion has it in its program, Chessmaster 2000 in the pages its copy protection hands over, and Caveman Ugh-Lympics has a build with other drive code. By its name it is of the Kwik-Load family (Datamost), whose LOAD of whole files is another loader",
    signs: [
      { pat: pat('A9 05 85 31 A5 11 30 53 A5 02 F0 51 C9 31 F0 61 C9 01 F0 06'), role: 'drivecode', what: 'code for the 1541 at $0300: a job in the buffer that takes a request (the command, the track, the sector), has the DOS read or write the sector and sends its 256 bytes, a bit at a time on DATA, each when the C64 turns CLK; M-E starts it at $0433', span: [0, 0x179] },
      { pat: pat('0A B0 02 A0 03 8C 00 18 CC 00 18 F0 FB A0 04 0A B0 02 A0 07 8C 00 18 CC 00 18 F0 FB'), role: 'drivecode', what: 'code for the 1541: it sends a byte, a bit on DATA each time the C64 turns CLK', weak: true },
      { pat: pat('AD 00 18 29 04 F0 F9 AD 00 18 4A 26 10 AD 00 18 29 04 D0 F9 AD 00 18 4A 26 10'), role: 'drivecode', what: 'code for the 1541: it takes a byte of a request, a bit on DATA at each edge of CLK', weak: true },
      { pat: pat('AD 00 DD 8C 00 DD 0A 26 .. A0 03 88 D0 FD A0 07 AD 00 DD 8C 00 DD 0A 26 ..'), role: 'resident', what: 'receives a byte: turns CLK and reads DATA eight times (lda $dd00 / sty $dd00 / asl / rol)' },
      { pat: pat('A2 08 49 10 06 .. 90 02 09 20 8D 00 DD 29 17 A0 02 88 D0 FD CA D0 EB'), role: 'resident', what: 'sends a byte to the drive: a bit on DATA at each edge of CLK', weak: true },
      { pat: pat('B9 .. .. 20 A8 FF 88 10 F7 A0 20 BD .. .. 20 A8 FF E8 88 D0 F6 20 AE FF'), role: 'install', what: 'sends the drive code: M-W, the address and 32 bytes at a time, through the KERNAL (CIOUT, UNLSN)', weak: true },
    ],
  },
  {
    // SubLogic's disks (Flight Simulator II, 1984; its scenery disks; Jet, 1985; Stealth Mission, 1987; ActionSoft's
    // Thunderchopper and Up Periscope; the check alone in Night Mission Pinball and PureStat Baseball): one file in the
    // directory, which takes the program's disk routines from track 1 with U1, and no drive code at all: the routines
    // read and write sectors with U1 and U2, driving the serial bus themselves. Only the boot is a file; the check of
    // track 3 and Flight Simulator II's copy of the KERNAL's serial routines are here for a memory dump
    id: 'sublogic', name: "SubLogic's disk routines (Flight Simulator II, Jet, Stealth Mission)",
    how: "a sector loader with no drive code, and a copy protection. The directory's one file (1 block) loads over the KERNAL's vectors at $032a, so it starts as LOAD ends. It opens the command channel and a buffer (\"#\" on channel 2) and sends U1:2 0 1 and a sector, from 0 on, taking the buffer's 256 bytes through channel 2 each time: 8 sectors of track 1 to $7300 in Flight Simulator II, 12 to $c000 in Stealth Mission. Those pages are the program's disk routines, which go on the same way with the KERNAL banked out: U1:2 0 and a track and a sector reads a sector, U2 writes one, the serial bus driven by routines of their own (in Flight Simulator II a copy of the KERNAL's, with other zero page bytes). The disk has no files beyond the boot: a block of the program is four sectors, found by counting through a map of the sectors that are its. The check reads sector 0 of some tracks and takes the DOS's status for each: it must be 21 (no SYNC) on track 3, which has no sectors on the original, and 00 on the others (a 74 counts as 21); the differences are added up and kept for the program to look at later. A D64 holds the track as an error byte for each of its sectors. Jet and ActionSoft's Thunderchopper and Up Periscope have the same boot, and Night Mission Pinball and PureStat Baseball the check",
    signs: [
      { pat: pat('A2 0F 20 C9 FF B0 .. A0 00 B9 .. .. 20 D2 FF C8 C0 0A 90 F5 20 CC FF A2 02 20 C6 FF B0 .. A0 00 20 CF FF 91 FB C8 D0 F8 20 CC FF E6 FC EE'), role: 'install', what: "takes the program's disk routines from track 1, a sector a turn: U1:2 0 1 and the sector on the command channel, then the buffer's 256 bytes through channel 2 (CHKIN, CHRIN), until the sector's digit in the command reaches its end" },
      { pat: pat('20 .. .. C9 74 D0 02 A9 21 AE .. .. 38 FD .. .. 18 6D .. .. 8D .. .. E8 E8 8E .. .. E0 .. 90 CA'), role: 'resident', what: "the copy protection's check: reads sector 0 of the tracks in its table with U1 and compares the DOS's status with the table's (21, no SYNC, for track 3; a 74 counts as 21); the differences are added up" },
      { pat: pat('AD 00 DD CD 00 DD D0 F8 0A 90 .. 66 B9 B0 05'), role: 'resident', what: "sends a byte on the serial bus: the KERNAL's own routine ($ed40), kept in RAM with other zero page bytes" },
      { pat: pat('AD 00 DD CD 00 DD D0 F8 0A 10 F5 66 BD AD 00 DD CD 00 DD D0 F8 0A 30 F5 C6 BB D0 E4'), role: 'resident', what: "takes a byte from the serial bus: the KERNAL's own routine ($ee13), kept in RAM with other zero page bytes" },
      { pat: pat('F8 A5 BE 18 69 01 C9 24 90 0E A5 BF 18 69 01 85 BF C9 36 D8'), role: 'resident', what: 'finds a block on the disk: counts through the map of sectors that are the program\'s, the track and the sector kept as decimal digits for the command' },
      { pat: pat('55 31 3A 32 20 30 20 31 20 30'), role: 'command', what: 'drive command U1:2 0 1 0: the DOS reads sector 1/0 into the buffer of channel 2 (the last digit is counted up for the next sector)', weak: true },
      { pat: pat('55 32 3A 32 20 30 20 30 31 20 30 30 49 30 23 4E 30 3A'), role: 'command', what: 'drive commands U2:2 0 and a track and a sector (U1 to read), I0, a buffer (#) and N0: to format a disk of its own', weak: true },
    ],
  },
  {
    // A loader of whole files that four titles of four publishers have (Ninja Scooter Simulator, 1988; Ferrari Formula
    // One; Elvira, 1991; The Addams Family, 1992), each with its drive code at another address and its own way of naming
    // a file. Nothing in the files says who wrote it; the escape byte in the stream is what it has alone. The drive's
    // send of a byte is Epyx's own (Temple of Apshai Trilogy's drive code has it byte for byte), and the archive has
    // the transfer routines of both sides in loaders with no escape byte too, so they are weak: the drive code's
    // start, its sending of a file, its error answer and the C64's handling of the escape byte make it known. The
    // archive's images of some thirty titles have it (The Bard's Tale, Defender of the Crown, Turrican, Iron Lord,
    // Hawkeye, Pang, Elvira II among them)
    id: 'escapeloader', name: 'A file loader with an escape byte (Ninja Scooter Simulator, Ferrari Formula One, Elvira, The Addams Family)',
    how: "a fast loader of whole files with drive code that stays in the drive. The C64 sends the drive code with M-W (16 or 32 bytes at a time) and starts it with M-E: at $0500 in The Addams Family and Ferrari Formula One, $030a in Elvira (its second page goes to $0600, the buffer at $0400 between), $040a in Ninja Scooter Simulator. The drive code holds CLK while it is busy and waits for the C64 to pull DATA; it then takes the file's name, a bit on each edge of CLK (the C64 clocks, the bit on DATA): two characters in The Addams Family, the characters up to a 0 in Ferrari Formula One, a length and up to 16 characters with * and ? in Elvira and Ninja Scooter Simulator. It reads the directory from 18/1 itself (job $80, five tries with a bump on the third, the disk's ID taken from the header it read so that a changed disk is read too), follows the file's chain and sends each sector's bytes after the link, again a bit on each edge of the C64's CLK. One byte is an escape ($ac or $de): twice it is the byte itself, with $c3 a sector's end (the drive reads the next), with $ff the file's end, and $fe $fe, the escape and $f7 say file not found or read error. The C64 takes the load address from the first two bytes or from its caller and stores with all of the RAM in ($34). In The Addams Family the boot (ADDAMS) and the check of the protection's sector (F, which reads 1/5) are Ocean's own, as on its older disks",
    signs: [
      { pat: pat('20 .. 06 20 .. 05 A5 0E 8D .. 06 A5 0F 8D .. 06 A0 01 A2 12 86 0E 84 0F 20 .. .. A0 02 B9 00 07 29 83 C9 82'), role: 'drivecode', what: "code for the 1541 at $0500, where M-E starts it: it takes two characters from the C64, finds the closed PRG of that name in the directory from 18/1 on, and sends the file's sectors, a bit on each edge of the C64's CLK; $ac is the escape byte", span: [0, 0x1a6] },
      { pat: pat('20 .. 06 20 .. 05 A0 01 A2 12 86 0E 84 0F 20 .. 06 A0 02 B9 00 07 29 83 C9 82'), role: 'drivecode', what: "code for the 1541 at $0500, where M-E starts it: it takes a name from the C64 (up to a 0), finds the closed PRG of that name in the directory from 18/1 on, and sends the file's sectors, a bit on each edge of the C64's CLK; $ac is the escape byte", span: [0, 0x1b2] },
      { pat: pat('EA EA EA EA EA EA EA EA EA EA 20 .. 06 AD 00 1C 29 F7 8D 00 1C 20 00 06 E0 00 D0 07 A6 7F A9 FF 95 1C 60 AD 00 1C 09 08 8D 00 1C A0 01 A2 12 86 08 84 09'), role: 'drivecode', what: "code for the 1541 at $0300 (M-E starts it at $030a; its second page runs at $0600): it takes a length and a name from the C64, finds the file in the directory from 18/1 on (* and ? in the name) and sends its sectors, a bit on each edge of the C64's CLK; $de is the escape byte, and a name of no length ends it", span: [0, 0x100] },
      { pat: pat('EA EA EA EA EA EA EA EA EA EA 20 .. 05 AD 00 1C 29 F7 8D 00 1C 20 .. 04 AD 00 1C 09 08 8D 00 1C A0 01 A2 12 86 06 84 07'), role: 'drivecode', what: "code for the 1541 at $0400 (M-E starts it at $040a): it takes a length and a name from the C64, finds the file in the directory from 18/1 on (* and ? in the name) and sends its sectors, a bit on each edge of the C64's CLK; $de is the escape byte", span: [0, 0x207] },
      { pat: pat('BE 00 .. E0 .. D0 05 20 .. .. A2 .. 20 .. .. C8 CC .. .. D0 EB AD 00 .. F0 12 A2 .. 20 .. .. A2 C3 20 .. .. A9 08 8D 00 18 4C'), role: 'drivecode', what: "code for the 1541: it sends a sector's bytes after the link, the escape byte twice when it is data; the escape and $c3 end a sector that has a next one (CLK is held while it is read), the escape and $ff end the file" },
      { pat: pat('A9 00 8D 00 18 A2 FE 20 .. .. A2 FE 20 .. .. A2 .. 20 .. .. A2 F7 20'), role: 'drivecode', what: 'code for the 1541: no such file, or a sector that could not be read in five tries: it sends $fe $fe, the escape byte and $f7' },
      { pat: pat('A0 04 A9 04 2C 00 18 F0 FB AD 00 18 4A 66 14 A9 04 2C 00 18 D0 FB AD 00 18 4A 66 14 88 D0 E3 A5 14 60'), role: 'drivecode', what: 'code for the 1541: it takes a byte from the C64, a bit of DATA on each edge of CLK (lda $1800 / lsr / ror $14)', weak: true },
      { pat: pat('A0 08 A9 10 8D 00 18 CA D0 FD A9 00 8D 00 18 CA D0 FD 88 D0 ED AD 00 18 29 05 D0 F9 AD 00 18 29 05 D0 F2 60'), role: 'drivecode', what: 'code for the 1541, its start: the ATN acknowledge is switched eight times, then it waits until CLK and DATA are both let go', weak: true },
      { pat: pat('A2 .. AD 00 DD 8E 00 DD 0A 66 .. 48 68 48 68 A2 .. AD 00 DD 8E 00 DD 0A 66 .. 60'), role: 'resident', what: 'receives two bits: reads DATA and changes CLK each time (lda $dd00 / stx $dd00 / asl / ror); four calls make a byte', weak: true },
      { pat: pat('09 94 AA AD 00 DD 8E 00 DD 0A 6E .. .. 48 68 48 68 AD .. .. 09 C4 AA AD 00 DD 8E 00 DD 0A 6E .. .. 60'), role: 'resident', what: "receives two bits: reads DATA and changes CLK each time (lda $dd00 / stx $dd00 / asl / ror), the VIC bank's bits kept; four calls make a byte", weak: true },
      { pat: pat('C9 .. D0 .. 20 .. .. C9 .. F0 0E C9 FF F0 .. C9 F7 F0'), role: 'resident', what: "takes a byte of the file: after the escape byte, the same byte is data, $ff ends the file, $f7 is an error and anything else is a sector's end (it waits for the drive)" },
      { pat: pat('46 .. 90 02 09 20 8D 00 DD EA EA EA EA A9 .. 46 .. 90 02 09 20 8D 00 DD EA EA 60'), role: 'resident', what: "sends two bits of the file's name: the bit on DATA, CLK pulled and then let go", weak: true },
      { pat: pat('4E .. .. 90 02 09 20 8D 00 DD EA EA EA EA 29 03 09 04 4E .. .. 90 02 09 20 8D 00 DD EA EA 60'), role: 'resident', what: "sends two bits of the file's name: the bit on DATA, CLK pulled and then let go", weak: true },
      // Epyx's own loader of 1985 has this send (Temple of Apshai Trilogy, sectors 18/9 and 19/4), and Epyx's disks
      // and Tomahawk the read of a sector
      { pat: pat('46 14 A2 02 90 02 A2 00 2C 00 18 D0 FB 8E 00 18 46 14 A2 02 90 02 A2 00 2C 00 18 F0 FB 8E 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte, one bit on DATA each time the C64 changes CLK (lsr $14 / ldx #$02 or #$00 / bit $1800 / bne or beq / stx $1800)', weak: true },
      { pat: pat('C0 02 D0 04 A9 C0 85 .. A5 16 85 12 A5 17 85 13 A5 .. 30 FC 10'), role: 'drivecode', what: "code for the 1541: reads a sector with the DOS's job $80, five tries with a bump ($c0) on the third; the ID of the header it read becomes the disk's", weak: true },
      { pat: pat('A9 4D 20 A8 FF A9 2D 20 A8 FF A9 57 20 A8 FF A5 A9 20 A8 FF A5 AA 20 A8 FF A9 20 20 A8 FF'), role: 'install', what: 'sends the drive code: M-W, the address and 32 bytes at a time through CIOUT', weak: true },
      { pat: pat('A9 4D 20 A8 FF A9 2D 20 A8 FF A9 45 20 A8 FF A9 0A 20 A8 FF A9 03|04 20 A8 FF'), role: 'install', what: 'starts the drive code with M-E ($030a or $040a)', weak: true },
    ],
  },
  {
    // The Speed Rumbler (Capcom): LOADER1 and LOADER2 are one loader at two addresses, each with the names of the files
    // it loads. The DOS reads every sector; the drive code only sends the buffer and asks for the next. Bionic
    // Commando and Pocket Rockets (Capcom), Designasaurus and Monday Night Football have builds of it
    id: 'speedrumbler', name: "The Speed Rumbler's disk loader (also Bionic Commando, Pocket Rockets, Designasaurus, Monday Night Football)",
    how: "a fast LOAD of a file that the DOS keeps reading: the C64 asks for the byte at $fffc with M-R (a drive that does not answer $a0, a 1541's, gets the KERNAL's LOAD), opens a channel on buffer 3 (#3) so that $0600 is its own, sends 160 bytes of drive code there with M-W, 32 at a time, opens the file with the KERNAL and takes the load address, and starts the drive code with M-E. The drive code sends the 256 bytes of the sector the DOS has in its buffer, two bits at a time on CLK and DATA from a table, puts the link into the buffer's header and has the DOS read the next sector (job $80), until the link's track is 0. The C64 takes a sector a turn with the interrupts off, each byte with four reads of $dd00 on raster lines away from the bad lines, and stores it from the address in X and Y. The files LOADER1 and LOADER2 are the same loader at two addresses, each with the names of the files it loads",
    signs: [
      { pat: pat('A5 82 0A 85 14 4C 41 06 4C 05 D0 A0 00 8C 00 18 B1 30 AA F0 F3 C8 B1 30 A4 14 96 06 99 07 00 A6 82 A9 80 95 00 9D 5B 02 8D 98 02 58 20 99 D5 C9 01 F0 0E'), role: 'drivecode', what: 'code for the 1541 at $0600, where M-E starts it: it sends the 256 bytes of the sector the DOS has read for the open file, two bits at a time on CLK and DATA from a table, then has the DOS read the sector the link names (job $80) until the link\'s track is 0; a sector that cannot be read goes to the DOS\'s error exit', span: [0, 0xa0] },
      { pat: pat('B1 30 48 29 0F AA BD .. .. AA A9 00 8D 00 18 A9 05 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18 68 4A 4A 4A 4A AA BD .. .. 8D 00 18 0A 29 0F EA 8D 00 18 C8 D0 CA'), role: 'drivecode', what: "code for the 1541: it sends a byte of the DOS's buffer when the C64 has let CLK and DATA go, with four writes to $1800, two bits each from a table" },
      { pat: pat('AD 00 DD 29 0F 8D 00 DD 26 D7 26 D7 EA AD 00 DD 4A 4A EA 0D 00 DD 4A 4A 4A 4A EA 8D .. .. EA EA AD 00 DD 4A EA 4A 0D 00 DD 8E 00 DD 29 F0 0D .. .. 60'), role: 'resident', what: 'receives a byte: lets CLK and DATA go, then reads them four times at fixed places (lda $dd00 / lsr / lsr / ora $dd00 …) and pulls them again' },
      { pat: pat('85 B0 20 .. .. A8 88 A5 B0 F0 02 A0 FE 84 B1 A0 00 20 .. .. 91 AE C8 C4 B1 90 F6'), role: 'resident', what: "the load: takes a sector a turn, the link's track and sector first (track 0: the sector byte is where the data ends), then the bytes to where the file loads ($ae/$af), each byte with four reads of $dd00" },
      { pat: pat('AD 00 DD 29 C7 8D 00 DD A9 40 2C 00 DD D0 FB AD 00 DD 29 80 D0 06 68 68 28 A9 1D 60'), role: 'resident', what: "waits for the drive before a sector: lets the lines go and waits for CLK; DATA low then is the drive's error sign, and the load ends with a load error ($1d)" },
      { pat: pat('AD 12 D0 38 E9 31 29 07 F0 F6 C9 03 90 F2'), role: 'resident', what: 'waits for a raster line that is not on or just before a bad line', weak: true },
      { pat: pat('4D 2D 57 00 06 20 4D 2D 45 00 06 4D 2D 52 FC FF 01'), role: 'command', what: 'the drive commands as the loader keeps them: M-W $0600 with 32 bytes, M-E $0600 and M-R $fffc (one byte)', weak: true },
      { pat: pat('A9 F6 20 93 FF A9 23 20 A8 FF A9 33 20 A8 FF 20 AE FF'), role: 'install', what: "opens a channel on buffer 3 (#3) in the drive, so that the page at $0600 is the drive code's", weak: true },
      { pat: pat('20 13 EE 48 20 EF ED 68 C9 A0 D0'), role: 'install', what: "takes the byte M-R $fffc gives: $a0 is a 1541, anything else gets the KERNAL's LOAD", weak: true },
    ],
  },
  {
    // GMA's loader (Graeme Ashton, 1986-89): the disks name their maker themselves (Uridium's disk name GMA240286 and
    // "COPYRIGHT GRAEME ASHTON 180186" in its boot sector; the loader files GM1, GMA1; "gma89" in Ghostbusters II's).
    // Arac, Flying Shark, Hunt for Red October, Ikari Warriors, Nodes of Yesod, Pub Games and Ghostbusters II have this
    // build; Uridium an earlier one with encrypted sectors, known by the drive's read and send only. The check's
    // drive code is outside the files: for a memory dump, or what Unpack saves. The archive has it on Elite,
    // Morpheus, Trivial Pursuit, Zombi, Hot Rod and Rasputin too. The read of the GCR bytes into $0600 and the stack
    // page is weak: Where in Europe and Where in the USA is Carmen Sandiego have it alone, in another loader
    id: 'gma', name: "GMA's loader (Graeme Ashton: Uridium, Ikari Warriors, Flying Shark, Ghostbusters II)",
    how: "a fast loader with drive code, and a copy protection. The directory's first file (AS in Ghostbusters II, at $02a7 over the BASIC start) loads GM1 with the KERNAL and starts it. GM1 sends UJ, then 210 bytes of drive code to $0300 with M-W, 32 bytes a turn through the KERNAL's CIOUT ($eddd), and starts it with M-E $03b6. The drive code has the DOS run it as a job ($e0) on the track of the file's first sector: it reads the sector's raw GCR bytes itself, has the ROM decode and sum them, and sends the sector's bytes from the third on, two bits a turn on CLK and DATA, four turns timed from the C64's release of ATN (the C64 raises ATN, waits for DATA and for a raster line that is not a badline, drops ATN and reads $dd00 four times, each through a table it has built in the stack page). A byte $01 is sent twice; $01 $02 ends the file. It follows the sector's link; on a new track the job ends and is started again there. The files are not in the directory: GM1 keeps a table of first sectors and load addresses, and its LOAD vector ($0330) points at the loader. The first part loaded is the copy protection: 192 more bytes of drive code go to $0300 (M-E $0397), which seeks track 38, sets the slowest bit rate, finds a block that starts $69 … $a9 after a SYNC and then measures the length of ten SYNC marks; eight of them compared with the second give the eight bits of a key, sent to the C64 as one byte, and the game's next part is decrypted (EOR) with it. A D64 has no track 38. PAL and NTSC have their own timing: GM1 copies the NTSC send and receive (no NOPs) over the PAL ones on an NTSC machine",
    signs: [
      { pat: pat('A9 06 85 31 20 0A F5 50 FE B8 AD 01 1C 99 00 06 C8 D0 F4 A0 BA 50 FE B8 AD 01 1C 99 00 01 C8 D0 F4 20 E0 F8'), role: 'drivecode', what: "code for the 1541 at $0300: a job that reads the sector's GCR bytes itself, has the ROM decode and sum them, and sends its bytes two bits a turn, following the link; $01 is sent twice and $01 $02 ends the file", weak: true },
      { pat: pat('E0 01 D0 03 20 .. 03 20 .. 03 C8 CC 01 06 D0'), role: 'drivecode', what: "code for the 1541: it sends the sector's bytes, a $01 twice (cpx #$01 / bne / jsr send / jsr send / iny / cpy $0601)" },
      { pat: pat('20 42 D0 A9 .. 85 06 A9 .. 85 07 A9 E0 85 00 A5 00 30 FC C9 7F F0 02 90 F2 4C 48 D0'), role: 'drivecode', what: "code for the 1541, where M-E starts it: the file's first track and sector (put in by the C64) to $06/$07 and job $e0, again until the job answers $7f" },
      { pat: pat('AE 00 DD BD 00 01 EA AE 00 DD 1D 08 01 EA AE 00 DD 1D 10 01 EA AE 00 DD 1D 18 01 60'), role: 'resident', what: 'receives a byte: four reads of $dd00, each through a table in the stack page (ldx $dd00 / lda $0100,x / ora $0108,x / ora $0110,x / ora $0118,x)' },
      { pat: pat('AE 00 DD BD 00 01 AE 00 DD 1D 08 01 AE 00 DD 1D 10 01 AE 00 DD 1D 18 01 60'), role: 'resident', what: 'the NTSC receive (no NOPs), copied over the PAL one on an NTSC machine' },
      { pat: pat('AD 00 1C 29 9F 8D 00 1C A0 5A 88 D0 05 A9 02 4C 69 F9 2C 00 1C 30 FB AD 01 1C B8 A2 04 50 FE B8 AD 01 1C 9D 00 05 CA 10 F4'), role: 'drivecode', what: "the copy protection's code for the 1541 at $0300: on track 38, at the slowest bit rate, it finds a block that starts $69 … $a9 and measures the length of the SYNC marks after it; eight of them give the bits of a key" },
      { pat: pat('2C 00 1C 30 FB A2 00 E8 2C 00 1C 10 FA 8A 99 00 05 C8 C0 0A D0 EA'), role: 'drivecode', what: "the copy protection's code for the 1541: measures ten SYNC marks (inx while $1c00 says SYNC)" },
      { pat: pat('BD 00 05 CD 01 05 2E 0A 05 E8 E0 0A D0 F2'), role: 'drivecode', what: "the copy protection's code for the 1541, the key: each length compared with the second, a bit a mark (cmp $0501 / rol $050a)" },
      // Game Set Match, Atomix and Mystery of the Mummy have this send in other loaders
      { pat: pat('2C 00 18 10 FB A9 10 8D 00 18 2C 00 18 30 FB 8A 4A 4A 4A 4A 8D 00 18 0A 29 0F'), role: 'drivecode', what: 'code for the 1541: it sends a byte two bits a turn after ATN (bit $1800 / bpl / lda #$10 / sta $1800 / bit $1800 / bmi / txa / lsr ×4 / sta $1800 / asl / and #$0f …)', weak: true },
      { pat: pat('AD 00 DD 10 .. AD 12 D0 C9 31 90 06 29 06 C9 02 F0 F3 A9 .. 8D 00 DD'), role: 'resident', what: 'receives a byte: waits for the drive (DATA) and for a raster line that is not a badline, drops ATN and reads $dd00 four times', weak: true },
      { pat: pat('20 .. .. C9 01 D0 07 20 .. .. C9 01 D0 .. A2 24 86 01 91 AE A2 27 86 01 C8'), role: 'resident', what: 'the load loop: a $01 is followed by a second byte ($01 is the byte $01, anything else the end); stores under the ROMs and I/O', weak: true },
      { pat: pat('A9 57 20 DD ED A5 43 20 DD ED A9 03 20 DD ED A9 20 20 DD ED'), role: 'install', what: 'sends the drive code: M-W, 32 bytes a turn to $0300, through CIOUT ($eddd)', weak: true },
      { pat: pat('A9 45 20 DD ED A9 B6 20 DD ED A9 03 20 DD ED'), role: 'command', what: 'drive command M-E $03b6, sent through CIOUT: starts the drive code', weak: true },
    ],
  },
  {
    // Magnetic Scrolls' The Guild of Thieves (Rainbird, 1987): the drive code is sector 1/0 itself, read by the DOS
    // and started in its buffer, so it is in no file; the C64's side is in the program as Unpack saves it (the file is
    // crunched). The archive's images of The Pawn, Jinxter, Corruption, Fish! and Myth have the same sector 1/0
    id: 'magneticscrolls', name: "Magnetic Scrolls' disk loader (The Pawn, The Guild of Thieves, Jinxter, Corruption, Fish!, Myth)",
    how: "a sector loader with drive code that is not in any file. The program opens the command channel and a buffer (\"#0\"), has the DOS read sector 1/0 into it with U1:5 0 1 0, reads the first two bytes back with M-R $0300 (they must be \"MS\") and starts the sector as code with M-E $0302. That code reads sector 1/1 behind itself (to $0400) and the table of the disk's files from 1/2, and then serves requests: the C64 sends two bytes, a file's number and a block in it; the drive counts from the file's first sector over the tracks, has the DOS read the sector (jsr $d460) and answers with a status byte and, when it is 0, the sector's 256 bytes. $ff ends it and gives the drive back to the DOS. A bit goes on DATA for each edge of a clock: the C64 clocks with ATN when it sends, and answers each edge of the drive's CLK with ATN when it receives. A wrong disk ID from the read passes when it is one of the two IDs the code keeps (the game's two sides)",
    signs: [
      { pat: pat('38 2C 00 DD 50 FB 8E 00 DD 10 01 18 2C 00 DD 70 FB 8C 00 DD 2A 38 2C 00 DD 50 FB 8E 00 DD 10 01 18'), role: 'resident', what: "receives a byte, a bit for each edge of the drive's CLK, answered with ATN (bit $dd00 / bvc / stx $dd00 / bpl / clc / bit $dd00 / bvs / sty $dd00 / rol, eight times)" },
      { pat: pat('90 02 09 20 8D 00 DD 29 F7 8D 00 DD 2C 00 DD 70 FB 09 08 8D 00 DD 2C 00 DD 50 FB 28 CA D0 D5'), role: 'resident', what: "sends a byte of a request (a file's number, a block in it): a bit on DATA, clocked with ATN, each edge answered by the drive on CLK" },
      { pat: pat('55 31 3A 35 20 30 20 31 20 30 8D 4D 2D 52 00 03 02 8D 4D 2D 45 02 03 8D'), role: 'command', what: 'drive commands U1:5 0 1 0 (the DOS reads sector 1/0 into the buffer at $0300), M-R $0300 (two bytes) and M-E $0302: the sector is the drive code' },
      { pat: pat('4D 53 A9 01 20 2E 03 A9 02 8D 0E 18 78 A9 1A 8D 02 18 A9 08 8D 00 18'), role: 'drivecode', what: 'code for the 1541 at $0300, read from sector 1/0 by the DOS and started at $0302: it reads sector 1/1 behind itself and the table of files from 1/2, then serves requests for a block of a file' },
      { pat: pat('26 8B 2C 00 18 10 FB 8D 00 18 29 ED 90 02 09 02 2C 00 18 30 FB 8D 00 18 49 08 8D 00 18 CA D0 DE'), role: 'drivecode', what: "code for the 1541: it sends a byte, a bit on DATA for each edge of CLK, waiting for the C64's ATN" },
      { pat: pat('AD 00 18 8C 00 18 6A 26 8B AD 00 18 10 FB A9 00 8D 00 18 CA D0 DE'), role: 'drivecode', what: 'code for the 1541: it takes a byte of a request, a bit from DATA for each pulse of ATN' },
      { pat: pat('20 CF FF C9 4D D0 .. 20 CF FF C9 53 D0'), role: 'install', what: 'reads the first two bytes of sector 1/0 back from the drive\'s buffer: they must be MS before the sector is started as code', weak: true },
    ],
  },
  {
    // Security Alert (First Star, 1990; "SOFTWARE BY LIVESAY TECHNOLOGIES INC" on the disk): five pages of drive code
    // that take the drive over, plain in BOOT. BOOT's load address is $1300, but the start file loads it at $a800
    id: 'livesay', name: "Livesay Technologies' disk system (Security Alert)",
    how: "a disk system of its own: five pages of drive code that take the drive over, and the files in a layout of its own. The start file (SECURITYALERT, at $02a7 over the vectors) loads BOOT at $a800 with the KERNAL and starts it. BOOT sends its pages $a900–$adff to the drive's $0300–$07ff with M-W, 32 bytes a turn through LISTEN, SECOND and CIOUT, and starts them with M-E $0300. The drive code switches the DOS off (its own stack, both VIAs' interrupts off) and waits for commands of three bytes, a command, a track and a sector: 0 gives the drive back (reset), 1 reads a sector, 2 writes one, 3 loads a file, 4 saves one, 5 stops the motor, 6 finds track 1 again. It steps the head and finds the sectors itself, by comparing the header's GCR bytes, and reads and writes the data blocks with the ROM's GCR tables. A file is a run of sectors in an order of its own (a table of sectors for each speed zone), on from track to track; its first sector says how many follow. Bytes go two bits a turn on CLK and DATA, both ways, timed from the C64's release of CLK, which the C64 does on a raster line that is not a badline; a block is 256 bytes and a checksum (EOR), answered with a byte, and sent again when it is not 0. The first load is the file at track 19 to $0800",
    signs: [
      { pat: pat('4C .. .. 00 00 00 00 A9 04 8D 00 18 2C 00 18 D0 FB A9 02 8D 00 18 A9 04 2C 00 18 F0 FB 60'), role: 'drivecode', what: 'code for the 1541 at $0300 (five pages, to $07ff), which takes the drive over: commands of three bytes (reset, read or write a sector, load or save a file, motor off, find track 1), its own stepping and header search, bytes two bits a turn', span: [0, 0x500] },
      { pat: pat('A9 04 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18 68 EA EA 8D 00 18 EA 0A 29 0F 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte two bits a turn when the C64 releases CLK' },
      { pat: pat('AD 00 18 0A EA EA 0D 00 18 EA 29 0F 48 AD 00 18 24 FF EA 0A 0D 00 18 8E 00 18'), role: 'drivecode', what: 'code for the 1541: it takes a byte two bits a turn' },
      { pat: pat('20 .. .. 99 03 03 C8 C0 03 90 F5 AD 03 03 0A AA BD .. .. 8D .. .. BD .. .. 8D'), role: 'drivecode', what: "code for the 1541: it takes a command's three bytes and calls its routine from a table" },
      { pat: pat('50 FE B8 AD 01 1C C9 52 D0 F3 A2 08 50 FE B8 AD 01 1C 9D'), role: 'drivecode', what: "code for the 1541: it finds a sector itself, a header block ($52) and its next eight GCR bytes, compared with the wanted header's" },
      { pat: pat('AD 00 DD EA 4A 4A 0D 00 DD .. .. 4A 4A 0D 00 DD EA 4A 4A EA 4D 00 DD 8E 00 DD 45 FE 49 FF'), role: 'resident', what: 'receives a byte two bits a turn, four reads of $dd00 timed from its release of CLK (lda $dd00 / lsr / lsr / ora $dd00 … eor $dd00 / stx $dd00 / eor $fe / eor #$ff)' },
      { pat: pat('AA 4A 4A 29 30 05 FE 48 8A 29 30 05 FE 48 8A 0A 0A AA 29 30 05 FE 48 8A 0A 0A 29 30 05 FE 48'), role: 'resident', what: 'sends a byte two bits a turn: the four values for $dd00 pushed first, then written a turn apart' },
      { pat: pat('B1 16 45 FF 85 FF B1 16 20 .. .. C8 C0 00 D0 F0 A5 FF 20'), role: 'resident', what: "sends a block with its checksum (EOR of the bytes); the drive's answer says whether to send it again" },
      { pat: pat('2C 00 DD 10 FB A6 FE 38 AD 12 D0 E9 .. 90 04 29 07 F0 F5 8E 00 DD'), role: 'resident', what: 'receives a byte: waits for the drive (DATA) and for a raster line that is not a badline, releases CLK and reads $dd00 four times, two bits a read', weak: true },
      { pat: pat('A9 57 8D .. .. 20 .. .. A0 00 B9 .. .. 20 A8 FF C8 C0 20 90 F5 20 AE FF'), role: 'install', what: 'sends the drive code: M-W, 32 bytes a turn, through LISTEN, SECOND and CIOUT ($ffa8)', weak: true },
      { pat: pat('4D 2D 57 00 00 20 00'), role: 'command', what: 'drive command M-W (its address filled in for each turn), 32 bytes', weak: true },
    ],
  },
  {
    // Infocom's first C64 interpreter (Zork I and II, Deadline, Starcross, Suspended): one file, GAME, which takes the
    // interpreter from track 1 on through the DOS; the story is read a sector a block the same way. No drive code and
    // no serial code of its own, like SubLogic's boot. The later interpreter (Leather Goddesses of Phobos' STORY) is
    // another program and has only the weak text
    id: 'infocom', name: "Infocom's interpreter (Zork I–II, Deadline, Suspended, Planetfall, Enchanter)",
    how: "a sector loader through the DOS, with no drive code. The directory's one file (GAME, 3 blocks, a BASIC SYS) opens the command channel with I0 and a buffer (\"#\" on channel 2) and reads 30 sectors to $0c00, from sector 1/0 on, 16 sectors a track: for each it sends U1:2,0,ttt,sss and B-P:2,0 and takes the buffer's 256 bytes with CHRIN. Those pages are the interpreter, which goes on the same way for the story: a block of it is a sector, the sector the block's low four bits and the track the rest plus 4, two sectors further on at track 18 (past the BAM and the first directory sector); U2 with the same numbers writes a block of a saved game. Nothing but the boot is a file",
    signs: [
      { pat: pat('A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 0F 90 F5 20 CC FF A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 08 90 F5 20 CC FF A2 02 20 C6 FF A0 00 20 CF FF 91 FD C8 D0 F8'), role: 'install', what: "reads a sector through the DOS: U1:2,0,ttt,sss and B-P:2,0 on the command channel, then the buffer's 256 bytes through channel 2 (CHKIN, CHRIN)" },
      { pat: pat('AE .. .. AC .. .. C8 C0 10 90 06 E8 8E .. .. A0 00 8C .. .. E6 FE CE .. .. D0 E2'), role: 'install', what: 'takes the interpreter from the disk, a sector a turn from 1/0 on, 16 sectors a track (iny / cpy #$10 / bcc / inx), 30 sectors to $0c00' },
      { pat: pat('A5 68 29 0F A8 A5 69 29 0F 0A 0A 0A 0A 8D .. .. A5 68 29 F0 4A 4A 4A 4A 0D .. .. 18 69 .. C9 12 D0 02 C8 C8'), role: 'resident', what: "finds a block of the story on the disk: the sector is the block's low four bits, the track the rest plus 4, two sectors further on at track 18" },
      { pat: pat('8D .. .. A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 0F D0 F5 4C CC FF A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 08 D0 F5 4C CC FF'), role: 'resident', what: "sends U1 or U2 with the block's track and sector, and B-P:2,0, to the command channel" },
      { pat: pat('42 2D 50 3A 32 2C 30 0D 55 2A 3A 32 2C 30 2C 2A 2A 2A 2C 2A 2A 2A 0D 23 49 30'), role: 'command', what: "the interpreter's drive commands: B-P:2,0, and U*:2,0,***,*** with the * filled in (U1 reads a block, U2 writes one), a buffer (#) and I0" },
      { pat: pat('55 31 3A 32 2C 30 2C 30 30 30 2C 30 30 30 0D 42 2D 50 3A 32 2C 30 0D'), role: 'command', what: 'drive commands U1:2,0,000,000 (the digits filled in for each sector) and B-P:2,0', weak: true },
      { pat: pat('55 2A 3A 32 2C 30 2C 2A 2A 2A 2C 2A 2A 2A 0D'), role: 'command', what: 'drive command U*:2,0,***,***, filled in for each block', weak: true },
    ],
  },
  {
    // Test Drive (Accolade/Distinctive Software, 1987): the REM in the start file's BASIC line says LOADER BY
    // K. PICKELL '87; Gemstone Warrior (SSI, 1984) has the same start and the same transfer with another drive side.
    // Test Drive's file keeps the drive code EOR $93, so the plain drive signs are for a memory dump and for Gemstone
    // Warrior; the two EOR'd ones are for the file as it is. Accolade Comics, Gemstone Healer and Power at Sea have
    // it too, and Teenage Mutant Ninja Turtles its sending of the drive code with another transfer. The count of
    // the bytes to the next SYNC is weak: The Halley Project has it alone, in another check
    id: 'pickell', name: "K. Pickell's sector loader (Test Drive, Accolade Comics, Gemstone Warrior)",
    how: "a sector loader: the C64 asks for sectors (read, write, or run code in the drive) and walks the directory and the files' chains itself. The start file loads over the zero page ($002b; Gemstone Warrior's from $0000): its bytes turn the KERNAL's load pointer to where the code is to be and put a jump into CHRGET. It asks the drive's ROM for $fffe with M-R (a 1541 answers $67), sends the drive code to $0400 with M-W, $22 bytes a command (in Test Drive each byte EOR $93, the LOAD token the file's own BASIC line leaves in $2f) and starts it with M-E. A bit a turn, with no timing: the sender pulls CLK for a 0 and DATA for a 1 and the other side answers on the other line. Before its first sector the drive code of Test Drive runs a check on track 21: it counts the bytes between the SYNC marks of block after block and goes on only when all are alike; the track has another ID than the disk's (error 29 in a D64), and the drive code reads it with the ID it finds there",
    signs: [
      { pat: pat('A9 FE 85 .. AD 00 DD 09 20 2C 00 DD 50 1D 30 F9 49 30 8D 00 DD 38 26 .. 2C 00 DD 10 FB 29 CF 8D 00 DD B0 E3'), role: 'resident', what: 'takes a byte from the drive, a bit a turn with no timing: the drive pulls CLK for a 0 and DATA for a 1, and the C64 answers on the other line' },
      { pat: pat('38 2A 85 .. AD 00 DD B0 15 09 10 2C 00 DD 10 FB 50 F9 8D 00 DD 29 CF 2C 00 DD 30 FB 10 13 09 20 2C 00 DD 10 FB 50 F9'), role: 'resident', what: "sends a byte to the drive the same way: CLK for a 0, DATA for a 1, then waits for the drive's answer on the other line" },
      { pat: pat('A0 00 B1 04 45 2F 20 D2 FF C8 CC .. .. D0 F3 20 CC FF C0 22 90'), role: 'install', what: "sends the drive code with M-W to $0400, each byte EOR the byte in $2f ($93, the LOAD token of the file's own BASIC line)" },
      { pat: pat('20 CC FF C0 22 90 1D A5 .. 18 69 22 85 .. A5 .. 69 00 85 .. A5 .. 18 69 22 85'), role: 'install', what: 'sends the drive code with M-W, $22 bytes a command, and starts it with M-E' },
      { pat: pat('AB B9 16 F8 23 83 31 9B 3A 96 BF 93 8B 43 68 1D 93 8B 3A 92 43 9D 31 91 3A 96 BF 93 8B 43 68 1D 93 8B 3A 97'), role: 'install', what: 'the drive code as the file keeps it, each byte EOR $93: its send of a byte' },
      { pat: pat('D9 03 8F 3A 9B 1E 93 8B 3A 92 B5 F8 BF 93 8B 43 68 3A 93 1E 93 8B 23'), role: 'install', what: 'the drive code as the file keeps it, each byte EOR $93: its take of a byte' },
      { pat: pat('58 A9 05 2D 00 18 F0 F9 20 .. .. 10 07 78 6C FC FF'), role: 'drivecode', what: 'code for the 1541 at $040a: it waits for the C64 and takes a command, a track and a sector (0 read, 1 write, 2 run the code sent; a negative byte resets the drive)' },
      { pat: pat('38 2A 85 6B B0 10 A2 08 A9 05 2C 00 18 D0 FB 8E 00 18 A9 01 D0 0E A2 02 A9 05 2C 00 18 D0 FB 8E 00 18 A9 04'), role: 'drivecode', what: "code for the 1541: it sends a byte, a bit a turn: CLK for a 0, DATA for a 1, and waits for the C64's answer on the other line" },
      { pat: pat('4A 90 1C A9 08 8D 00 18 A9 01 26 6B 2C 00 18 D0 FB A9 00 8D 00 18 B0'), role: 'drivecode', what: 'code for the 1541: it takes a byte from the C64 and answers each bit on the other line' },
      { pat: pat('B9 00 03 45 06 99 00 03 C8 D0 F5 A5 07 20 03 03'), role: 'drivecode', what: 'code for the 1541: it runs code the C64 sent: the 256 bytes, EOR the track byte, are called at $0303 with the sector byte in A' },
      { pat: pat('A9 15 85 06 A9 00 85 07 A9 B0 85 00 A5 00 30 FC A0 00 B9 .. .. 99 00 03 C8 D0 F7 A9 E0 85 00 A5 00 30 FC C9 01 D0 E1'), role: 'drivecode', what: "code for the 1541 at $0616, the check of track 21: it seeks the track, runs the count of the gaps there as a job and starts over until every block's gaps are alike" },
      { pat: pat('A0 00 84 0D AE 00 1C 10 10 50 FE B8 AD 01 1C EA EA EA C8 D0 EF E6 0D D0 EB 2C 01 1C B8 A6 0C 60'), role: 'drivecode', what: 'code for the 1541: it counts the bytes to the next SYNC', weak: true },
      { pat: pat('20 .. .. AD .. .. 20 .. .. AD .. .. 20 .. .. AD .. .. C9 00 F0 3D A0 00 8C'), role: 'resident', what: "asks the drive for a sector: the command (0 read, 1 write, 2 run code in the drive), the track and the sector, then the sector's 256 bytes with an EOR checksum", weak: true },
      { pat: pat('20 E4 FF 48 20 CC FF 68 C9 67 F0'), role: 'install', what: "asks for the drive's ROM at $fffe with M-R and goes on only if it is $67 (a 1541)", weak: true },
      { pat: pat('4D 2D 52 FE FF 01'), role: 'command', what: "drive command M-R $fffe: reads the drive's ROM (which drive it is)", weak: true },
    ],
  },
  {
    // Vampire's Empire (Magic Bytes, 1987): no fast loader. Every stage names the next as the DOS's last program
    // (PRGTRK $7e, PRGSEC $026f) and has the KERNAL LOAD "*"; the check is drive code in the directory sector 18/1
    // itself, run in the DOS's buffer. Only the boot is a file: the rest is for a memory dump
    id: 'magicbytes', name: "Vampire's Empire's disk protection (Magic Bytes)",
    how: "a copy protection, and files that are not in the directory. The directory's one file loads into the stack page and sets the DOS's last program (its track in $7e, its sector in $026f) with M-W, so that the next LOAD\"*\" takes a chain the directory does not name; each stage names the next the same way, and all loading is the KERNAL's. The check is drive code that lies in the directory sector 18/1 itself: once the directory has been read it is in the buffer at $0600, and M-E $0680 runs it with no code sent. It reads the raw data of sector 18/5 twice and goes on only when the two readings differ: weak bits, which a D64 cannot hold (the sector has a checksum error there), so from a D64 the drive stays in the check. A second entry ($0684) leaves the drive copying DATA to CLK, inverted, until ATN comes",
    signs: [
      { pat: pat('20 .. .. A2 05 BD .. .. 20 A8 FF CA 10 F7 20 AE FF 20 .. .. A2 06 BD .. .. 20 A8 FF CA 10 F7'), role: 'install', what: "sends two M-W commands from their ends: the DOS's last program (track $7e, sector $026f), so that LOAD\"*\" takes a chain that is not in the directory" },
      { pat: pat('A2 00 BD .. .. 20 A8 FF E8 E0 07 D0 F5 20 AE FF 20 .. .. A2 00 BD .. .. 20 A8 FF E8 E0 07 D0 F5 20 AE FF A2 08 A0 01 20 BA FF A9 01'), role: 'install', what: "names the next file: M-W of the DOS's last program (track $7e, sector $026f), then LOAD\"*\",8,1" },
      { pat: pat('A2 3F BD C0 06 9D 00 05 CA 10 F7 A9 12 85 0A A9 05 85 0B A9 E0 85 02 A5 02 C9 01 D0 FA 60'), role: 'drivecode', what: 'code for the 1541 at $06a0 (in the directory sector): it copies the check to $0500 and runs it as a job for sector 18/5' },
      { pat: pat('20 0A F5 A2 00 50 FE B8 AD 01 1C 9D 00 03 E8 10 F4 20 0A F5 A2 00 50 FE B8 AD 01 1C 9D 80 03 E8 10 F4 A2 00 BD 00 03 DD 80 03 D0 06 E8 10 F5 4C 11 05'), role: 'drivecode', what: 'code for the 1541, the check (it runs at $0500): reads the raw data of the sector twice and goes on only when the readings differ (weak bits)' },
      { pat: pat('AD 00 18 30 10 4A AD 00 18 29 F7 B0 02 09 08 8D 00 18 4C'), role: 'drivecode', what: 'code for the 1541 at $0688: it puts DATA, inverted, on CLK until ATN comes' },
      { pat: pat('01 02 6F 57 2D 4D'), role: 'command', what: "drive command M-W $026f, stored backwards: the sector of the DOS's last program", weak: true },
      { pat: pat('7E 00 01 .. .. 4D 2D 57 6F 02 01'), role: 'command', what: "drive commands M-W $007e and M-W $026f: the track and the sector of the DOS's last program", weak: true },
      { pat: pat('4D 2D 57 7E 00 01'), role: 'command', what: "drive command M-W $007e: the track of the DOS's last program", weak: true },
    ],
  },
  {
    // Data Duplication's protection (Football Manager 2 Expansion Kit; Licence to Kill and Dragon Spirit have the same
    // stored bytes): it names itself in both halves. The file 2 is kept EOR $40 and $c2, the bytes the boot's jump
    // goes through, and its drive code EOR $05 more: the signs are the file as it is, and the decoded code for a
    // memory dump
    id: 'datadup', name: "Data Duplication's disk protection (Football Manager 2 Expansion Kit, Licence to Kill, Dragon Spirit)", protection: true,
    how: "a copy protection (it names itself: DATA DUPLICATION DISK PROTECTION SYSTEM BY MIKE BROWN, and in its drive code PROTECTED AND DUPLICATED BY DATA DUPLICATION WRITTEN BY KEVIN PARKER). The file BOOT loads into the stack page, loads the file 2 with the KERNAL and jumps through ($01ff) into it, the vector's two bytes being the keys ($40, $c2) the file's pages are decoded with. The decoded code sends 256 bytes of drive code to $0500 with M-W (each byte EOR $05 on the way), runs it with M-E $0500 and reads the result with M-R $05b7. The drive code goes to track 36 and wants, after a SYNC, 256 bytes in a row that are the bit pattern 10101100 in any of its eight turns: a track with no sectors, which a D64 has not (a G64 has). Then the program's first file is loaded with the KERNAL. The directory is doctored: BLOCKS FREE., 2 and PROT! are the same file, and the block counts are 65535",
    signs: [
      { pat: pat('AF FF 01 A2 FF 87 02 AF 00 01 A2 FF 87 03 E8 80 2C 80 2C BD .. .. 45 02 80 2C 9D .. .. 80 2C BD .. .. 80 2C 45 03'), role: 'install', what: "decodes the protection's pages with the two bytes the boot left in $01ff and $0100 (illegal opcodes: lax, sax, nop #)" },
      { pat: pat('A9 .. 8D FF 01 A9 .. 8D 00 01 6C FF 01'), role: 'install', what: 'jumps into the protection through ($01ff): the 6502 takes the high byte from $0100, and the two bytes are the keys its code is decoded with' },
      { pat: pat('97 39 7F 6A C6 DB 0E 6B 37 D8 0E 91 37 DC 0E EC 37 D0 0E 52 37 D4 0E 0D 37 C8 0E A2 37 CC 0E 75 37 C0 0E 9E 37 C4 6E 38 A7 6E C7 A7'), role: 'install', what: "the drive code as the file keeps it (EOR $c2, and EOR $05 more as it is sent): its check of track 36's bytes" },
      { pat: pat('A0 00 B1 03 49 05 20 DD ED C8 C0 20 90 F4 20 FE ED'), role: 'install', what: "sends the drive code with M-W, $20 bytes a command, each byte EOR $05, through the KERNAL's inner serial routines" },
      { pat: pat('20 CF FF 8D .. .. 20 CC FF A9 01 20 C3 FF 20 E7 FF 60 4D 2D 52'), role: 'install', what: "reads the check's result from the drive with M-R $05b7 ($c2 when the disk passed)" },
      { pat: pat('A9 24 8D .. 05 A9 44 8D .. 05 20 .. 05 A9 12 8D .. 05 A9 86 8D .. 05 20 00 C1'), role: 'drivecode', what: 'code for the 1541 at $0500: it runs the check as a job on track 36, then a job that only brings the head back to track 18' },
      { pat: pat('AD 0C 1C 09 E0 8D 0C 1C A9 00 8D 03 1C A9 FF 8D .. .. 2C 00 1C 30 FB 2C 00 1C 30 FB 2C 00 1C 10 FB'), role: 'drivecode', what: 'code for the 1541, the job: read mode, then it waits for a SYNC and its end' },
      { pat: pat('50 FE B8 AD 01 1C C9 AC F0 1F C9 56 F0 1B C9 2B F0 17 C9 95 F0 13 C9 CA F0 0F C9 65 F0 0B C9 B2 F0 07 C9 59 F0 03 A9 FF 60 A9 00 60'), role: 'drivecode', what: "code for the 1541: the check of a byte of track 36: any turn of the bit pattern 10101100 ($ac, $56, $2b, $95, $ca, $65, $b2, $59); 256 in a row pass" },
      { pat: pat('44 41 54 41 20 44 55 50 4C 49 43 41 54 49 4F 4E 20 44 49 53 4B 20 50 52 4F 54 45 43 54 49 4F 4E'), role: 'text', what: 'its name, "DATA DUPLICATION DISK PROTECTION SYSTEM BY MIKE BROWN"', weak: true },
      { pat: pat('04 01 14 01 60 04 15 10 0C 09 03 01 14 09 0F 0E 60 04 09 13 0B 60 10 12 0F 14 05 03'), role: 'text', what: 'its name, DATA DUPLICATION DISK PROTECTION …, EOR $40 as the file keeps it', weak: true },
      { pat: pat('A9 01 8D 05 DD A9 81 8D 0D DD A9 11 8D 0E DD 80 40 A2 FE 9A'), role: 'install', what: 'starts a CIA 2 timer NMI with the NMI vector at an RTI: RESTORE is dead', weak: true },
      { pat: pat('4D 2D 52 B7 05'), role: 'command', what: "drive command M-R $05b7: the check's result", weak: true },
    ],
  },
  {
    // Westwood Associates' loader in SSI's Hillsfar (1989): read from the file WESTWOOD, which the boot BY loads to
    // $5000, and from the game's program CG0, which has the same routines. Its drive code is started by the DOS's
    // user commands (U3 jumps to $0500, U4 to $0503), so there is no M-E, and each pair of bits is a handshake on ATN
    // The same code is in BattleTech: The Crescent Hawk's Inception (files WESTWOOD, BOOT, CREATE, VERIFY) and Mars
    // Saga (LOADER, WA); Questron II (MAIN.OBJ, FRONT) has an earlier build with one piece of drive code, started
    // with U3 too, whose turns have no second handshake: it shares the split of a byte and the joining of the readings
    id: 'westwood', name: "Westwood's disk loader (Questron II, BattleTech, Mars Saga, Hillsfar)",
    how: "Westwood Associates' loader of 1988-89, in the games it wrote for other publishers: BattleTech: The Crescent Hawk's Inception, Mars Saga and Hillsfar (whose boot loads a file named WESTWOOD; the game's program has the same routines), and an earlier build with one piece of drive code in Questron II. What follows is Hillsfar's build. It sends two pieces of drive code with M-W commands of 32 bytes through LISTEN and CIOUT: seven to $0500 and five to $0400. No M-E starts them: the DOS's user commands do, as U3 jumps to $0500 and U4 to $0503, where the code has a jump table (U6, $0509, ends it). For a file by its name the C64 writes the 16 name bytes to $0407 with M-W and sends U4: the drive code reads the directory from 18/1 on, leaves the file's first track and sector in $0300/$0301 and answers on the bus (CLK and DATA pulled: found; CLK alone: no such file). A chain can also be asked for by its track and sector, which the C64 then writes to $0300 and $0301 with two M-W commands of one byte. U3 sends the chain: each sector is read by the DOS as a job ($80, three tries, the header's ID taken after a wrong one) and all its 256 bytes are sent, the link first (of the last sector only as far as its last byte; a track of $ff is an error, with its number as the sector). A byte goes in four turns of two bits on CLK and DATA, and each turn is a handshake on ATN: the C64 pulls ATN, the drive lets the lines go, the C64 lets ATN go, the drive puts the two bits out, the C64 reads $dd00 after a short wait and pulls ATN again, and the drive pulls both lines until ATN is let go. The C64 turns the sprites off for a load and stores the bytes where its caller points ($fb/$fc), with or without the file's load address. After the chain the drive code runs the DOS's own start-up of its buffer and channel tables ($eb4b-$ebc1, copied to $0300) and goes back to the idle loop ($ebe7); it stays in the drive for the next file",
    signs: [
      // the pieces of drive code from their starts, first, so that each is one part with where it runs: a lead for each
      // build (Hillsfar's, which Mars Saga and BattleTech's BOOT have too; BattleTech's WESTWOOD; its CREATE and VERIFY;
      // Questron II's MAIN.OBJ; its FRONT), the code for $0500 and then the code for $0400, which lies right after it
      { pat: pat('18 90 09 4C 00 04 4C 04 04 18 90 46 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it (a jump table: U4 and U5 go on to $0400, U6 ends), as BattleTech's WESTWOOD has it: it reads the sector whose track and sector are in $0300/$0301 as a job (five tries), sends its bytes two bits a turn with a handshake on ATN, follows the link and returns to the DOS after the chain", span: [0, 0xb3] },
      { pat: pat('18 90 0C 4C 00 04 4C 00 04 18 90 4D 18 90 3E 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it (a jump table of five: U4 and U5 go on to $0400, which writes a sector), as BattleTech's CREATE and VERIFY have it: it reads the sector whose track and sector are in $0300/$0301 as a job, sends its 256 bytes two bits a turn with a handshake on ATN, then runs the DOS's start-up of its tables and goes back to the idle loop", span: [0, 0xbf] },
      { pat: pat('78 A9 00 85 85 AD 00 1C 09 08 8D 00 1C A9 .. 8D 00 03 A9 .. 8D 01 03 AD 01 03 85 07'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it, as Questron II's MAIN.OBJ has it (the C64 sends it anew for each chain, with the track and sector written into it): it turns the LED on, reads each sector as a job, sends its bytes two bits a turn, each after ATN, and follows the link", span: [0, 0xa7] },
      { pat: pat('78 A9 00 85 85 F0 01 00 20 18 C1 A9 00 F0 09 AD 00 03 D0 0E A9 07 D0'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it, as Questron II's FRONT has it (the track and sector are in the code, or in $0300/$0301 when the C64 has set its flag): it reads each sector as a job, sends its bytes two bits a turn, each after ATN, and follows the link", span: [0, 0xc7] },
      { pat: pat('18 90 09 4C 00 04 4C 04 04 18 90 4A 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it (a jump table: U4 and U5 go on to $0400, U6 ends): it reads the sector whose track and sector are in $0300/$0301 as a job, sends its bytes two bits a turn with a handshake on ATN, follows the link and, after the chain, runs the DOS's start-up of its tables and goes back to the idle loop", span: [0, 0xcb] },
      { pat: pat('78 18 90 14 18 90 66 .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. A9 10 8D 00 18 A9 12 8D 00 03 A9 01 8D 01 03'), role: 'drivecode', what: "code for the 1541 at $0400, where the DOS's U4 starts it through $0503 (the file's name is at $0407): it reads the directory from 18/1 on, looks for the name and leaves the file's first track and sector in $0300/$0301; CLK and DATA pulled say the file is there, CLK alone that it is not", span: [0, 0x9d], apart: true },
      { pat: pat('78 18 90 14 18 90 64 .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. A9 10 8D 00 18 A9 12 8D 00 03 A9 01 8D 01 03'), role: 'drivecode', what: "code for the 1541 at $0400, where the DOS's U4 starts it through $0503 (the file's name is at $0407), as BattleTech's WESTWOOD has it: it reads the directory from 18/1 on, looks for the name and leaves the file's first track and sector in $0300/$0301; CLK and DATA pulled say the file is there, CLK alone that it is not", span: [0, 0xa0], apart: true },
      { pat: pat('78 AD FE 04 F0 20 85 06 AD FF 04 85 07 20 18 C1 A2 03 A9 90 85 00 58 A5 00 30 FC'), role: 'drivecode', what: "code for the 1541 at $0400, where the DOS's U4 or U5 starts it through the jump table, as BattleTech's CREATE and VERIFY have it: it writes the buffer at $0300 to the track and sector in $04fe/$04ff as a job ($90, three tries) and ends through $0509", span: [0, 0x29], apart: true },
      { pat: pat('A2 03 2C 00 18 10 FB A9 10 8D 00 18 BD .. .. 29 0F 2C 00 18 30 FB 8D 00 18 2C 00 18 10 FB A9 0F 8D 00 18 2C 00 18 30 FB CA 10 D7'), role: 'drivecode', what: 'code for the 1541: it sends a byte in four turns: waits for ATN, lets the lines go, waits for ATN to go, puts two bits on CLK and DATA, waits for ATN again and pulls both lines' },
      { pat: pat('AA 4A 4A 4A 8D .. .. 4A 8D .. .. 8A 8D .. .. 0A 8D .. .. A2 03 2C 00 18'), role: 'drivecode', what: 'code for the 1541: it splits a byte into the four pairs of bits it sends (the byte shifted right three and four times, as it is, and shifted left)' },
      { pat: pat('A2 76 BD 4B EB 9D 00 03 CA 10 F7 A9 60 8D 77 03 20 00 03 4C E7 EB'), role: 'drivecode', what: "code for the 1541, its end: it copies the DOS's start-up of its buffer and channel tables ($eb4b-$ebc1) to $0300, puts an RTS after it, runs it and jumps to the DOS's idle loop ($ebe7)" },
      { pat: pat('BD 07 04 D0 0D E0 10 F0 12 B9 05 03 C9 A0 D0 .. F0 09 D9 05 03 D0 .. C8 E8 D0 E5'), role: 'drivecode', what: 'code for the 1541: it compares the name at $0407 (ended by a 0, or 16 bytes) with a directory entry, which may only have padding ($a0) after it' },
      { pat: pat('A9 .. 8D 00 DD AD 00 DD 10 FB A9 .. 8D 00 DD A9 01 38 E9 01 10 FC AD 00 DD 9D .. .. AD .. .. 8D 00 DD AD 00 DD 30 FB AD .. .. 8D 00 DD CA 10 D0'), role: 'resident', what: 'receives a byte in four turns: pulls ATN, waits for the drive to let DATA go, lets ATN go, reads CLK and DATA from $dd00 after a short wait, pulls ATN again and waits for the drive to pull DATA' },
      { pat: pat('AD .. .. 0A 90 02 09 20 29 A0 8D .. .. AD .. .. 10 02 09 10 29 50 0D .. .. 8D'), role: 'resident', what: 'puts the four readings of $dd00 together to a byte (asl / bcc / ora #$20 / and #$a0, then bpl / ora #$10 / and #$50 … eor #$ff)' },
      { pat: pat('18 69 33 8D .. .. 20 .. .. A9 55 20 A8 FF A9 33 20 A8 FF'), role: 'install', what: "starts the drive code with one of the DOS's user commands, U and the digit 3 + A: U3 (jmp $0500) sends a chain, U4 (jmp $0503) looks for a file" },
      { pat: pat('A9 .. 85 FB A9 .. 85 FC A0 00 A2 05 A9 .. 20 .. .. A9 .. 85 FB A9 .. 85 FC A0 00 A2 04 A9 .. 20 .. .. 60'), role: 'install', what: 'sends the two pieces of drive code with M-W commands of 32 bytes: first those to $0500 (seven in Hillsfar), then those to $0400 (five)' },
      { pat: pat('A9 11 8D .. .. A2 04 A0 07 20'), role: 'install', what: "loads a file by its name: M-W of the 16 name bytes to $0407, U4 to have the drive look for it, then U3 to have its chain sent", weak: true },
      { pat: pat('AD 00 DD 29 C0 F0 06 C9 80 F0 05 D0 F3'), role: 'resident', what: "waits for the drive's answer to a name: CLK and DATA pulled when the file is there, CLK alone when it is not", weak: true },
      { pat: pat('4D 2D 57 00 05 20'), role: 'command', what: 'drive command M-W $0500 with 32 bytes: the loader changes its address and length as it sends', weak: true },
    ],
  },
  {
    // The loader of Project Space Station (file TITLE), Sentinel Worlds I: Future Magic, and Konami's Blades of Steel,
    // Double Dribble and The Simpsons Arcade Game (file TT), read from those files: a bootstrap in the drive's stack
    // page takes the main drive code over the bus, and each title has a build of its own of that code. Who wrote it is
    // not known, so it is named by what it does. Its receive (the raster table, the four reads, the table of 256
    // bytes) and its drive's send are Interplay's sector loader's too, the two-bit send to the drive is Double
    // Dragon's and Terrorpods', the wait for CLK Mag Max's, Cobra's and Gauntlet II's: all weak. Double Dribble's files have the
    // C64's side only (the boot that installed it is not on the copies), and Blades of Steel's boot keeps the code
    // with its runs of equal bytes squeezed, so only the stretches between them are found there
    id: 'stackboot', name: "A loader started in the drive's stack page (Project Space Station, Sentinel Worlds I, Blades of Steel, Double Dribble, The Simpsons)",
    how: "a fast loader whose drive code starts in the 1541's stack page. The C64 waits until no device holds CLK or DATA, sends a bootstrap to $0180 with M-W commands of 25 bytes and starts it with M-E $01a9. The bootstrap takes bytes from the C64, a bit on DATA at each edge of CLK (ATN ends it: pla / pla / rts, back to the DOS), and so receives the drive's main code: a page to $0500 in Project Space Station, two pages, a byte for each in turn, to $0400 and $0500 in Blades of Steel and The Simpsons, four to $0400-$07ff in Sentinel Worlds I. The main code stays until the drive is reset and serves requests. Project Space Station's takes a file's name and has the DOS open it ($c146), then follows the chain itself. Blades of Steel's and The Simpsons' read the directory once and keep the first track and sector of the files whose names start with the pairs of letters in their table, in the table's order, so a request is a file's number; in The Simpsons a second byte follows it: the character the disk's ID must end with (the disk's side), or with bit 7 set a track and a sector that follow, bit 0 then telling a read from a write of the bytes sent after it, and 0 has the drive take new main code. Sentinel Worlds' has tables of a track, a sector, a length and an offset for each file's number, and its second byte is the disk's side too (0 resets the drive). Each sector is read as a job (ten tries, then a bump and ten more) and sent as a block, the count of its bytes and the bytes, two bits at a time on CLK and DATA; the C64 takes the first block's first two bytes as the load address unless its caller gave one, and a count of 0 ends the file. The C64 receives a byte with four reads of $dd00 (lda $dd00 / lsr / lsr / eor $dd00), which it starts by letting DATA go on a raster line that its table allows: the later builds make the table from $d011's vertical scroll and the Y positions of the sprites that are on, so the screen and the sprites stay on while it loads. The receive and the drive's send are also in Interplay's sector loader; who wrote this one is not known",
    signs: [
      // the bootstrap from its start, first, so that it is one part with where it runs: a lead for each number of pages
      // it takes (one in Project Space Station, two in Blades of Steel and The Simpsons, four in Sentinel Worlds)
      { pat: pat(STACK_BOOT + ' 05 E8 D0 F7 E8 86 1C 4C 00 05'), role: 'drivecode', what: "code for the 1541 at $0180, in its stack page, where four M-W commands of 25 bytes put it: the routine at $0180 takes a byte from the C64, a bit on DATA at each edge of CLK (ATN ends it: pla / pla / rts), and M-E starts the code at $01a9, which takes the 256 bytes of the main drive code to $0500 and jumps there", span: [0, 0x4a] },
      { pat: pat(STACK_BOOT + ' 04 20 80 01 9D 00 05 E8 D0 F1 4C .. 04'), role: 'drivecode', what: "code for the 1541 at $0180, in its stack page, where M-W commands of 25 bytes put it: the routine at $0180 takes a byte from the C64, a bit on DATA at each edge of CLK (ATN ends it: pla / pla / rts), and M-E starts the code at $01a9, which takes the two pages of the main drive code, a byte for each in turn, to $0400 and $0500 and jumps into it", span: [0, 0x4d] },
      { pat: pat(STACK_BOOT + ' 04 20 80 01 9D 00 05 20 80 01 9D 00 06 20 80 01 9D 00 07 E8 D0 E5'), role: 'drivecode', what: "code for the 1541 at $0180, in its stack page, where M-W commands of 25 bytes put it: the routine at $0180 takes a byte from the C64, a bit on DATA at each edge of CLK (ATN ends it: pla / pla / rts), and M-E starts the code at $01a9, which takes the four pages of the main drive code, a byte for each in turn, to $0400-$07ff, stops the motor and jumps into it", span: [0, 0x69] },
      // the main drive code from its start, a lead for each build: it lies right after the bootstrap in the files
      { pat: pat(STACK_MAIN + ' A5 23 30 07 C5 17 F0 11 4C .. 04'), role: 'drivecode', what: "code for the 1541 at $0400, two pages, as The Simpsons has it: it reads the directory once and keeps the first track and sector of each file whose name starts with one of the pairs of letters in its table; a request is a file's number and a second byte (the character the disk's ID must end with; with bit 7 set a track and a sector follow, and bit 0 clear writes the bytes sent after them; 0 takes new drive code), and it reads each sector of the chain as a job (ten tries) and sends the count of its bytes and the bytes, two bits at a time on CLK and DATA", span: [0, 0x200], apart: true },
      { pat: pat(STACK_MAIN + ' AE 01 03 86 07 AD 00 03 85 06'), role: 'drivecode', what: "code for the 1541 at $0400, two pages, as Blades of Steel has it: it reads the directory once and keeps the first track and sector of each file whose name starts with one of the pairs of letters in its table; a request is a file's number, and it reads each sector of the chain as a job (ten tries) and sends the count of its bytes and the bytes, two bits at a time on CLK and DATA", span: [0, 0x200], apart: true },
      { pat: pat(STACK_MAIN + ' A5 23 C5 17 F0 03 4C .. 04'), role: 'drivecode', what: "code for the 1541 at $0400, four pages, as Sentinel Worlds I has it: a request is a file's number and the character the disk's ID must end with (0 resets the drive); its tables give a track, a sector, a length and an offset for each file, and it reads each sector as a job (ten tries) and sends the count of its bytes and the bytes, two bits at a time on CLK and DATA", span: [0, 0x3fe], apart: true },
      { pat: pat('20 80 01 AA 86 A3 38 B0 06 20 80 01 9D 00 02 CA 10 F7 A9 08 8D 00 18 AD 00 1C 09 08 8D 00 1C'), role: 'drivecode', what: "code for the 1541 at $0500, a page, as Project Space Station has it: it takes a file's name from the C64 into the DOS's command buffer, has the DOS open the file ($c146) and sends the sector it read, the count of its bytes and the bytes, two bits at a time on CLK and DATA; then it reads each sector of the chain as a job itself", span: [0, 0xee], apart: true },
      { pat: pat('BD 00 03|06 C9 82 D0 .. BD 03 03|06 D9 .. .. D0 .. BD 04 03|06 D9 .. .. D0 .. BD 01 03|06 99 .. .. BD 02 03|06 99'), role: 'drivecode', what: "code for the 1541: it goes through a sector of the directory and, for each closed PRG whose name starts with the next pair of letters in its table, keeps the file's first track and sector" },
      { pat: pat('20 80 01 85 1B 0A A8 B9 .. .. 85 06 B9 .. .. 85 07 20 80 01 D0'), role: 'drivecode', what: "code for the 1541: it takes a request, a file's number (its first track and sector come from the table the directory gave) and a second byte, which is 0 when new drive code follows" },
      { pat: pat('A9 01 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte, waiting for the C64 to let DATA go, then two bits at a time on DATA and CLK', weak: true },
      // the C64's side: the installer
      { pat: pat('A2 00 AD 00 DD 85 90 0A 0A 45 90 49 C0 29 C0 F0 09 88 D0 EE CA D0 EB 4C'), role: 'install', what: 'waits for the bus before it installs: reads $dd00 until CLK and DATA read as the C64 itself drives them (asl / asl / eor / eor #$c0 / and #$c0), so no device holds either, and gives up after some 65000 tries' },
      { pat: pat('A9 4D 20 A8 FF A9 2D 20 A8 FF A9 57 20 A8 FF A5 AE 38 ED .. .. 08 18 20 A8 FF 28 A5 AF ED .. .. 18 20 A8 FF A9 19 20 A8 FF'), role: 'install', what: "sends an M-W command for 25 bytes of the bootstrap: the drive's address is the C64's pointer ($ae/$af) less a constant, so that the bytes land from $0180 on" },
      { pat: pat('4D 2D 57 80 01 19 4D 2D 57 99 01 19 4D 2D 57 B2 01 19 4D 2D 57 CB 01 19'), role: 'command', what: 'drive commands M-W $0180, $0199, $01b2 and $01cb, 25 bytes each: the bootstrap goes into the stack page in four pieces' },
      { pat: pat('4D 2D 45 A9 01 0D'), role: 'command', what: 'drive command M-E $01a9: starts the bootstrap in the stack page' },
      // the C64's side: what the program keeps
      { pat: pat('20 .. .. 2C|8D .. .. 20 .. .. 2C|8D .. .. CA CA 8E .. .. A2 00 20 .. .. 9D .. .. E8 E0 .. D0 F5 8A 18 6D .. .. 8D .. .. 90 03 EE'), role: 'resident', what: "loads a file: a block is the count of its bytes and the bytes; the first block's first two are the load address (stored, or passed over when the caller gave one: the instruction is patched to a BIT), the rest go where the address says, and a count of 0 ends the file" },
      { pat: pat('A2 0F BD .. .. 2D 15 D0 F0 .. BC 00 D0 86 .. BD .. .. 2D 17 D0 F0 03 A2 2A'), role: 'resident', what: 'makes the table of raster lines a byte may start on: for each sprite that is on ($d015) the 21 lines from its Y position, 42 when it is doubled in height ($d017), are taken out, so that no sprite comes in the way of the four reads' },
      { pat: pat('AD 00 DD 4A 4A 29 03 4D 00 DD 29 0F 49 FF 85 .. 60'), role: 'resident', what: "works out the byte the receive's four reads are EORed with at the end, from the low bits of $dd00 (lda $dd00 / lsr / lsr / and #$03 / eor $dd00 / and #$0f / eor #$ff): the VIC bank and the lines the C64 drives, so that only the drive's bits are left" },
      { pat: pat('AD 00 DD 29 0F 09 10 46 .. 90 02 09 20 8D 00 DD'), role: 'resident', what: 'sends two bits to the drive: a bit on DATA with CLK pulled, the next with CLK let go (lsr / bcc / ora #$20)', weak: true },
      { pat: pat('85 .. 20 .. .. 20 .. .. 20 .. .. 20 .. .. AD 00 DD 29 0F 09 20 8D 00 DD 60'), role: 'resident', what: 'sends a byte to the drive, two bits four times, and pulls DATA after it', weak: true },
      { pat: pat('AC 12 D0 B1 .. F0 .. 2D 00 DD 8D 00 DD 09 20 A8'), role: 'resident', what: 'receives a byte: waits for a raster line that its table allows and lets DATA go, then reads the serial bus four times (lda $dd00 / lsr / lsr / eor $dd00)', weak: true },
      { pat: pat('AC 12 D0 B9 .. .. F0 .. 2D 00 DD 8D 00 DD 09 20 A8'), role: 'resident', what: 'receives a byte: waits for a raster line that its table allows (the table at a set place, as Double Dribble has it) and lets DATA go, then reads the serial bus four times (lda $dd00 / lsr / lsr / eor $dd00)', weak: true },
      { pat: pat('4D 00 DD 8C 00 DD 45 .. A8 B9 .. .. 60'), role: 'resident', what: "the receive's end: DATA pulled again, the four reads EORed with the byte for the bus at rest and put in their places with a table of 256 bytes", weak: true },
      { pat: pat('A9 40 2C 00 DD F0 FB A9 7F 4A B0 FD'), role: 'resident', what: 'waits for the drive to let CLK go, then a short while (lda #$7f / lsr / bcs)', weak: true },
      { pat: pat('AD 11 D0 29 07 49 07 18 69 .. 85 .. A9 .. 69 00 85'), role: 'resident', what: "points at the table of raster lines by the screen's vertical scroll ($d011), so that the lines just before a badline are the ones left out", weak: true },
    ],
  },
  {
    // FLOAD: read from Jingle Disk's FLOAD3.EXE ($c900-$cc1f; Thoughtware), which the disk's programs call. Advance to
    // Boardwalk has the same loader inside its packed program (at $2c01 once unpacked, with other zero page bytes),
    // and the sectors of Duck Tales' first disk still hold it. The two transfer routines are also in Infocom's later
    // interpreters (Ballyhoo, Leather Goddesses of Phobos, The Hitchhiker's Guide to the Galaxy …), whose drive side is
    // a sector of the story disk (1/1, read into the buffer with U1 and started with U3 as here), so they are weak;
    // Racing Destruction Set has the send. Who wrote it is not known: it is named by Jingle Disk's file
    id: 'fload', name: 'FLOAD (Jingle Disk, Advance to Boardwalk)',
    how: "a sector loader with its drive code in one of the DOS's own buffers, called with a file's first track and sector in X and Y. It opens the command channel and a buffer (\"#2\" on channel 2: the buffer at $0500), sets the buffer's pointer to its start with B-P: 2 0, writes the first 256 bytes of the drive code through the channel, so that they are in the buffer, sends the 31 bytes that are left to $0600 with M-W and starts the code with U3, the DOS's jump to $0500. A request is three bytes: 1, the track and the sector. The drive answers with the job's status (1 when the sector was read) and the sector's 256 bytes, and meanwhile reads the sector the link names, so that the next sector of a chain is ready when it is asked for (five tries each). The C64 follows the chain itself: it passes over the first two bytes of the first sector (Advance to Boardwalk's build takes them as the address to store at), stores 252 and then 254 bytes a sector through its pointer, the last sector as far as its count, and ends by sending 0, with which the drive code returns to the DOS. A bit goes on DATA for each pull of CLK by the C64, with a handshake on DATA before each byte and, when the C64 sends, before each bit: no timing but the C64's short wait for a bit, so the screen and the interrupts stay on. Infocom's later interpreters (Ballyhoo, Leather Goddesses of Phobos …) have the same two transfer routines, with a smaller drive side that U1 reads from sector 1/1 of the story disk; who wrote the loader is not known, and it is named by Jingle Disk's file, FLOAD3.EXE",
    signs: [
      // the drive code from its start, first, so that it is one part with where it runs
      { pat: pat('A9 00 85 B5 A9 10 8D 00 18 20 91 05 58 C9 01 F0 01 60 20 91 05 85 B7 20 91 05 85 B8 C5 B6 D0 .. A5 B7 C5 B5 D0'), role: 'drivecode', what: "code for the 1541 at $0500, where the DOS's U3 starts it (its last 10 bytes are at $0600): it takes a request (1, a track and a sector; anything else returns to the DOS), reads the sector as a job on the buffer at $0400 (five tries) unless it is the one it has read ahead, copies it to $0300, starts the read of the sector its link names, and sends the job's status and the 256 bytes, a bit on DATA for each pull of the C64's CLK", span: [0, 0x10a] },
      { pat: pat('BD 00 04 9D 00 03 E8 D0 F7 AD 00 03 85 B5 F0 11 85 08 AD 01 03 85 B6 85 09 A9 05 85 BC A9 80 85 01'), role: 'drivecode', what: 'code for the 1541: it copies the sector it read from $0400 to $0300 and starts the read of the sector the link names (a job on the buffer at $0400, five tries), which it then has ready for the next request' },
      { pat: pat('A9 80 85 B9 20 80 05 A8 29 04 F0 F8 78 98 09 02 8D 00 18 20 89 05 AD 00 18 29 FD 8D 00 18'), role: 'drivecode', what: "code for the 1541: it takes a byte of a request, answering the C64's pull of CLK on DATA and then taking a bit from DATA at each pull" },
      { pat: pat('98 46 B9 90 02 09 02 8D 00 18 AD 00 18 A8 29 04 D0 F8 98 29 FD 8D 00 18 CA D0 DD 58 60'), role: 'drivecode', what: "code for the 1541: it sends a byte, a bit on DATA at each pull of the C64's CLK (lsr $b9 / bcc / ora #$02), let go when CLK is" },
      { pat: pat('A0 05 B9 .. .. 20 D2 FF 88 10 F7 A0 00 B9 .. .. 20 D2 FF C8 CC .. .. D0 F4 20 CC FF A2 0F 20 C9 FF A9 55 20 D2 FF A9 33 20 D2 FF'), role: 'install', what: "sends the end of the drive code and starts it: the M-W command from its table, backwards, the bytes for $0600, and U3, the DOS's jump to $0500, where the buffer has the first 256 bytes" },
      { pat: pat('A9 01 20 .. .. A5 .. 20 .. .. A5 .. 20 .. .. 20 .. .. 85 .. 20 .. .. 85 .. 20 .. .. 85'), role: 'resident', what: "asks for a sector: sends 1, the track and the sector, and takes the job's status and the sector's first two bytes, the link" },
      { pat: pat('A6 .. D0 0A AA A5 .. 49 FF C5 .. B0 05 8A A0 00 91 .. E6 .. D0 02 E6 .. C6 .. D0'), role: 'resident', what: "stores a sector's bytes through its pointer: all of them when the link has a track, and of the last sector only as many as the link counts" },
      { pat: pat('23 32 42 2D 50 3A 20 32 20 30 00'), role: 'command', what: 'the name of its buffer, #2, and the drive command B-P: 2 0, which sets the buffer\'s pointer to its start before the drive code is written into it' },
      { pat: pat('A9 80 85 .. AD 00 DD 09 10 8D 00 DD AD 00 DD A8 29 80 D0 F8 98 29 EF|EC 8D 00 DD AD 00 DD A8 29 80 F0 F8 98 09 10 8D 00 DD A2 07 CA D0 FD AD 00 DD A8 29 EF|EC 8D 00 DD 98 0A 66 .. 90 E6 A5 .. 49 FF 60'), role: 'resident', what: 'receives a byte: a handshake (CLK pulled until the drive pulls DATA, let go until it lets DATA go), then eight times CLK pulled, a short wait (ldx #$07 / dex / bne), the bit read from DATA and CLK let go; the byte is inverted at the end', weak: true },
      { pat: pat('85 .. A2 08 20 .. .. 20 .. .. 29 80 D0 F9 20 .. .. 20 .. .. A8 29 80 F0 F8 98 09 10 46 .. 90 02 09 20 8D 00 DD A0 07 88 D0 FD 20 .. .. CA D0 D4 60'), role: 'resident', what: 'sends a byte to the drive: for each bit CLK pulled until the drive pulls DATA, both let go until it lets DATA go, then the bit on DATA with CLK pulled for a short while', weak: true },
      { pat: pat('1F 06 00 57 2D 4D'), role: 'command', what: 'drive command M-W $0600 with 31 bytes, stored backwards: the end of the drive code, which the buffer of 256 bytes has no room for', weak: true },
    ],
  },
  {
    // Para-Protect V2 (Paranoid, 1987-88) on System 3's, Elite's, Electra's, Digital Integration's, Screen 7's and
    // DataByte's disks: read from Bangkok Knights, Thundercats, Better Dead than Alien and the others run from their
    // G64s (spec 13.5o)
    id: 'paraprotect', name: 'Para-Protect (Paranoid)',
    how: "a copy protection and loader: the boot loads over LOAD's pointer at $AE/$AF and the STOP vector, so its own code decodes it a byte at a time as it loads, and has the drive read its code from track 18. A load is a request: a number of pages, a track and a sector (bit 7: the drive goes back to its DOS after it), sent with lda pages / ldx track / ldy sector / jmp $00b2 and $8e/$8f where the pages go, or by the stub in page 2 from a table (X the request). The drive takes the data block after each sector's header whatever its first byte and goes 8 sectors on (F-16 Combat Pilot: 1), to the next track's sector 0 when it comes round to 0; the C64 gets two bits at a time, waiting for a line that is not just before a badline, and stores the pages under the I/O",
    signs: [
      { pat: pat('78 BD .. 02 85 8F BD .. 02 48 BD .. 02 48 BC .. 02'), role: 'resident', what: 'its loader stub: the request X from a table (where the pages go, how many, the track, the sector), then the loader in the zero page at $00B2' },
      { pat: pat('2C 00 DD 10 FB 38 AD 12 D0 E9 31 90 06 29 07 C9 02 90 F2 A5 90'), role: 'resident', what: 'receives a byte: waits for the drive, then for a line that is not just before a badline, lets DATA go and reads the bus four times' },
      { pat: pat('85 1F 2C 00 DD 10 FB 4A 4A 4A 4A AA 38 AD 12 D0 E9 31'), role: 'resident', what: 'sends a byte of a request to the drive, a nibble at a time from a table, on a line that is not just before a badline' },
      { pat: pat('20 4B F2 BD .. .. 85 C2 18 A5 .. 69 .. C5 C2'), role: 'drivecode', what: 'code for the 1541: after each sector it goes on by a step, with a table of its own of the sectors a track has by speed zone' },
      { pat: pat('A5 0A 20 4B F2 85 C2 18 A5 0B 69 08 C5 C2'), role: 'drivecode', what: "code for the 1541: after each sector it goes 8 on, with the DOS's sectors a track" },
      { pat: pat('A5 AF C9 03 D0 0D A5 AE C9 3B D0 07'), role: 'resident', what: "the boot's STOP-vector code, which LOAD calls before every byte: when the pointer reaches $033B it moves the vector to the code that decodes the bytes as they come in" },
      { pat: pat('D0 41 52 41 2D D0 52 4F 54 45 43 54'), role: 'text', what: 'its name, "Para-Protect"', weak: true },
    ],
  },
  {
    // Disk-Speed (Morse Technology Ltd, 1985-86) on Firebird's Elite and Digital Integration's Fighter Pilot: read from
    // their G64s and run in VICE (spec 13.5p, docs/diskspeed.md). The boot decodes itself first, so these are found in
    // what it decodes (Sindri's layer 1)
    id: 'diskspeed', name: 'Disk-Speed (Morse Technology)',
    how: "a copy protection and loader: the boot loads over the KERNAL's vectors at $0308, decodes itself and sends B-E 2 0 14 0, so the DOS runs 14/0 from buffer 2; that code has the DOS read 14/3 and 14/14, whose wrong checksums give the job status $05, the key it EORs the next stage with (36/11 and 36/1, which it reads itself). That stage reads a table from 14/4 (the files' load addresses, sizes and checksums, where the program starts, their names) and sends it and the files from 14/15 on, 11 sectors on each time, the next track down at sector 0, every byte inverted on the disk; it calls itself at $2303 and $234E, the 1541's RAM mirror. The C64 gets two bits at a time on CLK and DATA, 128 bytes a turn into $0680, checks each file's sum and starts the program with an RTS",
    signs: [
      { pat: pat('A9 27 8D 00 DD 2C 00 DD 50 FB A9 03 8D 00 DD A2 07 CA 10 FD'), role: 'resident', what: 'receives a byte: lets the lines go, waits for the drive on CLK, pulls CLK, waits and reads CLK and DATA four times' },
      { pat: pat('A0 80 A9 27 8D 00 DD 2C 00 DD 50 FB A9 03 8D 00 DD A2 0A CA D0 FD'), role: 'resident', what: 'receives 128 bytes of a sector into $0680-$06FF, two bits at a time, the border flashing' },
      { pat: pat('20 00 04 85 BE 20 00 04 85 FB 20 00 04 85 FC'), role: 'resident', what: "takes the loader's table: the number of files, then each file's load address, size and checksum" },
      { pat: pat('A9 08 20 0C ED A9 F2 20 B9 ED A9 23 20 DD ED'), role: 'install', what: 'opens buffer 2 in the drive (OPEN 2,8,2,"#2") for the drive code' },
      { pat: pat('42 2D 45 20 32 20 30 20 31 34 20 30'), role: 'command', what: 'drive command B-E 2 0 14 0: the DOS reads 14/0 into buffer 2 and runs it', weak: true },
    ],
    text: 'DISK-SPEED',
  },
  {
    // The copy protection of US Gold's disks 1986-90 (its own games and those it published for Sega, Lucasfilm, Data
    // East and Capcom, its labels Americana and All American Adventures; Gremlin's and Ocean's Miami Vice have it too):
    // the DOS runs sector 5/5. Read from the boot files and from the stages as they ran in Sindri (Italy 1990, Indiana
    // Jones and the Last Crusade, Gauntlet, Warriors of Ras). On the disk only the boot's first 56 bytes and the first
    // 15 of the drive's sectors are plain; the stage that talks to the drive is found where a crack kept it decrypted
    // (1943, Black Tiger, Strider). Who made it is not known: it is named by the disks it is on
    id: 'usgold-protection', name: "US Gold's disk protection (B-E:2 0 5 5)", protection: true,
    how: "a copy protection, not a loader: the boot file (3 blocks) loads over BASIC's vector at $0302, so it starts as LOAD ends. It copies the KERNAL to the RAM under it and decrypts itself stage by stage, the first with its own first 56 bytes as the key, the next with the return address its own call left on the stack, so a boot that is changed or moved decrypts to nothing. The last stage, at $1000, opens the drive's buffers 0 and 1 (\"#0\", \"#1\") and sends B-E:2 0 5 5: the DOS reads sector 5/5 into buffer 0 and runs it at $0300. That code decrypts itself with the DOS's two block markers ($38 eor $39), has the DOS read sector 3/0 into buffer 1, decrypts it and runs it - the check - and then has the DOS read the C64's next stage into buffer 1: sector 2/0 when the check passed, 5/7 when it did not. There are three checks, by the disk's age: a read of sector 22/10 that must give a checksum error (23 READ ERROR; Ollie's Follies, Warriors of Ras), which a D64 with error bytes holds; a byte $56 at a set place after the data block of sector 40/16, on a track past the 35 of a D64 (Gauntlet, Infiltrator, Miami Vice, Breakthru), which a G64 holds; and two reads of the bytes after the data block of sector 32/1 that must differ (bits that read differently each time; Out Run, Thunder Blade, Indiana Jones and the Last Crusade, Italy 1990), which no image holds as it is: the originals have 58 bits with no flux there, which the head reads as noise (Unpack puts them back on its drive's disk, so the boot runs from a D64 or a G64). The C64 sets the channel to the buffer's start with B-P:3 0, reads its 256 bytes, EORs each with the BRK vector's two bytes and jumps to them at $0330. 5/7's code fills the memory with spaces and resets the C64; 2/0's has the drive run the sectors 2/2 and on the same way, one a turn, and takes what each hands back as a page of the program's own loader, which it then starts",
    signs: [
      { pat: pat('A9 0B 8D 11 D0 A9 00 8D 20 D0 85 FB A0 00 B9 00 E0 99 00 E0 EE 40 03 EE 43 03 AD 43 03 D0 ED A0 37 AD 68 03 59 30 03 8D 68 03 88 10 F4 EE 52 03 EE 58 03 AD 58 03 D0 E7'), role: 'install', what: "the boot's plain start: blanks the screen, copies the KERNAL to the RAM under it and decrypts the rest of its page ($0368-$03FF), each byte EORed with all 56 bytes of this code; the stages after it are encrypted in the file" },
      { pat: pat('20 CF FF 4D 16 03 4D 17 03 99 .. .. C8 D0 F1'), role: 'install', what: "takes the next stage from the drive: the 256 bytes of buffer 1, each EORed with the BRK vector's two bytes ($0316, $0317); the drive read them from one sector when its check of the disk passed and from another when it did not" },
      { pat: pat('A0 0F B9 00 03 45 38 45 39 99 00 03 C8 D0 F3'), role: 'drivecode', what: "code for the 1541 at $0300: a sector the DOS runs after B-E; it decrypts the rest of itself with the DOS's two block markers ($38 eor $39, $0f after a good read), so what follows is encrypted here" },
      { pat: pat('42 2D 45 3A 32 20 30 20 30|31|32|33|34|35|36|37|38|39'), role: 'command', what: 'drive command B-E:2 0 and a track and sector: the DOS reads the sector into buffer 0 and runs it at $0300 (5/5 for the check, then 2/2 and on)', weak: true },
      { pat: pat('42 2D 50 3A 33 20 30'), role: 'command', what: 'drive command B-P:3 0: the next read of channel 3 starts at the first byte of buffer 1', weak: true },
    ],
  },
  {
    // Ocean's and Imagine's disk loader (1987-89): read from the loader files of Mag Max and Top Gun (the first
    // version) and of Rastan and Typhoon (the second, which the games keep too: "DAVE'S ROUTINES", "LAY"). The drive
    // code, the first version's send and receive and its LOAD are on other publishers' disks as well (Firebird's
    // "Software Turbo", Odin's Heartland, Europress' Fun School 4), so those count only with what is Ocean's own: the
    // boot file, the check of the protection's sector and the second version's send and receive
    id: 'oceandisk', name: "Ocean's disk loader (Ocean/Imagine)", claims: ['softwareturbo'],
    how: "a fast loader for the disk's own files, behind a copy protection: the boot file LOADER (1 block) loads over the KERNAL's vectors and starts through CHROUT's ($0326) as LOAD prints, then loads the loader file with the KERNAL. That file asks the DOS for sector 22/10 (U1:2,0,22,10), which has a read error on the original: an answer that starts with \"2\" lets the loader store with all of the RAM in ($30), anything else sends it into the stack page at $0150. A file is opened by its name, so that the DOS finds its first sector ($18/$19 in the drive); then the drive code goes to $0600 with M-W, 32 bytes at a time, and is started with M-E. It reads each sector of the file's chain (the DOS finds the header and decodes the GCR bytes it read) and sends all 256 bytes, the link first: a track of 0 ends the file, and the sector byte is then the number of the last byte. The C64 gets two bits at a time on CLK and DATA from code in the stack page, the border flashing, and stores from the file's load address or where LOAD was told. The first version (Mag Max, Top Gun) puts itself in the LOAD vector ($0330; a name that starts with $ goes to the KERNAL) and sends each byte inverted; the second (Rastan, Typhoon, The Untouchables) loads its picture and the game itself, sends each bit pair from a table, and the games keep it for their levels",
    signs: [
      { pat: pat('78 A9 37 85 01 A9 F1 8D 27 03 A9 CA 8D 26 03 A9 00 85 9D 58'), role: 'install', what: "the boot file LOADER: it loads over the KERNAL's vectors and starts through CHROUT's ($0326) as LOAD prints; it puts CHROUT back and loads the loader file with the KERNAL" },
      { pat: pat('C9 32 D0 07 A9 30 8D .. .. D0 08 A9 37 8D .. .. 4C 50 01'), role: 'install', what: 'the copy protection\'s check: the DOS has read the protection\'s sector (22/10; 1/5 on The Addams Family), which has a read error on the original; an answer that starts with "2" lets the loader store with all of the RAM in ($30), anything else sends it into the stack page at $0150' },
      { pat: pat('55 31 3A 32 2C 30 2C 32 32 2C 31 30'), role: 'command', what: 'drive command U1:2,0,22,10: the DOS reads sector 22/10 through channel 2, the sector with the read error that the copy protection checks', weak: true },
      // the drive code, 256 bytes sent to $0600: all of it first, so that it is one part (a routine found inside a part
      // is that part's); the second version's is Ocean's own, the first version's other publishers' too
      { pat: pat(OCEAN_DRIVE + ' ..'.repeat(0x80 - 36) + ' 85 85 86 82 AA 2C 00 18 10 FB A0 10 8C 00 18'), role: 'drivecode', what: "code for the 1541 at $0600 (the second version): a job that has the DOS find the sector's header ($f50a), reads the 325 GCR bytes itself, has the DOS decode them ($f8e0) and check the sum, sends the sector's 256 bytes, two bits at a time from a table, and goes on to the sector its link names; M-E starts it at $06cc with the file's first sector, which OPEN left at $18/$19", span: [0, 0xf3] },
      { pat: pat(OCEAN_DRIVE + ' ..'.repeat(0x86 - 36) + ' 85 85 2C 00 18 10 FB A9 10 8D 00 18'), role: 'drivecode', what: "code for the 1541 at $0600 (the first version): a job that has the DOS find the sector's header ($f50a), reads the 325 GCR bytes itself, has the DOS decode them ($f8e0) and check the sum, sends the sector's 256 bytes, two bits at a time (asl $85 / rol / asl), and goes on to the sector its link names; M-E starts it at $06d5 with the file's first sector, which OPEN left at $18/$19", span: [0, 0xfc], weak: true },
      // the drive code of a game's own copy, put together another way (The Untouchables)
      { pat: pat('2C 00 18 10 FB A0 10 8C 00 18 29 03 A8 B9 .. .. 2C 00 18 30 FB 8D 00 18'), role: 'drivecode', what: 'code for the 1541 (the second version): it sends a byte, two bits at a time from a table, when the C64 has let DATA go' },
      { pat: pat('20 00 C1 A5 18 A6 19 85 0C 86 0D 8D 00 03 8E 01 03 A9 E0 85 03 A5 03 30 FC C9 02 90 F4 C9 7F F0 03 4C 0A E6 4C 9E C1'), role: 'drivecode', what: "code for the 1541, where M-E starts it: the file's first track and sector, which OPEN left at $18/$19, go to the job ($e0 for the buffer at $0600); it runs the job again for each sector and goes back to the DOS at the file's end", weak: true },
      // the part the loader copies to the stack page, all of it first; then the receive loop alone, as a game keeps it
      { pat: pat('A0 00 A2 04 20 82 01 F0 .. 20 82 01 E0 02 F0 03 20 67 01'), role: 'resident', what: 'the loader\'s own part (the second version), which it copies to the stack page ($0100-$01d7): it takes the sectors the drive sends (a link of 0 ends the file), each byte with four reads of CLK and DATA (lda $dd00 / asl / ror $a4 / asl / ror $a4), and stores them with all of the RAM in from the file\'s load address, or where it was told', span: [0, 0xd8] },
      { pat: pat('4C 00 01 20 8B 01 85 AE 20 8B 01 85 AF A5 02 D0 08'), role: 'resident', what: 'the loader\'s own part (the first version), which it copies to the stack page ($0100-$01e6): it takes the sectors the drive sends (a link of 0 ends the file), each byte with four reads of CLK and DATA (lda $dd00 / asl / php / asl / rol $a4 / plp / rol $a4) and inverted, stores them from the file\'s load address or where LOAD was told, and starts the game', span: [0, 0xe7], weak: true },
      { pat: pat('AD 00 DD 0A 66 A4 0A 66 A4 AD 00 DD 0A 66 A4 0A 66 A4'), role: 'resident', what: 'receives a byte (the second version): waits for the drive on DATA, then reads CLK and DATA four times (lda $dd00 / asl / ror $a4 / asl / ror $a4), the border flashing' },
      { pat: pat('AD 00 DD 0A 08 0A 26 A4 28 26 A4 AD 00 DD 0A 08 0A 26 A4 28 26 A4'), role: 'resident', what: 'receives a byte (the first version): reads CLK and DATA four times (lda $dd00 / asl / php / asl / rol $a4 / plp / rol $a4) and inverts the byte, the border flashing', weak: true },
      { pat: pat('86 C3 84 C4 85 93 A0 00 8C A1 02 8C 15 D0 B1 BB C9 24 D0 03 4C A7 F4'), role: 'resident', what: 'its LOAD (the first version; the vector at $0330 points here): a name that starts with $ goes to the KERNAL, any other file is opened, so that the DOS finds its first sector, and loaded by the drive code', weak: true },
      { pat: pat('B9 .. .. 20 DD ED C8 C0 03 D0 F5 A5 05 20 DD ED A5 06 20 DD ED A9 20 20 DD ED'), role: 'install', what: 'sends the drive code: M-W, the address and 32 bytes at a time to $0600-$06ff, through the KERNAL\'s own serial routines ($eddd), then M-E', weak: true },
      { pat: pat('4D 2D 57 4D 2D 45 .. 06'), role: 'command', what: 'the drive commands M-W and M-E as the loader keeps them: the letters of both, then where M-E starts the drive code (M-W\'s address and length come from the loop that sends it)', weak: true },
    ],
  },
  {
    // The disk turbo that Firebird's two-game disks of 1986 call SOFTWARE TURBO in their menu (Microrhythm and Freak
    // Factory, Olli & Lissa and Mad Nurse), read from their MENU files, unpacked. Odin's Heartland (1986) has it with
    // the letters of M-W in a table, behind LOAD's vector and a check of a read error on sector 22/10; Ocean's first
    // disk loader (Mag Max, Top Gun) is that build with Ocean's own check and boot, so Ocean's takes this one's parts
    // (claims); Europress' Fun School 4 (1992) has Firebird's build. Who wrote it is not known: it is named by what
    // Firebird's menu calls it. Electric Dreams' Spindizzy (1986) has Heartland's receive with Firebird's M-W, and
    // other disks have builds with another handshake (Boing, The Secret Diary of Adrian Mole: CLK, not ATN) but the
    // same receive, which is the family's own. The drive's start and the M-W loop are in Ocean's second version too,
    // and the OPEN that finds the file is in loaders made from this one (the Strider crack's): weak here
    id: 'softwareturbo', name: 'Software Turbo (British disks of 1986-92)',
    how: "a fast LOAD of one file: the C64 opens the file with the KERNAL, so that the DOS finds its first sector (left in the drive at $18/$19), sends 256 bytes of drive code to $0600 with M-W, 32 bytes at a time through the KERNAL's own serial routines ($eddd), and starts it with M-E at $06d5. The drive code runs a job in the buffer at $0600: it has the DOS find the sector ($f50a), reads the GCR bytes itself, has the DOS decode them ($f8e0) and sends the sector's 256 bytes, then goes on to the sector its link names (a new job when that is on another track); of the last sector it sends only as many bytes as the link counts. A byte goes two bits at a time on CLK and DATA: the C64 pulls ATN, the drive answers by letting DATA go, the C64 lets ATN go and reads $dd00 four times at set times (asl / php / asl / rol / plp / rol), inverts the byte and stores it; the first two bytes of the file are where it loads, unless LOAD was given an address. The screen is off meanwhile, and at the file's end the C64 sends I to the drive. Firebird's two-game disks of 1986 call it SOFTWARE TURBO in their menu, beside NORMAL LOAD, and run it from the screen's pages ($0400-$06ff); Heartland (Odin, 1986) has it behind LOAD's vector, switched on when sector 22/10 gives a read error; Ocean's first disk loader (Mag Max, Top Gun) is that build; Fun School 4 (Europress, 1992) has Firebird's. Who wrote it is not known",
    signs: [
      // the drive code, 256 bytes sent to $0600: all of it first, so that it is one part
      { pat: pat(OCEAN_DRIVE + ' ..'.repeat(0x86 - 36) + ' 85 85 2C 00 18 10 FB A9 10 8D 00 18'), role: 'drivecode', what: "code for the 1541 at $0600: a job that has the DOS find the sector's header ($f50a), reads the GCR bytes itself, has the DOS decode them ($f8e0), sends the sector's 256 bytes, two bits at a time (asl $85 / rol / asl), and goes on to the sector its link names; M-E starts it at $06d5 with the file's first sector, which OPEN left at $18/$19", span: [0, 0xfc] },
      // the send alone, as a packed menu keeps it
      { pat: pat('85 85 2C 00 18 10 FB A9 10 8D 00 18 2C 00 18 30 FB A9 00 06 85 2A 0A 06 85 2A 0A 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte when the C64 pulls ATN, two bits at a time on CLK and DATA (asl $85 / rol / asl / asl $85 / rol / asl / sta $1800)' },
      { pat: pat('AD 00 DD 0A 08 0A 26 .. 28 26 .. AD 00 DD 0A 08 0A 26 .. 28 26 ..'), role: 'resident', what: 'receives a byte: reads CLK and DATA four times (lda $dd00 / asl / php / asl / rol / plp / rol) and inverts the byte, the border flashing' },
      { pat: pat('A6 B9 86 02 A9 60 85 B9 20 C0 FF A5 BA 20 09 ED A5 B9 20 C7 ED 20 13 EE A5 BA 20 C3 FF'), role: 'install', what: "finds the file: it opens it with the KERNAL (secondary address $60), so that the DOS finds its first sector, takes a byte and closes it; the secondary address LOAD was called with is kept in $02 (0: load where LOAD was told)", weak: true },
      { pat: pat('A9 4D 20 DD ED A9 2D 20 DD ED A9 57 20 DD ED A5 05 20 DD ED A5 06 20 DD ED A9 20 20 DD ED'), role: 'install', what: "sends the drive code: M-W, the address and 32 bytes at a time to $0600-$06ff, through the KERNAL's own serial routines ($eddd)", weak: true },
      { pat: pat('B9 .. .. 20 DD ED C8 C0 03 D0 F5 A5 05 20 DD ED A5 06 20 DD ED A9 20 20 DD ED'), role: 'install', what: "sends the drive code: M-W from a table, the address and 32 bytes at a time to $0600-$06ff, through the KERNAL's own serial routines ($eddd), then M-E", weak: true },
      { pat: pat('A9 4D 20 DD ED A9 2D 20 DD ED A9 45 20 DD ED A9 .. 20 DD ED A9 06 20 DD ED 20 FE ED'), role: 'install', what: "starts the drive code: M-E $06d5, through the KERNAL's own serial routines ($eddd)", weak: true },
      { pat: pat('20 00 C1 A5 18 A6 19 85 0C 86 0D 8D 00 03 8E 01 03 A9 E0 85 03 A5 03 30 FC C9 02 90 F4 C9 7F F0 03 4C 0A E6 4C 9E C1'), role: 'drivecode', what: "code for the 1541, where M-E starts it: the file's first track and sector, which OPEN left at $18/$19, go to the job ($e0 for the buffer at $0600); it runs the job again for each new track and goes back to the DOS at the file's end", weak: true },
    ],
  },
  {
    id: 'covert', name: 'Covert Bitops loader (Cadaver)', how: '2-bit, the C64 reads $dd00 four times per byte (lsr / lsr / eor $dd00), or 1-bit (version 2); files by a name of two letters (version 3: two hex digits), loaded as they are or unpacked with Exomizer or Pucrunch while they load',
    signs: [
      // waits out badlines, then pulls CLK and reads with the classic loop (which older loaders use too)
      { pat: pat('AD 11 D0 18 ED 12 D0 29 07 F0 .. A9 10 0D 00 DD 8D 00 DD'), role: 'resident', what: 'receive loop (waits for no badline, then lda $dd00 / lsr / lsr / eor $dd00 …)' },
      // its installer's two commands as it keeps them: 32, the address (high byte first, in the drive's buffers), "W-M",
      // then M-E's address and "E-M" ($0404 in the releases of version 3, $0452 in Metal Warrior 2 and 4, $0500 and
      // $0661 in Hessian and Steel Ranger). A backwards M-W alone is other loaders' too (Jingle Disk's: 1F 06 00 "W-M"),
      // and so is the pair with another length or at $0300 (old builds of Krill's loader: 00 07 00, 23 03 00)
      { pat: pat('20 04|05|06|07 .. 57 2D 4D 04|05|06|07 .. 45 2D 4D'), role: 'command', what: 'drive commands M-W (32 bytes at a time) and M-E, stored backwards: its installer sends them from the end' },
      // version 2 (2.05 to 2.29) and 3.02 on: lda $dd00 / ora #$10 where 3.0 and 3.01 have lda #$10 / ora $dd00
      { pat: pat('AD 11 D0 18 ED 12 D0 29 07 F0 .. AD 00 DD 09 10 8D 00 DD'), role: 'resident', what: 'receive loop (waits for no badline, pulls CLK with lda $dd00 / ora #$10, then lda $dd00 / lsr / lsr / eor $dd00 …)' },
      { pat: pat('A9 10 4D 00 DD 8D 00 DD 0A 6E|7E'), role: 'resident', what: 'receive loop of version 2, 1-bit (lda #$10 / eor $dd00 / sta $dd00 / asl / ror: a bit each time CLK turns)', weak: true },
      { pat: pat('20 00 00 57 2D 4D 05 00 45 2D 4D'), role: 'command', what: 'drive commands M-W (32 bytes at a time) and M-E $0500, stored backwards: version 2\'s installer sends them from the end' },
    ],
  },
  {
    // Six's loader for Dark Lords of Chaos (Halloween 2026): read from that demo, as its source is not public (spec
    // 13.5n); its resident part is at $fc00, its drive code at $0300-$06ff and $0745-$07fd
    id: 'dloc', name: "DLoC's loader (Six/Dark Lords of Chaos)",
    how: '2-bit, the C64 writing ATN to $dd00 as the clock (the drive waits on it); the name goes to the drive a bit at a time on DATA with CLK as the clock (lda #length / ldx #<name / ldy #>name / jmp $fc00), the drive finds the file in the directory and sends its sectors, and the C64 unpacks it with ZX0 while it loads ($fc03 and $fc06 open a file and read it a few bytes at a time)',
    signs: [
      { pat: pat('A5 .. 8D 00 DD 20 .. .. EA EA EA AD 00 DD A6 .. 8E 00 DD 29 C0 85'), role: 'resident', what: 'receives a byte: turns ATN for each bit pair and reads CLK and DATA four times (lda $dd00 / and #$c0 …)' },
      { pat: pat('85 .. 20 .. .. 20 .. .. 20 .. .. A5 .. 20 .. .. EA A5 .. 46 .. 90 02 09 20 8D 00 DD 60'), role: 'resident', what: 'sends a byte of the name: a bit on DATA each time CLK turns' },
      { pat: pat('4C .. .. 4C .. .. 4C .. .. 4C .. .. 4C .. .. 4C .. .. 78 8D .. .. 8E .. .. 8C .. .. A8 F0'), role: 'resident', what: 'its table of jumps (load and start, open, read, unpack, and two calls of the program), then the load: A the name\'s length, X/Y the name' },
      { pat: pat('BD .. 07 2C 00 18 10 FB 8D 00 18 BD .. 07 2C 00 18 30 FB 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte as two nibbles from a table, each as two bit pairs while ATN turns' },
      { pat: pat('B9 01 06 29 83 C9 82 D0'), role: 'drivecode', what: 'code for the 1541: it looks for the file in the directory, a closed PRG whose name starts with the bytes the C64 sent', weak: true },
      // the same ZX0 unpacking code is in Six's self-extracting files
      { pat: pat('A0 FF 84 .. 84 .. C8 84 .. A2 40 A9 01 85 .. 8A 0A 90 .. 20 .. .. 98 E5 .. B0 .. 38 6A 85'), role: 'resident', what: 'ZX0 unpacker (the first format), which unpacks a file while it loads', weak: true },
    ],
  },
  {
    // TurboDisk (COMPUTE!, 1985): read from TURBODISK.OBJ as the magazine's program writes it (kept on Dinosaurs' disk,
    // with its texts "TURBODISK ACTIVATED" and "TURBODISK DISABLED") and from the copies games load (Silent Service's
    // FAST.PRG, Aliants, Shark's PROPRIETARY, Fay That Math Woman's QL). The block copy, the loop that sends the drive
    // code and the start with UC are in other loaders too (Mindscape's C64 of Gauntlet II, Combat Course and Sgt
    // Slaughter's Mat Wars has them with drive code of its own), and SSI's loader below starts its LOAD the same, so
    // they count only with its receive and its drive code
    id: 'turbodisk', name: 'TurboDisk (COMPUTE!, 1985)',
    how: "a fast LOAD for the disk's own files: it puts itself in the LOAD vector ($0330); a verify or a name that starts with $ goes to the KERNAL ($f4a5). For any other file it puts the name, padded to 16 with $a0, into its drive code, sends that to $0500-$06ff with 16 M-W commands of 32 bytes and starts it with the user command UC (a jump to $0500). The drive code finds the file in the directory (* and ? in the name as the DOS has them), finds each sector's header and reads the GCR bytes itself, has the DOS decode them ($f8e0) and sends all 256 bytes of each sector of the file's chain, the link first: a track of 0 ends the file (the sector byte is then the number of its last byte) and $ff says the file was not found. The C64 has the screen off, pulls CLK for each byte and reads CLK and DATA four times (lda $dd00 / asl / php / asl / rol $95 / plp / rol $95), each byte inverted, and stores from the file's load address, or where LOAD was told",
    signs: [
      // the 512 bytes for the drive first, so that they are one part
      { pat: pat('20 42 D0 78 A9 15 8D 07 1C A9 12 A0 01 8D 00 03 8C 01 03'), role: 'drivecode', what: "code for the 1541 at $0500: it finds the file in the directory from 18/1 on, reads each sector of its chain itself (the header's bytes found on the track, 325 GCR bytes that the DOS decodes at $f8e0) and sends its 256 bytes, two bits at a time on CLK and DATA; UC starts it", span: [0, 0x200] },
      { pat: pat('B9 00 03 85 85 A9 02 8D 00 18 AD 00 18 29 04 F0 F9 A9 00 8D 00 18 A2 04 A9 00 06 85 2A 0A 06 85 2A 0A 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte when the C64 has pulled CLK, two bits at a time (asl $85 / rol / asl / asl $85 / rol / asl / sta $1800)' },
      // its own receive before what others have too, so that the routine it is in is named by it
      { pat: pat('AD 00 DD 0A 08 0A 26 95 28 26 95 CA D0 F2 A5 95 49 FF 99'), role: 'resident', what: 'receives a block of 256 bytes: pulls CLK for each byte, then reads CLK and DATA four times (lda $dd00 / asl / php / asl / rol $95 / plp / rol $95) and inverts the byte' },
      { pat: pat('85 93 A5 93 D0 .. A0 00 B1 BB C9 24 F0'), role: 'resident', what: 'its LOAD (the vector at $0330 points here): a verify or a name that starts with $ goes to the KERNAL ($f4a5), any other file is loaded by the drive code', weak: true },
      { pat: pat('A9 55 20 A8 FF A9 43 20 A8 FF 20 AE FF 78'), role: 'install', what: 'starts the drive code with the user command UC (a jump to $0500 in the drive), then takes the file with the interrupts off', weak: true },
      { pat: pat('A0 00 B9 .. .. 20 A8 FF C8 C0 06 D0 F5 A0 00 B1 FB 20 A8 FF C8 C0 20 90 F6'), role: 'install', what: 'sends the drive code: M-W, the address, the length and 32 bytes at a time through CIOUT', weak: true },
      { pat: pat('A0 00 BD .. .. 91 AE C8 E8 D0 F7 18 98 65 AE 85 AE'), role: 'resident', what: 'stores a block: the bytes after the link go to where the file loads ($ae/$af), which then moves on', weak: true },
    ],
    text: 'TURBODISK',
  },
  {
    // Mindscape's fast loader of 1988-89: read from the file C64 ($c800) of Sgt Slaughter's Mat Wars and Combat Course
    // and from Gauntlet II's FILE7B. A TurboDisk made over: its LOAD, block handling and start with UC, with a
    // transfer of one bit on each edge of CLK, the drive code sent 16 bytes at a time (once; then only the name), and
    // a check of the disk on track 1 before the first file. Sgt Slaughter's build keeps the sectors inverted on the
    // disk (the drive inverts the link to follow the chain, the C64 does not invert what it gets); Gauntlet II's has
    // an RTS before the jump to the check, and inverts in the C64
    id: 'mindscape', name: "Mindscape's fast loader",
    how: "Mindscape's fast LOAD of 1988-89 (Gauntlet II, Combat Course, Sgt Slaughter's Mat Wars), made from TurboDisk: it puts itself in the LOAD vector ($0330); a verify or a name that starts with $ goes to the KERNAL ($f4a5). The first time it sends its drive code to $04a0-$06ff with 38 M-W commands of 16 bytes, after that only the file's name (padded with $a0), and starts it with the user command UC (a jump to $0500). Before its first file the drive code checks the disk: on track 1 it reads the 16 bytes after a sync twice and wants $d5 … $aa $d4 with three bytes between them that do not read the same both times, which no copy has; then it writes an RTS over the jump to the check. It finds the file in the directory from 18/1 on (* and ? in the name, locked or not), finds each sector's header (the DOS makes its GCR bytes, $f934) and reads the sector itself, has the DOS decode and sum it ($f8e0, $f5e9) and sends all 256 bytes of each sector of the file's chain, the link first: a track of 0 ends the file (the sector byte is then the number of its last byte), $fe says the file was not found and $ff an error. The C64 drives CLK and takes one bit of DATA on each edge (lda $dd00 / sty $dd00 / asl / ror $95), then stores from the file's load address, or where LOAD was told. One build keeps the sectors inverted on the disk, links too, so that the DOS cannot follow the files",
    signs: [
      // the 608 bytes for the drive first, so that they are one part
      { pat: pat('A9 01 A0 00 8C FB 04 20 .. 06 4C B0 04 20 .. 06 20 .. 06 A0 F0 50 FE B8 AD 01 1C 99 11 02'), role: 'drivecode', what: "code for the 1541 at $04a0: the check of the disk on track 1 (16 bytes after a sync, read twice: $d5 … $aa $d4 and three bytes that differ), then from $0500, where UC starts it, the search of the directory, the read of each sector of the file's chain and the send of its 256 bytes, a bit on each edge of CLK", span: [0, 0x260] },
      { pat: pat('AD 02 03 C9 D5 D0 .. AD 07 03 C9 AA D0 .. AD 08 03 C9 D4 D0'), role: 'drivecode', what: 'code for the 1541: the check of the disk, which wants $d5 … $aa $d4 in the 16 bytes it read after a sync on track 1' },
      { pat: pat('B9 00 03 0A A8 29 02 AA A9 04 2C 00 18 D0 FB 8E 00 18 98 6A A8 29 02 AA A9 04 2C 00 18 F0 FB 8E 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte, one bit on DATA each time the C64 changes CLK' },
      { pat: pat('AD 00 DD 8C 00 DD 0A 66 95 A5 95 A5 95 AC .. .. AD 00 DD 8C 00 DD 0A 66 95 C6 93 D0'), role: 'resident', what: 'receives a block of 256 bytes: changes CLK and takes one bit of DATA each time (lda $dd00 / sty $dd00 / asl / ror $95), eight times a byte' },
      // TurboDisk's code as this one has it
      { pat: pat('A0 00 85 90 B1 BB C9 24 F0 .. A2 10 A9 A0 9D .. .. CA 10 FA'), role: 'resident', what: "its LOAD (the vector at $0330 points here), as TurboDisk's: a verify or a name that starts with $ goes to the KERNAL ($f4a5); the name of any other file, padded with $a0, goes into the drive code", weak: true },
      { pat: pat('A0 00 B9 .. .. 20 A8 FF C8 C0 06 D0 F5 A0 00 B1 F0|FB 20 A8 FF C8 C0 10 90 F6'), role: 'install', what: 'sends the drive code, or only the name of the file: M-W, the address, the length and 16 bytes at a time through CIOUT', weak: true },
      { pat: pat('A9 55 20 A8 FF A9 43 20 A8 FF 20 AE FF 78'), role: 'install', what: 'starts the drive code with the user command UC (a jump to $0500 in the drive), then takes the file with the interrupts off', weak: true },
    ],
  },
  {
    // SSI's fast loader of 1988-91 (FASTL.O with the drive code in PIC64 in the Gold Box games, QSSI.O in Demon's
    // Winter, FASTL1.O and FASTL2.O in Battles of Napoleon, Z0 in Hillsfar, QJOHN.O in First over Germany): TurboDisk's
    // LOAD and block handling with another transfer and other drive code. Other publishers' games have builds of the
    // same drive code: Arachnophobia (Disney, its file MK: the Gold Box games' with another search of the directory)
    // and Street Rod (California Dreams, its file B, under a C64 side of its own). So the drive code's start and its
    // send count only with SSI's own, which is its C64 side and its drive code's search of the directory
    id: 'ssi', name: "SSI's fast loader (Strategic Simulations)",
    how: "SSI's fast LOAD of 1988-91 (the Gold Box games, Battles of Napoleon, Hillsfar), made from TurboDisk: it puts itself in the LOAD vector ($0330) and sends its drive code to $0400-$06ff once, with 24 M-W commands of 32 bytes. For each file (a verify or a name that starts with $ goes to the KERNAL) it sends the name, padded to 16 with $a0, to $0400 with M-W and starts the drive code with M-E ($0410; $0411 where a flag byte follows the name). The drive code finds where the head is from a header it reads, looks for a closed PRG of that name in the directory from 18/1 on, steps the head and sets the speed itself, reads and decodes the GCR bytes with tables of its own and sends all 256 bytes of each sector of the file's chain, the link first: a track of 0 ends the file (the sector byte is then the number of its last byte) and $ff says the file was not found. The C64 pulls CLK for each block's bytes, waits for a line that is not just before a badline and reads with the classic 2-bit loop (lda $dd00 / lsr / lsr / ora $dd00 … eor $dd00), then stores from the file's load address, or where LOAD was told",
    signs: [
      // the drive code from where M-E starts it, first, so that it is one part (and keeps this text, with where it
      // runs, when its search of the directory is found in it): 5 tries at a header in the older builds, which have a
      // flag byte after the name, 20 in the Gold Box games
      { pat: pat('78 A9 7A 8D 02 18 AD 00 1C 09 0C 8D 00 1C 20 .. .. A9 EE 8D 0C 1C A2 05 8E .. 04 20 .. .. 50 FE B8 AD 01 1C C9 52 D0 F3 85 24'), role: 'drivecode', what: "code for the 1541 at $0411, where M-E starts it (the file's name is at $0400, a flag byte at $0410): it reads a header to know where the head is, finds the file in the directory, steps the head, reads and decodes each sector itself and sends its 256 bytes", span: [0, 0x2ef], weak: true, keep: true },
      { pat: pat('78 A9 7A 8D 02 18 AD 00 1C 09 0C 8D 00 1C 20 .. .. A9 EE 8D 0C 1C A2 .. 8E .. 04 20 .. .. 50 FE B8 AD 01 1C C9 52 D0 F3 85 24'), role: 'drivecode', what: "code for the 1541 at $0410, where M-E starts it (the file's name is at $0400): it reads a header to know where the head is, finds the file in the directory, steps the head, reads and decodes each sector itself and sends its 256 bytes", span: [0, 0x2f0], weak: true, keep: true },
      { pat: pat('B1 3B C9 82 D0 .. A0 03 B9 FD 03 D1 3B D0'), role: 'drivecode', what: 'code for the 1541: it looks for the file in the directory, a closed PRG whose 16 name bytes are those the C64 sent to $0400' },
      { pat: pat('AE 00 03 8A 4A 4A 4A A8 8A 29 0F A2 00 8E 00 18 AE 00 18 D0 FB 8D 00 18 29 07 0A EA 8D 00 18'), role: 'drivecode', what: 'code for the 1541: it sends a byte when the C64 has let the lines go, with four writes to $1800', weak: true },
      { pat: pat('38 AD 12 D0 E9 32 90 04 29 07 F0 F5 8C 00 DD A9 10 05 02 A8'), role: 'resident', what: 'receives a block of 256 bytes: pulls CLK, waits for the drive and for a line that is not just before a badline, then reads the serial bus four times (lda $dd00 / lsr / lsr / ora $dd00 … eor $dd00)' },
      { pat: pat('8D 30 03 A9 .. 8D 31 03 A9 3F 8D 02 DD'), role: 'install', what: 'puts its LOAD in the vector at $0330, sets the serial port ($dd02) and sends the drive code to $0400-$06ff, 32 bytes at a time' },
      { pat: pat('4D 2D 57 .. .. .. 04 10|11 45 2D 4D'), role: 'command', what: 'the drive commands as the loader keeps them: M-W with its address and length, which it changes as it sends (the drive code, then the name of each file), and M-E $0410 or $0411 stored backwards', weak: true },
      // TurboDisk's code, which it is made from
      { pat: pat('85 93 A5 93 D0 .. A0 00 B1 BB C9 24 F0'), role: 'resident', what: "its LOAD (the vector at $0330 points here), as TurboDisk's starts: a verify or a name that starts with $ goes to the KERNAL ($f4a5), any other file is loaded by the drive code", weak: true },
      { pat: pat('A0 00 B9 .. .. 20 A8 FF C8 C0 06 D0 F5 A0 00 B1 FB 20 A8 FF C8 C0 20 90 F6'), role: 'install', what: "sends the drive code as TurboDisk does: M-W, the address, the length and 32 bytes at a time through CIOUT", weak: true },
      { pat: pat('A0 00 BD .. .. 91 AE C8 E8 D0 F7 18 98 65 AE 85 AE'), role: 'resident', what: "stores a block as TurboDisk does: the bytes after the link go to where the file loads ($ae/$af), which then moves on", weak: true },
    ],
  },
  {
    // Kwik-Load (Datamost, 1984): read from the files that keep its name ("KWIK-LOAD READY!" stored backwards in
    // KWIK, KLOAD and KL on Random House's and Scott Adams' disks) and the same code in SSI's wargames of 1984-88
    // (FAST, FL, Q.O, FASTLOAD.O, FASTL.PAL.O, whose later builds send names that start with $ to the KERNAL and take
    // the delay out on PAL), Alien, Movie Creator and others. The routines that send its drive commands (M, - and a
    // letter; M-W of 30 bytes; M-E) are in other programs too, on hundreds of disks (crackers' loaders, Copy II 64,
    // X-Ample's games of 1990), a LOAD that checks the device so is ApSoft-64's and its receive loop is Diskmaker's:
    // they count only with its drive code (or the start of SSI's later LOAD)
    id: 'kwikload', name: 'Kwik-Load (Datamost, 1984)',
    how: "a fast LOAD for the disk's own files, in many American games of 1984-88 (SSI's wargames, Random House, Spinnaker, Scott Adams): it puts itself in the LOAD vector ($0330); a device other than 8-11 or no name goes to the KERNAL. For a file it turns the screen, CIA1's timer and (later builds) the sprites off, puts the name, padded to 16 with $a0, into its drive code, sends I to the drive and then the code to $0400 with 10 or 11 M-W commands of 30 bytes, and starts it with M-E. The drive code runs as a job of the DOS: it finds the file in the directory from 18/0 on (a * in the name ends the comparison), has the DOS find each sector's header ($f50a), reads the GCR bytes itself, has the DOS decode them ($f8e0) and sends all 256 bytes of each sector of the file's chain, the link first: a track of 0 ends the file (the sector byte is then the number of its last byte), a negative first byte is an error. The C64 waits for DATA before each byte and reads CLK and DATA four times (lda $dd00 / asl / rol $ff / asl / rol $ff), then stores from the file's load address, or where LOAD was told",
    signs: [
      // the drive code first, so that it is one part (10 M-W of 30 bytes in the first builds, 11 later)
      { pat: pat('A9 03 85 31 A5 22 C5 08 D0 .. 20 0A F5 50 FE B8 AD 01 1C 91 30 C8 D0 F5 A0 BA'), role: 'drivecode', what: "code for the 1541 at $0400: a job that has the DOS find the sector's header ($f50a), reads the 325 GCR bytes itself and has the DOS decode them ($f8e0); around it the code that finds the file in the directory and sends each sector's 256 bytes, two bits at a time from a table; M-E starts it", span: [0, 0x12c] },
      { pat: pat('A9 02 8D 00 18 A9 .. 8D .. 04 A9 12 85 08 A9 00 85 23 85 09 A9 E0 85 01'), role: 'drivecode', what: 'code for the 1541, where M-E starts it: it reads the directory from 18/0 on with its own job ($e0 for the buffer at $0400)' },
      { pat: pat('B9 02 03 C9 82 D0 .. BD .. 05 C9 2A F0'), role: 'drivecode', what: 'code for the 1541: it looks for the file in the directory, a closed PRG whose name is the one the C64 put into the code (a * ends the comparison)' },
      { pat: pat('06 21 2A 06 21 2A A8 B9 .. 04 8D 00 18 CA D0 EE'), role: 'drivecode', what: 'code for the 1541: it sends a byte, two bits at a time from a table (asl $21 / rol / asl $21 / rol / tay / lda table,y / sta $1800)' },
      { pat: pat('85 93 20 DD FD A5 B7 F0 .. A0 00 84 90 B1 BB C9 24 F0'), role: 'resident', what: "its LOAD in SSI's later builds (the vector at $0330 points here): no name, a name that starts with $ or a device other than 8-11 goes to the KERNAL ($f4a5), any other file is loaded by the drive code" },
      { pat: pat('A5 BA C9 08 90 04 C9 0C 90 05 A5 93 4C'), role: 'resident', what: 'its LOAD (the vector at $0330 points here): a device other than 8-11 goes to the KERNAL, any other file is loaded by the drive code', weak: true },
      { pat: pat('A9 57 20 .. .. 8A 20 A8 FF A9 00|04 20 A8 FF A9 1E A8 20 A8 FF'), role: 'install', what: 'sends the drive code to $0400: M-W, the address and 30 bytes at a time through CIOUT', weak: true },
      { pat: pat('A9 45 20 .. .. A9 .. 20 A8 FF A9 04 20 A8 FF 20 AE FF'), role: 'install', what: 'starts the drive code with M-E ($04d0 in the first builds, $04da later)', weak: true },
      { pat: pat('A9 4D 20 A8 FF A9 2D 20 A8 FF 68 4C A8 FF'), role: 'install', what: 'sends the start of a drive command: M, - and the letter in A (W or E)', weak: true },
      { pat: pat('AD 00 DD 0A 26 FF 0A 26 FF EA EA EA EA CA D0 F0 A5 FF 99'), role: 'resident', what: 'receives a block of 256 bytes: waits for DATA before each byte, then reads CLK and DATA four times (lda $dd00 / asl / rol $ff / asl / rol $ff)', weak: true },
      { pat: pat('21 59 44 41 45 52 20 44 41 4F 4C 2D 4B 49 57 4B'), role: 'text', what: 'its name, "KWIK-LOAD READY!", stored backwards (it prints it from the end)', weak: true },
    ],
  },
  // the Action Replay: its ROM holds the code it copies to the stack page and the drive, and the loader file it saves
  // with a Warp*25 backup has the same code
  {
    id: 'ar-fastload', name: 'Action Replay fastload (Datel)', group: 'actionreplay', main: true,
    how: '2-bit, the classic loop (lda $dd00 / lsr / lsr / eor $dd00 …) on a line with no badline; its drive code runs at $0300 in a 1541 (a 1581 has code of its own), and the cartridge banks itself in and out through $de00',
    signs: [
      { pat: pat('2C 00 DD 50 FB 38 AD 12 D0 E5 AA 90 04 29 07 F0 F5 A5 A8 8D 00 DD'), role: 'resident', what: 'receives a byte: waits for the drive and for a line with no badline, then reads the serial bus four times' },
      { pat: pat('2C 00 DD 50 FB A6 9E AD 12 D0 C9 31 90 06 29 06 C9 02 F0 F3 8E 00 DD'), role: 'resident', what: 'receives the bytes (MK4): waits for the drive and for a line with no badline, then reads the serial bus four times' },
      { pat: pat('AD 00 DD 4A 4A 0D 00 DD 4A 4A EA EA 0D 00 DD 4A 4A 0D 00 DD 99 00 02'), role: 'resident', what: 'receives a block of 256 bytes into $0200 (lda $dd00 / lsr / lsr / ora $dd00 …)' },
      { pat: pat('A9 23 8D 00 DE B9 00 02 91 0F C8 D0 F8'), role: 'resident', what: 'copies each block from $0200 into memory with the cartridge banked out ($de00); it runs in the stack page ($013f)', span: [0, 0x80] },
      { pat: pat('78 20 .. 01 A9 7A 8D 02 18 20 E9 F5 20 62 01 4C 00 03'), role: 'drivecode', what: 'code for the 1541 at $0150: it receives the rest of the drive code fast, then starts it at $0300', span: [0, 0x46] },
      { pat: pat('BA 8E 3D 03 88 8C AF 02 C8 84 11 C8 84 1C'), role: 'drivecode', what: 'code for the 1541 at $0300: it reads the file and sends it a sector at a time', span: [0, 0x2f3] },
      { pat: pat('78 A9 D8 8D 01 40 A5 4C AE 8B 02 85 0B'), role: 'drivecode', what: 'code for the 1581 at $0500 (its serial port is the CIA at $4000)', span: [0, 0x23f] },
      { pat: pat('A9 4D 20 A8 FF A9 2D 20 A8 FF 8A 4C A8 FF'), role: 'install', what: 'sends the drive commands M-W, M-E and M-R (lda #"M" / jsr CIOUT / lda #"-" / jsr CIOUT / txa / jmp CIOUT)' },
    ],
  },
  {
    id: 'ar-warp', name: 'Action Replay Warp*25 (Datel)', group: 'actionreplay',
    how: 'Datel\'s own disk format, about 25 times as fast as the 1541: drive code at $0400 reads it, and the C64 takes three bytes a round onto the stack (lda $dd00 / lsr / lsr / eor $dd00 … pha) and decodes them (eor #$f9); the loader file saved with a backup starts the drive code with B-E from track 18',
    signs: [
      { pat: pat('4A 4A 4D 00 DD 48 AD 00 DD 4A 4A 4D 00 DD'), role: 'resident', what: 'receive loop: three bytes a round, pushed onto the stack (lda $dd00 / lsr / lsr / eor $dd00 … pha)' },
      // MK4 banks the ROMs out with dec $01, the later ones with inc $01
      { pat: pat('C6|E6 01 68 49 F9 88 91 AE D0 F8 E6|C6 01'), role: 'resident', what: 'takes the bytes off the stack, decodes them (pla / eor #$f9) and stores them with the ROMs banked out; it runs at $0200', span: [0, 0x1c] },
      { pat: pat('A2 20 8E 00 DE 18 65 0E 85 10 A9 02 85 0F'), role: 'resident', what: 'moves the loaded sectors on with the cartridge banked out ($de00); it runs in the stack page ($013f)', span: [0, 0x80] },
      { pat: pat('4C 56 04 A9 B0 20 85 03 28 D0 F5 A5 0E 85 18 A5 0F 85 19'), role: 'drivecode', what: 'code for the 1541 at $0400: it reads the Warp*25 sectors', span: [0, 0x300] },
      { pat: pat('42 2D 45 20 32 20 30 20 31 38 20 35|36'), role: 'command', what: 'drive command B-E 2 0 18 x: runs the drive code saved on track 18 (MK4 sector 5, later ones sector 6)', weak: true },
    ],
  },
  {
    id: 'ar-tape', name: 'Action Replay tape backups (Datel)', group: 'actionreplay',
    how: 'turbo and superturbo backups: the loader is in the tape header (at $0351) and the first file starts it through the vectors at $0300; it waits for the sync bytes "RB" and tells short pulses from long by CIA2\'s timer B, whose time it reads from the tape, so both speeds load with it',
    signs: [
      { pat: pat('A9 0B 8D 11 D0 A9 05 85 01 85 C0 88 D0 FD CA D0 FA'), role: 'tape', what: 'the loader that goes into the tape header ($0351-$03fa): it waits for the sync bytes "RB" and reads the bits by CIA2\'s timer B', span: [0, 0xaa] },
      { pat: pat('AD 0D DD 8E 0F DD 4A 4A EE 20 D0 60'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA2\'s timer B has run out' },
      { pat: pat('C9 52 D0 F4 20 .. .. C9 42 D0 ED'), role: 'tape', what: 'waits for the sync bytes "RB"' },
      { pat: pat('78 20 15 FD 20 53 E4 A9 7F 8D 0D DC 78 4C 51 03'), role: 'tape', what: 'the first file: it loads over the vectors at $0300 and jumps to the loader in the tape header ($0351)' },
      { pat: pat('85 B6 A2 08 46 B6 A9 80 90 01 0A 8D 06 DC 90 02 09 82 8D 07 DC 2C 07 DC 30 FB A9 19'), role: 'tape', what: 'saves a backup: each bit a pulse that CIA1\'s timer B times' },
    ],
  },
  {
    id: 'ar-turbotape', name: 'Action Replay turbo tape (Datel)', group: 'actionreplay',
    how: 'LOAD and SAVE with TAPE TURBO ON; 5.1 and 7.5 time the pulses with CIA1\'s timer B and sync on the bytes $10 … $01, 7.2 writes Turbo Tape 250\'s format (threshold $0107, leader byte $02, sync $09 … $01) and times it with CIA2\'s timer B',
    signs: [
      { pat: pat('2C 0D DC F0 F6 AD 20 D0 49 05 8D 20 D0 AD 07 DC 8E 0F DC 0A 60'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then CIA1\'s timer B tells short from long' },
      { pat: pat('A0 10 84 90 20 .. .. C5 90 D0 F0 88 D0 F4'), role: 'tape', what: 'waits for the sync bytes $10 … $01' },
      { pat: pat('8D 06 DC 90 02 09 82 8D 07 DC 2C 07 DC 30 FB EE 20 D0'), role: 'tape', what: 'saves: each bit a pulse that CIA1\'s timer B times' },
      // other turbos read the bit the same way, but do not flash the volume and the border with it
      { pat: pat('A9 10 2C 0D DC F0 FB AD 0D DD 8E 07 DD 48 A9 19 8D 0F DD 68 8D 18 D4 8D 20 D0'), role: 'tape', what: 'reads a bit (7.2): a pulse on the FLAG line, then CIA2\'s timer B; the border and the volume flash with each pulse' },
      { pat: pat('A0 09 20 .. .. C9 02 F0 F9 C4 BD D0 E8'), role: 'tape', what: 'waits for the leader bytes $02, then the sync bytes $09 … $01 (7.2)', weak: true },
    ],
  },
  {
    id: 'novaload', name: 'Novaload (Novagen)',
    how: 'tape: the top bit of CIA1\'s timer A ($81f4) tells short pulses from long, the lowest bit first; a pilot of 0 bits, a 1 and the sync byte $aa, the name, its start (less 256) and end, then blocks of 256 bytes, each with the sum of all the bytes before it. The Action Replay 7.2\'s Nova transfer reads Novaload tapes with the same code. The later Novaload (Elite, Encore, US Gold\'s Americana, Epyx, System 3 …) reads the bits in an IRQ: the boot file\'s loader in its tape header stores each byte with a beep on the SID, page by page (each page\'s number, its bytes and their sum), and its LOAD reads the same files as the first. Mimir reads both from a .tap',
    signs: [
      { pat: pat('A9 10 2C 0D DC F0 FB AD 05 DC 8E 0E DC 49 80 0A 68 6A'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then the top bit of CIA1\'s timer A' },
      { pat: pat('A9 F4 8D 04 DC A9 81 8D 05 DC'), role: 'tape', what: 'times the pulses with CIA1\'s timer A from $81f4', weak: true },
      // the IRQ Novaload, as Sindri ran it from 21 tapes of 11 publishers (all with NOVALOAD in memory)
      { pat: pat('C9 AA F0 .. A9 02 D0 .. A9 37 8D .. .. A9 7F 85 .. AD 0D DC 68 A8 68 40'), role: 'tape', what: 'the IRQ that reads the tape: waits for the sync byte $aa, then the bytes' },
      { pat: pat('A4 .. 91 .. 8D 01 D4 18 65 .. 85 .. C8 84 .. D0'), role: 'tape', what: 'stores a byte, beeps it on the SID ($d401) and adds it to the sum' },
      // the IRQ of its LOAD (in the LOAD vector, $0330), as Paperboy's boot copies it to $0334: on 126 tapes of the
      // archive the same code
      { pat: pat('49 02 4A 4A 66 .. B0 .. A5 .. 85 .. 65 .. 85 .. A4 .. A5 .. 38 B0 .. C9 80 D0 .. A9 08 D0 .. E9 AA F0'), role: 'tape', what: 'the IRQ of its LOAD: reads a bit (bit 1 of CIA1\'s timer A high byte), adds each byte to the sum, waits for the pilot and the sync byte $aa' },
    ],
  },
  // the loaders of the big tape publishers, learned from Sindri's runs of their tapes (the code that read the FLAG line
  // while the motor ran, grouped by its instructions; named by the text they keep in memory where they have one)
  {
    id: 'freeload', name: 'Freeload (Ocean)',
    how: 'tape: an IRQ on the FLAG line, then bit 1 of CIA1\'s timer A high byte (eor #$02 / lsr / lsr) tells a 0 from a 1, the top bit first; a pilot of $40, the sync byte $5a, start, end, the data and their XOR. Ocean\'s and Imagine\'s, and Mastertronic\'s, Domark\'s, CRL\'s and Gremlin\'s tapes too',
    signs: [
      { pat: pat('AD 05 DC A0 19 8C 0E DC 49 02 4A 4A 26'), role: 'tape', what: 'reads a bit in its IRQ: bit 1 of CIA1\'s timer A high byte, into the byte (rol)', weak: true },
      { pat: pat('C9 40 F0 .. C9 5A F0'), role: 'tape', what: 'waits for the pilot byte $40 and the sync byte $5a' },
    ],
    text: 'FREELOAD',
  },
  {
    id: 'usgold', name: "US Gold's tape loader",
    how: 'tape: Freeload\'s bit reading (an IRQ on the FLAG line, bit 1 of CIA1\'s timer A high byte, the top bit first) with a pilot of $20, the sync byte $ff, a 16-byte name, start, end, the data and their XOR. US Gold\'s 720, Masters of the Universe, Super Huey II, Turbo Out Run …',
    signs: [
      { pat: pat('AD 05 DC A0 19 8C 0E DC 49 02 4A 4A 26'), role: 'tape', what: 'reads a bit in its IRQ: bit 1 of CIA1\'s timer A high byte, into the byte (rol)', weak: true },
      { pat: pat('C9 20 F0 .. C9 FF F0'), role: 'tape', what: 'waits for the pilot byte $20 and the sync byte $ff' },
    ],
  },
  {
    id: 'megasave', name: 'Mega-Save',
    how: 'tape: a pulse on the FLAG line restarts CIA2\'s timer B, one shot from $0107, $016e or $01fa cycles (its three speeds), whose underflow is a 1, the top bit first; a pilot of $63, the sync bytes $64 … $ff, a byte that is not 0, 10 header bytes (start, end, where it starts the program, a flag to load the next file and one to jump there), the data and their XOR. The loader is in the tape header ($0351), the boot file ($02a7) starts it. Palace\'s, Hewson\'s, Level 9\'s, Alligata\'s and Llamasoft\'s tapes, among others (TAPClean\'s name; Final TAP called it CHR, after Cauldron, Hewson and Rainbird)',
    signs: [
      { pat: pat('C9 63 D0 .. A0 64 20 .. .. C9 63 F0 .. C4 .. D0'), role: 'tape', what: 'waits for the pilot byte $63, then the sync bytes $64 … $ff' },
      { pat: pat('AD 0D DC 29 10 F0 F9 AD 0D DD 8E 07 DD 4A 4A A9 19 8D 0F DD 60'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA2\'s timer B has run out (it starts it again)', weak: true },
    ],
  },
  {
    id: 'melbourne', name: "Melbourne House's tape loader",
    how: 'tape: Freeload\'s bit reading (an IRQ on the FLAG line, bit 1 of CIA1\'s timer A high byte, the top bit first) into a byte in memory (rol abs), the IRQ a state machine that writes its own branch; a pilot of $80 found bit by bit, then $40, the number of the file asked for, start, end and the data, stored under the ROMs and the I/O, with no sum. Melbourne House\'s Double Dragon (the boot and the game\'s levels), Hi-Tec\'s Poseidon and Augie Doggie',
    signs: [
      { pat: pat('AD 05 DC A0 19 8C 0E DC 49 02 4A 4A 2E'), role: 'tape', what: 'reads a bit in its IRQ: bit 1 of CIA1\'s timer A high byte, into the byte in memory (rol)', weak: true },
      { pat: pat('C9 80 D0 .. A9 .. 8D .. .. 4C .. .. C9 80 F0 .. C9 40 F0'), role: 'tape', what: 'finds the pilot byte $80 bit by bit, takes more of them and then $40, changing its own branch as it goes' },
    ],
  },
  {
    id: 'cyberload', name: 'Cyberload',
    how: 'tape: a pulse on the FLAG line, then whether CIA1\'s timer A, one shot from about 500 cycles, has run out, the top bit first, a pilot of $0f bytes before each sync byte; four stages, each loading the next: the loader in the tape header stores bytes with a bit after each, the code it leaves in the zero page reads the third stage (XOR keys), which reads blocks with an address of their own in an IRQ, and the fourth, in the game too, loads files by name. Thalamus, Activision, Hewson, System 3, Silverbird, Virgin, Elite, Accolade, Microprose … (TapeTool\'s bit reading is the same)',
    signs: [
      { pat: pat('A9 10 2C 0D DC F0 FB AD 04 DC CD 04 DC F0 01 18 A9 19 8D 0E DC 08'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA1\'s timer A (one shot) has run out' },
      // its boot file, started through the IRQ vector at $029f, decrypts the loader in the tape header
      { pat: pat('A0 .. 59 50 03 99 50 03 88 D0 .. 49 .. 8D 0D DC'), role: 'tape', what: 'the boot: decrypts the loader in the tape header ($0350 on) and starts it' },
      // the third and fourth stages read the tape in an IRQ on the FLAG line (Tusker's $f800 and $fd00)
      { pat: pat('AD 0D DC 4A A9 11 8D 0E DC'), role: 'tape', what: 'reads a bit in its IRQ: whether CIA1\'s timer A (one shot) ran out before the pulse, then starts it again', weak: true },
      { pat: pat('C9 0F D0 0E A9 18 8D .. .. A9 00 8D .. .. A9 01 85'), role: 'tape', what: 'finds the pilot byte $0f bit by bit, then goes on to whole bytes (it writes its own branches)' },
    ],
    text: 'CYBERLOAD',
  },
  {
    id: 'interceptor', name: 'Wildload (Interceptor Micros)',
    how: 'tape: an IRQ on the FLAG line, bit 1 of CIA1\'s timer A high byte (restarted from $03e0 at each pulse: a 1 after about 480 cycles), the lowest bit first; a pilot of $a0, the sync bytes $0a … $01, then a chain of blocks with nothing between them, each a header (the address of its last byte, how many bytes, a flag: $fe ends the chain, $ff waits for the next pilot, 0 stores under the I/O), its bytes from the last one down, each XOR the low byte of its address, and their XOR. It runs in the stack page, where the boot in the tape header reads it with the KERNAL and decrypts it. Each chain\'s first block fills the tape buffer with "WILD SAVE (C) INTERCEPTOR MICROS 1987 WRITTEN BY ANDREW CHALLIS JANUARY 1987"; TAPClean calls the format Wildload (Interceptor\'s own games have Microload, another). Activision\'s, Thalamus\' Hits, Electric Dreams\', Domark\'s, Image Works\', Incentive\'s and Mirrorsoft\'s tapes',
    signs: [
      { pat: pat('8C 20 D0 49 02 4A 4A 66'), role: 'tape', what: 'reads a bit in its IRQ: bit 1 of CIA1\'s timer A high byte, into the byte (ror), the border flashing' },
      { pat: pat('C9 A0 D0 0B A9 27 8D 19 01'), role: 'tape', what: 'waits for the pilot byte $a0' },
      // the boot in the tape header reads the loader with the KERNAL's tape routine and decrypts it into the stack page
      { pat: pat('B9 FF 00 59 .. .. 99 FF 00 88 D0'), role: 'tape', what: 'the boot in the tape header: decrypts the loader it read with the KERNAL ($f84a) into the stack page' },
    ],
    text: 'INTERCEPTOR MICROS',
  },
  // Interceptor Micros' own games, and Electric Dreams', Epyx's, Players': the loader is the tape header's IRQ (Bigtop
  // Barney's); Rainbow Arts' and Magic Bytes' boots read the bits and the pilot with the same code (Golden Goblins' too)
  {
    id: 'microload', name: 'Microload',
    how: 'tape: the IRQ in the tape header ($0351, the boot file at $02a7 makes it the IRQ at $fffe) restarts CIA2\'s timer A from $014d at each pulse on the FLAG line, and a 1 is that it ran out (333 cycles), the lowest bit first; a pilot of $a0 found bit by bit, the sync bytes $0a … $01 (the loader writes its own branch for each step), then the start, the length as a negative number counted up to 0, the data from the first byte up and their XOR; a sum that does not fit resets the C64. The boot file says how many files it reads and where it starts the game. TAPClean\'s name. Interceptor Micros\' own games (Bigtop Barney, Front Line, Guzzler), Electric Dreams\', Epyx\'s, Players\', the first file of Magic Bytes\' tapes',
    signs: [
      { pat: pat('A9 91 8D 0E DD AD 0D DD 4A AD 0D DC 66'), role: 'tape', what: 'reads a bit in its IRQ: restarts CIA2\'s timer A and takes whether it ran out (lsr of $dd0d), into the byte (ror)', weak: true },
      { pat: pat('C9 A0 D0 .. A9 .. 8D .. .. D0 .. C9 A0 F0 .. C9 0A F0'), role: 'tape', what: 'waits for the pilot byte $a0 bit by bit, then the sync bytes $0a … $01 (it writes its own branch for each step)', weak: true },
      { pat: pat('91 .. 45 .. 85 .. E6 .. D0 04 E6 .. C6'), role: 'tape', what: 'stores a byte and adds it to the XOR, then counts the address up and the negative length up to 0' },
    ],
  },
  {
    id: 'mastertronic', name: "Mastertronic's tape loader",
    how: 'tape: 9 pulses a byte (a frame bit, then the top bit first), each pulse on the FLAG line restarting CIA2\'s timer A (one shot from $01b6), whose underflow is a 1; a pilot of 0, the sync byte $16, then blocks of the start\'s high byte, the end, the start\'s low byte and the data. The boot file loads over $029f and keeps the loader at $0334. Mastertronic\'s and M.A.D.\'s, Codemasters\', Firebird\'s and Silverbird\'s budget tapes, Durell\'s',
    signs: [
      { pat: pat('A9 10 2C 0D DC F0 FB A9 11 8D 0E DD AD 0D DD 4A 2C 0D DC 26'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA2\'s timer A has run out' },
      { pat: pat('A2 09 20 .. .. EE 20 D0 CA D0 F7'), role: 'tape', what: 'reads a byte: 9 bits, the border flashing' },
    ],
  },
  // Burner (TAPClean's name): the loader is in the boot file's tape header, encrypted; the boot file decrypts it with
  // two bytes of the vectors (Star Wars, Domark; the second kind of boot, on 59 of the archive's 100 Burner tapes,
  // hides the same instructions among bytes it skips)
  {
    id: 'burner', name: 'Burner (Mastertronic)',
    how: 'tape: the boot file at $02a7 (started through $0302) decrypts the loader in its tape header from $0351 (XOR the bytes at $0308 and $0317: $59) and jumps there; it starts CIA2\'s timer A, one shot from $0180, at each pulse on the FLAG line, and a 1 is that it had run out; the pilot byte found bit by bit, then more of it, the sync byte (both the tape\'s own: $e3 and $ed, the lowest bit first, on most), start, end, the data and no sum. It reads as many files as it says, then RUNs the program or jumps to it. Mastertronic\'s, Mirrorsoft\'s, Domark\'s, PSS\', Beyond\'s and Quicksilva\'s tapes',
    signs: [
      { pat: pat('B1 FB 4D 08 03 4D 17 03 91 FB 88 D0'), role: 'tape', what: 'the boot: decrypts the loader in the tape header ($0351 on) with the bytes at $0308 and $0317 and starts it' },
      { pat: pat('B3 FB 54 .. 4D 08 03 80 .. 4D 17 03 89 .. 91 FB'), role: 'tape', what: 'the boot: decrypts the loader in the tape header ($0351 on) with the bytes at $0308 and $0317, among bytes it skips' },
      // the loader, decrypted
      { pat: pat('26|66 BD A5 BD C9 .. D0 F5 20 .. .. C9 .. F0 F9 C9 .. D0'), role: 'tape', what: 'waits for the pilot byte bit by bit, then for whole pilot bytes and the sync byte' },
      { pat: pat('A9 10 2C 0D DC F0 FB AD 0D DD 4A A9 19 8D 0E DD 60'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA2\'s timer A had run out (it starts it again)', weak: true },
    ],
  },
  // Ocean's own loader (TAPClean's Ocean/Imagine), learned from Rambo's boot (Ocean); the second kind keeps it in the
  // zero page and the stack page (Arkanoid, Imagine)
  {
    id: 'ocean', name: "Ocean's tape loader",
    how: 'tape: the boot file loads over the vectors from $0316 and starts through CHRIN ($0324) at the READY prompt; its IRQ on the FLAG line starts CIA2\'s timer A from $03e0 again at each pulse, and bit 1 of the high byte it read (eor #$02 / lsr / lsr) tells a 0 from a 1, the lowest bit first; a long pilot of 0 bits, a 1 (and $aa, on the first kind), then blocks back to back of a flag byte (the border, a picture or music while it loads; bit 0: into the I/O), a page and its 256 bytes, with no sum, up to a page 0. Ocean\'s and Imagine\'s tapes of 1985-87 (Rambo, Yie Ar Kung-Fu, Comic Bakery, Ping Pong, Arkanoid, Head over Heels, Green Beret …). Mimir reads them from a .tap',
    signs: [
      { pat: pat('AD 07 DD A0 11 8C 0F DD 49 02 4A 4A 6E|66'), role: 'tape', what: 'reads a bit in its IRQ: bit 1 of CIA2\'s timer A high byte (it starts the timer again from $03e0), into the byte' },
      { pat: pat('AE 07 DD A0 11 8C 0F DD 68 85 .. 68 85 .. 68 85 .. 8A 49 02 4A 4A 66'), role: 'tape', what: 'reads a bit in its IRQ, in the zero page: bit 1 of CIA2\'s timer A high byte (it starts the timer again from $03e0), into the byte' },
      { pat: pat('4A B0 04 A9 00 85 01'), role: 'tape', what: 'stores a byte with the RAM all through ($01 = $00), unless bit 0 of the block\'s flag byte says into the I/O', weak: true },
    ],
  },
  {
    id: 'firebird', name: "Firebird's tape loader",
    how: 'tape: an IRQ on the FLAG line restarts CIA2\'s timer A (one shot from $0232), whose underflow is the bit, the top bit first; each block a pilot byte, its complement and the pilot again. The loader the boot file loads (Bubble Bobble\'s at $1c00) reads a chain of blocks: the next block\'s pilot, the block\'s number and address, 256 bytes (64 in the first), bytes it skips, their XOR and where it jumps after the block, the last one into code that decrypts what was loaded; a second loader the program calls reads files: a header of 7 bytes (number, address, the page the file ends before, where it jumps after it), 256 bytes and their XOR a block. Firebird\'s, Silverbird\'s and Rainbird\'s tapes, Psygnosis\', Odin\'s, Thor\'s, Activision\'s, Melbourne House\'s',
    signs: [
      { pat: pat('AD 0D DC 48 29 01 05 .. 85 .. 68 18 29 10 F0 .. A9 19 8D 0E DD AD 0D DD 4A 26'), role: 'tape', what: 'the IRQ that reads a bit: the FLAG line, then CIA2\'s timer A, into the byte (rol)' },
      { pat: pat('C5 .. F0 .. 49 FF C5 .. D0'), role: 'tape', what: 'waits for the pilot byte, then its complement', weak: true },
    ],
  },
  {
    id: 'tapetool', name: "TapeTool's turbo loaders (Martin Piper)",
    how: 'tape: a pulse on the FLAG line, then whether CIA1\'s timer A, one shot from 3 × TapeTurboSpeed (367 cycles by default), has run out: a 1 then, a 0 before; the top bit first, a leader of $ff $c3, the sync byte $aa. The boot loader in the tape header reads the next file (the TinyHeader: $69, the data, a checksum), the second loader reads files in checksum blocks of a page ($f0 $96; $b7 when RLE packed) in any order, from an IRQ',
    signs: [
      { pat: pat('48 A9 10 2C 0D DC F0 FB AD 04 DC CD 04 DC F0 01 18 A9 19 8D 0E DC'), role: 'tape', what: 'reads a bit: a pulse on the FLAG line, then whether CIA1\'s timer A (one shot) has run out' },
      { pat: pat('AD 0D DC A2 19 8E 0E DC 4A 26'), role: 'tape', what: 'the IRQ loader reads a bit: whether CIA1\'s timer A has run out (lsr), into the byte (rol)' },
      { pat: pat('C9 AA D0 .. 20 .. .. C9 69 D0'), role: 'tape', what: 'waits for the sync byte $aa and the TinyHeader $69', weak: true },
    ],
  },
  // the Super Snapshot V5 (LMS Technologies): its ROM holds the code it uploads to the drive and copies to $0200; a
  // file whose first byte has bit 7 set it reads as the Action Replay's Warp*25 format, with the Action Replay's code
  {
    id: 'ss-turbo', name: 'Super Snapshot turbo (LMS)', group: 'supersnapshot', main: true, claims: ['ar-warp'],
    how: 'Turbo V5, LOAD and SAVE: code for the 1541 at $0150 receives the rest fast and starts it at $0300 (a 1581 has code of its own at $0500); LOAD takes four bytes a handshake (lda $dd00 / lsr / lsr / ora $dd00 …) and stores them with code at $0200 with the ROMs banked out, SAVE sends each byte as two halves from a table, both on lines with no badline; a file whose first byte has bit 7 set is read as the Action Replay\'s Warp*25 format, with the Action Replay\'s code',
    signs: [
      { pat: pat('2C 00 DD 70 FB A0 03 EA 24 80 AD 00 DD 4A 4A EA EA 0D 00 DD'), role: 'resident', what: 'LOAD receives four bytes a handshake into $aa-$ad (lda $dd00 / lsr / lsr / ora $dd00 …)' },
      { pat: pat('A9 34 85 01 A5 AA 91 93 C8 98 48 A9 37 85 01'), role: 'resident', what: 'stores the bytes LOAD receives with the ROMs banked out ($01 = $34); it runs at $0200', span: [0, 0x33] },
      { pat: pat('85 A6 A2 08 2C 00 DD 50 FB AD 00 DD 29 DF 8D 00 DD'), role: 'resident', what: 'trades a byte with the drive a bit at a time: the file\'s first bytes (its load address, and bit 7 for Warp*25)' },
      { pat: pat('2C 00 DD 10 FB 38 AD 12 D0 E5 26 90 06 29 07 C9 02 90 F2 A5 2A 8D 00 DD'), role: 'resident', what: 'receives a byte (GET, the directory, the file copier): waits for the drive and for a line with no badline, then reads the serial bus four times' },
      { pat: pat('2C 00 DD 10 FB 38 AD 12 D0 E5 26 90 06 29 07 C9 02 90 F2 A9 07 8D 00 DD'), role: 'resident', what: 'sends a byte (SAVE, the file copier): waits for the drive and for a line with no badline, then sends it as two halves from a table' },
      { pat: pat('2C 00 DD 50 FB B1 AC EA 48 4A 4A 4A 4A AA AD 12 D0 C9 31 90 06 29 06 C9 02 F0 F3'), role: 'install', what: 'sends the drive code: each byte as two halves from a table, on a line with no badline' },
      { pat: pat('4D 2D 52 FE FF 01 4D 2D 57 50 01 23 4D 2D 57 73 01 23 4D 2D 45 50 01'), role: 'command', what: 'drive commands M-R $fffe (which drive it is), M-W $0150 and $0173 (35 bytes each) and M-E $0150: they start the code that receives the rest' },
      { pat: pat('78 20 8D 01 20 E9 F5 20 5D 01 4C 00 03'), role: 'drivecode', what: 'code for the 1541 at $0150: it receives the rest of the drive code fast, then starts it at $0300', span: [0, 0x46] },
      { pat: pat('A9 17 8D 07 1C 20 32 03 CE 89 01 20 AF 03'), role: 'drivecode', what: 'code for the 1541 at $0300: it finds the file and starts the code that reads it (at $0400, or the Warp*25 reader)', span: [0, 0x100] },
      { pat: pat('A5 43 85 C1 20 82 05 50 FE B8 AD 01 1C'), role: 'drivecode', what: 'code for the 1541 at $0400: it reads the file a sector at a time and sends it', span: [0, 0x200] },
      { pat: pat('20 83 03 20 C6 06 20 93 05 A9 00 8D 00 18'), role: 'drivecode', what: 'code for the 1541 that reads the Action Replay\'s Warp*25 sectors (the Action Replay\'s code, rearranged)', span: [0, 0x300] },
      { pat: pat('78 A0 02 8C 00 18 20 E9 F5 A9 0A 85 69'), role: 'drivecode', what: 'code for the 1541 at $0500 that SAVE uploads: it takes the bytes and writes the sectors', span: [0, 0xff] },
      { pat: pat('78 A9 D2 8D 01 40 A5 4C AE 8B 02 85 0B'), role: 'drivecode', what: 'code for the 1581 at $0503 (its serial port is the CIA at $4000)', span: [0, 0xa6] },
    ],
  },
  {
    id: 'ss-copier', name: 'Super Snapshot copiers (LMS)', group: 'supersnapshot',
    how: 'the disk copier copies a disk with code in the 1541 at $033f and $057c, and the C64 takes each sector into $0500 (lda $dd00 / lsr / lsr / eor $dd00 … eor #$f9) with code it runs from $0801 to $23ff; the file copier has code of its own for the 1541 at $0400 and talks to it with the turbo\'s routines',
    signs: [
      { pat: pat('AD 00 DD 30 FB 09 17 8D 00 DD AD 00 DD 10 FB 29 07 8D 00 DD'), role: 'resident', what: 'the disk copier receives a sector into $0500, four reads of the serial bus a byte (… eor $dd00 / eor #$f9); it runs at $176a' },
      { pat: pat('A0 00 B9 00 05 48 A2 27 8E 00 DD 2C 00 DD 70 FB'), role: 'resident', what: 'the disk copier sends the sector at $0500 to the drive' },
      // (motor and light on, the head's PCR set to $ee: other drive code starts so too, Pirate Slayer's for one)
      { pat: pat('AD 00 1C 09 0C 8D 00 1C A9 EE 8D 0C 1C'), role: 'drivecode', what: 'code for the 1541 at $033f that the disk copier uploads: it reads and writes the sectors of a track', span: [0, 0x220], weak: true },
      { pat: pat('78 20 3F 03 20 E1 04 A5 BB 20 7A 03'), role: 'drivecode', what: 'code for the 1541 at $057c that the disk copier uploads: it runs the copy of a track', span: [0, 0x160] },
      { pat: pat('32 41 9C 78 A0 02 8C 00 18 AD 00 1C 09 0C 8D 00 1C 20 E9 F5'), role: 'drivecode', what: 'code for the 1541 at $0400 that the file copier uploads: it reads and writes the files\' sectors', span: [0, 0x300] },
    ],
  },
  // a backup saved as two files: the Super Snapshot V5's (BREAK INTO 2 FILES) and the Action Replay 4's split freezes
  // start with this loader, which unp64 knows as the Action Replay v4.x Split Freeze
  {
    id: 'freezer-split', name: 'Split freeze loader (Action Replay, Super Snapshot)', kernal: true,
    how: 'the first file of a backup saved as two: it copies the top of memory it holds to $d000 with the I/O banked out, puts a "1" in front of the name it was loaded by and loads that file, the rest of the backup, over itself; the KERNAL LOAD returns into the backup\'s start at $080d',
    signs: [
      { pat: pat('78 E6 01 A2 .. A0 00 B9 47 08 99 00 D0 C8 D0 F7 EE 16 08 EE 19 08 CA D0 EE C6 01 20 38 08 C8 84 B9 A9 08 48 A9 0C 48 8A 4C D5 FF'), role: 'resident', what: 'copies its pages to $d000 with the I/O banked out, then loads the second file over itself' },
      { pat: pat('A5 BB D0 02 C6 BC C6 BB E6 B7 A9 31 91 BB 60'), role: 'resident', what: 'puts a "1" in front of the file name: the second file is "1" and the first file\'s name' },
    ],
  },
];
const BY_ID = new Map(KNOWN.map(k => [k.id, k]));
/** the classic 2-bit receive loop: the Covert Bitops loader's, and many older loaders' */
const CLASSIC = pat('AD 00 DD 4A 4A 4D 00 DD 4A 4A 4D 00 DD 4A 4A 4D 00 DD');

/** instructions that read or write an absolute address (the drive's VIA registers in drive code) */
const ABS_OPS = new Set([0xad, 0x8d, 0x2c, 0xae, 0x8e, 0xac, 0x8c, 0x0d, 0x2d, 0x4d, 0x6d, 0xcd, 0xec, 0xcc, 0xee, 0xce, 0x0e, 0x2e, 0x4e, 0x6e, 0xed]);
/** instructions that read $dd00 (indexed forms from $dcxx reach it too, as Krill's NTSC loop does) */
const READ_OPS = new Set([0xad, 0x0d, 0x2d, 0x4d, 0x6d, 0x2c, 0xcd, 0xae, 0xac]);
const READ_X_OPS = new Set([0x1d, 0x3d, 0x5d, 0x7d, 0xbd, 0x19, 0x39, 0x59, 0x79, 0xb9]);

const KERNAL_SERIAL: Record<number, string> = { 0xffb1: 'LISTEN', 0xff93: 'SECOND', 0xffa8: 'CIOUT', 0xffae: 'UNLSN', 0xffb4: 'TALK', 0xff96: 'TKSA', 0xffa5: 'ACPTR', 0xffab: 'UNTLK' };

/** the encodings a name can be written in: PETSCII upper case, PETSCII lower case (shifted), screen codes, ASCII */
const encodings = (s: string): Pattern[] => {
  const up = [...s.toUpperCase()].map(c => c.charCodeAt(0));
  const letter = (c: number) => c >= 0x41 && c <= 0x5a;
  return [up, up.map(c => (letter(c) ? c + 0x80 : c)), up.map(c => (letter(c) ? c - 0x40 : c)), up.map(c => (letter(c) ? c + 0x20 : c))].map(b => b.map(x => new Set([x])));
};

/** A known loader's own code (one of its signs) or its name (in any of the four ways a C64 writes text) in these
 *  bytes: a file of a disk read for that loader (c64/krill-disk.ts) shows its code so. */
export function loaderCodeIn(id: LoaderId, bytes: Uint8Array): boolean {
  const k = KNOWN.find(x => x.id === id);
  if (!k) return false;
  const has = (p: Pattern) => {
    const first = p[0];
    for (let a = 0; a + p.length <= bytes.length; a++) {
      if (first && !first.has(bytes[a])) continue;
      let i = 1;
      for (; i < p.length; i++) { const s = p[i]; if (s && !s.has(bytes[a + i])) break; }
      if (i === p.length) return true;
    }
    return false;
  };
  return k.signs.some(s => !s.weak && has(s.pat)) || (!!k.text && encodings(k.text).some(has));
}

export function findLoaders(ctx: Ctx, blocks: Block[], copies: readonly RelocCopy[] = []): LoaderFinding[] {
  const { mem, owner, insLen, codeOwner, L } = ctx;
  const inCode = (a: Addr) => insLen[a] > 0 || codeOwner[a] >= 0;
  const find = (p: Pattern, from = 0, to = 0x10000): Addr[] => {
    const out: Addr[] = [], first = p[0];
    for (let a = from; a + p.length <= to; a++) {
      if ((first && !first.has(mem[a])) || owner[a] < 0) continue;
      let i = 1;
      for (; i < p.length; i++) { const s = p[i]; if (s && !s.has(mem[a + i])) break; }
      if (i === p.length && owner[a + p.length - 1] === owner[a]) out.push(a);
    }
    return out;
  };
  const blockAt = (a: Addr) => blocks.find(b => a >= b.start && a < b.end);
  /** a traced routine holds the match: the part is that code block */
  const around = (a: Addr, n: number): [Addr, Addr] => { const b = blockAt(a); return b && b.type === 'code' && b.end - b.start <= 0x400 && inCode(a) ? [b.start, b.end] : [a, a + n]; };
  /** code kept here to run elsewhere: the bytes of its span, as far as the file goes */
  const spanned = (a: Addr, [from, to]: [number, number]): [Addr, Addr] => { let end = Math.min(0x10000, a + to); while (end > a + 1 && owner[end - 1] !== owner[a]) end--; return [a + from, end]; };

  const findings: LoaderFinding[] = [];
  const overlaps = (s: Addr, e: Addr) => findings.some(f => f.parts.some(p => p.start < e && p.end > s));

  // ---- the known loaders ----
  for (const k of KNOWN) {
    const parts: LoaderPart[] = [];
    let own = false;
    const weak = new Set<LoaderPart>(), kept = new Set<LoaderPart>();
    for (const s of k.signs) {
      for (const a of find(s.pat)) {
        // (its own code counts even inside a routine that also has what other loaders have)
        if (!s.weak) own = true;
        const [start, end] = s.page ? [a, Math.min(0x10000, a + 0x100)] : s.fixed && a >= s.fixed[0] && a < s.fixed[1] ? s.fixed
          : s.span && (s.role === 'drivecode' || !inCode(a)) ? spanned(a, s.span) : around(a, s.pat.length);
        const there = parts.find(p => p.start < end && p.end > start);
        // a routine found by what others have too is named by what is its own
        if (there) { if (!s.weak && weak.has(there)) { if (!kept.has(there)) there.what = s.what; weak.delete(there); } continue; }
        const part: LoaderPart = { start, end, role: s.role, what: s.what };
        if (s.apart) part.apart = true;
        parts.push(part);
        if (s.weak) { weak.add(part); if (s.keep) kept.add(part); }
      }
    }
    // what other loaders have too counts only with its own code
    if (!own) parts.length = 0;
    if (k.text) for (const e of encodings(k.text)) for (const a of find(e)) if (!inCode(a)) parts.push({ start: a, end: a + e.length, role: 'text', what: `its name, "${k.text.replace(/\.$/, '')}"` });
    // its name alone could be any text: it counts with its code, or (below) next to drive commands
    if (parts.length) findings.push({ id: k.id, name: k.name, sure: 'match', how: k.how, parts: parts.sort((x, y) => x.start - y.start) });
  }
  // another make's code that this one has too is this one's, when its own code is there (its parts move over below,
  // after the parts are merged, so that each keeps what it is)
  const claimed = new Map<LoaderId, LoaderFinding>();
  for (const f of findings) for (const id of BY_ID.get(f.id)?.claims ?? []) if (findings.some(x => x.id === id)) claimed.set(id, f);
  // ---- a snapshot opened from $0200: a known loader's code in the zero page or the stack, which it holds ----
  for (const f of ctx.files) {
    if (!f.vsf) continue;
    let ram: Uint8Array;
    try { ram = parseVsf(f.vsf).ram; } catch { continue; }
    for (const k of KNOWN) for (const s of k.signs) {
      if (s.page || s.fixed || s.weak) continue;
      for (let a = 0; a + s.pat.length <= 0x200; a++) {
        if (!s.pat.every((x, i) => owner[a + i] < 0 && (!x || x.has(ram[a + i])))) continue;
        const part: LoaderPart = { start: a, end: a + s.pat.length, role: s.role, what: `${s.what}, in the ${a < 0x100 ? 'zero page' : 'stack'}, which this snapshot is opened without`, outside: true };
        const known = findings.find(x => x.id === k.id);
        if (known) known.parts.push(part);
        else findings.push({ id: k.id, name: k.name, sure: 'match', how: k.how, parts: [part] });
      }
    }
  }
  const named = (f: LoaderFinding) => f.parts.some(p => p.role !== 'text');

  // ---- what every disk loader has ----
  const generic: LoaderPart[] = [];
  /** drive commands that put code into the drive or start it: M-E, and M-W of more than a few bytes (M-R reads, and
   *  a short M-W sets a value, such as the device number at $0077) */
  const uploads = new Set<LoaderPart>();
  // drive commands: "M-W" lo hi length, "M-E" lo hi, "M-R" lo hi length; some loaders send them backwards ("W-M")
  for (const [c, name] of [[0x57, 'M-W'], [0x45, 'M-E'], [0x52, 'M-R']] as const) {
    const plausible = (lo: number, hi: number) => hi <= 0x07 || hi >= 0xc0;
    for (const a of find([new Set([0x4d]), new Set([0x2d]), new Set([c])])) {
      if (inCode(a) || a + 5 > 0xffff || !plausible(mem[a + 3], mem[a + 4])) continue;
      const at = mem[a + 3] | (mem[a + 4] << 8), n = c === 0x45 ? 5 : 6;
      const p: LoaderPart = { start: a, end: a + n, role: 'command', what: `drive command ${name} $${h(at)}${c === 0x45 ? ': starts the code there in the drive' : c === 0x57 ? `, ${mem[a + 5]} bytes into the drive` : ': reads the drive' + (at >= 0xc000 ? "'s ROM (which drive it is)" : "'s memory")}` };
      generic.push(p);
      if (c === 0x45 || (c === 0x57 && mem[a + 5] > 4)) uploads.add(p);
    }
    for (const a of find([new Set([c]), new Set([0x2d]), new Set([0x4d])])) {
      if (inCode(a) || a < 3 || !plausible(mem[a - 1], mem[a - 2])) continue;
      const at = mem[a - 1] | (mem[a - 2] << 8);
      const p: LoaderPart = { start: a - (c === 0x45 ? 2 : 3), end: a + 3, role: 'command', what: `drive command ${name} $${h(at)}, stored backwards (sent from its end)` };
      generic.push(p);
      if (c !== 0x52) uploads.add(p);
    }
  }
  // 1541 code: the drive's VIA registers ($1800 serial port, $1c00 disk controller) and GCR reads (bvc * / lda $1c01)
  const hits: { a: Addr; w: number }[] = [];
  for (let a = 0; a + 2 < 0x10000; a++) {
    if (owner[a] < 0 || inCode(a)) continue;
    const op = mem[a], lo = mem[a + 1], hi = mem[a + 2];
    if (op === 0x50 && lo === 0xfe) hits.push({ a, w: 2 });
    else if (ABS_OPS.has(op) && (hi === 0x18 || hi === 0x1c) && lo <= 0x0f) hits.push({ a, w: hi === 0x1c && lo === 0x01 ? 2 : 1 });
  }
  for (let i = 0; i < hits.length;) {
    let j = i, w = hits[i].w;
    while (j + 1 < hits.length && hits[j + 1].a - hits[j].a <= 160) w += hits[++j].w;
    const vias = hits.slice(i, j + 1).filter(x => x.w === 1 || mem[x.a] !== 0x50).length;
    if (w >= 5 && vias >= 3) {
      let start = hits[i].a, end = hits[j].a + 3;
      const b = blockAt(start);
      if (b && b.type !== 'code' && start - b.start <= 0x200) start = b.start;
      const e = blockAt(end - 1);
      if (e && e.type !== 'code' && e.end - end <= 0x200) end = e.end;
      generic.push({ start, end, role: 'drivecode', what: 'code for the 1541: it is uploaded to the drive and runs there (VIA registers $1800 and $1c00, GCR bytes from $1c01)' });
    }
    i = j + 1;
  }
  // the receive loop: $dd00 read at least four times within 48 bytes
  const reads: Addr[] = [];
  for (let a = 0; a + 2 < 0x10000; a++) {
    if (owner[a] < 0) continue;
    const op = mem[a], lo = mem[a + 1], hi = mem[a + 2];
    if ((READ_OPS.has(op) && lo === 0x00 && hi === 0xdd) || (READ_X_OPS.has(op) && hi === 0xdc && lo >= 0xc0)) reads.push(a);
  }
  for (let i = 0; i < reads.length;) {
    let j = i;
    while (j + 1 < reads.length && reads[j + 1] - reads[i] <= 48) j++;
    if (j - i >= 3) {
      const [start, end] = around(reads[i], reads[j] + 3 - reads[i]);
      const span = mem.subarray(start, end);
      const atn = find(pat('8C|8D|8E 02 DD'), start, end).length > 0;
      const twoBit = [...span.keys()].some(k => (span[k] === 0x4a && span[k + 1] === 0x4a) || (span[k] === 0x6a && span[k + 1] === 0x6a));
      const classic = find(CLASSIC, start, end).length > 0;
      generic.push({ start, end, role: 'resident', what: classic ? 'receive loop: the classic 2-bit loop (lda $dd00 / lsr / lsr / eor $dd00 …), as in the Covert Bitops loader and many older loaders' : `receive loop: reads the serial bus at $dd00 ${j - i + 1} times (${atn ? '2-bit + ATN through $dd02' : twoBit ? '2-bit' : '1-bit'})` });
      i = j + 1;
    } else i++;
  }
  // a name next to a drive command (Krill's installer sends "M-E" lo hi "KRILL.") is enough
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i];
    if (named(f)) continue;
    if (f.parts.some(t => generic.some(c => c.role === 'command' && c.end <= t.start + 1 && t.start - c.end <= 8))) continue;
    findings.splice(i, 1);
  }
  const evidence = generic.filter(p => !overlaps(p.start, p.end));
  // the KERNAL's serial bus calls send the drive code and the commands (only counted when there is a loader to send)
  if (evidence.length || findings.length) {
    const calls = new Map<Addr, string[]>();
    for (let a = 0; a + 2 < 0x10000; a++) {
      if (insLen[a] !== 3 || mem[a] !== 0x20) continue;
      const name = KERNAL_SERIAL[mem[a + 1] | (mem[a + 2] << 8)];
      if (!name) continue;
      const [s] = around(a, 3);
      calls.set(s, [...new Set([...(calls.get(s) ?? []), name])]);
    }
    const all = [...new Set([...calls.values()].flat())];
    for (const s of calls.keys()) { const [start, end] = around(s, 3); evidence.push({ start, end, role: 'install', what: `talks to the drive through the KERNAL (${all.join(', ')}): sends the drive code and its commands` }); }
  }
  if (evidence.length) {
    // one known disk loader, or loaders of one make (the Action Replay's): these are its parts; otherwise they are a
    // loader of their own
    const disk = findings.filter(f => { const k = BY_ID.get(f.id); return !k?.kernal && !k?.protection && !claimed.has(f.id) && !k?.signs.every(s => s.role === 'tape'); });
    const makes = new Set(disk.map(f => BY_ID.get(f.id)?.group ?? f.id));
    const known = makes.size === 1 ? disk.find(f => BY_ID.get(f.id)?.main) ?? disk[0] : null;
    const keep = evidence.filter(p => !(known && p.role === 'resident' && known.parts.some(q => q.role === 'resident')));
    if (known) known.parts.push(...keep.filter(p => !known.parts.some(q => q.start < p.end && q.end > p.start)));
    else if (keep.some(p => p.role === 'drivecode' || p.role === 'resident' || uploads.has(p))) {
      const how = keep.find(p => p.role === 'resident')?.what.replace(/^receive loop: /, '') ?? 'its own code in the drive';
      findings.push({ id: 'fastloader', name: 'A fast loader (not one of the known ones)', sure: 'likely', how, parts: keep });
    }
  }
  for (const f of findings) f.parts = merged(f.parts);
  for (const [id, f] of claimed) {
    const i = findings.findIndex(x => x.id === id);
    if (i < 0 || !findings.includes(f)) continue;
    const name = BY_ID.get(id)!.name.replace(/ \(.*\)$/, '');
    // (what the claiming loader has found itself, by its own description of that code, stays as it is)
    const mine = f.parts.slice();
    f.parts.push(...findings[i].parts.filter(p => !mine.some(q => q.start < p.end && q.end > p.start)).map(p => ({ ...p, what: `${p.what} (the ${name}'s code)` })));
    f.parts.sort((x, y) => x.start - y.start);
    findings.splice(i, 1);
  }

  // ---- tape: CIA1's FLAG line (the datasette's read line) and a timer to measure the pulses ----
  const flag = [...find(pat('AD 0D DC 29 10')), ...find(pat('A9 10 2C 0D DC')), ...find(pat('A9 90 8D 0D DC'))].filter(inCode);
  const timers = [...find(pat('AD|AE|AC 04|05|06|07 DC|DD')), ...find(pat('8D|8E|8C 0E|0F DC|DD'))].filter(inCode);
  // a known tape loader is that loader's
  const tape = flag.filter(a => timers.some(t => Math.abs(t - a) <= 256) && !overlaps(a, a + 5));
  if (tape.length) {
    const parts: LoaderPart[] = [];
    for (const a of tape) { const [start, end] = around(a, 5); if (!parts.some(p => p.start === start)) parts.push({ start, end, role: 'tape', what: 'tape turbo: waits for pulses on the FLAG line ($dc0d bit 4) and times them with a CIA timer' }); }
    // one known tape loader found: these are its (its set-up, the FLAG interrupt switched on), not a loader of their own
    const known = findings.filter(f => BY_ID.get(f.id)?.signs.every(s => s.role === 'tape'));
    if (known.length === 1) known[0].parts = merged([...known[0].parts, ...parts.filter(p => !known[0].parts.some(q => q.start < p.end && q.end > p.start)).map(p => ({ ...p, what: 'sets up the FLAG line ($dc0d bit 4) and a CIA timer to read the tape' }))]);
    else findings.push({ id: 'tape', name: 'A tape turbo loader', sure: 'likely', how: 'reads the datasette through CIA1’s FLAG line and measures the pulses with a timer', parts });
  }

  // ---- the KERNAL's LOAD ----
  const loads: LoaderPart[] = [];
  for (let a = 0; a + 2 < 0x10000; a++) if (insLen[a] === 3 && mem[a] === 0x20 && mem[a + 1] === 0xd5 && mem[a + 2] === 0xff) loads.push({ start: a, end: a + 3, role: 'kernal', what: 'loads a file with the KERNAL (jsr LOAD, $ffd5)' });
  // and in code a loop copies elsewhere before it runs there, not relocated yet (the trace reads it where it runs only
  // then): decoded from where the jump into it goes. The Last Ninja +Triad's trainer copies its loader from $ca00 to
  // $0400, where the game calls it
  for (const c of copies) {
    const at = copiedCode(mem, c, decode(mem, c.jump).target!, 1024, a => insLen[a] > 0);
    for (const a of at) if (mem[a] === 0x20 && mem[a + 1] === 0xd5 && mem[a + 2] === 0xff && !loads.some(p => p.start === a)) {
      loads.push({ start: a, end: a + 3, role: 'kernal', what: `loads a file with the KERNAL (jsr LOAD, $ffd5), in the bytes the loop at ${$4(c.loop)} copies to ${$4(c.to)}: it runs at ${$4(c.to + a - c.start)} (relocate ${$4(c.start)}-${$4(c.end - 1)} to read it there)` });
    }
  }
  loads.sort((x, y) => x.start - y.start);
  if (loads.length) findings.push({ id: 'kernal', name: 'KERNAL LOAD', sure: 'match', how: 'the standard load through $ffd5 (slow, or as fast as a cartridge or JiffyDOS makes it)', parts: loads });

  for (const f of findings) {
    const where = f.parts.filter(p => p.role !== 'text').slice(0, 4).map(p => `${p.role === 'drivecode' ? 'drive code' : p.role === 'command' ? 'drive command' : p.role} ${$4(p.start)}${p.outside ? ' (not opened: Settings → Analysis → include the zero page and the stack)' : ''}`).join(', ');
    L(f.id === 'kernal' ? 'info' : 'ok', `Loader: ${f.name}${f.sure === 'likely' ? ' (by its traits)' : ''}: ${f.how}; ${where}${f.parts.length > 4 ? ', …' : ''}`, f.parts[0]?.start ?? null, 'loader');
  }
  return findings;
}

const h = (a: Addr) => a.toString(16).padStart(4, '0');

/** parts in address order; parts of the same kind that overlap (or code a few bytes apart) become one */
function merged(parts: LoaderPart[]): LoaderPart[] {
  const out: LoaderPart[] = [];
  for (const p of [...parts].sort((x, y) => x.start - y.start || y.end - x.end)) {
    const gap = p.role === 'resident' ? 32 : p.role === 'command' || p.role === 'text' || p.role === 'kernal' ? -1 : 0;
    const q = [...out].reverse().find(x => x.role === p.role && !x.outside === !p.outside);
    if (q && p.start <= q.end + gap && !(p.apart && p.start >= q.end)) { q.end = Math.max(q.end, p.end); continue; }
    out.push({ ...p });
  }
  return out;
}
