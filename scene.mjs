import { clamp, mix } from "./race.mjs?v=20";
import { createEffects, drawSpeedLines } from "./effects.mjs?v=20";
import { drawCar } from "./car.mjs?v=12.2";
import { environments } from "./environments.mjs?v=20";
import {
  angleDelta, boostStripAt, hasTrackWalls, lapDistance, trackBank,
  trackCurvature, trackElevation, trackGrade, trackPose, trackRoadWidth,
} from "./tracks.mjs?v=20";
import { driftZoneAt } from "./drift.mjs?v=20";
import { defaultTune } from "./garage.mjs?v=12.2";
import { defaultGarageView, easeRaceView, neutralRaceView } from "./camera-input.mjs?v=20";

const viewDistance = 1200;
const segmentLength = 8;
const normalLens = { back: 19, height: 4.2, focal: 1.12 };
const nitroLens = { back: 22.4, height: 4.58, focal: .976 };

function randomSeed(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function shape(ctx, color, points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(...points[index]);
  ctx.closePath();
  ctx.fill();
}

function skyline(ctx, width, horizon, anchors, detail, color, seed) {
  const random = randomSeed(seed);
  const points = [[-18, horizon]];
  for (let index = 1; index < anchors.length; index += 1) {
    const [left, base] = anchors[index - 1];
    const [right, peak] = anchors[index];
    for (let step = 0; step < 5; step += 1) {
      const ratio = step / 5;
      points.push([width * (left + (right - left) * ratio), horizon * (base + (peak - base) * ratio) - detail * random()]);
    }
  }
  points.push([width + 18, horizon], [width + 18, horizon + 16], [-18, horizon + 16]);
  shape(ctx, color, points);
}

function makeSky(width, height, horizon, theme) {
  const sky = document.createElement("canvas");
  sky.width = width;
  sky.height = Math.ceil(horizon + 2);
  const ctx = sky.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, horizon);
  [0, .38, .76, 1].forEach((stop, index) => gradient.addColorStop(stop, theme.sky[index]));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, sky.height);

  const { moon } = theme;
  const sunX = width * moon.x;
  const sunY = height * moon.y;
  const radius = Math.min(height * moon.size, width * .23);
  const glow = ctx.createRadialGradient(sunX, sunY, radius * .15, sunX, sunY, radius * 2.4);
  [0, .55, 1].forEach((stop, index) => glow.addColorStop(stop, moon.glow[index]));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, sky.height);
  ctx.save();
  ctx.beginPath();
  ctx.arc(sunX, sunY, radius, 0, Math.PI * 2);
  ctx.clip();
  const sun = ctx.createLinearGradient(0, sunY - radius, 0, sunY + radius);
  [0, .46, 1].forEach((stop, index) => sun.addColorStop(stop, moon.colors[index]));
  ctx.fillStyle = sun;
  ctx.fillRect(sunX - radius, sunY - radius, 2 * radius, 2 * radius);
  ctx.fillStyle = moon.bands;
  for (let index = 0; index < 12; index += 1) {
    const y = sunY + radius * (index * .095 - .4);
    ctx.fillRect(sunX - radius, y, radius * 2, 1 + index * .11);
  }
  ctx.restore();

  const stars = randomSeed(710);
  ctx.fillStyle = "#ffdab227";
  for (let index = 0; index < 68; index += 1) {
    const x = stars() * width;
    const y = stars() * horizon * .54;
    if (Math.hypot(x - sunX, y - sunY) > radius + 4) ctx.fillRect(x, y, 1 + stars(), 1);
  }
  return sky;
}

