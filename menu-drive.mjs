import { clamp, mix } from "./race.mjs?v=20";
import { trackCurvature } from "./tracks.mjs?v=20";

export function createMenuDrive(track) {
  const firstBend = track.brakingZones[0]?.distance ?? 0;
  const still = {
    track, distance: Math.max(55, firstBend - 210), position: 0, speed: 0, yaw: 0,
    driftAngle: 0, driftDirection: 0, steering: 0, tireSlip: 0, lateralSpeed: 0,
    boost: 0, braking: 0, offRoad: false,
  };
  const run = { ...still, speed: 22 };
  let action = null;
  let remaining = 0;
  let cooldown = .7;
  let direction = 0;

  function update(dt) {
    if (!dt) return;
    const bend = trackCurvature(track, run.distance, 13);
    const nextBend = trackCurvature(track, run.distance + 12, 13);
    const furtherBend = trackCurvature(track, run.distance + 38, 13);
    const isStraight = Math.max(Math.abs(bend), Math.abs(nextBend), Math.abs(furtherBend)) < .0038;
    const curveDirection = Math.sign(bend);
    const canDrift = Math.abs(bend) > .0065 && curveDirection * nextBend > .004;
    remaining -= dt;
    cooldown -= dt;

    if (action === "drift" && (remaining <= 0 || direction * bend < .0035)) {
      action = null;
      cooldown = 2.3;
    } else if (action === "boost" && (remaining <= 0 || !isStraight)) {
      action = null;
      cooldown = 2.6;
    }
    if (!action && cooldown <= 0) {
      if (canDrift) {
        action = "drift";
        direction = curveDirection;
        remaining = 1.15;
      } else if (isStraight) {
        action = "boost";
        remaining = .95;
      }
    }

    const drifting = action === "drift";
    const turnAngle = .33 + .24 * clamp(Math.abs(bend) / .026, 0, 1);
    const response = 1 - Math.exp(-7 * dt);
    const previousPosition = run.position;
    run.yaw = mix(run.yaw, drifting ? direction * turnAngle : 0, response);
    run.driftAngle = Math.abs(run.yaw);
    run.driftDirection = Math.sign(run.yaw);
    run.tireSlip = clamp(run.driftAngle * 1.6, 0, 1);
    run.steering = mix(run.steering, drifting ? -.48 * direction : clamp(bend * 26, -.4, .4), response);
    run.position = mix(run.position, drifting ? -.83 * direction : 0, 1 - Math.exp(-4.2 * dt));
    run.lateralSpeed = (run.position - previousPosition) / dt;
    run.boost = mix(run.boost, action === "boost" ? 1 : 0, 1 - Math.exp(-8 * dt));
    const pace = drifting ? 18 : 22 + 15 * run.boost;
    run.speed = mix(run.speed, pace, 1 - Math.exp(-2.8 * dt));
    run.distance += run.speed * dt;
  }

  function view(moving) {
    if (moving) return run;
    still.distance = run.distance;
    return still;
  }

  return { update, view };
}
