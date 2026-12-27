import * as THREE from "./vendor/three-0.187.0/three.module.js";

const isDuct = (p) => Math.abs(p.x) > .835 && p.y > .405 && p.y < .768 && p.z > -.879 && p.z < -.494;
const isFuelFlap = (p) => Math.abs(p.x) > .89 && p.y > .746 && p.y < .854 && p.z > -1.370 && p.z < -1.230;
const isRoofLine = (p) => Math.abs(p.x) > .397 && Math.abs(p.x) < .625 &&
  p.y > .978 && p.z > -.61 && p.z < .45;
const isHood = (p) => Math.abs(p.x) <= .664 && p.y >= .505 && p.y <= .798 && p.z >= .942 && p.z <= 1.954;

function fitSurface(samples, degree) {
  const matrix = Array.from({ length: degree }, (_, row) =>
    Array.from({ length: degree + 1 }, (_, column) => Number(row === column) * .03));
  for (const { terms, height, weight } of samples) {
    for (let row = 0; row < degree; row += 1) {
      for (let column = 0; column < degree; column += 1) matrix[row][column] += terms[row] * terms[column] * weight;
      matrix[row][degree] += terms[row] * height * weight;
    }
  }
  for (let i = 0; i < degree; i += 1) {
    let pivot = i;
    for (let row = i + 1; row < degree; row += 1) {
      if (Math.abs(matrix[row][i]) > Math.abs(matrix[pivot][i])) pivot = row;
    }
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    const scale = matrix[i][i];
    for (let column = i; column <= degree; column += 1) matrix[i][column] /= scale;
    for (let row = 0; row < degree; row += 1) {
      if (row === i) continue;
      const factor = matrix[row][i];
      for (let column = i; column <= degree; column += 1) matrix[row][column] -= factor * matrix[i][column];
    }
  }
  const coefficients = matrix.map((row) => row[degree]);
  return (terms) => coefficients.reduce((height, value, i) => height + value * terms[i], 0);
}

function hoodTerms(x, z) {
  const u = x / .66;
  const v = (z - 1.448) / .505;
  return [1, v, v * v, v ** 3, u * u, u * u * v, u * u * v * v, u ** 4];
}

function sideTerms(y, z) {
  const u = (y - .583) / .222;
  const v = (z + .681) / .213;
  return [1, u, v, u * u, u * v, v * v, u ** 3, u * u * v];
}

function readTopology(geometry) {
  const { position, normal } = geometry.attributes;
  const ids = new Map();
  const pointIds = [];
  const points = [];
  const indices = geometry.index.array;
  const probe = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    probe.fromBufferAttribute(position, i);
    const key = probe.toArray().map((n) => Math.round(n * 1e5)).join("/");
    if (!ids.has(key)) {
      ids.set(key, points.length);
      points.push({ point: probe.clone(), normal: new THREE.Vector3(), raw: [], neighbors: new Set() });
    }
    const id = ids.get(key);
    pointIds.push(id);
    points[id].raw.push(i);
    points[id].normal.add(probe.fromBufferAttribute(normal, i));
  }
  for (const point of points) point.normal.normalize();
  const edges = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j += 1) {
      const a = pointIds[indices[i + j]];
      const b = pointIds[indices[i + (j + 1) % 3]];
      if (a === b) continue;
      points[a].neighbors.add(b);
      points[b].neighbors.add(a);
      const key = a < b ? a + "/" + b : b + "/" + a;
      const edge = edges.get(key) ?? { a, b, count: 0 };
      edge.count++;
      edges.set(key, edge);
    }
  }
  return { points, edges };
}

