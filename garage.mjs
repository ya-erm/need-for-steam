import { defaultEngineSound, engineSounds } from "./engine-sounds.mjs?v=18";

const storageKey = "apex-dusk-garage";

export const paint = {
  ember: { name: "Янтарь", color: "#fa8850" },
  pearl: { name: "Жемчуг", color: "#dce5eb" },
  indigo: { name: "Индиго", color: "#6878f4" },
  jade: { name: "Нефрит", color: "#28ba99" },
  cherry: { name: "Вишня", color: "#e54a72" },
  graphite: { name: "Графит", color: "#4b5364" },
};

export const spoilers = {
  none: "Без спойлера",
  gt: "GT",
  track: "Трековый",
};

export const rims = {
  silver: { name: "Серебро", color: "#becbd8", spokes: 5 },
  black: { name: "Чёрные", color: "#465065", spokes: 7 },
  bronze: { name: "Бронза", color: "#bb8b55", spokes: 10 },
};

export const defaultTune = { paint: "ember", spoiler: "none", rims: "silver", engine: defaultEngineSound };

export function loadTune() {
  const tune = { ...defaultTune };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Object.hasOwn(paint, saved?.paint)) tune.paint = saved.paint;
    if (Object.hasOwn(spoilers, saved?.spoiler)) tune.spoiler = saved.spoiler;
    if (Object.hasOwn(rims, saved?.rims)) tune.rims = saved.rims;
    if (Object.hasOwn(engineSounds, saved?.engine)) tune.engine = saved.engine;
  } catch {
    // The current selection still applies when browser storage is unavailable.
  }
  return tune;
}

export function saveTune(tune) {
  try { localStorage.setItem(storageKey, JSON.stringify(tune)); } catch {}
}
