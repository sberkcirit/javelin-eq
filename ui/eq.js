// EQ maths and Equalizer APO text. No DOM here, so node can test it.
import { render as micLines } from "./mic.js";

export const FS = 48000; // the Focusrite output runs at 48 kHz
export const TYPES = { PK: "Tepe", LSC: "Alt raf", HSC: "Üst raf", LP: "Alçak geçiren" };
export const LIMITS = { fc: [5, 20000], gain: [-24, 24], q: [0.1, 20], preamp: [-30, 0] };

const band = (type, fc, gain, q) => ({ type, fc, gain, q, on: true });
export const NONE = { id: "none", name: "EQ yok", preamp: 0, bands: [], builtin: true };

export const HD600 = "sennheiser::hd_600";
// Not in OPRA: an RME forum user's version of oratory1990's flatter target.
const FLAT = { id: "flat", name: "Düz", source: "RME forumu", builtin: true, preamp: -6, bands: [
  band("LSC", 25, 6, 0.7), band("PK", 150, -2, 0.5), band("PK", 1330, -2, 1.4), band("PK", 3200, -3, 2.2)] };

// A row of opra.json as the headphone the state keeps. The state holds a full copy,
// so a newer database never changes a sound the user already chose.
export function toPhone([id, brand, model, kind, rows]) {
  const profiles = rows.map(([pid, name, source, preamp, flat]) => ({ id: pid, name, source, preamp, builtin: true,
    bands: Array.from({ length: flat.length / 4 }, (_, i) => band(...flat.slice(i * 4, i * 4 + 4))) }));
  if (id === HD600) profiles.splice(1, 0, structuredClone(FLAT));
  return { id, brand, model, kind, profiles };
}

export const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));

// Same formulas as BiQuad.cpp in Equalizer APO. Returns [b0, b1, b2, a1, a2].
export function coefs({ type, fc, gain, q }, fs = FS) {
  const A = 10 ** (gain / 40), w = (2 * Math.PI * fc) / fs, c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q), beta = 2 * Math.sqrt(A) * alpha;
  let b0, b1, b2, a0, a1, a2;
  if (type === "PK") {
    [b0, b1, b2] = [1 + alpha * A, -2 * c, 1 - alpha * A];
    [a0, a1, a2] = [1 + alpha / A, -2 * c, 1 - alpha / A];
  } else if (type === "LP") {
    [b0, b1, b2] = [(1 - c) / 2, 1 - c, (1 - c) / 2];
    [a0, a1, a2] = [1 + alpha, -2 * c, 1 - alpha];
  } else {
    const s = type === "LSC" ? 1 : -1; // the high shelf mirrors the low shelf
    b0 = A * (A + 1 - s * (A - 1) * c + beta);
    b1 = s * 2 * A * (A - 1 - s * (A + 1) * c);
    b2 = A * (A + 1 - s * (A - 1) * c - beta);
    a0 = A + 1 + s * (A - 1) * c + beta;
    a1 = -s * 2 * (A - 1 + s * (A + 1) * c);
    a2 = A + 1 + s * (A - 1) * c - beta;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function power([b0, b1, b2, a1, a2], f) {
  const w = (2 * Math.PI * f) / FS, c = Math.cos(w), s = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const n = (b0 + b1 * c + b2 * c2) ** 2 + (b1 * s + b2 * s2) ** 2;
  const d = (1 + a1 * c + a2 * c2) ** 2 + (a1 * s + a2 * s2) ** 2;
  return n / d;
}
const dB = (p) => 10 * Math.log10(p);

export function response(bands, freqs) {
  const cs = bands.filter((b) => b.on).map((b) => coefs(b));
  return freqs.map((f) => cs.reduce((sum, c) => sum + dB(power(c, f)), 0));
}

export const GRID = Array.from({ length: 400 }, (_, i) => 20 * 1000 ** (i / 399));

export function peak(p) {
  const fs = GRID.concat(p.bands.map((b) => b.fc));
  return Math.max(0, ...response(p.bands, fs));
}

// ITU-R BS.1770 K-weighting at 48 kHz, over pink noise (equal power per octave).
const K = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1, -2, 1, -1.99004745483398, 0.99007225036621],
];
const WEIGHT = GRID.map((f) => power(K[0], f) * power(K[1], f));
const WEIGHT_SUM = WEIGHT.reduce((a, b) => a + b);
export function loudness(p) {
  const r = response(p.bands, GRID);
  return dB(r.reduce((s, g, i) => s + WEIGHT[i] * 10 ** (g / 10), 0) / WEIGHT_SUM);
}

