// plot.js: draws the plots, using Plotly (https://plotly.com/javascript).
//
// Plotly needs two things:
//   traces   a list of what to draw: lines and marks, with their x and y values
//   layout   everything around it: axes, texts, colors and sizes
//
// From top to bottom, there are rows with events, then the plots, then the time axis. Three
// things lie on top of Plotly's drawing, because that is much faster than drawing again:
// the line at the chosen frame, the values of that frame, and the plus and minus buttons.
//
// Times are Modified Julian Dates (MJD): the number of days since November 17, 1858.

import { SERIES } from "./data.js";

// The color of each series.
const COLORS = {
  amplitude: "#257de0",
  x_centroid: "#f47230",
  y_centroid: "#00a888",
  larger_width: "#d28e05",
  smaller_width: "#e24d8b",
  theta: "#0a9c20",
  background: "#7a63e8",
  jitter: "#8a8f98",
};
const ALARM_COLOR = "#ff8c00";
const FILE_COLOR = "#999999";

// Sizes in pixels.
const PANEL_HEIGHT = 62;   // the least height of a plot
const ROW_HEIGHT = 17;     // a row with events
const NAME_HEIGHT = 34;    // a name with its value, in the combined plot
const LEAST_HEIGHT = 420;  // of everything together
const TOP = 30;            // room for Plotly's buttons
const BOTTOM = 50;         // room for the time axis
const RIGHT = 12;
const LEFT = 185;          // room for the names and the numbers
const LEFT_ON_PHONE = 145;

// The combined plot goes from -10σ to 10σ. Any more, and one bad fit would flatten all lines.
const MOST_SIGMAS = 10;

// How much one click on a plus or minus button zooms.
const ZOOM_STEP = 1.5;

// A screen is only a few thousand pixels wide, so drawing a million points would be slow
// and look the same. See thinOut().
const GROUPS = 3000;

// Settings for Plotly itself.
export const SETTINGS = {
  displaylogo: false,
  doubleClick: false,     // app.js does this itself, see showWhole()
  doubleClickDelay: 500,  // the most time between two clicks, in milliseconds
  // sendChartToCloud would send the plot to Plotly's website. Plotly's own plus and minus
  // (zoomIn2d and zoomOut2d) also change the heights, so app.js adds our own.
  modeBarButtonsToRemove: [
    "resetScale2d", "autoScale2d", "select2d", "lasso2d", "sendChartToCloud", "zoomIn2d", "zoomOut2d",
  ],
  toImageButtonOptions: { filename: "spelunker-silver" },  // the camera button
};

// Things to remember between two drawings.
let shown = null;         // what is drawn now: the options that drawPlot() got
const heights = new Map();  // the vertical zooms of the visitor: name of the plot -> [low, high]


// Finds a tag on the page by its id.
function find(id) {
  return document.getElementById(id);
}


// The name of a series without its unit: "Amplitude (counts)" becomes "Amplitude".
function shortName(name) {
  // split(" (") cuts the text in two, and [0] takes the first piece.
  return SERIES[name].split(" (")[0];
}


// ---------- What to draw ----------

