# Spelunker Silver

**Website: https://galagabits.github.io/Spelunker-Silver/**

While the James Webb Space Telescope (JWST) observes, it follows a guide star and takes about
16 small pictures of it every second. This website shows how that star moved, changed shape and
changed brightness, and marks the moments when it shook more than normal.

It has a sample of 20 programs. Anyone can use it, and there is nothing to install.

## How it works

The website is only files. GitHub Pages sends them to your browser, and your browser does
everything else.

| File | What it does |
|---|---|
| `index.html` | What is on the page |
| `style.css` | How it looks |
| `app.js` | Connects the menus and buttons to the plot. **Start reading here.** |
| `data.js` | Downloads a visit and unpacks its numbers |
| `jitter.js` | Measures jitter and finds the alarms |
| `plot.js` | Draws the plot, with [Plotly](https://plotly.com/javascript) |
| `data/` | The measurements: two files for each visit |
| `.nojekyll` | Empty. Tells GitHub Pages to publish the files as they are. |

## Words

| Word | Meaning |
|---|---|
| Program | An approved JWST project, with a number |
| Observation, visit | The parts of a program |
| File | The parts of a visit. A new file starts when the telescope starts guiding again, or when a file is full |
| Frame | One picture of the guide star, 8 by 8 pixels |
| Amplitude | How bright the star is |
| X and Y centroid | Where the star is, in pixels |
| Larger and smaller width | How wide the star is along its long side and its short side |
| Theta | The angle of the long side, from −90° to 90° (in radians). It means little if the star is nearly round. |
| Background | The brightness around the star |
| Jitter | How much the position scatters within about one second |
| σ (sigma) | How much something usually varies |

Amplitude, position, width, angle and background come from fitting a 2D Gaussian, a smooth
round hill, to the star in every frame. Bad pixels were left out.

## Good to know

- **Nothing is averaged.** When zoomed out, the plot draws the lowest and highest frame of each
  small group, so spikes never disappear. Zoom in, and every frame is drawn.
- **An alarm is a peak in the jitter** that is far above normal for that file. The slider sets how
  far. Peaks within 5 seconds of a higher one don't count, so one short shake gives one alarm, and
  a long one gives several. Around 3σ, many alarms are only noise.
- **An alarm doesn't say why.** The telescope may have moved, or the star may have been lost, which
  makes the fit jump around.
- **The vertical axes show the middle 99%** of the values, so that one bad fit can't flatten the plot.
  The very highest and lowest values can be outside the picture.
- **Numbers are rounded** to save space. The rounding is far smaller than the noise.

## Change something

Open a file on GitHub, press the pencil, make your change and press **Commit changes**. The website
updates by itself after a minute or so. Some easy things to try:

- the colors of the lines: `COLORS` in `plot.js`
- what is ticked when the page opens: `TICKED_AT_START` in `app.js`
- how long the jitter window is: `FRAMES_BEFORE` and `FRAMES_AFTER` in `jitter.js`

## Data

From the JWST Fine Guidance Sensor, downloaded from the
[MAST archive](https://mast.stsci.edu) at the Space Telescope Science Institute.