function makeMountains(width, height, horizon, theme) {
  const layers = [
    { points: [[0,.70],[.08,.61],[.17,.73],[.25,.84],[.34,.76],[.46,.92],[.54,.84],[.63,.93],[.73,.79],[.80,.70],[.87,.76],[.93,.61],[1,.65]], seed: 331, detail: .014, pan: .009 },
    { points: [[0,.54],[.06,.53],[.08,.62],[.16,.60],[.22,.78],[.26,.78],[.32,.90],[.43,.93],[.52,.86],[.63,.95],[.72,.92],[.82,.81],[.88,.85],[.92,.76],[.98,.70],[1,.74]], seed: 511, detail: .019, pan: .020 },
    { points: [[0,.59],[.04,.64],[.08,.66],[.12,.66],[.15,.85],[.21,.88],[.26,.99],[.40,1],[.49,.97],[.58,1],[.67,.96],[.74,.90],[.79,.94],[.86,.75],[.91,.73],[.95,.78],[1,.62]], seed: 235, detail: .014, pan: .037 },
  ];
  return layers.map((layer, index) => {
    const image = document.createElement("canvas");
    image.width = width;
    image.height = Math.ceil(horizon + 2);
    const peaks = layer.points.map(([x, y]) => [x, 1 - (1 - y) * theme.relief]);
    skyline(image.getContext("2d"), width, horizon, peaks, height * layer.detail * theme.relief, theme.mountains[index], layer.seed);
    return { image, pan: layer.pan };
  });
}

export function updateCamera(camera, track, distance, position, boost, dt, reset = false) {
  const tangent = trackPose(track, distance).heading;
  const lookahead = trackPose(track, distance + 30).heading;
  const targetHeading = tangent + angleDelta(tangent, lookahead) * .28;
  const targetSide = clamp(position * .46, -4.1, 4.1);
  const targetGrade = trackGrade(track, distance + 7, 27);
  if (reset) {
    camera.heading = targetHeading;
    camera.side = targetSide;
    camera.pan = 0;
    camera.boost = 0;
    camera.grade = targetGrade;
  }
  const headingDelta = angleDelta(camera.heading, targetHeading) * (1 - Math.exp(-5.3 * dt));
  camera.heading += clamp(headingDelta, -.94 * dt, .94 * dt);
  camera.side = mix(camera.side, targetSide, 1 - Math.exp(-5.3 * dt));
  camera.grade = mix(camera.grade, targetGrade, 1 - Math.exp(-3.1 * dt));
  const lapPhase = lapDistance(track, distance) / track.length * Math.PI * 2;
  const trackPan = clamp(angleDelta(camera.heading, tangent) * 1.4 + Math.sin(lapPhase) * .32, -1, 1);
  camera.pan = mix(camera.pan, trackPan, 1 - Math.exp(-2.2 * dt));
  camera.boost = mix(camera.boost, boost, 1 - Math.exp(-(boost > camera.boost ? 9 : 5) * dt));
}

export function cameraLens(boost) {
  return {
    back: mix(normalLens.back, nitroLens.back, boost),
    height: mix(normalLens.height, nitroLens.height, boost),
    focal: mix(normalLens.focal, nitroLens.focal, boost),
  };
}

function makeGrain() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 144;
  const ctx = tile.getContext("2d");
  const pixels = ctx.createImageData(tile.width, tile.height);
  const random = randomSeed(118);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const color = random() > .53 ? 255 : 0;
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = color;
    pixels.data[index + 3] = random() * 25;
  }
  ctx.putImageData(pixels, 0, 0);
  return tile;
}

function ground(point, lane, height = 0) {
  return [point.x + lane * point.scale, point.y - (point.bank * lane + height) * point.scale];
}

function strip(ctx, color, near, far, left, right, farLeft = left, farRight = right) {
  const [nearX, nearY] = ground(near, left);
  const [farX, farY] = ground(far, farLeft);
  const [farRightX, farRightY] = ground(far, farRight);
  const [nearRightX, nearRightY] = ground(near, right);
  shape(ctx, color, [
    [nearX, nearY + .6], [farX, farY - .2],
    [farRightX, farRightY - .2], [nearRightX, nearRightY + .6],
  ]);
}

