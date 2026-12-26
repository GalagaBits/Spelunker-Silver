// plot.js: draws the plot, using Plotly (https://plotly.com/javascript).
//
// Plotly needs two things:
//   traces   a list of what to draw: lines and markers, with their x and y values
//   layout   everything around it: axes, titles, colors and sizes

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

// Heights in pixels.
const PANEL_HEIGHT = 170;
const ONE_AXIS_HEIGHT = 420;
const ALARM_ROW_HEIGHT = 30;  // the row at the top, with the warning signs
const TOP_MARGIN = 30;
const BOTTOM_MARGIN = 60;

// Settings for Plotly itself.
export const SETTINGS = {
  displaylogo: false,
  doubleClick: false,   // app.js zooms out itself, because Plotly would go back to the first visit
  modeBarButtonsToRemove: ["resetScale2d", "autoScale2d", "select2d", "lasso2d"],
};

// A screen is only a few thousand pixels wide, so drawing a million points would be slow
// and look the same. See thinOut().
const GROUPS = 4000;


// Writes a time the way Plotly needs it, for example "2022-08-11T19:58:53.300Z".
// Given only a number, Plotly would show the visitor's own time zone instead of UTC.
function toPlotTime(milliseconds) {
  return new Date(milliseconds).toISOString();
}


// Finds the typical values of a series. The answer is kept, because sorting takes time.
//
//   returns  { low, high, middle, spread }: the range of the middle 99% of the values,
//            the median, and the spread, which equals a standard deviation for ordinary noise
function summarize(visit, name) {
  // visit.summaries is our notebook. "??=" makes it the first time, if it isn't there yet.
  visit.summaries ??= {};
  if (visit.summaries[name]) return visit.summaries[name];

  const sorted = visit[name].filter((value) => !Number.isNaN(value)).sort();

  // The value below which a certain part of the data lies: 0.5 gives the median.
  const quantile = (part) => sorted[Math.floor(part * (sorted.length - 1))];

  visit.summaries[name] = {
    low: quantile(0.005),
    high: quantile(0.995),
    middle: quantile(0.5),
    // The middle half of the data. Dividing by 1.349 makes it a standard deviation.
    // "|| 1" uses 1 if the answer is 0, because we divide by it later.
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
//   zoom      the visible [start, end] in milliseconds
//   axis      which y axis to draw on: "y2" for the first panel, "y3" for the second...
//   oneAxis   true if all series share an axis, so their values must be standardized
//   returns   a trace for Plotly
function makeLine(visit, name, zoom, axis, oneAxis) {
  const values = visit[name];
  const { middle, spread } = summarize(visit, name);

  // Also draw a little outside the visible part, so there is something to see when panning.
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
      x.push(toPlotTime(visit.time[i]));
      y.push(oneAxis ? (values[i] - middle) / spread : values[i]);
    }
    // An empty point (null) ends the line here, so it doesn't bridge the gap to the next file.
    x.push(null);
    y.push(null);
  }

  return {
    x, y,
    yaxis: axis,
    // split(" (")[0] cuts "Amplitude (counts)" in two and takes the first piece.
    name: SERIES[name].split(" (")[0],
    mode: "lines",
    line: { color: COLORS[name], width: 1.25 },
    // What to show under the mouse: the value (%{y}) with 4 digits.
    hovertemplate: "%{y:.4g}",
  };
}


// Makes the warning signs in the top row.
function makeAlarmSigns(visit, alarms) {
  return {
    x: alarms.map((i) => toPlotTime(visit.time[i])),
    y: alarms.map(() => 0.5),  // halfway up the row, which goes from 0 to 1
    // toFixed(1) writes a number with 1 digit after the point.
    text: alarms.map((i) => `${visit.sigmas[i].toFixed(1)}σ above normal`),
    yaxis: "y",
    name: "Jitter alarm",
    mode: "markers",
    marker: { symbol: "triangle-up", size: 13, color: ALARM_COLOR },
    hovertemplate: "%{text}",
    showlegend: false,
  };
}


// Makes an orange line for each alarm, from the top to the bottom of the plot.
function makeAlarmLines(visit, alarms) {
  return alarms.map((i) => ({
    type: "line",
    x0: toPlotTime(visit.time[i]),
    x1: toPlotTime(visit.time[i]),
    // "paper" means: measured on the whole plot, where 0 is the bottom and 1 the top.
    yref: "paper",
    y0: 0,
    y1: 1,
    layer: "below",  // behind the data
    opacity: 0.5,
    line: { color: ALARM_COLOR, width: 1 },
  }));
}