// Finds the typical values of a series. The answer is kept, because sorting takes time.
//
//   returns  an object with
//     height   the lowest and highest value to show: the middle 99%, so that one bad fit
//              can't flatten the plot, and a little extra space
//     digits   how many digits to write
//     middle   the median
//     spread   how much the values usually vary. For ordinary noise, this is σ.
function summarize(visit, name) {
  // visit.summaries is our notebook. "??=" makes it the first time, if it isn't there yet.
  visit.summaries ??= {};
  if (visit.summaries[name]) return visit.summaries[name];

  // Number.isFinite() is false for missing values.
  const sorted = visit[name].filter(Number.isFinite).sort();
  if (sorted.length === 0) return { height: [0, 1], digits: 6, middle: 0, spread: 1 };

  // The value below which a certain part of the data lies: 0.5 gives the median.
  const quantile = (part) => sorted[Math.floor(part * (sorted.length - 1))];
  const low = quantile(0.005);
  const high = quantile(0.995);

  // "|| 1" uses 1 if the answer is 0.
  const space = 0.1 * (high - low) || 1;
  const height = [low - space, high + space];

  // Large numbers need more digits, or small changes would be invisible. Math.log10() tells
  // how many zeros a number has: 1000 gives 3.
  const largest = Math.max(Math.abs(sorted[0]), Math.abs(sorted[sorted.length - 1]));
  const digits = Math.ceil(Math.log10(largest / (height[1] - height[0]))) + 3;

  visit.summaries[name] = {
    height,
    digits: Math.max(6, digits),
    middle: quantile(0.5),
    // The middle half of the data. Dividing by 1.349 makes it a standard deviation (σ).
    spread: (quantile(0.75) - quantile(0.25)) / 1.349 || 1,
  };
  return visit.summaries[name];
}


// Chooses which frames of one file to draw. This is NOT averaging: it splits the frames
// into groups and picks the lowest and the highest real frame of each group. So a spike
// never disappears. Once you zoom in far enough, every frame is drawn.
//
//   values      the series
//   first, end  the frames to choose from
//   groupSize   how many frames there are in a group
//   returns     a list of frame numbers
function thinOut(values, first, end, groupSize) {
  const chosen = [];

  for (let start = first; start < end; start += groupSize) {
    let lowest = start;
    let highest = start;

    for (let i = start; i < Math.min(start + groupSize, end); i++) {
      // The second test replaces a missing value as soon as there is a real one.
      // "||" means "or".
      if (values[i] < values[lowest] || Number.isNaN(values[lowest])) lowest = i;
      if (values[i] > values[highest] || Number.isNaN(values[highest])) highest = i;
    }

    // Keep the two in the order of time.
    chosen.push(Math.min(lowest, highest));
    if (lowest !== highest) chosen.push(Math.max(lowest, highest));
  }
  return chosen;
}


// Makes the line for one series.
//
//   zoom      the visible [start, end]
//   axis      which y axis to draw on: "y2" for the first plot, "y3" for the second...
//   combined  true if all series share one plot, so their values must be in σ
//   returns   a trace for Plotly
function makeLine(visit, name, zoom, axis, combined) {
  const values = visit[name];
  const { middle, spread, digits } = summarize(visit, name);

  // Also draw a little outside the visible part, so there is something to see while moving.
  const extra = (zoom[1] - zoom[0]) / 2;

  // For each file, find the first frame and the end of the part that we need.
  const parts = visit.files.map((file) => {
    let { first, end } = file;
    while (first < end && visit.time[first] < zoom[0] - extra) first++;
    while (end > first && visit.time[end - 1] > zoom[1] + extra) end--;
    return { first, end };
  });

  // Math.ceil() rounds up, so a group always has at least 1 frame.
  const total = parts.reduce((sum, part) => sum + part.end - part.first, 0);
  const groupSize = Math.max(1, Math.ceil(total / GROUPS));

  const x = [];
  const y = [];
  for (const { first, end } of parts) {
    for (const i of thinOut(values, first, end, groupSize)) {
      x.push(visit.time[i]);
      y.push(combined ? (values[i] - middle) / spread : values[i]);
    }
    // An empty point (null) ends the line here, so it doesn't bridge the gap to the next file.
    x.push(null);
    y.push(null);
  }

  return {
    x, y,
    yaxis: axis,
    name: shortName(name),
    mode: "lines",
    line: { color: COLORS[name], width: 1 },
    // What to show under the mouse: the value (%{y}), with this many digits.
    hovertemplate: combined
      ? `${shortName(name)}: %{y:.2f}<extra></extra>`
      : `%{y:.${digits}~g}<extra></extra>`,
  };
}


