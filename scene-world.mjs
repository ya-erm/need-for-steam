import * as THREE from "./vendor/three-0.187.0/three.module.js";
import { driftZones } from "./drift.mjs?v=20";
import { hasTrackWalls, trackBank, trackCurvature, trackElevation, trackPose, trackRoadWidth } from "./tracks.mjs?v=20";

const step = 4;
const roadPaint = .035;
const terrainStep = 12;

export function roadPoint(track, distance, lane = 0, height = 0, target = new THREE.Vector3()) {
  const { x, z, heading } = trackPose(track, distance);
  return target.set(x + lane * Math.cos(heading),
    trackElevation(track, distance) + lane * trackBank(track, distance) + height,
    -z + lane * Math.sin(heading));
}

function randomSeed(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

class Surface {
  positions = [];
  colors = [];
  palette = new Map();

  triangle(a, b, c, color) {
    if (typeof color === "string") {
      if (!this.palette.has(color)) this.palette.set(color, new THREE.Color(color));
      color = this.palette.get(color);
    }
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.colors.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
  }

  quad(a, b, c, d, color) {
    this.triangle(a, b, c, color);
    this.triangle(c, b, d, color);
  }

  mesh(fog = true) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog }));
  }
}

function makeTerrain(track, theme, group) {
  const course = Array.from({ length: track.length / step }, (_, index) => {
    const distance = index * step;
    const center = roadPoint(track, distance);
    const heading = trackPose(track, distance).heading;
    return { center, bank: trackBank(track, distance), x: Math.cos(heading), z: Math.sin(heading) };
  });
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const margin = 650;
  const originX = minX - margin;
  const originZ = -maxZ - margin;
  const columns = Math.ceil((maxX - minX + margin * 2) / terrainStep);
  const rows = Math.ceil((maxZ - minZ + margin * 2) / terrainStep);
  const elevation = course.reduce((sum, { center }) => sum + center.y, 0) / course.length;
  const ground = new THREE.Color(theme.roads[0].dirt);
  const shades = Array.from({ length: 11 }, (_, i) => ground.clone().multiplyScalar(.82 + i * .031));
  const surface = new Surface();

  function nearest(x, z) {
    let best = Infinity;
    let sample;
    for (const point of course) {
      const dx = x - point.center.x;
      const dz = z - point.center.z;
      const distance = dx * dx + dz * dz;
      if (distance < best) {
        best = distance;
        sample = point;
      }
    }
    return { ...sample, distance: Math.sqrt(best) };
  }

  const vertices = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: columns + 1 }, (_, column) => {
      const x = originX + column * terrainStep;
      const z = originZ + row * terrainStep;
      const { center, bank, distance, x: normalX, z: normalZ } = nearest(x, z);
      const lane = THREE.MathUtils.clamp((x - center.x) * normalX + (z - center.z) * normalZ, -12, 12);
      const close = center.y + bank * lane - 1.65;
      const hills = 4 * Math.sin(x / 54 + z / 45) + 3 * Math.cos(x / 39 - z / 82);
      const blend = THREE.MathUtils.smoothstep(distance, 21, 95);
      const y = THREE.MathUtils.lerp(close, elevation - 2 + hills * theme.relief, blend);
      return new THREE.Vector3(x, y, z);
    }));

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = vertices[row][column];
      const b = vertices[row][column + 1];
      const c = vertices[row + 1][column];
      const d = vertices[row + 1][column + 1];
      const shade = Math.round(5 + 2.4 * Math.sin(a.x * .025 + a.z * .011) + 2 * Math.cos(a.z * .043 - a.x * .019));
      surface.triangle(a, b, c, shades[shade]);
      surface.triangle(c, b, d, shades[shade + (shade < 8 ? 1 : -1)]);
    }
  }
  group.add(surface.mesh());

  function height(x, z) {
    const column = Math.floor((x - originX) / terrainStep);
    const row = Math.floor((z - originZ) / terrainStep);
    const a = vertices[row][column];
    const b = vertices[row][column + 1];
    const c = vertices[row + 1][column];
    const d = vertices[row + 1][column + 1];
    const tx = (x - a.x) / terrainStep;
    const tz = (z - a.z) / terrainStep;
    return tx + tz <= 1 ? a.y + tx * (b.y - a.y) + tz * (c.y - a.y) :
      d.y + (1 - tx) * (c.y - d.y) + (1 - tz) * (b.y - d.y);
  }
  return { nearest, height };
}

