import { restored, unlocked } from "./steps.js";
// The microphone effects: what there is to set, and how it is handed to the plug-in in mic/.
// They run from top to bottom. An effect starts at its usual place in this order.

const percent = (name, value) => ({ name, value, min: 0, max: 100, step: 1, unit: "%", scale: 0.01 });
// An EQ is as many bands as were added, up to its limit: a shape, a frequency, a gain and a Q each.
// The number before them is a low cut of its own, from when every EQ had one. It is always 0 now.
const cut = { name: "Low cut", value: 0, min: 0, max: 200, step: 5, unit: "Hz" };
const BAND = [{ name: "Tür", value: 0, min: 0, max: 4, step: 1, shape: true }, { name: "Frekans", value: 1000, min: 20, max: 20000, step: 1, unit: "Hz", log: true },
  { name: "Kazanç", value: 0, min: -12, max: 12, step: 0.5, unit: "dB" }, { name: "Q", value: 1, min: 0.3, max: 8, step: 0.01, unit: "", log: true }];
const TYPES = ["PK", "LSC", "HSC"]; // as eq.js calls them; it has no cuts
// In the order they are offered, from the lows to the highs. `at` is their number in a band.
export const LOW_CUT = 3, isCut = (shape) => shape >= LOW_CUT;
export const SHAPES = [
  { at: 3, name: "Low cut", icon: "M2 13C4 5 5 4 8 4h10" },
  { at: 1, name: "Low shelf", icon: "M2 3h3c5 0 4 7 9 7h4" },
  { at: 0, name: "Bell", icon: "M2 11h2c4 0 3-8 6-8s2 8 6 8h2" },
  { at: 2, name: "High shelf", icon: "M2 10h4c5 0 4-7 9-7h3" },
  { at: 4, name: "High cut", icon: "M2 4h10c3 0 4 1 6 9" },
];
const speed = (value, min, max) => ({ name: "Hız", value, min, max, step: 0.1, unit: "Hz", log: true }), drive = (value) => percent("Kazanç", value);
export const FX = {
  tuner: { name: "Akort aleti", set: [] },
  gate: { name: "Gate", set: [{ name: "Eşik", value: -50, min: -70, max: -20, step: 1, unit: "dB" }] },
  tune: { name: "Autotune", set: [percent("Güç", 100), { name: "Ton", value: 0, min: 0, max: 24, step: 1, key: true }] },
  pitch: { name: "Kalın / ince ses", set: [{ name: "Yarım ses", value: -3, min: -12, max: 12, step: 1, unit: "" }] },
  wah: { name: "Wah", set: [percent("Hassasiyet", 25), percent("Miktar", 80)] },
  octave: { name: "Oktav", set: [percent("Miktar", 50)] },
  boost: { name: "Boost", set: [percent("Miktar", 45)] },
  over: { name: "Overdrive", set: [drive(40), percent("Parlaklık", 50)] },
  hard: { name: "Distortion", set: [drive(50), percent("Parlaklık", 50)] },
  fuzz: { name: "Fuzz", set: [drive(50), percent("Parlaklık", 50)] },
  amp: { name: "Amfi", set: [{ name: "Tür", value: 1, min: 0, max: 2, step: 1, options: ["Temiz", "Crunch", "Lead"], row: true }, drive(50), percent("Bas", 50), percent("Orta", 50), percent("Tiz", 50)] },
  cab: { name: "Kabin", set: [{ name: "Tür", value: 1, min: 0, max: 2, step: 1, options: ["Küçük · 1x12", "Orta · 2x12", "Büyük · 4x12"], row: true }, percent("Mikrofon yeri", 30)] },
  eq: { name: "EQ 3", bands: 3, set: [cut] },
  eq5: { name: "EQ 5", bands: 5, set: [cut] },
  eq8: { name: "EQ 8", bands: 8, set: [cut] },
  deess: { name: "S yumuşatma", set: [percent("Miktar", 50)] },
  comp: { name: "Compressor", set: [{ name: "Eşik", value: -26, min: -50, max: 0, step: 1, unit: "dB" }, { name: "Oran", value: 3, min: 1, max: 12, step: 0.5, unit: ":1" }, { name: "Kazanç", value: 5, min: 0, max: 18, step: 0.5, unit: "dB" }] },
  multi: { name: "Multiband", set: [percent("Bas", 40), percent("Orta", 40), percent("Tiz", 40), { name: "Kazanç", value: 4, min: 0, max: 18, step: 0.5, unit: "dB" }] },
  warm: { name: "Sıcaklık", set: [percent("Miktar", 30)] },
  dist: { name: "Bozma", set: [{ name: "Tür", value: 0, min: 0, max: 2, step: 1, options: ["Telsiz", "Megafon", "Düşük kalite"] }, percent("Miktar", 60)] },
  robot: { name: "Robot", set: [{ name: "Nota", value: 110, min: 60, max: 250, step: 1, unit: "Hz" }, percent("Miktar", 100)] },
  phaser: { name: "Phaser", set: [speed(0.5, 0.1, 6), percent("Miktar", 60)] },
  flanger: { name: "Flanger", set: [speed(0.3, 0.1, 6), percent("Miktar", 50)] },
  trem: { name: "Tremolo", set: [speed(5, 1, 14), percent("Miktar", 60)] },
  chorus: { name: "Chorus", set: [percent("Miktar", 50)] },
  delay: { name: "Delay", set: [{ name: "Süre", value: 300, min: 50, max: 1000, step: 10, unit: "ms" }, { ...percent("Tekrar", 35), max: 90 }, percent("Miktar", 30)] },
  reverb: { name: "Reverb", set: [percent("Boyut", 50), percent("Miktar", 25)] },
  spring: { name: "Yaylı reverb", set: [percent("Süre", 45), percent("Miktar", 25)] },
  vol: { name: "Ses seviyesi", set: [{ name: "Kazanç", value: 0, min: -24, max: 24, step: 0.5, unit: "dB" }] },
};
// How they are offered, and a small picture of each.
export const GROUPS = [["Temizlik", ["gate", "deess"]], ["Ton ayarı", ["eq", "eq5", "eq8", "warm"]], ["Seviye", ["comp", "multi", "vol"]], ["Ses değiştirme", ["tune", "pitch", "robot", "dist"]], ["Mekân", ["chorus", "delay", "reverb"]]];
export const PEDALS = [["Kazanç", ["boost", "over", "hard", "fuzz"]], ["Amfi", ["amp", "cab"]], ["Hareket", ["wah", "octave", "trem", "phaser", "flanger", "chorus"]], ["Mekân", ["delay", "spring", "reverb"]], ["Temizlik ve ton", ["gate", "comp", "eq", "eq5", "eq8", "vol"]]];
const curve = "M1.5 11c4 0 3.5-7 6.5-7s2.5 7 6.5 7";
export const ICONS = {
  gate: "M4 2.5v11M12 2.5v11M4 8h8M6 6 4 8l2 2M10 6l2 2-2 2", deess: "M11 4.5C10 2.5 5.5 2.5 5.5 5.300S11 8 11 10.700 6 13.5 5 11.5",
  eq: curve, eq5: curve, eq8: curve, warm: "M8 1.5c.5 3.5 4 4.5 4 8a4 4 0 0 1-8 0c0-2 1-3 1.5-4.5C7 6 8 4 8 1.5z",
  comp: "M2 8h12M8 1v4.5M6 4l2 2 2-2M8 15v-4.5M6 12l2-2 2 2", multi: "M3.5 13.5V8M8 13.5v-11M12.5 13.5V6", vol: "M2 6v4h2.5L8 13V3L4.5 6zM10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.5 6.5 0 0 1 0 9",
  tune: "M6 12V3.5l7-1.5v8.5M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM13 10.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z", pitch: "M5 13.5v-11M2.5 5 5 2.5 7.5 5M11 2.5v11M8.5 11l2.5 2.5 2.5-2.5",
  robot: "M3 6h10v7.5H3zM8 6V3M6 9v1.5M10 9v1.5", dist: "M1.5 8H4l1.5-5.5 3.5 11 2-7L12 8h2.5",
  chorus: "M1.5 5.5c2-3 4.5-3 6.5 0s4.5 3 6.5 0M1.5 11c2-3 4.5-3 6.5 0s4.5 3 6.5 0", delay: "M2.5 13.5v-11M6.200 13.5V6M9.800 13.5V9M13.5 13.5v-2", tuner: "M5 1.5v4.500a3 3 0 0 0 6 0V1.500M8 9v5.500", amp: "M1.5 3h13v10h-13zM1.5 6h13M4 4.500h.1M6.500 4.500h.1M5 8.500v2M8 8.500v2M11 8.500v2", cab: "M2 2h12v12H2zM8 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM8 8h.1",
  boost: "M8 13.500v-11M4 6.500l4-4 4 4", spring: "M1.500 8c0-5 3-5 3 0s3 5 3 0 3-5 3 0 3 5 3.500 0",
  over: "M1.500 8c1.500-5 4.500-5 6.500 0s5 5 6.500 0", hard: "M1.500 8 3 3.500h4L8.500 12.500h4L14 8", fuzz: "M1.500 12.500v-9h3v9h3.500v-9h3v9h3.500", wah: "M2 12.500h12M3 10l9.500-5.500 1.500 2.500-8 3", octave: "M8 2v8M4.500 7 8 10.500 11.500 7M3 13.500h10",
  phaser: "M2 8a6 6 0 0 1 11-3M14 8a6 6 0 0 1-11 3M13 2v3h-3M3 14v-3h3", flanger: "M1.500 10c3 0 3-6 6.500-6s3.500 6 6.500 6M1.500 13c3 0 3-6 6.500-6s3.500 6 6.500 6", trem: "M2 6v4M5 3v10M8 6v4M11 3v10M14 6v4",
  reverb: "M3 7.900v.2M5.5 5a4.200 4.200 0 0 1 0 6M8.5 3a7 7 0 0 1 0 10M11.5 1.5a9.5 9.5 0 0 1 0 13",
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
    : rest[0] >= 20 ? groups(3).map((b, i, all) => [i ? (i === all.length - 1 ? 2 : 0) : 1, ...b]) : null;
  return bands ? { ...f, v: [low, ...bands.filter((b) => b[2]).flat()] } : f;
}
// The cut every EQ had is a band like the others now, so it can be taken away. It may be one more than the limit.
function freed(f) {
  return FX[f.type]?.bands && f.v?.[0] >= 20 ? { ...f, v: [0, LOW_CUT, f.v[0], 0, 0.707, ...f.v.slice(1)] } : f;
}
// Settings an effect did not have yet are at their usual value.
const filled = (f) => (FX[f.type] && !FX[f.type].bands ? { ...f, v: FX[f.type].set.map((s, i) => f.v?.[i] ?? s.value) } : f);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Until 0.3.3 a guitar was a microphone too: with input 4 both sockets had effects of their own, `fx` and `fx2`,
// and so did each profile. The list with an amp, or else the second one, is the guitar's now.
export function upgrade({ mic, guitar }) {
  const all = (o) => ({ ...o, fx: o.fx.map((f) => filled(freed(upgraded(f)))), ...(o.fx2 && { fx2: o.fx2.map((f) => filled(freed(upgraded(f)))) }) });
  const lists = (o) => ({ ...all(o), ...(o.profiles && { profiles: o.profiles.map(all) }) });
  if (guitar) guitar = lists(guitar);
  if (!mic) return { mic, guitar };
  mic = lists(mic);
  if (!guitar) {
    const both = mic.input === 4, amp = (fx) => fx?.some((f) => ["amp", "cab", "over", "hard", "fuzz"].includes(f.type)), first = both && amp(mic.fx) && !amp(mic.fx2);
    const own = ({ fx, fx2, ...o }) => ({ ...o, fx: first ? fx2 ?? copy(fx) : fx }), other = ({ fx, fx2, ...o }) => ({ ...o, fx: first ? fx : fx2 ?? copy(fx) });
    const theirs = profiles(mic).filter((p) => both || (p.fx2?.length && !same(p.fx, p.fx2)));
    if (both || theirs.length) {
      const id = theirs.some((p) => p.id === mic.profile) ? mic.profile : null;
      guitar = { on: both && mic.on, started: both, input: first ? 1 : 2, fx: both ? other(mic).fx : id ? copy(theirs.find((p) => p.id === id).fx2) : [], profiles: theirs.map(other), profile: id };
    }
    mic = { ...own(mic), input: both ? (first ? 2 : 1) : mic.input, ...(mic.profiles && { profiles: mic.profiles.map(own) }) };
  }
  return { mic, guitar };
}

