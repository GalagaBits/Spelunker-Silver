// jitter.js: measures how much the guide star shakes, and finds when it shakes too much.
//
// JITTER is the scatter of the star's position over about one second (16 frames):
//
//     jitter = square root of (variance of x + variance of y)
//
// An ALARM is a moment when the jitter is far above normal:
//
//     (jitter - normal) / spread  >  threshold
//
//     normal   the median jitter of the guide star file
//     spread   how much the jitter usually varies around normal in that file
//
// Every file is judged on its own, because each one starts afresh with its own steadiness.

const FRAMES_BEFORE = 8;  // the 16 frames are: 8 before, the frame itself, and 7 after
const FRAMES_AFTER = 7;

// One bad frame raises the jitter for about a second. So alarming frames that are
// less than this many milliseconds apart belong to the same alarm.
const SAME_ALARM = 1000;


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
//   visit.sigmas   how many times "spread" it is above normal
export function addJitter(visit) {
  visit.jitter = new Float32Array(visit.frames);
  visit.sigmas = new Float32Array(visit.frames);

  for (const file of visit.files) {
    // 1. The jitter of each frame, from the 16 frames around it.
    for (let i = file.first; i < file.end; i++) {
      // Math.max() and Math.min() stop the window at the beginning and end of the file.
      const first = Math.max(i - FRAMES_BEFORE, file.first);
      const end = Math.min(i + FRAMES_AFTER + 1, file.end);
      visit.jitter[i] = Math.sqrt(
        variance(visit.x_centroid, first, end) + variance(visit.y_centroid, first, end)
      );
    }

    // 2. What is normal for this file? slice() copies the part that belongs to it.
    const jitter = visit.jitter.slice(file.first, file.end);
    const normal = median(jitter);

    // 3. How far is the jitter usually from normal? map() does the same thing to every
    //    value: here, Math.abs() gives the distance, without a minus sign.
    //    For ordinary noise, 1.4826 turns this distance into a standard deviation (σ).
    const spread = 1.4826 * median(jitter.map((value) => Math.abs(value - normal)));

    // 4. How unusual is each frame?
    for (let i = file.first; i < file.end; i++) {
      visit.sigmas[i] = (visit.jitter[i] - normal) / spread;
    }
  }
}


// Finds the alarms.
//
//   threshold  how many sigmas above normal counts as an alarm
//   returns    for each alarm, the number of the frame where the jitter stands out most
export function findAlarms(visit, threshold) {
  const alarms = [];

  for (const file of visit.files) {
    let lastHighTime = -Infinity;  // when we last saw high jitter: never, so far

    for (let i = file.first; i < file.end; i++) {
      // "continue" skips to the next frame. Missing values are skipped here as well,
      // because comparing with NaN is never true.
      if (!(visit.sigmas[i] > threshold)) continue;

      if (visit.time[i] - lastHighTime > SAME_ALARM) {
        // It was quiet for a while, so this is a new alarm. push() adds it to the list.
        alarms.push(i);
      } else if (visit.sigmas[i] > visit.sigmas[alarms.at(-1)]) {
        // The same alarm, but stronger here: remember this frame instead.
        // at(-1) is the last one in the list.
        alarms[alarms.length - 1] = i;
      }
      lastHighTime = visit.time[i];
    }
  }
  return alarms;
}
