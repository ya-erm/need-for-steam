import { idleRpm, updateDrivetrain } from "./drivetrain.mjs?v=12.2";
import { boostStripAt, defaultTrack, hasTrackWalls, lapCount, trackCurvature, trackGrade, trackGrip, trackRoadWidth } from "./tracks.mjs?v=20";
import { createDriftScore, updateDriftScore } from "./drift.mjs?v=20";

export const maxSpeed = 70;
export const boostSpeed = 92;
export const nitroCapacity = 3.8;
const storageKey = "apex-dusk-circuit-best-v3";

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const mix = (from, to, ratio) => from + (to - from) * ratio;

export function createRun(track = defaultTrack, discipline = "time") {
  const driftScore = discipline === "drift" ? createDriftScore(track) : null;
  const laps = driftScore ? 1 : lapCount;
  return {
    track, discipline, driftScore, laps, raceLength: track.length * laps, finished: false,
    distance: 0, speed: 0, position: 0, steering: 0, lateralSpeed: 0, yaw: 0,
    time: 0, checkpoint: 0, splits: [], lapTimes: [], lapStartTime: 0, offRoad: false, throttle: 0, braking: 0, understeer: 0,
    nitro: nitroCapacity, nitroActive: false, boost: 0, stripBoost: 0, lastStripLap: -1,
    drifting: false, driftDirection: 0, driftAngle: 0, driftLocked: false,
    driftCarry: 0, tireSlip: 0,
    rpm: idleRpm, gear: 1, shiftTimer: 0, shiftDirection: 0,
  };
}

function updateSlide(run, input, dt, boosting) {
  const challenge = Boolean(run.driftScore);
  const steer = run.steering;
  const initiationSpeed = challenge ? 12 : 15;
  const canSlide = !run.offRoad && run.speed >= initiationSpeed - (run.driftDirection ? 2 : 0);
  const brakeTurn = input.brake > (challenge ? .65 : .72) && run.speed >= (challenge ? 19 : 23);
  const requested = input.drift || brakeTurn;
  const throttleHoldsSlide = input.gas > .26 && input.brake < .25;
  if (!requested) run.driftLocked = false;
  else if (boosting) run.driftLocked = true;
  if (requested && !run.driftDirection && !run.driftLocked && canSlide && Math.abs(steer) > (challenge ? .12 : .15)) {
    run.driftDirection = Math.sign(steer);
  }
  if (run.driftDirection) {
    const steerIntoSlide = steer * run.driftDirection;
    const correcting = clamp((-steerIntoSlide - .16) / .47, 0, 1);
    const recovering = boosting || correcting > .92 || !canSlide;
    if (requested && recovering) run.driftLocked = true;
    const holdingSlide = requested && canSlide && !run.driftLocked;
    if (recovering || !throttleHoldsSlide) run.driftCarry = 0;
    else if (holdingSlide) run.driftCarry = challenge ? 3.15 : 2.2;
    else run.driftCarry = Math.max(0, run.driftCarry - dt);
    const baseAngle = input.drift ? 1.12 : .84;
    const carrying = run.driftCarry > 0;
    const carriedAngle = (challenge ? .82 : .73) * Math.min(1, run.driftCarry / .45);
    const targetAngle = (holdingSlide ? baseAngle : carriedAngle) * (1 - correcting);
    const response = targetAngle > run.driftAngle ? 6.8 :
      (holdingSlide || carrying ? 3.2 : 5.7) + correcting * 4 + (boosting ? 5 : 0) + (canSlide ? 0 : 3.2);
    run.driftAngle = mix(run.driftAngle, targetAngle, 1 - Math.exp(-response * dt));
    if (targetAngle < .06 && run.driftAngle < .075) {
      run.driftAngle = 0;
      run.driftDirection = 0;
      run.driftCarry = 0;
    }
  }
  run.drifting = canSlide && run.driftAngle > .29;
}