// Makes the plot as wide as its place on the page. app.js calls this when that changes.
export function fitWidth(element) {
  // relayout() changes only the settings that we name. The zoom stays the same.
  Plotly.relayout(element, { width: element.clientWidth });
}


// Draws everything. app.js calls this again after every change.
//
//   element    the <div> on the page to draw in
//   visit      from loadVisit() in data.js
//   zoomName   while this text stays the same, Plotly keeps the visitor's zoom
//   names      the series to show
//   alarms     from findAlarms() in jitter.js
//   oneAxis    true: all series on one axis. false: a panel for each
//   zoom       the visible [start, end] in milliseconds, or null for the whole visit
export function drawPlot(element, { visit, zoomName, names, alarms, oneAxis, zoom }) {
  // Read the page's colors from style.css, so that the plot matches it.
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(name).trim();

  const wholeVisit = [visit.time[0], visit.time[visit.frames - 1]];

  // The panels: one for each series, or one for all of them together.
  const panels = oneAxis
    ? [{ title: "Standardized (σ from median)", names }]
    : names.map((name) => ({ title: SERIES[name], names: [name] }));
  const panelHeight = oneAxis ? ONE_AXIS_HEIGHT : PANEL_HEIGHT;
  const plotHeight = ALARM_ROW_HEIGHT + panels.length * panelHeight;

  const traces = [makeAlarmSigns(visit, alarms)];
  const layout = {
    width: element.clientWidth,  // as wide as its place on the page. See also fitWidth().
    height: plotHeight + TOP_MARGIN + BOTTOM_MARGIN,
    margin: { l: 70, r: 20, t: TOP_MARGIN, b: BOTTOM_MARGIN },  // left, right, top, bottom
    paper_bgcolor: color("--background"),
    plot_bgcolor: color("--background"),
    font: { family: "system-ui, sans-serif", size: 12, color: color("--text") },
    hovermode: "x unified",  // one box with the values of all lines
    showlegend: oneAxis,
    legend: { orientation: "h", y: -0.15 },
    shapes: makeAlarmLines(visit, alarms),
    uirevision: zoomName,
    xaxis: {
      type: "date",
      range: wholeVisit.map(toPlotTime),
      title: { text: "Time (UTC)" },
      anchor: "free",  // put the time axis at the very bottom, not on a panel
      position: 0,
      showgrid: false,
      linecolor: color("--line"),
    },
    // The row with the warning signs, at the top.
    yaxis: {
      domain: [1 - ALARM_ROW_HEIGHT / plotHeight, 1],
      range: [0, 1],
      fixedrange: true,  // cannot be zoomed
      visible: false,
    },
  };

  // forEach() does something for every panel. "number" counts them: 0, 1, 2...
  panels.forEach((panel, number) => {
    // Plotly calls the axes y, y2, y3... y is the alarm row, so the panels start at y2.
    const axis = `y${number + 2}`;

    // The lowest and highest typical value of all series in this panel.
    const ranges = panel.names.map((name) => {
      const { low, high, middle, spread } = summarize(visit, name);
      return oneAxis ? [(low - middle) / spread, (high - middle) / spread] : [low, high];
    });
    // "..." hands over the values in a list one by one.
    const low = Math.min(...ranges.map((range) => range[0]));
    const high = Math.max(...ranges.map((range) => range[1]));
    const space = (high - low) * 0.1 || 1;

    // Where the panel is, as part of the plot's height: 1 is the top and 0 the bottom.
    const top = (plotHeight - ALARM_ROW_HEIGHT - number * panelHeight) / plotHeight;
    const bottom = top - panelHeight / plotHeight;

    layout[`yaxis${number + 2}`] = {
      domain: [bottom + 0.01, Math.max(top - 0.01, bottom + 0.02)],  // a small gap between panels
      range: [low - space, high + space],
      title: { text: panel.title },
      gridcolor: color("--line"),
      zeroline: false,
      uirevision: `${zoomName} ${panel.title}`,
    };

    for (const name of panel.names) {
      traces.push(makeLine(visit, name, zoom ?? wholeVisit, axis, oneAxis));
    }
  });

  // react() draws the plot, or changes only what is different if there already is one.
  // Without "return", app.js could not wait until it is finished.
  return Plotly.react(element, traces, layout, SETTINGS);
}
