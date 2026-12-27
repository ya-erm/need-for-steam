import * as THREE from "./vendor/three-0.187.0/three.module.js";
import { createScene as createFlatScene } from "./scene.mjs?v=20";
import { createEffects, drawSpeedLines } from "./effects.mjs?v=20";
import { environments } from "./environments.mjs?v=20";
import { angleDelta, lapDistance, trackGrade, trackPose } from "./tracks.mjs?v=20";
import { disposeWorld, makeWorld, roadPoint } from "./scene-world.mjs?v=20";
import { makeCar } from "./car-3d.mjs?v=20";
import { coupeWheelbase, loadCarAsset, makeAssetCar } from "./car-asset.mjs?v=20";
import { defaultTune } from "./garage.mjs?v=12.2";
import { defaultGarageView, easeRaceView, neutralRaceView } from "./camera-input.mjs?v=20";

const { clamp, lerp } = THREE.MathUtils;
const worldUp = new THREE.Vector3(0, 1, 0);

function makeSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      skyTop: { value: new THREE.Color() },
      skyMiddle: { value: new THREE.Color() },
      skyHorizon: { value: new THREE.Color() },
      sunLight: { value: new THREE.Color() },
      sunShade: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3() },
      sunRadius: { value: .12 },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 skyTop, skyMiddle, skyHorizon, sunLight, sunShade, sunDirection;
      uniform float sunRadius;
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        float rise = max(ray.y, 0.0);
        vec3 paint = mix(skyHorizon, skyMiddle, smoothstep(0.0, 0.24, rise));
        paint = mix(paint, skyTop, smoothstep(0.11, 0.68, rise));
        float fromSun = length(ray - sunDirection);
        paint = mix(paint, sunShade, 0.29 * exp(-fromSun * 6.0));
        float disk = 1.0 - smoothstep(sunRadius, sunRadius + 0.0014, fromSun);
        float rim = (ray.y - sunDirection.y) / sunRadius;
        vec3 sun = mix(sunShade, sunLight, smoothstep(-1.0, 0.68, rim));
        sun *= 1.0 - 0.085 * step(0.79, fract(rim * 7.0)) * (1.0 - smoothstep(-0.9, 0.52, rim));
        gl_FragColor = vec4(mix(paint, sun, disk), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2900, 24, 16), material);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

function colourSky(sky, theme) {
  const { moon } = theme;
  const uniforms = sky.material.uniforms;
  uniforms.skyTop.value.set(theme.sky[0]);
  uniforms.skyMiddle.value.set(theme.sky[1]);
  uniforms.skyHorizon.value.set(theme.sky[2]);
  uniforms.sunLight.value.set(moon.colors[0]);
  uniforms.sunShade.value.set(moon.colors[2]);
  uniforms.sunDirection.value.set((moon.x - .5) * 1.75, .035 + (1 - moon.y) * .14, -1).normalize();
  uniforms.sunRadius.value = moon.size * .73;
}

