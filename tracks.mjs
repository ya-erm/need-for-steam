import { f1Layouts } from "./f1-layouts.mjs?v=20";

export const lapCount = 3;
export const asphaltGrip = 22;
const pathSamples = 44;
const sampleSpacing = 2;
const selectedTrackKey = "apex-dusk-track";

export function lapDistance(track, distance) {
  const wrapped = distance % track.length;
  return wrapped < 0 ? wrapped + track.length : wrapped;
}

export function angleDelta(from, to) {
  const difference = to - from;
  return Math.atan2(Math.sin(difference), Math.cos(difference));
}

function spline(before, start, end, after, t) {
  return start + .5 * t * (
    end - before + t * (2 * before - 5 * start + 4 * end - after +
    t * (3 * start - 3 * end + after - before))
  );
}

// Sample the closed spline and space the final points by distance, not by spline parameter.
function makeCenterline(points, length) {
  const vertices = [];
  for (let index = 0; index < points.length; index += 1) {
    const before = points.at(index - 1);
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const after = points[(index + 2) % points.length];
    for (let step = 0; step < pathSamples; step += 1) {
      const t = step / pathSamples;
      vertices.push({
        x: spline(before[0], start[0], end[0], after[0], t),
        z: spline(before[1], start[1], end[1], after[1], t),
      });
    }
  }
  vertices.push({ ...vertices[0] });
  let total = 0;
  for (const [index, vertex] of vertices.entries()) {
    if (index > 0) {
      const previous = vertices[index - 1];
      total += Math.hypot(vertex.x - previous.x, vertex.z - previous.z);
    }
    vertex.distance = total;
  }
  const scale = length / total;
  let upper = 1;
  const count = Math.ceil(length / sampleSpacing);
  const samples = Array.from({ length: count }, (_, index) => {
    const distance = index * total / count;
    while (vertices[upper].distance < distance) upper += 1;
    const from = vertices[upper - 1];
    const to = vertices[upper];
    const fraction = (distance - from.distance) / (to.distance - from.distance);
    return { x: scale * (from.x + (to.x - from.x) * fraction), z: scale * (from.z + (to.z - from.z) * fraction) };
  });
  for (const [index, sample] of samples.entries()) {
    const before = samples.at(index - 2);
    const after = samples[(index + 2) % samples.length];
    sample.heading = Math.atan2(after.x - before.x, after.z - before.z);
  }
  return samples;
}

function circuitPoints(points) {
  return points.flatMap(([x, z], index) => {
    const [nextX, nextZ] = points[(index + 1) % points.length];
    const dx = nextX - x;
    const dz = nextZ - z;
    const count = Math.ceil(Math.hypot(dx, dz) / 22);
    return Array.from({ length: count }, (_, step) => [x + dx * step / count, z + dz * step / count]);
  });
}

function route(track, points) {
  const centerline = makeCenterline(points, track.length);
  const x = centerline.map((point) => point.x);
  const z = centerline.map((point) => point.z);
  const bounds = { minX: Math.min(...x), maxX: Math.max(...x), minZ: Math.min(...z), maxZ: Math.max(...z) };
  const checkpoints = Array.from({ length: track.sectors * lapCount }, (_, index) =>
    Math.round(track.length * (index + 1) / track.sectors)
  );
  const course = { ...track, centerline, bounds, raceLength: track.length * lapCount, checkpoints };
  const brakingZones = findBrakingZones(course);
  const brakingBoards = new Map();
  for (const [index, corner] of brakingZones.entries()) {
    const previous = brakingZones.at(index - 1);
    const approach = lapDistance(course, corner.distance - previous.distance);
    for (const label of [150, 100, 50]) {
      if (label + 65 > approach && brakingZones.length > 1) continue;
      const location = lapDistance(course, Math.round((corner.distance - 24 - label) / 8) * 8);
      brakingBoards.set(location, { label, side: -corner.side });
    }
  }
  return { ...course, brakingZones, brakingBoards };
}