function makePaintSampler(topology) {
  const radius = .11;
  const cells = new Map();
  const pointCell = (value) => Math.floor(value / radius);
  const key = (x, y, z) => `${x}/${y}/${z}`;
  for (const { point, normal } of topology.points) {
    const id = key(pointCell(point.x), pointCell(point.y), pointCell(point.z));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push({ point: point.clone(), normal: normal.clone() });
  }
  const delta = new THREE.Vector3();
  return (point, reference) => {
    const x = pointCell(point.x);
    const y = pointCell(point.y);
    const z = pointCell(point.z);
    const normal = new THREE.Vector3();
    let distance = 0;
    let sum = 0;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const samples = cells.get(key(x + dx, y + dy, z + dz));
          if (!samples) continue;
          for (const sample of samples) {
            delta.subVectors(sample.point, point);
            const separation = delta.lengthSq() / (radius * radius);
            const agreement = reference.dot(sample.normal);
            if (separation >= 1 || agreement <= .63) continue;
            const weight = (1 - separation) ** 2 * THREE.MathUtils.smoothstep(agreement, .63, .93);
            normal.addScaledVector(sample.normal, weight);
            distance += delta.dot(sample.normal) / agreement * weight;
            sum += weight;
          }
        }
      }
    }
    return { normal: sum ? normal.normalize() : reference, lift: sum ? distance / sum : 0 };
  };
}

function quarterCoordinates(point) {
  return [(Math.abs(point.x) - point.y - .06) / .32, (point.z + .94) / .67];
}

function quarterTerms(u, v) {
  return [1, u, v, u * u, u * v, v * v, u ** 3, u * u * v, u * v * v, v ** 3,
    u ** 4, u ** 3 * v, u * u * v * v, u * v ** 3, u ** 5, u ** 4 * v, u ** 3 * v * v];
}

function quarterBlend(point) {
  return THREE.MathUtils.smoothstep(Math.abs(point.x), .56, .64) *
    THREE.MathUtils.smoothstep(point.y, .62, .72) *
    THREE.MathUtils.smoothstep(point.z, -1.90, -1.51) *
    (1 - THREE.MathUtils.smoothstep(point.z, -.26, .12));
}

function softenQuarterHighlights(body, material) {
  const steps = 32;
  const data = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i += 1) {
    const blend = i / (steps - 1);
    data[i * 4] = Math.round(255 * (1 - blend));
    data[i * 4 + 1] = Math.round(255 * THREE.MathUtils.lerp(.4 / .88, 1, blend));
    data[i * 4 + 2] = Math.round(255 * (1 - .48 * blend));
    data[i * 4 + 3] = 255;
  }
  const finish = new THREE.DataTexture(data, steps, 1);
  finish.magFilter = finish.minFilter = THREE.LinearFilter;
  finish.needsUpdate = true;
  material.roughness = .88;
  material.roughnessMap = material.clearcoatMap = material.metalnessMap = finish;
  material.clearcoatRoughness = .18;
  const point = new THREE.Vector3();
  for (const part of body.children) {
    if (!part.isMesh || part.material !== material) continue;
    const { geometry } = part;
    const { position } = geometry.attributes;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i);
      uv[i * 2] = quarterBlend(point);
      uv[i * 2 + 1] = .5;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }
}

function makeQuarterProfile(topology) {
  const bins = new Map();
  for (const { point, normal } of topology.points) {
    const x = Math.abs(point.x);
    if (x < .59 || point.y < .65 || point.y > .93 || point.z < -1.65 || point.z > -.25) continue;
    if (Math.sign(point.x) * normal.x + normal.y < .95) continue;
    const [u, v] = quarterCoordinates(point);
    const key = `${Math.round(u * 18)}/${Math.round(v * 18)}`;
    const height = x + point.y;
    const current = bins.get(key);
    if (!current || height > current.height) bins.set(key, { height, terms: quarterTerms(u, v), weight: 1 });
  }
  const evaluate = fitSurface([...bins.values()], 17);
  const profile = (u, v) => evaluate(quarterTerms(u, v));
  return (point, normal) => {
    const x = Math.abs(point.x);
    const strength = THREE.MathUtils.smoothstep(x, .58, .66) *
      THREE.MathUtils.smoothstep(point.y, .63, .72) *
      THREE.MathUtils.smoothstep(point.z, -1.69, -1.36) *
      (1 - THREE.MathUtils.smoothstep(point.z, -.34, -.19));
    if (strength < .001) return;
    const side = Math.sign(point.x);
    const [u, v] = quarterCoordinates(point);
    const lift = THREE.MathUtils.clamp((profile(u, v) - x - point.y) * .5, -.018, .018) * strength * .60;
    const du = (profile(u + .001, v) - profile(u - .001, v)) / .00064;
    const dz = (profile(u, v + .001) - profile(u, v - .001)) / .00134;
    const smooth = new THREE.Vector3(side * (1 - du), 1 + du, -dz).normalize();
    point.x += side * lift;
    point.y += lift;
    normal.lerp(smooth, strength * .48).normalize();
    return true;
  };
}

