/** The icons' paths (24×24, drawn with a stroke): JSX-free, so the types can name an icon without React. */
export const ICONS = {
  files: 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z',
  blocks: 'M12 3 3 7.5l9 4.5 9-4.5L12 3zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5',
  tag: 'M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9-8-8zM8 8h.01',
  // a label and its code a column in: format assist, an Assembler source's lines laid out by the rules
  format: 'M3 6h6M9 11h12M9 16h8M3 21h4',
  sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  play: 'M7 4.5v15l12-7.5z', playback: 'M17 4.5v15L5 12z', check: 'M5 12.5l4.5 4.5L19 7', more: 'M5.5 12a.5.5 0 1 0 0 .01M12 12a.5.5 0 1 0 0 .01M18.5 12a.5.5 0 1 0 0 .01M5 12h1M11.5 12h1M18 12h1',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14', import: 'M10 17l5-5-5-5M15 12H3M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4', upload: 'M12 20V9M7 13.5l5-5 5 5M5 4h14',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM20 20l-4.6-4.6',
  // a magnifying glass with a plus: seen larger (the script's C64 screen shown large, SidTracker's piano roll closer); and
  // with a minus: further away
  zoomin: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM20 20l-4.6-4.6M10.5 7.75v5.5M7.75 10.5h5.5',
  zoomout: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM20 20l-4.6-4.6M7.75 10.5h5.5',
  // a loudspeaker with its waves, and one crossed out: the C64's sound heard or not
  speaker: 'M11 5 6.5 9H3v6h3.5L11 19zM15.2 9a4.2 4.2 0 0 1 0 6M17.8 6.2a8.2 8.2 0 0 1 0 11.6',
  'speaker-off': 'M11 5 6.5 9H3v6h3.5L11 19zM15.5 9.5l5 5M20.5 9.5l-5 5',
  // a camera: a picture taken of the C64 screen
  camera: 'M3.5 8.5A1.5 1.5 0 0 1 5 7h2.5L9 4.5h6L16.5 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  // a flag on its pole: a snapshot, a moment of a debugged run that is kept to go back to
  flag: 'M6 21V3.5M6 4.5h11.5l-2.6 3.75 2.6 3.75H6',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z', sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  // the C64's reset button (the C64 screen's head): a ring open at the top with a stroke through the gap
  reset: 'M12 3v8M7 6.3a8 8 0 1 0 10 0',
  // a C64 Ultimate on the network (the title bar): the machine's case with its keyboard, radio waves over it
  ultimate: 'M3 13.5h18l-1.5 6.5h-15zM6.5 16.5h11M8.4 9.6a5.2 5.2 0 0 1 7.2 0M5.6 6.8a9.1 9.1 0 0 1 12.8 0M12 11.2v.01',
  // a cartridge: its case with a label, the edge connector under it (one attached to Mimir's C64, the C64 screen's head)
  cartridge: 'M4.5 4h15v11.5h-15zM8 7.5h8M7.5 15.5V20h9v-4.5M10.5 17.5V20M13.5 17.5V20',
  x: 'M6 6l12 12M18 6 6 18', chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  // an open book: the scripting guide beside a script's code
  guide: 'M12 6.5C10 5 7 4.5 3 5v13.5c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5V20',
  // a question mark in a ring: the user manual (the title bar, its tab)
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.8M12 17.2h.01',
  // a book with code on it: the macro and code libraries (spec 10.8)
  codelib: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M10.5 7.5 8 10l2.5 2.5M13.5 7.5 16 10l-2.5 2.5', code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  warn: 'M12 4 2.5 20h19zM12 10v4.5M12 17.5h.01', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5h.01',
  err: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6', ok: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.5 2.5L16 9.5',
  hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.6.5.8 1.2.8 2.4h6c0-1.2.2-1.9.8-2.4A6 6 0 0 0 12 3z',
  prompt: 'M5 7l5 5-5 5M12 17h7', minus: 'M5 12h14',
  git: 'M6 3v12M21 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM18 9a9 9 0 0 1-9 9', refresh: 'M20 12a8 8 0 1 1-2.34-5.66L20 8.5M20 3.5v5h-5', trash: 'M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13', plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16', panel: 'M4 4h16v16H4zM15 4v16', 'side-hide': 'M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3', 'side-show': 'M4 4h16v16H4zM9 4v16M13 9l3 3-3 3',
  // the editor split in two: beside each other, one under the other
  split: 'M4 4h16v16H4zM12 4v16', 'split-down': 'M4 4h16v16H4zM4 12h16', 'insp-hide': 'M4 4h16v16H4zM15 4v16M8 9l3 3-3 3',
  // a list and an arrow from it: it is taken to the other side of the tab (SidTracker's instruments)
  'to-left': 'M15 4h5v16h-5zM11 12H3M7 8l-4 4 4 4', 'to-right': 'M4 4h5v16H4zM13 12h8M17 8l4 4-4 4',
  pin: 'M9 4h6M10 4v5l-3 4h10l-3-4V4M12 13v7', copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  // the tune before and the next one (a player's)
  prev: 'M19 5.5v13L9 12zM5.5 5.5v13', next: 'M5 5.5v13L15 12zM18.5 5.5v13',
  // an equals sign: this side of Files shown where the other one is
  same: 'M5 9h14M5 15h14',
  left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6', pencil: 'M4 20h4L19.5 8.5l-4-4L4 16z',
  comment: 'M5 4.5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 4v-4H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM8 9h8M8 12h5',
  music: 'M9 18V5.5L20 3.5v12.5M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  text: 'M5 7.5V5h14v2.5M12 5v14M9 19h6',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', overview: 'M3.5 3.5h7v9h-7zM13.5 3.5h7v5h-7zM13.5 11.5h7v9h-7zM3.5 15.5h7v5h-7z', sprite: 'M8 4l2 3h4l2-3M6 7h12v6H6zM9.5 10h.01M14.5 10h.01M6 13l-2 4M18 13l2 4M9 13v4M15 13v4',
  screen: 'M3 5h18v11H3zM8 20h8M12 16v4', rows: 'M4 4h16v5H4zM4 15h16v5H4zM7.5 6.5h5M7.5 17.5h5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', chevron: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  folder: 'M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z',
  disk: 'M4 4h13l3 3v13H4zM8 4v5h8V4M8 20v-6h8v6',
  // a 1541 from the front, its slot across and its LED: the drive's code (the Assembler's Drive code)
  drive: 'M3 7h18v10H3zM6.5 11h11M15 14h2.5',
  tape: 'M3 6h18v12H3zM9.5 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM17.5 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM9.5 11h5M7 18l1.5-3h7L17 18', eject: 'M12 5l7 8H5zM5 18h14',
  bookmark: 'M7 3.5h10v17l-5-3.8-5 3.8z', pack: 'M3.5 4h17v4h-17zM5 8v12h14V8M10 12h4', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.85l-5.25 2.75 1-5.8L3.5 9.7l5.9-.9z',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6zM8.8 12l2.2 2.2 4.2-4.4',
  // a scroll with code on it: the user's scripts (spec 10.3), the Scripts tab and its button in the activity bar
  script: 'M19 17V5a2 2 0 0 0-2-2H4M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3M11.5 7.5 9.5 10l2 2.5M14 7.5l2 2.5-2 2.5',
  // books on a shelf, one leaning: the library of SIDs, sprites and charsets (spec 10.6)
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM15.6 5.3l3.4-.9 3.5 14.5-3.4.9zM3 20.5h12',
  pause: 'M8 5v14M16 5v14',
  // a debugger's steps (the re-assembler's row of buttons, spec 13.2c): into the next instruction (an arrow down to a
  // dot), over a call (an arc over it), out of the routine (an arrow up from it), the loop to its end (round and
  // round), on to the cursor (an arrow to a text cursor); and a freezer cartridge's button (a snowflake); a step
  // back (an arrow left, away from the dot)
  stepback: 'M17 12H5M9 8l-4 4 4 4M20 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  // (over, backwards: the arc the other way; out, backwards: an arrow up and back from the dot)
  stepoverback: 'M20 13a8.5 8.5 0 0 0-15.5-3.5M4 4.5v5h5M12 17.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  stepoutback: 'M15.5 14.5 6 5M6 10.5V5h5.5M18 17.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  stepin: 'M12 3v10M8 9.5l4 4 4-4M12 18.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z', stepout: 'M12 14V4M8 7.5l4-4 4 4M12 18.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  stepover: 'M4 13a8.5 8.5 0 0 1 15.5-3.5M20 4.5v5h-5M12 17.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  loop: 'M17 2.5l3.5 3.5-3.5 3.5M3.5 11.5V9a3 3 0 0 1 3-3h14M7 21.5 3.5 18 7 14.5M20.5 12.5V15a3 3 0 0 1-3 3h-14',
  tocursor: 'M3 12h10M9.5 8l4 4-4 4M19 5v14M17 4h4M17 20h4', freeze: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4l2.5 2 2.5-2M9.5 20l2.5-2 2.5 2',
  // four corners pointing out, and in: full screen, and back out of it (the script editor's Full screen)
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', shrink: 'M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5',
  // a strip of film: frames one after the other (animation data, spec 13.5b)
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4',
  // a padlock: read only (a file the Assembler shows from outside the project's folder)
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  // a speedometer: the whole C64's CPU speed (the screen's head in the debuggers)
  // axes and a wave: the graph of a data block's values (spec 10, Grafer av data)
  graph: 'M4 4v16h16M6.5 14c1.5-4 2.5-6 4-6s2.5 6 4 6 2.5-2 3.5-4',
  // a strip of equal cells: a fill, one value repeated (Insert block's Fill)
  fill: 'M3 8.5h18v7H3zM7.5 8.5v7M12 8.5v7M16.5 8.5v7',
  // a painter's palette: a colour table (the library's)
  palette: 'M12 3a9 9 0 0 0 0 18c1.4 0 2-1 1.6-2.2-.5-1.4.3-2.8 1.9-2.8H18a3 3 0 0 0 3-3c0-5-4-10-9-10zM7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01',
  gauge: 'M5 18a8 8 0 1 1 14 0M12 14l3.5-4M12 14h.01M7.6 9.6l1 1M12 7.5V9',
  // a full square: what plays is stopped (SidTracker's bar)
  stop: 'M7 7h10v10H7z',
  // SidTracker's metronome: its case, and the arm to one side
  metronome: 'M12.5 3.5H9.3L5 20.5h14l-2.2-8.7M6.6 15.5h10.8M11 15.5 18.5 5',
  // the line that plays, as it stands on the bars, and where it goes: the view goes along with the song (SidTracker)
  follow: 'M6.5 8v12M3.5 4h6l-3 4zM12 13h8.5M17 9.5l3.5 3.5-3.5 3.5',
  // SidTracker's piano roll (spec 10.10): some keys of a piano, and its tools: a brush, a frame drawn round notes, scissors,
  // an eraser, a magnet (the notes put on the beat), a pitch that slides and swings (the effects), a wheel or a knob
  // that was turned (a pattern's movements), two ends drawn apart (the whole scene seen); an eye open and shut (another
  // voice's notes seen or not)
  piano: 'M3.5 4.5h17v15h-17zM9 12.5v7M15 12.5v7M7.5 4.5v8h3v-8M13.5 4.5v8h3v-8',
  brush: 'M20 4 10.5 13.5M20 4l-6 11-3.5-1.5L9 10zM10 14a3.2 3.2 0 0 0-3.4 3.2c0 1.6-1 2.3-2.6 2.3 1.2 1 5 1.4 6.8-.6A3 3 0 0 0 11 15z',
  // a pipette: a colour of a picture picked (Convert picture's see-through colour)
  pipette: 'M4 20l1-4 8.5-8.5 3 3L8 19zM11.8 5.8l6.4 6.4M14.6 8.6l3-3a2.1 2.1 0 0 1 3 3l-3 3',
  select: 'M4 8V4h4M11 4h2M16 4h4v4M20 11v2M20 16v4h-4M13 20h-2M8 20H4v-4M4 13v-2',
  // Paint's tools (spec 10.12): a can that sprays, a ball with its shade, a bucket that is poured, a field that goes from full
  // to empty, a line, a bent one, a rectangle, an ellipse, a star, a cell of the C64 with a colour in it, a stamp, a finger
  // that pulls, a lasso, a wand, a cross of arrows, a hand; and its switches: a mirror, two sheets of film, two arrows that
  // change places, a pile of sheets that is turned
  'pnt-spray': 'M8 9.5h6a2 2 0 0 1 2 2V20H6v-8.5a2 2 0 0 1 2-2zM9 9.5V6.5h4v3M16.5 6h.01M19.5 4h.01M19.5 7h.01M19.5 10h.01M6 14h10',
  'pnt-shade': 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM18.5 8a8.5 8.5 0 0 1-11 11.2M15 19.9v-1.4M17.5 18.4v-3.2M20 15.2v-4.6M12.5 20.4v-.9',
  'pnt-fill': 'M10 4 3.5 10.5a1.6 1.6 0 0 0 0 2.3l5.7 5.7a1.6 1.6 0 0 0 2.3 0L18 12zM10 4 7.5 1.8M4 12h14M20 14.5s2 2.6 2 4a2 2 0 1 1-4 0c0-1.4 2-4 2-4z',
  'pnt-gradient': 'M4 5h16v14H4zM8 5v14M7 5v14M6 5v14M5 5v14M11.5 8v.01M11.5 12v.01M11.5 16v.01M14.5 10v.01M14.5 14v.01M17.5 12v.01M11.5 10v.01M11.5 14v.01',
  'pnt-line': 'M5 19 19 5M5 19h.01M19 5h.01', 'pnt-curve': 'M4 19C5 8 13 20 20 5M4 19h.01M20 5h.01',
  'pnt-rect': 'M4 6h16v12H4z', 'pnt-ellipse': 'M12 18.5c5 0 8.5-2.9 8.5-6.5S17 5.5 12 5.5 3.5 8.4 3.5 12s3.5 6.5 8.5 6.5z',
  'pnt-shape': 'M12 3.5l2.6 5.5 6 .7-4.5 4.1 1.2 6L12 16.9l-5.3 2.9 1.2-6L3.4 9.7l6-.7z',
  'pnt-cell': 'M4 4h16v16H4zM12 4v16M4 12h16M6.5 15h3M6.5 17.5h3M6.5 14v3.5M8 14v3.5M9.5 14v3.5',
  'pnt-stamp': 'M9 13c.6-2.3-1.5-3.6-1.5-6a4.5 4.5 0 1 1 9 0c0 2.4-2.1 3.7-1.5 6M5 13h14v4H5zM6 20.5h12',
  'pnt-smear': 'M3.5 16c3-1 4-5 7-5.5M3.5 19.5c5-.5 5.5-5 9-6M10.5 10.5 15 5a1.9 1.9 0 0 1 3 2.3l-1.2 1.9 2.4 1.6a3 3 0 0 1 .9 3.9L19 17.5a4 4 0 0 1-5.4 1.6l-1.1-.6M16.8 9.2 14.5 13',
  'pnt-lasso': 'M12 14.5c4.7 0 8.5-2.2 8.5-5S16.7 4.5 12 4.5 3.5 6.7 3.5 9.5c0 2 1.9 3.700 4.700 4.500M8.200 14a1.900 1.900 0 1 1-2.700 2.200M8 17.600c.400 1.300-.300 2.700-2 3.400',
  'pnt-wand': 'M4 20 14.500 9.500M13 8l3 3M18 3v3M16.500 4.500h3M20.500 8.500v2.500M19.200 9.800h2.600M11.500 3.500v2M10.500 4.500h2',
  'pnt-move': 'M12 3v18M3 12h18M9.500 5.500 12 3l2.500 2.500M9.500 18.500 12 21l2.500-2.500M5.500 9.500 3 12l2.500 2.500M18.500 9.500 21 12l-2.500 2.500',
  'pnt-hand': 'M8 12.500V6a1.500 1.500 0 0 1 3 0v5M11 11V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v6.500M17 9.500a1.500 1.500 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.500a6 6 0 0 1-4.700-2.300L4.300 14.500A1.600 1.600 0 0 1 6.700 12.400L8 13.700',
  'pnt-mirror': 'M12 3v3M12 8.500v3M12 14v3M12 19.500V21M9 7.500 4 17h5zM15 7.500 20 17h-5z',
  'pnt-onion': 'M8 8h12v12H8zM5 17V5h12M2.500 14V2.500H14',
  'pnt-swap': 'M7 8h12M16 5l3 3-3 3M17 16H5M8 13l-3 3 3 3',
  'pnt-tile': 'M4 4h16v16H4zM4 9l5-5M4 20 20 4M15 20l5-5',
  'pnt-tv': 'M4 8h16v11H4zM8.500 3.500 12 8l3.500-4.500M7 11h7M7 13.500h7M7 16h7M17 11.500v.01M17 14.500v.01',
  'pnt-turns': 'M12 12 12 4M12 12l6.900 4M12 12l-6.900 4M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z',
  scissors: 'M8.5 8.5 20 17M8.5 15.5 20 7M9 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  eraser: 'M8 19.5 3.5 15a1.5 1.5 0 0 1 0-2.1L12.4 4a1.5 1.5 0 0 1 2.1 0l5.5 5.5a1.5 1.5 0 0 1 0 2.1L12 19.5zM8.5 8l7.5 7.5M8 19.5h12',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4',
  effects: 'M3 19c5 0 4-11 9-11M12 8c1-3 2.2-3 3 0s2 3 3 0 2-3 3 0M15 19h6M18 16v6',
  moves: 'M3 18c4.5 0 3.5-11.5 8-11.5S15 14.5 21 12.5',
  wide: 'M4 5v14M20 5v14M7 12h10M9.5 9 6.8 12l2.7 3M14.5 9l2.7 3-2.7 3',
  eye: 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12zM12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z',
  'eye-off': 'M4.5 14.8C3.2 13.4 2.5 12 2.5 12S6 5.8 12 5.8c1.2 0 2.3.2 3.3.6M18.6 8.5c1.9 1.6 2.9 3.5 2.9 3.5S18 18.2 12 18.2c-1.3 0-2.4-.3-3.5-.7M4.5 19.5l15-15',
} as const;

export type IconName = keyof typeof ICONS;
