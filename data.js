// data.js: downloads the measurements and unpacks them.
//
// "export" in front of a function means that the other files may use it.
//
// Every visit has two files, for example for program 1536, observation 2, visit 1:
//
//   data/1536/2-1.json   a description that people can read
//   data/1536/2-1.bin    the numbers, packed small so that they download quickly


// Everything that can be plotted: its name in the code, and its label on the page.
// sortWidths() below makes the two widths, and jitter.js calculates the jitter.
export const SERIES = {
  amplitude: "Amplitude (counts)",
  x_centroid: "X centroid (pixels)",
  y_centroid: "Y centroid (pixels)",
  larger_width: "Larger width (pixels)",
  smaller_width: "Smaller width (pixels)",
  theta: "Theta (radians)",
  background: "Background (counts)",
  jitter: "Jitter (pixels)",
};

// One second as part of a day, because times are in days (see toMJD() below).
export const SECOND = 1 / 86400;

// The names of the seven series in the data files, in the order in which they are stored.
const STORED = [
  "amplitude", "x_centroid", "y_centroid", "x_stddev", "y_stddev", "theta", "background",
];

// This stored number means "no value", because the star could not be measured.
const NO_VALUE = 65535;


// Downloads one file, and stops with an error message if that fails.
//
//   path     where the file is, for example "data/programs.json"
//   returns  the answer from the website, which still has to be unpacked
async function download(path) {
  // fetch() asks a website for a file.
  // "await" waits until it arrives. Only "async" functions may wait.
  const response = await fetch(path);

  // response.ok is false if, for example, the file does not exist.
  if (!response.ok) {
    // "throw" stops everything, until a "catch" picks the error up (see app.js).
    throw new Error(`Could not download ${path}`);
  }
  return response;
}


// Downloads the list of all programs, observations and visits, for the menus.
//
//   returns  for example { 1536: { 1: [1], 2: [1, 2] } }, which means that program 1536
//            has observation 1 with visit 1, and observation 2 with visits 1 and 2
export async function loadPrograms() {
  const response = await download("data/programs.json");

  // json() turns the text of the file into objects and lists.
  return response.json();
}


// Turns the times in the data files into Modified Julian Dates (MJD), which astronomers use:
// the number of days since November 17, 1858.
//
//   milliseconds   since January 1, 1970, which was day 40587
function toMJD(milliseconds) {
  return milliseconds / 1000 * SECOND + 40587;
}


// Sorts the two widths of the star into the larger and the smaller one.
//
// The star is an oval, and the fit measures its width along two sides, X and Y. But the fit
// may swap the two sides from one frame to the next, although the star did not change. Then
// both widths seem to jump. The larger and the smaller width don't have that problem.
//
// Adds visit.larger_width and visit.smaller_width, and corrects visit.theta.
function sortWidths(visit) {
  visit.larger_width = new Float32Array(visit.frames);
  visit.smaller_width = new Float32Array(visit.frames);

  for (let i = 0; i < visit.frames; i++) {
    const x = visit.x_stddev[i];
    const y = visit.y_stddev[i];

    // Math.max() gives the larger of two numbers, and Math.min() the smaller.
    visit.larger_width[i] = Math.max(x, y);
    visit.smaller_width[i] = Math.min(x, y);

    // Theta is the angle of the X side. If Y is larger, turn theta by a quarter of a circle
    // (90 degrees, or Math.PI / 2 radians), so that it is always the angle of the larger side.
    // Turning left or right gives the same oval. We choose the one between -90 and 90 degrees.
    if (y > x) {
      visit.theta[i] += visit.theta[i] > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
  }
}


// Downloads one visit and unpacks its numbers.
//
//   returns  one object that holds the whole visit:
//     frames                  how many frames there are
//     files                   where each guide star file begins and ends, as frame numbers
//     time                    the time of every frame (MJD)
//     amplitude, x_centroid   and so on: the value in every frame
export async function loadVisit(program, observation, visit) {
  const path = `data/${program}/${observation}-${visit}`;

  // Promise.all() downloads both files at the same time, and waits for both.
  const [description, numbers] = await Promise.all([
    download(`${path}.json`).then((response) => response.json()),
    download(`${path}.bin`).then((response) => response.arrayBuffer()),
  ]);

  // Read the numbers as a list of 2-byte whole numbers, from 0 to 65535.
  const packed = new Uint16Array(numbers);

  // reduce() goes through a list and keeps a running total: here, of all frames.
  const frames = description.reduce((total, file) => total + file.frames, 0);

  // Make empty lists of the right length.
  // Float64Array and Float32Array are lists that hold only numbers, which makes them fast.
  const result = { frames, files: [], time: new Float64Array(frames) };
  for (const name of STORED) {
    result[name] = new Float32Array(frames);
  }

  let position = 0;    // how far we have read in "packed"
  let firstFrame = 0;  // where the current file begins

  for (const file of description) {
    result.files.push({ first: firstFrame, end: firstFrame + file.frames });

    // The frames are evenly spaced between the file's start and end time.
    const timeStep = (file.end - file.start) / (file.frames - 1);
    for (let i = 0; i < file.frames; i++) {
      result.time[firstFrame + i] = toMJD(file.start + i * timeStep);
    }

    // The numbers come one series after the other: all amplitudes, then all x, and so on.
    for (const name of STORED) {
      const { low, step } = file.unpack[name];
      for (let i = 0; i < file.frames; i++) {
        const stored = packed[position + i];
        // "a ? b : c" means: if a is true then b, otherwise c.
        // NaN means "not a number". Plotly leaves a gap there.
        result[name][firstFrame + i] = stored === NO_VALUE ? NaN : low + step * stored;
      }
      position += file.frames;
    }
    firstFrame += file.frames;
  }

  sortWidths(result);
  return result;
}
