import { axis, clamp, clock, createRun, drive, loadBest, nitroCapacity, saveBest } from "./race.mjs?v=20";
import { createScene } from "./scene-3d.mjs?v=20";
import { createAudio } from "./audio.mjs?v=20";
import { createFinishCelebration } from "./effects.mjs?v=20";
import { lapCount, lapDistance, loadTrack, mapPoint, nextBrakingZone, saveTrack, tracks } from "./tracks.mjs?v=20";
import { distanceToDriftZone, driftComboProgress, driftMedal, driftZoneAt, finishDriftScore, loadDriftBest, saveDriftBest } from "./drift.mjs?v=20";
import { createGhost, ghostAtTime, ghostTimeAtDistance, recordGhost } from "./ghost.mjs?v=20";
import { revAtStart } from "./drivetrain.mjs?v=12.2";
import { loadTune, paint, rims, saveTune, spoilers } from "./garage.mjs?v=18";
import { engineSounds } from "./engine-sounds.mjs?v=18";
import { attachCameraInput, neutralRaceView } from "./camera-input.mjs?v=20";
import { createMenuDrive } from "./menu-drive.mjs?v=20";

const $ = (id) => document.getElementById(id);
const game = $("game");
const canvas = $("scene");
const scene = createScene(canvas, () => {
  sceneDirty = true;
});
const finishCelebration = createFinishCelebration(canvas);
const intro = $("intro");
const trackCard = $("track-card");
const trackPicker = $("track-picker");
const garage = $("garage");
const garageOptions = $("garage-options");
const menuFooter = $("menu-footer");
const raceHud = $("race-hud");
const progressPanel = $("progress-panel");
const finishPanel = $("finish-panel");
const overlay = $("overlay");
const countdownLabel = $("countdown");
const diagnostic = $("diagnostic");
const testHint = $("test-hint");
const testButtons = [...diagnostic.querySelectorAll("[data-button]")];
const testSticks = [...diagnostic.querySelectorAll("[data-axis]")];
const keys = new Set();
const pointers = new Map();
const driveKeys = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight"]);
const soundButtons = [...document.querySelectorAll("[data-audio]")];
const backHoldSeconds = .4;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let audioState;
const sound = createAudio((state) => {
  audioState = state;
  for (const button of soundButtons) {
    button.hidden = !state.supported;
    const enabled = state.running && !state.muted;
    const label = enabled ? "Выключить звук" : "Включить звук";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(enabled));
    button.title = label;
  }
});

let selectedTrack = loadTrack();
let tune = loadTune();
let garageMoving = false;
let menuDrive = createMenuDrive(selectedTrack);
let menuFrameTime = 0;
let run = createRun(selectedTrack);
const records = new Map(tracks.map((track) => [track.id, loadBest(track)]));
const driftRecords = new Map(tracks.map((track) => [track.id, loadDriftBest(track)]));
const pointFormat = new Intl.NumberFormat("ru-RU");
let ghost;
let ghostSamples;
let mapMarker;
let ghostMarker;
let mode = "menu";
let resumeMode = "race";
let controllerIndex = null;
let activeButtons = new Set();
let boostNeedsRelease = false;
let padFocus;
let backHold = 0;
let backNeedsRelease = false;
let countdown = 3;
let countdownBeat = 0;
let notice = "";
let noticeUntil = 0;
let inputFromPad = false;
let lastFrame = 0;
let sceneDirty = true;
const cameraInput = attachCameraInput(canvas, { mode: () => mode, redraw: () => { sceneDirty = true; } });

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function recordLabel(track) {
  const record = records.get(track.id);
  return record ? clock(record.splits.at(-1)) : "—:—.——";
}

function trackInfo(track) {
  return `${(track.length / 1000).toLocaleString("ru-RU")} км × ${lapCount} · ${track.type}`;
}

