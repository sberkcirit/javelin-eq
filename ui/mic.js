// The microphone effects: what there is to set, and how it is handed to the plug-in in mic/.
// They run from top to bottom. An effect starts at its usual place in this order.

const percent = (name, value) => ({ name, value, min: 0, max: 100, step: 1, unit: "%", scale: 0.01 });
// An EQ is a cut and as many bands as were added, up to its limit: a shape, a frequency, a gain and a Q each.
const cut = { name: "Uğultu kesme", value: 80, min: 0, max: 200, step: 5, unit: "Hz" };
const BAND = [{ name: "Tür", value: 0, min: 0, max: 2, step: 1, shape: true }, { name: "Frekans", value: 1000, min: 20, max: 20000, step: 1, unit: "Hz", log: true },
  { name: "Kazanç", value: 0, min: -12, max: 12, step: 0.5, unit: "dB" }, { name: "Q", value: 1, min: 0.3, max: 8, step: 0.01, unit: "", log: true }];
const SHAPES = ["PK", "LSC", "HSC"]; // as eq.js calls them
export const FX = {
  gate: { name: "Gate", set: [{ name: "Eşik", value: -50, min: -70, max: -20, step: 1, unit: "dB" }] },
  tune: { name: "Autotune", set: [percent("Güç", 100), { name: "Ton", value: 0, min: 0, max: 24, step: 1, key: true }] },
  pitch: { name: "Kalın / ince ses", set: [{ name: "Yarım ses", value: -3, min: -12, max: 12, step: 1, unit: "" }] },
  eq: { name: "EQ 3", bands: 3, set: [cut] },
  eq5: { name: "EQ 5", bands: 5, set: [cut] },
  eq8: { name: "EQ 8", bands: 8, set: [cut] },
  deess: { name: "S yumuşatma", set: [percent("Miktar", 50)] },
  comp: { name: "Compressor", set: [{ name: "Eşik", value: -26, min: -50, max: 0, step: 1, unit: "dB" }, { name: "Oran", value: 3, min: 1, max: 12, step: 0.5, unit: ":1" }, { name: "Kazanç", value: 5, min: 0, max: 18, step: 0.5, unit: "dB" }] },
  warm: { name: "Sıcaklık", set: [percent("Miktar", 30)] },
  robot: { name: "Robot", set: [{ name: "Nota", value: 110, min: 60, max: 250, step: 1, unit: "Hz" }, percent("Miktar", 100)] },
  chorus: { name: "Chorus", set: [percent("Miktar", 50)] },
  delay: { name: "Delay", set: [{ name: "Süre", value: 300, min: 50, max: 1000, step: 10, unit: "ms" }, { ...percent("Tekrar", 35), max: 90 }, percent("Miktar", 30)] },
  reverb: { name: "Reverb", set: [percent("Boyut", 50), percent("Miktar", 25)] },
};
export const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

export const about = (type, i) => FX[type].set[i] ?? BAND[(i - 1) % 4];
export const count = (v) => Math.floor((v.length - 1) / 4);
// A new band: at the ends of the graph a shelf, which also moves everything beyond it.
export function band(hz, dB) {
  const shape = hz < 100 ? 1 : hz > 8000 ? 2 : 0;
  return [shape, clamp(Math.round(hz), BAND[1]), clamp(Math.round(dB * 2) / 2, BAND[2]), shape ? 0.71 : 1];
}
// EQs from before bands could be added sound the same: 0.3.0 had three gains at fixed places.
function upgraded(f) {
  if (!FX[f.type]?.bands || !(f.v?.length > 1)) return f;
  const [low, ...rest] = f.v, groups = (n) => Array.from({ length: Math.floor(rest.length / n) }, (_, i) => rest.slice(i * n, i * n + n));
  const bands = f.v.length === 4 ? [[1, 180, rest[0], 0.707], [0, 1000, rest[1], 0.6], [2, 5000, rest[2], 0.707]]
    : rest[0] > 2 ? groups(3).map((b, i, all) => [i ? (i === all.length - 1 ? 2 : 0) : 1, ...b]) : null;
  return bands ? { ...f, v: [low, ...bands.filter((b) => b[2]).flat()] } : f;
}
export function upgrade(mic) {
  const lists = (o) => ({ ...o, fx: o.fx.map(upgraded), ...(o.fx2 && { fx2: o.fx2.map(upgraded) }) });
  return { ...lists(mic), ...(mic.profiles && { profiles: mic.profiles.map(lists) }) };
}

