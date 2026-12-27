import * as THREE from "./vendor/three-0.187.0/three.module.js";
import { GLTFLoader } from "./vendor/three-0.187.0/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "./vendor/three-0.187.0/addons/utils/BufferGeometryUtils.js";
import { sampleCarSurface } from "./car-3d.mjs?v=20";
import { defaultTune, paint, rims } from "./garage.mjs?v=12.2";
import { roadPoint } from "./scene-world.mjs?v=20";
import { trackPose } from "./tracks.mjs?v=20";
import { editCoupeBody } from "./car-body.mjs?v=13";

const sourceUrl = new URL("./assets/mid-engine-sports-coupe.glb", import.meta.url);
const wheelNames = ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"];
const interior = new Set(["Skin", "Carpet", "Headliner_Dark", "Seat", "Seat_Insert", "Screens", "Screen_Edge",
  "Speaker", "Belt", "Belt_Red", "Pedal", "Chassis", "Spring", "Damper", "Pad"]);
export const coupeWheelbase = { frontAxle: 1.3, rearAxle: -1.34, frontHalfTrack: .830, rearHalfTrack: .825 };

function recessUndertray(body) {
  const undertray = body.children.find((part) => part.isMesh && part.material.name === "Under");
  if (!undertray) return;
  const geometry = undertray.geometry.clone();
  const position = geometry.attributes.position;
  const anchor = .44;
  // The low tray extends across the rim barrels. Taper it inboard around each axle.
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    if (Math.abs(x) <= anchor || position.getY(i) > .25) continue;
    const z = position.getZ(i);
    const front = z > 0;
    const axle = front ? coupeWheelbase.frontAxle : coupeWheelbase.rearAxle;
    const clearance = 1 - THREE.MathUtils.smoothstep(Math.abs(z - axle), .37, .55);
    const width = Math.abs(x) - anchor;
    const inset = width * clearance * (front ? .80 : .68);
    position.setX(i, x - Math.sign(x) * inset);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  undertray.geometry = geometry;
}

export async function loadCarAsset() {
  const { scene } = await new GLTFLoader().loadAsync(sourceUrl.href);
  const body = scene.getObjectByName("Body");
  if (!body || wheelNames.some((name) => !scene.getObjectByName(name))) {
    throw new Error("Missing required coupe nodes");
  }
  editCoupeBody(body);
  recessUndertray(body);
  return scene;
}

