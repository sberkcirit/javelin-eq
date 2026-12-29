// Turns OPRA's dataset into the compact file the app ships with.
//   node tools/build-opra.mjs            downloads the newest dataset
//   node tools/build-opra.mjs db.jsonl   uses a local copy
import { readFileSync, writeFileSync } from "node:fs";
const URL_ = "https://raw.githubusercontent.com/opra-project/OPRA/main/dist/database_v1.jsonl";
const text = process.argv[2] ? readFileSync(process.argv[2], "utf8") : await (await fetch(URL_)).text();
const rows = text.trim().split("\n").map((l) => JSON.parse(l));

const TYPE = { peak_dip: "PK", low_shelf: "LSC", high_shelf: "HSC", low_pass: "LP" };
const AUTHOR = { AutoEQ: "AutoEq", "Rtings/AutoEQ": "Rtings · AutoEq" };
const name = (d) => d.replace(/^Measured by (.+?)( \(.+\))?$/, "$1 ölçümü$2").replace(/^Target_(.+)/, "$1").replaceAll("_", " ")
  .replace(" • Consolidated", "").replace(/ • 5 Band EQ$/i, " · 5 bant").replace(/ • octave band EQ$/i, " · oktav bant").replaceAll(" • ", " · ");

// The first profile becomes the default: the maker's own full preset, then the best known measurers.
function rank({ author, details = "" }) {
  if (author === "oratory1990") return (/band|graphic/i.test(details) ? 2 : 0) + (/harman/i.test(details) ? 0 : 1);
  const i = ["oratory1990", "crinacle", "Rtings"].findIndex((n) => details.startsWith("Measured by " + n));
  return author === "AutoEQ" ? 10 + (i < 0 ? 5 : i) : 20;
}

// Versions cut down for phones and hardware equalizers. A PC has no such limit, so they go when the full one exists.
const LIMITED = /[\s•,-]*(\d+|octave)[ -]band.*$|[\s•,-]*graphic EQ.*$/i;
let limited = 0;
const skipped = [], profiles = new Map();
for (const { data: e, id } of rows.filter((r) => r.type === "eq")) {
  const bands = e.parameters.bands.map((b) => {
    if (b.type === "low_pass" && b.slope === 12) return ["LP", b.frequency, 0, 0.707];
    return [TYPE[b.type], b.frequency, b.gain_db, b.q];
  });
  if (bands.some((b) => !b[0] || b.slice(1).some((v) => !Number.isFinite(v)))) { skipped.push(id); continue; }
  if (!profiles.has(e.product_id)) profiles.set(e.product_id, []);
  profiles.get(e.product_id).push({ rank: rank(e), limited: LIMITED.test(e.details) || /_5band$/.test(id), goal: `${e.author}|${(e.details ?? "").replace(LIMITED, "")}`.toLowerCase(), row: [id, name(e.details ?? "EQ"), AUTHOR[e.author] ?? e.author, e.parameters.gain_db, bands.flat()] });
}
const brand = new Map(rows.filter((r) => r.type === "vendor").map((r) => [r.id, r.data.name]));
// OPRA lists some models twice, spelled with and without spaces ("HD600", "HD 600"): merge those.
const products = new Map();
for (const r of rows) {
  if (r.type !== "product" || !profiles.has(r.id)) continue;
  const key = r.data.vendor_id + "/" + r.data.name.toLowerCase().replace(/[\s_-]+/g, "");
  if (!products.has(key)) products.set(key, []);
  products.get(key).push(r);
}
let merged = 0;
const phones = [...products.values()].map((same) => {
  same.sort((a, b) => profiles.get(b.id).length - profiles.get(a.id).length);
  merged += same.length - 1;
  const every = same.flatMap((r) => profiles.get(r.id)), full = new Set(every.filter((p) => !p.limited).map((p) => p.goal));
  const seen = new Set(), list = every.filter((p) => !p.limited || !full.has(p.goal) || !++limited).filter(({ row }) => {
    const k = JSON.stringify(row.slice(1));
    return !seen.has(k) && seen.add(k);
  });
  const { id, data } = same[0];
  list.sort((a, b) => a.rank - b.rank || a.row[1].localeCompare(b.row[1]));
  // Same name and creator, different filters: tell them apart by band count, then by number.
  const rowsOut = list.map((p) => p.row), twins = (r) => rowsOut.filter((o) => o[1] === r[1] && o[2] === r[2]);
  for (const r of [...rowsOut]) { const t = twins(r); if (t.length > 1 && new Set(t.map((o) => o[4].length)).size === t.length) for (const o of t) o[1] += ` · ${o[4].length / 4} bant`; }
  for (const r of rowsOut) twins(r).slice(1).forEach((o, i) => (o[1] += ` · ${i + 2}`));
  return [id, brand.get(data.vendor_id), data.name, data.subtype, list.map((p) => p.row)];
}).sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
writeFileSync(new URL("../ui/opra.json", import.meta.url), JSON.stringify(phones));
console.log(`${phones.length} headphones, ${phones.reduce((n, p) => n + p[4].length, 0)} profiles, merged ${merged} duplicates, dropped ${limited} limited versions, skipped ${skipped.length}`, skipped);
