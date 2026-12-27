import * as THREE from "./vendor/three-0.187.0/three.module.js";
import { defaultTune, paint, rims } from "./garage.mjs?v=12.2";
import { roadPoint } from "./scene-world.mjs?v=20";
import { trackPose } from "./tracks.mjs?v=20";

export const wheelHalfTrack = .895;
const frontAxle = 1.33;
export const rearAxle = -1.31;
export const tireRadius = .364;
const rideClearance = .045;
const stockWheelbase = { frontAxle, rearAxle, frontHalfTrack: wheelHalfTrack, rearHalfTrack: wheelHalfTrack };

export function sampleCarSurface(world, track, distance, lane, yaw, wheelbase = stockWheelbase) {
  const { frontAxle, rearAxle, frontHalfTrack, rearHalfTrack } = wheelbase;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const point = new THREE.Vector3();
  const height = (across, forward) => {
    const alongRoad = distance + forward * cos - across * sin;
    const acrossRoad = lane + across * cos + forward * sin;
    roadPoint(track, alongRoad, acrossRoad, 0, point);
    return world.surfaceHeight(alongRoad, acrossRoad, point);
  };
  const frontLeft = height(-frontHalfTrack, frontAxle);
  const frontRight = height(frontHalfTrack, frontAxle);
  const rearLeft = height(-rearHalfTrack, rearAxle);
  const rearRight = height(rearHalfTrack, rearAxle);
  const front = (frontLeft + frontRight) * .5;
  const rear = (rearLeft + rearRight) * .5;
  const longitudinal = (front - rear) / (frontAxle - rearAxle);
  const lateral = ((frontRight - frontLeft) / frontHalfTrack + (rearRight - rearLeft) / rearHalfTrack) * .25;
  return {
    y: rear - rearAxle * longitudinal + rideClearance,
    pitch: Math.atan(longitudinal),
    roll: Math.atan(lateral),
  };
}

function radialTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 7, 32, 32, 32);
  gradient.addColorStop(0, "#0b0c16cd");
  gradient.addColorStop(.59, "#0b0c1670");
  gradient.addColorStop(1, "#0b0c1600");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function mergeStaticParts(group, keep = []) {
  const batches = new Map();
  for (const part of [...group.children]) {
    if (!part.isMesh || keep.includes(part)) continue;
    if (!batches.has(part.material)) batches.set(part.material, { positions: [], normals: [] });
    const { positions, normals } = batches.get(part.material);
    part.updateMatrix();
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(part.matrix);
    const { index, attributes } = part.geometry;
    const size = index ? index.count : attributes.position.count;
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (let i = 0; i < size; i += 1) {
      const vertex = index ? index.getX(i) : i;
      point.fromBufferAttribute(attributes.position, vertex).applyMatrix4(part.matrix);
      normal.fromBufferAttribute(attributes.normal, vertex).applyNormalMatrix(normalMatrix);
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
    }
    group.remove(part);
  }
  for (const [material, { positions, normals }] of batches) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    group.add(new THREE.Mesh(geometry, material));
  }
}