// Safe headroom: the profile's own preamp, lowered further if its highest peak would still clip.
const ceiling = (p) => Math.min(p.preamp, -peak(p));

// One loudness that every profile in the group can reach without clipping.
export function matchedPreamp(p, group) {
  const target = Math.min(...group.map((g) => loudness(g) + ceiling(g)));
  return target - loudness(p);
}

export const allProfiles = (st) => [...st.custom.filter((c) => c.phone === st.phone.id), ...st.phone.profiles];
export const find = (st, id) => allProfiles(st).find((p) => p.id === id) ?? NONE;

// Dry/Wet: how much of the profile is used, from 0 to 1. A low pass has no gain to scale, so it is either there or not.
export function mix(p, wet = 1) {
  if (wet === 1) return p;
  const bands = p.bands.filter((b) => wet || b.type !== "LP").map((b) => ({ ...b, gain: Math.round(b.gain * wet * 100) / 100 }));
  return { ...p, preamp: p.preamp * wet, bands };
}

// `safe` is the highest gain that cannot clip. `trim` is how far the volume slider is from it:
// 0 stays on the safe point of every profile. Above 0 gives up the headroom, which only happens with `unlimited`.
export function output(st) {
  const full = find(st, st.a), p = st.power ? mix(full, st.wet) : NONE;
  // Dry/Wet only changes the tone: every mix is as loud as the whole profile, unless that would clip.
  const safe = Math.min(matchedPreamp(p, st.match ? [full, NONE] : [st.power ? full : NONE]), ceiling(p));
  return { profile: p, safe, preamp: clamp(safe + limited(st, st.trim ?? 0), [VOLUME_MIN, 0]) };
}
const limited = (st, trim) => (st.unlimited ? trim : Math.min(trim, 0));
// The Safe Headroom switch. Either way the sound starts at the safe point or below it.
export const setHeadroom = (st, on) => ({ ...st, unlimited: !on, trim: Math.min(st.trim ?? 0, 0) });
export const VOLUME_MIN = -40;
export const setVolume = (st, dB) => ({ ...st, trim: limited(st, clamp(dB, [VOLUME_MIN, 0]) - output(st).safe) });
// How far the sound can go over full scale, in dB (0 or less is safe).
export function overshoot(st) { const o = output({ ...st, power: true }); return o.preamp + peak(o.profile); }

const num = (v, digits) => String(Number(v.toFixed(digits)) || 0);
function write(comments, profile, preamp) {
  const lines = [...comments.map((c) => `# ${c}`), `Preamp: ${num(preamp, 2)} dB`];
  // Fc keeps one decimal at most: Equalizer APO reads three decimals as a thousands separator.
  for (const b of profile.bands)
    if (b.on && b.type === "LP") lines.push(`Filter: ON LPQ Fc ${num(b.fc, 1)} Hz Q ${num(b.q, 3)}`);
    else if (b.on) lines.push(`Filter: ON ${b.type} Fc ${num(b.fc, 1)} Hz Gain ${num(b.gain, 2)} dB Q ${num(b.q, 3)}`);
  return lines.join("\r\n") + "\r\n";
}
// The first line is how store.rs recognises its own file, so it keeps the app's first name.
export function render(st, plugin, tuning) {
  const { profile, preamp } = output(st), head = ["HD600-EQ", "Bu dosyayi Javelin EQ yazar, elle degistirme"];
  if (!st.mic) return write(head, profile, preamp).replace("Preamp", st.outDevice ? `Device: ${st.outDevice}\r\nPreamp` : "Preamp");
  // One device out of several: `Device` hides everything after it from the others, up to the next one, the Else as well.
  const only = (id, lines) => (id && lines.length ? [`Device: ${id}`, ...lines, "Device: all"] : lines);
  // Without this the headphone's EQ would also run on a microphone.
  const mic = ['If: stage == "capture"', ...only(st.micDevice, micLines(st.mic, plugin, st.guitar, tuning)), "Else:"].map((l) => l + "\r\n").join("");
  return write(head, { bands: [] }, 0).replace(/Preamp.*\r\n$/, "") + mic + only(st.outDevice, [write([], profile, preamp).slice(0, -2)]).map((l) => l + "\r\n").join("") + "EndIf:\r\n";
}
// One profile as text, for the clipboard. "Metinden al" reads it back.
export const text = (phone, p) => write([[phoneTitle(phone), p.name, p.source].filter(Boolean).join(" - ")], p, p.builtin ? ceiling(p) : p.preamp);

