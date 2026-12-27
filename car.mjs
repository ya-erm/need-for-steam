import { paint, rims } from "./garage.mjs?v=12.2";

const bodySections = [
  [-114, 78, 10, 86, 40],
  [-74, 88, 10, 91, 48],
  [-15, 86, 10, 89, 49],
  [42, 84, 11, 86, 47],
  [77, 85, 11, 86, 44],
  [104, 78, 14, 81, 40],
  [114, 73, 16, 76, 33],
];

function polygon(ctx, project, color, vertices) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [index, vertex] of vertices.entries()) {
    const [x, y] = project(vertex);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawCar(ctx, x, y, scale, run, boostPulse) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const slant = Math.sin(run.yaw);
  const rear = Math.cos(run.yaw);
  const nearSide = slant < 0 ? -1 : 1;
  const tune = run.tune;
  const bodyPaint = tune && paint[tune.paint].color;
  const lean = (run.driftAngle ?? 0) * (run.driftDirection ?? 0) * .043;
  const leanSin = Math.sin(lean);
  const leanCos = Math.cos(lean);
  const project = ([across, height, length]) => {
    const rolledWidth = across * leanCos + height * leanSin;
    const rolledHeight = height * leanCos - across * leanSin;
    const depth = length * rear - rolledWidth * slant;
    const perspective = 1 / (1 + depth * .00118);
    return [(rolledWidth * rear + length * slant) * perspective, (-rolledHeight - depth * .205) * perspective - 21];
  };
  const face = (color, vertices) => polygon(ctx, project, color, vertices);
  const band = (color, width, backY, backZ, frontY, frontZ, frontWidth = width) =>
    face(color, [[-width, backY, backZ], [width, backY, backZ], [frontWidth, frontY, frontZ], [-frontWidth, frontY, frontZ]]);

  const shadow = ctx.createRadialGradient(0, 0, 8, 0, 0, 132);
  shadow.addColorStop(0, "#100d19");
  shadow.addColorStop(1, "#130e1a00");
  ctx.save();
  ctx.translate(0, -4);
  ctx.scale(1, .34 + Math.abs(slant) * .1);
  ctx.fillStyle = shadow;
  ctx.fillRect(-134, -133, 268, 266);
  ctx.restore();

  if (run.boost > .04) {
    const length = (21 + boostPulse * 14) * run.boost;
    for (const side of [-1, 1]) {
      const pipe = side * 68;
      face("#5a9cff", [[pipe - 6, 12, -115], [pipe + 6, 12, -115], [pipe + 3, 10, -122 - length], [pipe - 4, 8, -124 - length]]);
      face("#cbfaff", [[pipe - 3, 13, -115], [pipe + 3, 13, -115], [pipe, 10, -122 - length * .63]]);
    }
  }

  const wheel = (side, axle) => {
    const outer = axle < 0 ? 92 : 87;
    const circle = (radius, lateral) => Array.from({ length: 20 }, (_, index) => {
      const angle = index * Math.PI / 10;
      return [side * lateral, 17.5 + Math.sin(angle) * radius, axle + Math.cos(angle) * radius];
    });
    face("#512f42", circle(21.3, outer - 1));
    face("#171522", circle(18.6, outer));
    const rim = tune ? rims[tune.rims] : { color: "#92717d", spokes: 5 };
    face(rim.color, circle(10.3, outer + .4));
    face("#302331", circle(8.9, outer + .5));
    const spin = (run.distance ?? 0) / .396;
    for (let i = 0; i < rim.spokes; i += 1) {
      const angle = spin + i * Math.PI * 2 / rim.spokes;
      const point = (r, a) => [side * (outer + .6), 17.5 + Math.sin(a) * r, axle + Math.cos(a) * r];
      face(rim.color, [point(2.5, angle - .24), point(9, angle - .10), point(9, angle + .10), point(2.5, angle + .24)]);
    }
    face("#b89b91", circle(3.2, outer + .6));
  };
  for (const side of [-1, 1]) {
    face("#151321", [[side * 84, 0, -89], [side * 61, 0, -89], [side * 61, 28, -89], [side * 84, 28, -89]]);
  }

  const sidePaint = ctx.createLinearGradient(0, -70, 0, 6);
  sidePaint.addColorStop(0, bodyPaint || "#ffb27b");
  sidePaint.addColorStop(.58, bodyPaint || "#c6786f");
  sidePaint.addColorStop(1, "#623749");
  for (let index = 1; index < bodySections.length; index += 1) {
    const [backZ, backWidth, backFloor, backBelt, backLip] = bodySections[index - 1];
    const [frontZ, frontWidth, frontFloor, frontBelt, frontLip] = bodySections[index];
    face(sidePaint, [[nearSide * backWidth, backFloor, backZ], [nearSide * backBelt, backLip, backZ],
      [nearSide * frontBelt, frontLip, frontZ], [nearSide * frontWidth, frontFloor, frontZ]]);
    band(bodyPaint || (index < 3 ? "#eb9269" : "#df8166"), backBelt, backLip, backZ, frontLip, frontZ, frontBelt);
  }

  band("#c97762", 70, 48.5, -63, 84, -19, 44);
  band("#4d4358", 63, 51.5, -59, 81, -20, 39);
  band("#8e6779", 43, 77.5, -25, 82, -20.5, 39);
  band(bodyPaint || "#ffb982", 44, 84, -19, 84, 20, 45);
  face("#c47e68", [[nearSide * 70, 48.5, -63], [nearSide * 44, 84, -19], [nearSide * 45, 84, 20], [nearSide * 71, 45.5, 62]]);
  face("#463449", [[nearSide * 65, 51, -53], [nearSide * 43, 80, -17], [nearSide * 43, 80, 17], [nearSide * 64, 49, 51]]);
  face("#854e56", [[nearSide * 53, 51, 2], [nearSide * 43, 80, 3], [nearSide * 43, 80, 6], [nearSide * 53, 51, 7]]);
  band("#49394d", 45, 84, 20, 45.8, 62, 71);
  face("#593443", [[nearSide * 89, 31, -42], [nearSide * 87, 30, 42], [nearSide * 86, 24, 44], [nearSide * 89, 25, -44]]);
  if (Math.abs(slant) > .025) {
    wheel(nearSide, -74);
    wheel(nearSide, 77);
  }

  band("#78384e", 78, 10, -114, 40, -114, 86);
  band("#302334", 83, 22, -115, 36, -115);
  band("#bd715e", 84, 13, -115, 20, -115);
  band("#352536", 77, 7, -114, 13, -115);
  if (tune && tune.spoiler !== "none") {
    const height = tune.spoiler === "track" ? 70 : 60;
    for (const side of [-1, 1]) {
      face("#362c3f", [[side * 51, 36, -107], [side * 57, 36, -107],
        [side * 57, height, -111], [side * 51, height, -111]]);
    }
    band("#40384a", 86, height, -113, height + 3, -95, 83);
  }
  ctx.shadowColor = "#ff483f";
  ctx.shadowBlur = 7 + run.braking * 13;
  const lamps = run.braking > .17 ? "#ffb18e" : "#ff684f";
  for (const side of [-1, 1]) {
    face(lamps, [[side * 80, 27, -116], [side * 37, 27, -116], [side * 34, 33, -116], [side * 80, 33, -116]]);
    face("#ffd1a1", [[side * 79, 31, -116], [side * 35, 31, -116], [side * 34, 33, -116], [side * 80, 33, -116]]);
  }
  ctx.shadowBlur = 0;
  band("#b78471", 13, 16, -116, 22, -116);
  band("#3c293a", 9, 17, -117, 20, -117);
  ctx.restore();
}