function drawWalls(ctx, near, far, number) {
  for (const side of [-1, 1]) {
    const nearLane = (near.halfWidth + .8) * side;
    const farLane = (far.halfWidth + .8) * side;
    shape(ctx, number % 2 ? "#4f435a" : "#67536a", [
      ground(near, nearLane), ground(far, farLane),
      ground(far, farLane, 1.16), ground(near, nearLane, 1.16),
    ]);
    shape(ctx, number % 2 ? "#da99a2" : "#f6d4bb", [
      ground(near, nearLane, 1.04), ground(far, farLane, 1.04),
      ground(far, farLane, 1.16), ground(near, nearLane, 1.16),
    ]);
  }
}

function scenery(ctx, point, number, width, height, track, theme) {
  const random = randomSeed(number + 901);
  for (const side of [-1, 1]) {
    const lane = side * (point.halfWidth + 4 + random() * 29);
    const [x, y] = ground(point, lane);
    const size = point.scale * (1.4 + random() * 7);
    if (x + size < 0 || x - size > width || y > height + size || size < 1) continue;
    if (track.theme === "port") {
      if (number % 6 === 0) {
        const pole = size * 2.2;
        ctx.fillStyle = "#392f48";
        ctx.fillRect(x - size * .065, y - pole, size * .13, pole);
        ctx.fillRect(x - size * .32, y - pole, size * .64, size * .10);
        ctx.fillStyle = "#ffe4b2";
        ctx.fillRect(x - size * .34, y - pole, size * .24, size * .10);
        ctx.fillStyle = "#f4b4c9";
        ctx.fillRect(x + size * .10, y - pole, size * .24, size * .10);
      } else {
        const deck = number % 4 === 0 ? 1.18 : .62;
        const paint = number % 3 === 0 ? "#714762" : "#40636f";
        shape(ctx, paint, [[x - size,y],[x - size,y - size*deck],[x + size*.59,y - size*deck],[x + size*.59,y]]);
        shape(ctx, "#302d47", [[x + size*.59,y],[x + size*.59,y - size*deck],[x + size,y - size*(deck + .21)],[x + size,y - size*.12]]);
        shape(ctx, "#887293", [[x - size,y - size*deck],[x - size*.58,y - size*(deck + .21)],
          [x + size,y - size*(deck + .21)],[x + size*.59,y - size*deck]]);
        ctx.fillStyle = "#171b2e68";
        for (const rib of [-.78, -.46, -.14, .18, .46]) {
          ctx.fillRect(x + size * rib, y - size * (deck - .08), size * .045, size * (deck - .12));
        }
      }
    } else if (track.theme === "forest" && number % 5 !== 0) {
      ctx.fillStyle = "#263237";
      ctx.fillRect(x - size * .075, y - size * .5, size * .15, size * .5);
      shape(ctx, "#152f38", [[x,y - size*2.35],[x + size*.48,y - size*1.35],[x + size*.34,y - size*1.38],
        [x + size*.74,y - size*.76],[x + size*.53,y - size*.82],[x + size*.91,y - size*.29],[x - size*.81,y - size*.31],
        [x - size*.50,y - size*.87],[x - size*.69,y - size*.81],[x - size*.33,y - size*1.42],[x - size*.45,y - size*1.39]]);
      shape(ctx, "#264550", [[x,y - size*2.35],[x - size*.45,y - size*1.39],[x - size*.33,y - size*1.42],
        [x - size*.69,y - size*.81],[x - size*.50,y - size*.87],[x - size*.81,y - size*.31],[x - size*.09,y - size*.43]]);
    } else if (track.theme === "salt" && number % 5 !== 0) {
      shape(ctx, "#a4aac0", [[x - size,y],[x - size*.52,y - size*.13],[x + size*.07,y - size*.09],[x + size*.7,y - size*.17],[x + size,y]]);
      shape(ctx, "#78849d", [[x - size*.52,y - size*.13],[x + size*.07,y - size*.09],[x + size*.7,y - size*.17],[x + size*.31,y - size*.05]]);
    } else if (number % 5 === 0) {
      shape(ctx, theme.rocks[0], [[x - size,y],[x - .77*size,y - .58*size],[x - .08*size,y - .85*size],[x + .55*size,y - .65*size],[x + size,y]]);
      shape(ctx, theme.rocks[1], [[x - size,y],[x - .77*size,y - .58*size],[x - .08*size,y - .85*size],[x + .05*size,y - .49*size],[x + .72*size,y]]);
      shape(ctx, theme.rocks[2], [[x - .77*size,y - .58*size],[x - .08*size,y - .85*size],[x + .55*size,y - .65*size],[x + .05*size,y - .49*size]]);
    } else {
      shape(ctx, "#332638", [[x - size,y],[x - .54*size,y - .23*size],[x - .35*size,y - .19*size],[x - .22*size,y - .4*size],[x,y - .21*size],[x + .66*size,y - .1*size],[x + size,y]]);
    }
  }
}