// Makes one row with events, as small upright marks.
//
//   frames   the frame number of each event
//   height   where the row is. The bottom row is at 0.5, the one above it at 1.5...
function makeRow(visit, { name, color, frames }, height) {
  return {
    x: frames.map((i) => visit.time[i]),
    y: frames.map(() => height),
    yaxis: "y",
    name,
    mode: "markers",
    marker: { symbol: "line-ns", size: ROW_HEIGHT - 6, line: { color, width: 2 } },
    hoverinfo: "x+name",
  };
}


// Makes the orange lines behind the plots, one for each alarm.
//
// All lines together are one shape, because hundreds of shapes would be slow. A path is a
// drawing in letters: M moves the pen to a place, and V draws a vertical line from there.
//
//   top   where the plots end and the event rows start. 0 is the bottom and 1 the top.
function makeAlarmLines(visit, alarms, top) {
  return {
    type: "path",
    path: alarms.map((i) => `M${visit.time[i]},0V${top}`).join(""),
    yref: "paper",   // measure the height on the whole drawing, not on one plot
    layer: "below",  // behind the data
    opacity: 0.35,
    line: { color: ALARM_COLOR, width: 1 },
  };
}


// ---------- Drawing ----------

// Which plots there are: a list of { name, usual }, from top to bottom. "usual" is the height
// scale that a plot has until the visitor changes it.
function listPanels({ visit, names, combined }) {
  if (names.length === 0) return [];
  if (combined) return [{ name: "combined", usual: [-MOST_SIGMAS, MOST_SIGMAS] }];
  return names.map((name) => ({ name, usual: summarize(visit, name).height }));
}