function findBrakingZones(track) {
  const curvature = Array.from({ length: Math.ceil(track.length / 8) }, (_, index) => trackCurvature(track, index * 8, 15));
  const peaks = curvature.flatMap((bend, index) => {
    const sharpness = Math.abs(bend);
    const previous = Math.abs(curvature.at(index - 1));
    const next = Math.abs(curvature[(index + 1) % curvature.length]);
    const distance = index * 8;
    return sharpness >= .013 && sharpness >= previous && sharpness > next ?
      [{ distance, sharpness, side: Math.sign(bend), speed: Math.sqrt(trackGrip(track, distance) / sharpness) }] : [];
  });
  const selected = [];
  for (const peak of peaks.sort((first, second) => second.sharpness - first.sharpness)) {
    if (selected.every((other) => {
      const gap = Math.abs(other.distance - peak.distance);
      return Math.min(gap, track.length - gap) >= 92;
    })) selected.push(peak);
  }
  return selected.sort((first, second) => first.distance - second.distance);
}

export const tracks = [
  route({
    id: "canyon", name: "Каньон", theme: "canyon", type: "Перепады высот", accent: "#ff9e67", roadHalfWidth: 6.8, sectors: 3, length: 2400,
    description: "Спуск в овраг, слепой гребень и длинная дуга под дрифт.",
    elevation: [[0, 12], [288, -7], [728, 32], [1016, 14], [1360, 21], [1824, -4], [2128, 6], [2400, 12]],
  }, [[0, 0], [0, 147], [-31, 222], [6, 272], [88, 288], [132, 350], [184, 431], [281, 464],
    [428, 453], [573, 458], [662, 434], [691, 375], [658, 318], [571, 294], [461, 294], [371, 259],
    [319, 194], [326, 132], [275, 60], [208, 38], [204, -32], [172, -66], [137, -27], [93, -40],
    [53, -117], [15, -131], [-3, -86], [0, -39]]),
  route({
    id: "pine-pass", name: "Сосновый перевал", theme: "forest", type: "Связки эсок", accent: "#a6d9bb", roadHalfWidth: 6.4, sectors: 4, length: 3000,
    description: "Четыре смены направления подряд, лесная шпилька и дуга с двумя апексами.",
    elevation: [[0, 5], [480, 26], [920, 39], [1240, 25], [1584, 30], [2232, -4], [2720, 8], [3000, 5]],
  }, [[0, 0], [0, 119], [-30, 179], [-106, 192], [-151, 242], [-118, 285], [-123, 336], [-187, 358],
    [-234, 393], [-222, 452], [-268, 510], [-359, 514], [-433, 443], [-434, 374], [-396, 338],
    [-334, 344], [-310, 307], [-349, 261], [-421, 229], [-467, 147], [-458, 44], [-415, -30],
    [-336, -45], [-281, -98], [-215, -160], [-123, -179], [-54, -154], [-8, -98], [0, -40]]),
  route({
    id: "salt-flats", name: "Солончак", theme: "salt", type: "Скоростная", accent: "#a6dfff", roadHalfWidth: 7.7, sectors: 3, length: 3600,
    description: "Шикана после разгона, длинный наклонный вираж и позднее торможение.",
    banking: { start: 1080, end: 1576, transition: 68, crossSlope: -.22 },
  }, [[0, 0], [0, 270], [0, 550], [11, 638], [61, 647], [68, 711], [122, 761], [235, 764],
    [336, 723], [418, 646], [462, 539], [463, 432], [433, 328], [397, 264], [386, 144],
    [386, -94], [386, -312], [358, -382], [303, -380], [266, -425], [196, -447], [126, -420],
    [104, -351], [116, -262], [74, -215], [16, -187], [0, -112]]),
  route({
    id: "night-port", name: "Ночной порт", theme: "port", type: "Тоннель и турбополоса", accent: "#f7a4d6", roadHalfWidth: 6.9, sectors: 4, length: 3200,
    description: "Узкая шпилька у стены, разгон в тоннеле и шикана сразу после выезда.",
    elevation: [[0, 10], [224, 13], [640, -1], [1168, -1], [1544, 8], [2344, 10], [3200, 10]],
    tunnel: { start: 1120, end: 1368 },
    walls: { start: 552, end: 784, transition: 48, narrowing: 1.5 },
    boostStrip: { start: 168, end: 224 },
  }, [[0, 0], [0, 235], [4, 407], [22, 474], [61, 493], [92, 465], [94, 394], [119, 331],
    [191, 316], [307, 341], [406, 370], [492, 421], [547, 429], [564, 375], [626, 358],
    [683, 309], [695, 219], [637, 131], [529, 84], [410, 111], [346, 74], [339, -22],
    [294, -121], [206, -160], [151, -127], [100, -167], [49, -166], [10, -117], [0, -52]]),
  route({
    id: "monza", name: "Монца", theme: "forest", type: "Формула‑1 · Италия", accent: "#f6ae87", roadHalfWidth: 6.2, sectors: 3, length: 5793,
    description: "Длинные прямые, шикана Аскари и быстрая Параболика.",
    driftMedals: [1000, 2600, 5800],
  }, circuitPoints(f1Layouts.monza)),
  route({
    id: "silverstone", name: "Сильверстоун", theme: "airfield", type: "Формула‑1 · Великобритания", accent: "#bdd8ff", roadHalfWidth: 7, sectors: 3, length: 5891,
    description: "Быстрые Копс и Стоу, смена направления в Мэгготс и Беккетс.",
    driftMedals: [1200, 3000, 6300],
  }, circuitPoints(f1Layouts.silverstone)),
  route({
    id: "spa", name: "Спа-Франкоршам", theme: "forest", type: "Формула‑1 · Бельгия", accent: "#b3dfab", roadHalfWidth: 6.7, sectors: 3, length: 7004,
    description: "Шпилька Ла-Сурс, подъём Радийон и прямая Кеммель.",
    driftMedals: [1300, 3300, 7000],
    // Track operator's distance and altitude markers, relative to the start line (418 m).
    elevation: [[0, 0], [220, 6], [310, 1], [690, -15], [890, -27], [1130, -3], [1490, 28],
      [2200, 45], [2470, 52], [2870, 37], [3110, 20], [3600, -16], [4280, -41], [4740, -43],
      [5100, -45], [5700, -30], [6000, -20], [6540, -10], [7004, 0]],
  }, circuitPoints(f1Layouts.spa)),
  route({
    id: "monaco", name: "Монако", theme: "monaco", type: "Формула‑1 · Монако", accent: "#f6c2a3", roadHalfWidth: 4.9, sectors: 3, length: 3337,
    description: "Шпилька Фэрмонт, тоннель после Портье и шиканы у гавани.",
    driftMedals: [950, 2400, 5400],
    street: true,
    tunnel: { start: 1512, end: 1988 },
    walls: { start: 1212, end: 1420, transition: 28, narrowing: .7 },
    elevation: [[0, 0], [205, 2], [460, 28], [720, 39], [1000, 34], [1304, 17],
      [1496, 3], [1740, 7], [1988, 3], [2140, 0], [2940, 1], [3160, 2], [3337, 0]],
  }, circuitPoints(f1Layouts.monaco)),
  route({
    id: "baku", name: "Баку", theme: "baku", type: "Формула‑1 · Азербайджан", accent: "#ffca91", roadHalfWidth: 6.3, sectors: 3, length: 6003,
    description: "Узкий подъём у крепостной стены и разгон вдоль набережной.",
    driftMedals: [1150, 3000, 6500],
    street: true,
    walls: { start: 2570, end: 2820, transition: 30, narrowing: 2.5, stoneSide: -1 },
    elevation: [[0, 0], [500, 2], [1660, 8], [2380, 10], [2570, 11], [2830, 30],
      [3170, 35], [3650, 39], [4060, 27], [4600, 0], [6003, 0]],
  }, circuitPoints(f1Layouts.baku)),
];