function makeRoad(track, theme, terrain, group) {
  const road = new Surface();
  const drift = new Surface();
  const boost = { "-1": new Surface(), "1": new Surface() };
  const zones = driftZones(track);
  const section = (distance) => {
    const pose = trackPose(track, distance);
    const width = trackRoadWidth(track, distance);
    const y = trackElevation(track, distance);
    const bank = trackBank(track, distance);
    const x = Math.cos(pose.heading);
    const z = Math.sin(pose.heading);
    return { width, point: (lane, raise = 0) => new THREE.Vector3(pose.x + lane * x, y + bank * lane + raise, -pose.z + lane * z) };
  };
  let near = section(0);
  for (let distance = 0; distance < track.length; distance += step) {
    const far = section(Math.min(distance + step, track.length));
    const band = Math.floor(distance / 8) % 2;
    const colors = theme.roads[band];
    const tunnel = track.tunnel && distance >= track.tunnel.start && distance < track.tunnel.end;
    const walls = hasTrackWalls(track, distance);
    const bend = trackCurvature(track, distance + step / 2, 15);
    const ribbon = (surface, color, a, b, c = a, d = b, lift = 0) =>
      surface.quad(near.point(a, lift), near.point(b, lift), far.point(c, lift), far.point(d, lift), color);
    ribbon(road, tunnel ? (band ? "#252339" : "#28263a") : colors.road,
      -near.width, near.width, -far.width, far.width);
    for (const side of [-1, 1]) {
      const nearEdge = side * near.width;
      const endEdge = side * far.width;
      const curb = side === Math.sign(bend) && Math.abs(bend) > .007 ?
        (band ? "#e45f51" : "#f5dfc8") : colors.curb;
      const nearShoulder = near.point(nearEdge + side * 4.4);
      const farShoulder = far.point(endEdge + side * 4.4);
      nearShoulder.y = terrain.height(nearShoulder.x, nearShoulder.z);
      farShoulder.y = terrain.height(farShoulder.x, farShoulder.z);
      road.quad(near.point(nearEdge + side * .55), nearShoulder, far.point(endEdge + side * .55), farShoulder, colors.gravel);
      ribbon(road, curb, nearEdge - side * .18, nearEdge + side * .55,
        endEdge - side * .18, endEdge + side * .55, roadPaint);
      ribbon(road, theme.edge, nearEdge - side * .49, nearEdge - side * .34,
        endEdge - side * .49, endEdge - side * .34, roadPaint);
      if (zones.some(({ start, end }) => distance + step / 2 >= start && distance + step / 2 <= end)) {
        ribbon(drift, band ? "#65c8c0" : "#a8ebe2", nearEdge + side * .25, nearEdge + side * .51,
          endEdge + side * .25, endEdge + side * .51, roadPaint * 2);
      }
      if (track.boostStrip && distance >= track.boostStrip.start && distance < track.boostStrip.end) {
        const inner = side * .85;
        const outer = nearEdge - side * .7;
        const middle = (inner + outer) / 2;
        ribbon(boost[side], "#604559", inner, outer, inner, outer, roadPaint);
        const peak = far.point(middle, roadPaint * 2);
        const start = near.point(inner, roadPaint * 2);
        const end = near.point(outer, roadPaint * 2);
        const inside = near.point(middle, roadPaint * 2).lerp(peak, .55);
        boost[side].triangle(start, peak, inside, "#f5a777");
        boost[side].triangle(inside, peak, end, "#f5a777");
      }
      if (walls || tunnel) {
        const stone = track.walls?.stoneSide === side && distance >= track.walls.start && distance < track.walls.end;
        const a = nearEdge + side * (tunnel ? 2 : 1.41);
        const b = endEdge + side * (tunnel ? 2 : 1.41);
        const height = tunnel ? 7.3 : stone ? 3.2 : 1.16;
        const wallColor = tunnel ? (band ? "#3d344e" : "#483d56") : stone ? (band ? "#826c64" : "#90796c") : (band ? "#50465e" : "#65576d");
        road.quad(near.point(a, -.32), near.point(a, height), far.point(b, -.32), far.point(b, height), wallColor);
        const marker = tunnel ? 2.1 : stone ? .95 : height;
        road.quad(near.point(a - side * .022, marker - .14), near.point(a - side * .022, marker),
          far.point(b - side * .022, marker - .14), far.point(b - side * .022, marker),
          tunnel ? "#80d9df" : (band ? "#d799aa" : "#f0d7bc"));
        if (!tunnel) ribbon(road, stone ? "#b59a83" : "#c7a6ab", a - .11, a + .11, b - .11, b + .11, height);
      }
    }
    if (distance % 20 < 8) ribbon(road, theme.center, -.075, .075, -.075, .075, roadPaint);
    if (distance === 0) {
      const middle = section(2);
      for (let i = 0; i < 12; i += 1) {
        const left = -near.width + i * near.width / 6;
        const right = left + near.width / 6;
        const light = i % 2 ? "#f5d6be" : "#252032";
        const dark = i % 2 ? "#252032" : "#f5d6be";
        road.quad(near.point(left, .071), near.point(right, .071), middle.point(left, .071), middle.point(right, .071), light);
        road.quad(middle.point(left, .071), middle.point(right, .071), far.point(left, .071), far.point(right, .071), dark);
      }
    }
    if (tunnel) {
      ribbon(road, band ? "#342d46" : "#38314c", -near.width - 2, near.width + 2,
        -far.width - 2, far.width + 2, 7.3);
      if (distance % 24 === 0) ribbon(road, "#f5d9bb", -1.2, 1.2, -1.2, 1.2, 7.25);
      if (distance === track.tunnel.start || distance + step === track.tunnel.end) {
        const portal = distance === track.tunnel.start ? near : far;
        const width = portal.width + 2;
        for (const side of [-1, 1]) {
          road.quad(portal.point(side * width), portal.point(side * (width + 1)),
            portal.point(side * width, 7.3), portal.point(side * (width + 1), 8.15), "#6e5d75");
        }
        road.quad(portal.point(-width, 7.3), portal.point(width, 7.3),
          portal.point(-width - 1, 8.15), portal.point(width + 1, 8.15), "#6e5d75");
      }
    }
    near = far;
  }
  group.add(road.mesh());
  const driftPaint = drift.mesh();
  group.add(driftPaint);
  const pads = track.boostStrip ? { "-1": boost[-1].mesh(), "1": boost[1].mesh() } : null;
  if (pads) group.add(pads[-1], pads[1]);
  return { driftPaint, pads };
}

