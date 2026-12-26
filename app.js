// app.js: connects the controls on the page to the plot. The browser starts here.
//
// What happens when you choose a visit:
//
//   showVisit()    downloads it (data.js) and measures its jitter (jitter.js)
//   redraw()       reads the controls, finds the alarms (jitter.js) and draws (plot.js)
//
// Ticking a box, moving the slider and zooming only need redraw().

// "import" brings in functions from the other files.
import { SERIES, loadPrograms, loadVisit } from "./data.js";
import { addJitter, findAlarms } from "./jitter.js";
import { SETTINGS, drawPlot, fitWidth } from "./plot.js";

// What the page shows when it opens.
const FIRST_PROGRAM = "1510";
const TICKED_AT_START = ["amplitude", "x_centroid", "y_centroid", "jitter"];

// Things to remember. "let" makes a variable that can change. "const" makes one that can't.
let programs = {};       // all programs, observations and visits
let visit = null;        // the visit on the screen, or null if there is none yet
let visitName = "";      // for example "Program 1536 · Observation 2 · Visit 1"
let zoom = null;         // the visible [start, end], or null for the whole visit
let zoomOuts = 0;        // how many times the visitor zoomed out


// Finds a tag on the page by its id. A short name, because we need it so often.
function find(id) {
  return document.getElementById(id);
}


// Puts choices in a menu, and chooses the first.
//
//   menu     a <select> tag
//   choices  a list, such as [1, 2, 3]
function fillMenu(menu, choices) {
  // new Option() makes one line of a menu.
  // replaceChildren() takes out the old lines and puts in the new ones.
  menu.replaceChildren(...choices.map((choice) => new Option(choice)));
}


// Fills the observation menu with the observations of the chosen program.
function fillObservations() {
  const observations = programs[find("program").value];
  fillMenu(find("observation"), Object.keys(observations));
  fillVisits();
}


// Fills the visit menu with the visits of the chosen observation, and shows the first.
function fillVisits() {
  const observations = programs[find("program").value];
  fillMenu(find("visit"), observations[find("observation").value]);
  showVisit();
}


// Makes a checkbox for every series.
function makeCheckboxes() {
  // Object.entries() gives pairs, such as ["amplitude", "Amplitude (counts)"].
  for (const [name, label] of Object.entries(SERIES)) {
    // createElement() makes a new tag.
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = name;
    box.checked = TICKED_AT_START.includes(name);

    const line = document.createElement("label");
    line.className = "choice";
    line.append(box, label.split(" (")[0]);  // append() puts things inside a tag
    find("series").append(line);
  }
}


// Downloads the chosen visit and shows it.
async function showVisit() {
  const program = find("program").value;
  const observation = find("observation").value;
  const number = find("visit").value;

  const name = `Program ${program} · Observation ${observation} · Visit ${number}`;
  visitName = name;
  find("status").textContent = `Downloading ${name}...`;

  // If anything goes wrong between "try {" and "}", the browser jumps to "catch".
  try {
    const newVisit = await loadVisit(program, observation, number);

    // While we waited, the visitor may have chosen another visit. Then forget this one.
    if (visitName !== name) return;

    addJitter(newVisit);
    visit = newVisit;
    zoom = null;
    await redraw();
  } catch (error) {
    if (visitName === name) find("status").textContent = `Something went wrong: ${error.message}`;
  }
}


// Draws the plot again, using the current position of all controls.
async function redraw() {
  if (visit === null) return;  // nothing has been downloaded yet

  // querySelectorAll() finds all tags that match: here, the ticked boxes.
  // "[...x]" turns what it finds into a list.
  const ticked = [...document.querySelectorAll("#series input:checked")];
  const names = ticked.map((box) => box.value);

  // Number() turns text into a number, because the slider gives us text.
  const threshold = Number(find("threshold").value);
  find("threshold-text").textContent = threshold;

  const showAlarms = find("show-alarms").checked;
  const alarms = showAlarms ? findAlarms(visit, threshold) : [];

  // toLocaleString() writes 1234567 as 1,234,567.
  find("alarm-count").textContent = showAlarms ? `${alarms.length.toLocaleString()} alarms` : "";
  find("status").textContent = names.length > 0
    ? `${visitName} · ${visit.files.length} files · ${visit.frames.toLocaleString()} frames`
    : "Tick something under Show to see it here.";

  const oneAxis = document.querySelector("input[name=layout]:checked").value === "one-axis";

  // Plotly keeps the zoom as long as this name stays the same. So a new visit, or
  // zooming out, makes it start again with the whole visit.
  const zoomName = `${visitName} ${zoomOuts}`;
  await drawPlot(find("plot"), { visit, zoomName, names, alarms, oneAxis, zoom });
}


// Turns a time from Plotly, such as "2022-08-11 19:58:53.3", into milliseconds since 1970.
function toMilliseconds(text) {
  // Plotly shortens round times: "2022-08-11" means midnight.
  const [day, time = "00:00"] = text.split(" ");
  // The "T" and the "Z" are how JavaScript wants it. Z means UTC, not the visitor's time zone.
  return new Date(`${day}T${time}Z`).getTime();
}


// Plotly calls this after the visitor zooms or pans.
//
//   change   what changed. A zoom looks like { "xaxis.range[0]": "2022-08-11 19:58", ... }
function handleZoom(change) {
  // For anything else, such as a vertical zoom, there is no need to draw again.
  if (!change["xaxis.range[0]"]) return;

  zoom = [toMilliseconds(change["xaxis.range[0]"]), toMilliseconds(change["xaxis.range[1]"])];
  redraw();
}


// Plotly calls this after a double-click on the plot.
function zoomOut() {
  zoom = null;
  zoomOuts += 1;
  redraw();
}


// Starts the website.
async function start() {
  makeCheckboxes();

  // addEventListener() says which function to run when something happens.
  // "change" happens after a choice, and "input" while a slider is moving.
  find("program").addEventListener("change", fillObservations);
  find("observation").addEventListener("change", fillVisits);
  find("visit").addEventListener("change", showVisit);
  find("series").addEventListener("change", redraw);
  find("show-alarms").addEventListener("change", redraw);
  find("threshold").addEventListener("input", redraw);
  for (const button of document.querySelectorAll("input[name=layout]")) {
    button.addEventListener("change", redraw);
  }
  // Draw again in the right colors when the visitor switches between light and dark.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);

  // Add a home button to the plot's toolbar. Clicking it runs zoomOut().
  SETTINGS.modeBarButtonsToAdd = [{
    name: "home",
    title: "Show the whole visit",   // appears when the mouse is over the button
    icon: Plotly.Icons.home,
    click: zoomOut,
  }];

  // Make an empty plot first, because on() only works on a plot that exists.
  const emptyLayout = {
    height: 400,
    xaxis: { visible: false },
    yaxis: { visible: false },
    paper_bgcolor: "transparent",
    plot_bgcolor: "transparent",
  };
  await Plotly.newPlot(find("plot"), [], emptyLayout, SETTINGS);
  find("plot").on("plotly_relayout", handleZoom);
  find("plot").on("plotly_doubleclick", zoomOut);

  // A ResizeObserver runs a function whenever something on the page changes size: here, the
  // place of the plot. That happens when the visitor resizes the window or turns their phone.
  new ResizeObserver(() => fitWidth(find("plot"))).observe(find("plot"));

  try {
    programs = await loadPrograms();
    fillMenu(find("program"), Object.keys(programs));
    find("program").value = FIRST_PROGRAM;
    fillObservations();
  } catch (error) {
    find("status").textContent = `Something went wrong: ${error.message}`;
  }
}

start();