export const initialState = (phone) => usePhone({ version: 2, power: true, match: true, custom: [], picks: {} }, phone);

// Switches the headphone and brings back what was last chosen for it.
export function usePhone(st, phone) {
  const picks = { ...st.picks };
  if (st.phone) picks[st.phone.id] = { a: st.a, title: phoneTitle(st.phone) };
  const last = picks[phone.id], wanted = last?.[last.active ?? "a"]; // A/B comparison, now gone, kept two and which one played
  delete picks[phone.id];
  const found = [...phone.profiles, ...st.custom].find((p) => p.id === wanted) ?? phone.profiles[0];
  return { ...st, phone, picks, a: found.id };
}
// Takes the newer profile list from the database, but keeps the profiles in use exactly as they are.
export function refresh(st, row) {
  const phone = toPhone(row), used = st.phone.profiles.filter((p) => p.id === st.a);
  const kept = phone.profiles.map((p) => used.find((u) => u.id === p.id) ?? p);
  return { ...st, phone: { ...phone, profiles: [...kept, ...used.filter((u) => !kept.includes(u))] } };
}
// Settings saved while there was an A/B comparison keep the profile that was playing. "No EQ" is the switch, not a profile.
export function single({ b, active, compare, ...st }) {
  const id = find(st, active === "b" ? b : st.a).id, none = id === "none";
  return { ...st, a: none ? st.phone.profiles[0].id : id, power: st.power && !none };
}
export const phoneTitle = (p) => `${p.brand} ${p.model}`.trim();

// Version 1 knew only the HD 600.
export function migrate(old, hd600) {
  if (old.version !== 1) return old;
  const id = (x) => (x === "harman" ? hd600.profiles[0].id : x);
  return { ...old, version: 2, phone: hd600, picks: {}, a: id(old.a), b: id(old.b), custom: old.custom.map((c) => ({ ...c, phone: HD600 })) };
}

// "Focusrite USB Audio" -> "Focusrite USB Audio’da": the Turkish "on", following the last sound of the name.
export function on(name) {
  const last = name.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, "");
  const digit = { 0: "da", 1: "de", 2: "de", 3: "te", 4: "te", 5: "te", 6: "da", 7: "de", 8: "de", 9: "da" }[last.at(-1)];
  const vowel = [...last].reverse().find((c) => "aıoueiöü".includes(c)) ?? "e";
  return `${name}’${digit ?? ("fstkçşhp".includes(last.at(-1)) ? "t" : "d") + ("aıou".includes(vowel) ? "a" : "e")}`;
}