function routePreview(map, track, liveRun = null) {
  map.replaceChildren();
  const svg = (tag, attrs) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    map.append(element);
    return element;
  };
  for (const y of [15, 33, 51]) svg("path", { d: `M0 ${y}H136`, stroke: "#ffe8de18" });
  for (const x of [14, 41, 68, 95, 122]) svg("path", { d: `M${x} 3V65`, stroke: "#ffe8de13" });
  const points = Array.from({ length: 121 }, (_, index) => mapPoint(track, index * track.length / 120));
  svg("polyline", {
    points: points.map((point) => point.join(",")).join(" "),
    fill: "none", stroke: track.accent, "stroke-width": "2.5", "stroke-linecap": "round", "stroke-linejoin": "round",
  });
  if (liveRun?.driftScore) {
    for (const zone of liveRun.driftScore.zones) {
      const count = Math.ceil((zone.end - zone.start) / 8);
      const segment = Array.from({ length: count + 1 }, (_, index) =>
        mapPoint(track, zone.start + (zone.end - zone.start) * index / count).join(","));
      svg("polyline", { points: segment.join(" "), fill: "none", stroke: "#a7e9d1", "stroke-width": "3.4", "stroke-linecap": "round" });
    }
  } else if (liveRun) {
    for (const zone of track.brakingZones) {
      const [cx, cy] = mapPoint(track, zone.distance);
      svg("circle", { cx, cy, r: 1.7, fill: "#ffad89" });
    }
  }
  const [startX, startY] = points[0];
  svg("rect", { x: startX - 2.4, y: startY - 2.4, width: 4.8, height: 4.8, rx: .65, fill: "#ffd3b7" });
  if (!liveRun) return null;
  for (const checkpoint of track.checkpoints.slice(0, track.sectors - 1)) {
    const [cx, cy] = mapPoint(track, checkpoint);
    svg("circle", { cx, cy, r: 2.4, fill: "#ad766d" });
  }
  ghostMarker = liveRun.driftScore ? null : svg("circle", { r: 3.4, fill: "#ffc190", stroke: "#20182a", "stroke-width": "1", opacity: ".8" });
  return svg("circle", { r: 4.5, fill: "#86e6ff", stroke: "#20182a", "stroke-width": "1.5" });
}

function updateMenuTrack() {
  text($("intro-copy"), selectedTrack.description);
  text($("menu-track"), selectedTrack.name);
  text($("menu-track-info"), trackInfo(selectedTrack));
  text($("menu-best"), recordLabel(selectedTrack));
  const driftBest = driftRecords.get(selectedTrack.id);
  text($("menu-drift-best"), driftBest ? pointFormat.format(driftBest) : "—");
  routePreview($("route-preview"), selectedTrack);
}

function selectTrack(track) {
  selectedTrack = track;
  run = createRun(track);
  menuDrive = createMenuDrive(track);
  saveTrack(track);
  changeMode("menu");
}

function renderTrackOptions() {
  const options = $("track-options");
  options.replaceChildren();
  for (const track of tracks) {
    const button = document.createElement("button");
    const miniMap = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const label = document.createElement("strong");
    const info = document.createElement("small");
    const summary = document.createElement("span");
    const record = document.createElement("span");
    miniMap.setAttribute("viewBox", "0 0 136 68");
    miniMap.setAttribute("aria-hidden", "true");
    routePreview(miniMap, track);
    label.textContent = track.name;
    info.textContent = trackInfo(track);
    summary.className = "route-summary";
    summary.textContent = track.description;
    record.className = "route-record";
    const driftBest = driftRecords.get(track.id);
    record.textContent = `Время ${recordLabel(track)} · Дрифт ${driftBest ? pointFormat.format(driftBest) : "—"}`;
    button.className = "track-option";
    button.type = "button";
    button.style.setProperty("--course-color", track.accent);
    button.setAttribute("aria-pressed", String(track === selectedTrack));
    button.append(miniMap, label, info, summary, record);
    button.addEventListener("click", () => selectTrack(track));
    options.append(button);
  }
  focusButton(options.querySelector('[aria-pressed="true"]'));
}

function updateGarageSelection() {
  for (const button of garageOptions.querySelectorAll("[data-option]")) {
    button.setAttribute("aria-pressed", String(tune[button.dataset.option] === button.dataset.value));
  }
  text($("garage-paint"), paint[tune.paint].name);
}

