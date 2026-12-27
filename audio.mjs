import { clamp, maxSpeed } from "./race.mjs?v=20";
import { defaultEngineSound, engineSounds } from "./engine-sounds.mjs?v=18";

const muteKey = "apex-dusk-muted";

function isMuted() {
  try { return localStorage.getItem(muteKey) === "true"; } catch { return false; }
}

function makeEngineVoice(context, destination) {
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 170;
  const gain = context.createGain();
  gain.gain.value = 0;
  filter.connect(gain).connect(destination);
  const crank = context.createOscillator();
  const bass = context.createOscillator();
  const crankLevel = context.createGain();
  const bassLevel = context.createGain();
  crank.connect(crankLevel).connect(filter);
  bass.connect(bassLevel).connect(filter);
  let current;

  function shape(profile, rpm, load, speed, schedule) {
    const [crankWave, crankRatio, crankGain] = profile.crank;
    const [bassWave, bassRatio, bassGain] = profile.bass;
    if (profile !== current) {
      crank.type = crankWave;
      if (profile.harmonics) {
        const partials = Float32Array.from(profile.harmonics);
        crank.setPeriodicWave(context.createPeriodicWave(new Float32Array(partials.length), partials));
      }
      bass.type = bassWave;
      crankLevel.gain.value = crankGain;
      bassLevel.gain.value = bassGain;
      current = profile;
    }
    const rotationHz = rpm / 60;
    const [baseCutoff, rpmCutoff, loadCutoff] = profile.cutoff;
    schedule(crank.frequency, rotationHz * crankRatio, .024);
    schedule(bass.frequency, rotationHz * bassRatio, .024);
    schedule(filter.frequency, baseCutoff + rotationHz * (rpmCutoff + load * loadCutoff));
    schedule(gain.gain, profile.level * (.075 + load * .12 + speed * .087), .035);
  }

  return { crank, bass, gain, shape };
}

