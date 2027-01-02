# Paint

Paint draws for the C64: pictures in every graphics mode, characters, sprites in layers and over the border, and
animations of them all. It keeps to what a C64 can show and helps you around its colour limits. The result can be a
picture's file, characters or sprites for your program, a program that shows it, or a PNG or GIF for your computer.

It is the **Paint** tab, always there and in every kind of project; the start screen has a button for it too. A picture
needs no project: it is a file of its own, and Mimir keeps the picture you have open until the next start, saved or not.

A few words that are used all through this part:

| Word | What it is |
|---|---|
| **Mode** | How the C64 shows the picture: how large its pixels are, and how many colours there can be close together. |
| **Cell** | The small square the C64 gives its colours to, 8 × 8 pixels in most modes. |
| **Layer** | A sheet that is drawn on. Those in front hide what is behind. It is a part of the picture, or made of sprites. |
| **Frame** | One picture of an animation. |
| **Clip** | Some of the frames, with a name of their own. |

## The first five minutes

1. **A new picture.** Click the **Paint** tab, then **File → New picture…** (`Ctrl+N`). **Multicolour** is a good start.
   Click **Create**.
2. **Draw.** Press a colour at the right and draw with the left button. The right button draws with the second colour.
3. **Another tool.** Press its key, as `R` for a rectangle or `G` to fill. Or hold `Q`, point at a tool or a colour, and
   let go.