function makeWing(style, paintMaterial) {
  const wing = new THREE.Group();
  const carbon = new THREE.MeshStandardMaterial({ color: "#222731", roughness: .36, metalness: .39 });
  const box = (width, height, depth, x, y, z, material = carbon) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    part.position.set(x, y, z);
    wing.add(part);
    return part;
  };
  const trackWing = style === "track";
  const height = trackWing ? 1.255 : 1.095;
  const width = trackWing ? .928 : .87;
  const chord = trackWing ? .175 : .197;
  for (const side of [-1, 1]) {
    const mount = box(.066, height - .80, .104, side * (trackWing ? .50 : .62), (height + .84) / 2, 1.88);
    mount.rotation.x = -.27;
    const plate = box(.038, trackWing ? .123 : .105, chord * 1.98, side * width, height, 1.955,
      trackWing ? paintMaterial : carbon);
    if (trackWing) {
      const { uv } = plate.geometry.attributes;
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, 0, .5);
    }
  }
  const vertices = [];
  const indices = [];
  const sections = 16;
  const contour = 22;
  for (let i = 0; i <= sections; i += 1) {
    const u = i * 2 / sections - 1;
    for (let j = 0; j <= contour; j += 1) {
      const angle = j * Math.PI * 2 / contour;
      vertices.push(u * width,
        height + .029 * Math.sin(angle) + .054 * Math.cos(angle) + .021 * (1 - u * u),
        1.95 + chord * Math.cos(angle) - .045 * (1 - u * u));
      if (i < sections && j < contour) {
        const a = i * (contour + 1) + j;
        const b = a + contour + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const foil = new THREE.BufferGeometry();
  foil.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  foil.setIndex(indices);
  foil.computeVertexNormals();
  wing.add(new THREE.Mesh(foil, carbon));
  return wing;
}

function mergeGhostShell(body, material) {
  const pieces = [];
  const point = new THREE.Vector3();
  for (const part of [...body.children]) {
    if (!part.isMesh) continue;
    body.remove(part);
    if (interior.has(part.material.name)) continue;
    part.updateMatrix();
    const { index, attributes } = part.geometry;
    const count = index?.count ?? attributes.position.count;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      point.fromBufferAttribute(attributes.position, index ? index.getX(i) : i)
        .applyMatrix4(part.matrix).toArray(positions, i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    pieces.push(geometry);
  }
  if (pieces.length) body.add(new THREE.Mesh(mergeGeometries(pieces), material));
}

function makeShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(32, 32, 8, 32, 32, 32);
  gradient.addColorStop(0, "#0b0c16d2");
  gradient.addColorStop(.59, "#0b0c1672");
  gradient.addColorStop(1, "#0b0c1600");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 5.3),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = .011;
  return shadow;
}

export function makeAssetCar(source, spectral = false) {
  const root = new THREE.Group();
  root.name = "MidEngineSportsCoupe";
  const chassis = new THREE.Group();
  const imported = source.clone(true);
  const body = imported.getObjectByName("Body");
  imported.rotation.y = Math.PI;
  chassis.add(imported);
  root.add(chassis);
  const ghostPaint = spectral ? new THREE.MeshBasicMaterial({ color: "#88cfe4", transparent: true, opacity: .4, depthWrite: false }) : null;
  const sharedMaterials = new Map();
  let paintMaterial;
  let tail;
  const rimMaterials = [];
  const clonedMaterials = new Map();
  for (const part of body.children) {
    if (!part.isMesh) continue;
    const name = part.material.name;
    if (spectral) continue;
    if (name === "Paint_Racing_Blue" || name === "LED_Red") {
      if (!clonedMaterials.has(part.material)) clonedMaterials.set(part.material, part.material.clone());
      const material = clonedMaterials.get(part.material);
      part.material = material;
      if (name === "LED_Red") tail = material;
      else {
        paintMaterial = material;
        paintMaterial.side = THREE.DoubleSide;
      }
    }
  }
  if (spectral) {
    paintMaterial = ghostPaint;
    mergeGhostShell(body, ghostPaint);
  } else root.add(makeShadow());

  const wheels = wheelNames.map((name, index) => {
    const wheel = body.getObjectByName(name);
    const pivot = new THREE.Group();
    const rolling = new THREE.Group();
    const parent = wheel.parent;
    pivot.position.copy(wheel.position);
    wheel.position.set(0, 0, 0);
    parent.add(pivot);
    pivot.add(rolling);
    rolling.add(wheel);
    wheel.traverse((part) => {
      if (!part.isMesh) return;
      if (spectral) part.material = ghostPaint;
      else if (part.material.name === "Alloy" || part.material.name === "Alloy_Dark" || part.material.name === "Cap") {
        const original = part.material;
        if (!sharedMaterials.has(original)) {
          const clone = original.clone();
          sharedMaterials.set(original, clone);
          rimMaterials.push({ material: clone, shade: original.name === "Alloy_Dark" ? .40 : 1 });
        }
        part.material = sharedMaterials.get(original);
      }
    });
    return { pivot, rolling, front: index < 2, radius: index < 2 ? .33 : .355 };
  });
  const steeringWheel = body.getObjectByName("Steering_Wheel");
  const steeringBase = steeringWheel?.quaternion.clone();
  if (spectral && steeringWheel) steeringWheel.visible = false;
  const wings = new Map(["gt", "track"].map((style) => {
    const wing = makeWing(style, paintMaterial);
    if (spectral) wing.traverse((part) => { if (part.isMesh) part.material = ghostPaint; });
    chassis.add(wing);
    return [style, wing];
  }));
  const flameGeometry = new THREE.ConeGeometry(.053, 1, 8);
  const flamePaint = new THREE.MeshBasicMaterial({ color: "#8edeff" });
  const flames = spectral ? [] : [-.10, .10].map((x) => {
    const flame = new THREE.Mesh(flameGeometry, flamePaint);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(x, .495, 2.24);
    flame.visible = false;
    chassis.add(flame);
    return flame;
  });

  let applied;
  function tune(spec) {
    if (applied === spec) return;
    applied = spec;
    if (!spectral) {
      paintMaterial.color.set(paint[spec.paint].color);
      for (const { material, shade } of rimMaterials) material.color.set(rims[spec.rims].color).multiplyScalar(shade);
    }
    for (const [style, wing] of wings) wing.visible = spec.spoiler === style;
  }
  tune(defaultTune);
  return {
    root,
    tune,
    setFade(fade) {
      if (ghostPaint) ghostPaint.opacity = fade * .4;
    },
    update(world, track, distance, lane, run) {
      roadPoint(track, distance, lane, 0, root.position);
      const { y, pitch, roll } = sampleCarSurface(world, track, distance, lane, run.yaw, coupeWheelbase);
      root.position.y = y;
      root.rotation.set(pitch, -trackPose(track, distance).heading - run.yaw, roll, "YXZ");
      chassis.rotation.z = -(run.driftAngle ?? 0) * (run.driftDirection ?? 0) * .029;
      const steer = run.steering ?? 0;
      const lock = THREE.MathUtils.lerp(.47, .24, THREE.MathUtils.clamp((run.speed ?? 0) / 55, 0, 1));
      for (const wheel of wheels) {
        wheel.rolling.rotation.x = (distance % (2 * Math.PI * wheel.radius)) / wheel.radius;
        if (wheel.front) wheel.pivot.rotation.y = -steer * lock;
      }
      if (steeringWheel) {
        steeringWheel.quaternion.copy(steeringBase);
        steeringWheel.rotateZ(-steer * 1.15);
      }
      if (tail) tail.emissiveIntensity = run.braking > .17 ? 1.65 : .69;
      for (const flame of flames) {
        flame.visible = run.boost > .04;
        flame.scale.y = run.boost * (.75 + .23 * Math.sin(distance * .72) ** 2);
        flame.position.z = 2.24 + flame.scale.y * .45;
      }
    },
  };
}