function makeRaceEffects(scene) {
  const effects = createEffects(0, -coupeWheelbase.rearAxle, coupeWheelbase.rearHalfTrack);
  const marks = new THREE.BufferGeometry();
  const markVertices = new THREE.BufferAttribute(new Float32Array(1800 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  marks.setAttribute("position", markVertices);
  const streaks = new THREE.Mesh(marks, new THREE.MeshBasicMaterial({ color: "#171424", side: THREE.DoubleSide }));
  streaks.frustumCulled = false;
  const puffs = new THREE.BufferGeometry();
  const puffVertices = new THREE.BufferAttribute(new Float32Array(48 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const puffState = new THREE.BufferAttribute(new Float32Array(48 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  puffs.setAttribute("position", puffVertices);
  puffs.setAttribute("puff", puffState);
  const dust = new THREE.Points(puffs, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { focal: { value: 1 } },
    vertexShader: `
      uniform float focal;
      attribute vec3 puff;
      varying vec2 cloud;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(focal * puff.x / max(0.5, -mv.z), 1.0, 124.0);
        cloud = puff.yz;
      }
    `,
    fragmentShader: `
      varying vec2 cloud;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        vec3 smoke = mix(vec3(0.72, 0.66, 0.77), vec3(0.71, 0.38, 0.21), cloud.y);
        gl_FragColor = vec4(smoke, cloud.x * (1.0 - smoothstep(0.0, 1.0, r)));
        #include <colorspace_fragment>
      }
    `,
  }));
  dust.frustumCulled = false;
  scene.add(streaks, dust);
  const plus = new THREE.Vector3();
  const minus = new THREE.Vector3();
  const endPlus = new THREE.Vector3();
  const endMinus = new THREE.Vector3();
  const p = new THREE.Vector3();
  return {
    reset: effects.reset,
    update(world, run, dt, focal) {
      effects.update(run, dt);
      let n = 0;
      let previous;
      for (const mark of effects.marks) {
        if (previous && mark.connecting && n + 12 <= markVertices.count) {
          for (const [index, wheel] of mark.wheels.entries()) {
            const start = previous.wheels[index];
            const w = .045 + mark.strength * .053;
            roadPoint(run.track, start.z, start.lane + w, .054, plus);
            roadPoint(run.track, start.z, start.lane - w, .054, minus);
            roadPoint(run.track, wheel.z, wheel.lane + w, .054, endPlus);
            roadPoint(run.track, wheel.z, wheel.lane - w, .054, endMinus);
            for (const point of [plus, minus, endPlus, endPlus, minus, endMinus]) markVertices.setXYZ(n++, point.x, point.y, point.z);
          }
        }
        previous = mark;
      }
      marks.setDrawRange(0, n);
      markVertices.needsUpdate = true;
      let i = 0;
      for (const puff of effects.smoke) {
        const distance = puff.z + puff.age * 4.5;
        const lane = puff.lane + puff.spread * puff.age;
        roadPoint(run.track, distance, lane, 0, p);
        p.y = world.surfaceHeight(distance, lane, p) + .25 + puff.age * 1.22;
        puffVertices.setXYZ(i, p.x, p.y, p.z);
        puffState.setXYZ(i++, (puff.radius + puff.age * .98) * 2, .37 * (1 - puff.age / .9), Number(puff.dirt));
      }
      puffs.setDrawRange(0, i);
      puffVertices.needsUpdate = puffState.needsUpdate = true;
      dust.material.uniforms.focal.value = focal;
    },
  };
}

export function updateChase(camera, state, track, distance, lane, boost, aspect, menu, dt, reset, carHeight,
  view = neutralRaceView) {
  const heading = trackPose(track, distance).heading;
  const here = roadPoint(track, distance, lane);
  const drop = Math.max(0, here.y - (carHeight ?? here.y));
  if (carHeight !== undefined) here.y = carHeight;
  const turn = angleDelta(heading, trackPose(track, distance + 94).heading);
  const bend = THREE.MathUtils.smoothstep(Math.abs(turn), .3, 1.65);
  const ahead = roadPoint(track, distance + 51 + bend * 18);
  const chord = Math.atan2(ahead.x - here.x, -(ahead.z - here.z));
  const targetYaw = heading + clamp(angleDelta(heading, chord) * .81, -.75, .75);
  state.look ??= { ...neutralRaceView };
  easeRaceView(state.look, view, dt, reset);
  if (reset) {
    state.yaw = targetYaw;
    state.lane = lane;
    state.boost = boost;
    state.bend = bend;
    state.grade = trackGrade(track, distance, 20);
  }
  const follow = 1 - Math.exp(-7 * dt);
  const easeTurn = (from, to) => from + clamp(angleDelta(from, to) * follow, -1.62 * dt, 1.62 * dt);
  state.yaw = easeTurn(state.yaw, targetYaw);
  state.lane = lerp(state.lane, lane, follow);
  state.boost = lerp(state.boost, boost, 1 - Math.exp(-5.4 * dt));
  state.bend = lerp(state.bend, bend, 1 - Math.exp(-4.3 * dt));
  state.grade = lerp(state.grade, trackGrade(track, distance, 20), 1 - Math.exp(-3.6 * dt));
  const behind = lerp(10.2, 13.2, state.boost) + state.bend * 1.8;
  const shoulder = menu ? -2 : clamp(state.lane * .73, -9, 9);
  const base = roadPoint(track, distance - behind, shoulder);
  const location = lapDistance(track, distance - behind);
  const tunnel = track.tunnel;
  const roof = tunnel ? Math.min(location - tunnel.start, tunnel.end - location) : -100;
  const underRoof = THREE.MathUtils.smoothstep(roof, -19, 0);
  const height = lerp(5.15 + state.bend * 4.1 + state.boost * .7, 5.2, underRoof);
  camera.position.copy(base).y += height;

  const verticalFov = lerp(53, 63, state.boost) + state.bend * 7;
  const fov = verticalFov + (aspect > 1.1 ? 0 : 5) - 7.5 * state.look.zoom;
  const halfField = Math.tan(fov * Math.PI / 360);
  const toCar = Math.atan2(here.x - base.x, -(here.z - base.z));
  const framing = menu ? .085 : track.street ? .36 : .66;
  const yawLimit = Math.atan(halfField * aspect * framing);
  const frameLimit = Math.atan(halfField * aspect * .81);
  const guidedYaw = clamp(angleDelta(toCar, state.yaw) * (menu ? .45 : .76), -yawLimit, yawLimit);
  const yawOffset = clamp(guidedYaw + state.look.yaw * .29, -frameLimit, frameLimit);
  const aim = toCar + yawOffset;
  const depth = Math.hypot(here.x - base.x, here.z - base.z) * Math.cos(yawOffset);
  const carPitch = Math.atan2(here.y + .7 - camera.position.y, depth);
  const lowerFrame = lerp(.61, .44, clamp(drop / .95, 0, 1));
  const guidedPitch = Math.min(Math.atan(state.grade * .72 - .21 - state.bend * .14),
    carPitch + Math.atan(halfField * lowerFrame));
  const pitch = Math.min(guidedPitch + state.look.pitch * .115,
    carPitch + Math.atan(halfField * (lowerFrame + .115)));
  const center = new THREE.Vector3(base.x + Math.sin(aim) * 25,
    camera.position.y + Math.tan(pitch) * 25, base.z - Math.cos(aim) * 25);
  camera.up.copy(worldUp);
  camera.lookAt(center);
  // Keep the car between the menu controls and the course card through both turn directions.
  const filmOffset = menu ? -.25 * halfField * aspect * camera.filmGauge * Math.min(aspect, 1) : 0;
  if (camera.fov !== fov || camera.aspect !== aspect || camera.filmOffset !== filmOffset) {
    camera.aspect = aspect;
    camera.fov = fov;
    camera.filmOffset = filmOffset;
    camera.updateProjectionMatrix();
  }
}

function makeReflections(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const base = ctx.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0, "#6a7993");
  base.addColorStop(.33, "#353f56");
  base.addColorStop(.67, "#1c2335");
  base.addColorStop(1, "#101321");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 256);
  for (const [x, y, width, height, colour] of [
    [35, 45, 114, 19, "#fff2dd"], [217, 56, 121, 13, "#e1ecff"],
    [395, 35, 51, 41, "#f5e1df"], [287, 107, 22, 57, "#7085ac"],
    [81, 128, 8, 24, "#e3926b"], [481, 89, 15, 54, "#b8d5ff"],
  ]) {
    ctx.fillStyle = colour;
    ctx.shadowColor = colour;
    ctx.shadowBlur = 12;
    ctx.fillRect(x, y, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  const converter = new THREE.PMREMGenerator(renderer);
  const reflections = converter.fromEquirectangular(texture);
  converter.dispose();
  texture.dispose();
  return reflections;
}

export function positionGarageCamera(camera, view, width, height) {
  const wide = width >= 820 && width / height >= 1.25;
  const radius = (wide ? 10.02 : 11.07) * view.distance;
  const horizontal = radius * Math.cos(view.elevation);
  camera.aspect = width / height;
  camera.filmOffset = wide ? -Math.min(8.1, 4.7 * camera.aspect) : 0;
  camera.fov = wide ? 36 : Math.max(39, 2 * Math.atan(.315 / camera.aspect) * 180 / Math.PI);
  camera.position.set(Math.sin(view.azimuth) * horizontal, .74 + Math.sin(view.elevation) * radius,
    Math.cos(view.azimuth) * horizontal);
  camera.lookAt(0, .74, 0);
  if (wide) camera.clearViewOffset();
  else camera.setViewOffset(width, height, 0, height * .175, width, height);
}

function makeStudio(reflections, car) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#242836");
  scene.environment = reflections;
  scene.environmentIntensity = 1.25;
  scene.fog = new THREE.Fog("#242836", 13, 30);
  const camera = new THREE.PerspectiveCamera(36, 1, .2, 45);
  car.root.position.y = .16;
  const grid = new THREE.GridHelper(80, 80, "#42485c", "#343849");
  grid.position.y = .002;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80),
    new THREE.MeshBasicMaterial({ color: "#292d3b" }));
  floor.rotation.x = -Math.PI / 2;
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(3.22, 3.35, .15, 64),
    new THREE.MeshPhongMaterial({ color: "#363b4b", shininess: 12 }));
  platform.position.y = .076;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.15, .014, 5, 96),
    new THREE.MeshBasicMaterial({ color: "#df9a77" }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = .153;
  const ambient = new THREE.HemisphereLight("#e3e7f8", "#43475f", 1.65);
  const key = new THREE.DirectionalLight("#fbe6d4", 2.35);
  key.position.set(1, 7, 5);
  const rim = new THREE.DirectionalLight("#a0caff", 1.8);
  rim.position.set(-5, 3, -4);
  const side = new THREE.DirectionalLight("#ffc6a5", 1.05);
  side.position.set(5, 1.6, -1.5);
  scene.add(grid, floor, platform, ring, ambient, key, rim, side, car.root);
  const current = { ...defaultGarageView };
  return {
    replaceCar(next) {
      scene.remove(car.root);
      disposeWorld(car.root);
      car = next;
      car.root.position.y = .16;
      scene.add(car.root);
    },
    draw(renderer, tune, view, width, height, dt, snap) {
      car.tune(tune);
      const azimuth = angleDelta(current.azimuth, view.azimuth);
      const moving = !snap && Math.max(Math.abs(azimuth), Math.abs(current.elevation - view.elevation),
        Math.abs(current.distance - view.distance)) > .002;
      if (moving) {
        const blend = 1 - Math.exp(-13 * dt);
        current.azimuth += azimuth * blend;
        current.elevation = lerp(current.elevation, view.elevation, blend);
        current.distance = lerp(current.distance, view.distance, blend);
      } else Object.assign(current, view);
      positionGarageCamera(camera, current, width, height);
      renderer.render(scene, camera);
      return moving;
    },
  };
}