// Draws everything. app.js calls this again after every change.
//
//   options   an object with
//     visit       from loadVisit() in data.js
//     names       the series to show
//     alarms      from findAlarms() in jitter.js, or null to leave them out
//     combined    true: all series in one plot. false: a plot for each
//     zoom        the visible [start, end]
export function drawPlot(options) {
  const { visit, names, alarms, combined, zoom } = options;

  // A new visit starts with the usual heights.
  if (shown === null || shown.visit !== visit) heights.clear();
  shown = options;

  // Read the page's colors from style.css, so that the plot matches it.
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(name).trim();

  // The event rows, from top to bottom.
  const rows = [
    { name: "File starts", color: FILE_COLOR, frames: visit.files.map((file) => file.first) },
  ];
  if (alarms) rows.push({ name: "Jitter alarms", color: ALARM_COLOR, frames: alarms });

  // The plots fill the window. If there are too many for that, the page scrolls.
  const panels = listPanels(options);
  const rowsHeight = rows.length * ROW_HEIGHT + 6;
  const least = combined ? names.length * NAME_HEIGHT : names.length * PANEL_HEIGHT;
  const width = find("plots").clientWidth;
  const onPhone = width < 600;
  // On a phone, leave some of the screen for the controls, which are below the plots there.
  const screen = document.documentElement.clientHeight * (onPhone ? 0.75 : 1);
  const height = Math.max(screen, LEAST_HEIGHT, TOP + rowsHeight + least + BOTTOM);
  const inside = height - TOP - BOTTOM;  // the height without the margins
  const panelHeight = (inside - rowsHeight) / Math.max(1, panels.length);
  const left = onPhone ? LEFT_ON_PHONE : LEFT;

  // Plotly measures from the bottom: 0 is the bottom and 1 is the top. This turns a distance
  // from the top, in pixels, into such a number.
  const fromTop = (pixels) => 1 - pixels / inside;

  // Row 0 is the top one, so it gets the largest height.
  const rowHeights = rows.map((_, number) => rows.length - number - 0.5);
  const traces = rows.map((row, number) => makeRow(visit, row, rowHeights[number]));

  const layout = {
    width,
    height,
    margin: { l: left, r: RIGHT, t: TOP, b: BOTTOM },  // left, right, top, bottom
    paper_bgcolor: color("--background"),
    plot_bgcolor: color("--background"),
    font: { family: "system-ui, sans-serif", size: 12, color: color("--text") },
    showlegend: false,
    separators: ".",      // a point for decimals, and no commas in large numbers
    hovermode: "x",       // show the values at the time of the mouse
    hoverdistance: -1,    // also if the mouse is far from a line
    dragmode: "zoom",
    uirevision: "tools",  // while this stays the same, Plotly keeps the chosen tool, such as Pan
    shapes: alarms?.length > 0 ? [makeAlarmLines(visit, alarms, fromTop(rowsHeight))] : [],
    annotations: [],      // the names of the lines, see below
    xaxis: {
      range: [...zoom],   // "[...x]" makes a copy, because Plotly changes the list
      // A different uirevision every time makes Plotly use our range, and not its own.
      uirevision: Math.random(),
      title: { text: "Time (MJD)" },
      anchor: "free",     // put the time axis at the very bottom, not on a plot
      position: 0,
      showgrid: false,
      zeroline: false,
      linecolor: color("--line"),
      exponentformat: "none",
      nticks: onPhone ? 3 : 8,
      hoverformat: ".7f",  // 7 digits after the point: about a hundredth of a second
    },
    // The axis of the event rows
    yaxis: {
      domain: [fromTop(rowsHeight), 1],
      range: [0, rows.length],
      fixedrange: true,  // can't be zoomed
      tickvals: rowHeights,
      ticktext: rows.map((row) => row.name),
      showgrid: false,
      zeroline: false,
    },
  };

  // forEach() does something for every plot. "number" counts them: 0, 1, 2...
  find("buttons").replaceChildren();  // remove the old buttons
  panels.forEach((panel, number) => {
    const top = rowsHeight + number * panelHeight;

    // Plotly calls the axes y, y2, y3... y is for the event rows, so the plots start at y2.
    layout[`yaxis${number + 2}`] = {
      domain: [fromTop(top + panelHeight - 6), fromTop(top)],  // 6 pixels between the plots
      // "a ?? b" means: a, or b if there is no a.
      range: [...(heights.get(panel.name) ?? panel.usual)],
      uirevision: Math.random(),
      gridcolor: color("--line"),
      zeroline: false,
      nticks: combined ? 10 : 4,
      ticksuffix: combined ? "σ" : "",
      exponentformat: "none",
    };
    find("buttons").append(makeButtons(number, TOP + top));
  });

  find("values").replaceChildren();
  names.forEach((name, number) => {
    traces.push(makeLine(visit, name, zoom, combined ? "y2" : `y${number + 2}`, combined));

    // The name goes to the left of its plot. In the combined plot, they go below each other.
    const top = rowsHeight + number * (combined ? NAME_HEIGHT : panelHeight);
    layout.annotations.push({
      text: `<b>${shortName(name)}</b>`,
      font: { color: COLORS[name] },
      xref: "paper", yref: "paper", x: 0, y: fromTop(top),
      xanchor: "left", yanchor: "top", xshift: 8 - left,
      borderpad: 0, showarrow: false,
    });

    // Its value in the chosen frame goes below the name. moveMarker() fills it in.
    const value = document.createElement("div");
    value.style.color = COLORS[name];
    value.style.top = `${TOP + top + 17}px`;
    find("values").append(value);
  });

  find("marker").style.top = `${TOP + rowsHeight}px`;
  find("marker").style.height = `${inside - rowsHeight}px`;

  // react() draws the plot, or changes only what is different if there already is one.
  // Without "return", app.js could not wait until it is finished.
  return Plotly.react(find("plot"), traces, layout, SETTINGS);
}


// ---------- The chosen frame ----------

// Shows the line at the chosen frame, and the value of every series in that frame.
export function moveMarker(frame) {
  if (shown === null) return;

  shown.names.forEach((name, number) => {
    const value = shown.visit[name][frame];
    const { digits } = summarize(shown.visit, name);
    // toPrecision() rounds to a number of digits, and Number() takes off the zeros at the end.
    find("values").children[number].textContent =
      Number.isNaN(value) ? "–" : Number(value.toPrecision(digits));
  });

  // _fullLayout is where Plotly keeps how it drew everything. l2p() turns a time into a
  // distance in pixels from the left side of the plot, which is at _offset.
  const axis = find("plot")._fullLayout.xaxis;
  const x = axis.l2p(shown.visit.time[frame]);
  find("marker").style.left = `${axis._offset + x}px`;
  find("marker").hidden = x < 0 || x > axis._length;  // outside the visible part
}