const clamp = (v, { value, min, max }) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value);
export const effect = (type) => ({ type, on: true, v: FX[type].set.map((s) => s.value) });
// The microphone and the guitar are the same kind of thing: effects, on or off, with profiles. `input` is the socket
// of the sound card it is in; 3 is both of them, for a microphone that uses two channels. `mute` leaves nothing of it.
export const BOTH = 3;
export const initialMic = (on) => ({ on, input: BOTH, fx: ["gate", "eq", "comp"].map(effect) });
const made = (preset) => preset.fx.map(([type, ...v]) => ({ type, on: true, v }));
// `name` translates. Until it is switched on for the first time nobody else hears the guitar, see `started`.
export function initialGuitar(mic, name = (x) => x) {
  const profiles = GUITARS.map((p, i) => ({ id: "m" + (i + 1), name: name(p.name), fx: made(p) }));
  return { on: false, input: mic.input === 1 ? 2 : 1, fx: copy(profiles[0].fx), profiles, profile: "m1" };
}
// One socket each. Out of both together a voice came at half its level, and it stays as loud as it was.
const plug = (mic, input) => { const { half, ...rest } = mic; return { ...rest, input, ...(input !== BOTH && (half || mic.input === BOTH) && { half: true }) }; };
export function setInput({ mic, guitar }, input) {
  if (guitar) guitar = input === BOTH ? { ...guitar, on: false, started: false } : { ...guitar, input: 3 - input };
  return { mic: plug(mic, input), guitar };
}
export const setGuitarInput = ({ mic, guitar }, input) => ({ mic: mic.input === BOTH ? mic : plug(mic, 3 - input), guitar: { ...guitar, input } });
export const setOn = ({ mic, guitar }, on) => ({ mic: on && mic.input === BOTH ? plug(mic, 3 - guitar.input) : mic, guitar: { ...guitar, on, started: guitar.started || on } });
const ORDER = Object.keys(FX), PEDAL_ORDER = ["tuner", "gate", "comp", "wah", "octave", "boost", "over", "hard", "fuzz", "amp", "cab", "eq", "eq5", "eq8", "trem", "phaser", "flanger", "chorus", "delay", "spring", "reverb", "vol"];
export const MOST = 16; // the plug-in tells the levels of this many
// The first of its kind goes where it usually belongs, another one right after the effect `after`.
export function add(mic, type, after, guitar = false) {
  const order = guitar ? PEDAL_ORDER : ORDER;
  if (mic.fx.length >= MOST) return mic;
  const again = mic.fx.some((f) => f.type === type), place = again ? mic.fx.indexOf(after) + 1 || mic.fx.length : mic.fx.findIndex((f) => order.indexOf(f.type) > order.indexOf(type));
  return { ...mic, fx: mic.fx.toSpliced(place < 0 ? mic.fx.length : place, 0, effect(type)) };
}
export const place = (list, one, to) => list.filter((o) => o !== one).toSpliced(to, 0, one);
export const move = (mic, f, to) => ({ ...mic, fx: place(mic.fx, f, to) });
// What the tuner can tune to: the strings from thick to thin. The last one is not a guitar.
export const TUNINGS = [
  { id: "", name: "Standart gitar", strings: [40, 45, 50, 55, 59, 64] },
  { id: "half", name: "Yarım ses pes", strings: [39, 44, 49, 54, 58, 63] },
  { id: "whole", name: "Tam ses pes", strings: [38, 43, 48, 53, 57, 62] },
  { id: "dropd", name: "Drop D", strings: [38, 45, 50, 55, 59, 64] },
  { id: "dropc", name: "Drop C", strings: [36, 43, 48, 53, 57, 62] },
  { id: "openg", name: "Open G", strings: [38, 43, 50, 55, 59, 62] },
  { id: "opend", name: "Open D", strings: [38, 45, 50, 54, 57, 62] },
  { id: "dadgad", name: "DADGAD", strings: [38, 45, 50, 55, 57, 62] },
  { id: "violin", name: "Keman", strings: [55, 62, 69, 76] },
];
export const tuningOf = (id) => TUNINGS.find((x) => x.id === id) ?? TUNINGS[0];
export const noteName = (n) => NOTES[n % 12];
// The string that was played and how far it is from its own note, which need not be the nearest one: a slack E is still an E.
// `ringing`: the string heard just before; halfway between two strings it stays with that one. `was`: the notes the strings
// had before this tuning. On its way from there to its new note a string is as near as can be. Where two strings are about
// as near it is not `sure`: the wrong one could be tightened until it breaks.
export function stringOf(hz, strings, ringing, was = strings) {
  const n = 69 + 12 * Math.log2(hz / 440), away = (k) => Math.max(Math.min(strings[k], was[k]) - n, n - Math.max(strings[k], was[k]), 0) - (k === ringing ? 0.7 : 0);
  const [string, next] = strings.map((_, k) => k).sort((a, b) => away(a) - away(b) || Math.abs(n - strings[a]) - Math.abs(n - strings[b])), apart = away(next) - away(string);
  return { string, cents: (n - strings[string]) * 100, sure: string === ringing || apart >= 2 || (apart >= 1 && away(string) <= 0.9) };
}
// Which strings are done: a string has to stay in tune, or out of it, for a moment before that changes.
export function tuned(done, { string, cents }, held) {
  const off = Math.abs(cents);
  if (held < 400 || (off > 4 && off < 10) || done[string] === off <= 4) return done;
  return done.with(string, off <= 4);
}
// Which of its kind it is, as in "Gate 2". Those with a name of their own are not counted.
export const number = (mic, f) => mic.fx.filter((o) => o.type === f.type && !o.name).indexOf(f) + 1;
export const duplicate = (mic, f) => (mic.fx.length < MOST ? { ...mic, fx: mic.fx.toSpliced(mic.fx.indexOf(f) + 1, 0, structuredClone(f)) } : mic);