function refinePaint(topology, geometry, sample, quarterProfile) {
  const { position, normal } = geometry.attributes;
  for (const vertex of topology.points) {
    const { point, raw } = vertex;
    const roof = isRoofLine(point);
    if (roof) {
      const outward = new THREE.Vector3(Math.sign(point.x) * .53, .85, 0);
      vertex.normal.lerp(sample(point, outward).normal, .73).normalize();
    }
    if (!quarterProfile(point, vertex.normal) && !roof) continue;
    for (const i of raw) {
      position.setXYZ(i, point.x, point.y, point.z);
      normal.setXYZ(i, vertex.normal.x, vertex.normal.y, vertex.normal.z);
    }
  }
  normal.needsUpdate = position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function hoodPatch(topology, geometry) {
  const { points, edges } = topology;
  const visited = new Set();
  let hood = [];
  for (const [seed, { point }] of points.entries()) {
    if (visited.has(seed) || !isHood(point)) continue;
    const stack = [seed];
    const component = [];
    while (stack.length) {
      const id = stack.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      component.push(id);
      stack.push(...points[id].neighbors);
    }
    if (component.length > hood.length && component.every((id) => isHood(points[id].point))) hood = component;
  }
  if (!hood.length) return;
  const region = new Set(hood);
  const rim = new Set();
  for (const { a, b, count } of edges.values()) {
    if (count === 1 && region.has(a) && region.has(b)) {
      rim.add(a);
      rim.add(b);
    }
  }
  // Relax height alone, pinning the hood's stamped perimeter in place.
  const free = hood.filter((id) => !rim.has(id)).map((id) => {
    const { point, neighbors } = points[id];
    const links = [...neighbors].map((other) => {
      const end = points[other].point;
      const distance = Math.hypot(point.x - end.x, point.z - end.z);
      return { id: other, weight: 1 / Math.max(distance, .008) };
    });
    return { id, links, weight: links.reduce((sum, link) => sum + link.weight, 0) };
  });
  const heights = Float32Array.from(points, ({ point }) => point.y);
  for (let pass = 0; pass < 105; pass += 1) {
    for (const { id, links, weight } of free) {
      let total = 0;
      for (const link of links) total += heights[link.id] * link.weight;
      heights[id] += (total / weight - heights[id]) * 1.15;
    }
  }
  const fit = fitSurface(hood.map((id) => {
    const { point } = points[id];
    return { terms: hoodTerms(point.x, point.z), height: heights[id], weight: rim.has(id) ? 2 : .17 };
  }), 8);
  const profile = (x, z) => fit(hoodTerms(x, z));
  const border = [...rim].map((id) => {
    const { point } = points[id];
    return { point, offset: point.y - profile(point.x, point.z) };
  });
  const { position, normal } = geometry.attributes;
  for (const id of hood) {
    const { point, raw } = points[id];
    const { x, z } = point;
    if (!rim.has(id)) {
      let total = 0;
      let weights = 0;
      let nearest = Infinity;
      for (const { point: edge, offset } of border) {
        const distance = Math.hypot(edge.x - x, edge.z - z);
        const influence = 1 / Math.max(distance ** 3, 1e-8);
        nearest = Math.min(nearest, distance);
        total += offset * influence;
        weights += influence;
      }
      point.y = profile(x, z) + (total / weights) * Math.exp(-nearest * 28);
    }
    const delta = .001;
    const slopeX = (profile(x + delta, z) - profile(x - delta, z)) / (2 * delta);
    const slopeZ = (profile(x, z + delta) - profile(x, z - delta)) / (2 * delta);
    const direction = new THREE.Vector3(-slopeX, 1, -slopeZ).normalize();
    for (const i of raw) {
      position.setY(i, point.y);
      normal.setXYZ(i, direction.x, direction.y, direction.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function ductRings(topology) {
  const { points, edges } = topology;
  const adjacency = new Map();
  for (const { a, b, count } of edges.values()) {
    if (count !== 1 || !isDuct(points[a].point) || !isDuct(points[b].point)) continue;
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }
  const seen = new Set();
  const rings = [];
  for (const seed of adjacency.keys()) {
    if (seen.has(seed)) continue;
    const stack = [seed];
    const component = [];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      component.push(id);
      stack.push(...adjacency.get(id));
    }
    if (component.length < 24 || component.some((id) => adjacency.get(id).length !== 2)) continue;
    const ring = [seed];
    let previous = seed;
    let current = adjacency.get(seed)[0];
    while (current !== seed) {
      ring.push(current);
      const next = adjacency.get(current).find((id) => id !== previous);
      previous = current;
      current = next;
    }
    rings.push(ring.map((id) => points[id]));
  }
  return rings;
}

function makeSideProfile(topology, rings, geometry) {
  const radius = (p) => Math.hypot((p.y - .583) / .222, (p.z + .681) / .213);
  const near = (p) => Math.abs(p.x) > .875 && p.y > .332 && p.y < .812 && p.z > -.955 && p.z < -.423;
  const samples = topology.points.filter(({ point }) => near(point) && !isDuct(point) && radius(point) >= 1.07);
  const fit = fitSurface(samples.map(({ point }) => ({
    terms: sideTerms(point.y, point.z), height: Math.abs(point.x), weight: 1 / radius(point),
  })), 8);
  const x = (y, z) => fit(sideTerms(y, z));
  const slope = (side, y, z) => {
    const delta = .001;
    return new THREE.Vector3(side, -(x(y + delta, z) - x(y - delta, z)) / (2 * delta),
      -(x(y, z + delta) - x(y, z - delta)) / (2 * delta)).normalize();
  };
  const boundaries = new Set(rings.flat());
  const { position, normal } = geometry.attributes;
  for (const sample of topology.points) {
    const { point, raw } = sample;
    if (!near(point)) continue;
    const blend = boundaries.has(sample) ? 1 : 1 - THREE.MathUtils.smoothstep(radius(point), 1.04, 1.40);
    if (!blend) continue;
    const side = Math.sign(point.x);
    point.x = THREE.MathUtils.lerp(point.x, side * x(point.y, point.z), blend);
    sample.normal.lerp(slope(side, point.y, point.z), blend).normalize();
    for (const i of raw) {
      position.setX(i, point.x);
      normal.setXYZ(i, sample.normal.x, sample.normal.y, sample.normal.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { x, slope };
}

function makeDuctPatch(ring, profile, material, quarterProfile) {
  const center = new THREE.Vector3();
  for (const sample of ring) center.add(sample.point);
  center.divideScalar(ring.length);
  const side = Math.sign(center.x);
  center.x = side * profile.x(center.y, center.z);
  const positions = center.toArray();
  const indices = [];
  const bands = 4;
  const count = ring.length;
  const handedness = ring.reduce((sum, el, i) => {
    const next = ring[(i + 1) % count];
    return sum + el.point.y * next.point.z - el.point.z * next.point.y;
  }, 0);
  const triangle = (a, b, c) => {
    if (handedness * side > 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  };
  for (let band = 1; band <= bands; band += 1) {
    const t = band / bands;
    for (const [i, edge] of ring.entries()) {
      const y = THREE.MathUtils.lerp(center.y, edge.point.y, t);
      const z = THREE.MathUtils.lerp(center.z, edge.point.z, t);
      positions.push(side * profile.x(y, z), y, z);
      const here = 1 + (band - 1) * count + i;
      const next = 1 + (band - 1) * count + (i + 1) % count;
      if (band === 1) triangle(0, here, next);
      else {
        triangle(here - count, here, next);
        triangle(here - count, next, next - count);
      }
    }
  }
  const normals = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    point.fromArray(positions, i);
    const direction = profile.slope(side, point.y, point.z);
    quarterProfile(point, direction);
    point.toArray(positions, i);
    normals.push(...direction.toArray());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  const patch = new THREE.Mesh(geometry, material);
  patch.name = "SmoothedDuct";
  return patch;
}

function editTrim(part, material, sample) {
  const name = part.material.name;
  if (!["Gap", "Mesh_Hex", "Carbon"].includes(name)) return null;
  const { index, attributes } = part.geometry;
  const keep = [];
  const stripe = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i);
    const ib = index.getX(i + 1);
    const ic = index.getX(i + 2);
    a.fromBufferAttribute(attributes.position, ia);
    b.fromBufferAttribute(attributes.position, ib);
    c.fromBufferAttribute(attributes.position, ic);
    if ([a, b, c].every(isDuct) || (name === "Gap" && [a, b, c].every(isFuelFlap))) continue;
    center.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    if (name === "Gap" && isRoofLine(center)) stripe.push(ia, ib, ic);
    else keep.push(ia, ib, ic);
  }
  if (keep.length === index.count) return null;
  const trimmed = part.geometry.clone();
  trimmed.setIndex(keep);
  part.geometry = trimmed;
  if (!stripe.length) return null;
  const fill = trimmed.clone();
  fill.setIndex(stripe);
  const { position, normal } = fill.attributes;
  for (const i of new Set(stripe)) {
    a.fromBufferAttribute(position, i);
    b.set(Math.sign(a.x) * .53, .85, 0);
    const surface = sample(a, b);
    a.addScaledVector(b, THREE.MathUtils.clamp(surface.lift, 0, .013));
    position.setXYZ(i, a.x, a.y, a.z);
    normal.setXYZ(i, surface.normal.x, surface.normal.y, surface.normal.z);
  }
  fill.computeBoundingSphere();
  const paint = new THREE.Mesh(fill, material);
  paint.name = "PaintedRoofJoint";
  return paint;
}

export function editCoupeBody(body) {
  const shell = body.children.find((part) => part.isMesh && part.material.name === "Paint_Racing_Blue");
  if (!shell) throw new Error("Missing coupe paint geometry");
  shell.geometry = shell.geometry.clone();
  const topology = readTopology(shell.geometry);
  const rings = ductRings(topology);
  if (rings.length !== 2) throw new Error("Unexpected coupe intake boundaries");
  hoodPatch(topology, shell.geometry);
  const sideProfile = makeSideProfile(topology, rings, shell.geometry);
  const paintSampler = makePaintSampler(topology);
  const quarterProfile = makeQuarterProfile(topology);
  for (const part of [...body.children]) {
    if (!part.isMesh) continue;
    if (part.material.name === "Plate" || part.material.name === "Plate_Back") body.remove(part);
    else {
      const stripe = editTrim(part, shell.material, paintSampler);
      if (stripe) body.add(stripe);
    }
  }
  for (const ring of rings) body.add(makeDuctPatch(ring, sideProfile, shell.material, quarterProfile));
  refinePaint(topology, shell.geometry, paintSampler, quarterProfile);
  softenQuarterHighlights(body, shell.material);
}