export function drive(run, input, dt) {
  const { track } = run;
  const { checkpoints } = track;
  const { raceLength } = run;
  const previousDistance = run.distance;
  const roadHalfWidth = trackRoadWidth(track, previousDistance);
  const previousTime = run.time;
  run.offRoad = Math.abs(run.position) > roadHalfWidth - 0.28;
  run.steering = mix(run.steering, input.steer, 1 - Math.exp(-17 * dt));
  run.braking = input.brake;
  const boosting = Boolean(input.nitro && !run.offRoad && input.brake < .1 && run.speed > 7 && run.nitro > 0);
  run.nitroActive = boosting;
  updateSlide(run, input, dt, boosting);
  run.stripBoost = Math.max(0, run.stripBoost - dt);
  const strip = !run.driftScore && !run.offRoad && run.speed > 5 && boostStripAt(track, run.distance);
  if (strip && strip.lap !== run.lastStripLap && run.position * strip.side >= strip.inner && run.position * strip.side <= strip.outer) {
    run.lastStripLap = strip.lap;
    run.stripBoost = 1.15;
  }
  const stripBoosting = run.stripBoost > 0 && !run.offRoad && input.brake < .18;
  const assisted = boosting || stripBoosting;
  const nitroRate = boosting ? (stripBoosting ? 0 : -1) : run.drifting ? .62 : 0;
  run.nitro = clamp(run.nitro + dt * nitroRate, 0, nitroCapacity);
  run.boost = mix(run.boost, Number(Boolean(assisted)), 1 - Math.exp(-(assisted ? 10 : 6) * dt));
  run.throttle = Math.max(input.gas, Number(Boolean(boosting)));
  const speedRatio = run.speed / maxSpeed;
  const slide = clamp(run.driftAngle / 1.12, 0, 1);
  const bend = trackCurvature(track, run.distance, 15);
  const grip = trackGrip(track, previousDistance, bend) * mix(1, .85, slide);
  const overload = clamp((Math.abs(bend) * run.speed ** 2 / grip - 1) / .86, 0, 1);
  const recovery = input.brake > .16 ? 7 : 3.2;
  run.understeer = mix(run.understeer, overload, 1 - Math.exp(-(overload > run.understeer ? 9 : recovery) * dt));
  const shiftingUp = run.shiftTimer > 0 && run.shiftDirection > 0;
  const driveTorque = run.throttle * (14 - 8.5 * Math.min(speedRatio, 1)) * (shiftingUp ? .22 : 1);
  const acceleration = driveTorque + (boosting ? mix(17, 9.5, slide) : stripBoosting ? 13 : 0);
  const overspeedDrag = assisted ? 0 : Math.max(0, run.speed - maxSpeed) * .75;
  const edgeDepth = Math.max(0, Math.abs(run.position) - roadHalfWidth);
  const shoulderDrag = run.offRoad ? run.speed * (.23 + .60 * Math.min(edgeDepth / 1.6, 1)) : 0;
  const resistance = 1.15 + 3.8 * speedRatio ** 2 + shoulderDrag + 9 * overload ** 2 + 9.81 * trackGrade(track, previousDistance);
  const handbrake = input.drift && !boosting && run.speed > 4 ? (run.driftDirection ? 2.5 : 8) : 0;
  const speedLimit = assisted || run.speed > maxSpeed ? boostSpeed : maxSpeed;
  run.speed = clamp(run.speed + (acceleration - input.brake * 27 - resistance - handbrake - overspeedDrag) * dt, 0, speedLimit);
  const curveLoad = bend * run.speed ** 2;
  const maxPush = run.speed * mix(.16, .43, overload);
  const curvePull = clamp(curveLoad * .26, -maxPush, maxPush);
  const steeringGrip = mix(.255, run.driftScore ? .215 : .19, slide) *
    (1 - run.understeer * mix(.52, run.driftScore ? .30 : .43, slide));
  const slipVelocity = run.driftDirection * slide * run.speed * (run.driftScore ? .022 : .029);
  const lateralTarget = run.steering * run.speed * steeringGrip + slipVelocity - curvePull;
  const rearGrip = !run.driftLocked && (input.drift || input.brake > .72 || run.driftCarry > 0) ? 4.5 : 10.2;
  const lateralResponse = boosting ? 15 : mix(15, rearGrip, slide);
  run.lateralSpeed = mix(run.lateralSpeed, lateralTarget, 1 - Math.exp(-lateralResponse * dt));
  run.position = clamp(run.position + run.lateralSpeed * dt, -13, 13);
  const movement = run.speed * (1 - slide * .12) * dt;
  run.distance = previousDistance + movement;
  const nextWidth = trackRoadWidth(track, run.distance);
  const wallLimit = nextWidth + .18;
  if (hasTrackWalls(track, run.distance) && Math.abs(run.position) > wallLimit) {
    const side = Math.sign(run.position);
    const impact = Math.max(0, run.lateralSpeed * side);
    run.position = side * wallLimit;
    run.lateralSpeed -= side * impact * 1.3;
    run.speed = Math.max(0, run.speed - impact * .48);
  }
  if (Math.abs(run.position) === 13 && Math.sign(run.position) === Math.sign(run.lateralSpeed)) run.lateralSpeed = 0;
  run.offRoad = Math.abs(run.position) > nextWidth - .28;
  run.yaw = run.driftDirection * run.driftAngle + run.steering * (1 - slide) * .17 * Math.min(run.speed / 10, 1);
  const brakeSlip = clamp((input.brake - .45) * run.speed / 32, 0, .66);
  const tractionSlip = Math.max(brakeSlip, slide * .92, overload * .46);
  run.tireSlip = mix(run.tireSlip, tractionSlip, 1 - Math.exp(-12 * dt));
  updateDrivetrain(run, dt);
  if (run.finished) return;

  run.time += dt;
  const next = checkpoints[run.checkpoint];
  if (run.distance >= next && movement > 0) {
    const crossingTime = previousTime + dt * (next - previousDistance) / movement;
    run.splits.push(crossingTime);
    run.checkpoint += 1;
    if (run.checkpoint % track.sectors === 0) {
      run.lapTimes.push(crossingTime - run.lapStartTime);
      run.lapStartTime = crossingTime;
    }
    if (next === raceLength) {
      run.time = crossingTime;
      run.finished = true;
    }
  }
  if (run.driftScore) updateDriftScore(run, run.time - previousTime);
}

export function clock(time) {
  const hundredths = Math.round(time * 100);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(Math.floor(hundredths / 6000))}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
}

function recordKey(track) {
  return `${storageKey}-${track.id}`;
}

export function loadBest(track) {
  try {
    const record = JSON.parse(localStorage.getItem(recordKey(track)));
    if (record?.splits?.length === track.checkpoints.length && record.splits.every(
      (time, index) => Number.isFinite(time) && time > (record.splits[index - 1] ?? 0),
    )) return record;
  } catch {
    // A race can still be played when browser storage is restricted.
  }
  return null;
}

export function saveBest(track, splits, replay) {
  const best = { splits: [...splits] };
  if (replay) best.replay = [...replay];
  try { localStorage.setItem(recordKey(track), JSON.stringify(best)); }
  catch {
    try { localStorage.setItem(recordKey(track), JSON.stringify({ splits: best.splits })); } catch {}
  }
  return best;
}

export function axis(value = 0) {
  return Math.sign(value) * clamp((Math.abs(value) - .12) / .88, 0, 1);
}
