import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as eq from "../ui/eq.js";
import { FX, GROUPS, PEDALS, GUITARS, PRESETS, SHAPES, TUNINGS } from "../ui/mic.js";
import { EN, setLang, t, tError, profileName } from "../ui/lang.js";
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const missing = (list) => [...new Set(list)].filter((s) => !(s in EN));
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

test("every text in the page has an English version", () => {
  const html = read("ui/index.html").replace(/<!--[\s\S]*?-->/g, "").replace(/^[\s\S]*<body>/, "");
  const same = ["Javelin EQ", "· Javelin EQ", "A", "B", "Safe", "Türkçe", "English", "Galatasaray", "EQ"];
  const texts = [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter(Boolean);
  const labels = [...html.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith("Preamp"));
  assert.deepEqual(missing([...texts, ...labels]).filter((s) => !same.includes(s) && !/^\d+$/.test(s)), []);
});

test("every text in the code has an English version", () => {
  const js = read("ui/app.js").replace(/^\s*\/\/.*$/gm, "").replace(/ \/\/ .*$/gm, "");
  const used = [...js.matchAll(/\bt\("([^"]+)"/g)].map((m) => m[1]);
  const strings = [...js.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]).filter((s) => TURKISH.test(s));
  assert.deepEqual(missing([...used, ...strings, ...Object.values(eq.TYPES), ...Object.values(FX).flatMap((f) => [f.name, ...f.set.flatMap((s) => [s.name, ...(s.options ?? [])])]), ...[...GROUPS, ...PEDALS].map(([g]) => g), ...[...SHAPES, ...TUNINGS].map((s) => s.name), ...[...PRESETS, ...GUITARS].flatMap((p) => [p.name, p.note])]), []);
  assert.deepEqual([...js.matchAll(/`[^`]*`/g)].map((m) => m[0]).filter((s) => TURKISH.test(s.replace(/"[^"]*"/g, ""))), []);
  const rust = ["store", "autostart", "update", "mic"].map((f) => read(`src/${f}.rs`)).join("").replace(/^\s*\/\/.*$/gm, "");
  const errors = [...rust.matchAll(/"([^"\n]*)"/g)].map((m) => m[1].replace(/: (HTTP )?\{\w*\}$/, "")).filter((s) => TURKISH.test(s));
  assert.ok(errors.length > 5);
  assert.deepEqual(missing(errors), []);
});

test("no English text is left with Turkish letters, and values survive", () => {
  assert.deepEqual(Object.values(EN).filter((s) => TURKISH.test(s)), []);
  const names = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [tr, en] of Object.entries(EN)) assert.equal(names(en), names(tr), tr);
});

test("switching the language", () => {
  const p = { name: "crinacle ölçümü (2020)", builtin: true };
  setLang("en");
  assert.equal(t("Sürüm {x} hazır.", { x: 5 }), "Version 5 is ready.");
  assert.equal(tError("Ayar dosyası yazılamadı: Access is denied. (os error 5)"), "Could not write the settings file: Access is denied. (os error 5)");
  assert.equal(profileName(p), "crinacle measurement (2020)");
  assert.equal(profileName({ ...p, builtin: undefined }), p.name);
  const db = JSON.parse(read("ui/opra.json"));
  const names = db.flatMap((r) => eq.toPhone(r).profiles.flatMap((x) => [profileName(x), t(x.source ?? "")]));
  assert.deepEqual([...new Set(names.filter((n) => /ölçüm|Düz|forumu|kulaklık/.test(n)))], []);
  setLang("tr");
  assert.equal(profileName(p), p.name);
  assert.equal(t("EQ açık"), "EQ açık");
});

test("the window's scripts parse", () => {
  for (const f of ["app", "eq", "lang"]) {
    const run = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: readFileSync(new URL(`../ui/${f}.js`, import.meta.url)) });
    assert.equal(run.status, 0, `${f}.js: ${run.stderr}`);
  }
});
