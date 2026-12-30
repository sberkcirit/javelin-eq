// The microphone effects: what there is to set, and how it is handed to the plug-in in mic/.
// They run from top to bottom. An effect starts at its usual place in this order.

const percent = (name, value) => ({ name, value, min: 0, max: 100, step: 1, unit: "%", scale: 0.01 });
const tone = (name) => ({ name, value: 0, min: -12, max: 12, step: 0.5, unit: "dB" });
export const FX = {
  gate: { name: "Gate", set: [{ name: "Eşik", value: -50, min: -70, max: -20, step: 1, unit: "dB" }] },
  tune: { name: "Autotune", set: [percent("Güç", 100), { name: "Ton", value: 0, min: 0, max: 24, step: 1, key: true }] },
  pitch: { name: "Kalın / ince ses", set: [{ name: "Yarım ses", value: -3, min: -12, max: 12, step: 1, unit: "" }] },
  eq: { name: "EQ", set: [{ name: "Uğultu kesme", value: 80, min: 0, max: 200, step: 5, unit: "Hz" }, tone("Bas"), tone("Orta"), tone("Tiz")] },
  deess: { name: "S yumuşatma", set: [percent("Miktar", 50)] },
  comp: { name: "Compressor", set: [{ name: "Eşik", value: -26, min: -50, max: 0, step: 1, unit: "dB" }, { name: "Oran", value: 3, min: 1, max: 12, step: 0.5, unit: ":1" }, { name: "Kazanç", value: 5, min: 0, max: 18, step: 0.5, unit: "dB" }] },
  warm: { name: "Sıcaklık", set: [percent("Miktar", 30)] },
  robot: { name: "Robot", set: [{ name: "Nota", value: 110, min: 60, max: 250, step: 1, unit: "Hz" }, percent("Miktar", 100)] },
  chorus: { name: "Chorus", set: [percent("Miktar", 50)] },
  delay: { name: "Delay", set: [{ name: "Süre", value: 300, min: 50, max: 1000, step: 10, unit: "ms" }, { ...percent("Tekrar", 35), max: 90 }, percent("Miktar", 30)] },
  reverb: { name: "Reverb", set: [percent("Boyut", 50), percent("Miktar", 25)] },
};
export const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

const clamp = (v, { value, min, max }) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value);
export const effect = (type) => ({ type, on: true, v: FX[type].set.map((s) => s.value) });
// `input` is which socket of a two-channel microphone the voice is on; 3 is both.
export const initialMic = (on) => ({ on, input: 3, fx: ["gate", "eq", "comp"].map(effect) });
const ORDER = Object.keys(FX);
export const MOST = 16; // the plug-in tells the levels of this many
// The first of its kind goes where it usually belongs, another one right after the effect `after`.
export function add(mic, type, after) {
  if (mic.fx.length >= MOST) return mic;
  const again = mic.fx.some((f) => f.type === type), place = again ? mic.fx.indexOf(after) + 1 || mic.fx.length : mic.fx.findIndex((f) => ORDER.indexOf(f.type) > ORDER.indexOf(type));
  return { ...mic, fx: mic.fx.toSpliced(place < 0 ? mic.fx.length : place, 0, effect(type)) };
}
export const move = (mic, f, to) => ({ ...mic, fx: mic.fx.filter((o) => o !== f).toSpliced(to, 0, f) });
// "EQ", and for the next one "EQ 2". Those with a name of their own are not counted.
export const number = (mic, f) => mic.fx.filter((o) => o.type === f.type && !o.name).indexOf(f) + 1;
export const duplicate = (mic, f) => (mic.fx.length < MOST ? { ...mic, fx: mic.fx.toSpliced(mic.fx.indexOf(f) + 1, 0, structuredClone(f)) } : mic);

// --- profiles: named sets of effects. The one in use follows every change made to the effects.
const copy = (fx) => structuredClone(fx);
export const profiles = (mic) => mic.profiles ?? [];
export const keep = (mic) => (mic.profile ? { ...mic, profiles: profiles(mic).map((p) => (p.id === mic.profile ? { ...p, fx: copy(mic.fx) } : p)) } : mic);
export function freeName(mic, name) {
  const taken = new Set(profiles(mic).map((p) => p.name));
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}
// Saves the effects as they are now under a name, and goes on with that profile.
export function saveAs(mic, name) {
  const id = "m" + (1 + Math.max(0, ...profiles(mic).map((p) => Number(p.id.slice(1)) || 0)));
  return { ...keep(mic), profiles: [...profiles(keep(mic)), { id, name: freeName(mic, name), fx: copy(mic.fx) }], profile: id };
}
export function choose(mic, id) {
  const p = profiles(mic).find((p) => p.id === id);
  return p && id !== mic.profile ? { ...keep(mic), fx: copy(p.fx), profile: id } : mic;
}
export const rename = (mic, id, name) => ({ ...mic, profiles: profiles(mic).map((p) => (p.id === id ? { ...p, name: freeName({ profiles: profiles(mic).filter((o) => o.id !== id) }, name) } : p)) });
// The effects stay on; only the saved profile goes.
export const remove = (mic, id) => ({ ...mic, profiles: profiles(mic).filter((p) => p.id !== id), profile: mic.profile === id ? null : mic.profile });

// --- pictures of the effects ---
// The filters of mic/src/dsp.rs, as eq.js draws them. The low cut is apart: eq.js has none.
export const bands = ([, low, mid, high]) => [["LSC", 180, low, 0.707], ["PK", 1000, mid, 0.6], ["HSC", 5000, high, 0.707]].map(([type, fc, gain, q]) => ({ type, fc, gain, q, on: true }));
export const lowCut = (hz, f) => (hz >= 20 ? -10 * Math.log10(1 + (hz / f) ** 4) : 0);
// How long the reverb takes to fall by 60 dB, in seconds.
export const decay = (size) => (-3 * 0.0305) / Math.log10(0.68 + 0.29 * size);
// Which line of the settings an effect is, not counting the input. -1 while it is off.
export const stage = (mic, f) => (mic.on ? mic.fx.filter((o) => o.on && FX[o.type]).indexOf(f) : -1);

// The settings as mic/src/chain.rs reads them.
export function settings(mic) {
  const lines = [`input ${[1, 2, 3].includes(mic.input) ? mic.input : 3}`];
  for (const f of mic.fx) {
    const about = FX[f.type];
    if (!about || !f.on) continue;
    lines.push([f.type, ...about.set.map((s, i) => String(Number((clamp(f.v?.[i], s) * (s.scale ?? 1)).toFixed(3))))].join(" "));
  }
  return lines.join("\n");
}
// The same for hearing yourself past Windows: with everything off only the choice of input is left.
export const live = (mic) => settings(mic.on ? mic : { ...mic, fx: [] });
// The lines Equalizer APO runs on a microphone. None when nothing is on, so the voice stays as it is.
export function render(mic, plugin) {
  if (!plugin || !mic.on || !mic.fx.some((f) => f.on && FX[f.type])) return [];
  return [`VSTPlugin: Library "${plugin}" ChunkData "${btoa(settings(mic))}"`];
}