4. **Look closer.** Turn the wheel. Hold `Space` and drag to move the picture. `Home` fits it in the window.
5. **Too many colours?** A red corner says that the C64 has no room for all the colours of a cell. Nothing you drew is
   lost: [When a cell is full](#when-a-cell-is-full) has the ways out of it.
6. **A sprite on top.** Press **New layer** and choose **Multicolour sprites**. What you draw now has colours of its
   own.
7. **Make it move.** Press `F` for a new frame, change something, and press `Enter` to play.
8. **See it on a C64.** `F5` shows it in VICE. `Ctrl+S` saves it.

## The window

<!-- shot: paint-window
setup: Quick work; the Paint tab; a picture of a sunset with a balloon of sprites over it, in eight frames, one clip
area: the whole window
callouts:
1. the Paint tab
2. the bar
3. the tools
4. how the tool is set
5. the picture
6. the border
7. the line under the picture
8. the animation
9. the colours
10. the cell
11. the layers
12. the brushes
-->
![Paint with a picture of a sunset and a balloon of sprites over it: the tools, the picture in its border, the frames, the colours, the layers and the brushes](images/paint-window.png)

1. **The tab** — the picture stays as it is when you look at another tab.
2. **The bar** — the menus, undo, the picture's name and mode, what happens when a cell is full, the palette,
   **Convert…**, **Export…** and [**MCP**](#the-ai-client-beside-the-picture).
3. **The tools** — each has its key in its corner. Under them are the two colours you draw with.
4. **How the tool is set** — only what the chosen tool has.
5. **The picture** — as the C64 shows it, or as you drew it (`N`).
6. **The border** — shaded: dark where it is closed, lighter where sprites can be seen in it.
7. **The line under the picture** — where the pointer is, and what is shown: cells, border, marks, a TV's look.
8. **The animation** — the frames, and what plays. Its arrow folds it.
9. **Colours** — the sixteen, mixed colours, shades, and those that belong to the whole screen.
10. **Cell** — which colours the C64 has under the pointer, and how many more it has room for.
11. **Layers** — the one in front at the top.
12. **Brushes** — a plain tip, Mimir's brushes that move, and your own.

Each part at the right folds with a click on its name. `§` shows the picture alone, and `§` again brings the rest back.

## A new picture

**File → New picture…** (`Ctrl+N`) asks what it is to be.

<!-- shot: paint-new
setup: an empty Paint; File → New picture…, Multicolour chosen, a layer of sprites asked for
area: the dialog
callouts:
1. the modes
2. the program whose file it is saved as
3. a layer of sprites over it
4. the border and the background
5. Create
-->
![The New picture dialog with Multicolour chosen](images/paint-new.png)

1. **The mode** — what can be drawn. See the table below.
2. **File** — which program's kind of file it is saved as. You can change it later.
3. **A layer of sprites over it** — you can add one at any time too.
4. **Border** and **Background** — their colours.
5. **Create** — opens it. If the picture you have is not saved, Paint asks first.

With a [palette of your own](#your-own-palette) you choose that here too.

| Mode | Pixels | Colours |
|---|---|---|
| **Multicolour** | 160 × 200, two wide | the background and three more in each cell |
| **Hires** | 320 × 200 | two in each cell |
| **FLI** | 160 × 200 | new colours on each line of a cell; the first 24 pixels from the left cannot be drawn |
| **AFLI** | 320 × 200 | two on each line of a cell; the same at the left |
| **IFLI**, **Multicolour interlace** | 320 × 200 | two pictures shown in turn, which the eye mixes: more colours, and some flicker |
| **Characters** | hires, multicolour or extended colour (ECM) | a screen, or a charset by itself |
| **Sprites** | 24 × 21 each, or 12 × 21 in multicolour | a mat of them, edge to edge, in layers |

With characters you choose **A screen**, where you draw a picture and Mimir makes the charset of it, or **A charset**,
where you draw the 256 characters themselves, each in its place.

**Picture → Another mode…** changes the mode later, and shows how much of the picture fits in each. **Another size…** is
there for characters and sprites.

## Drawing

Every tool is one press away: click it, or press its key. A key with several tools goes to the one you used last, and
pressed again to the next.

| Key | Tool | What it does |
|---|---|---|
| `B` | **Brush** | draws with a tip, or with a picture that can move |
| `E` | **Eraser** | takes away: what is under the layer is seen |
| `A` | **Spray** | dots around the pointer for as long as it is held |
| `D` | **Shade** | a step lighter along the row of shades; the right button darker |
| `G` | **Fill**, **Gradient** | fills what hangs together; goes from one colour to the other, dithered |
| `L` | **Line**, **Curve** | a curve is drawn as a line first, then bent and clicked |
| `R` | **Rectangle** | also with round corners |
| `O` | **Ellipse** | |
| `P` | **Shapes** | polygons, stars, arrows, and a shape of corners you click |
| `T` | **Text** | the C64's own letters, each in a cell (**In the cells**), or any font your computer has |
| `K` | **Cell colour** | the colour you press on becomes the chosen one in that cell alone |
| `I` | **Pick a colour** | `Alt` does the same in the tools that draw |
| `S` | **Clone stamp**, **Smear** | copies from another place (`Alt` and a click says where); pulls the pixels along |
| `M` | **Select**, **Lasso** | see [Selecting and moving](#selecting-and-moving) |
| `W` | **Wand** | selects the pixels of a colour |
| `V` | **Move and turn** | what is selected, all of the layer, or its sprites |
| `H`, `Z` | **Hand**, **Zoom** | `Space` and the wheel do the same in every tool |

`Shift` makes lines level and shapes even, and `Ctrl` draws them from their middle. `Esc` leaves what you have begun,
and `Ctrl+Z` undoes what you did, step by step. `Home` fits the picture in the window: the outermost edge of the border
may be outside it then, if the picture is larger so and no sprite lies there.

### Changing tools fast

- **Hold a tool's key** while you draw: it is that tool until you let go, and then the one before comes back.
- **Hold `Q`**: the quick wheel opens where the pointer is. Point at a tool or a colour and let go. Press and let go at
  once, and the wheel stays until you click.
- **`1` to `8`** are the first eight colours, as on the C64's own keys, and with `Shift` the other eight. `X` swaps your
  two colours.
- **`[` and `]`** make the tip smaller and larger, and so does `Alt` and the wheel.

<!-- shot: paint-wheel
setup: the sunset; the pointer over the picture, Q pressed
area: the picture around the wheel
callouts:
1. the tools
2. the colours
-->
![The quick wheel over the picture: the tools round about, the sixteen colours nearer the pointer](images/paint-wheel.png)

1. **The tools** — fourteen of them.
2. **The colours** — point and let go for the first colour.

`F1` shows all of Paint's keys, with a box to search in, and **Open the manual**, which brings you here.

### Where a stroke goes

The strip over the picture sets how a tool draws. **Draws** says where:

- **Everywhere** — over all there is in the layer.
- **On what is drawn** — only there, so you can shade a figure without going outside it.
- **Where nothing is** — behind what is there.
- **On the second colour** — one colour changed to another.

The signs beside it **mirror** what you draw, left and right (`Y`), up and down (`Shift+Y`) or round the middle, and
draw **over the edges** (`Shift+T`): what goes out at one side comes in at the other, for a pattern laid edge to edge.

## Colours

Press one of the sixteen for the first colour, and with the right button for the second. **Nothing** (`0`) is
see-through. A dot marks the colours that the cell under the pointer has already.

- **Mixed** (`Shift+X`) draws with both colours at once, in dots: more colours than the C64 has. You choose how much
  there is of each, and the order of the dots.
- **Shades** are rows from dark to light. The **Shade** tool, gradients and the brushes that move go by them. **A row of
  your own** makes another.
- **Mixed colours** shows what two colours make together.
- Under them are the colours that belong to the **whole screen**: the background, the border and what the characters or
  the sprites share. When you choose one, Paint shows how many cells would be too full with each of the sixteen.

## When a cell is full

A C64 cannot have any colour anywhere: a cell in multicolour has the background and three more. **Full cell** in the bar
says what happens when you draw one too many:

| Choice | What happens |
|---|---|
| **Best fit** | All you draw is kept, and the C64 shows each cell in the colours that suit it best. The cells with too many are marked. |
| **Nearest colour** | What you draw takes the nearest colour that the cell has. |
| **New colour wins** | The new colour takes the place of the one that the cell misses least, as in the old paint programs. |
| **Do not draw** | Nothing is drawn where there is no room. |

The bar says how many places are too full, and a press goes to the next of them. **Cell** at the right shows what the
cell has, and has two buttons for that cell alone: **Nearest**, and **Dots**, which mixes two of its colours.

**Picture → Put right what the C64 has no room for…** helps with all of them at once:

<!-- shot: paint-room
setup: a picture with too many colours in some cells; Picture → Put right what the C64 has no room for…
area: the picture and the part beside it
callouts:
1. how many places are too full
2. a cell that is too full
3. drawn in the colours there are
4. more room for it
-->
![Room for the colours: the cells that are too full are marked in the picture, and the ways to put them right stand beside it](images/paint-room.png)

1. **How many** places are too full. Press it to go to the next.
2. **A red corner** marks each of them.
3. **Draw it in the colours there are** — each pixel in the nearest of its cell's colours, or as dots of two, in the
   pattern you choose.
4. **Give it more room** — another background, other shared colours or another mode, each with how many places would be
   left; or **Lift it**, which puts what has no room in sprites on top of the picture.

You can leave it open while you draw: it counts again after each stroke.

Two more ways to look at it: `Shift+J` shows how many colours each cell has, and `N` shows the picture as you drew it,
without the C64's limits.

## Layers

**New layer** makes one in front of the layer you draw in. Click a layer to draw in it, drag it to another place, and
double-click it for another name. The eye hides it. The lock keeps it as it is: nothing changes a locked layer, and
Paint says so when you try. `Ctrl+J` copies a layer and `Ctrl+E` merges it with the one under it. A right-click has the
rest.

**The same in every frame** is for a background that does not move: you draw it once, and it is there in all of an
animation.

### Sprites over the picture

A layer can be made of sprites. They have colours of their own, so they are also a way to get more colours where a cell
has no room. Under the list of layers you set them:

- **Hires** (one colour a sprite, small pixels) or **Multicolour** (three, two of them shared by all the sprites).
- **Across** and **Down**: how many there are.
- **X** and **Y**: where they are, in the numbers your program uses. 24, 50 is the upper left corner of the screen, and a
  sprite at 0, 0 is hidden outside the picture. At the far left of the border X goes from 0 to 503 and down to 496.
- **Point it out** (`Shift+P`): the sprites follow the pointer, and stay where you press. `Esc` leaves them where they were.
  The **Move and turn** tool (`V`) drags them from where they are.
- **Frame in the picture** (`Shift+S`): a yellow frame shows where they are, also when nothing is drawn in them yet.
- **Twice as wide**, **Twice as high**, and **Behind what is drawn**: they are seen where the background is.

The C64 shows eight sprites on a line. Paint counts them, and says so when there are more.

### Sprites in the border

Sprites can lie in the border, where nothing else can be drawn. The border must be opened for it: **Picture → Sprites in
the borders above and below**, or **at the sides**. If a sprite lies where the border is closed, the layer says so, and
**Open it** opens it.

<!-- shot: paint-border
setup: the sunset with the balloon of sprites up in the border above, which is open; the sides are closed
area: the picture and the layers
callouts:
1. the border that is open
2. the border that is closed
3. the sprites
4. the layer of sprites
-->
![A balloon of sprites over the picture and the border above it, which is open](images/paint-border.png)

1. **Open** — lighter: sprites are seen here.
2. **Closed** — dark: a C64 shows only the border's colour.
3. **The sprites** lie over both the picture and the border. The yellow frame round them is **Frame in the picture**.
4. **Their layer** — what kind they are, how many, and where.

`Shift+B` takes the shade away, so that you see the border as it is on a C64.

## Selecting and moving

**Select** (`M`) takes a rectangle or an ellipse, **Lasso** what you draw round, and **Wand** (`W`) the pixels of a
colour. `Shift` adds to what is selected, and `Alt` takes away. **Whole cells** keeps to the C64's cells.

- **Drag** what is selected to move it, with `Ctrl` a copy. With the pointer over the picture the arrows move it a pixel
  at a time, with `Shift` eight. With **Move and turn** and nothing selected they move all of the layer.
- With **Move and turn** (`V`) it has handles at once: the corners make it larger or smaller, and the handle above it
  turns it. The strip has numbers for all of it, and **Stamp** leaves a copy where it lies.
- `Enter`, a click beside it, or whatever you do next puts it down. `Esc` puts it back as it was.
- `Shift+H` and `Shift+V` flip it, and `Shift+R` turns it a quarter.
- `Ctrl+C`, `Ctrl+X` and `Ctrl+V` work between pictures, and with other programs too.

While something is selected, you draw only inside it.

## Brushes

**Brushes** at the right has a plain tip and brushes that are pictures: fire, smoke, rain, snow, sparkle, water, grass,
bricks and more. Most have several pictures, so they move in an animation. Each has colours of its own until you choose
one for it: then it is drawn in that colour and its shades, so fire can be blue. **In my colours** in the strip switches
between the two.

**To make one yourself**, select something and press `Ctrl+B`. **Edit → Animated brush of what is selected…** makes one
with several pictures, from the same place in each frame of a clip, or from pictures that lie side by side. Your brushes
are kept by Mimir. Right-click one to change or delete it.

**To draw something that moves**, have some frames, pick a brush that moves, and set **Into** to **Every frame**. One
stroke now leaves another of its pictures in each frame: draw a line of fire, press `Enter`, and it burns.

## Animation

<!-- shot: paint-frames
setup: the sunset with the balloon in eight frames and a clip, Float; the frames under the picture
area: the animation's part
callouts:
1. play
2. new frames
3. how long a frame is shown
4. what is played
5. the frames before and after
6. effects and movements
7. a clip
8. the frames
-->
![The animation under the picture: eight frames with a clip over them](images/paint-frames.png)

1. **Play** (`Enter`) — and stop. You can draw while it plays.
2. **New frames** — a copy of this one (`F`), an empty one (`Shift+F`), or frames from files. The bin deletes.
3. **Each for** — how long a frame is shown, in fiftieths of a second. A PAL C64 shows fifty pictures a second.
4. **Plays** — all the frames, or a clip.
5. **Onion skin** (`U`) — the frames before and after are seen through this one.
6. **Effects…** and **Move…** — made over several frames at once.
7. **A clip** — drag its ends to change it, and double-click it for its name and how it plays.
8. **The frames** — click one to draw in it. `,` and `.` go to the one before and after.

Mark several frames with `Shift` and a click: they can be dragged, copied, deleted, given a time or made a clip
together.

**Into**, in the strip over the picture, says which frames a stroke goes into, and what you move, cut or paste. Those
frames have a line over them:

- **This frame** — the one that is shown.
- **Every frame** — all those of the clip.
- **Along the frames** — the stroke goes on from frame to frame. A line draws itself, and a brush goes the way you draw.

**Effects…** makes colours go round, fades in and out, dissolves, wipes, rolls, waves, ripples, shakes and more.
**Move…** takes what is selected, or a layer of sprites, from one place to another, and can turn it and change its size
on the way. Both show what they make while you set them. **Done** keeps it, and **Cancel** leaves everything as it was.

**Frames from files…** takes C64 pictures one after another, pictures of your computer, an animated GIF, or other
pictures of Paint's with their layers and clips.

## Adjust and dither

**Picture → Adjust and dither…** changes what is drawn in the layer, or what is selected in it: lighter or darker, more
contrast, more or less colour, sharper or smoother, fewer colours, and with any of the dithers that [Convert
picture](12-file-manager.md#converting-pictures) has. You see what comes of it as you set it, and **As it was** shows
the picture before while you hold it. With several frames marked, all of them are changed.

## Pictures of your computer

**Convert…** in the bar makes a C64 picture of a PNG, a JPG, a GIF or another picture, with the same settings as
[Convert picture](12-file-manager.md#converting-pictures) in the file manager. What it makes can be:

- **New picture** — a picture of its own.
- **A layer** — a layer of the picture you have. Mimir remembers what it was made from: **Convert again…** under the
  layers opens it with the settings it had.
- **Frames** — when you pick several pictures, or an animated GIF.

A picture made **Sprites** becomes layers of sprites that you can move and draw in, also those that go out over the
border.

## Your own palette

The C64's sixteen colours are never quite the same: every monitor and every emulator shows them in its own way.
**Palette…** (`Ctrl+P`) changes how they look.

<!-- shot: paint-palette
setup: the sunset; the palette open, a colour changed so that the palette is one's own
area: the part beside the picture
callouts:
1. the palettes
2. the sixteen colours
3. the chosen colour
4. all the colours at once
5. colours from elsewhere
6. saved as a file
7. to a C64 Ultimate
-->
![The palette beside the picture, with one colour changed](images/paint-palette.png)

1. **The palettes** — Mimir's two, and yours. Mimir's stay as they are: changing one makes a palette of your own.
2. **The sixteen** — press the one you want to change.
3. **The chosen colour** — by hue, light and colour, by red, green and blue, as hex, or from anywhere on the screen.
4. **All sixteen** — lighter, more contrast, warmer, and so on.
5. **From** — the sixteen colours a picture has most of, or a palette's file.
6. **Save it as** — for VICE and the C64 Ultimate (`.vpl`), GIMP (`.gpl`), Paint Shop Pro (`.pal`), Photoshop (`.act`)
   or as text (`.hex`).
7. **C64 Ultimate** — sends it to the device. See below.

The palette is saved in Paint's own file. A C64's file has none: others see the picture in their own colours. Your
palettes are also in the list of [Convert picture](12-file-manager.md#converting-pictures).

### To the C64 Ultimate

**Send it** writes the palette on your [C64 Ultimate](13-c64-ultimate.md) and chooses it there, so that everything the
C64 shows has your colours. It needs [what the rest of Mimir needs of the device](13-c64-ultimate.md#what-you-need), and
that its FTP service is on. The device goes back to its own palette when it is turned off, unless you tick **Keep it
when it is turned off**. That saves *all* the settings of the device as they are now.

If the palette could not be chosen from Mimir, the file is there anyway, and Paint says where. On the device itself,
find it in the file browser, press `Return` and choose **Apply Palette**.

## Opening and saving

**Open…** (`Ctrl+O`) takes:

- Paint's own files (`.mpnt`);
- C64 pictures: Koala (`.kla`, `.koa`), Art Studio (`.art`, `.ocp`), Doodle (`.dd`), FLI (`.fli`, `.bml`), AFLI
  (`.afl`), Gunpaint (`.gun`), FunPaint (`.fp2`) and Drazlace (`.drl`);
- characters and sprites: `.mchr`, `.mspr`, `.spr`, `.64c`;
- pictures of your computer, which are converted first.

You can also drop files on the tab. Several at once become the frames of one picture, and files dropped on the frames
are added there.

**Save** (`Ctrl+S`) writes Paint's own file, which has all of it: the layers, the frames, the palette. A C64 picture you
opened is saved back in its own file instead, as long as that file has room for all there is in it. When it has not, as
with two layers or a cell that is too full, Paint says why and asks for a name for a file of its own.

**Save as…** (`Ctrl+Shift+S`) goes by the name you give: `town.kla` is a Koala picture, and `town.mpnt` is Paint's own
file. If the picture has more in it than that kind of file can hold, nothing is written, and Paint says what there is no
room for. **Export…** makes one picture of what is seen.

Mimir also keeps the picture you have open by itself. Close Mimir without saving, and the picture is there the next
time. Before another picture takes its place, Paint asks whether to save it.

## Export

**Export…** (`Ctrl+Shift+E`) makes files for other uses. You see what each one is, and how large, before you save it.

<!-- shot: paint-export
setup: the sunset with the balloon in eight frames; Export…, Program chosen
area: the dialog
callouts:
1. what it is saved as
2. how it looks
3. what it shows
4. at once in VICE or on the C64 Ultimate
5. Save…
-->
![The Export dialog with Program chosen](images/paint-export.png)

1. **What it is saved as** — for the C64, or for your computer.
2. **How it looks** when it is shown, and how large it is.
3. **What it shows** — the animation, or one frame.
4. **Show in VICE**, **On the C64 Ultimate** — starts it there without saving.
5. **Save…** — asks where.

| For the C64 | What it is |
|---|---|
| The picture's own file | as the program it is named after reads it |
| **Mimir's picture of characters** (`.mchr`), **Charset**, **Screen**, **Colour RAM** | all of it in one file, or each part by itself |
| **Mimir's picture of sprites** (`.mspr`), **Sprites** (`.spr`) | with their colours and layers, or the bytes alone |
| **Sprite animation** (`.msan`) | all the frames and clips of the sprites, for [a macro that plays them in your own program](10-assembler.md#playing-a-sprite-animation-from-your-own-code) |
| **Program** | a `.prg`: `RUN` shows the picture, with its sprites and its animation, until a key is pressed |
| **Source for Kick Assembler**, **for 64tass** | the source of that program with the graphics in it, to build on |

For your computer there are **PNG**, **PNG of all the frames** side by side, and **Animated GIF**. **The library** puts
it in [Mimir's library](05-graphics-memory-library.md#the-library), where **Insert block** in the Assembler has it.

### A sprite animation for your own program

**Program** shows the whole picture and is a program by itself. **Sprite animation** is for a figure in a program you write: only the
sprites, which your code then moves about and gives clips to play. With several layers of sprites you can save them together or one
by one. What is drawn in the picture under them is not in it.

It can have eight sprites at most, and its multicolour sprites share the same two colours in every frame. When it cannot be made, Export
says why. Keep the picture itself too (`.mpnt`): that is what you draw on in, and Paint cannot open a `.msan`.

### Characters that change at once

A program has what is new in each frame, and writes it into the picture as the frame comes. When most of the characters change,
that takes longer than the C64 has between two pictures: for a moment you see some of the old frame and some of the new.
Export says so with *seen coming in, from the top down*.

**How a frame comes** is there for an animation of characters without sprites, for **Program** and both sources:

| | |
|---|---|
| **Small** | what is new is written into the picture. The program is small, and leaves most of the memory to you. |
| **Fast** | every frame has its screen and its charset in memory from the start, and the program only tells the VIC where the next one is. Nothing is seen half done. |

**Fast** has room for twelve frames that have no characters in common, and for more when they share them. The comment at the top of the
source says what memory is taken. Colours are still written as the frame comes: when very many cells change colour at once, Export tells you.

### What a program can show

The program keeps time with the screen, so that sprites can lie in the border and be used again further down. Some
things a C64 has no time for. Then the program shows the nearest it can, and Export says what is different before you
save. It cannot be made at all with more than eight sprites on a line, or when more changes from one frame to the next
than there is time or room for. In the FLI and interlace modes a program can show the picture by itself, but not with
sprites or several frames.

## Paint from the rest of Mimir

| Where | What |
|---|---|
| [The file manager](12-file-manager.md#pictures-in-paint) | Right-click a picture: **Open in Paint**. In **Convert picture**: **Open in Paint**, and with several pictures **All 4 as frames**. |
| [The library](05-graphics-memory-library.md#the-library) | Right-click sprites, characters or a bitmap: **Open in Paint**. |
| [The Graphics tab](05-graphics-memory-library.md) | Select something, then **Open in Paint**. |
| [The listing](03-listing.md) | Right-click the header of a sprite, charset or bitmap block: **Open in Paint (a copy, to draw on)**. The program is not changed. |
| [The Assembler](10-assembler.md) | Right-click a picture among the files: **Open in Paint**. **Save** writes it there again. |

## The AI client beside the picture

An AI client can look at your picture, draw in it and animate it. Click **MCP** at the end of the bar. A terminal opens at the
right with the AI client chosen in Settings: Claude Code, as Mimir comes. Write to it as in a chat, "Draw a lighthouse on the
cliff", and see what it makes in the picture beside it. Click **MCP** again to close the terminal.

<!-- shot: paint-mcp
setup: as paint-window, then MCP in the bar, with the server off as Mimir comes
area: the whole window
callouts:
1. MCP in the bar
2. what runs in the terminal
3. switch the server on and start the client
4. the edge between Paint and the terminal
-->
![Paint with the MCP terminal open beside the sunset, before the server is switched on](images/paint-mcp.png)

1. **MCP** — opens and closes the terminal.
2. What runs in it: the client, and *connected to Mimir* when it has Mimir's tools.
3. **Switch the server on and start …** — the first time only. From then on the client starts by itself when you open the
   terminal.
4. **The edge** — drag it to give the terminal more or less room. A double-click puts it back.

What you type in the terminal goes to the client, and takes no tool. Click the picture to draw again. In a narrow window the colours
and layers are folded while the terminal is open: **Colours and layers** at the edge shows them.

What the client can do, what it asks you first, and how you take its changes back is in [Pictures in
Paint](16-ai-clients.md#pictures-in-paint).

## Questions

**Why does the C64 show another colour than I drew?** The cell has no room for it. See [When a cell is
full](#when-a-cell-is-full).

**Why can I not draw at the left in FLI?** The C64 cannot show its colours in the first 24 pixels of a line in the FLI
modes. Paint shades that part. Sprites can cover it.

**Why is a layer not changed when I draw?** It may be locked or hidden, or something is selected somewhere else. Paint
says which it is. `Ctrl+D` lets go of what is selected.

**Why does it say that something else comes first?** **Adjust and dither**, **Effects…** and **Move…** show what they
would make. Press **Done** to keep it or **Cancel** to leave it, and then draw.

**Why does the picture flicker in VICE?** IFLI and multicolour interlace show two pictures in turn. That is how they
have more colours.
