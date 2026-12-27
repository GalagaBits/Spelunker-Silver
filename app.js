// app.js: connects the controls on the page to the plot. The browser starts here.
//
// What happens when you choose a visit:
//
//   showVisit()    downloads it (data.js) and measures its jitter (jitter.js)
//   redraw()       reads the controls, finds the alarms (jitter.js) and draws (plot.js)
//   chooseFrame()  moves the line in the plots and shows the values of that frame
//
// Ticking a box, moving the slider and zooming only need redraw(). A click only needs chooseFrame().

// "import" brings in functions from the other files.
import { SECOND, SERIES, loadPrograms, loadVisit } from "./data.js";
import { addJitter, findAlarms } from "./jitter.js";
import {
  SETTINGS, drawPlot, forgetHeights, hideButtons, moveMarker, rememberHeights, showButtons, timeAt,
  zoomTime,
} from "./plot.js";

// What the page shows when it opens.
const FIRST_PROGRAM = "1510";
const TICKED_AT_START = ["amplitude", "x_centroid", "y_centroid", "jitter"];

// Things to remember. "let" makes a variable that can change. "const" makes one that can't.
let programs = {};       // all programs, observations and visits
let visit = null;        // the visit on the screen, or null if there is none yet
let visitName = "";      // for example "Program 1536 · Observation 2 · Visit 1"
let zoom = null;         // the visible [start, end] (MJD)
let frame = 0;           // the number of the chosen frame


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
    line.append(box, label);  // append() puts things inside a tag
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
    zoom = wholeVisit();
    frame = 0;
    await redraw();
  } catch (error) {
    if (visitName === name) find("status").textContent = `Something went wrong: ${error.message}`;
  }
}


// The start and end of the visit on the screen.
function wholeVisit() {
  return [visit.time[0], visit.time[visit.frames - 1]];
}


// Draws the plots again, using the current position of all controls.
async function redraw() {
  if (visit === null) return;  // nothing has been downloaded yet

  // querySelectorAll() finds all tags that match: here, the ticked boxes.
  // "[...x]" turns what it finds into a list.
  const ticked = [...document.querySelectorAll("#series input:checked")];
  const names = ticked.map((box) => box.value);

  // Number() turns text into a number, because the slider gives us text.
  const threshold = Number(find("threshold").value);

  // "null" means that the alarms are not shown. Then the slider has nothing to do either.
  const showAlarms = find("show-alarms").checked;
  const alarms = showAlarms ? findAlarms(visit, threshold) : null;
  find("threshold").disabled = !showAlarms;

  // toLocaleString() writes 1234567 as 1,234,567.
  find("alarm-count").textContent = showAlarms
    ? `${alarms.length.toLocaleString()} alarms above ${threshold}σ in this visit`
    : "";
  find("status").textContent = names.length > 0
    ? `${visitName} · ${visit.files.length} files · ${visit.frames.toLocaleString()} frames`
    : "Tick something under Show to see it here.";

  const combined = document.querySelector("input[name=layout]:checked").value === "combined";
  await drawPlot({ visit, names, alarms, combined, zoom });
  chooseFrame(frame);
}


// Finds the frame that is closest to a time (MJD).
function frameAt(time) {
  // Halve the part where the frame can be, again and again, until one is left. That takes
  // only 20 steps for a million frames, because the times are in order.
  let first = 0;
  let last = visit.frames - 1;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (visit.time[middle] < time) first = middle + 1;
    else last = middle;
  }
  // Now "first" is the first frame after this time. The one before it may be closer.
  if (first > 0 && time - visit.time[first - 1] < visit.time[first] - time) return first - 1;
  return first;
}


// Chooses a frame: moves the line in the plots, and writes about the frame on the right.
function chooseFrame(number) {
  frame = number;
  moveMarker(frame);

  // A Date needs milliseconds since January 1, 1970, which was MJD 40587.
  // toISOString() then writes it like "2022-08-11T19:58:53.300Z". slice() takes a piece of that.
  const date = new Date((visit.time[frame] - 40587) / SECOND * 1000).toISOString();
  // "\n" starts a new line.
  find("frame").textContent = `Frame ${(frame + 1).toLocaleString()} of ${visit.frames.toLocaleString()}\n`
    + `MJD ${visit.time[frame].toFixed(7)}\n`
    + `${date.slice(0, 10)} ${date.slice(11, 21)} UTC`;
}