export function createAudio(onChange) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let muted = isMuted();
  let graph;
  let unlocking;
  let preview;
  let previewRequest = 0;
  let heardRun;
  let heardGear = 1;
  let heardBoost = false;

  function notify() {
    onChange({ supported: Boolean(Audio), muted, running: graph?.context.state === "running" });
  }

  function setup() {
    const context = new Audio();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 6;
    compressor.connect(context.destination);
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(compressor);

    function channel(type, frequency, volume) {
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      filter.type = type;
      filter.frequency.value = frequency;
      gain.gain.value = volume;
      filter.connect(gain).connect(master);
      return { filter, gain };
    }

    const engine = makeEngineVoice(context, master);
    engine.crank.start();
    engine.bass.start();
    const scrub = channel("bandpass", 790, 0);
    const squeal = channel("bandpass", 1280, 0);
    const squealOvertone = channel("bandpass", 2420, 0);
    const air = channel("lowpass", 440, 0);
    const flame = channel("bandpass", 1750, 0);
    const flameHiss = channel("bandpass", 2800, 0);
    const ignition = channel("bandpass", 1750, 0);
    const gearClick = channel("bandpass", 490, 0);
    scrub.filter.Q.value = .85;
    squeal.filter.Q.value = 18;
    squealOvertone.filter.Q.value = 13;
    flame.filter.Q.value = .9;
    flameHiss.filter.Q.value = .8;
    ignition.filter.Q.value = .85;
    const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = (Math.random() * 2 - 1) * .68;
    const wind = context.createBufferSource();
    wind.buffer = noise;
    wind.loop = true;
    for (const effect of [scrub, squeal, squealOvertone, air, flame, flameHiss, ignition, gearClick]) wind.connect(effect.filter);
    wind.start();
    context.addEventListener("statechange", notify);
    return { context, master, compressor, engine, scrub, squeal, squealOvertone, air, flame, flameHiss, ignition, gearClick };
  }

  function unlock() {
    if (!Audio || muted || graph?.context.state === "running") return;
    if (unlocking) return unlocking;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try { graph ??= setup(); } catch { return; }
    if (graph.context.state === "running") {
      notify();
      return;
    }
    unlocking = graph.context.resume().catch(() => {}).finally(() => {
      unlocking = undefined;
      notify();
    });
    return unlocking;
  }

  function stopPreview() {
    previewRequest += 1;
    if (!preview) return;
    preview();
    preview = undefined;
  }

  async function previewEngine(id) {
    stopPreview();
    const request = previewRequest;
    await unlock();
    if (request !== previewRequest || muted || graph?.context.state !== "running") return;
    const { context, compressor } = graph;
    const at = context.currentTime;
    const envelope = context.createGain();
    envelope.connect(compressor);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(.57, at + .055);
    envelope.gain.setValueAtTime(.57, at + .67);
    envelope.gain.linearRampToValueAtTime(0, at + .92);
    const voice = makeEngineVoice(context, envelope);
    const profile = engineSounds[id] ?? engineSounds[defaultEngineSound];
    voice.shape(profile, 1050, .18, 0, (param, value) => param.setValueAtTime(value, at));
    for (const [time, rpm, load] of [[.14, 1800, .58], [.4, 5100, .94], [.62, 3450, .38], [.9, 1100, .1]]) {
      voice.shape(profile, rpm, load, 0, (param, value) => param.linearRampToValueAtTime(value, at + time));
    }
    voice.crank.start(at);
    voice.bass.start(at);
    voice.crank.stop(at + .95);
    voice.bass.stop(at + .95);
    const cancel = () => {
      const now = context.currentTime;
      if (envelope.gain.cancelAndHoldAtTime) envelope.gain.cancelAndHoldAtTime(now);
      else envelope.gain.cancelScheduledValues(now);
      envelope.gain.setTargetAtTime(0, now, .012);
      voice.crank.stop(now + .065);
      voice.bass.stop(now + .065);
    };
    preview = cancel;
    voice.crank.onended = () => {
      voice.crank.disconnect();
      voice.bass.disconnect();
      voice.gain.disconnect();
      envelope.disconnect();
      if (preview === cancel) preview = undefined;
    };
  }

  function toggle() {
    muted = !muted;
    try { localStorage.setItem(muteKey, String(muted)); } catch {}
    if (muted) stopPreview();
    else unlock();
    notify();
  }

  function update(run, active, engineSound = defaultEngineSound) {
    if (!graph) return;
    const { context, master, engine, scrub, squeal, squealOvertone, air, flame, flameHiss, ignition, gearClick } = graph;
    if (context.state !== "running") return;
    const at = context.currentTime;
    const set = (param, value, damping = .055) => param.setTargetAtTime(value, at, damping);
    set(master.gain, active && !muted ? .62 : 0);
    const speed = clamp(run.speed / maxSpeed, 0, 1.32);
    const shiftingUp = run.shiftTimer > 0 && run.shiftDirection > 0;
    const load = shiftingUp ? run.throttle * .14 : run.throttle;
    engine.shape(engineSounds[engineSound] ?? engineSounds[defaultEngineSound], run.rpm, load, speed, set);
    if (active && heardRun === run && heardGear !== run.gear && run.speed > 5) {
      const up = run.gear > heardGear;
      gearClick.filter.frequency.setValueAtTime(up ? 470 : 690, at);
      gearClick.gain.gain.cancelScheduledValues(at);
      gearClick.gain.gain.setValueAtTime(0, at);
      gearClick.gain.gain.linearRampToValueAtTime(up ? .21 : .12, at + .012);
      gearClick.gain.gain.exponentialRampToValueAtTime(.0001, at + .1);
    }
    heardRun = run;
    heardGear = run.gear;
    const slip = run.tireSlip * clamp(run.speed / 11, 0, 1);
    const asphaltSlip = run.offRoad ? 0 : slip;
    const pitchWobble = 1 + .046 * Math.sin(at * 37) + .022 * Math.sin(at * 69);
    const squealHz = (930 + 370 * speed + 190 * asphaltSlip) * pitchWobble;
    const squealLevel = clamp((asphaltSlip - .13) / .62, 0, 1) ** .82;
    set(scrub.filter.frequency, run.offRoad ? 500 + 430 * speed : 800 + 450 * speed);
    set(scrub.gain.gain, run.offRoad ? speed * .21 + slip * .09 : slip * .20);
    set(squeal.filter.frequency, squealHz, .024);
    set(squealOvertone.filter.frequency, squealHz * 1.91, .03);
    set(squeal.gain.gain, squealLevel * (.65 + .12 * Math.sin(at * 52)), .036);
    set(squealOvertone.gain.gain, squealLevel * .20, .04);
    set(air.gain.gain, speed * speed * .07);

    const burning = active ? run.boost : 0;
    if (!heardBoost && burning > .09) {
      ignition.gain.gain.cancelScheduledValues(at);
      ignition.gain.gain.setValueAtTime(.0001, at);
      ignition.gain.gain.exponentialRampToValueAtTime(.39, at + .012);
      ignition.gain.gain.exponentialRampToValueAtTime(.0001, at + .26);
      ignition.filter.frequency.cancelScheduledValues(at);
      ignition.filter.frequency.setValueAtTime(1150, at);
      ignition.filter.frequency.exponentialRampToValueAtTime(2450, at + .12);
    }
    heardBoost = burning > (heardBoost ? .035 : .09);
    const flutter = .88 + .08 * Math.sin(at * 83) + .04 * Math.sin(at * 119);
    set(flame.filter.frequency, 1420 + 470 * burning + 230 * speed, .04);
    set(flame.gain.gain, burning * flutter * .27, .025);
    set(flameHiss.gain.gain, burning * .065, .04);
  }

  function cue(start) {
    if (muted || graph?.context.state !== "running") return;
    const { context, master } = graph;
    const at = context.currentTime;
    const tone = context.createOscillator();
    const envelope = context.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(start ? 880 : 510, at);
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.exponentialRampToValueAtTime(.24, at + .022);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + (start ? .32 : .15));
    tone.connect(envelope).connect(master);
    tone.start(at);
    tone.stop(at + .34);
    tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
  }

  notify();
  return { unlock, toggle, update, cue, previewEngine, stopPreview };
}