function renderGarage() {
  if (!garageOptions.childElementCount) {
    for (const { id, label, options } of [
      { id: "paint", label: "Цвет кузова", options: paint },
      { id: "spoiler", label: "Спойлер", options: spoilers },
      { id: "rims", label: "Диски", options: rims },
      { id: "engine", label: "Звук мотора", options: engineSounds },
    ]) {
      const field = document.createElement("fieldset");
      const legend = document.createElement("legend");
      const choices = document.createElement("div");
      choices.className = "garage-choices";
      if (id === "engine") choices.classList.add("garage-engine-choices");
      legend.textContent = label;
      if (id === "paint") {
        const selected = document.createElement("span");
        selected.id = "garage-paint";
        legend.append(selected);
      }
      for (const [value, choice] of Object.entries(options)) {
        const button = document.createElement("button");
        const name = typeof choice === "string" ? choice : choice.name;
        button.type = "button";
        button.className = id === "paint" ? "garage-swatch" : "garage-option";
        button.dataset.option = id;
        button.dataset.value = value;
        if (id === "paint") {
          button.style.setProperty("--swatch", choice.color);
          button.setAttribute("aria-label", name);
          button.title = name;
        } else {
          button.textContent = name;
          if (id === "engine") button.title = `Прослушать ${name}`;
        }
        button.addEventListener("click", () => {
          if (id === "engine") sound.previewEngine(value);
          if (tune[id] === value) return;
          tune = { ...tune, [id]: value };
          saveTune(tune);
          updateGarageSelection();
          if (id !== "engine") sceneDirty = true;
        });
        choices.append(button);
      }
      field.append(legend, choices);
      garageOptions.append(field);
    }
  }
  updateGarageSelection();
  focusButton(garageOptions.querySelector('[aria-pressed="true"]'));
}