// --- profiles: named sets of effects. The one in use follows every change made to the effects.
const copy = (fx) => structuredClone(fx);
export const profiles = (mic) => mic.profiles ?? [];
export const keep = (mic) => (mic.profile ? { ...mic, profiles: profiles(mic).map((p) => (p.id === mic.profile && !p.lock ? { ...p, fx: copy(mic.fx) } : p)) } : mic);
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
// Ready-made voices to start from. mic/tests/effects.rs runs a voice through each of them.
export const PRESETS = [
  { name: "Temiz", note: "Gürültüyü kısar, sesi dengeler", fx: [["gate", -52], ["eq", 0, 3, 80, 0, 0.71, 0, 300, -2, 1, 2, 8000, 2, 0.71], ["deess", 40], ["comp", -26, 3, 5]] },
  { name: "Yayıncı", note: "Dolgun ve parlak", fx: [["gate", -50], ["eq5", 0, 3, 70, 0, 0.71, 1, 120, 4, 0.71, 0, 350, -3, 1, 0, 4000, 3, 1, 2, 10000, 2, 0.71], ["deess", 50], ["comp", -30, 4, 7], ["warm", 25]] },
  { name: "Vokal performans", note: "Şarkı için parlak ve yankılı", fx: [["gate", -60], ["eq5", 0, 3, 90, 0, 0.71, 0, 300, -2.5, 1, 0, 3500, 2, 1, 2, 10000, 4.5, 0.71], ["deess", 30], ["comp", -26, 3, 9], ["warm", 15], ["delay", 320, 20, 10], ["reverb", 60, 16]] },
  { name: "Radyo", note: "Eski radyo gibi", fx: [["gate", -50], ["eq5", 0, 3, 400, 0, 0.71, 3, 400, 0, 0.71, 0, 1600, 5, 1, 4, 3200, 0, 0.71, 4, 3200, 0, 0.71], ["comp", -32, 8, 8], ["warm", 70]] },
  { name: "Robot", note: "Metalik, tek nota", fx: [["gate", -50], ["eq", 0, 3, 100, 0, 0.71], ["comp", -28, 4, 6], ["robot", 110, 90], ["chorus", 25]] },
  { name: "Kalın ses", note: "Sesini kalınlaştırır", fx: [["gate", -50], ["pitch", -4], ["eq", 0, 3, 60, 0, 0.71, 1, 150, 3, 0.71], ["comp", -26, 3, 5]] },
];
// The same for a guitar, tried on one there.
export const GUITARS = [
  { name: "Temiz gitar", note: "Parlak, yaylı reverb ile", fx: [["comp", -26, 3, 8], ["amp", 0, 20, 50, 45, 60], ["cab", 0, 20], ["trem", 4.5, 20], ["spring", 45, 22]] },
  { name: "Sıcak blues solo", note: "Yumuşak, uzun kuyruklu", fx: [["boost", 45], ["over", 20, 45], ["amp", 0, 35, 50, 60, 45], ["cab", 1, 35], ["spring", 35, 12], ["reverb", 85, 18]] },
  { name: "Blues", note: "Vurdukça bozulan amfi", fx: [["boost", 30], ["over", 25, 50], ["amp", 1, 25, 50, 60, 50], ["cab", 1, 30], ["spring", 45, 20]] },
  { name: "Rock", note: "Dolgun crunch", fx: [["gate", -70], ["boost", 20], ["amp", 1, 60, 50, 60, 55], ["cab", 2, 30], ["delay", 370, 20, 10], ["reverb", 50, 10]] },
  { name: "Metal", note: "Sıkı, çok kazançlı", fx: [["gate", -65], ["over", 10, 70], ["amp", 2, 60, 60, 35, 60], ["cab", 2, 25]] },
  { name: "Ambiyans", note: "Uzun yankılar", fx: [["comp", -28, 3, 9], ["amp", 0, 20, 45, 45, 60], ["cab", 1, 30], ["chorus", 25], ["delay", 450, 55, 40], ["reverb", 90, 45]] },
];
// A new profile with such a sound.
export const usePreset = (mic, preset, name) => saveAs({ ...keep(mic), profile: null, fx: made(preset) }, name);
export function choose(mic, id) {
  const p = profiles(mic).find((p) => p.id === id);
  return p && id !== mic.profile ? { ...keep(mic), fx: copy(p.fx), profile: id } : mic;
}
export const rename = (mic, id, name) => ({ ...mic, profiles: profiles(mic).map((p) => (p.id === id ? { ...p, name: freeName({ profiles: profiles(mic).filter((o) => o.id !== id) }, name) } : p)) });
// The one next to it takes its place. After the last one the effects stay on, without a profile.
export function remove(mic, id) {
  const at = profiles(mic).findIndex((p) => p.id === id), rest = profiles(mic).filter((p) => p.id !== id);
  if (mic.profile !== id) return { ...mic, profiles: rest };
  const left = { ...mic, profiles: rest, profile: null }, next = rest[at] ?? rest.at(-1);
  return next ? choose(left, next.id) : left;
}
// Another place in the row, which is all that changes: a locked one can be moved too.
export const arrange = (mic, id, to) => ({ ...mic, profiles: place(profiles(mic), profiles(mic).find((p) => p.id === id), to) });
export const inUse = (mic) => profiles(mic).find((p) => p.id === mic.profile);
export const setLock = (mic, id, lock) => ({ ...mic, profiles: profiles(keep(mic)).map(({ lock: _, ...p }) => (p.id === id ? (lock ? { ...p, lock } : p) : _ ? { ...p, lock: _ } : p)) });

