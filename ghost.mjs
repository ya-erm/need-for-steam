import { trackCurvature, trackGrip } from "./tracks.mjs?v=20";

const sampleInterval = .17;
const stepLength = 8;

function validReplay(track, record) {
  if (!Array.isArray(record?.splits)) return false;
  const replay = record?.replay;
  if (!Array.isArray(replay) || replay.length < 2 || replay.length > 20000) return false;
  if (!Array.isArray(replay[0]) || !Array.isArray(replay.at(-1)) ||
      replay[0][0] !== 0 || replay[0][1] !== 0 || replay.at(-1)[1] !== track.raceLength ||
      Math.abs(replay.at(-1)[0] - record.splits.at(-1)) > .01) return false;
  return replay.every((sample, index) => Array.isArray(sample) && sample.length === 4 && sample.every(Number.isFinite) &&
    (index === 0 || sample[0] > replay[index - 1][0] && sample[1] >= replay[index - 1][1]) &&
    Math.abs(sample[2]) <= 13 && Math.abs(sample[3]) < 1.5);
}

function paceReplay(track) {
  const count = Math.ceil(track.raceLength / stepLength);
  const spacing = track.raceLength / count;
  const speeds = Array.from({ length: count + 1 }, (_, index) => {
    const distance = index * spacing;
    const bend = trackCurvature(track, distance, 15);
    return Math.min(64, Math.sqrt(trackGrip(track, distance, bend) * 1.55 / Math.max(Math.abs(bend), .0001)));
  });
  for (let index = count - 1; index >= 0; index -= 1) {
    speeds[index] = Math.min(speeds[index], Math.sqrt(speeds[index + 1] ** 2 + 2 * 17 * spacing));
  }
  speeds[0] = 0;
  const replay = [[0, 0, -.7, 0]];
  let time = 0;
  for (let index = 1; index <= count; index += 1) {
    const distance = index === count ? track.raceLength : index * spacing;
    speeds[index] = Math.min(speeds[index], Math.sqrt(speeds[index - 1] ** 2 + 2 * 10.8 * spacing));
    time += 2 * spacing / (speeds[index] + speeds[index - 1]);
    const bend = trackCurvature(track, distance, 18);
    const line = Math.max(-2.2, Math.min(2.2, bend * 93)) - .7;
    const yaw = Math.max(-.15, Math.min(.15, bend * speeds[index] * .18));
    replay.push([time, distance, line, yaw]);
  }
  return replay;
}

export function createGhost(track, record) {
  return validReplay(track, record)
    ? { label: "Твой призрак", replay: record.replay }
    : { label: "Призрак трассы", replay: paceReplay(track) };
}

export function recordGhost(samples, run) {
  const { finished } = run;
  const last = samples.at(-1);
  if (last && !finished && run.time - last[0] < sampleInterval) return;
  const rounded = (number) => Math.round(number * 1000) / 1000;
  const distance = Math.min(run.distance, run.raceLength);
  const sample = [rounded(run.time), rounded(distance), rounded(run.position), rounded(run.yaw)];
  if (!last || sample[0] > last[0]) samples.push(sample);
  else if (finished) samples[samples.length - 1] = sample;
}

function bracket(replay, field, target) {
  let first = 0;
  let last = replay.length - 1;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (replay[middle][field] < target) first = middle + 1;
    else last = middle;
  }
  const next = replay[first];
  const previous = replay[Math.max(0, first - 1)];
  const width = next[field] - previous[field];
  const ratio = width > 0 ? Math.max(0, Math.min(1, (target - previous[field]) / width)) : 0;
  return { next, previous, ratio };
}

export function ghostAtTime(ghost, time) {
  const { previous, next, ratio } = bracket(ghost.replay, 0, time);
  const sample = (field) => previous[field] + (next[field] - previous[field]) * ratio;
  return { distance: sample(1), position: sample(2), yaw: sample(3), boost: 0, braking: 0 };
}

export function ghostTimeAtDistance(ghost, distance) {
  const { previous, next, ratio } = bracket(ghost.replay, 1, distance);
  return previous[0] + (next[0] - previous[0]) * ratio;
}
