import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as eq from "../ui/eq.js";
import { LOGOS } from "../ui/brands.js";
const db = JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url), "utf8"));
const hd600 = eq.toPhone(db.find((r) => r[0] === eq.HD600));
const fresh = () => eq.initialState(hd600);
const near = (a, b, t = 0.02) => assert.ok(Math.abs(a - b) < t, `${a} != ${b}`);
const at = (b, f) => eq.response([{ on: true, ...b }], [f])[0];

test("bands reach their gain where they should", () => {
  near(at({ type: "PK", fc: 1000, gain: -4, q: 2 }, 1000), -4);
  near(at({ type: "LSC", fc: 200, gain: 6, q: 0.7 }, 1), 6);
  near(at({ type: "LSC", fc: 200, gain: 6, q: 0.7 }, 200), 3);
  near(at({ type: "HSC", fc: 5000, gain: -3, q: 0.7 }, 5000), -1.5);
  near(at({ type: "HSC", fc: 5000, gain: -3, q: 0.7 }, 23900), -3);
  near(at({ type: "LP", fc: 1000, gain: 0, q: 0.7071 }, 1000), -3.01);
  near(at({ type: "LP", fc: 1000, gain: 0, q: 0.7071 }, 20), 0);
});

test("HD 600 starts with oratory1990's preset and keeps Düz", () => {
  assert.equal(hd600.profiles[0].source, "oratory1990");
  assert.equal(hd600.profiles[0].preamp, -9.3);
  assert.equal(hd600.profiles[1].id, "flat");
  assert.match(eq.render(fresh()), /Preamp: -9\.3 dB\r\nFilter: ON PK Fc 20 Hz Gain 4 dB Q 1\.1\r\n/);
});

test("matched output is equally loud and never clips", () => {
  const st = fresh();
  const ls = [st, { ...st, power: false }].map((s) => {
    const o = eq.output(s);
    assert.ok(o.preamp + eq.peak(o.profile) <= 1e-9);
    return o.preamp + eq.loudness(o.profile);
  });
  near(ls[0], ls[1], 1e-9);
});

test("without matching, off is untouched audio", () => {
  const off = eq.render({ ...fresh(), match: false, power: false });
  assert.match(off, /Preamp: 0 dB/); assert.doesNotMatch(off, /Filter/);
});

test("every database profile renders, reads back unchanged and does not clip", () => {
  let n = 0;
  for (const row of db) {
    const phone = eq.toPhone(row);
    assert.ok(phone.brand && phone.model && phone.profiles.length, row[0]);
    assert.equal(new Set(phone.profiles.map((p) => p.id)).size, phone.profiles.length);
    assert.equal(new Set(phone.profiles.map((p) => p.name + "|" + p.source)).size, phone.profiles.length, row[0]);
    for (const p of phone.profiles) {
      n++;
      const st = { ...eq.initialState(phone), a: p.id, match: false };
      const o = eq.output(st);
      assert.ok(Number.isFinite(o.preamp) && o.preamp + eq.peak(p) <= 1e-9, p.id);
      const back = eq.parse(eq.render(st));
      assert.equal(back.skipped.length, 0, p.id);
      assert.equal(back.bands.length, p.bands.length, p.id);
      back.bands.forEach((b, i) => {
        const w = p.bands[i];
        assert.ok(b.type === w.type && Math.abs(b.fc - w.fc) <= 0.05 && Math.abs(b.gain - w.gain) <= 0.005 && Math.abs(b.q - w.q) <= 0.0005, p.id);
      });
    }
  }
  assert.ok(n > 11000);
});

test("search ignores spacing and puts the exact model first", () => {
  for (const [q, want] of [["hd600", "HD600"], ["sennheiser hd 600", "HD600"], ["HD 650", "HD650"], ["wh-1000xm4", "WH-1000XM4"]])
    assert.equal(eq.search(db, q)[0]?.[2].replace(/ /g, ""), want, q);
  assert.equal(eq.search(db, "").length, 0);
  assert.equal(eq.search(db, "yokboylebirsey").length, 0);
});

test("a headphone gets its last choice back, and own profiles stay with it", () => {
  const other = eq.toPhone(db.find((r) => r[0] !== eq.HD600));
  let st = { ...fresh(), a: "flat", custom: [{ id: "p1", name: "x", bands: [], preamp: 0, phone: eq.HD600 }] };
  st = eq.usePhone(st, other);
  assert.equal(st.a, other.profiles[0].id); assert.equal(eq.find(st, "p1"), eq.NONE);
  st = eq.usePhone(st, hd600);
  assert.equal(st.a, "flat"); assert.equal(eq.find(st, "p1").name, "x"); assert.deepEqual(Object.keys(st.picks), [other.id]);
});

test("version 1 settings keep their sound", () => {
  const st = eq.migrate({ version: 1, power: true, match: true, active: "a", a: "harman", b: "none", custom: [{ id: "p1" }] }, hd600);
  assert.equal(eq.find(st, st.a), hd600.profiles[0]); assert.equal(st.custom[0].phone, eq.HD600);
});