// The time at a place on the screen.
//
//   event     what the browser tells about a click
//   returns   the time (MJD)
export function timeAt(event) {
  const axis = find("plot")._fullLayout.xaxis;
  // p2l() is the opposite of l2p(): it turns pixels into a time.
  return axis.p2l(event.clientX - find("plot").getBoundingClientRect().left - axis._offset);
}


// ---------- Zoom buttons ----------

// Shows a shorter or longer time. The middle stays where it is, and so do the height scales.
//
//   size   how much longer the time gets. Less than 1 zooms in.
export function zoomTime(size) {
  const [start, end] = find("plot")._fullLayout.xaxis.range;
  const middle = (start + end) / 2;
  const half = (end - start) / 2 * size;

  // relayout() changes only the settings that we name. Then Plotly calls handleZoom() in app.js.
  Plotly.relayout(find("plot"), {
    "xaxis.range[0]": middle - half,
    "xaxis.range[1]": middle + half,
  });
}


// Makes the plus and minus buttons of one plot.
//
//   number   which plot: 0 is the top one
//   top      where the plot starts, in pixels
function makeButtons(number, top) {
  const group = document.createElement("div");
  group.style.top = `${top + 3}px`;

  for (const [text, title, size] of [["+", "Zoom in on this plot", 1 / ZOOM_STEP], ["−", "Zoom out", ZOOM_STEP]]) {
    const button = document.createElement("button");
    button.textContent = text;
    button.title = title;
    button.addEventListener("click", () => zoomHeight(number, size));
    group.append(button);
  }
  return group;
}


// Makes the height scale of one plot larger or smaller. The middle of the visible data stays
// where it is on the screen, so that the line can't disappear.
//
//   size   how much larger the scale gets. Less than 1 zooms in.
function zoomHeight(number, size) {
  const { visit, names, combined, zoom } = shown;
  const axis = `yaxis${number + 2}`;
  const [low, high] = find("plot")._fullLayout[axis].range;

  let middle = 0;  // in the combined plot, every line has its median at 0
  if (!combined) {
    // Take the visible values, put them in order, and choose the one in the middle.
    const visible = visit[names[number]].filter(
      (value, i) => Number.isFinite(value) && visit.time[i] >= zoom[0] && visit.time[i] <= zoom[1]
    ).sort();
    middle = visible[Math.floor(visible.length / 2)] ?? (low + high) / 2;
  }

  Plotly.relayout(find("plot"), {
    [`${axis}.range`]: [middle + (low - middle) * size, middle + (high - middle) * size],
  });
}


// Remembers the height scales after the visitor changed one. app.js calls this.
export function rememberHeights() {
  listPanels(shown).forEach(({ name }, number) => {
    heights.set(name, [...find("plot")._fullLayout[`yaxis${number + 2}`].range]);
  });
}


// Forgets them, so that the next drawing uses the usual heights again.
export function forgetHeights() {
  heights.clear();
}


// Shows the buttons of the plot that the mouse is over, and hides the others.
export function showButtons(event) {
  const layout = find("plot")._fullLayout;
  const y = event.clientY - find("plot").getBoundingClientRect().top;

  [...find("buttons").children].forEach((group, number) => {
    const axis = layout[`yaxis${number + 2}`];
    // toggle() adds the class "show" if the test is true, and takes it off if it is false.
    group.classList.toggle("show", y >= axis._offset && y <= axis._offset + axis._length);
  });
}


// Hides all of them, when the mouse leaves the plots.
export function hideButtons() {
  for (const group of find("buttons").children) group.classList.remove("show");
}