const clamp = (v, { value, min, max }) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value);
export const effect = (type) => ({ type, on: true, v: FX[type].set.map((s) => s.value) });
// `input` is which socket of a two-channel microphone the voice is on; 3 is both. With SPLIT each
// socket has effects of its own: `fx` are those of the first, `fx2` those of the second.
export const SPLIT = 4;
export const initialMic = (on) => ({ on, input: 3, fx: ["gate", "eq", "comp"].map(effect) });
// The microphone as if it only had the effects of that side, for everything that works on one list.
export const side = (mic, second) => (second ? { ...mic, fx: mic.fx2 ?? [] } : mic);
export const setSide = (mic, second, fx) => (second ? { ...mic, fx2: fx } : { ...mic, fx });
// Going over to two lists both start with the same effects, so nothing sounds different yet.
export const setInput = (mic, input) => ({ ...mic, input, fx2: input === SPLIT ? mic.fx2 ?? copy(mic.fx) : mic.fx2 });
const ORDER = Object.keys(FX);
export const MOST = 16; // the plug-in tells the levels of this many
// The first of its kind goes where it usually belongs, another one right after the effect `after`.
export function add(mic, type, after) {
  if (mic.fx.length >= MOST) return mic;
  const again = mic.fx.some((f) => f.type === type), place = again ? mic.fx.indexOf(after) + 1 || mic.fx.length : mic.fx.findIndex((f) => ORDER.indexOf(f.type) > ORDER.indexOf(type));
  return { ...mic, fx: mic.fx.toSpliced(place < 0 ? mic.fx.length : place, 0, effect(type)) };
}
export const move = (mic, f, to) => ({ ...mic, fx: mic.fx.filter((o) => o !== f).toSpliced(to, 0, f) });
// Which of its kind it is, as in "Gate 2". Those with a name of their own are not counted.
export const number = (mic, f) => mic.fx.filter((o) => o.type === f.type && !o.name).indexOf(f) + 1;
export const duplicate = (mic, f) => (mic.fx.length < MOST ? { ...mic, fx: mic.fx.toSpliced(mic.fx.indexOf(f) + 1, 0, structuredClone(f)) } : mic);

// --- profiles: named sets of effects. The one in use follows every change made to the effects.
const copy = (fx) => structuredClone(fx);
const lists = ({ fx, fx2 }) => ({ fx: copy(fx), ...(fx2 && { fx2: copy(fx2) }) });
export const profiles = (mic) => mic.profiles ?? [];
export const keep = (mic) => (mic.profile ? { ...mic, profiles: profiles(mic).map((p) => (p.id === mic.profile ? { ...p, ...lists(mic) } : p)) } : mic);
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
  return { ...keep(mic), profiles: [...profiles(keep(mic)), { id, name: freeName(mic, name), ...lists(mic) }], profile: id };
}
export function choose(mic, id) {
  const p = profiles(mic).find((p) => p.id === id);
  return p && id !== mic.profile ? setInput({ ...keep(mic), fx2: undefined, ...lists(p), profile: id }, mic.input) : mic;
}
export const rename = (mic, id, name) => ({ ...mic, profiles: profiles(mic).map((p) => (p.id === id ? { ...p, name: freeName({ profiles: profiles(mic).filter((o) => o.id !== id) }, name) } : p)) });
// The effects stay on; only the saved profile goes.
export const remove = (mic, id) => ({ ...mic, profiles: profiles(mic).filter((p) => p.id !== id), profile: mic.profile === id ? null : mic.profile });

// --- pictures of the effects ---
// The filters of mic/src/dsp.rs, as eq.js draws them. The low cut is apart: eq.js has none.
export const bands = (v) => Array.from({ length: count(v) }, (_, i) => v.slice(1 + i * 4, 5 + i * 4)).map(([shape, fc, gain, q]) => ({ type: SHAPES[shape], fc, gain, q, on: true }));
export const lowCut = (hz, f) => (hz >= 20 ? -10 * Math.log10(1 + (hz / f) ** 4) : 0);
// How long the reverb takes to fall by 60 dB, in seconds.
export const decay = (size) => (-3 * 0.0305) / Math.log10(0.68 + 0.29 * size);
// Where the plug-in tells the levels of an effect; those of the second input follow after MOST. -1 while it is off.
export function stage(mic, f) {
  const second = mic.input === SPLIT && !!mic.fx2?.includes(f), at = mic.on ? side(mic, second).fx.filter((o) => o.on && FX[o.type]).indexOf(f) : -1;
  return at < 0 ? at : at + (second ? MOST : 0);
}

// The effects that run, whichever input they are on.
export const used = ({ input, fx, fx2 }) => (input === SPLIT ? [...fx, ...(fx2 ?? [])] : fx);
// The settings as mic/src/chain.rs reads them.
export function settings(mic) {
  if (mic.input === SPLIT) return [1, 2].map((input) => settings({ ...side(mic, input === 2), input })).join("\n");
  const lines = [`input ${[1, 2, 3].includes(mic.input) ? mic.input : 3}`];
  for (const f of mic.fx) {
    const { set, bands } = FX[f.type] ?? {};
    if (!set || !f.on) continue;
    const length = bands ? 1 + 4 * Math.min(bands, count(f.v ?? [0])) : set.length;
    const numbers = Array.from({ length }, (_, i) => Number((clamp(f.v?.[i], about(f.type, i)) * (about(f.type, i).scale ?? 1)).toFixed(3)));
    lines.push([bands ? "eq" : f.type, ...numbers].join(" "));
  }
  return lines.join("\n");
}
// The same for hearing yourself past Windows: with everything off only the choice of input is left.
export const live = (mic) => settings(mic.on ? mic : { ...mic, fx: [], fx2: [] });
// The lines Equalizer APO runs on a microphone. None when nothing is on, so the voice stays as it is.
export function render(mic, plugin) {
  if (!plugin || !mic.on || !used(mic).some((f) => f.on && FX[f.type])) return [];
  return [`VSTPlugin: Library "${plugin}" ChunkData "${btoa(settings(mic))}"`];
}