// --- undo: the effects and the profiles, but not the locks, nor what is plugged in where and heard
export const snapshot = ({ fx, profile, ...mic }) => JSON.stringify({ fx, profile, profiles: unlocked(profiles(mic)) });
export function goTo(text, now) {
  const then = JSON.parse(text), mic = { ...now, ...then, profiles: restored(then.profiles, profiles(now)) }, p = inUse(mic);
  return p?.lock ? { ...mic, fx: copy(p.fx) } : mic;
}

// --- pictures of the effects ---
// The filters of mic/src/dsp.rs, as eq.js draws them. The low cut is apart: eq.js has none.
const each = (v) => Array.from({ length: count(v) }, (_, i) => v.slice(1 + i * 4, 5 + i * 4));
export const bands = (v) => each(v).filter(([shape]) => !isCut(shape)).map(([shape, fc, gain, q]) => ({ type: TYPES[shape], fc, gain, q, on: true }));
// What the cuts do at a frequency, in dB.
export function cuts(v, f, rate = 48000) {
  return each(v).filter(([shape]) => isCut(shape)).reduce((sum, [shape, hz, , q]) => {
    const w = 2 * Math.PI * Math.min(hz / rate, 0.49), alpha = Math.sin(w) / (2 * q), x = 2 * Math.PI * Math.min(f / rate, 0.499);
    const top = shape === LOW_CUT ? (1 + Math.cos(w)) / 2 * (2 - 2 * Math.cos(x)) : (1 - Math.cos(w)) / 2 * (2 + 2 * Math.cos(x));
    const re = -2 * Math.cos(w) + 2 * Math.cos(x), im = 2 * alpha * Math.sin(x);
    return sum + 20 * Math.log10(Math.max(top / Math.hypot(re, im), 1e-6));
  }, 0);
}
// How long the reverb takes to fall by 60 dB, in seconds.
export const ring = (size) => 0.9 + 2.1 * size; // and the one with springs
export const decay = (size) => (-3 * 0.0305) / Math.log10(0.68 + 0.29 * size);
const runs = (mic) => mic.fx.filter((f) => f.on && FX[f.type]);
// Where the plug-in tells the levels of an effect; the guitar's follow after MOST. -1 while it is off.
export function stage(mic, f, guitar = false) {
  const at = mic.on ? runs(mic).indexOf(f) : -1;
  return at < 0 ? at : at + (guitar ? MOST : 0);
}

