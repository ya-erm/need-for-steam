export const defaultEngineSound = "i4";

export const engineSounds = {
  i4: {
    name: "Рядная 4", crank: ["sawtooth", 2, 1], bass: ["triangle", 1, 1],
    cutoff: [145, 1.8, 4], level: 1,
  },
  v6: {
    name: "V6", crank: ["triangle", 3, 1.25], bass: ["sine", 1.5, .62],
    cutoff: [190, 2.4, 4.5], level: 1.06,
  },
  v8: {
    name: "V8", crank: ["sawtooth", 1, 1], bass: ["triangle", .5, .9],
    harmonics: [0, .32, .56, .38, 1, .19, .37, .1, .27],
    cutoff: [120, 1.8, 3.2], level: 1.04,
  },
  v12: {
    name: "V12", crank: ["sawtooth", 6, .75], bass: ["sine", 3, .72],
    cutoff: [245, 3.4, 5.2], level: 1.06,
  },
};
