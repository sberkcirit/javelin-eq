// Adds the measured sound of the headphones in ui/opra.json, from a checkout of AutoEq.
//   node tools/build-measurements.mjs <AutoEq folder>
// Needs measurements/*/data, and for each results/<measurer>/<rig> folder at least one CSV (it holds the target used).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
const root = process.argv[2];
const N = 121; // points from 20 Hz to 20 kHz, about 12 per octave
const files = (dir) => readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name.endsWith(".csv")).map((f) => relative(root, join(f.parentPath, f.name)).split(sep).join("/"));

// Averages the samples around each point, in dB.
function read(file, column) {
  const [head, ...lines] = readFileSync(join(root, file), "utf8").trim().split(/\r?\n/);
  const c = head.split(",").indexOf(column), rows = lines.map((l) => l.split(",")).map((l) => [Math.log10(+l[0] / 20) / 3 * (N - 1), +l[c]]).filter((r) => r.every(Number.isFinite));
  if (c < 0 || rows.length < 20) return null;
  const sum = Array(N).fill(0), n = Array(N).fill(0);
  for (const [x, v] of rows) { const i = Math.round(x); if (i >= 0 && i < N) { sum[i] += v; n[i]++; } }
  let j = 0;
  return sum.map((s, i) => {
    if (n[i]) return s / n[i];
    while (j < rows.length - 1 && rows[j][0] < i) j++;
    const [x1, v1] = rows[j], [x0, v0] = rows[Math.max(0, j - 1)];
    return x1 === x0 || x1 < i ? v1 : v0 + ((v1 - v0) * Math.max(0, i - x0)) / (x1 - x0);
  });
}
// AutoEq levels a target so its mean difference to the headphone from 100 Hz to 10 kHz is zero.
const from = Math.ceil(Math.log10(5) / 3 * (N - 1)), to = Math.floor(Math.log10(500) / 3 * (N - 1));
const level = (a, b) => { let s = 0; for (let i = from; i <= to; i++) s += a[i] - b[i]; return s / (to - from + 1); };

const targets = [], groups = new Map();
for (const f of files("results")) {
  const [, who, rig] = f.split("/"), key = (who + "/" + rig).toLowerCase();
  if (groups.has(key)) continue;
  const t = read(f, "target");
  if (!t) continue;
  const base = level(t, Array(N).fill(0)), shape = t.map((v) => v - base);
  let i = targets.findIndex((o) => o.every((v, k) => Math.abs(v - shape[k]) < 0.15));
  if (i < 0) i = targets.push(shape) - 1;
  groups.set(key, i);
}

const plain = (s) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, "");
const ORDER = ["oratory1990", "Rtings", "Super Review", "Kuulokenurkka", "Filk", "Innerfidelity"];
const rank = (m) => { const i = ORDER.indexOf(m.who); return (i < 0 ? ORDER.length : i) * 2 + (m.rig.startsWith("HMS") ? 1 : 0); };
const byName = new Map();
for (const f of files("measurements")) {
  const p = f.split("/"), form = p[3], rig = p.length > 5 ? p[4] : "", who = p[1] === "rtings" ? "Rtings" : p[1];
  const target = groups.get(`${who}/${rig ? rig + " " : ""}${form}`.toLowerCase()), key = plain(p.at(-1).slice(0, -4));
  if (target === undefined) { console.log("no target for", f); continue; }
  if (!byName.has(key)) byName.set(key, []);
  byName.get(key).push({ f, who, rig, target });
}

const phones = JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url), "utf8"));
const out = {}, stats = { phones: 0, curves: 0, exact: 0, other: 0, unread: 0 };
for (const [id, brand, model, , profiles] of phones) {
  const name = plain(brand + model), short = plain(model); // some models repeat the brand
  const named = (extra = "") => byName.get(name + extra) ?? (short.startsWith(plain(brand)) ? byName.get(short + extra) : undefined) ?? [];
  const used = [...named()].sort((a, b) => rank(a) - rank(b)), link = {};
  for (const [pid, title, source] of profiles) {
    const m = title.match(/^(.+?) ölçümü(?: \((.+?)\))?/), who = m ? m[1] : source.startsWith("Rtings") ? "Rtings" : source;
    const pick = (list) => list.filter((x) => x.who.toLowerCase() === who.toLowerCase()).sort((a, b) => rank(a) - rank(b))[0];
    const hit = (m?.[2] && pick(named(plain(m[2])))) || pick(named());
    if (!hit) { if (who !== "crinacle") stats.other++; continue; }
    if (!used.includes(hit)) used.push(hit);
    link[pid] = hit; stats.exact++;
  }
  const curves = [];
  for (const m of used) {
    const raw = read(m.f, "raw");
    if (!raw) { stats.unread++; continue; }
    m.index = curves.push([m.who, m.target, Math.round(level(raw, targets[m.target]) * 10), raw.map((v) => Math.round(v * 10))]) - 1;
  }
  if (!curves.length) continue;
  const links = Object.fromEntries(Object.entries(link).filter(([, m]) => m.index > 0).map(([k, m]) => [k, m.index]));
  out[id] = [curves, links]; stats.phones++; stats.curves += curves.length;
  for (const m of used) delete m.index;
}
writeFileSync(new URL("../ui/measurements.json", import.meta.url), JSON.stringify({ targets: targets.map((t) => t.map((v) => Math.round(v * 10))), phones: out }));
console.log(stats, "of", phones.length, "headphones;", targets.length, "targets", Object.fromEntries(groups));
