import { clamp } from "./race.mjs?v=20";

export function createEffects(rearOffset = 3.9, rearAxle = 1.32, trackWidth = .81) {
  const marks = [];
  const smoke = [];
  let lastMark = -10;
  let nextPuff = 0;
  let connecting = false;

  function reset() {
    marks.length = 0;
    smoke.length = 0;
    lastMark = -10;
    nextPuff = 0;
    connecting = false;
  }

  function update(run, dt) {
    if (!dt) return;
    for (const puff of smoke) puff.age += dt;
    while (smoke.length && smoke[0].age >= .9) smoke.shift();
    const tire = run.tireSlip > .17 && run.speed > 5;
    const dirt = run.offRoad && run.speed > 7;
    const rearX = -rearAxle * Math.sin(run.yaw);
    const rearZ = -rearAxle * Math.cos(run.yaw) - rearOffset;
    const wheels = [-1, 1].map((side) => ({
      lane: run.position + rearX + side * trackWidth * Math.cos(run.yaw),
      z: run.distance + rearZ - side * trackWidth * Math.sin(run.yaw),
    }));
    if (tire && !dirt && run.distance - lastMark >= 1.2) {
      marks.push({ z: run.distance, wheels, strength: run.tireSlip, connecting });
      lastMark = run.distance;
      connecting = true;
    } else if (!tire || dirt) connecting = false;
    while (marks.length && run.distance - marks[0].z > 130) marks.shift();
    nextPuff -= dt;
    if (!(tire || dirt) || nextPuff > 0) return;
    nextPuff = dirt ? .055 : .045;
    for (const [index, wheel] of wheels.entries()) {
      smoke.push({
        ...wheel,
        spread: (2 * index - 1) * (.5 + Math.random()) - run.lateralSpeed * .22,
        radius: .28 + Math.random() * .24, age: 0, dirt,
      });
    }
  }

  function drawTracks(ctx, project) {
    let previous;
    ctx.lineCap = "round";
    for (const mark of marks) {
      if (previous && mark.connecting) {
        for (const [index, wheel] of mark.wheels.entries()) {
          const lastWheel = previous.wheels[index];
          const first = project(lastWheel.z, lastWheel.lane);
          const next = project(wheel.z, wheel.lane);
          if (!first || !next) continue;
          ctx.beginPath();
          ctx.moveTo(first.x, first.y);
          ctx.lineTo(next.x, next.y);
          ctx.lineWidth = clamp(next.scale * .12, .65, 5);
          ctx.strokeStyle = `rgb(20 14 26 / ${Math.min(.5, mark.strength * .78)})`;
          ctx.stroke();
        }
      }
      previous = mark;
    }
  }

  function drawSmoke(ctx, project) {
    for (const puff of smoke) {
      const live = 1 - puff.age / .9;
      const point = project(puff.z + puff.age * 4.5, puff.lane + puff.spread * puff.age, puff.age * 1.22);
      if (!point) continue;
      const radius = clamp(point.scale * (puff.radius + puff.age * .98), 2, 70);
      const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
      const color = puff.dirt ? "221 160 114" : "222 215 227";
      glow.addColorStop(0, `rgb(${color} / ${live * .33})`);
      glow.addColorStop(1, `rgb(${color} / 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(point.x - radius, point.y - radius, radius * 2, radius * 2);
    }
  }

  return { update, drawTracks, drawSmoke, reset, marks, smoke };
}

export function drawSpeedLines(ctx, width, height, boost, distance) {
  if (boost < .045) return;
  ctx.save();
  ctx.translate(width * .5, height * .48);
  ctx.lineWidth = 1.15;
  for (let index = 0; index < 21; index += 1) {
    const angle = index * 2.4;
    const radius = ((distance / 135 + index * .397) % 1) * .52 + .52;
    const x = Math.cos(angle) * width * radius;
    const y = Math.sin(angle) * height * radius;
    ctx.strokeStyle = `rgb(150 219 246 / ${boost * (.21 - (index % 4) * .035)})`;
    ctx.beginPath();
    ctx.moveTo(x * .74, y * .74);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();
}

const finishBursts = [
  { x: .20, y: .28, at: .25, radius: .15, color: "#ffd585" },
  { x: .80, y: .31, at: .37, radius: .16, color: "#a3efff" },
  { x: .12, y: .40, at: .65, radius: .10, color: "#ff9da7" },
  { x: .88, y: .24, at: .79, radius: .11, color: "#ffc49a" },
];

export function createFinishCelebration(canvas) {
  const ctx = canvas.getContext("2d");
  let age = 0;
  let bursts = [];

  function start() {
    age = 0;
    bursts = finishBursts.map((burst) => ({
      ...burst,
      sparks: Array.from({ length: 28 }, (_, index) => {
        const angle = (index + Math.random()) * 2 * Math.PI / 28;
        const reach = burst.radius * (.45 + Math.random() * .55);
        return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach,
          life: .72 + Math.random() * .58, bright: index % 4 === 0 };
      }),
    }));
  }

  function clear() {
    bursts = [];
  }

  function draw(dt) {
    if (!bursts.length) return;
    age += dt;
    if (age >= 2.1) {
      clear();
      return;
    }
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = Math.min(width, height);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const burst of bursts) {
      const time = age - burst.at;
      const x = width * burst.x;
      const y = height * burst.y;
      if (time < 0) {
        if (time < -.24) continue;
        const remaining = -time / .24;
        const rocketY = y + scale * .24 * remaining;
        ctx.strokeStyle = burst.color;
        ctx.globalAlpha = .68;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, rocketY);
        ctx.lineTo(x, rocketY + scale * .038);
        ctx.stroke();
        continue;
      }
      const tail = Math.max(0, time - .052);
      const spread = 1 - Math.exp(-2.8 * time);
      const tailSpread = 1 - Math.exp(-2.8 * tail);
      const fall = .075 * scale;
      for (const { dx, dy, life, bright } of burst.sparks) {
        if (time >= life) continue;
        const px = x + dx * scale * spread;
        const py = y + dy * scale * spread + fall * time ** 2;
        ctx.globalAlpha = (1 - time / life) ** 1.15;
        ctx.strokeStyle = bright ? "#fff4d8" : burst.color;
        ctx.lineWidth = bright ? 2 : 1.15;
        ctx.beginPath();
        ctx.moveTo(x + dx * scale * tailSpread, y + dy * scale * tailSpread + fall * tail ** 2);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  return { start, draw, clear };
}