function makeScenery(track, theme, terrain, group) {
  const random = randomSeed(4280);
  const paint = { conifer: "#2b5050", trunk: "#493c40", crate: "#557a79", cap: "#866374", lamp: "#ffd9b2", post: "#514454" };
  const shapes = {
    rock: new THREE.DodecahedronGeometry(1, 0),
    conifer: new THREE.ConeGeometry(1, 1, 6),
    trunk: new THREE.CylinderGeometry(.7, 1, 1, 5),
    crate: new THREE.BoxGeometry(1, 1, 1),
    cap: new THREE.BoxGeometry(1, 1, 1),
    lamp: new THREE.BoxGeometry(1, 1, 1),
    post: new THREE.BoxGeometry(1, 1, 1),
  };
  const instances = Object.fromEntries(Object.keys(shapes).map((name) => [name, []]));
  const buildings = theme.buildings;
  const add = (name, x, y, z, width, height, depth, angle, color = paint[name]) =>
    instances[name].push({ x, y, z, width, height, depth, angle, color });
  for (let distance = 0; distance < track.length; distance += 14) {
    const { heading } = trackPose(track, distance);
    const tunnel = track.tunnel && distance >= track.tunnel.start - 10 && distance <= track.tunnel.end + 10;
    const width = trackRoadWidth(track, distance);
    if (!tunnel && !hasTrackWalls(track, distance) && distance % 28 === 0) {
      for (const side of [-1, 1]) {
        const p = roadPoint(track, distance, (width + .9) * side);
        add("post", p.x, p.y + .17, p.z, .16, 1.45, .16, heading);
        add("lamp", p.x, p.y + .83, p.z, .21, .22, .2, heading, theme.posts[side < 0 ? 0 : 1]);
      }
    }
    for (const side of [-1, 1]) {
      const lane = (width + (buildings ? 13 + random() * 60 : 10 + random() * 86)) * side;
      const p = roadPoint(track, distance, lane);
      if (tunnel) continue;
      const clearance = terrain.nearest(p.x, p.z).distance;
      if (clearance < width + 10) continue;
      const base = terrain.height(p.x, p.z);
      const size = 1.25 + 4.6 * random();
      const angle = heading + (random() - .5) * 2;
      if (buildings) {
        const facade = size * 2.1 + 4;
        const depth = size * 1.4 + 4;
        if (clearance < width + Math.hypot(facade, depth) / 2 + 3) continue;
        const floors = 2 + Math.floor(size);
        const height = floors * 3.2;
        add("crate", p.x, base + height / 2, p.z, facade, height, depth, heading, buildings[Math.floor(random() * buildings.length)]);
        add("cap", p.x, base + height, p.z, facade + .3, .45, depth + .3, heading, "#524752");
        const x = p.x - side * (facade / 2 + .08) * Math.cos(heading);
        const z = p.z - side * (facade / 2 + .08) * Math.sin(heading);
        for (let floor = 1; floor < floors; floor += 1) {
          add("cap", x, base + floor * 3.2 + .7, z, .12, 1.05, depth * .73, heading, "#4d4657");
        }
      } else if (track.theme === "forest") {
        add("trunk", p.x, base + size * .5, p.z, size * .105, size, size * .105, angle);
        add("conifer", p.x, base + size * 1.42, p.z, size * .58, size * 1.62, size * .58, angle);
        add("conifer", p.x, base + size * 1.95, p.z, size * .42, size * 1.32, size * .42, angle, "#335957");
      } else if (track.theme === "port") {
        const height = 2.6 + Math.floor(size / 2) * 1.2;
        add("crate", p.x, base + height * .48, p.z, size * 2.2, height, 3.2, angle,
          random() > .5 ? "#3c666d" : "#68526d");
        add("cap", p.x, base + height * .98, p.z, size * 2.24, .12, 3.24, angle);
        const pole = roadPoint(track, distance, side * (width + 4.5));
        if (distance % 56 === 0 && !hasTrackWalls(track, distance) && terrain.nearest(pole.x, pole.z).distance > width + 2) {
          add("post", pole.x, pole.y + 2.1, pole.z, .14, 6.4, .14, angle);
          add("lamp", pole.x, pole.y + 5.3, pole.z, .68, .14, .29, angle);
        }
      } else {
        const peak = track.theme === "salt" ? size * .19 : size * (size > 4 ? .88 : .43);
        add("rock", p.x, base + peak * .1, p.z, size, peak, size * .83, angle, theme.rocks[Math.floor(random() * 3)]);
      }
    }
  }
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (const [name, data] of Object.entries(instances)) {
    if (!data.length) {
      shapes[name].dispose();
      continue;
    }
    const material = name === "lamp" ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial({ flatShading: true });
    const mesh = new THREE.InstancedMesh(shapes[name], material, data.length);
    for (const [index, item] of data.entries()) {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.y = -item.angle;
      dummy.scale.set(item.width, item.height, item.depth);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.set(item.color));
    }
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

function makeBoards(track, group) {
  const sharedPole = new THREE.BoxGeometry(.09, 2.4, .09);
  const polePaint = new THREE.MeshBasicMaterial({ color: "#655764" });
  const plate = new THREE.PlaneGeometry(1.48, .77);
  const labels = new Map();
  for (const [distance, { label, side }] of track.brakingBoards) {
    if (!labels.has(label)) {
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#f4e3d4";
      ctx.fillRect(0, 0, 128, 64);
      ctx.fillStyle = "#df6c60";
      ctx.fillRect(0, 0, 10, 64);
      ctx.fillStyle = "#251e31";
      ctx.font = "900 45px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 68, 34);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      labels.set(label, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
    }
    const position = roadPoint(track, distance, side * (trackRoadWidth(track, distance) + 1.8));
    const board = new THREE.Mesh(plate, labels.get(label));
    board.position.copy(position).y += 2.08;
    board.rotation.y = -trackPose(track, distance).heading;
    const pole = new THREE.Mesh(sharedPole, polePaint);
    pole.position.copy(position).y += .8;
    group.add(board, pole);
  }
}

function makeMountains(track, theme, group) {
  const cx = (track.bounds.minX + track.bounds.maxX) / 2;
  const cz = -(track.bounds.minZ + track.bounds.maxZ) / 2;
  const random = randomSeed(217);
  for (let layer = 0; layer < 3; layer += 1) {
    const radius = 1500 + (2 - layer) * 480;
    const surface = new Surface();
    const rock = new THREE.Color(theme.mountains[layer]);
    const light = rock.clone().multiplyScalar(1.11);
    const vertices = Array.from({ length: 77 }, (_, i) => {
      const angle = i * Math.PI * 2 / 77;
      return new THREE.Vector3(cx + Math.cos(angle) * radius,
        24 + (1.3 + Math.sin(angle * 5 + layer) + 1.44 * random()) * (layer + 1) * 26 * theme.relief,
        cz + Math.sin(angle) * radius);
    });
    for (let i = 0; i < vertices.length; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      const left = a.clone().lerp(new THREE.Vector3(cx, 0, cz), .11).setY(-85);
      const right = b.clone().lerp(new THREE.Vector3(cx, 0, cz), .11).setY(-85);
      surface.triangle(left, right, a, rock);
      surface.triangle(a, right, b, light);
    }
    group.add(surface.mesh(false));
  }
}

export function makeWorld(track, theme) {
  const root = new THREE.Group();
  const terrain = makeTerrain(track, theme, root);
  const marks = makeRoad(track, theme, terrain, root);
  makeScenery(track, theme, terrain, root);
  makeBoards(track, root);
  makeMountains(track, theme, root);
  function surfaceHeight(distance, lane, point) {
    const width = trackRoadWidth(track, distance);
    const edge = width + .55;
    const offset = Math.abs(lane);
    if (offset <= edge) return point.y;
    const shoulder = width + 4.4;
    if (offset >= shoulder) return terrain.height(point.x, point.z);
    const side = Math.sign(lane);
    const inner = roadPoint(track, distance, edge * side);
    const outer = roadPoint(track, distance, shoulder * side);
    return THREE.MathUtils.lerp(inner.y, terrain.height(outer.x, outer.z), (offset - edge) / (shoulder - edge));
  }
  return { root, ...marks, surfaceHeight };
}

export function disposeWorld(root) {
  const resources = new Set();
  root.traverse(({ geometry, material }) => {
    if (geometry) resources.add(geometry);
    if (material) resources.add(material);
    if (material?.map) resources.add(material.map);
  });
  for (const resource of resources) resource.dispose();
}
