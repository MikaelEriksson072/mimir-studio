# C64 Ultimate

Mimir can work with a real C64 on your network: a **C64 Ultimate**. That is a 1541 Ultimate-II+ (or II+L) in a real
C64's cartridge port, an Ultimate 64 (Elite, Elite II), or a Commodore 64 Ultimate. Mimir talks to the device's web
server over the network. You build the program in Mimir and run it on the real machine with one key, put disk images in
its drives, read its memory into Mimir to take apart, compare it with your program, write bytes into it while it runs,
reset and pause it, and type on it. An Ultimate 64 and a Commodore 64 Ultimate also send their picture and sound, which
Mimir shows in a window of its own, and take keys and a joystick from your PC's keyboard.

Use this part when you want to see your program on real hardware, or to look into what runs on your real C64.

> **Note:** The file manager reaches the same device over FTP, to copy files and disk images to and from it. See
> [the file manager](12-file-manager.md).

## What you need

- A C64 Ultimate on the same network as your computer. An Ultimate-II+ or Ultimate 64 needs firmware 3.11 or later;
  any firmware of a Commodore 64 Ultimate works.
- The device's web remote control switched on: in the device's menu, Network settings → Services.
- Its address. The device shows it in its menu (`F2`, Network settings; or `F1` on the menu's first screen), or Mimir
  finds it for you.
- Its network password, if you have set one on the device (firmware 3.12 and later).

The picture and sound need an Ultimate 64 or a Commodore 64 Ultimate (a 1541 Ultimate's C64 has them on its own video
output), and a network cable in the device: see [Its screen](#its-screen-picture-and-sound). Keys and a joystick from
the PC need an Ultimate 64 or a Commodore 64 Ultimate with firmware from June 2026 or later.

## Setting the address

Give Mimir the device's address once; it is kept for every project.

1. Open Settings (`Ctrl+,`) → Toolchain → **C64 Ultimate**, or press the **Ultimate** button in the title bar.
2. Type the **Address**: an IP address or a host name, as `192.168.1.64`. `http://` and a port may be part of it.
   Or press **Find on the network**: Mimir asks the local network which C64 Ultimates are on it, and lists each with
   its product, name and firmware. Click one to take its address.
3. If the device has a network password, type it in **Network password**.
4. In Settings, **Test** asks the device at the address what it is before you save it (*It answers: Ultimate 64 Elite
   "u64", firmware 3.14d, core 1.49; 2 drives.*). Press **Save settings**. In the C64 Ultimate window, press
   **Connect**.

**Find on the network** only reaches devices on your computer's own network: one behind another router does not hear
the search. Give its address instead.

The password is kept as you typed it in the app's settings file on this computer, and goes over the network
unencrypted, as the device's web server takes it.

Once the device has answered, the **Ultimate** button in the title bar lights up in the accent colour.

## The C64 Ultimate window

The **Ultimate** button in the title bar opens the window *C64 Ultimate*. It is also in the menu on the arrow beside
**Build & Run** (**C64 Ultimate…: its window**), in the menu on the Assembler's **Run** arrow, and in the command
palette (**C64 Ultimate: the window of the real C64 on the network**).

<!-- shot: ultimate-window
setup: no address set (a new profile); the showcase demo loaded; the Ultimate button in the title bar. No device answers here, so the picture shows the window before it is connected
area: the C64 Ultimate dialog
callouts:
1. the Address field
2. the Network password field
3. Connect
4. Find on the network
5. the status line under them
6. the part The C64
7. the part Send to it
8. the part Its drives
9. the part The C64's memory
10. the part Its keyboard
-->
![The C64 Ultimate window before a device is set: it asks for the address, and its buttons are grey](images/ultimate-window.png)

1. **Address** — the device's IP address or host name.
2. **Network password** — only when the device has one.
3. **Connect** — keeps the address in the settings and asks the device what it is. Once it has answered, the button
   is **Refresh**: ask again, also what is in its drives.
4. **Find on the network** — lists the C64 Ultimates on your network; a click on one uses its address.
5. **The status line** — with no address it asks for one, as here. Once the device has answered it says what it is
   (*Connected: Ultimate 64 Elite "u64", firmware 3.14d, core 1.49 at 192.168.1.64*), or else why not, in words.
6. **The C64** — the machine's buttons.
7. **Send to it** — Build & Run on it, and a file from your computer.
8. **Its drives** — the disks for the device, and its drives A and B once it has answered.
9. **The C64's memory** — read, compare and write its memory.
10. **Its keyboard** — type on it.

The picture shows the window before a device is set: the buttons stay grey until the device has answered, and the
drives are listed only then. One call goes to the device at a time.

### The C64

| Button | What it does |
|---|---|
| **Show its screen** | Opens the window with the C64's picture and sound. See [Its screen](#its-screen-picture-and-sound). Grey for a 1541 Ultimate. |
| **Reset** | Pulls the C64's reset line: the program in memory stays, the C64 starts anew. |
| **Reboot** | The device sets its cartridge up anew (as its settings say), then resets the C64. |
| **Pause** | Holds the CPU: the picture stands still, the timers go on. |
| **Resume** | Lets the CPU go on. |
| **Menu button** | Presses the device's menu button: its menu comes up on the C64's screen, or goes away again. |
| **Power off** | Switches the machine off. Only on a device that is the whole C64. |

### Send to it

- **Build & Run on it** builds the project and runs it on the C64, as `Alt+F5` does. See
  [Build & Run on it](#build--run-on-it).
- **Send a file…** sends a file from your computer: a `.prg` is put in memory and run, a `.crt` is started as a
  cartridge, a disk image (`.d64`, `.g64`, `.d71`, `.g71`, `.d81`) is put in drive A, and a `.sid` or `.mod` is played
  by the device's own player.

### Its drives

At the top is the row **Disks for the C64 Ultimate**: a numbered button for each disk mounted in Mimir. See
[Changing disks](#changing-disks).

Then a row for each of the device's drives (A and B), which says what the drive is and has
(`Drive A (device 8, 1541): demo.d64`), with:

| Button | What it does |
|---|---|
| **Put … in it** | Puts the disk in Mimir's drive 8, as it is now, in this drive. |
| **Image…** | Puts a disk image from your computer in this drive. The dialog opens where the disk mounted in Mimir is, else where you last picked one. |
| **Eject** | Takes the disk out. |
| **Switch off** / **Switch on** | A drive switched off is not on the C64's serial bus. |
| **Reset** | Resets the drive: a loader's code in it is gone. |

A disk you put in a drive is a copy on the device: the file on your computer is never written.

### The C64's memory

Give a range in hex in **From** and **To** (`$0801` to `$cfff` to start with), then:

- **Open as a program** reads that memory and opens it in Mimir as a new program (`ultimate-0801-cfff.prg`), to
  analyse and take apart like any file.
- **Save as PRG…** reads it and saves it as a PRG that loads where it was read.
- **Compare with the program** reads the memory where each of the project's files loads and lists, per file, whether
  it is the same or how many bytes differ and where the first one is. **Show $xxxx** goes to that place in the
  listing. It tells you what the running program has changed, or that another program is in memory.

**Hold the CPU meanwhile** (on by default) pauses the C64 while the memory is read, so all of it is of one moment, and
lets it run on afterwards. Off, a running C64 is read as it runs, and a paused one stays paused.

The memory is read the way the device reads it, through the C64's bus. So you get ROM and I/O where the program has
them banked in, not the RAM under them. The CIAs' interrupt registers and the VIC-II's collision registers are not read
(a read would change them); they are given as 0.

To write, give an address in **Write at** and the bytes in **Bytes (hex)** (`a9 00` or `$a9,$00`), then **Write** (or
`Enter`). The bytes go straight into the running C64's memory: `$d020` with `00` turns the border black. `$00` and `$01`
cannot be written this way.

### Its keyboard

Type a text in **Type**, leave **RETURN after it** ticked to press RETURN after it, and press **Type it** (or
`Enter`). The text goes through the KERNAL's keyboard buffer, ten keys at a time, so it works at READY and in programs
that read the keyboard through the KERNAL. `load"$",8` with RETURN after it loads the directory of the disk in drive A
(when drive A is device 8), and `list` shows it.

To type live, key by key, use the picture in the screen window: see [Keys and joystick](#keys-and-joystick).

## Build & Run on it

`Alt+F5` builds the project and runs it on the real C64. It is also in the menu on the arrow beside **Build & Run**
(**C64 Ultimate at …: build with KickAss.jar and run on it**), in the window's **Send to it**, and in the command
palette. In an Assembler project it is in the menu on **Run**'s arrow and works in the editor too: it builds the main
file and starts it, a project that is a cartridge as a cartridge. See [the Assembler](10-assembler.md).

With no address set, the C64 Ultimate window opens and asks for one.

Otherwise the program is built and verified as for `F5` (the scripts that run before Build & Run run too; see
[building](07-export-build.md)), and then sent:

1. If the project has a disk in Mimir's drive 8, the disk goes into the device's drive A as it is built now, with the
   project's files that came from it written back.
2. A cartridge project starts the rebuilt cartridge. A project whose program is the disk's first file, with no start
   set, starts the disk's own boot: the C64 is reset and `LOAD"*",8,1` is typed at READY.
3. Otherwise the program goes into memory and is started as Build & Run starts it:
   - a program that starts with `RUN`: the device resets the C64, puts it in memory and types `RUN`;
   - a program with another start: it is put in memory, Mimir waits until the C64 is at READY (at most 6 seconds),
     writes the project's other files where they load, and types `SYS` with the start. When the start needs another
     `$01` or the I/O set as it was, a small start routine goes into memory first and `SYS` goes there.

The Build output and a message say what was done: *The Ultimate 64 Elite "u64" at 192.168.1.64 runs it: RUN typed by
the device, demo.d64 in its drive A (device 8)*.

Some things cannot be sent, and Mimir says so:

- A VICE snapshot cannot be restarted on a real C64: its CPU, VIC and CIA state cannot be put back over the network.
  Build & Run restarts it in Mimir's C64 or VICE.
- A tape is not sent: the device's tape player is not in its network API.
- Files that load over the system's memory or the I/O at READY are not written; the message lists them.
- A program that loads over BASIC's work area or the screen at READY gets a warning: what is typed at READY may write
  over it.

`F5` stays Mimir's C64 or VICE: the C64 Ultimate is a key of its own.

## Its screen: picture and sound

An Ultimate 64 and a Commodore 64 Ultimate can send the C64's picture and sound over the network. **Show its screen**
(in the part *The C64* of the window, or **C64 Ultimate: show the screen of the C64 at …** in the command palette) opens
them in a window of their own, titled *… at 192.168.1.64 · its screen*.

It is not a dialog: it stays open beside the code, so you see and hear there what `Alt+F5` starts. Move it by its head
and size it by its corner; its size is remembered. The picture fills the window with sharp pixels, in Mimir's C64
colours. Close it with its **×** (or `Esc` when the picture does not have the keys); the device is then told to stop
sending.

Under the picture are a line that says where the keys go and how the picture comes, the row of
[disk buttons](#changing-disks), and these:

| Control | What it does |
|---|---|
| **Picture from** | Where the picture comes from: **Stream (with sound)**, **Memory, on a click**, or **Memory, 1 / 2 / 5 / 10 / 25 a second**. Remembered. |
| **Keyboard** / **Joystick 2** / **Joystick 1** | What the PC's keys are when the picture has the focus. See [Keys and joystick](#keys-and-joystick). |
| **Sound** | The C64's sound heard on this computer, or not. Remembered. |
| **Reset**, **Pause**, **Resume** | As in the C64 Ultimate window. |
| **Take a picture** | With *Memory, on a click*: read the memory once and draw the picture. |
| **Try again** | When it did not work: ask the device again. |
| **Window…** | The C64 Ultimate window, over the screen, which goes on. |

The status line says how it goes: `384 × 272 · 50 frames/s · sound 47983 Hz`, with `· n packets lost` when some of
the network's packets did not arrive.

### The stream needs a network cable

The device sends its picture and sound through its wired Ethernet port only, also when you reach it over Wi-Fi. A device
with no cable in it says no. The window then switches by itself to **Memory, 2 a second** and says so in a message:
the picture is drawn from the C64's memory instead, without sound. To get the stream, connect a cable from the device
to the same network as your computer and choose **Stream (with sound)** again.

### The picture from memory

Without the stream, Mimir draws the screen from what it reads of the C64's memory, a few times a second: the VIC-II's
registers, the screen, the colours, the characters or the bitmap, and the sprites. It works over Wi-Fi, but:

- it has no sound;
- it shows what the VIC-II's registers say at the moment of the read: no raster effects, no split screens, a sprite
  used twice on the screen shows once;
- a colour that changes shows a few pictures late;
- memory the VIC-II reads under the I/O area (`$D000-$DFFF`) is not seen, and the status line says so.

> **Note:** Each read halts the C64's CPU for a moment while the bytes are copied, about a millisecond for the screen
> and more for a bitmap. A program that counts cycles, as most demos and fast loaders do, can crash from that. For
> those, choose **Memory, on a click**: nothing is read until you press **Take a picture**, and the keys and the
> joystick still go to the C64. Fewer pictures a second disturb less. The stream does not touch the C64 at all.

### When nothing comes

If the device says it sends but nothing arrives within three seconds, the window says so: *Nothing comes from the C64
Ultimate at … yet, though it said it sends to … (UDP). A firewall on this computer may be holding it back*. Let Mimir
Studio receive from private networks (Windows asks the first time), then show the screen again.

## Keys and joystick

Click the picture in the screen window: it gets a frame in the accent colour, and the keys you hold down on the PC are
held down on the real C64's keyboard. A key held stays held, as on the real keyboard, and everything is let go when the
picture loses the focus, when the joystick's port changes and when the window closes.

| PC key | C64 key |
|---|---|
| Letters, digits | The same keys. |
| `Enter` | RETURN |
| `Backspace`, `Delete` | INST/DEL |
| `Insert` | SHIFT + INST/DEL (insert) |
| `Home` | CLR/HOME |
| `Esc` | RUN/STOP (the window does not close) |
| `Tab`, `Ctrl` | CTRL |
| Left `Alt` | C= |
| `Shift` | SHIFT |
| `→`, `↓` | The cursor keys. |
| `←`, `↑` | SHIFT and the cursor keys. |
| `F1`, `F3`, `F5`, `F7` | The same keys. |
| `F2`, `F4`, `F6`, `F8` | SHIFT and `F1`, `F3`, `F5`, `F7`. |
| Punctuation | By the character it types: `"` is SHIFT and 2. |
| `Page Up` | RESTORE |
| `Page Down` | Not sent: the next disk. See [Changing disks](#changing-disks). |

With **Joystick 2** or **Joystick 1** chosen under the picture, the arrow keys (or `8` `2` `4` `6` on the number pad)
are the joystick's directions and Right `Ctrl` (or `0` on the number pad) its fire button; the other keys stay the
keyboard's, so you can press SPACE with the fire button down. Most games read the joystick in port 2.

A device whose firmware has no call for keys takes what you type through the KERNAL's keyboard buffer instead, and a
message says so. That works at READY and in programs that ask the KERNAL for keys, but not in a program that reads the
keyboard itself, and there is no joystick. When the running program does not take the keys from the buffer, a message
says that the C64 does not take the keys typed.

## Changing disks

A game or a demo on several disks asks you to turn the disk or insert the next one. The row **Disks for the C64
Ultimate** makes that one click, without a debugger running. It is under the picture in the screen window, and at the
top of **Its drives** in the C64 Ultimate window.

1. Mount the disks in Mimir, in the order they go in: **Mount disks…** in the row, or as in
   [opening files](02-opening-files.md).
2. Each disk gets a numbered button. A click puts that disk in the device's drive A (a copy on the device) and the
   same disk in Mimir's drive 8, so the two stay in step. The disk Mimir last put in drive A is pressed.
3. **Next disk** puts the next one in (after the last, the first). In the screen window, `Page Down` does the same,
   also while the keys go to the C64, so you can press SPACE on the picture right after.

The row says which disk is in drive A (*disk-b.d64 in drive A (device 8)*), and **Add…** mounts more disks beside these.
A click on a disk button does not take the keys from the picture.

## Music on its SID

To hear a tune on the real SID chip:

- in the [library](05-graphics-memory-library.md), right-click a SID and choose **Play on the C64 Ultimate (its own
  SID)**;
- in the listing, put the cursor on a music block and choose **C64 Ultimate: play the music block at the cursor on its
  SID** in the command palette;
- or send a `.sid` or `.mod` file with **Send a file…**.

The device's own player plays it.

## Its colours

In [Paint](18-paint.md) you can change how the sixteen colours look, and send the palette to the device: see
[To the C64 Ultimate](18-paint.md#to-the-c64-ultimate). `Alt+F5` in Paint shows the picture you draw on the device.

## Messages

| Message | What to do |
|---|---|
| *No C64 Ultimate answers at …: nothing came in 5 s. Is it switched on, and on the same network as this computer?* | Check the device is on, its address, and its network. |
| *No C64 Ultimate answers at …: the name is not known on this network* | Use its IP address instead of its name. |
| *… the address cannot be reached from this computer: is it on the same network?* | The device is on another network. |
| *The C64 Ultimate at … has a network password: set it in Settings → Toolchain → C64 Ultimate* | Type the password. |
| *The C64 Ultimate at … does not take the network password set in Mimir* | The password is wrong. |
| *What answers at … is not a C64 Ultimate's API* | Another web server has that address. |
| *What answers at … has no … in its API (HTTP 404): is it a C64 Ultimate with firmware 3.11 or later?* | Update the device's firmware. |
| *The C64 Ultimate at … said no: …* | The device's own words. |
| *… but the C64 did not come to READY in 6 s* | Often a cartridge with a start menu of its own in the device. |
| *The C64 does not take the keys typed* | The running program does not read the keyboard through the KERNAL. |
| *The C64 Ultimate at … has no network cable to send through* | Connect a cable for the stream; the picture comes from memory meanwhile. |
| *The C64 Ultimate at … takes no keys or joystick over the network* | Older firmware, or a 1541 Ultimate: keys go through the keyboard buffer. |
| *No C64 Ultimate answered on this computer's network* | Find found none: give the address. |

## Keys and commands

| Key or command | What it does |
|---|---|
| `Alt+F5` | Build & Run on the C64 Ultimate. |
| `Page Up` (screen window, picture focused) | RESTORE. |
| `Page Down` (screen window) | The next disk into drive A. |
| `Esc` (screen window) | Closes it; with the picture focused it is RUN/STOP. |

Once an address is set, the command palette has these too (type `ultimate` to find them):

- **C64 Ultimate: show the screen of the C64 at …**
- **C64 Ultimate: reset the C64 at …**, **pause the C64 at …**, **let the C64 at … run on**
- **C64 Ultimate: press the menu button of the device at …**
- **C64 Ultimate: send a file…**
- **C64 Ultimate: put …, the disk in Mimir's drive 8, in its drive A**
- **C64 Ultimate: play the music block at the cursor on its SID**

## What it does not do

- Debugging on the real machine: the device's network API has no breakpoints. Debug in
  [Mimir's C64](08-debugger.md) instead.
- The [Cheats](09-cheats.md) tab and scripts work on Mimir's C64, not on the device.
- Drive B in Build & Run, and tapes.
- The device's own settings and menu as text.
