# SidTracker

SidTracker is a music program for the C64's sound chip, the SID. You write notes in patterns, shape the sounds with
handles you drag, also while the song plays, and play the song live: start its parts from pads, move the filter by hand
and record what you did. The result can be a `.sid` file, a program that starts on any C64, source for Kick Assembler or
a sound file.

It is the **SidTracker** tab, always there and in every kind of project; the start screen has a button for it too. A
song needs no project: it is a file of its own, and Mimir keeps the song you have open until the next start, saved or
not. If you want your songs, instruments and settings together in one folder, make
[a project for them](#a-project-for-your-songs).

An AI assistant connected to Mimir can compose here too: it makes instruments, writes notes and puts scenes together,
and you say yes to each change. **MCP** in the bar opens it [beside the song](#the-ai-client-beside-the-song).

A few words that are used all through this part:

| Word | What it is |
|---|---|
| **Voice** | The SID has three, and each plays one note at a time. With two SIDs there are six. |
| **Channel** | A column of the song: a voice, or the **Samples** at the far right. |
| **Pattern** | Some rows of notes for one channel. It can be used in many places. |
| **Scene** | A part of the song (an intro, a verse): one pattern for each channel, played together. |
| **Instrument** | A sound: its waveform, its envelope and what moves in it. |

## The first five minutes

1. **Hear a song.** Click the **SidTracker** tab. A new song has a card, **Where to begin**. Click **Play the demo
   song**: *Ratatosk* opens and plays. `Space` stops it, and `Space` plays it again.
2. **Change it while it plays.** The keys are on voice 2 and its instrument, *Pluck*, is shown at the foot. Click
   **Saw** in **Waveform**: the sound is another at once. In **Envelope**, drag the middle handle to the left: the notes
   become shorter. `Ctrl+Z` takes each change back.
3. **Start a song of your own.** Stop the demo with `Space`, then **File → New song**. If Mimir asks **Save the song
   first?**, the demo has changes you made: **Don't save** lets them go. On the card, click **Pick a sound**. Click a
   sound to hear it, and **Add** to have it in the song. Close the box with `Esc`.
4. **Play it.** The computer's keys are a piano: `Z` `X` `C` `V` `B` `N` `M` are the white keys of one octave. Each note
   is written at the cursor too, which moves down a row. `Delete` clears a row.
5. **Or draw it.** `F3` opens the [piano roll](#the-piano-roll). Click where a note is to be, and drag it to where it
   sounds right. `Space` plays the scene round and round while you draw.
6. **Only try.** To play without writing, press `F4`: the red dot (**Write notes**) goes out. `F4` lights it again.
7. **Hear it.** `F1` plays the song from the start. Notes you play while it goes are written where they sound.
8. **Save it.** `Ctrl+S`.

## The window

<!-- shot: sidtracker-window
setup: Quick work; the SidTracker tab; File → Open the demo song; scene 3 played for some seconds
area: the whole window
callouts:
1. the SidTracker tab, with its bars as the song plays
2. the bar
3. the scenes
4. the patterns
5. the instruments and samples
6. the instrument's designer
7. the piano
-->
![SidTracker's Edit view with the demo song playing: the scenes, the patterns, the instruments, the designer and the piano](images/sidtracker-window.png)

1. **The tab** — while a song plays, its icon is three bars that move with the music.
2. **The bar** — the file, play, the tempo, the view, the SIDs and the volume.
3. **Scenes** — the song from its first part to its last.
4. **Patterns** — the notes of the scene that is picked.
5. **Instruments** and **Samples** — the song's sounds.
6. **The designer** — the instrument that is picked, as panels with handles.
7. **The piano** — which channel the keys play, the octave, MIDI and the two wheels.

There are three views, and `F3` goes round them: **Edit**, shown here, to write the song in rows; the
[Piano roll](#the-piano-roll), to draw it; and [Live](#the-live-view), to play it. The song goes on when you change view.

It also goes on when you show another tab of Mimir. To stop it from there, point at the **SidTracker** tab and press
**Stop** in the box that opens. A program running in Mimir's C64 is silent while SidTracker plays.

### The bar

<!-- shot: sidtracker-bar
setup: as sidtracker-window
area: the bar
callouts:
1. File
2. Scene
3. Pattern
4. the song's name
5. Play or Stop, with its menu
6. Loop the scene
7. Write notes
8. Metronome
9. the place in the song
10. the tempo
11. the three views
12. Step
13. Follow the song
14. Undo and Redo
15. the SIDs
16. the volume
17. MCP
-->
![SidTracker's bar while the demo song plays](images/sidtracker-bar.png)

1. **File** — new, open, the demo song, save, **Add to library**, import, export and **Song info…**
2. **Scene** — all that is done to the scene you are in: a new one, duplicate, rename, move, delete. See
   [below](#the-scene-and-pattern-menus).
3. **Pattern** — the same for the pattern you are in, and **Delete all patterns**.
4. **The song's name** — opens **Song info**. A dot beside it: something is not saved.
5. **Play** or **Stop** (`Space`) — the arrow beside it has **Play from the start** (`F1`), **Play from this scene**
   (`F2`), **Play from the cursor** (`Shift+Space`) and **Play this scene round and round** (`Ctrl+Space`). **Stop** is
   silent at once: notes that would ring on are cut off.
6. **Loop the scene** — the scene that plays goes round until you turn it off.
7. **Write notes** (`F4`) — what you play is written in the pattern, and while the song plays what you turn as well: see
   [Record what you turn](#record-what-you-turn).
8. **Metronome** (`F9`) — a click on each beat while the song plays. The arrow beside it has [Count in](#count-in). See [below](#the-metronome).
9. **The place** — the scene, the bar and the beat, and the time.
10. **Tempo** — see [below](#tempo).
11. **Edit**, **Piano roll** and **Live** — the three views (`F3`: the next one, `Shift+F3`: the one before).
12. **Step** — in **Edit**: how many rows the cursor goes down after a note, 0 to 16.
13. **Follow the song** (`F8`) — lit, the view goes along with what plays. In orange, it stays while the song plays on:
    click it to go along again. The piano roll has it among [its own tools](#the-piano-roll). See
    [Follow the song](#follow-the-song).
14. **Undo** and **Redo** — their tips say what they take back. The last 300 changes can be undone.
15. **The SIDs** — one or two, the model of each, and PAL or NTSC. See [Two SIDs](#two-sids).
16. **The volume** — the volume in Mimir and a level meter. It is not a part of the song.
17. **MCP** — the AI client in a terminal beside the song. See [below](#the-ai-client-beside-the-song).

The loudspeaker, **Sound**, has the same volume, the [metronome](#the-metronome) and its volume, the **Delay** from a key to its sound, and with two SIDs their
**Width**. A short delay is best to play by hand. If the sound crackles, make it longer. In a narrow window some of the
bar's parts are in **More**. The octave of the keys is at the foot of the tab, beside [the piano](#the-piano-and-midi).

### The Scene and Pattern menus

**Scene** and **Pattern**, beside **File**, have all that is done to the scene and to the pattern you are in, in all three
views. That is where the cursor is, and in the [Live view](#the-live-view) where the frame of the arrow keys is; the
menu's top line says which. With one of the menus open, point at another, or press `←` or `→`, to open that one.

<!-- shot: sidtracker-pattern-menu
setup: as sidtracker-window, stopped; the patterns taken out of scene 6; voice 2 of scene 7; Pattern opened in the bar
area: the bar's three menus and the open one
callouts:
1. whose pattern it is
2. Make its own copy here
3. Take it out of this scene
4. Delete the pattern
5. Delete the patterns no scene has
6. Delete all patterns
-->
![The menu Pattern in SidTracker's bar, for voice 2 in scene 7](images/sidtracker-pattern-menu.png)

1. **Whose pattern it is** — the voice, the scene, and the pattern's number and name.
2. **Make its own copy here** — a pattern that is used in several places gets a copy for this one, so that a change in it
   is heard here only.
3. **Take it out of this scene** — the voice is silent here. The pattern is still in the song, and in the other scenes.
4. **Delete the pattern** — it is taken out of the song, and out of every scene that has it. Those after it are
   renumbered. The cursor goes to the start of where it was.
5. **Delete the patterns no scene has** — it is there when the song has such patterns.
6. **Delete all patterns** — the scenes stay, with nothing in them.

**Scene** has these, and the scene's name, length and place in the song:

- **Duplicate** gives the new scene the same patterns: a change in one is heard in both. **Duplicate with copies of its
  patterns** gives it its own.
- **Take all patterns out of it** leaves an empty scene.
- **Delete the scene** and **Delete all scenes** leave the patterns in the song, to be chosen again.

Nothing is asked before something is deleted: `Ctrl+Z` brings it back, all of it in one step.

### Follow the song

As the song plays, **Edit** and the **Piano roll** go along with it, from scene to scene. When you click another scene, or
a row or a note, the view stays there so that you can work in it, and the song plays on. An orange button at the foot then
says where the song is.

In the piano roll you can go up and down among the notes, with the wheel, the arrow keys or the chips at the edge, and the view
still goes along. The next scene is then shown at the same height, as long as it has notes there. Go sideways, with
`Shift` and the wheel or the small scene over the notes, and the view stays where you put it. In **Edit** up and down is
the way through the song, so there the wheel makes the view stay.

<!-- shot: sidtracker-follow
setup: as sidtracker-window, scene 1 played, then a click on scene 5
area: the scenes and the patterns
callouts:
1. the scene that plays
2. the scene that is shown
3. back to the song
-->
![Scene 5 is shown while scene 1 plays, and the button Follow the song says so](images/sidtracker-follow.png)

1. **The scene that plays** — its number is orange. Click the scene, and the view goes along with the song again.
2. **The scene that is shown** — it has the frame.
3. **Follow the song** — click it, or press `F8`, to go along again.

**Follow the song** in the bar of **Edit**, or beside the zoom of the piano roll, does the same. It is lit as long as
the view goes along; press it then, or `F8`, to stay where you are. It also goes along again when you play from
somewhere: from the start (`F1`), from a scene or from the cursor.

In the piano roll `Space` plays the scene that is shown round and round, so the song does not go on to the next one.
Press `F1` or `F2` to hear the song go on, or turn **Loop the scene** off in the bar.

### The AI client beside the song

Click **MCP** at the end of the bar. A terminal opens at the right, in all three views, with the AI client chosen in
Settings: Claude Code, as Mimir comes. Write to it as in a chat, "Make a dark bass and four bars in D minor", and see and
hear what it makes in the song beside it. Click **MCP** again to close the terminal.

<!-- shot: sidtracker-mcp
setup: as sidtracker-window, then MCP in the bar, with the server off as Mimir comes
area: the whole window
callouts:
1. MCP in the bar
2. what runs in the terminal
3. switch the server on and start the client
4. the edge between the song and the terminal
-->
![SidTracker with the MCP terminal open beside the demo song, before the server is switched on](images/sidtracker-mcp.png)

1. **MCP** — opens and closes the terminal.
2. What runs in it: the client, and *connected to Mimir* when it has Mimir's tools.
3. **Switch the server on and start …** — the first time only. From then on the client starts by itself when you open the
   terminal.
4. **The edge** — drag it to give the terminal more or less room. A double-click puts it back.

It is the same terminal as in [Mimir's MCP tab](16-ai-clients.md#in-mimirs-mcp-tab): what you have said there is here too,
and the client goes on when you close it or show another tab.

What you type in the terminal goes to the client. Click in the song, or close the terminal, and the keys are SidTracker's
again: notes, `Space` and the rest. In a small window the instruments and the scenes are folded while the terminal is
open. The arrow at the top of each shows it again.

What a client can do with a song is in [Music in SidTracker](16-ai-clients.md#music-in-sidtracker).

### Tempo

Click the tempo to open its box:

- **Slower**, **Faster** and the slider set the beats a minute. A C64 plays a row in whole frames, 50 a second, so the
  tempo goes in steps. Between two of them, every other row is a frame longer.
- **Swing** makes every other row longer and the one after it shorter.
- **Rows a beat** and **Beats a bar** say how the rows are counted. The lines in the patterns, the clock and the Live
  view's bars go by them.

A new song has 6 frames a row and 4 rows a beat: 125 beats a minute.

### The metronome

**Metronome** in the bar, or `F9`, turns on a click on each beat while the song plays, with a higher click on the first
beat of a bar. It goes by **Rows a beat** and **Beats a bar** in the tempo's box, and follows the tempo, the swing and the
place the song plays from. In a scene the bars are counted from its first row.

The loudspeaker, **Sound**, has the same button and **Click**, how loud it is beside the song. In the Live view that is
where the button is, and `F9` works there too: it clicks while a clip plays.

The metronome is only heard here. It is not in the song, not in a set you record and not in a file you export. Mimir
remembers whether it was on, in a SidTracker project for that project.

#### Count in

**Count in** gives you time to get ready before the song plays and what you play is written: **1 bar** or **2 bars** of
clicks come first. Choose it in the menu of the small arrow beside **Metronome** (the right button on **Metronome** opens it
too), or in the loudspeaker, **Sound**. It is **Off** to begin with; the arrow is lit when it is not.

It counts each time you start the song while **Write notes** (`F4`) is on, in the patterns and in the piano roll, whether
the metronome is on or not. The place in the bar says **Count in** and the beats that are left: 4, 3, 2, 1. The clicks have
the song's tempo, and **Click** says how loud they are. `Space` stops it.

What you play during the count is only heard. A note just before the first beat is written on the first row, so you need not
be exact. In the Live view nothing is counted.

### Song info

**File → Song info…** has the name, who it is by and when it was released (32 characters each, as a `.sid` holds them),
the SIDs, and what happens **After the last scene**: the song ends, starts again, or goes on from a scene. **What is in
it** counts the scenes, patterns, instruments and samples. **Clean up** removes the patterns and instruments nothing
uses and makes equal patterns one.

## Patterns

<!-- shot: sidtracker-patterns
setup: as sidtracker-window, stopped, scene 1; the cursor on the command of voice 1's first row
area: the patterns
callouts:
1. the row numbers
2. the head of a voice
3. Mute and Solo
4. the pattern's name
5. the lane
6. a row
7. the line at the foot
-->
![The patterns of the demo song's first scene, the cursor on a command of voice 1](images/sidtracker-patterns.png)

1. **The row numbers** — drag in them to mark rows in every channel.
2. **The head of a voice** — its name and the instrument it sounds with. Click it: the designer shows its instrument, and
   the keys play that voice, unless you have [chosen another](#choose-what-the-keys-play).
3. **M** and **S** — mute the channel, or hear only it (solo).
4. **The pattern** — click its name to choose another one for this channel. The three dots have the rest. A small curve
   beside the name says that it has [movements](#movements) of wheels and knobs.
5. **The lane** — the same notes drawn by their pitch.
6. **A row** — a note, an instrument and a command.
7. **The foot** — what is at the cursor, in words, with a slider for a command's value. **Command…** opens the list of
   commands.

A row reads `C-4 01 40F`:

| Part | What it is |
|---|---|
| `C-4` | The note and its octave, `C-0` to `B-7`. `===` lets the note go. |
| `01` | The instrument (the sample, in the **Samples** channel), in hexadecimal. |
| `4` | A command. |
| `0F` | The command's value, in hexadecimal. |

A pattern shorter than its scene goes round, and the rounds after the first are paler. A channel without a pattern has
the buttons **New** and **Choose…**.

### Writing notes

Notes are written while **Write notes** (`F4`) is on, as it is to begin with. The keys go by their place, so they are
the same on every keyboard:

| Keys | Notes |
|---|---|
| `Z` `S` `X` `D` `C` `V` `G` `B` `H` `N` `J` `M` | C to B in the octave that is set at the foot, after **in octave** |
| `Q` `2` `W` `3` `E` `R` `5` `T` `6` `Y` `7` `U` `I` `9` `O` `0` `P` | from C in the octave above |
| `1`, `=` or `CapsLock` | let the note go (`===`) |

- The arrow keys move the cursor. `Tab` goes to the next channel.
- In the columns for the instrument and the command, type digits and `A` to `F`.
- `Insert` puts an empty row in; `Backspace` takes the row above away. The rows under it move.
- Double-click a note to pick its instrument.

While the song plays and is followed, a note is written on the row that sounds. The line at the foot says so.

### Working with many rows

Drag to mark rows, or hold `Shift` with the arrow keys or a click. `Ctrl+A` marks the channel, and again all of them.
With nothing marked, most of these work on the row at the cursor.

- `Ctrl+C`, `Ctrl+X` and `Ctrl+V` copy, cut and paste. `Ctrl+D` puts a copy right after what is marked.
- `Ctrl+↑` and `Ctrl+↓` move the notes a semitone, with `Shift` an octave.
- `Ctrl+I` evens out: the values between the first and the last row marked become a straight line.
- Rows that are copied, cut or moved take the [movements](#movements) in them along.
- Right-click for these and more, such as **Give the notes** the instrument that is picked.

### Choosing a pattern

Click a pattern's name, or a cell of a scene. The list shows every pattern of the song as a picture. The arrow keys
move, `Enter` takes one, `N` makes a new one and `Delete` leaves the channel empty.

The same pattern can be in many scenes, and a change to it is heard in all of them. To change it in one place only, use
**Make its own copy here** in its menu (it is there when the pattern is used more than once). The menu is **Pattern** in
the bar, and a right-click on the voice's head opens it too. It also has the pattern's **Length** (up to 128 rows),
**Rename the pattern…**, **Transpose in this scene**, which moves it up or down here without changing the pattern, and
**Delete the pattern**: see [The Scene and Pattern menus](#the-scene-and-pattern-menus).

### Commands

A command is one digit and a value of two. **Command…**, or `Enter` in the command column, lists them; the line at the
foot has a slider for each value.

| Command | Name | Value |
|---|---|---|
| `1xx` | Slide up | `xx` how fast |
| `2xx` | Slide down | `xx` how fast |
| `3xx` | Glide to the note | `xx` how fast; `00` at once |
| `4xy` | Vibrato | `x` frames each way, `y` how deep; `400` none |
| `5xy` | Attack and decay | as the SID has them |
| `6xy` | Sustain and release | as the SID has them |
| `7xx` | Waveform | as the SID has it in `$d404` |
| `8xx` | Pulse width | `80` is a square wave |
| `9xx` | Cutoff | of the filter, as the SID has it in `$d416` |
| `Axy` | Filter | `x` resonance; `y` 1 low, 2 band, 4 high; `0` past the filter |
| `Cxx` | Late note | the row's note starts `xx` frames into the row, two frames before the next row at the latest: an echo, or a note behind the beat |
| `D0x` | Volume | of the whole SID, 0 to F |
| `Exx` | Cut the note | after `xx` frames |
| `Fxx` | Speed | `xx` frames a row, 3 or more |

In the **Samples** channel only `D`, `E` and `F` work.

In the piano roll the commands are drawn, and set by dragging: see [Effects](#effects).

## The piano roll

`F3` from **Edit**, or **Piano roll** in the bar. Here the notes are blocks: higher up is a higher note, further to the
right a later one, and a block is as long as its note sounds. Each voice has a piano roll of its own, and the notes of
the other voices are shaded behind it. It is the same song as in **Edit**: what you draw here is in the rows there.

<!-- shot: sidtracker-roll
setup: window 1480 × 920; the demo song, scene 3, stopped; Piano roll; voice 3, one of its notes clicked
area: the piano roll
callouts:
1. the voices
2. the eye
3. the pattern
4. the tools
5. the grid
6. Quantize
7. Effects
8. Follow the song
9. Zoom out and Zoom in
10. the whole scene
11. the bars and the line
12. the keys
13. a note that is marked
14. a note of another voice
15. the lane of the effects
16. the foot
-->
![The piano roll of voice 3 in the demo song, the notes of voices 1 and 2 shaded behind](images/sidtracker-roll.png)

1. **The voices** — click one to draw in it. `Tab` goes to the next. **M** and **S** mute a voice, or play only it.
2. **The eye** — hides the notes of a voice, or shows them again.
3. **Pattern** — the pattern you draw in. Click its name to choose another one, or the three dots for its menu. Beside it
   is said in how many places of the song it is used: see [below](#what-the-drawing-tells).
4. **The tools** — see [below](#the-tools).
5. **Grid** — the lines that notes are drawn, moved and cut on. Hold `Alt` to go by single rows.
6. **Quantize** — puts notes [on the beat](#quantize).
7. **Effects** — shows the [effects](#effects), or hides them.
8. **Follow the song** (`F8`) — lit, the piano roll goes along with the song as it plays: see
   [above](#follow-the-song).
9. **Zoom out** and **Zoom in** — how much of the scene is seen; `Ctrl` and the wheel do the same. **Whole scene** beside
   them shows all of it. The last button shows the instrument's designer (`F7`), which is folded away here until you ask
   for it.
10. **The whole scene, small** — drag its frame to go to another place, or an end of the frame to see more or less.
11. **The bars** — click to put the line there. Notes you play on the keys are written at the line. The left button is
    also where [a part of the scene](#play-a-part-of-the-scene) begins, and the right one where it ends.
12. **The keys** — press them to hear a note, or slide over them. The wheel goes to higher and lower notes, with
    `Shift` along the scene. A chip at the edge says when there are notes higher up or further down; click it to go
    there.
13. **A marked note** — what the foot, the arrow keys and `Delete` work on.
14. **A note of another voice** — with **Select**, a click goes to that voice.
15. **The lane of the effects** — a sign for each effect of the voice. Click where it is empty to put one there.
16. **The foot** — what is marked and what can be done with it. With nothing marked: the voice, the sound of the next
    note and how long it will be. At its right end it says what the mouse does where it points.

### Drawing notes

- **Click** where a note is to be. It has the instrument that is picked in the list, and is as long as the last one, at
  first a beat. **Drag sideways** as you draw to make it longer, or **up and down** for another pitch.
- **Drag a note** to move it, and **its right end** to make it longer or shorter. **`Shift`+drag** makes a copy.
- **The right button** takes a note away. Drag it, and all the notes it goes over go.
- **Click a note** to mark it and hear it. The next note you draw has its instrument and its length.
- `Esc` while you drag puts everything back. `Ctrl+Z` takes back what is done.

A voice plays one note at a time. A note that begins inside another one ends it there, and one that begins in the same
place takes its place, which the foot says. When you have drawn it there, two buttons help: **to Voice 2** puts the new
note in a voice that is silent there and brings the old one back, and **Chord sounds…** opens the ready-made sounds that
play a chord with one voice. Notes you only drag over come back as you go on.

A new song's scene is 64 rows, which is four bars, and a new scene is as long as the one it is put after. For eight bars,
type 128 over the 64 at the scene's name in the list of scenes, or press **Make it 8 bars** when **Duplicate** has no
room left. A pattern that is shorter than its scene goes round, and the rounds after the first are dashed. **Length** in
the menu of the three dots makes it as long: **128 rows** with empty rows, **Double** with the same notes once more.

### The tools

| Tool | What it does |
|---|---|
| **Draw** | Draws, moves and makes longer, as above. |
| **Paint** | Drag: a note on every line of the grid, all of the same pitch. Good for hi-hats and for a bass that pumps. |
| **Select** | Drag a frame round notes to mark them. |
| **Split** | Click a note to cut it in two. |
| **Erase** | Click a note, or drag over several, to take them away. |

You seldom need to change tool: with any of them `Ctrl`+drag draws a frame, `Ctrl`+click marks one more note, and the
right button erases. `Esc` goes back to **Draw**; with **Select** it first takes the marking away.

What is marked is moved, made longer and copied together, and the foot has more:

- **Delete** and **Duplicate** (the notes once more right after, in the same place of the beat, instead of what is
  there).
- **Pitch** and **Length**, a step at a time. The arrow keys move the notes along the grid too. A step that one of them
  has no room for is not taken, and the foot says why.
- **Give it** or **Give them** another instrument: mark first, then pick it in the list, and the button has its name. (A
  click on a note picks the note's own instrument there.)
- For one note **Command…**: one of the [effects](#effects) on the row where the note begins.
- For several **Join** (one note of them all), **Fill gaps** (each as long as to the next one, the voice's last one to
  the pattern's end) and **Copy**.

`Ctrl+V` puts the copy in with its first note at the line, or in **Edit** at the cursor. For a bar that begins with a
rest use **Duplicate**: it keeps the place in the beat. Rows that are copied in **Edit** can be put in here too, as
notes, with the empty rows they begin with.

### Quantize

Notes that are played by hand seldom stand right on the beat. **Quantize** moves each one to the nearest line of a grid
of its own. They are as long as before, and one that went on to the next note still does.

1. Point at **Quantize**: outlines show where the notes would go.
2. Click. All the voice's notes in the scene are moved; with two or more marked, only those.
3. The arrow beside it has the other grids, from single rows to whole bars, and says how many notes each would move.

`Ctrl+Q` does the same again. A voice plays one note at a time, so where two notes would come to the same line, the
nearer one gets it and the other stays where it is; the foot says so.

### Effects

Slides, glides and vibrato are drawn over the notes, as the pitch goes. All the effects of the voice have a sign in the
lane **Effects** under the notes. They are the [commands](#commands) of the pattern: what you do here is in the rows in
**Edit**, and a row has one of them.

<!-- shot: sidtracker-effects
setup: window 1480 × 920; a song of one voice made for the picture, with a slide up and one down, a glide, a vibrato and
  five more effects; Piano roll; the box of the envelope's effect open
area: the piano roll
callouts:
1. the button Effects
2. a vibrato
3. a slide
4. the knob at its end
5. a glide
6. the lane
7. the box of an effect
8. the foot
-->
![Effects in the piano roll: a vibrato, two slides and a glide over the notes, the lane with a sign for each effect, and the box of one of them](images/sidtracker-effects.png)

1. **Effects** — hides all of this, or shows it again. The effects are heard as before, and the choice is remembered.
2. **A vibrato** — drag the knob on its first wave up for a deeper one, or sideways for a slower or a faster one.
3. **A slide** — the line is the pitch. Drag the line to move all of the slide.
4. **The knob at its end** — drag it up or down to the note that the slide goes to, and sideways for how long it takes.
5. **A glide** — the note does not begin anew: the pitch goes there from the note before. Its knob says when the pitch
   has come there; dragged to the far left it is there at once.
6. **The lane** — a sign for each effect on its row, beside some of them their value, and a thin line for how long it
   holds.
7. **The box** — what the effect does, drawn, with knobs to drag.
8. **The foot** — the effect that is picked, and its values.

**To draw a slide**, click a note and drag the dashed knob that comes at its end, up or down. The next one of the same
note goes on from there. A slide goes from note to note; hold `Alt` for a pitch between them. The little knob where a
slide begins makes it begin sooner or later.

When you change a slide, the others of the note still go to the pitch they went to. A note that is moved or copied takes
its slides with it: they go as many semitones as before.

**To draw a glide**, click a note that comes right after another one, and drag the dashed knob in it to the right. The
note then has the sound of the note before; the foot says so.

The dashed knobs are in the way of no notes: with **Draw**, a click on one draws a note there.

**For any effect**, click where the lane is empty. A list comes up; what you choose is put on that row, and its box
opens.

- **Click a sign** for its box, or double-click a line or a knob over the notes. The word at the top of the box has the
  list, for another effect in its place.
- **Drag a sign** along to another row, or up and down for more or less.
- **The right button** takes an effect away, in the lane, on a knob and on a line. Drag it along the lane to take away
  several.
- **The arrow keys** work on the effect that is picked: `←` `→` move it, `↑` `↓` change it, and `Shift` with `←` `→`
  makes a slide or a glide shorter or longer.

| Effect | What its box has |
|---|---|
| Slide up, Slide down | which way, how many semitones, how long |
| Glide to the note | how long it takes, or at once |
| Vibrato | the wave, with a knob for how deep and how fast |
| Attack and decay, Sustain and release | the envelope, with its knobs |
| Waveform | the four waves, ring, sync, and letting go |
| Pulse width | the pulse, whose edge you drag |
| Cutoff, Filter | the curve of what is let through |
| Late note | the row's frames, and where in them the note begins |
| Cut the note | how many frames the note lasts, up to 255 |
| Volume | how loud the SID is |
| Speed | the rows as they go by |

Signs in the voice's colour are for this voice. The grey ones, the filter, the volume and the speed, are for more than
this voice. **Glide** and **Late note** are only for a row where a note begins, and the samples have only volume, cut and
speed.

A slide can only go so far in a short time. When it does not come all the way, the foot says how far it comes.

### Movements

What a wheel or a knob did while you recorded is a *movement*: a line, kept in the pattern beside its notes. See
[Record what you turn](#record-what-you-turn) for how to make one. Each thing that was turned has a lane of its own under
the effects, and **Effects** hides and shows them all.

<!-- shot: sidtracker-movements
setup: window 1480 × 920; the demo song, scene 3, with a pitch, a vibrato and a filter movement put in the pattern of voice
  2 for the picture; Piano roll; the pointer in the filter's lane
area: the lower half of the piano roll
callouts:
1. the lane of the pitch
2. the vibrato
3. the filter
4. the resonance
5. the value at the pointer
-->
![Three movements under the notes in the piano roll: the pitch, a vibrato and the filter](images/sidtracker-movements.png)

1. **The pitch** — the line in the middle is the note's own pitch. Where there is no line, the song has its own.
2. **The vibrato** — the higher the line, the deeper it is.
3. **The filter** — the cutoff, low at the foot and high at the top. It is grey, for it is not for this voice alone.
4. **The resonance** — the dashed line.
5. **The value** — of the place you point at.

- **To change a movement**, draw a new line over it with the left button. Draw on past the lane's edge to go further than it
  is high. A click sets one row.
- **To take one away**, click it with the right button. Drag, and only the part you draw over is taken away. **Erase** does
  the same.
- **Click a lane's name** for a menu that takes away all the movements of one thing, or all of them.
- `Esc` while you draw puts everything back, and `Ctrl+Z` takes back what is done.

A note that you move goes past the movement, which stays where it is.

In **Edit** and in **Live** a small curve says which patterns have movements. Right-click the pattern there for
**Movements**, to see them here or to take them away.

### Play as you draw

- `Space` plays the scene round and round, or [a part of it](#play-a-part-of-the-scene), and the view goes along, a page
  at a time. As soon as you click in it or go sideways, it stays where you are; up and down it still goes along.
  **Follow the song** (`F8`) lets it go along again.
- With **Write notes** (`F4`) on, what you play on the keys while the song goes is written where it sounds, and
  [what you turn](#record-what-you-turn) with it. A voice with no pattern gets one. With the song stopped a note is
  written at the line, which goes on by its length.
- `1`, `=` or `CapsLock` ends the note at the line, and `Backspace` takes the one before the line away.

### Play a part of the scene

Pick some bars, and they go round and round by themselves, to be heard again and again or played over until they are
right.

<!-- shot: sidtracker-range
setup: window 1480 × 920; the demo song, scene 3, stopped; Piano roll; voice 3; the left button on bar 2, the right one on bar 4
area: the upper half of the piano roll
callouts:
1. where it begins
2. where it ends
3. all of the scene again
4. the same in the whole scene
5. what does not go round
-->
![Bars 2 and 3 of a scene picked in the piano roll](images/sidtracker-range.png)

1. **Where it begins** — click on the bars with the left button. The line goes there too.
2. **Where it ends** — click with the right button. To move an end, click again or drag.
3. **All of the scene again** — a click takes the part away.
4. **The whole scene, small** — has the part in green too.
5. **What does not go round** — is darker. You can draw there as before.

- `Space` plays the part round and round, and so do **Play** and the loop button in the bar. A double-click on the bars
  plays from there to the end of the part.
- What you play on the keys is written in the part. A key you hold over its end makes a note to the end, and not one that
  goes on at the beginning. With the song stopped, the line goes round in the part too.
- Both ends go by the grid, and stop at a beat when you are near one. Hold `Alt` for any row, or click on a bar's number.
- You can set it while it plays. If the song is outside of the new part, it goes to its beginning with the next row.
- `Ctrl+Space` still plays all of the scene, and `F1`, `F2` and `Shift+Space` the song.
- Each scene has a part of its own. It is not saved in the song.

Every round sounds the same: notes that still sound at the end of the part are let go there, and the instruments, the
speed and the volume are those that the scene has where the part begins.

### What the drawing tells

- **Dashed notes**: the pattern is shorter than the scene and goes round. What you draw in one round is heard in all.
- **A hollow note at the left edge** began in the scene before. Click it for **Go there** and **End it here**.
- **A note with an open right end** sounds on into what comes after the pattern. Drag an end past the pattern's end for
  that.
- **A small mark at a note's foot** is an [effect](#effects), whose sign is in the lane. **Effects** hides the marks too.
- **used in 3 places** beside the pattern's name (**in 3 places** or **×3** where there is little room): what you draw is
  heard in all of them. Click it for a copy of its own.
- **The lane at the very bottom** has the samples. In **Samples** itself each sample has a line of its own instead of the
  keys, and the voices are in lanes under them. **Paint** goes round the hits that are there: samples are played one at
  a time.

The SID has no strength for single notes, so there is no lane for it. How loud a note is comes from its instrument's
envelope, or from the effects **Attack and decay** and **Sustain and release**.

## Scenes

<!-- shot: sidtracker-scenes
setup: window 1480 × 1000; the demo song, scene 3 played for some seconds
area: the scenes
callouts:
1. the head with its buttons
2. a scene's number
3. a scene's name and rows
4. the pattern of a channel
5. where the song goes round to
-->
![The scenes of the demo song, scene 3 playing](images/sidtracker-scenes.png)

1. **The head** — the song's length, **New scene**, **Duplicate the scene**, **Delete the scene** and the fold.
2. **The number** — click it to play from that scene. Drag it to move the scene.
3. **The name and the rows** — double-click the name to change it; type how many rows the scene has, 1 to 256.
4. **A channel's pattern** — click to show the scene there, `Enter` or the small arrow to choose another pattern. `+2`
   or `-5` says how many semitones it is moved.
5. **The way round** — where the song goes on after its last scene. Drag the arrow to another scene, or past the last
   one to let the song end.

A click on a scene shows it in the patterns. While the song plays the view then stays at that scene, until you click the
scene that plays or press `F8`: see [Follow the song](#follow-the-song). With the scenes focused, `Insert` makes a new scene, `Ctrl+D` duplicates
the scene, `Alt+↑` and `Alt+↓` move it, and `+` and `−` move the picked pattern a semitone. **Scene** in the bar has
all that is done to the scene that is shown, and a right-click on any scene has it for that one: see
[The Scene and Pattern menus](#the-scene-and-pattern-menus).

A quick way to build a song: make one scene that sounds good, duplicate it, and give the copy other patterns for one or
two channels.

## Instruments

The list at the right has the song's instruments, up to 255, and its samples, up to 31.

- **Click** an instrument to play and write with it, and to show it in the designer. **Hold it down** to hear it.
- **Double-click** its name (or `F2`) to rename it. Drag it to move it; the song is changed to match.
- **Right-click** it for **Duplicate**, **Use this instrument in the marked rows**, **Replace with a ready-made
  sound…**, **Add to library**, **Save as a file (.mins)…** and **Delete**.
- The number lights in the voice's colour while the instrument sounds.
- The arrow over the list moves it to the left side, next to the scenes, and back again. It is the same in all three
  views. The button after the arrow folds the list to a strip.

### Several instruments at once

You can mark several instruments, to put them in Mimir's [library](05-graphics-memory-library.md#sidtrackers-songs-and-instruments)
in one go and use them in other songs.

<!-- shot: sidtracker-marked
setup: as sidtracker-window, stopped; the bass clicked, the kick, the snare and the minor stab marked with Ctrl+click
area: the instruments
callouts:
1. a marked instrument
2. how many are marked
3. Add to library
4. Unmark
-->
![The list of instruments with four of them marked, and the row under it with Add to library](images/sidtracker-marked.png)

1. **Mark them** — `Ctrl`+click marks one more, or takes a mark away. `Shift`+click marks all from the last one to
   the one you click. `Ctrl+A` in the list marks all of them.
2. **How many** are marked.
3. **Add to library** — puts them there, each in the folder of its kind of sound: **Bass**, **Lead**, **Drums** and so
   on. A message says how many went where. One whose kind Mimir cannot tell goes in **Unsorted**; you can move it in the
   library.
4. **×** (`Esc`, or a click on an instrument) — takes the marks away.

Right-click a marked instrument to add or delete all that are marked. `Delete` deletes them; `Ctrl+Z` brings them back.

To use an instrument of the library in the song that is open, double-click it in the **Library** tab.

### Ready-made sounds

**+** over the list opens them.

<!-- shot: sidtracker-sounds
setup: as sidtracker-window, stopped; the + over the instruments; Acid bass clicked
area: the box Ready-made sounds
callouts:
1. the kinds
2. Play as I point
3. a sound
4. Add
-->
![The box of ready-made sounds with Acid bass picked](images/sidtracker-sounds.png)

1. **The kinds** — basses, leads, chords, pads, drums, effects and samples.
2. **Play as I point** — each sound is heard when the pointer is on it.
3. **A sound** — a click plays it. The note keys play it too, so try it at other pitches. A number on it means that the
   song has it already.
4. **Add** (`Enter`, or a double-click) — puts it in the song and leaves the box open. **Replace** gives the instrument
   picked this sound instead: the notes that use it stay.

**Empty instrument** starts from nothing, and **From a file…** loads a `.mins`.

*Sync bass*, *Sync lead* and *Ring bell* need a note on the voice before theirs, as the SID makes these sounds from two
voices.

## The designer

The designer shows the instrument that is picked. Everything in it can be changed while the song plays, and is heard at
once.

<!-- shot: sidtracker-designer
setup: as sidtracker-window, stopped; the instrument Lead clicked in the list
area: the designer
callouts:
1. the instrument
2. Try
3. Follow
4. Waveform
5. Envelope
6. Steps
7. Pulse width
8. Filter
9. Pitch curve
10. Pitch
-->
![The designer with the demo song's instrument Lead: seven panels, each with its handles](images/sidtracker-designer.png)

1. **The instrument** — its number and name. Type to rename it.
2. **Try** — hold it down to hear the instrument. **Hold** keeps the note until you press it again.
3. **Follow** — shows the instrument that the picked voice sounds with, and changes with the song.
4. **Waveform** — the shape of the sound.
5. **Envelope** — how loud the note is from its start to its end.
6. **Steps** — waveforms and pitches that follow each other, frame by frame.
7. **Pulse width** — how wide the pulse is over time.
8. **Filter** — what is taken away from the sound over time.
9. **Pitch curve** — where the pitch goes from the note as it sounds.
10. **Pitch** — the fine tuning, and a vibrato: a pitch that sways.

The handles work alike in all panels:

- Drag a handle; hold `Shift` as you drag to move it finely. The arrow keys move the handle that has the focus, and
  `Tab` goes to the next one. In the curves `Shift` makes the arrow keys' steps larger.
- `Esc` gives the keys back to the patterns.
- A dot or a line in the voice's colour shows where the sound is while it plays.
- The button at the right of a panel's title, or a double-click on the title, gives the panel the whole width. Do it
  again to see them all. In a narrow window the panels that do not fit are strips: click one to open it.

Steps are counted in frames, 50 a second (60 on an NTSC C64). The curves say their time in milliseconds.

### Waveform

**Triangle** is soft and round, **Saw** bright and full, **Pulse** hollow or nasal, and **Noise** is for drums and wind.
`Ctrl+click` combines two. With **Pulse** on, drag the edge of the wave to set how wide the pulse starts.

| Button | What it does |
|---|---|
| **Ring** | Ring modulation by the voice before: bells and metal. It needs the triangle. |
| **Sync** | The wave starts over with the voice before: tearing, vocal sounds. |
| **Let go** | The gate is off in this step: the note dies away from here. |
| **Stop** | The wave stands still (the SID's test bit). |

An instrument with many steps has a waveform for each. **All steps** puts what you choose in all of them.

### Envelope

Three handles: **Attack** (how long it takes to become loud), **Decay and sustain** (how fast it falls, and to what
level it stays at while the note is held) and **Release** (how long it dies away). The numbers under the curve can be
dragged up and down too.

How the note starts:

- **Hard** — the voice is silenced just before, so that every note starts the same. Drums and basses.
- **Soft** — the note starts over from the level the last one had. Pads.
- **Legato** — the pitch changes and the envelope goes on.

**Clean** (**Clean start** in a wide window) begins the wave at the same place each time, which gives a firm attack.

### Steps

Each block is a step. When a note starts, the steps are played one after the other, each for its number of frames. This
is how a C64 plays a chord on one voice, or a drum with a click before its tone.

- Drag a block up or down for its pitch, counted from the note you play. Drag its right edge for its length.
- Click or paint in the row of waveforms to give the steps their waveform.
- With the keys: `←` and `→` go from block to block, `↑` and `↓` change the pitch, by an octave with `Shift`, and
  `Shift+←` and `Shift+→` change the length.
- Drag the flag at the top to the step they go **round** from. Drag it past the last step, and that one is **held**.
- **Chord**: **Maj**, **Min**, **7**, **m7**, **Sus**, **5th** and **Oct** lay out a chord: the voice plays its notes in
  turn, so fast that they sound together.
- **Fixed** gives a step a note of its own, whatever you play. Drums use it.
- **Filter** is there when the instrument goes through the [filter](#filter). It chooses what the filter lets through while
  this step lasts, one frame if you like: **Low-pass**, **Band-pass**, **High-pass** or several. The step then has the
  letter **L**, **B** or **H** at the top. **As the filter is set** takes it away. The right button on a step has the same.
- **+** copies the step, the bin removes it. An instrument has up to 64.

### Pulse width and the filter's cutoff

Both are curves with handles, played from the start of each note.

- Press on the line and drag, or double-click, to make a new handle. `Delete` or a right-click removes one. A curve has
  up to 24.
- The flag at the top is the handle the curve goes **round** from. Drag it past the last handle, and the last value
  **stays**.
- **Shape** has ready-made curves: **Still**, **Rise**, **Fall**, **Up and down**, **Up again and again** and **Pluck**.
- **Over notes** (pulse width) lets the curve go on from note to note instead of starting over, as long as the notes have
  the same instrument.

### Filter

There is one filter in a SID, and its three voices share it. An instrument says what it does with it:

| Choice | What it does |
|---|---|
| **Off** | The sound goes past the filter. |
| **Own** | The sound goes through the filter, and the instrument's curve moves it. |
| **Join** | The sound goes through the filter as another instrument has set it. |

Let one instrument at a time have **Own**: with two, the one that started its note last sets the filter for both.

At the right is what the filter lets through at this moment. Drag **Resonance** sideways for more or less of a peak at
the cutoff. **Low** keeps the deep tones, **High** the bright ones, **Band** what is between; several can be on. The
6581's filter is darker than the 8580's at the same setting, so choose the SID's model first.

One [step](#steps) can have another kind than the rest of the sound, as a drum with a frame of **Band** over a bass with
**Low**.

### Pitch curve

Where the pitch goes as the note sounds: a drum that falls, a note that is reached from below, a siren, a vibrato of your
own. The line in the middle is the note itself. The handles and **Shape** work as in the curves above. Each note starts the
curve from its beginning; a glide to another note (`3xx`) goes on with it.

- A handle goes up and down by whole semitones, so that nothing gets out of tune by accident. Hold `Shift` as you drag to
  put it between them. The arrow keys move it a semitone, with `Shift` an octave.
- There are four octaves up and four down, and the most room is near the note. A small curve is drawn larger, so that a
  vibrato can be seen.
- A small curve that stands between the semitones, as those of a tune that was
  [written down](#opening-a-sid) often do, is moved freely, and holds on to a semitone only when you come near it. There
  the arrow keys move a handle 3 cents, with `Shift` 25.
- Press the shapes one after another to try them. When you have moved a handle, the next shape is as long as your curve
  and goes between the same pitches.
- It moves all the steps, those with a **Fixed** note too. A kick or a tom is one step and **Pluck**: the pitch falls from
  two octaves above the note, fast at first.
- Folded to a strip, the panel has a dot when the instrument has a pitch curve.

### Pitch

The handle at the left is the **fine tuning**: up makes every note of the instrument a little sharp, down a little flat,
at most half a semitone. Two voices with the same notes and a little different tuning sound wide and rich.

Press **Vibrato** and drag its handle: up is deeper, to the side changes the speed. The handle at the foot, **Vibrato
delay**, says how long the note stands still first.

## Samples

The last channel plays samples: drums, voices, anything recorded. The C64 has no part made for it. The player writes the
samples to the SID's volume register, thousands of times a second and in 16 levels, so expect a rough sound.

<!-- shot: sidtracker-samples
setup: as sidtracker-window, stopped; the sample Hit clicked in the list
area: the sample's editor
callouts:
1. the sample's name
2. Hear it
3. the tools
4. Start, End and Loop
5. the level
6. the rate
7. the memory
-->
![The sample editor with the demo song's orchestra hit, drawn in the steps the C64 plays it in](images/sidtracker-samples.png)

1. **The sample** — its number and name.
2. **Hear it** (`C-4`) — plays it at the speed it was recorded in. Other notes play it faster or slower.
3. **The tools** — **Fit the level**, **Reverse**, **Fade out** and **Crop**.
4. **Start** and **End** — drag them to what is to be heard.
5. **The level** — drag the line. Over the top, the sound is cut off: rougher and louder.
6. **Rate** — samples a second. More is clearer and takes more memory.
7. **All samples** — how much of the C64's memory the song's samples take together.

To bring in a sound, drop its file on the tab or use the folder button over the list: WAV, MP3, OGG, FLAC or AIFF. The
first six seconds are taken. Of a file with raw bytes Mimir asks how they are to be read. Four samples are ready-made: a
kick, a snare, a hat and an orchestra hit.

- **Soften the steps** hides the 16 levels under a soft hiss. It is good for quiet, slow sounds.
- **Goes round** repeats the sound from the **Loop** handle for as long as the note is held.
- The sound as it was recorded is drawn in grey behind the steps. The mouse wheel zooms, `Shift` and the wheel move
  along, and a double-click shows all.

> **Samples are faint on an 8580.** The 6581 plays them loud. The editor says which SID the song is for, and has **Make
> it a 6581**. For an 8580, **Boost…** adds the instrument *Sample boost*: a held note of it on a free voice of the
> first SID makes the samples about three times as loud.

## The piano and MIDI

The strip at the foot has the keys that play and the channel they play on.

- **Keys play** — the voice you hear when you play, or **S** for the samples: see [Choose what the keys
  play](#choose-what-the-keys-play).
- **in octave** — the octave the computer's keys play in, 0 to 7: `Z` is its C. `,` and `.` change it in all three views,
  and so does the wheel over it. A MIDI keyboard has octaves of its own.
- **MIDI** — turn it on, and your MIDI keyboard plays as the keys do. Middle C (key 60) is `C-4`.
- **Pitch** and **Mod** — the two wheels of a MIDI keyboard, to drag up and down with the mouse. You can use them
  without a keyboard: hold a note key, such as `Q`, or press **Hold** in the designer, and drag a wheel. The pitch wheel
  goes back to its middle when you let go of it, the other one stays where you put it.
- The arrow folds the piano away, and the wheels with it. The computer's keys still play. In the piano roll and in Live
  it is folded until you press the arrow.

| On the MIDI device | What it does at first |
|---|---|
| The pitch wheel | Bends the notes you play, two semitones each way. |
| The modulation wheel | Moves the filter. All the way back lets it go. |
| The sustain pedal | Holds the notes. |

What the wheels do can be changed, and knobs, sliders, pads and keys can be given something to do as well.

### Choose what the keys play

The buttons at **Keys play** are the song's channels: `1` to `3` are the voices of the first SID, `4` to `6` those of the
second when the song has one, and **S** is the samples. They choose for the computer's keys, the piano on the screen and
a MIDI keyboard alike.

| The button | What it means |
|---|---|
| A dashed frame | No voice is chosen, and the keys play the one the cursor is in. Go to another voice, and they play that one. |
| Filled | The voice is chosen, and the keys stay on it wherever the cursor is. Click the button again to let it go. |
| Several filled | Each note gets a voice of its own, so that you can play chords. |

- A voice of the SID plays one note at a time. Hold more notes than you have chosen voices, and the new one takes the
  voice of the oldest.
- With **S** chosen beside a voice, each key plays the picked sample as well as the note.
- While the song plays, with **Write notes** (`F4`) on, a note is written in the voice that plays it. With the song stopped
  it is written where the cursor is, whatever is chosen here.
- Live shows no cursor, so choose the voice here before you play. **Make a clip here, start it and write what I play**
  chooses the clip's own channel for you.

### Wheels and knobs

**Controls…**, beside **MIDI** when that is on, opens **MIDI controls**. A right-click on one of the wheels on the screen
opens it too, also with MIDI off.

<!-- shot: sidtracker-midi
setup: the demo song; a MIDI keyboard connected (a made-up one); Controls…; Aftertouch set to Vibrato, CC 74 to Pulse
  width and CC 71 to Attack; the pitch wheel a bit up, both knobs turned
area: the window MIDI controls
callouts:
1. the two parts
2. a control
3. what it does
4. its two ends
5. where the control is now
6. the voices
7. Reset
-->
![The window MIDI controls, with what the wheels and two knobs do](images/sidtracker-midi.png)

1. **The two parts** — the wheels and knobs, and the [pads and keys](#pads-and-keys).
2. **A control** — the wheels and the aftertouch, a key that is pressed harder, are always there. Turn a knob or move a
   slider on your device, and it comes in the list under them. The cross takes it away.
3. **What it does** — pick a thing in the list. Several controls can turn the same one.
4. **How far** — the ring is what you get with the control all the way down, the filled one with it all the way up. Drag
   them, or use the arrow keys. Dragged past each other, they make the control go the other way, and a double-click puts
   one back. The mark in the middle of a line is where the song has it.
5. **The dot** — where the control is now.
6. **The voices** — whether the pitch, the vibrato and the pulse width are turned on the notes you play alone, on all
   that sounds on the voices at **Keys play**, or on all voices.
7. **Reset** — the wheels as they were at first, and nothing for the knobs. The pads keep what they were taught.

Everything works while the window is open. Play and turn as you set it: nothing is recorded meanwhile. Only **Attack**,
**Decay**, **Sustain** and **Release** are changed for good, as they belong to the instrument.

| What it does | |
|---|---|
| **Pitch bend** | Up to 24 semitones each way. The samples are not bent. |
| **Vibrato** | Up to 200 hundredths of a semitone (cents). An instrument with a vibrato of its own gets more of it. |
| **Pulse width** | Wider or narrower than the instrument has it. It is heard where the wave is a pulse. |
| **Filter cutoff**, **Filter resonance** | The filter, with the kind and the voices picked in [Live](#the-live-view). |
| **Volume** | The slider in the bar. |
| **Attack**, **Decay**, **Sustain**, **Release** | The envelope of the instrument that is picked. |

- The pitch wheel and the aftertouch go back by themselves, so they can only turn what has a place to go back to: the
  pitch, the vibrato, the pulse width and the filter, which they move from where the song has it.
- The envelope is changed in the instrument itself, and `Ctrl+Z` takes it back. The pitch, the vibrato, the pulse width
  and the filter are written in the song when you [record](#record-what-you-turn). The volume never is.
- What a knob has turned stays. A button in the bar says so, such as **Pulse width**: click it, and the song has its own
  again. `Esc` in Live does the same.
- A knob that is set to **Filter cutoff** turns **Stay** on in Live, so the filter is where the knob is until you let it
  go, as above.
- What you set is kept for all your songs. The wheels are the same on every device; a knob belongs to the device it is
  on.

### Record what you turn

The pitch, the vibrato, the pulse width and the filter can be recorded into the song, with the notes or over notes
that are there already. They are saved with it, and are in every file you export.

1. Turn **Write notes** (`F4`) on, or **Write what I play** (`F6`) in Live.
2. Play the song, and turn. It is written where it is heard, in the pattern that plays.
3. Let the song come round, or play it again: you hear what you did.

In the piano roll you see it as [movements](#movements), and can draw it anew or take it away.

- **What you turn is written over what was there**, from where you begin to turn to where you let go. The rest stays.
- **A knob stays where you leave it**, so it is written on, also in the patterns that come. When the song comes to where you
  have been with it already, or to a pattern with a movement of its own, and you have not turned the knob for a second,
  the song has it again, and you hear what you recorded. To end it before that, turn the knob back or click its button in
  the bar.
- **`Ctrl+Z` takes back all that you did with a wheel or a knob**, from when you took it until you let go, with the notes that
  you played as you took it. Notes that you play later are steps of their own, also while you still turn. You can undo while
  the song plays: the knob is let go of, and what you took back does not come again until you turn it.
- **Only what you turn while the song plays is written.** A knob that was turned already when you pressed **Play** writes
  nothing by itself; the notes you play by hand have it with them, for as long as you hear them.
- With **The notes you play** picked under [Wheels and knobs](#wheels-and-knobs), the pitch, the vibrato and the pulse width
  are written with the notes you play by hand. Pick **The voices the keys play** to turn the notes that are in the pattern
  already.
- **The filter** is written in the pattern of the voice that the keys play, or in another voice's when that one is longer: a
  long sweep has room there. Which voices go through the filter is picked at **Voices** in [Live](#the-live-view), and is
  written with it.
- To turn something without writing it, switch **Write notes** off.

### Pads and keys

In the other part of the window you teach the pads, keys and buttons of the device what to do:

1. Click a thing in the window: a clip, a scene, a mute, **Play**, **Stop all**, **Tap tempo**, **Record** or one of the
   holds.
2. Press the pad, the key or the button that is to do it.
3. After a clip, a scene, a mute or a hold the next one is picked by itself, so a row of pads is taught by pressing them
   in turn.
4. **Done**.

A control that is taught does that alone: its pad plays no note any more. **What is taught** lists the pairs, each with a
cross that takes it away; **Take all away** empties the list.

## The Live view

**Live** in the bar, or `F3` until it is there. The song's scenes are now rows of pads: a pad is one channel's pattern,
a *clip*. Clips from different scenes can play together, and each starts in time.

<!-- shot: sidtracker-live
setup: window 1480 × 990; the demo song, scene 3 played; Live; 2 bars; the pad of voice 1 in scene 5 clicked
area: the Live view
callouts:
1. Play and Stop
2. the clock
3. the tempo
4. when a clip starts
5. Record the set
6. the head of a voice
7. a scene
8. a pad that plays
9. a pad that waits
10. the filter
11. Hold the last rows
12. Pitch
-->
![The Live view: scene 3 plays, and the clip of voice 1 in scene 5 waits for its bar](images/sidtracker-live.png)

1. **Play** and **Stop** — the large button stops at once.
2. **The clock** — the bar and the beat.
3. **The tempo** — with **Tap**: click it in time with the music, or press the key left of `1`.
4. **When a clip starts** — **Now**, at the next **Beat** or **Bar**, or at every second bar (**2 bars**). Clips stop by
   it too. The button beside it says what comes after a scene (see below).
5. **Record the set** — see [Recording a set](#recording-a-set).
6. **A voice** — the instrument it sounds with: press it to shape that sound while it plays. **Mute** silences the
   voice, **Only** silences the others.
7. **A scene** — starts the whole row.
8. **A clip that plays** — it fills up as it goes. Press it to stop it, in time as a clip starts.
9. **A clip that waits** — it counts down the beats, and takes the place of the one that plays on its channel. Press it
   again to change your mind.
10. **The filter** — draw on the surface: across is the cutoff, up the resonance. Let go and the song has its own filter
    back, unless **Stay** is on. **Voices** says which voices go through it.
11. **Hold the last rows** — the last 1, 2, 4 or 8 rows go round while you hold the button. Let go, and the song is
    where it would have been.
12. **Pitch** — moves everything but the samples, up to 12 semitones either way.

- A scene goes round until you start another. Press the round arrow in the head, **Scene goes round**
  (`Ctrl+Space`), and it becomes **Goes on by itself**: the song goes from scene to scene.
- Under the pads each channel has a **Stop**, and **Stop all** is at the left. They stop in time, as a clip starts.
  Press **Stop all** again to stop at once. After **Stop all** nothing rings on; a note stopped on one channel dies away
  as its instrument says.
- An empty pad stops its channel. Right-click it for **Make a clip here, start it and write what I play**.
- Right-click a clip for **Start from its beginning**, **Stop the channel** and **Edit this clip**, and to pick one of
  its instruments to shape.
- `Shift+click` on a pad starts its scene.
- **Scene** and **Pattern** in the bar are for the scene and the clip in the frame that the arrow keys move: to rename,
  duplicate or delete them, for one.
- **Write what I play** (`F6`) writes the notes you play into the clip that goes on that channel, and
  [what you turn](#record-what-you-turn): the wheels, the knobs, the filter's surface.
- **Instrument** (`F7`) shows the designer under the pads, or folds it away to give them room.
- **Silence** stops everything at once and puts the filter, the pitch and the holds back. The volume is beside it.

With the keyboard, the arrow keys move a frame over the pads and `Enter` presses the pad in it. `Space` starts the
frame's scene; while something plays it does as **Stop all**: in time, and pressed again at once. All the keys are in
[the table below](#the-live-view-1).

In a narrow window the head's buttons have shorter names (**Record**, **Write**), or a picture alone.

What you do by hand is not written into the song, except the tempo and, with **Write what I play** on, the notes and what
you turn. Record the set to keep the rest. A pitch or a filter that you leave on is heard in Edit and the piano roll too: a
button in the bar there says so, and a click puts it back.

## Recording a set

Press **Record the set** (`F4`), play, and press it again. The music goes on. Two things are recorded: the sound as you
hear it, and the clips and notes.

A bar then comes under the pads, **The set you recorded**, with its length:

- **Save the sound (.wav)…** writes a 16-bit WAV file, in stereo when the two sides differ.
- **Add it to the song as scenes** puts what you played after the last scene, as *Take 1* and so on. They are scenes
  like the others: go on working on them in Edit. `Ctrl+Z` takes them out again.
- **Throw it away**, or **Done** when you have kept something.

You can do both of the first two. A set you have not kept waits under the next one.

| | In the sound | In the scenes |
|---|---|---|
| The clips and the notes | yes | yes |
| Mutes and pitch | yes | yes |
| The filter, moved by hand | yes | yes |
| The pitch, vibrato and pulse width, turned with a wheel or a knob | yes | yes |
| The tempo, changed as you play | yes | no |
| Mimir's volume slider | no | no |

The bar says so when there is something the scenes lack.

- The scenes are whole bars. Pressed in the first half of a bar, that bar is in the set from its start; later than that,
  the set begins with the next bar.
- `Space` does not end the recording: a silence can be a part of the set. `F4`, the button or the large **Stop** does.
- The sound can be 2 GB, almost three hours in stereo.
- Open another song, and only the sound of the set is left: add its scenes first.
- Sets are not kept until the next start. Mimir asks about a set that is not saved when you close it.

## Two SIDs

Click the SIDs in the bar and choose **Two SIDs**. The song gets voices 4 to 6. The first SID is heard to the left and
the second to the right; **Width** in **Sound** says how far apart.

- **Double SID 1 on SID 2** gives voices 4 to 6 the same patterns as 1 to 3, an octave down, the same or an octave up.
  It is there while the new voices have nothing of their own. With two different models it makes a wide sound at once.
- Each SID has a filter of its own. The samples go through the first.
- **The second SID's address** is where the C64 has it. A new song has it at `$DE00`, where VICE puts an extra SID until
  you say otherwise. Most other tunes for two SIDs use `$D420`. A song keeps the address it was saved with: to move an
  older one, choose another here and export it again.
- Back at **One SID**, the patterns of voices 4 to 6 are taken out of the scenes but stay in the song. `Ctrl+Z` puts
  them back in their places.

The exported song needs a C64 with a second SID at that address. The [C64 Ultimate](13-c64-ultimate.md) can have one.
[Mimir's C64 and VICE](08-debugger.md#tunes-for-two-sids) get one by themselves when Mimir starts a program with the song
in it. In a VICE you start yourself, set **Extra SIDs** to `1`. For `$DE00` that is all; for another address, the export
box says what more to set.

What a C64 with one SID plays goes by the address:

- `$DE00` and up: nothing is there, so you hear voices 1 to 3 as they are, and not 4 to 6.
- `$D420` to `$D7E0`: the first SID is there again. All six voices are written to the same three, and the song sounds
  broken. In a program of your own, the [SID tune macro](10-assembler.md#playing-a-sid-from-your-own-code) plays the
  first SID's voices alone instead.

Many cartridges have registers of their own at `$DE00`. [Release](10-assembler.md#release) says so when you make a
cartridge of a program with such a song.

## Opening a .sid

**File → Import a .sid…**, a `.sid` dropped on the tab, or **Open in SidTracker** on a tune in the
[library](05-graphics-memory-library.md#the-library) opens the box **Import a .sid**.

A `.sid` is a program, not notes, and there are hundreds of kinds. So Mimir runs it, listens to what it does with the
SID, and writes that down as patterns and instruments. It begins at once, and there is nothing to set: Mimir listens
until the tune has gone round or is over. That takes a few seconds, for a tune with samples up to a minute.

1. If the file has several songs, choose **Which song**. Mimir then listens to that one.
2. Read the report, and press **Open the song** (`Enter`).

**Play the original** plays the file in Mimir's SID player, as its own program plays it. If you only want to hear a
tune, this is what you want: **Cancel** the box afterwards, and nothing is changed.

The song is a transcription: near the original, seldom the same. The report says how long Mimir listened, and in how
much of the time the song has the same waveform and note as the original. **What to know** lists what was left out:

- samples played through the volume register, and a third SID;
- what the tune's player does several times a frame;
- sounds beyond what steps, curves and one command a row can say. Such a tune can come out with little of it right;
- the rest of a tune that only plays on. After ten minutes the song ends, or sooner when a C64 has no room for all of it.

The patterns are Mimir's own division of the music, not those of the one who made it, and the instruments have made-up
names. It is still a good way to see how a sound is made: a drum that falls or a swing in the tune's lead is the
instrument's [pitch curve](#pitch-curve), with handles to go on with, and a sound that opens slowly is its curve of pulse
width, however long the note is. A long slide is written in the rows, as a glide to the note it ends at (`3xx`). A pulse
width that goes on from one sound into another is lost: in the song each instrument starts its own.

A `.sid` exported from SidTracker is recognised and opens at once, without the box. Its notes and instruments are as
they were; the names of its patterns, scenes and instruments are not in the file.

The tune still belongs to whoever made it.

## Exporting

**File → Export…** (`Ctrl+E`). Choose what to make at the left.

<!-- shot: sidtracker-export
setup: as sidtracker-window, stopped; File → Export…
area: the box Export the song
callouts:
1. the kinds
2. the address
3. the memory
4. the facts
5. Play the file
6. To the library
7. Export
-->
![The box Export the song with the demo song as a .sid file](images/sidtracker-export.png)

1. **The kinds** — a `.sid`, a program, source or sound.
2. **At address** — where the song and its player lie in the C64's memory. `$1000` is the usual place.
3. **The memory** — what the song takes of it.
4. **The facts** — how large it is, how many raster lines the player takes of a frame at most, and what a program calls.
5. **Play the file** — plays what was just made, in Mimir's SID player.
6. **To the library** — keeps the `.sid` in Mimir's library. **C64 Ultimate** plays it on a real SID.
7. **Export .sid…** — asks where, and writes the file.

| Kind | What it is for | What it can hold |
|---|---|---|
| **SID file** `.sid` | Any SID player | One SID or two, and samples. With samples it is an RSID, which starts its own interrupts: it needs a player that has a whole C64, such as Mimir's, VICE, sidplayfp or a C64 Ultimate. |
| **C64 program** `.prg` | A C64: load it and type `RUN` | The same, from address `$0A00` on. The names in **Song info** are shown on the screen. |
| **Source** `.asm` | Your own program, in Kick Assembler | The player and the song as text. Call init once, then play each frame. **Copy** takes all of it. |
| **Sound** `.wav` | Everything that is not a C64 | The song once, twice or three times, with a fade at the end if you like, 20 minutes at most. Mono with one SID, stereo with two. |

- To play the `.sid` in a program of your own, use the Assembler's
  [SID tune macro](10-assembler.md#playing-a-sid-from-your-own-code).
- The volume and the width in the bar are for listening in Mimir, and are in none of them.
- A `.sid` has room for 255 different patterns, and the song must fit in the C64's memory. The box says what is too
  much.
- The source with samples uses an NMI from CIA 2, and needs the KERNAL switched in (`$01` = `$36` or `$37`).

## Files

| File | What it is |
|---|---|
| `.mtrk` | A song, with its instruments and samples. |
| `.mins` | One instrument, to use in other songs. |
| `.sid` | Opened as a song: see [Opening a .sid](#opening-a-sid). |
| `.wav` `.mp3` `.ogg` `.flac` `.aiff` | A sound: it becomes a sample of the song. |

- Drop any of them on the SidTracker tab. A `.mtrk` or a `.mins` can be dropped anywhere in Mimir, or opened from the
  [file manager](12-file-manager.md).
- **File → Open recent** has the songs you had open last.
- **File → Add to library** puts the song in the
  [library](05-graphics-memory-library.md#sidtrackers-songs-and-instruments), among SidTracker's songs, and **Save** writes
  it there from then on. A song that has a file of its own keeps it: the library gets a copy.
- **File → Add to library as a .sid** puts the song, as it is now, among the library's SIDs, where it can be in a
  playlist and in programs of the Assembler. It can be opened here again, but a `.sid` does not have the names of the
  patterns, scenes and instruments.
- Mimir keeps the song that is open, changes and all, so it is there at the next start even if you never saved it. It
  keeps one song: before another takes its place, it asks **Save the song first?**

## A project for your songs

A SidTracker project is a folder with everything that belongs to a piece of work: its songs, with their instruments and
samples, and how SidTracker is set.

1. On the start screen, click **New project…** and then **SidTracker**.
2. Type a **Name**, and check the folder it goes in.
3. Tick **Create a git repository (.git) in the folder** if you want to keep the history of your songs.
4. Click **Create project**.

If you have begun a song already, choose **File → Create a project from this song…** in SidTracker instead. The song is
in the new project then. A song that has a file of its own keeps that file, and the project gets a copy.

In a project nothing has to be saved by hand. This is what is kept in its folder:

| What | Where |
|---|---|
| The songs, with their instruments and samples | A `.mtrk` file each |
| The song that is open | The project file (`.mimir`) |
| The view, the octave, the step, the volume, the latency and the other settings of SidTracker | The project file |
| What the wheels, knobs and pads of a MIDI keyboard do | The project file |
| For each song: the part played round and round, muted voices, the voices the keys play, and the transposing | The project file |

The settings are the project's own. Those you have outside of projects stay as they are, and so does the song you had
open there: both are back when you close the project.

SidTracker's **File** menu has a few more choices in a project:

| Item | What it does |
|---|---|
| **New song…** | Asks for a name and makes one more song in the project. |
| **Songs of the project** | The songs in the folder. Click one to open it. |
| **Open…** | Opens a song, or a `.sid`, from anywhere. A copy of it goes in the project; the file you opened is not changed. |
| **Save as…** | In the project's folder, the song goes on in the new file. Anywhere else, it is a copy. |
| **Rename the file…** | Gives the song's file another name. |
| **Delete this song…** | Moves the song's file to the Recycle Bin. |

### Songs in git

The **Git** tab shows which songs you have changed, commits them and pushes them. A `.mtrk` is a text file, so git can
keep every version of it. If you take a change back there, or another program changes the song's file, SidTracker reads
the song again. If you changed it in SidTracker at the same time, both are kept: the other one gets the name
`<song> (other).mtrk`.

## Keys

In the SidTracker tab the keys are the tracker's, wherever the focus is. Of Mimir's own keys `Ctrl+Shift+P` (the command
palette), `Shift+F1`, `Ctrl+Shift+M`, `Ctrl+B`, `Ctrl+Shift+B` and `Ctrl+,` work as elsewhere. `F1` plays the song here.

### The shortcuts beside the song

The strip **Shortcuts** at the right edge opens a panel with the keys of the view you are in. It is where the other tabs
have the inspector.

<!-- shot: sidtracker-shortcuts
setup: as sidtracker-window, the strip Shortcuts clicked and the panel kept open
area: the panel
callouts:
1. Fold in the shortcuts
2. a key
3. keys that are only shown
-->
![SidTracker's shortcuts in Edit: the keys in groups, from Play to Song](images/sidtracker-shortcuts.png)

1. **Fold in the shortcuts** — makes the panel a strip again. Before it is kept open this is a pin, **Keep the shortcuts
   open**, which puts the panel beside the song. Mimir remembers which you chose.
2. **A key** — click it, and it is pressed. The keys under **Scenes** are pressed in the list of scenes.
3. **Keys without a click** — the note keys, and those you hold or that need something picked first, are only shown.

Opened from the strip, the panel lies over the song. A click outside it or `Esc` folds it in. **Every key, in the manual**
at its foot opens this chapter.

### In all views

| Key | What it does |
|---|---|
| `Space` | play, stop |
| `F3` / `Shift+F3` | the next / previous view: Edit, Piano roll, Live |
| `F8` | in Edit and the piano roll: follow the song as it plays, or stay |
| `F9` | the metronome, on or off |
| `Z` … `M`, `Q` … `P` | play notes |
| `,` / `.` | an octave down / up |
| `Shift+1` … `Shift+4` | mute a channel (to `Shift+7` with two SIDs) |
| `Ctrl+1` … `Ctrl+4` | hear only that channel; again: all |
| `Ctrl+Z` / `Ctrl+Y` | undo / redo |
| `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | open / save / save as |
| `Ctrl+E` | export |

### The patterns

| Key | What it does |
|---|---|
| `F1` | play from the start |
| `F2` | play from the scene |
| `Shift+Space` | play from the cursor |
| `Ctrl+Space` | play the scene round and round |
| `F4` | Write notes, on or off |
| `F6` | to the bar, for `Tab`; `Esc` goes back |
| `↑` `↓` `←` `→` | move the cursor (with `Shift`: mark) |
| `Tab` / `Shift+Tab` | the next / previous channel |
| `PageUp` / `PageDown` | 16 rows up / down |
| `Home` / `End` | the first / last row |
| `Ctrl+PageUp` / `Ctrl+PageDown` | the previous / next scene |
| `1`, `=` or `CapsLock` | let the note go |
| `Delete` | clear |
| `Insert` / `Backspace` | put a row in / take the row above away |
| `Enter` | the commands; on an instrument: pick it |
| `Ctrl+A` | mark the channel; again: all |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | copy / cut / paste |
| `Ctrl+D` | duplicate what is marked after it |
| `Ctrl+I` | even out the values between |
| `Ctrl+↑` / `Ctrl+↓` | a semitone up / down (with `Shift`: an octave) |
| `Esc` | take the marking away |

### The piano roll

`F1`, `F2`, `Shift+Space`, `F4` and `F6` are as in the patterns.

| Key | What it does |
|---|---|
| `Space` | play the scene round and round, or the part of it that is picked on the bars; stop |
| `Ctrl+Space` | play all of the scene round and round |
| `←` `→` | the marked notes a line of the grid; none marked: the line |
| `↑` `↓` | the marked notes a semitone (with `Shift`: an octave); none marked: scroll |
| `Shift+←` / `Shift+→` | the marked notes shorter / longer; none marked: the next note |
| `Delete` | take the marked notes away |
| `Backspace` | the same; none marked: the note before the line |
| `1`, `=` or `CapsLock` | end the note at the line |
| `Enter` | the effects, for a marked note; the box of a picked effect |
| `Ctrl+A` | mark all the voice's notes |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | copy / cut / paste at the line |
| `Ctrl+D` | the marked notes once more after themselves |
| `Ctrl+Q` | Quantize, as the last time |
| `Tab` / `Shift+Tab` | the next / previous voice |
| `Home` / `End` | the line to the start / the end |
| `PageUp` / `PageDown` | see an octave higher / lower |
| `Ctrl+PageUp` / `Ctrl+PageDown` | the previous / next scene |
| `F7` | the instrument |
| `Alt`, held while you drag | single rows, not the grid; a slide: between the notes |
| `Esc` | what is dragged goes back; else nothing is marked, and the tool is Draw (from Select: pressed again) |

With an effect picked, by a click on its sign, its line or its knob:

| Key | What it does |
|---|---|
| `←` `→` | to another row, a line of the grid at a time |
| `↑` `↓` | more, less; a slide a semitone (with `Shift`: more at a time, a slide an octave) |
| `Shift+←` / `Shift+→` | a slide or a glide shorter / longer |
| `Enter` | its box |
| `Delete` or `Backspace` | take it away |
| `Esc` | let go of it |

### The scenes

| Key | What it does |
|---|---|
| `↑` `↓` `←` `→` | move |
| `Shift+Enter` | play from the scene |
| `Enter` | choose a pattern (or type its number) |
| `Insert` | a new scene |
| `Ctrl+D` / `Ctrl+Delete` | duplicate / delete the scene |
| `Alt+↑` / `Alt+↓` | move the scene |
| `+` / `−` | the pattern a semitone up / down, in this scene |
| `Delete` | take the pattern out |
| `F2` | rename the scene |

### The Live view

| Key | What it does |
|---|---|
| `Space` | play the scene in the frame; stop where a clip would start; twice: at once |
| `↑` `↓` `←` `→` | move the frame |
| `Enter` / `Shift+Enter` | start or stop the clip / the scene |
| `Delete` / `Shift+Delete` | stop the channel / all channels |
| `Insert` | a new clip in an empty pad, started, to play into |
| `Home` `PageUp` `End` `PageDown` | hold the last 1, 2, 4, 8 rows |
| `Shift+↑` / `Shift+↓` | the pitch, a semitone |
| the key left of `1` | tap the tempo |
| `Ctrl+Space` | the scene goes round, or the song goes on by itself |
| `F4` | record the set, end it |
| `F6` | write what you play |
| `F7` | the instrument |
| `Esc` | let the filter and the pitch go |

### The designer

| Key | What it does |
|---|---|
| `Tab` | the next handle |
| arrow keys | move the handle (with `Shift`: a larger step in the curves) |
| `Delete` | remove the curve's handle, or the step |
| `Esc` | the keys back to the patterns |
