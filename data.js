// data.js: downloads the measurements and unpacks them.
//
// "export" in front of a function means that the other files may use it.
//
// Every visit has two files, for example for program 1536, observation 2, visit 1:
//
//   data/1536/2-1.json   a description that people can read
//   data/1536/2-1.bin    the numbers, packed small so that they download quickly


// Everything that can be plotted: its name in the code, and its label on the page.
// The first seven are in the data files, in this order. jitter.js calculates the last.
export const SERIES = {
  amplitude: "Amplitude (counts)",
  x_centroid: "X centroid (pixels)",
  y_centroid: "Y centroid (pixels)",
  x_stddev: "X width (pixels)",
  y_stddev: "Y width (pixels)",
  theta: "Theta (radians)",
  background: "Background (counts)",
  jitter: "Jitter (pixels)",
};

// The names of the seven series in the data files.
// Object.keys() lists the names in SERIES, and filter() keeps those that pass the test.
const STORED = Object.keys(SERIES).filter((name) => name !== "jitter");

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


// Downloads one visit and unpacks its numbers.
//
//   returns  one object that holds the whole visit:
//     frames                  how many frames there are
//     files                   where each guide star file begins and ends, as frame numbers
//     time                    the time of every frame, in milliseconds since 1970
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
      result.time[firstFrame + i] = file.start + i * timeStep;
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
  return result;
}
