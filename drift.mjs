import { lapDistance, trackRoadWidth } from "./tracks.mjs?v=20";

const comboWindow = 1.45;
const targets = {
  canyon: [650, 1700, 3900], "pine-pass": [750, 1850, 4200],
  "salt-flats": [700, 1650, 3600], "night-port": [800, 1950, 4300],
};
const medalNames = ["Бронза", "Серебро", "Золото"];
const scoreKey = "apex-dusk-drift-best-v2";

export function driftZones(track) {
  const sections = track.brakingZones.map((corner) => ({
    start: Math.max(12, corner.distance - 53),
    end: Math.min(track.length - 12, corner.distance + 63),
  }));
  if (track.banking) sections.push({ start: track.banking.start, end: track.banking.end });
  const zones = [];
  for (const { start, end } of sections.sort((first, second) => first.start - second.start)) {
    const previous = zones.at(-1);
    if (previous && start <= previous.end + 16) previous.end = Math.max(previous.end, end);
    else zones.push({ start, end });
  }
  return zones;
}

export function createDriftScore(track) {
  return {
    zones: driftZones(track), points: 0, pending: 0, chainTime: 0, gap: 0, offRoadTime: 0,
    maxChain: 0, links: 0, direction: 0, linkTime: 0, multiplier: 1, status: null, statusUntil: 0,
  };
}

export function driftZoneAt(track, zones, distance) {
  const location = lapDistance(track, distance);
  return zones.find((zone) => location >= zone.start && location <= zone.end);
}

export function distanceToDriftZone(track, zones, distance) {
  const location = lapDistance(track, distance);
  const upcoming = zones.find((zone) => zone.start > location);
  return upcoming ? upcoming.start - location : null;
}

export function driftMedal(track, score) {
  const thresholds = track.driftMedals ?? targets[track.id];
  const index = thresholds.findIndex((goal) => score < goal);
  return index < 0
    ? { name: medalNames.at(-1), next: null, goal: null }
    : { name: medalNames[index - 1] ?? null, next: medalNames[index], goal: thresholds[index] };
}

function settle(score, time, lost) {
  const amount = Math.floor(score.pending);
  if (!lost) {
    score.points += amount;
    score.maxChain = Math.max(score.maxChain, amount);
  }
  if (amount > 0) {
    score.status = { kind: lost ? "lost" : "banked", amount };
    score.statusUntil = time + 2.2;
  }
  score.pending = score.chainTime = score.gap = score.offRoadTime = score.links = score.direction = score.linkTime = 0;
  score.multiplier = 1;
}

export function updateDriftScore(run, dt) {
  const score = run.driftScore;
  const valid = run.drifting && !run.offRoad && run.speed >= 12 && run.driftAngle >= .3;
  if (valid) {
    if (score.direction && score.direction !== run.driftDirection && score.chainTime - score.linkTime >= .35) {
      score.links += 1;
      score.linkTime = score.chainTime;
    }
    score.direction = run.driftDirection;
    score.chainTime += dt;
    score.multiplier = 1 + .5 * Math.min(6, Math.floor(score.chainTime / 1.3) + score.links);
    score.status = null;
    score.gap = score.offRoadTime = 0;
    const zoneMultiplier = driftZoneAt(run.track, score.zones, run.distance) ? 2 : 1;
    score.pending += (40 + 3.2 * run.speed) * Math.min(1, run.driftAngle / .94) * score.multiplier * zoneMultiplier * dt;
  } else if (score.pending > 0) {
    score.gap += dt;
    score.offRoadTime = Math.abs(run.position) > trackRoadWidth(run.track, run.distance) + .4 ? score.offRoadTime + dt : 0;
    if (score.offRoadTime > .22) settle(score, run.time, true);
    else if (score.gap >= comboWindow) settle(score, run.time, false);
  }
}

export function finishDriftScore(run) {
  const score = run.driftScore;
  if (score.pending > 0) settle(score, run.time, score.offRoadTime > 0);
  return score.points;
}

export function driftComboProgress(score) {
  return score.pending > 0 ? Math.max(0, 1 - score.gap / comboWindow) : 0;
}

export function loadDriftBest(track) {
  try {
    const saved = Number(localStorage.getItem(`${scoreKey}-${track.id}`));
    if (Number.isSafeInteger(saved) && saved > 0) return saved;
  } catch {}
  return 0;
}

export function saveDriftBest(track, points) {
  try { localStorage.setItem(`${scoreKey}-${track.id}`, String(points)); } catch {}
}