// Goes a number of frames on, or back if it is negative.
function step(frames) {
  // Stay between the first and the last frame.
  frame = Math.min(Math.max(frame + frames, 0), visit.frames - 1);

  // If the frame is outside the visible part, move that part along.
  const time = visit.time[frame];
  const width = zoom[1] - zoom[0];
  if (time > zoom[1]) {
    zoom = [time, time + width];
    redraw();
  } else if (time < zoom[0]) {
    zoom = [time - width, time];
    redraw();
  } else {
    chooseFrame(frame);
  }
}


// Plotly calls this after the visitor zooms or pans.
//
//   change   what changed. A zoom looks like { "xaxis.range[0]": 59802.83, ... }
function handleZoom(change) {
  if (visit === null) return;
  rememberHeights();

  // After a vertical zoom there is nothing left to do: Plotly has drawn it already.
  if (change["xaxis.range[0]"] === undefined) return;

  // Don't go further out than 2 minutes around the visit.
  const [first, last] = wholeVisit();
  let start = Math.max(change["xaxis.range[0]"], first - 120 * SECOND);
  let end = Math.min(change["xaxis.range[1]"], last + 120 * SECOND);

  // Always show at least half a second.
  if (end - start < 0.5 * SECOND) {
    const middle = (start + end) / 2;
    start = middle - 0.25 * SECOND;
    end = middle + 0.25 * SECOND;
  }
  zoom = [start, end];
  redraw();
}


// Shows the whole visit again, and gives every plot its usual height scale.
function showWhole() {
  if (visit === null) return;
  zoom = wholeVisit();
  forgetHeights();
  redraw();
}


// The browser calls this when the visitor presses a key.
function handleKey(event) {
  // Menus, sliders and radio buttons use the same keys themselves.
  const busy = event.target.matches("select, input[type=range], input[type=radio]");
  if (visit === null || busy) return;

  if (event.key === "ArrowRight") step(1);
  else if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "Home") showWhole();
  else return;

  event.preventDefault();  // the browser shouldn't also scroll the page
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

  // Add three buttons to the plot's toolbar: plus, minus and home. "click" is what they do.
  SETTINGS.modeBarButtonsToAdd = [{
    name: "timeIn",
    title: "Zoom in on the time",
    icon: Plotly.Icons.zoom_plus,
    click: () => zoomTime(1 / 2),
  }, {
    name: "timeOut",
    title: "Zoom out",
    icon: Plotly.Icons.zoom_minus,
    click: () => zoomTime(2),
  }, {
    name: "home",
    title: "Show the whole visit",   // appears when the mouse is over the button
    icon: Plotly.Icons.home,
    click: showWhole,
  }];

  // Make an empty plot first, because on() only works on a plot that exists.
  const emptyLayout = {
    xaxis: { visible: false },
    yaxis: { visible: false },
    paper_bgcolor: "transparent",
    plot_bgcolor: "transparent",
  };
  await Plotly.newPlot(find("plot"), [], emptyLayout, SETTINGS);
  find("plot").on("plotly_relayout", handleZoom);
  find("plot").on("plotly_doubleclick", showWhole);

  // Use the exact place of the mouse, because not every frame is drawn.
  // "{ event }" takes only that one thing from everything that Plotly tells us.
  find("plot").on("plotly_click", ({ event }) => {
    if (visit !== null) chooseFrame(frameAt(timeAt(event)));
  });
  // The line has to follow while the visitor drags, and after every drawing.
  find("plot").on("plotly_relayouting", () => moveMarker(frame));
  find("plot").on("plotly_afterplot", () => moveMarker(frame));

  find("plots").addEventListener("mousemove", showButtons);
  find("plots").addEventListener("mouseleave", hideButtons);
  document.addEventListener("keydown", handleKey);

  // Draw again when the visitor resizes the window or turns their phone.
  window.addEventListener("resize", redraw);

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
