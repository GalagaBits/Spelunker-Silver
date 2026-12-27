// jitter.js: measures how much the guide star shakes, and finds when it shakes too much.
//
// JITTER is the scatter of the star's position over about one second (16 frames):
//
//     jitter = square root of (variance of x + variance of y)
//
// A visit is made of one or more files. Some files are noisier than others, for example
// because the guide star is fainter. So SIGMAS compare the jitter only with its own file:
//
//     sigmas = (jitter - normal) / spread
//
//     normal   the median jitter of the file
//     spread   how much the jitter usually varies around normal
//
// An ALARM is a peak in the jitter that is higher than the slider's number of sigmas.

import { SECOND } from "./data.js";

const FRAMES_BEFORE = 8;  // the 16 frames are: 8 before, the frame itself, and 7 after
const FRAMES_AFTER = 7;

// A shake swings back and forth, so it has many small peaks. Only the highest one within
// this distance in time counts, so that one short shake gives one alarm.
const PEAK_DISTANCE = 5 * SECOND;


// The variance of part of a list: the average squared distance from the mean.
//
//   values      the whole list
//   first, end  which part: from "first" up to, but not including, "end"
//   returns     the variance, or NaN if there are fewer than 2 values
function variance(values, first, end) {
  let count = 0;
  let sum = 0;
  for (let i = first; i < end; i++) {
    // Number.isNaN() is true for a missing value. "!" means "not".
    if (!Number.isNaN(values[i])) {
      count += 1;
      sum += values[i];
    }
  }
  if (count < 2) return NaN;

  const mean = sum / count;
  let squares = 0;
  for (let i = first; i < end; i++) {
    if (!Number.isNaN(values[i])) {
      // ** means "to the power of", so ** 2 is "squared".
      squares += (values[i] - mean) ** 2;
    }
  }
  // Dividing by count - 1 instead of count is the usual correction for small samples.
  return squares / (count - 1);
}


// The median: the middle value once the list is sorted. Missing values are skipped.
function median(values) {
  // filter() makes a new list with only the values that pass the test.
  // sort() then puts them in order. The original list does not change.
  const sorted = values.filter((value) => !Number.isNaN(value)).sort();

  // Math.floor() rounds down. A list starts counting at 0, so this is the middle one.
  const middle = Math.floor(sorted.length / 2);

  // With an even number of values there are two in the middle: take their average.
  // "%" is the remainder after dividing, so "% 2 === 1" means "is odd".
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}


// Measures the jitter of every frame, and adds two new lists to the visit:
//
//   visit.jitter   the jitter, in pixels
//   visit.sigmas   how unusual it is
export function addJitter(visit) {
  visit.jitter = new Float32Array(visit.frames);
  visit.sigmas = new Float32Array(visit.frames);

  for (const file of visit.files) {
    for (let i = file.first; i < file.end; i++) {
      // Math.max() and Math.min() stop the 16 frames at the beginning and end of the file,
      // because the star can be in a different place in the next file.
      const first = Math.max(i - FRAMES_BEFORE, file.first);
      const end = Math.min(i + FRAMES_AFTER + 1, file.end);

      // Math.sqrt() is the square root.
      visit.jitter[i] = Math.sqrt(
        variance(visit.x_centroid, first, end) + variance(visit.y_centroid, first, end)
      );
    }

    // slice() copies one part of a list: here, the jitter of this file only.
    const fileJitter = visit.jitter.slice(file.first, file.end);
    const normal = median(fileJitter);

    // map() does the same thing to every value in a list. Here, Math.abs() gives the
    // distance from normal, without a minus sign. For ordinary noise, multiplying the
    // median distance by 1.4826 gives the standard deviation (σ).
    const distances = fileJitter.map((jitter) => Math.abs(jitter - normal));
    const spread = 1.4826 * median(distances);

    for (let i = file.first; i < file.end; i++) {
      // Without any spread we can't say what is unusual, and we can't divide by 0. Then the
      // value is missing (NaN), and there are no alarms in this file.
      visit.sigmas[i] = spread > 0 ? (visit.jitter[i] - normal) / spread : NaN;
    }
  }
}


// Is this frame a peak? It is, if no other frame within PEAK_DISTANCE has more jitter.
//
//   frame    the number of the frame
//   returns  true or false
function isPeak(visit, frame) {
  const { time, jitter } = visit;

  // Look back in time. i-- means: go one frame back after every round.
  for (let i = frame - 1; i >= 0 && time[frame] - time[i] <= PEAK_DISTANCE; i--) {
    // ">=" here and ">" below: if two frames are equally high, only the first is a peak.
    if (jitter[i] >= jitter[frame]) return false;
  }

  // Look ahead in time.
  for (let i = frame + 1; i < visit.frames && time[i] - time[frame] <= PEAK_DISTANCE; i++) {
    if (jitter[i] > jitter[frame]) return false;
  }
  return true;
}


// Finds the alarms. The peaks don't depend on the threshold, so a lower threshold can
// only add alarms, never remove them.
//
//   threshold  how many sigmas a peak must have to be an alarm
//   returns    a list with the frame number of each alarm
export function findAlarms(visit, threshold) {
  const alarms = [];
  for (let i = 0; i < visit.frames; i++) {
    // "&&" means "and". push() adds the frame to the list.
    if (visit.sigmas[i] > threshold && isPeak(visit, i)) alarms.push(i);
  }
  return alarms;
}