// Search: every word must occur; spaces and punctuation do not matter ("hd 600" finds "HD600").
const plain = (s) => s.normalize("NFKD").toLowerCase().replaceAll("ı", "i").replace(/[^\p{L}\p{N}]+/gu, "");
const index = new WeakMap();
export function search(db, query) {
  if (!index.has(db)) index.set(db, db.map((row) => ({ row, model: plain(row[2]), all: plain(row[1] + row[2]) })));
  const words = query.split(/\s+/).map(plain).filter(Boolean), q = words.join("");
  if (!q) return [];
  const score = (e) => (e.model === q || e.all === q ? 0 : e.model.startsWith(q) || e.all.startsWith(q) ? 1 : 2);
  return index.get(db).filter((e) => words.every((w) => e.all.includes(w)))
    .sort((x, y) => score(x) - score(y) || x.all.length - y.all.length).map((e) => e.row);
}
// Headphones listed once per model: "HD 650", "HD 650 (2020)" and "HD 650 (balanced)" are versions of one.
const model = (name) => name.replace(/\s*[([].*$/, "").trim() || name;
export const versionName = (name) => name.slice(model(name).length).trim().replace(/^\(([^()]*)\)$/, "$1");
export function versions(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row[1] + "\n" + model(row[2]);
    groups.has(key) ? groups.get(key).push(row) : groups.set(key, [row]);
  }
  return [...groups.values()].map((g) => g.length === 1 ? { name: g[0][2], rows: g }
    : { name: model(g[0][2]), rows: g.sort((x, y) => !!versionName(x[2]) - !!versionName(y[2])) });
}
// The brands most people know.
export const KNOWN = ["AKG", "Apple", "Audio-Technica", "Beats", "Beyerdynamic", "Bose", "HyperX", "JBL", "Logitech", "Marshall", "Razer", "Samsung", "Sennheiser", "Shure", "Sony", "SteelSeries"];
// The brands to list for a search: those named like it, else those of the headphones it found. Without one: all, the known ones first.
export function brands(db, query, found) {
  const all = [...new Set(db.map((row) => row[1]))].sort((x, y) => x.localeCompare(y, "en")), q = plain(query);
  if (!q) return [...all.filter((b) => KNOWN.includes(b)), ...all.filter((b) => !KNOWN.includes(b))];
  const starts = (b) => plain(b).startsWith(q), named = all.filter((b) => plain(b).includes(q)).sort((x, y) => starts(y) - starts(x)), has = new Set(found.map((row) => row[1]));
  return named.length ? named : all.filter((b) => has.has(b));
}

// The measured sound of the headphone, for the profile in use: the measurement the profile was made from
// if there is one, else the best known one. `at` gives dB at the wanted frequencies.
export function measured(data, phone, p) {
  const entry = data.phones[phone.id];
  if (!entry) return null;
  const [who, t, offset, raw] = entry[0][entry[1][p.id] ?? 0];
  const at = (v, add = 0) => (freqs) => freqs.map((f) => {
    const x = clamp((Math.log10(f / 20) / 3) * (v.length - 1), [0, v.length - 1]), i = Math.min(Math.floor(x), v.length - 2);
    return (v[i] + (v[i + 1] - v[i]) * (x - i) + add) / 10;
  });
  // Presets made for another target would look wrong next to this one.
  const harman = !p.builtin || p.id === "none" || / ölçümü/.test(p.name) || p.name.startsWith("Harman Target");
  return { who, raw: at(raw), target: harman ? at(data.targets[t], offset) : null };
}

// Reads AutoEq / Equalizer APO text. Reports lines it cannot represent instead of guessing.
export function parse(text) {
  const bands = [], skipped = [];
  let preamp = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/,/g, ".").replace(/\u2212/g, "-");
    let m = line.match(/^Preamp:\s*([-+\d.]+)\s*dB/i);
    if (m && Number.isFinite(+m[1])) { preamp = clamp(+m[1], LIMITS.preamp); continue; }
    m = line.match(/^Filter[^:]*:\s*(ON|OFF)\s+(\w+)/i);
    if (!m) {
      // Other commands that change the sound; leaving them out silently would give a different EQ.
      if (/^(GraphicEQ|Convolution|Include|Copy|Delay|LoudnessCorrection|VSTPlugin|Channel(?!:\s*all\s*$))\s*:/i.test(line)) skipped.push(raw.trim());
      continue;
    }
    const get = (re) => { const v = line.match(re); return v ? Number(v[1]) : NaN; };
    const type = { PK: "PK", PEQ: "PK", LSC: "LSC", HSC: "HSC", LP: "LP", LPQ: "LP" }[m[2].toUpperCase()];
    const b = { type, fc: get(/\sFc\s+([\d.]+)\s*Hz/i), gain: get(/\sGain\s+([-+\d.]+)\s*dB/i), q: get(/\sQ\s+([\d.]+)/i), on: m[1].toUpperCase() === "ON" };
    if (type === "LP") { b.gain = 0; if (Number.isNaN(b.q)) b.q = 0.707; }
    const inside = ["fc", "gain", "q"].every((k) => Number.isFinite(b[k]) && b[k] === clamp(b[k], LIMITS[k]));
    if (type && inside) bands.push(b);
    else if (m[1].toUpperCase() === "ON" && m[2].toLowerCase() !== "none") skipped.push(raw.trim());
  }
  if (preamp === null) preamp = clamp(-Math.ceil(peak({ bands }) * 10) / 10 || 0, LIMITS.preamp);
  return { bands, preamp, skipped };
}