test("unsupported lines are reported", () => {
  assert.equal(eq.parse("Filter 1: ON HP Fc 100 Hz\nFilter 2: ON PK Fc 100 Hz Gain 40 dB Q 1").skipped.length, 2);
});

test("measurements belong to known headphones and the EQ brings them closer to the target", () => {
  const data = JSON.parse(readFileSync(new URL("../ui/measurements.json", import.meta.url), "utf8"));
  const freqs = Array.from({ length: 95 }, (_, i) => 45 * 220 ** (i / 94));
  const spread = (v) => { const m = v.reduce((a, b) => a + b) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length); };
  let better = 0, n = 0;
  const rows = new Map(db.map((r) => [r[0], r]));
  for (const id of Object.keys(data.phones)) {
    const phone = eq.toPhone(rows.get(id)), p = phone.profiles[0], m = eq.measured(data, phone, p);
    const raw = m.raw(freqs); assert.ok(raw.every(Number.isFinite), id);
    if (!m.target || (p.source !== "oratory1990" && !p.name.startsWith(m.who))) continue;
    const goal = m.target(freqs), gain = eq.response(p.bands, freqs); n++;
    if (spread(raw.map((v, i) => v + gain[i] - goal[i])) < spread(raw.map((v, i) => v - goal[i]))) better++;
  }
  assert.ok(n > 3000 && better / n > 0.97, `${better}/${n}`);
  assert.equal(eq.measured(data, hd600, hd600.profiles[0]).who, "oratory1990");
  assert.equal(eq.measured(data, hd600, hd600.profiles[1]).target, null);
});

test("settings from the time of the A/B comparison keep the profile that was playing", () => {
  const ab = { ...fresh(), compare: true, b: "flat", active: "b" }, one = eq.single(ab);
  assert.deepEqual([one.a, one.power, "b" in one, "active" in one, "compare" in one], ["flat", true, false, false, false]);
  const off = eq.single({ ...ab, b: "none" });
  assert.deepEqual([off.a, off.power], [hd600.profiles[0].id, false]);
  assert.equal(eq.output(off).profile, eq.NONE);
  assert.equal(eq.render(eq.single({ ...fresh(), b: "none", active: "a", compare: false })), eq.render(fresh()));
  const other = eq.toPhone(db.find((r) => r[0] !== eq.HD600));
  const picked = eq.usePhone({ ...eq.usePhone(fresh(), other), picks: { [eq.HD600]: { a: "none", b: "flat", active: "b" } } }, hd600);
  assert.equal(picked.a, "flat");
});

test("a newer database never changes the profile in use, and missing choices fall back", () => {
  const old = structuredClone(hd600); old.profiles.push({ ...eq.NONE, id: "gone", name: "Eski" }); old.profiles[0].preamp = -8;
  const row = db.find((r) => r[0] === eq.HD600);
  const st = eq.refresh({ ...fresh(), phone: old, a: old.profiles[0].id }, row);
  assert.equal(eq.find(st, st.a).preamp, -8); assert.equal(eq.find(st, "gone"), eq.NONE);
  assert.equal(eq.find(eq.refresh({ ...fresh(), phone: old, a: "gone" }, row), "gone").name, "Eski");
  const other = eq.toPhone(db.find((r) => r[0] !== eq.HD600));
  const back = eq.usePhone({ ...eq.usePhone(fresh(), other), picks: { [eq.HD600]: { a: "gone", b: "gone", active: "a" } } }, hd600);
  assert.deepEqual([back.a, back.power], [hd600.profiles[0].id, true]);
});

test("a copied profile reads back as the same sound", () => {
  const p = hd600.profiles[0], r = eq.parse(eq.text(hd600, p));
  assert.equal(r.skipped.length, 0);
  assert.equal(r.bands.length, p.bands.length);
  assert.ok(Math.max(...eq.response(r.bands, [30, 100, 1000, 5000, 12000]).map((v, i) => Math.abs(v - eq.response(p.bands, [30, 100, 1000, 5000, 12000])[i]))) < 0.02);
  assert.ok(eq.text(hd600, p).startsWith("# Sennheiser HD 600 - "));
});

test("the output name gets the right Turkish ending", () => {
  const want = { "Focusrite USB Audio": "da", "27GL850": "da", "HK GO + PLAY": "da", "Kulaklık": "ta", "CABLE Input": "ta", "Voicemeeter In 3": "te" };
  for (const [name, end] of Object.entries(want)) assert.equal(eq.on(name), `${name}’${end}`);
});