export function createScene(canvas, onModelReady = () => {}) {
  const webgl = document.createElement("canvas");
  const context = webgl.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!context) return createFlatScene(canvas);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: webgl, context, antialias: true, alpha: false });
  } catch {
    return createFlatScene(canvas);
  }
  webgl.className = "world";
  webgl.setAttribute("aria-hidden", "true");
  canvas.before(webgl);
  const ctx = canvas.getContext("2d");
  const scene = new THREE.Scene();
  const reflections = makeReflections(renderer);
  scene.environment = reflections.texture;
  scene.environmentIntensity = .83;
  const sky = makeSky();
  const ambient = new THREE.HemisphereLight("#f4d0ca", "#4b4165", 2.05);
  const sunlight = new THREE.DirectionalLight("#ffe1c1", 1.25);
  sunlight.position.set(6, 9, -4);
  let player = makeCar();
  let ghost = makeCar(true);
  const effects = makeRaceEffects(scene);
  scene.add(sky, ambient, sunlight, player.root, ghost.root);
  const camera = new THREE.PerspectiveCamera(54, 1, .33, 3300);
  const chase = {};
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let world, track, studio, lastRun, lastMenu, lastTune, lastGarage, width, height, density;
  let asset;
  let flat;
  webgl.addEventListener("webglcontextlost", () => {
    webgl.hidden = true;
    // The overlay already has a transparent 2D context, which also supports the fallback renderer.
    flat = createFlatScene(canvas);
    if (lastRun) flat.draw(lastRun, lastMenu, 0, lastTune, lastGarage);
  }, { once: true });
  loadCarAsset().then((source) => {
    if (flat) return;
    const newPlayer = makeAssetCar(source);
    const newGhost = makeAssetCar(source, true);
    if (studio) studio.replaceCar(makeAssetCar(source));
    for (const previous of [player, ghost]) {
      scene.remove(previous.root);
      disposeWorld(previous.root);
    }
    player = newPlayer;
    ghost = newGhost;
    scene.add(player.root, ghost.root);
    asset = source;
    onModelReady();
  }).catch((error) => console.warn("Need For Steam could not load the coupe model.", error));

  function draw(run, showMenu, dt, tune = defaultTune, garageView = null, raceView = neutralRaceView) {
    if (flat) return flat.draw(run, showMenu, dt, tune, garageView, raceView);
    const nextWidth = Math.max(1, canvas.clientWidth);
    const nextHeight = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.25, 1440 / nextWidth);
    if (width !== nextWidth || height !== nextHeight || density !== ratio) {
      width = nextWidth;
      height = nextHeight;
      density = ratio;
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      ctx.setTransform(density, 0, 0, density, 0, 0);
    }
    lastTune = tune;
    if (garageView !== null) {
      studio ??= makeStudio(reflections.texture, asset ? makeAssetCar(asset) : makeCar());
      const snap = lastGarage === null || lastGarage === undefined || reducedMotion.matches;
      lastGarage = garageView;
      ctx.clearRect(0, 0, width, height);
      return studio.draw(renderer, tune, garageView, width, height, dt, snap);
    }
    const changed = track !== run.track;
    if (changed) {
      if (world) {
        scene.remove(world.root);
        disposeWorld(world.root);
      }
      track = run.track;
      const theme = environments[track.theme];
      colourSky(sky, theme);
      scene.fog = new THREE.FogExp2(theme.mountains[2], .0024);
      world = makeWorld(track, theme);
      scene.add(world.root);
    }
    const reset = changed || run !== lastRun || showMenu !== lastMenu || lastGarage !== null;
    if (reset) effects.reset();
    lastGarage = null;
    lastRun = run;
    lastMenu = showMenu;
    const { distance, position: lane } = run;
    const boost = reducedMotion.matches ? 0 : run.boost * (showMenu ? .5 : 1);
    player.tune(tune);
    player.update(world, track, distance, lane, run);
    updateChase(camera, chase, track, distance, lane, boost,
      width / height, showMenu, dt, reset, player.root.position.y, raceView);
    sky.position.copy(camera.position);
    const nightBand = Math.floor(distance / track.length) % 2 === 0;
    if (world.pads) {
      world.pads[1].visible = !run.driftScore && nightBand;
      world.pads[-1].visible = !run.driftScore && !nightBand;
    }
    world.driftPaint.visible = Boolean(run.driftScore) && !showMenu;
    const replay = run.ghostCar;
    const gap = replay && replay.distance - distance;
    const fade = !showMenu && replay && run.time > .18 && gap > -7 && gap < 280 ?
      THREE.MathUtils.smoothstep(Math.hypot(gap, replay.position - lane), 1.8, 6) : 0;
    ghost.root.visible = fade > 0;
    if (ghost.root.visible) {
      ghost.setFade(fade);
      ghost.update(world, track, replay.distance, replay.position, replay);
    }
    effects.update(world, run, dt, canvas.height / (2 * Math.tan(camera.fov * Math.PI / 360)));
    renderer.render(scene, camera);
    ctx.clearRect(0, 0, width, height);
    drawSpeedLines(ctx, width, height, chase.boost, distance);
  }

  return { draw };
}