function drawBoostChevrons(ctx, near, far, left, right) {
  const middle = (left + right) * .5;
  const shoulder = (right - left) * .19;
  shape(ctx, "#f2a96799", [
    [near.x + left * near.scale, near.y],
    [far.x + middle * far.scale, far.y],
    [near.x + right * near.scale, near.y],
    [near.x + (middle + shoulder) * near.scale, near.y],
    [far.x + middle * far.scale, far.y + Math.max(.7, (near.y - far.y) * .46)],
    [near.x + (middle - shoulder) * near.scale, near.y],
  ]);
}

function drawTunnel(ctx, near, far, laneWidth, number) {
  const wall = laneWidth + 2.0;
  const ceiling = 7.3;
  const top = (point, side) => [point.x + side * wall * point.scale, point.y - ceiling * point.scale];
  const ground = (point, side) => [point.x + side * wall * point.scale, point.y];
  shape(ctx, number % 2 ? "#242139" : "#28243e", [top(near, -1), top(far, -1), top(far, 1), top(near, 1)]);
  for (const side of [-1, 1]) {
    shape(ctx, side < 0 ? "#3d3650" : "#45394f", [ground(near, side), ground(far, side), top(far, side), top(near, side)]);
    const light = (point, height) => [point.x + side * wall * point.scale, point.y - height * point.scale];
    shape(ctx, "#86d9df", [light(near, 1.8), light(far, 1.8), light(far, 1.91), light(near, 1.91)]);
  }
  if (number % 4 === 0) {
    shape(ctx, "#fee0d6", [
      top(near, -.64), top(near, .64),
      [top(near, .64)[0], top(near, .64)[1] + .15 * near.scale],
      [top(near, -.64)[0], top(near, -.64)[1] + .15 * near.scale],
    ]);
  }
}

function roadPost(ctx, point, side, roadHalfWidth, theme) {
  const [x, y] = ground(point, side * (roadHalfWidth + 1.18));
  const scale = point.scale;
  ctx.fillStyle = "#392838";
  ctx.fillRect(x - scale * .1, y - scale * .98, scale * .2, scale);
  ctx.fillStyle = theme.posts[side < 0 ? 0 : 1];
  ctx.fillRect(x - scale * .11, y - scale * .96, scale * .22, scale * .26);
}