function line(f) {
  const { set, bands } = FX[f.type], length = bands ? 1 + 4 * Math.min(bands + 1, count(f.v ?? [0])) : set.length;
  const numbers = Array.from({ length }, (_, i) => Number((clamp(f.v?.[i], about(f.type, i)) * (about(f.type, i).scale ?? 1)).toFixed(3)));
  return [bands ? "eq" : f.type, ...numbers].join(" ");
}
// The settings as mic/src/chain.rs reads them. While the guitar is being tuned only the tuner hears it.
export function settings(mic, guitar, tuning = false) {
  const lines = [`input ${[1, 2].includes(mic.input) ? mic.input + (mic.half ? " 0.5" : "") : BOTH}`, ...(mic.on ? runs(mic).map(line) : []), ...(mic.mute ? ["mute"] : [])];
  if (guitar) lines.push(`input ${guitar.input === 2 ? 2 : 1}`, ...(tuning ? ["tuner"] : guitar.on ? runs(guitar).map(line) : []), ...(tuning || guitar.mute || !guitar.started ? ["mute"] : []));
  return lines.join("\n");
}
// The lines Equalizer APO runs on a microphone. None when nothing is changed, so the voice stays as it is.
export function render(mic, plugin, guitar, tuning = false) {
  if (!plugin || !((mic.on && runs(mic).length) || mic.mute || guitar?.started || tuning)) return [];
  return [`VSTPlugin: Library "${plugin}" ChunkData "${btoa(settings(mic, guitar, tuning))}"`];
}