export const defaultTrack = tracks[0];

export function trackPose(track, distance) {
  const position = lapDistance(track, distance) * track.centerline.length / track.length;
  const index = Math.floor(position);
  const ratio = position - index;
  const from = track.centerline[index % track.centerline.length];
  const to = track.centerline[(index + 1) % track.centerline.length];
  return {
    x: from.x + (to.x - from.x) * ratio,
    z: from.z + (to.z - from.z) * ratio,
    heading: from.heading + angleDelta(from.heading, to.heading) * ratio,
  };
}

export function trackCurvature(track, distance, radius = 10) {
  const before = trackPose(track, distance - radius).heading;
  const after = trackPose(track, distance + radius).heading;
  return angleDelta(before, after) / (2 * radius);
}

function smoothstep(ratio) {
  const t = Math.min(1, Math.max(0, ratio));
  return t * t * (3 - 2 * t);
}

export function trackElevation(track, distance) {
  if (!track.elevation) return 0;
  const location = lapDistance(track, distance);
  const index = track.elevation.findIndex(([end]) => end > location);
  const [start, low] = track.elevation[index - 1];
  const [end, high] = track.elevation[index];
  return low + (high - low) * smoothstep((location - start) / (end - start));
}

export function trackGrade(track, distance, radius = 4) {
  return (trackElevation(track, distance + radius) - trackElevation(track, distance - radius)) / (2 * radius);
}