function brakingBoard(ctx, point, roadHalfWidth, { label, side }) {
  const [x, y] = ground(point, side * (roadHalfWidth + 2.05));
  const scale = point.scale;
  ctx.fillStyle = "#3e3542";
  ctx.fillRect(x - .72 * scale, y - 1.85 * scale, .16 * scale, 1.85 * scale);
  ctx.fillRect(x + .56 * scale, y - 1.85 * scale, .16 * scale, 1.85 * scale);
  ctx.fillStyle = "#f4e3d4";
  ctx.fillRect(x - 1.12 * scale, y - 2.38 * scale, 2.24 * scale, 1.01 * scale);
  ctx.fillStyle = "#e27260";
  ctx.fillRect(x - 1.12 * scale, y - 2.38 * scale, .18 * scale, 1.01 * scale);
  if (scale < 5) return;
  ctx.fillStyle = "#242332";
  ctx.font = `800 ${scale * .73}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(label), x + .08 * scale, y - 1.86 * scale);
}

export function createScene(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  let sky, mountains, grain, width, height, horizon, overscan, lastTheme;
  let lastRun, lastMenu;
  const grainTile = makeGrain();
  const effects = createEffects();
  const camera = { heading: 0, side: 0, pan: 0, boost: 0, grade: 0 };
  const manual = { ...neutralRaceView };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function resize(theme) {
    const nextWidth = Math.max(1, Math.round(canvas.clientWidth));
    const nextHeight = Math.max(1, Math.round(canvas.clientHeight));
    if (width === nextWidth && height === nextHeight && theme === lastTheme) return;
    lastTheme = theme;
    width = nextWidth;
    height = nextHeight;
    const density = Math.min(1.5, window.devicePixelRatio || 1, 1700 / width);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    horizon = height * .49;
    overscan = Math.ceil(width * .049);
    sky = makeSky(width + overscan * 2, height, horizon, theme);
    mountains = makeMountains(sky.width, height, horizon, theme);
    grain = ctx.createPattern(grainTile, "repeat");
  }

  function draw(run, showMenu, dt, tune = defaultTune, garageView = null, raceView = neutralRaceView) {
    const { track } = run;
    const theme = environments[track.theme];
    resize(theme);
    if (garageView !== null) {
      const wide = width >= 820 && width / height >= 1.25;
      ctx.fillStyle = "#282b3a";
      ctx.fillRect(0, 0, width, height);
      const center = width * (wide ? .73 : .5);
      const y = height * (wide ? .61 : .39);
      const radius = Math.min(width * (wide ? .2 : .37), height * .255) / garageView.distance;
      ctx.fillStyle = "#393d4b";
      ctx.strokeStyle = "#c38b76";
      ctx.beginPath();
      ctx.ellipse(center, y + radius * .12, radius, radius * (.15 + garageView.elevation * .36), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawCar(ctx, center, y, radius / 126, { yaw: Math.sin(defaultGarageView.azimuth - garageView.azimuth + .34) * .75,
        braking: 0, boost: 0, tune }, 0);
      return false;
    }
    const { distance } = run;
    const reset = run !== lastRun || showMenu !== lastMenu;
    easeRaceView(manual, raceView, dt, reset);
    if (reset) effects.reset();
    lastRun = run;
    lastMenu = showMenu;
    const boost = reducedMotion.matches ? 0 : run.boost * (showMenu ? .45 : 1);
    updateCamera(camera, track, distance, run.position, boost, dt, reset);
    const lens = cameraLens(camera.boost);
    const cameraDistance = distance - lens.back;
    const cameraElevation = trackElevation(track, cameraDistance) + lens.height;
    const base = trackPose(track, cameraDistance);
    const heading = base.heading + clamp(angleDelta(base.heading, camera.heading), -.33, .33);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    effects.update(run, dt);
    const center = width * (showMenu ? .67 : .5 - manual.yaw * .13);
    const focal = height * lens.focal * (1 + manual.zoom * .15);
    const viewHorizon = horizon + height * manual.pitch * .085;
    const project = (point, lane = 0, vertical = 0) => {
      const depth = point - cameraDistance;
      const scale = focal / depth;
      const pose = trackPose(track, point);
      const curve = (pose.x - base.x) * cos - (pose.z - base.z) * sin;
      // Distant bends have less influence on the vanishing point than roadside geometry.
      const visibleCurve = curve / (1 + (depth / 165) ** 1.3);
      const bank = trackBank(track, point);
      const rise = cameraElevation - trackElevation(track, point) + camera.grade * depth;
      return {
        x: center + (visibleCurve - camera.side + lane) * scale,
        y: viewHorizon + (rise - vertical - bank * lane) * scale,
        scale, bank, halfWidth: trackRoadWidth(track, point),
      };
    };
    ctx.fillStyle = theme.roads[1].dirt;
    ctx.fillRect(0, horizon, width, height - horizon);
    ctx.drawImage(sky, -overscan + camera.pan * width * .004, 0);
    for (const layer of mountains) ctx.drawImage(layer.image, -overscan + camera.pan * width * layer.pan, 0);
    const first = cameraDistance + 5;
    const last = segmentStart(cameraDistance + viewDistance);
    const visibleSegments = [];
    const visibleByDistance = new Map();
    let crest = height;
    let near = project(first);
    function segmentStart(point) {
      const lapStart = Math.floor(point / track.length) * track.length;
      return lapStart + Math.floor((point - lapStart) / segmentLength) * segmentLength;
    }
    // Clip the far side of a hill against the road already visible in front of it.
    let z = segmentStart(first);
    while (z < last) {
      const lapEnd = (Math.floor(z / track.length) + 1) * track.length;
      const end = Math.min(z + segmentLength, lapEnd);
      const far = project(end);
      const cutoff = Math.min(near.y, crest);
      if (far.y < cutoff - .001) {
        const ratio = (near.y - cutoff) / (near.y - far.y);
        const clipped = {
          x: mix(near.x, far.x, ratio), y: cutoff, scale: mix(near.scale, far.scale, ratio),
          bank: mix(near.bank, far.bank, ratio), halfWidth: mix(near.halfWidth, far.halfWidth, ratio),
        };
        const props = z >= first && ratio === 0;
        visibleSegments.push({ z, middle: (z + end) / 2, near: clipped, far, props });
        visibleByDistance.set(z, cutoff);
        crest = far.y;
      }
      near = far;
      z = end;
    }
    for (let index = visibleSegments.length - 1; index >= 0; index -= 1) {
      const { z, middle, near, far, props } = visibleSegments[index];
      const roadHalfWidth = near.halfWidth;
      const farWidth = far.halfWidth;
      const location = lapDistance(track, z);
      const number = location / segmentLength;
      const colors = theme.roads[number % 2];
      const bend = trackCurvature(track, middle, 15);
      const corner = Math.abs(bend) > .0085;
      const driftZone = run.driftScore && !showMenu && driftZoneAt(track, run.driftScore.zones, middle);
      const tunnel = track.tunnel && location >= track.tunnel.start && location < track.tunnel.end;
      const walls = hasTrackWalls(track, z);
      const boostLane = !run.driftScore && boostStripAt(track, z);
      ctx.fillStyle = colors.dirt;
      ctx.fillRect(0, far.y, width, near.y - far.y + .65);
      strip(ctx, colors.gravel, near, far, -roadHalfWidth - 1, roadHalfWidth + 1, -farWidth - 1, farWidth + 1);
      strip(ctx, colors.curb, near, far, -roadHalfWidth - .38, roadHalfWidth + .38, -farWidth - .38, farWidth + .38);
      strip(ctx, colors.road, near, far, -roadHalfWidth, roadHalfWidth, -farWidth, farWidth);
      if (corner) {
        const side = Math.sign(bend);
        const inner = side * roadHalfWidth;
        const outer = -inner;
        const runoff = outer - side * 2.65;
        const shift = side * (farWidth - roadHalfWidth);
        if (!walls) strip(ctx, colors.gravel, near, far, Math.min(outer, runoff), Math.max(outer, runoff),
          Math.min(outer, runoff) - shift, Math.max(outer, runoff) - shift);
        strip(ctx, number % 2 ? "#f8dfca" : "#df644f", near, far, inner - .37, inner + .37, inner - .37 + shift, inner + .37 + shift);
      }
      if (driftZone) {
        const inner = roadHalfWidth + .5;
        const outer = roadHalfWidth + .85;
        const paint = number % 2 ? "#69aeae" : "#b9f4e3";
        strip(ctx, paint, near, far, -outer, -inner, -farWidth - .85, -farWidth - .5);
        strip(ctx, paint, near, far, inner, outer, farWidth + .5, farWidth + .85);
      }
      for (const side of [-1, 1]) {
        const edge = (roadHalfWidth - .27) * side;
        const farEdge = (farWidth - .27) * side;
        strip(ctx, theme.edge, near, far, edge - .065, edge + .065, farEdge - .065, farEdge + .065);
      }
      if (number % 4 < 2) strip(ctx, theme.center, near, far, -.075, .075);
      if (boostLane) {
        const left = Math.min(boostLane.side * boostLane.inner, boostLane.side * boostLane.outer);
        const right = Math.max(boostLane.side * boostLane.inner, boostLane.side * boostLane.outer);
        strip(ctx, "#b572416b", near, far, left, right);
        if (number % 2 === 0) drawBoostChevrons(ctx, near, far, left, right);
      }
      if (location === 0 && props) {
        for (let index = 0; index < 12; index += 1) {
          const left = -roadHalfWidth + (2 * roadHalfWidth * index / 12);
          const right = left + roadHalfWidth / 6;
          strip(ctx, index % 2 ? "#f5d6be" : "#221d2b", project(z + 1.9), far, left, right);
          strip(ctx, index % 2 ? "#221d2b" : "#f5d6be", near, project(z + 1.9), left, right);
        }
      }
      if (!tunnel && !walls && props && number % 3 === 0) {
        roadPost(ctx, near, -1, roadHalfWidth, theme);
        roadPost(ctx, near, 1, roadHalfWidth, theme);
      }
      const board = track.brakingBoards.get(location);
      if (board && props) brakingBoard(ctx, near, roadHalfWidth, board);
      if (tunnel) drawTunnel(ctx, near, far, roadHalfWidth, number);
      else if (walls) drawWalls(ctx, near, far, number);
      else if (props && number % 2 === 0) scenery(ctx, near, number, width, height, track, theme);
    }
    const effectsProject = (point, lane, vertical) => {
      if (point < first) return null;
      const cutoff = visibleByDistance.get(segmentStart(point));
      if (cutoff === undefined || project(point).y > cutoff + 1) return null;
      return project(point, lane, vertical);
    };
    effects.drawTracks(ctx, effectsProject);
    effects.drawSmoke(ctx, effectsProject);
    drawSpeedLines(ctx, width, height, camera.boost, distance);
    const car = project(distance, run.position);
    const carScale = height * (showMenu ? .00155 : .00102 * (1 - .105 * camera.boost) * (1 + manual.zoom * .15));
    const ghost = showMenu ? null : run.ghostCar;
    const ghostPosition = ghost && run.time > .18 && ghost.distance > distance - 7 && ghost.distance < distance + 280 &&
      effectsProject(ghost.distance, ghost.position, 0);
    if (ghostPosition) {
      const position = ghostPosition;
      const size = position.scale / car.scale;
      ctx.save();
      ctx.globalAlpha = .44 * clamp((ghost.distance - distance + 7) / 5, 0, 1);
      drawCar(ctx, position.x, position.y + height * .11 * size, carScale * size, ghost, 0);
      ctx.restore();
    }
    const bounce = showMenu ? 0 : Math.sin(run.distance * .22) * Math.min(1.4, run.speed / 28);
    drawCar(ctx, car.x, car.y + height * (showMenu ? .1 : .11) + bounce, carScale, { ...run, tune }, Math.sin(distance * .4) ** 2);
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, width, height);
  }

  return { draw };
}