test("the volume slider and its safe point", () => {
  for (const match of [true, false]) {
    const st = { ...fresh(), match }, { safe } = eq.output(st);
    near(eq.output(st).preamp, safe, 1e-9);
    assert.ok(eq.overshoot(st) <= 1e-9);
    // With Safe Headroom on, nothing gets above the safe point.
    for (const v of [-40, -20, safe, -3, 0]) near(eq.output(eq.setVolume(st, v)).preamp, Math.min(v, safe), 1e-9);
    const free = eq.setHeadroom(st, false);
    near(eq.output(free).preamp, safe, 1e-9);
    for (const v of [-40, -20, safe, -3, 0]) near(eq.output(eq.setVolume(free, v)).preamp, v, 1e-9);
    assert.ok(eq.overshoot(eq.setVolume(free, 0)) > 8);
    near(eq.output(eq.setHeadroom(eq.setVolume(free, 0), true)).preamp, safe, 1e-9);
    near(eq.output(eq.setHeadroom(eq.setVolume(free, -20), true)).preamp, -20, 1e-9);
    // Left on the safe point, it stays safe on every other profile.
    const kept = eq.setVolume(st, safe);
    for (const p of st.phone.profiles) assert.ok(eq.overshoot({ ...kept, a: p.id }) <= 1e-9);
  }
  // A too high preamp in an own profile is caught.
  const own = { ...fresh(), match: false, custom: [{ id: "x", phone: eq.HD600, name: "x", preamp: 0, bands: [{ type: "PK", fc: 100, gain: 6, q: 1, on: true }] }], a: "x" };
  assert.ok(eq.overshoot(own) <= 1e-9);
});

test("text that would change the sound is never dropped silently", () => {
  const ok = "Filter 1: ON PK Fc 125 Hz Gain -2.7 dB Q 0.55";
  for (const line of ["GraphicEQ: 20 -1; 100 2", "Channel: L", "Include: other.txt", "Convolution: room.wav"])
    assert.deepEqual(eq.parse(`${line}\n${ok}`).skipped, [line]);
  for (const line of ["Channel: all", "Device: all", "# Channel: L", "Filter 2: OFF NO Fc 50 Hz", "Filter 2: OFF None"])
    assert.deepEqual(eq.parse(`${line}\n${ok}`).skipped, []);
  assert.equal(eq.parse(ok.replace("-2.7", "\u22122,7")).bands[0].gain, -2.7);
  assert.ok(Object.is(eq.parse(ok).preamp, 0));
});

test("dry/wet scales the profile and keeps it as loud", () => {
  const full = fresh(), at = (wet) => ({ ...full, wet });
  assert.equal(eq.render(at(1)), eq.render(full)); // settings saved before it existed
  assert.match(eq.render(at(0.5)), /Filter: ON PK Fc 20 Hz Gain 2 dB/); // 4 dB in the profile
  const loud = (st) => { const o = eq.output(st); return eq.loudness(o.profile) + o.preamp; };
  for (const match of [true, false]) for (const w of [0, 0.25, 0.5, 0.75]) near(loud({ ...at(w), match }), loud({ ...full, match }), 0.02);
  for (const match of [true, false]) for (let w = 0; w <= 1; w += 0.05) assert.ok(eq.overshoot({ ...at(w), match }) < 0.01);
  assert.ok(eq.response(eq.output(at(0)).profile.bands, eq.GRID).every((g) => Math.abs(g) < 1e-9));
  assert.equal(full.phone.profiles[0].bands[0].gain, 4); // the profile itself is untouched
  const lp = { preamp: 0, bands: [{ type: "LP", fc: 100, gain: 0, q: 0.7, on: true }] };
  assert.deepEqual([0, 0.5].map((w) => eq.mix(lp, w).bands.length), [0, 1]);
});

test("versions of a model share one row and none gets lost", () => {
  const row = (brand, name) => [brand + name, brand, name];
  const list = eq.versions([row("S", "HD 650 (2020)"), row("S", "HD 650"), row("S", "HD 600 (2020)"), row("K", "HD 650"), row("S", "(X)")]);
  assert.deepEqual(list.map((g) => [g.name, ...g.rows.map((r) => eq.versionName(r[2]))]), [["HD 650", "", "2020"], ["HD 600 (2020)", "2020"], ["HD 650", ""], ["(X)", ""]]);
  const db = JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url), "utf8")), all = eq.versions(db);
  assert.equal(new Set(all.flatMap((g) => g.rows.map((r) => r[0]))).size, db.length);
  assert.deepEqual(all.filter((g) => new Set(g.rows.map((r) => eq.versionName(r[2]))).size < g.rows.length).map((g) => g.name), ["NTH-100", "NTH-100M"]); // twice in the database
});

test("the brands follow the search", () => {
  const db = [["a", "Sony", "WH-1"], ["b", "Sennheiser", "HD 650"], ["c", "AKG", "K 650"], ["d", "Sony", "MDR"], ["e", "Daiso", "X"]];
  const list = (q) => eq.brands(db, q, eq.search(db, q));
  assert.deepEqual(list(""), ["AKG", "Sennheiser", "Sony", "Daiso"]);
  const all = new Set(JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url), "utf8")).map((r) => r[1]));
  assert.deepEqual(eq.KNOWN.filter((b) => !all.has(b) || !LOGOS[b]), []);
  assert.deepEqual(Object.keys(LOGOS).filter((b) => !eq.KNOWN.includes(b)), []);
  assert.deepEqual(list("so"), ["Sony", "Daiso"]);
  assert.deepEqual(list("650"), ["AKG", "Sennheiser"]);
  assert.deepEqual(list("zzz"), []);
});
