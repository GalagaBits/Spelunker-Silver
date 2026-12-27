# Spelunker Silver

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/logo_dark.png">
  <img src="images/logo.png" alt="Spelunker Silver">
</picture>

---

**Website: https://galagabits.github.io/Spelunker-Silver/**

While the James Webb Space Telescope (JWST) observes, it follows a guide star and takes about
16 small pictures of it every second. This website shows how that star moved, changed shape and
changed brightness, and marks the moments when it shook more than normal.

It has a sample of 20 programs. Anyone can use it, and there is nothing to install.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/screenshot_dark.png">
  <img src="images/screenshot.png" alt="The website, zoomed in on a moment when the star shook">
</picture>

*Program 1536, observation 21: the guide star shakes for about 20 seconds.*

## How to use it

| To do this | Do this |
|---|---|
| Choose what to look at | Choose a program, observation and visit on the right |
| Choose what to plot | Tick it under **Show** |
| Zoom in | Drag over a plot |
| Zoom in or out in time only | Click **+** or **−** in the toolbar at the top right |
| Move in time | Choose **Pan** in the toolbar at the top right, then drag |
| See the whole visit again | Double-click, press Home, or click the house in the toolbar |
| Change the height of one plot | Move the mouse over it and click **+** or **−** |
| Choose a frame | Click a plot. The values of that frame are below the names on the left. |
| Go one frame back or on | Press the left or right arrow key |
| Put all lines in one plot | Choose **Combined**. Each line then shows how far it is from its median, in σ. |
| Change how strong the jitter must be for an alarm | Move the **Jitter threshold** |
| Save a picture | Click the camera in the toolbar |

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
| `plot.js` | Draws the plots, with [Plotly](https://plotly.com/javascript) |
| `images/` | The logo, the icon and the screenshots, for light and dark mode |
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
| MJD | Modified Julian Date: the number of days since November 17, 1858, in UTC. The page also shows the normal date of the chosen frame. |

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
- **A very large spike can go off the top or bottom of a plot.** The height fits the middle 99% of
  the values, so that one bad fit can't flatten the rest. Click **−** to see it all.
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