// A shared vertex grid keeps the reflections continuous across the curved panels.
function loft(rows, columns, point) {
  const positions = [];
  const indices = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      positions.push(...point(row / rows, column / columns));
      if (row === rows || column === columns) continue;
      const a = row * (columns + 1) + column;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function profileAt(sections, z) {
  const found = sections.findIndex(([length]) => length >= z);
  const index = found < 0 ? sections.length - 1 : Math.max(1, found);
  const before = sections[Math.max(0, index - 2)];
  const a = sections[index - 1];
  const b = sections[index];
  const after = sections[Math.min(sections.length - 1, index + 1)];
  const width = b[0] - a[0];
  const t = Math.min(1, Math.max(0, (z - a[0]) / width));
  return a.slice(1).map((value, i) => {
    const column = i + 1;
    const end = b[column];
    const slopeA = (end - before[column]) * width / (b[0] - before[0]);
    const slopeB = (after[column] - value) * width / (after[0] - a[0]);
    return value + t * (slopeA + t * (3 * (end - value) - 2 * slopeA - slopeB +
      t * (2 * (value - end) + slopeA + slopeB)));
  });
}

function archHeight(z) {
  const axle = z < 0 ? -frontAxle : -rearAxle;
  const distance = Math.min(1, Math.abs(z - axle) / .434);
  return .247 + .54 * Math.sqrt(1 - distance * distance);
}

const bodyProfile = [
  // Length, deck half-width, crown, shoulder height, shoulder half-width, sill half-width.
  [-2.28, .677, .583, .494, .770, .733],
  [-2.22, .775, .612, .537, .903, .843],
  [-2.02, .804, .681, .642, .952, .886],
  [-1.70, .854, .765, .73, .994, .951],
  [-1.33, .888, .817, .806, 1.034, 1.028],
  [-1.03, .861, .826, .778, 1.007, .979],
  [-.71, .832, .852, .728, .954, .903],
  [-.33, .823, .852, .720, .923, .861],
  [.38, .841, .844, .744, .946, .868],
  [.82, .886, .86, .803, .986, .940],
  [1.29, .931, .889, .849, 1.055, 1.046],
  [1.70, .934, .88, .814, 1.045, .976],
  [2.02, .91, .844, .765, 1.005, .941],
  [2.19, .858, .799, .736, .956, .881],
  [2.24, .805, .776, .708, .902, .84],
];

function bodySkin(z, across) {
  const [deck, crown, shoulderHeight, shoulderWidth, sill] = profileAt(bodyProfile, z);
  const side = Math.sign(across);
  const u = Math.abs(across);
  const edge = .61;
  const x = u / edge;
  if (u <= edge) return [side * deck * Math.sin(x * 1.15) / Math.sin(1.15), crown - (crown - shoulderHeight) * x ** 3.5, z];
  const t = (u - edge) / (1 - edge);
  const width = THREE.MathUtils.lerp(deck, sill, t) + (shoulderWidth - (deck + sill) * .5) * Math.sin(Math.PI * t);
  return [side * width, THREE.MathUtils.lerp(shoulderHeight, archHeight(z), t), z];
}

const canopyProfile = [
  // Length, glass half-width at the roof and sill, crown and side window sill.
  [-.97, .613, .747, .848, .804],
  [-.78, .565, .755, .985, .805],
  [-.56, .548, .766, 1.113, .806],
  [-.25, .559, .778, 1.241, .818],
  [.15, .562, .794, 1.269, .821],
  [.55, .572, .824, 1.243, .849],
  [.86, .588, .839, 1.165, .856],
  [1.15, .622, .851, 1.059, .862],
  [1.39, .659, .852, .956, .860],
  [1.62, .729, .845, .894, .863],
];

function canopy(z, u) {
  const [top, sill, crown, bottom] = profileAt(canopyProfile, z);
  const sign = Math.sign(u);
  const edge = Math.abs(u);
  if (edge < .64) return [top * u / .64, crown - .046 * (edge / .64) ** 2, z];
  const t = (edge - .64) / .36;
  return [sign * THREE.MathUtils.lerp(top, sill, t), THREE.MathUtils.lerp(crown - .046, bottom, t), z];
}

export function makeCar(spectral = false) {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const material = (color, shine, emissive = null) => {
    if (spectral) {
      return new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).lerp(new THREE.Color("#91daf0"), .74),
        transparent: true, opacity: .4, depthWrite: false, side: THREE.DoubleSide,
      });
    }
    if (emissive) return new THREE.MeshBasicMaterial({ color: emissive, side: THREE.DoubleSide });
    const gloss = shine > 35;
    return new THREE.MeshPhysicalMaterial({
      color, roughness: gloss ? .29 : .57, metalness: shine > 62 ? .57 : gloss ? .3 : .09,
      clearcoat: gloss ? .96 : .16, clearcoatRoughness: gloss ? .21 : .52, side: THREE.DoubleSide,
    });
  };
  const finish = {
    body: material("#fa8850", 44),
    trim: material("#21232a", 39), intake: material("#11131a", 8), glass: material("#6e7c89", 92),
    sideGlass: material("#555f6a", 70), lens: material("#272630", 83), satin: material("#8e969c", 53),
    upholstery: material("#39343c", 18), cabin: material("#19181c", 10), seam: material("#514852", 24),
    tire: material("#11131c", 2), rubber: material("#252936", 12),
    brake: material("#bd5b41", 44), disc: material("#47494f", 45), bolt: material("#747b8a", 68),
    red: material("#bc2b42", 1, "#ff2f54"), white: material("#cbc7c5", 1, "#dcf2ff"),
    reflector: material("#fa9687", 1, "#ff9d88"), flame: material("#78e2ff", 1, "#78dcff"),
  };
  if (!spectral) {
    for (const [glass, opacity] of [[finish.glass, .55], [finish.sideGlass, .59]]) {
      glass.transparent = true;
      glass.opacity = opacity;
      glass.depthWrite = false;
      glass.forceSinglePass = true;
      glass.roughness = .17;
      glass.metalness = .13;
    }
    finish.body.roughness = .245;
    finish.body.clearcoatRoughness = .19;
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 32);
  const boltHead = new THREE.CylinderGeometry(1, 1, 1, 8);
  const rotorHole = new THREE.CircleGeometry(1, 10);
  const ring = new THREE.TorusGeometry(1, .075, 10, 48);
  const tireGeometry = new THREE.LatheGeometry([
    [.260, -.145], [.304, -.158], [.351, -.151], [.38, -.124], [.392, -.095],
    [.396, -.069], [.391, -.064], [.391, -.052], [.396, -.048],
    [.396, .038], [.391, .042], [.391, .055], [.396, .060],
    [.39, .105], [.368, .139], [.327, .156], [.266, .143],
  ].map(([radius, side]) => new THREE.Vector2(radius, side)), 48);
  const flameGeometry = new THREE.ConeGeometry(.12, 1, 6);
  const mesh = (geometry, color, x, y, z, width = 1, height = 1, depth = 1, parent = chassis) => {
    const part = new THREE.Mesh(geometry, typeof color === "string" ? finish[color] : color);
    part.position.set(x, y, z);
    part.scale.set(width, height, depth);
    parent.add(part);
    return part;
  };
  const cube = (color, x, y, z, width, height, depth, parent = chassis) =>
    mesh(box, color, x, y, z, width, height, depth, parent);
  const strip = (color, points, radius, parent = chassis) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const geometry = new THREE.TubeGeometry(curve, Math.max(12, points.length * 5), radius, 8, false);
    return mesh(geometry, color, 0, 0, 0, 1, 1, 1, parent);
  };

  const skin = loft(156, 48, (length, width) => bodySkin(THREE.MathUtils.lerp(-2.28, 2.24, length), 2 * width - 1));
  mesh(skin, "body", 0, 0, 0);
  cube("trim", 0, .246, 0, 1.58, .086, 3.94);
  const fascia = (front, u, v, lift = 0) => {
    const z = front ? -2.28 : 2.24;
    const [x, y] = bodySkin(z, u);
    const round = Math.sin(v * Math.PI) * (front ? .068 : .053) * (1 - u ** 8);
    return [x * (1 - .092 * v), THREE.MathUtils.lerp(y, front ? .21 : .211, v),
      z + (front ? -1 : 1) * (round + lift)];
  };
  const fasciaSection = (front, color, start, end, top, bottom, lift, bevel = 0) => {
    const surface = loft(9, 22, (row, column) => {
      const u = THREE.MathUtils.lerp(start, end, column);
      const round = bevel * (2 * column - 1) ** 6;
      return fascia(front, u, THREE.MathUtils.lerp(top + round, bottom - round, row), lift);
    });
    mesh(surface, color, 0, 0, 0);
  };
  const fasciaLine = (front, color, start, end, height, lift, diameter) =>
    strip(color, Array.from({ length: 7 }, (_, i) =>
      fascia(front, THREE.MathUtils.lerp(start, end, i / 6), height, lift)), diameter);
  for (const front of [true, false]) {
    // The top row uses the same full-width edge and subdivisions as the outer skin.
    const bumper = loft(14, 48, (depth, width) => fascia(front, 2 * width - 1, depth));
    mesh(bumper, "body", 0, 0, 0);
    const underside = loft(10, 48, (length, width) => {
      const u = 2 * width - 1;
      const tip = fascia(front, u, 1);
      const [x, y, z] = bodySkin((front ? -1 : 1) * (front ? 2.08 : 2.06), u);
      return [THREE.MathUtils.lerp(tip[0], x, length), THREE.MathUtils.lerp(tip[1], Math.min(y, .247), length),
        THREE.MathUtils.lerp(tip[2], z, length)];
    });
    mesh(underside, "trim", 0, 0, 0);
  }
  fasciaSection(true, "intake", -.50, .50, .49, .92, .010, .066);
  for (const height of [.60, .71, .82]) fasciaLine(true, "trim", -.45, .45, height, .022, .007);
  fasciaLine(true, "trim", -.99, .99, .978, .028, .021);
  fasciaSection(false, "intake", -.88, .88, .61, .988, .013, .055);
  fasciaLine(false, "trim", -.96, .96, .965, .024, .023);
  fasciaLine(false, "lens", -.65, .65, .204, .015, .017);
  fasciaLine(false, "red", -.64, .64, .215, .035, .006);
  const plate = fascia(false, 0, .58, .02);
  cube("trim", ...plate, .312, .113, .024);
  cube("satin", plate[0], plate[1] + .043, plate[2] + .016, .267, .009, .008);
  const badge = bodySkin(-2.08, 0);
  cube("satin", 0, badge[1] + .014, badge[2], .072, .011, .039);

  const glassCap = (start, end, rows, material) => {
    const glass = loft(rows, 26, (length, width) => canopy(THREE.MathUtils.lerp(start, end, length), (2 * width - 1) * .64));
    mesh(glass, material, 0, 0, 0);
  };
  glassCap(-.97, -.27, 24, "glass");
  glassCap(-.27, .73, 26, "body");
  glassCap(.73, 1.62, 24, "glass");
  if (!spectral) {
    const dashboard = loft(12, 24, (length, width) => {
      const x = (2 * width - 1) * (.60 - length * .045);
      return [x, .898 + .033 * Math.sin(length * Math.PI) - .047 * (x / .6) ** 2, -.79 + length * .34];
    });
    mesh(dashboard, "cabin", 0, 0, 0);
    const shelf = loft(18, 30, (length, width) => {
      const [x, y, z] = bodySkin(THREE.MathUtils.lerp(.47, 1.59, length), (2 * width - 1) * .622);
      return [x, y + .009, z];
    });
    mesh(shelf, "cabin", 0, 0, 0);
    cube("cabin", 0, .874, -.08, .155, .112, .99);
    for (const side of [-1, 1]) {
      const seat = loft(19, 16, (height, width) => {
        const x = width * 2 - 1;
        const taper = .193 - .041 * height;
        return [side * .312 + x * taper, .854 + height * .303,
          .36 + .128 * height + .075 * (1 - x * x)];
      });
      mesh(seat, "upholstery", 0, 0, 0);
      const cushion = mesh(new THREE.SphereGeometry(1, 20, 12), "upholstery",
        side * .315, .873, .125, .187, .055, .193);
      cushion.rotation.x = .085;
      strip("seam", [[side * .313 - .104, .917, .455], [side * .313 - .092, 1.036, .508],
        [side * .313 - .078, 1.111, .535]], .004);
    }
    const wheel = mesh(ring, "trim", -.315, .981, -.459, .142, .142, .100);
    wheel.rotation.x = -.35;
    cube("upholstery", -.315, .981, -.453, .09, .088, .039);
  }
  const wheelStyles = new Map(Object.entries(rims).map(([id, style]) => {
    const shape = new THREE.Shape();
    const width = style.spokes === 10 ? .015 : .025;
    shape.moveTo(-width, .065);
    shape.lineTo(width * .86, .065);
    shape.lineTo(width * .74, .135);
    shape.lineTo(width * .05, .263);
    shape.lineTo(-width * 1.33, .279);
    shape.lineTo(-width * .84, .172);
    shape.closePath();
    const spoke = new THREE.ExtrudeGeometry(shape, { depth: .018, bevelThickness: .004, bevelSize: .004, bevelSegments: 2, steps: 1 });
    spoke.translate(0, 0, -.009);
    spoke.rotateY(Math.PI / 2);
    return [id, { metal: material(style.color, 66), spokes: style.spokes, spoke }];
  }));
  const wheels = [];
  for (const side of [-1, 1]) {
    const duct = [side * .57, side * .835].sort((a, b) => a - b);
    fasciaSection(true, "intake", ...duct, .4, .865, .015, .07);
    for (const height of [.49, .60, .71]) fasciaLine(true, "trim", ...duct.map((u) => u * .97 + side * .022), height, .025, .009);
    const glazing = loft(44, 13, (length, width) => canopy(THREE.MathUtils.lerp(-.97, 1.62, length), side * (.64 + width * .36)));
    mesh(glazing, "sideGlass", 0, 0, 0);
    const canopyEdge = (z, u) => {
      const p = canopy(z, side * u);
      return [p[0] + side * .009, p[1] + .006, p[2]];
    };
    strip("trim", [-.97, -.78, -.55, -.29, .16, .56, .87, 1.2, 1.62].map((z) => canopyEdge(z, .64)), .014);
    strip("trim", [-.97, -.77, -.33, .12, .56, .87, 1.17, 1.61].map((z) => canopyEdge(z, 1)), .017);
    strip("trim", [canopyEdge(-.27, .64), canopyEdge(-.53, .81), canopyEdge(-.91, 1)], .022);
    strip("trim", [canopyEdge(.54, .64), canopyEdge(.60, .84), canopyEdge(.66, 1)], .019);
    strip("body", [canopyEdge(.74, .64), canopyEdge(1.11, .83), canopyEdge(1.64, 1)], .033);
    const skinDetail = (z, u, lift = .009) => {
      const p = bodySkin(z, side * u);
      return [p[0] + side * lift, p[1], p[2]];
    };
    const intake = loft(18, 8, (length, width) => {
      const z = THREE.MathUtils.lerp(.51, .97, length);
      const edge = THREE.MathUtils.lerp(.78, .659, length);
      const arc = Math.sin(length * Math.PI) ** .64;
      return skinDetail(z, edge + arc * width * .156, .011);
    });
    mesh(intake, "intake", 0, 0, 0);
    strip("trim", [skinDetail(.65, .812, .020), skinDetail(.79, .761, .019), skinDetail(.866, .697, .021)], .008);
    strip("seam", [skinDetail(-.78, .68), skinDetail(-.68, .80), skinDetail(-.62, .94),
      skinDetail(-.39, .971), skinDetail(.39, .97), skinDetail(.48, .91), skinDetail(.54, .75), skinDetail(.54, .643)], .004);
    strip("lens", [skinDetail(.205, .668), skinDetail(.295, .678), skinDetail(.375, .677)], .009);
    strip("body", [skinDetail(.223, .667, .015), skinDetail(.30, .670, .015), skinDetail(.355, .672, .015)], .006);
    strip("trim", [skinDetail(-.77, .98, .023), skinDetail(-.43, .98, .034),
      skinDetail(.33, .98, .038), skinDetail(.70, .98, .023)], .042);
    for (const axle of [-frontAxle, -rearAxle]) {
      const inside = loft(40, 4, (angle, inset) => {
        const z = axle + .433 * Math.cos(angle * Math.PI);
        const p = bodySkin(z, side);
        return [p[0] - side * .168 * inset, p[1] - .031 * inset, p[2]];
      });
      mesh(inside, "cabin", 0, 0, 0);
    }
    strip("trim", [[side * .775, .866, -.537], [side * .884, .891, -.556], [side * .973, .926, -.563]], .023);
    const mirror = mesh(new THREE.SphereGeometry(1, 24, 14), "body", side * 1.027, .932, -.565, .126, .053, .094);
    mirror.rotation.y = side * -.23;
    mesh(new THREE.SphereGeometry(1, 20, 10), "satin", side * 1.036, .937, -.491, .096, .039, .026);
    strip("red", [fascia(false, side * .61, .215, .035), fascia(false, side * .688, .151, .026),
      skinDetail(2.215, .693, .009), skinDetail(2.105, .687, .010)], .006);
    strip("reflector", [fascia(false, side * .694, .515, .012), fascia(false, side * .782, .478, .012)], .007);
    const lampPoint = (length, width, lift) => {
      const z = THREE.MathUtils.lerp(-2.218, -1.795, length);
      const t = .49 + length * .126 + width * .155 * Math.sin(Math.PI * length) ** .6;
      const p = bodySkin(z, side * t);
      return [p[0], p[1] + lift, p[2]];
    };
    const headlamp = loft(29, 10, (length, width) => lampPoint(length, width, .006));
    mesh(headlamp, "lens", 0, 0, 0);
    strip("white", [.07, .16, .31, .49, .69, .86, .973].map((length) => lampPoint(length, .10, .020)), .008);
    strip("reflector", [.74, .85, .92].map((length) => lampPoint(length, .84, .016)), .006);
    for (const length of [.45, .54, .64]) {
      const bulb = lampPoint(length, .62, .013);
      mesh(new THREE.SphereGeometry(1, 12, 8), "satin", ...bulb, .025, .008, .016);
    }
    for (const fin of [.18, .35, .50]) {
      const piece = cube("trim", side * fin, .247, 2.217, .022, .101, .207);
      piece.rotation.x = -.35;
    }
    const pipe = fascia(false, side * .477, .806, .003);
    const exhaust = mesh(cylinder, "satin", ...pipe, .057, .093, .045);
    exhaust.rotation.x = Math.PI / 2;
    const outlet = mesh(cylinder, "intake", pipe[0], pipe[1], pipe[2] + .048, .045, .011, .034);
    outlet.rotation.x = Math.PI / 2;
    for (const axle of [-frontAxle, -rearAxle]) {
      const steering = new THREE.Group();
      steering.position.set(side * wheelHalfTrack, tireRadius, axle);
      steering.scale.setScalar(tireRadius / .396);
      chassis.add(steering);
      const rolling = new THREE.Group();
      steering.add(rolling);
      const styles = new Map();
      const tire = mesh(tireGeometry, "tire", 0, 0, 0, 1, 1, 1, rolling);
      tire.rotation.z = Math.PI / 2;
      const bead = mesh(cylinder, "rubber", side * .136, 0, 0, .343, .036, .343, rolling);
      bead.rotation.z = Math.PI / 2;
      const rotor = mesh(cylinder, "disc", side * .164, 0, 0, .229, .04, .229, rolling);
      rotor.rotation.z = Math.PI / 2;
      for (let hole = 0; hole < 15; hole += 1) {
        const angle = hole * 2 * Math.PI / 15;
        const drill = mesh(rotorHole, "intake", side * .187, .204 * Math.cos(angle), .204 * Math.sin(angle), .009, .009, .009, rolling);
        drill.rotation.y = side * Math.PI / 2;
      }
      cube("brake", side * .162, .133, .123, .062, .121, .099, steering);
      for (const [id, { metal, spokes, spoke }] of wheelStyles) {
        const group = new THREE.Group();
        styles.set(id, group);
        rolling.add(group);
        const lip = mesh(ring, metal, side * .164, 0, 0, .295, .295, .185, group);
        lip.rotation.y = Math.PI / 2;
        const hub = mesh(cylinder, metal, side * .182, 0, 0, .076, .046, .076, group);
        hub.rotation.z = Math.PI / 2;
        for (let i = 0; i < spokes; i += 1) {
          const angle = i * 2 * Math.PI / spokes;
          mesh(spoke, metal, side * .180, 0, 0, 1, 1, 1, group).rotation.x = angle;
        }
        for (let lug = 0; lug < 5; lug += 1) {
          const angle = lug * 2 * Math.PI / 5;
          const bolt = mesh(boltHead, "satin", side * .210, .053 * Math.cos(angle), .053 * Math.sin(angle), .009, .009, .009, group);
          bolt.rotation.z = Math.PI / 2;
        }
        cube("bolt", side * .194, .258, .143, .024, .031, .024, group);
        mergeStaticParts(group);
      }
      mergeStaticParts(rolling);
      wheels.push({ steering, rolling, styles, front: axle < 0 });
    }
  }
  const wingStyles = new Map();
  for (const id of ["gt", "track"]) {
    const group = new THREE.Group();
    wingStyles.set(id, group);
    chassis.add(group);
    const tall = id === "track";
    const height = tall ? 1.285 : 1.097;
    const width = tall ? 1.005 : .93;
    for (const side of [-1, 1]) {
      const support = cube("trim", side * (tall ? .48 : .74), (height + .84) * .5, 1.88,
        .091, height - .78, .122, group);
      support.rotation.x = -.35;
      cube(tall ? "body" : "trim", side * width, height, 1.91, .054, tall ? .171 : .113, .46, group);
      if (tall) cube("trim", side * width * .74, height + .075, 1.92, .03, .12, .45, group);
    }
    const foil = loft(30, 30, (span, chord) => {
      const x = (span * 2 - 1) * width;
      const angle = chord * Math.PI * 2;
      const z = 1.9 + .245 * Math.cos(angle) - .064 * span * (1 - span);
      const y = height + .044 * Math.sin(angle) + .066 * Math.cos(angle) + .035 * (1 - (x / width) ** 2);
      return [x, y, z];
    });
    mesh(foil, "trim", 0, 0, 0, 1, 1, 1, group);
  }
  const flames = [-1, 1].map((side) => {
    const [x, y, z] = fascia(false, side * .477, .806, .056);
    const part = mesh(flameGeometry, "flame", x, y, z);
    part.rotation.x = Math.PI / 2;
    part.scale.x = part.scale.z = .72;
    part.visible = false;
    return { part, z };
  });
  mergeStaticParts(chassis, flames.map(({ part }) => part));
  for (const wing of wingStyles.values()) mergeStaticParts(wing);
  if (!spectral) {
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 5.7),
      new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = .012;
    root.add(shadow);
  }
  let applied;
  function tune(spec) {
    if (applied === spec) return;
    applied = spec;
    if (!spectral) {
      const color = paint[spec.paint].color;
      finish.body.color.set(color);
    }
    for (const [id, part] of wingStyles) part.visible = id === spec.spoiler;
    for (const { styles } of wheels) for (const [id, group] of styles) group.visible = id === spec.rims;
  }
  tune(defaultTune);
  return {
    root,
    tune,
    setFade(fade) {
      for (const paint of Object.values(finish)) paint.opacity = fade * .4;
      for (const { metal } of wheelStyles.values()) metal.opacity = fade * .4;
    },
    update(world, track, distance, lane, run) {
      roadPoint(track, distance, lane, 0, root.position);
      const { y, pitch, roll } = sampleCarSurface(world, track, distance, lane, run.yaw);
      root.position.y = y;
      root.rotation.set(pitch, -trackPose(track, distance).heading - run.yaw, roll, "YXZ");
      chassis.rotation.z = -(run.driftAngle ?? 0) * (run.driftDirection ?? 0) * .029;
      const spin = -(distance % (2 * Math.PI * tireRadius)) / tireRadius;
      const lock = THREE.MathUtils.lerp(.47, .24, THREE.MathUtils.clamp((run.speed ?? 0) / 55, 0, 1));
      for (const { steering, rolling, front } of wheels) {
        rolling.rotation.x = spin;
        if (front) steering.rotation.y = -(run.steering ?? 0) * lock;
      }
      if (!spectral) finish.red.color.set(run.braking > .17 ? "#ff8e9d" : "#ff2f54");
      const pulse = .9 + .2 * Math.sin(distance * .72) ** 2;
      for (const { part, z } of flames) {
        part.visible = !spectral && run.boost > .04;
        part.scale.y = run.boost * pulse;
        part.position.z = z + part.scale.y * .45;
      }
    },
  };
}