function focusButton(element) {
  padFocus?.removeAttribute("data-pad-focus");
  padFocus = element;
  if (!element) return;
  element.setAttribute("data-pad-focus", "");
  element.focus({ preventScroll: true });
  if (mode === "tracks" || mode === "garage") element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function movePadFocus(direction) {
  const scope = mode === "garage" ? garage : mode === "tracks" ? trackPicker :
    mode === "paused" || mode === "exited" ? overlay : game;
  const buttons = [...scope.querySelectorAll("button")].filter((button) => !button.disabled && button.getClientRects().length);
  const current = buttons.find((button) => button === document.activeElement);
  if (!current) {
    focusButton(mode === "test" ? $("close-test") : buttons[0]);
    return;
  }
  const horizontal = direction >= 2;
  const polarity = direction % 2 ? 1 : -1;
  const center = (node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return [left + width / 2, top + height / 2];
  };
  const [x, y] = center(current);
  const scored = buttons.flatMap((button) => {
    if (button === current) return [];
    const [targetX, targetY] = center(button);
    const along = (horizontal ? targetX - x : targetY - y) * polarity;
    const across = Math.abs(horizontal ? targetY - y : targetX - x);
    return along > 5 ? [{ button, score: along + across * 2.6 }] : [];
  });
  scored.sort((a, b) => a.score - b.score);
  if (scored.length) focusButton(scored[0].button);
}

function showRaceResult() {
  const visible = mode === "race" && run.finished;
  finishPanel.hidden = !visible;
  progressPanel.hidden = visible;
  $("time-panel").hidden = visible || Boolean(run.driftScore);
  $("drift-panel").hidden = visible || !run.driftScore;
  game.toggleAttribute("data-race-complete", visible);
}

function changeMode(next) {
  const previous = mode;
  mode = next;
  if (previous === "garage" && mode !== "garage") sound.stopPreview();
  if (mode !== "race") finishCelebration.clear();
  sceneDirty = true;
  focusButton(null);
  game.dataset.mode = mode;
  const menu = mode === "menu";
  const pickingTrack = mode === "tracks";
  const tuning = mode === "garage";
  const testing = mode === "test";
  const exited = mode === "exited";
  const dialog = mode === "paused" || exited;
  intro.hidden = trackCard.hidden = menuFooter.hidden = !menu;
  diagnostic.hidden = !testing;
  trackPicker.hidden = !pickingTrack;
  garage.hidden = !tuning;
  raceHud.hidden = menu || testing || exited || pickingTrack || tuning;
  showRaceResult();
  overlay.hidden = !dialog;
  countdownLabel.hidden = mode !== "countdown";
  pointers.clear();
  cameraInput.clear();
  menuFrameTime = 0;
  backHold = 0;
  if (mode === "race") boostNeedsRelease = activeButtons.has(0);
  if (mode !== "race" && mode !== "countdown") sound.update(run, false, tune.engine);
  if (menu) {
    updateMenuTrack();
    $(previous === "garage" ? "open-garage" : "start").focus({ preventScroll: true });
  }
  if (pickingTrack) renderTrackOptions();
  if (tuning) renderGarage();
  if (testing) {
    backNeedsRelease = activeButtons.has(1);
    diagnostic.focus({ preventScroll: true });
  }
  if (dialog) {
    const paused = mode === "paused";
    text($("dialog-track"), run.track.name.toLocaleUpperCase("ru-RU"));
    text($("dialog-title"), exited ? "Игра завершена" : "Пауза");
    text($("dialog-detail"), paused ? (run.finished ? "Заезд завершён." : "Время остановлено.") :
      "Окно можно закрыть. На Steam Deck нажми Steam и выбери «Выйти из игры».");
    text($("dialog-action").lastElementChild, exited ? "В главное меню" : "Продолжить");
    $("back").hidden = $("dialog-exit").hidden = exited;
    $("dialog-action").focus({ preventScroll: true });
  }
  if ((mode === "race" || mode === "countdown") && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function start(discipline = "time") {
  sound.unlock();
  run = createRun(selectedTrack, discipline);
  ghost = run.driftScore ? null : createGhost(selectedTrack, records.get(selectedTrack.id));
  ghostSamples = ghost ? [[0, 0, 0, 0]] : null;
  mapMarker = routePreview($("race-map"), selectedTrack, run);
  text($("race-track"), selectedTrack.name.toLocaleUpperCase("ru-RU"));
  $("progress").max = run.raceLength;
  $("ghost-line").hidden = !ghost;
  progressPanel.removeAttribute("data-drift-zone");
  if (ghost) text($("ghost-label"), ghost.label);
  countdown = 3;
  countdownBeat = 0;
  notice = "";
  noticeUntil = 0;
  inputFromPad = false;
  text(countdownLabel, "3");
  changeMode("countdown");
}

function pause() {
  if (mode !== "race" && mode !== "countdown") return;
  resumeMode = mode;
  changeMode("paused");
}

function primary() {
  if (mode === "menu") start();
  else if (mode === "paused") {
    sound.unlock();
    changeMode(resumeMode);
  } else if (mode === "exited") changeMode("menu");
}

function back() {
  if (mode === "race" && run.finished) changeMode("menu");
  else if (mode === "countdown" || mode === "race") pause();
  else if (mode === "paused" || mode === "test" || mode === "exited" || mode === "tracks" || mode === "garage") changeMode("menu");
}

function exitGame() {
  changeMode("exited");
  if (window.opener || window.history.length <= 1) window.close();
}

function getPads() {
  try { return Array.from(navigator.getGamepads?.() ?? []).filter((pad) => pad?.connected); }
  catch { return []; }
}

function snapshot() {
  const pads = getPads();
  const standard = pads.filter((pad) => pad.mapping === "standard" && pad.axes.length >= 4 && pad.buttons.length >= 8);
  const controller = standard.find((pad) => pad.index === controllerIndex) ?? standard[0];
  const nextIndex = controller?.index ?? null;
  if (controllerIndex !== nextIndex) {
    if (inputFromPad && controllerIndex !== null) pause();
    controllerIndex = nextIndex;
    inputFromPad = false;
    activeButtons.clear();
  }
  const status = controller ? "ready" : pads.length ? "unmapped" : "waiting";
  if (game.dataset.pad !== status) {
    game.dataset.pad = $("pad-status").dataset.status = status;
    text($("pad-label"), { ready: "Геймпад подключён", unmapped: "Нужна раскладка Gamepad", waiting: "Нажми A на геймпаде" }[status]);
  }
  return controller;
}

function steerFromInput(controller) {
  const held = (primary, alternate, direction) => keys.has(primary) || keys.has(alternate) || Array.from(pointers.values()).includes(direction);
  const keyboard = Number(held("KeyD", "ArrowRight", "right")) - Number(held("KeyA", "ArrowLeft", "left"));
  const direction = axis(controller?.axes[0]);
  const dpad = Number(Boolean(controller?.buttons[15]?.pressed)) - Number(Boolean(controller?.buttons[14]?.pressed));
  const gas = controller?.buttons[7]?.value ?? 0;
  const brake = controller?.buttons[6]?.value ?? 0;
  const padDrift = Boolean(controller?.buttons[2]?.pressed);
  const padNitro = !boostNeedsRelease && Boolean(controller?.buttons[0]?.pressed);
  const touch = (action) => Array.from(pointers.values()).includes(action);
  if (direction || gas > .02 || brake > .02 || dpad || padDrift || padNitro) inputFromPad = true;
  return {
    steer: clamp(direction + keyboard + dpad, -1, 1),
    gas: held("KeyW", "ArrowUp", "gas") ? 1 : gas,
    brake: held("KeyS", "ArrowDown", "brake") ? 1 : brake,
    drift: padDrift || keys.has("Space") || touch("drift"),
    nitro: padNitro || keys.has("ShiftLeft") || keys.has("ShiftRight") || touch("nitro"),
  };
}

function updateDiagnostic(controller, dt) {
  const percent = (value) => `${Math.round(value * 100)}%`;
  for (const [index, prefix, label] of [[6, "lt", "left"], [7, "rt", "right"]]) {
    const value = controller?.buttons[index]?.value ?? 0;
    $(`${prefix}-bar`).value = value;
    text($(`${label}-trigger`), percent(value));
  }
  for (const element of testButtons) {
    element.dataset.active = String(Boolean(controller?.buttons[Number(element.dataset.button)]?.pressed));
  }
  for (const [element, label] of [[testSticks[0], "left"], [testSticks[1], "right"]]) {
    const index = Number(element.dataset.axis);
    const x = controller?.axes[index] ?? 0;
    const y = controller?.axes[index + 1] ?? 0;
    element.setAttribute("transform", `translate(${x * 11} ${y * 11})`);
    text($(`${label}-axis-x`), `X ${percent(x)}`);
    text($(`${label}-axis-y`), `Y ${percent(y)}`);
  }
  const pressed = Boolean(controller?.buttons[1]?.pressed);
  if (!pressed) backNeedsRelease = false;
  backHold = pressed && !backNeedsRelease ? backHold + dt : 0;
  $("hold-b").style.setProperty("--hold", `${Math.min(1, backHold / backHoldSeconds) * 100}%`);
  text(testHint, controller
    ? "Подвигай стиками и нажми триггеры. Удерживай B, чтобы выйти."
    : "Нажми кнопку на геймпаде. Для браузера в Steam Input выбери раскладку Gamepad.");
  if (backHold >= backHoldSeconds) changeMode("menu");
}

function handlePad(controller, dt) {
  const pressed = new Set([0, 1, 2, 3, 4, 5, 9, 12, 13, 14, 15].filter((index) => controller?.buttons[index]?.pressed));
  const tapped = (index) => pressed.has(index) && !activeButtons.has(index);
  const before = mode;
  if (!pressed.has(0)) boostNeedsRelease = false;
  if (before === "test") updateDiagnostic(controller, dt);
  const direction = [12, 13, 14, 15].find(tapped);
  if (mode === before && mode !== "race" && mode !== "countdown" && direction !== undefined) movePadFocus(direction - 12);
  if (mode === "menu" && before !== "test" && tapped(3)) changeMode("test");
  else if (before === "menu" && tapped(2)) changeMode("tracks");
  else if (before === "menu" && tapped(4)) changeMode("garage");
  else if (before === "menu" && tapped(5)) start("drift");
  else if (before === "garage" && (tapped(4) || tapped(5))) cameraInput.rotateGarage(tapped(5) ? 1 : -1);
  else if (before === "race" && run.finished && tapped(5)) start(run.discipline);
  else if (mode === before && before !== "race" && before !== "countdown" && tapped(0)) {
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement) focused.click();
    else if (before !== "test") primary();
  } else if (before !== "test" && tapped(1)) back();
  else if (tapped(9)) {
    if (mode === "paused") primary();
    else pause();
  }
  if (before !== "race" && mode === "race" && pressed.has(0)) boostNeedsRelease = true;
  activeButtons = pressed;
}

function completeRace() {
  const { track, driftScore } = run;
  if (driftScore) {
    const points = finishDriftScore(run);
    const previousBest = driftRecords.get(track.id);
    const newRecord = points > previousBest;
    if (newRecord) {
      driftRecords.set(track.id, points);
      saveDriftBest(track, points);
    }
    const medal = driftMedal(track, points);
    const award = medal.name || `До бронзы ${pointFormat.format(medal.goal - points)} очков`;
    const best = newRecord ? "Новый рекорд" : `Рекорд ${pointFormat.format(previousBest)}`;
    text($("finish-result"), `${pointFormat.format(points)} очков`);
    text($("finish-detail"), `${award} · Лучшая серия ${pointFormat.format(driftScore.maxChain)} · ${best}`);
  } else {
    const previousBest = records.get(track.id);
    const newRecord = !previousBest || run.time < previousBest.splits.at(-1);
    if (newRecord) records.set(track.id, saveBest(track, run.splits, ghostSamples));
    const best = newRecord ? "Новый рекорд" : `Рекорд ${recordLabel(track)}`;
    text($("finish-result"), clock(run.time));
    text($("finish-detail"), `${best} · Лучший круг ${clock(Math.min(...run.lapTimes))}`);
  }
  ghostSamples = undefined;
  ghost = undefined;
  run.ghostCar = undefined;
  ghostMarker?.remove();
  $("ghost-line").hidden = true;
  notice = "";
  showRaceResult();
  if (!reducedMotion.matches) finishCelebration.start();
}

function updateRace(dt, input) {
  const { track } = run;
  const lastCheckpoint = run.checkpoint;
  const wasFinished = run.finished;
  drive(run, input, dt);
  if (wasFinished) return;
  if (ghostSamples) recordGhost(ghostSamples, run);
  if (run.finished) completeRace();
  else if (!run.driftScore && run.checkpoint !== lastCheckpoint) {
    const best = records.get(track.id);
    if (run.checkpoint % track.sectors === 0) {
      notice = `Круг ${run.lapTimes.length + 1} / ${lapCount} · ${clock(run.lapTimes.at(-1))}`;
      noticeUntil = run.time + 3.2;
    } else {
      const difference = best ? run.splits[lastCheckpoint] - best.splits[lastCheckpoint] : null;
      const delta = difference === null ? "" : ` · ${difference < 0 ? "−" : "+"}${Math.abs(difference).toFixed(2)} с`;
      notice = `Сектор ${run.checkpoint % track.sectors} / ${track.sectors}${delta}`;
      noticeUntil = run.time + 2.4;
    }
  }
}

function updateGhostHud() {
  if (!ghost) return;
  run.ghostCar = ghostAtTime(ghost, run.time);
  const [x, y] = mapPoint(run.track, run.ghostCar.distance);
  ghostMarker.setAttribute("cx", x);
  ghostMarker.setAttribute("cy", y);
  const difference = run.time - ghostTimeAtDistance(ghost, run.distance);
  const absolute = Math.abs(difference);
  const sign = absolute >= .005 ? difference < 0 ? "−" : "+" : "";
  text($("ghost-gap"), `${sign}${absolute.toFixed(2).replace(".", ",")} с`);
  $("ghost-gap").toggleAttribute("data-ahead", sign === "−");
}

function updateDriftHud() {
  const score = run.driftScore;
  const zone = driftZoneAt(run.track, score.zones, run.distance);
  const upcoming = distanceToDriftZone(run.track, score.zones, run.distance);
  const medal = driftMedal(run.track, score.points);
  text($("drift-points"), pointFormat.format(score.points));
  text($("drift-medal"), medal.goal ? `${medal.next} · ${pointFormat.format(medal.goal)}` : medal.name);
  text($("drift-pending"), `Серия · ${pointFormat.format(Math.floor(score.pending))}`);
  text($("drift-multiplier"), `×${String(score.multiplier).replace(".", ",")}`);
  $("drift-combo-gauge").value = driftComboProgress(score);
  text($("race-lap"), zone ? "Зона ×2" : upcoming > 0 && upcoming < 500 ? `Зона через ${Math.ceil(upcoming)} м` : "Дрифт-заезд");
  progressPanel.toggleAttribute("data-drift-zone", Boolean(zone));
  if (score.status && run.time < score.statusUntil) {
    const amount = pointFormat.format(score.status.amount);
    return score.status.kind === "lost" ? `Серия потеряна · ${amount}` : `Серия завершена · +${amount}`;
  }
  return zone && score.pending > 0 ? "Двойные очки в зоне" : "";
}

function updateHud() {
  text($("race-time"), clock(run.time));
  const { track, finished } = run;
  const lap = Math.min(run.lapTimes.length + 1, run.laps);
  const lapTime = finished ? run.lapTimes.at(-1) : run.time - run.lapStartTime;
  const remaining = finished ? 0 : track.length - lapDistance(track, run.distance);
  const distance = remaining >= 1000 ? `${(remaining / 1000).toFixed(2).replace(".", ",")} км` : `${Math.ceil(remaining)} м`;
  const driftMessage = !finished && run.driftScore ? updateDriftHud() : "";
  if (!run.driftScore) text($("race-lap"), `Круг ${lap} / ${run.laps}`);
  text($("lap-time"), clock(lapTime));
  text($("race-distance"), `${distance} до ${lap === run.laps ? "финиша" : "линии"}`);
  text($("speed"), String(Math.round(run.speed * 3.6)));
  $("progress").value = run.distance;
  const tachRatio = clamp(run.rpm / 8000, 0, 1);
  $("tach-fill").style.strokeDasharray = `${tachRatio * 100} 100`;
  $("tach-needle").setAttribute("transform", `rotate(${tachRatio * 180} 66 65)`);
  text($("rpm"), String(Math.round(run.rpm / 50) * 50));
  text($("gear"), String(run.gear));
  $("gear-meter").toggleAttribute("data-shifting", run.shiftTimer > 0);
  $("nitro-gauge").value = run.nitro / nitroCapacity;
  text($("nitro-label"), `${Math.round(run.nitro / nitroCapacity * 100)}%`);
  const [x, y] = mapPoint(run.track, run.distance);
  mapMarker.setAttribute("cx", x);
  mapMarker.setAttribute("cy", y);
  updateGhostHud();
  const corner = !finished && nextBrakingZone(track, run.distance);
  const brakingRoom = corner ? Math.max(0, (run.speed ** 2 - corner.speed ** 2) / 42) : 0;
  const brakingHint = corner && !run.offRoad && run.speed > corner.speed + 3 &&
    corner.ahead <= Math.min(170, brakingRoom + 20) &&
    `Тормози до ${Math.round(corner.speed * 3.6 / 5) * 5} км/ч`;
  const strip = !finished && !run.driftScore && track.boostStrip;
  const stripAhead = strip ? strip.start - lapDistance(track, run.distance) : -1;
  const stripHint = strip && stripAhead > 0 && stripAhead < 135
    ? `Турбополоса ${lap % 2 === 0 ? "слева" : "справа"}` : "";
  const stripMessage = strip && run.stripBoost > 0 && !run.offRoad ? "Турбополоса · ускорение" : stripHint;
  const slideMessage = run.nitroActive ? "Нитро · выход из заноса" : "Дрифт · нитро заряжается";
  text($("race-notice"), driftMessage || (run.offRoad && run.speed > 5 ? "Обочина · сцепление снижено" :
    brakingHint || stripMessage || (run.drifting ? slideMessage : run.time < noticeUntil ? notice : "")));
}

function frame(timestamp) {
  const dt = lastFrame ? clamp((timestamp - lastFrame) / 1000, 0, .05) : 0;
  lastFrame = timestamp;
  const controller = snapshot();
  handlePad(controller, dt);
  if (mode === "garage") cameraInput.updateGarage(controller, dt);
  if (mode === "countdown") {
    countdown -= dt;
    if (countdown <= 0) {
      changeMode("race");
      sound.cue(true);
      notice = run.driftScore ? "Рули и нажимай X. Соединяй заносы в серию." : "Старт!";
      noticeUntil = run.driftScore ? 2.8 : 1.15;
    } else {
      revAtStart(run, steerFromInput(controller).gas, dt);
      const beat = Math.ceil(countdown);
      if (beat !== countdownBeat) {
        countdownBeat = beat;
        sound.cue(false);
      }
      text(countdownLabel, String(beat));
    }
  }
  if (mode === "race") updateRace(dt, steerFromInput(controller));
  if (mode === "race" || mode === "countdown") sound.update(run, true, tune.engine);
  if (!raceHud.hidden && (mode === "race" || mode === "countdown" || sceneDirty)) updateHud();
  const menuMoving = mode === "menu" && !reducedMotion.matches;
  if (menuMoving) {
    menuDrive.update(dt);
    menuFrameTime += dt;
  }
  if (mode === "race" || sceneDirty || (mode === "garage" && garageMoving) || (menuMoving && menuFrameTime >= .032)) {
    const sceneDt = menuMoving ? menuFrameTime : mode === "race" || mode === "garage" ? dt : 0;
    const sceneRun = raceHud.hidden ? menuDrive.view(menuMoving) : run;
    garageMoving = scene.draw(sceneRun, raceHud.hidden, sceneDt,
      tune, mode === "garage" ? cameraInput.garage : null,
      mode === "race" ? cameraInput.raceView(controller, timestamp) : neutralRaceView);
    if (mode === "race" && !reducedMotion.matches) finishCelebration.draw(dt);
    menuFrameTime = 0;
    sceneDirty = false;
  }
  requestAnimationFrame(frame);
}

$("start").addEventListener("click", () => start());
$("start-drift").addEventListener("click", () => start("drift"));
$("open-tracks").addEventListener("click", () => changeMode("tracks"));
$("close-tracks").addEventListener("click", () => changeMode("menu"));
$("open-garage").addEventListener("click", () => changeMode("garage"));
$("close-garage").addEventListener("click", () => changeMode("menu"));
$("garage-turn").addEventListener("click", () => cameraInput.rotateGarage(1));
$("open-test").addEventListener("click", () => changeMode("test"));
$("close-test").addEventListener("click", () => changeMode("menu"));
$("pause").addEventListener("click", pause);
$("finish-menu").addEventListener("click", () => changeMode("menu"));
$("finish-retry").addEventListener("click", () => start(run.discipline));
$("dialog-action").addEventListener("click", primary);
$("back").addEventListener("click", back);
$("exit-game").addEventListener("click", exitGame);
$("dialog-exit").addEventListener("click", exitGame);
for (const button of soundButtons) {
  button.addEventListener("click", () => {
    if (!audioState.running && !audioState.muted) sound.unlock();
    else sound.toggle();
  });
}
window.addEventListener("pointerdown", () => sound.unlock());
window.addEventListener("pointerdown", () => focusButton(null));
const fullscreen = $("fullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", () => {
  const toggle = document.fullscreenElement ? document.exitFullscreen() : game.requestFullscreen();
  toggle.catch(() => {});
});
document.addEventListener("fullscreenchange", () => {
  const label = document.fullscreenElement ? "Выйти из полноэкранного режима" : "Во весь экран";
  fullscreen.title = label;
  fullscreen.setAttribute("aria-label", label);
});

for (const button of document.querySelectorAll("[data-drive]")) {
  button.addEventListener("pointerdown", (event) => {
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.drive);
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(event, (pointer) => pointers.delete(pointer.pointerId));
  }
}

window.addEventListener("keydown", (event) => {
  focusButton(null);
  sound.unlock();
  if (driveKeys.has(event.code) && (mode === "race" || mode === "countdown")) {
    event.preventDefault();
    keys.add(event.code);
  }
  if (mode === "race" || mode === "garage") {
    if (event.code === "Equal" || event.code === "NumpadAdd") cameraInput.zoomBy(.15);
    if (event.code === "Minus" || event.code === "NumpadSubtract") cameraInput.zoomBy(-.15);
  }
  if (event.repeat) return;
  if (mode === "tracks" || mode === "garage") {
    const direction = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(event.code);
    if (direction !== -1) {
      event.preventDefault();
      movePadFocus(direction);
    }
  }
  if (mode === "garage" && (event.code === "KeyQ" || event.code === "KeyE")) cameraInput.rotateGarage(event.code === "KeyE" ? 1 : -1);
  if (event.code === "KeyM") sound.toggle();
  if (event.code === "Escape") {
    if (mode === "paused") changeMode(resumeMode);
    else if (mode === "race") pause();
    else back();
  }
  if (event.code === "Enter" && !event.target.matches("button, a")) primary();
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
new ResizeObserver(() => { sceneDirty = true; }).observe(game);
reducedMotion.addEventListener("change", () => { sceneDirty = true; });
window.addEventListener("blur", () => {
  keys.clear();
  pointers.clear();
  cameraInput.clear();
  sound.stopPreview();
  pause();
});
document.addEventListener("visibilitychange", () => {
  lastFrame = 0;
  if (document.hidden) {
    keys.clear();
    pointers.clear();
    cameraInput.clear();
    sound.stopPreview();
    pause();
  }
});

changeMode("menu");
requestAnimationFrame(frame);