function sectionAmount(section, location) {
  if (!section) return 0;
  return smoothstep(Math.min(location - section.start, section.end - location) / section.transition);
}

export function trackBank(track, distance) {
  return sectionAmount(track.banking, lapDistance(track, distance)) * (track.banking?.crossSlope ?? 0);
}

export function trackGrip(track, distance, bend = trackCurvature(track, distance, 15)) {
  return asphaltGrip - 30 * trackBank(track, distance) * Math.sign(bend);
}

export function trackRoadWidth(track, distance) {
  return track.roadHalfWidth - sectionAmount(track.walls, lapDistance(track, distance)) * (track.walls?.narrowing ?? 0);
}

export function hasTrackWalls(track, distance) {
  if (track.street) return true;
  const location = lapDistance(track, distance);
  return Boolean(track.walls && location >= track.walls.start && location < track.walls.end);
}

export function nextBrakingZone(track, distance) {
  const location = lapDistance(track, distance);
  const corner = track.brakingZones.find((zone) => zone.distance >= location) ?? track.brakingZones[0];
  if (!corner) return null;
  return { ...corner, ahead: lapDistance(track, corner.distance - location) };
}

export function boostStripAt(track, distance) {
  const strip = track.boostStrip;
  if (!strip) return null;
  const location = lapDistance(track, distance);
  if (location < strip.start || location >= strip.end) return null;
  const lap = Math.floor(distance / track.length);
  const side = lap % 2 === 0 ? 1 : -1;
  const halfWidth = trackRoadWidth(track, distance);
  return { lap, side, inner: .85, outer: halfWidth - .7 };
}

export function mapPoint(track, distance) {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const point = trackPose(track, distance);
  const width = maxX - minX;
  const height = maxZ - minZ;
  const x = point.x - (minX + maxX) / 2;
  const z = point.z - (minZ + maxZ) / 2;
  const rotate = height > width * 1.18;
  const scale = rotate ? Math.min(115 / height, 54 / width) : Math.min(115 / width, 54 / height);
  return rotate ? [68 + z * scale, 34 + x * scale] : [68 + x * scale, 34 - z * scale];
}

export function loadTrack() {
  try {
    const selected = localStorage.getItem(selectedTrackKey);
    return tracks.find((track) => track.id === selected) ?? defaultTrack;
  } catch {
    return defaultTrack;
  }
}

export function saveTrack(track) {
  try { localStorage.setItem(selectedTrackKey, track.id); } catch {}
}
