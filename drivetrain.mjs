export const idleRpm = 1050;
export const redlineRpm = 7200;
const gearSpeeds = [21, 33, 45, 59, 74, 94];
const shiftTime = .18;

export function revAtStart(run, throttle, dt) {
  run.throttle = throttle;
  const target = idleRpm + (redlineRpm - idleRpm - 320) * throttle;
  const response = target > run.rpm ? 5.2 : 3.8;
  run.rpm += (target - run.rpm) * (1 - Math.exp(-response * dt));
}

export function updateDrivetrain(run, dt) {
  const { throttle, speed } = run;
  const top = gearSpeeds[run.gear - 1];
  const wheelRpm = speed / top * redlineRpm;
  const upshiftRpm = 5720 + throttle * 950;
  const lowerGearRpm = speed / (gearSpeeds[run.gear - 2] ?? top) * redlineRpm;
  run.shiftTimer = Math.max(0, run.shiftTimer - dt);

  if (run.shiftTimer === 0) {
    if (run.gear < gearSpeeds.length && wheelRpm > upshiftRpm) {
      run.gear += 1;
      run.shiftTimer = shiftTime;
      run.shiftDirection = 1;
    } else if (run.gear > 1 && lowerGearRpm < 4630 + throttle * 400) {
      run.gear -= 1;
      run.shiftTimer = speed < 3 ? .045 : .13;
      run.shiftDirection = -1;
    }
  }

  const inGear = speed / gearSpeeds[run.gear - 1] * redlineRpm;
  const wheelSpin = run.drifting ? Math.abs(run.yaw) * throttle * 1050 : 0;
  const target = Math.min(redlineRpm + 260, Math.max(idleRpm + 770 * throttle, inGear + wheelSpin));
  run.rpm += (target - run.rpm) * (1 - Math.exp(-(run.shiftTimer > 0 ? 20 : 10) * dt));
}
