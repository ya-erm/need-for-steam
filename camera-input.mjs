import { axis, clamp } from "./race.mjs?v=20";

export const neutralRaceView = Object.freeze({ yaw: 0, pitch: 0, zoom: 0 });
export const defaultGarageView = Object.freeze({ azimuth: .57, elevation: .28, distance: 1 });
const zoomHold = 1250;

export function attachCameraInput(canvas, { mode, redraw }) {
  const garage = { ...defaultGarageView };
  const pointers = new Map();
  const look = { ...neutralRaceView };
  let origin;
  let pinch;
  let wheelZoom = 0;
  let wheelUntil = 0;
  let source;
  const canLook = () => mode() === "garage" || mode() === "race";

  function setGarageDistance(distance) {
    const next = clamp(distance, .66, 1.65);
    if (next === garage.distance) return;
    garage.distance = next;
    redraw();
  }

  function rotateGarage(direction) {
    garage.azimuth -= direction * Math.PI / 4;
    redraw();
  }

  function zoomBy(amount, now = performance.now()) {
    if (mode() === "garage") {
      setGarageDistance(garage.distance * Math.exp(-amount));
    } else if (mode() === "race") {
      wheelZoom = clamp((now < wheelUntil ? wheelZoom : 0) + amount * 3.2, -1, 1);
      wheelUntil = now + zoomHold;
    }
  }

  function distanceBetweenPointers() {
    const [a, b] = pointers.values();
    return Math.max(12, Math.hypot(a.x - b.x, a.y - b.y));
  }

  function rebaseGesture() {
    Object.assign(look, neutralRaceView);
    origin = pointers.size === 1 ? pointers.values().next().value : null;
    pinch = pointers.size === 2 ? { gap: distanceBetweenPointers(), distance: garage.distance } : null;
    canvas.toggleAttribute("data-camera-drag", pointers.size > 0);
    if (!pointers.size) source = null;
  }

  function clear() {
    const ids = [...pointers.keys()];
    pointers.clear();
    for (const id of ids) {
      if (typeof id === "number" && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
    }
    wheelZoom = wheelUntil = 0;
    rebaseGesture();
  }

  function begin(id, x, y, inputSource) {
    if (!canLook() || (source && source !== inputSource) || pointers.size >= 2) return false;
    source = inputSource;
    pointers.set(id, { x, y });
    rebaseGesture();
    return true;
  }

  function move(id, x, y) {
    const previous = pointers.get(id);
    if (!previous) return;
    const point = { x, y };
    pointers.set(id, point);
    if (pinch) {
      const ratio = distanceBetweenPointers() / pinch.gap;
      if (mode() === "garage") setGarageDistance(pinch.distance / ratio);
      else look.zoom = clamp(Math.log(ratio) * 2.8, -1, 1);
      return;
    }
    const span = Math.min(canvas.clientWidth, canvas.clientHeight);
    if (mode() === "garage") {
      const sensitivity = 5 / clamp(span, 310, 950);
      garage.azimuth -= (point.x - previous.x) * sensitivity;
      garage.elevation = clamp(garage.elevation + (point.y - previous.y) * sensitivity, .045, 1.31);
      redraw();
    } else {
      const travel = clamp(span * .24, 70, 170);
      look.yaw = clamp((point.x - origin.x) / travel, -1, 1);
      look.pitch = clamp((origin.y - point.y) / travel, -1, 1);
    }
  }

  function end(id) {
    if (pointers.delete(id)) rebaseGesture();
  }

  canvas.addEventListener("pointerdown", (event) => {
    const isTouch = event.pointerType === "touch";
    if (!isTouch && (event.button !== 0 || event.sourceCapabilities?.firesTouchEvents)) return;
    if (!begin(event.pointerId, event.clientX, event.clientY, isTouch ? "touch-pointer" : "pointer")) return;
    canvas.toggleAttribute("data-camera-touch", isTouch);
    try { canvas.setPointerCapture?.(event.pointerId); } catch (error) {
      if (error.name !== "NotFoundError") throw error;
    }
  });

  canvas.addEventListener("pointermove", ({ pointerId, pointerType, clientX, clientY, sourceCapabilities }) => {
    if (pointerType === "mouse" && !sourceCapabilities?.firesTouchEvents) canvas.removeAttribute("data-camera-touch");
    move(pointerId, clientX, clientY);
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, (event) => end(event.pointerId));
  }

  // Some browser builds emit touch events even when they omit touch pointers.
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    canvas.addEventListener(type, (event) => {
      if (!canLook() || source === "pointer") return;
      if (event.cancelable) event.preventDefault();
      if (source === "touch-pointer") return;
      for (const touch of event.changedTouches) {
        const id = `touch:${touch.identifier}`;
        if (type === "touchstart") {
          if (begin(id, touch.clientX, touch.clientY, "touch")) canvas.setAttribute("data-camera-touch", "");
        } else if (type === "touchmove") move(id, touch.clientX, touch.clientY);
        else end(id);
      }
    }, { passive: false });
  }

  canvas.addEventListener("wheel", (event) => {
    if (!canLook()) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    zoomBy(clamp(-event.deltaY * unit * .0028, -.3, .3));
  }, { passive: false });

  const raceInput = { ...neutralRaceView };
  return {
    garage,
    rotateGarage,
    zoomBy,
    clear,
    updateGarage(controller, dt) {
      const closer = Math.max(0, (controller?.buttons[7]?.value ?? 0) - .10);
      const farther = Math.max(0, (controller?.buttons[6]?.value ?? 0) - .10);
      if (closer !== farther) setGarageDistance(garage.distance * Math.exp((farther - closer) * dt * 1.65));
    },
    raceView(controller, now) {
      raceInput.yaw = clamp(look.yaw + axis(controller?.axes[2]), -1, 1);
      raceInput.pitch = clamp(look.pitch - axis(controller?.axes[3]), -1, 1);
      raceInput.zoom = pinch ? look.zoom : controller?.buttons[11]?.pressed ? .85 : now < wheelUntil ? wheelZoom : 0;
      return raceInput;
    },
  };
}

export function easeRaceView(state, view, dt, reset) {
  const active = Math.max(Math.abs(view.yaw), Math.abs(view.pitch), Math.abs(view.zoom)) > .015;
  const blend = 1 - Math.exp(-(active ? 12 : 7) * dt);
  for (const key of ["yaw", "pitch", "zoom"]) {
    const current = reset ? 0 : (state[key] ?? 0);
    const next = current + (view[key] - current) * blend;
    state[key] = Math.abs(next) < .001 ? 0 : next;
  }
}
