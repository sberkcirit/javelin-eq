import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as eq from "../ui/eq.js";
import { Steps } from "../ui/steps.js";
import { FX, GUITARS, arrange, noteOf, add, bands, choose, SPLIT, MOST, decay, duplicate, effect, initialMic, keep, live, cuts, LOW_CUT, SHAPES, GROUPS, ICONS, move, number, band, count, upgrade, remove, setLock, inUse, snapshot, goTo, rename, render, saveAs, PRESETS, usePreset, setInput, setSide, side, stage, settings } from "../ui/mic.js";

test("the settings are written the way the plug-in reads them", () => {
  assert.equal(settings(initialMic(true)), "input 3\ngate -50\neq 0\ncomp -26 3 5");
  const all = { on: true, input: 2, fx: Object.keys(FX).map(effect) }, lines = settings(all).split("\n");
  assert.equal(lines[0], "input 2");
  const chain = readFileSync(new URL("../mic/src/chain.rs", import.meta.url), "utf8");
  for (const type of lines.map((l) => l.split(" ")[0])) assert.ok(chain.includes(`"${type}"`), type);
  assert.ok(lines.every((l) => /^[a-z]+\d?( -?\d+(\.\d+)?)*$/.test(l)), lines.join());
});
test("effects that are off or unknown are left out, and broken numbers become safe ones", () => {
  const mic = { on: true, input: 9, fx: [{ type: "gate", on: false, v: [-50] }, { type: "x", on: true, v: [] }, { type: "comp", on: true, v: [NaN, 999] }] };
  assert.equal(settings(mic), "input 3\ncomp -26 12 5");
});
test("a new effect starts at its usual place, another of its kind after the chosen one", () => {
  let mic = ["reverb", "gate", "delay", "tune"].reduce((m, x) => add(m, x), { on: true, input: 1, fx: [] });
  assert.deepEqual(mic.fx.map((f) => f.type), ["gate", "tune", "delay", "reverb"]);
  mic = add(mic, "gate", mic.fx[2]);
  assert.deepEqual(mic.fx.map((f) => f.type), ["gate", "tune", "delay", "gate", "reverb"]);
  assert.deepEqual(mic.fx.map((f) => number(mic, f)), [1, 1, 1, 2, 1]);
  mic.fx[0].name = "Oda";
  assert.deepEqual([number(mic, mic.fx[3]), settings(mic).includes("Oda")], [1, false]);
  assert.equal(choose(saveAs(saveAs(mic, "a"), "b"), "m1").fx[0].name, "Oda");
  const twice = duplicate(mic, mic.fx[0]);
  assert.deepEqual([twice.fx[1], twice.fx[1] === mic.fx[0], twice.fx.length], [mic.fx[0], false, 6]);
  delete mic.fx[0].name;
  const second = mic.fx[3];
  mic = move(mic, second, 0);
  assert.equal(mic.fx[0], second);
  assert.deepEqual(add(mic, "eq").fx.map((f) => f.type), ["gate", "gate", "tune", "eq", "delay", "reverb"]);
  assert.equal(add(mic, "gate").fx.at(-1).type, "gate");
  assert.equal(settings(add(mic, "gate")).match(/gate/g).length, 3);
});
test("nothing runs on the microphone while it is switched off", () => {
  const mic = initialMic(true), dll = "C:\\x\\a.dll";
  assert.equal(render(mic, dll).length, 1);
  assert.equal(atob(render(mic, dll)[0].match(/ChunkData "(.*)"/)[1]), settings(mic));
  for (const m of [{ ...mic, on: false }, { ...mic, fx: [] }, { ...mic, fx: [{ ...effect("gate"), on: false }] }]) assert.deepEqual(render(m, dll), []);
  assert.deepEqual(render(mic, null), []);
});
test("profiles keep their own effects", () => {
  let mic = saveAs(initialMic(true), "Discord");
  mic = saveAs(add(mic, "robot"), "Discord"); // the change before saving belongs to the first one too
  assert.deepEqual(mic.profiles.map((p) => p.name), ["Discord", "Discord 2"]);
  mic.fx[0].v[0] = -33;
  mic = keep(mic);
  const [one, two] = mic.profiles;
  assert.equal(two.fx[0].v[0], -33);
  assert.equal(one.fx[0].v[0], -50);
  mic = choose(mic, one.id);
  assert.equal(mic.fx[0].v[0], -50);
  mic.fx.pop();
  assert.equal(choose(mic, two.id).fx.length, 4); // the effects in use are a copy
  assert.equal(mic.profiles[0].fx.length, 4);
  assert.equal(keep(mic).profiles[0].fx.length, 3);
  assert.equal(choose(mic, "none"), mic);
  assert.deepEqual(rename(mic, two.id, "Discord").profiles.map((p) => p.name), ["Discord", "Discord 2"]);
  assert.equal(rename(mic, two.id, "Oyun").profiles[1].name, "Oyun");
  mic = remove(mic, one.id);
  assert.deepEqual([mic.profile, mic.fx.length, mic.profiles.length], [two.id, 4, 1]);
  mic = remove(mic, two.id);
  assert.deepEqual([mic.profile, mic.fx.length, mic.profiles.length], [null, 4, 0]); // after the last one the effects stay
  assert.equal(new Set(saveAs(saveAs(mic, "a"), "b").profiles.map((p) => p.id)).size, 2);
});
test("each input can have effects of its own", () => {
  let mic = setInput(saveAs(initialMic(true), "Ses"), SPLIT);
  assert.equal(settings(mic), "input 1\ngate -50\neq 0\ncomp -26 3 5\ninput 2\ngate -50\neq 0\ncomp -26 3 5");
  assert.notEqual(mic.fx2[0], mic.fx[0]);
  mic = setSide(mic, true, add({ ...side(mic, true), fx: [] }, "robot").fx);
  assert.match(settings(mic), /comp -26 3 5\ninput 2\nrobot 110 1$/);
  assert.deepEqual([stage(mic, mic.fx[1]), stage(mic, mic.fx2[0]), stage({ ...mic, on: false }, mic.fx2[0])], [1, MOST, -1]);
  mic = saveAs(mic, "İki"); // both lists belong to the profile
  mic = setSide(mic, true, []);
  mic = choose(mic, "m1");
  assert.equal(mic.fx2[0].type, "robot");
  mic = choose(mic, "m2");
  assert.deepEqual(mic.fx2, []);
  mic.profiles.push({ id: "m9", name: "Eski", fx: [effect("warm")] }); // from before there were two
  assert.equal(settings(choose(mic, "m9")), "input 1\nwarm 0.3\ninput 2\nwarm 0.3");
  assert.equal(settings(setInput(mic, 1)), "input 1\ngate -50\neq 0\ncomp -26 3 5");
  assert.equal(setInput(setInput(mic, 1), SPLIT).fx2.length, 0); // the second list is not lost
  assert.equal(live({ ...mic, on: false }), "input 1\ninput 2");
  assert.equal(render({ ...mic, fx: [], fx2: [] }, "a.dll").length, 0);
  assert.equal(render({ ...mic, fx: [], fx2: [effect("gate")] }, "a.dll").length, 1);
  assert.equal(render({ ...mic, input: 3, fx: [], fx2: [effect("gate")] }, "a.dll").length, 0);
});
test("pictures follow the plug-in", () => {
  const dsp = readFileSync(new URL("../mic/src/dsp.rs", import.meta.url), "utf8");
  for (const [n, rust] of [["1", "Low"], ["2", "High"], ["_", "Peak"]]) assert.ok(dsp.includes(`${n} => Shape::${rust}(db)`));
  const drawn = [0, ...band(50, 3), ...band(1000, 6.1), ...band(12000, -40)];
  assert.deepEqual(bands(drawn).map((b) => [b.type, b.fc, b.gain]), [["LSC", 50, 3], ["PK", 1000, 6], ["HSC", 12000, -12]]);
  assert.ok(Math.abs(eq.response(bands([0, 0, 1000, 6, 3]), [1200])[0] - 2.716) < 0.01);
  const low = [0, 3, 100, 0, 0.707], high = [0, 4, 3000, 0, 0.707];
  assert.ok(Math.abs(cuts(low, 100) + 3.01) < 0.01 && cuts(low, 25) < -23 && Math.abs(cuts(low, 5000)) < 0.01);
  assert.ok(Math.abs(cuts(high, 3000) + 3.01) < 0.01 && cuts(high, 12000) < -23 && Math.abs(cuts(high, 100)) < 0.01);
  assert.ok(Math.abs(cuts([0, 4, 9000, 0, 2], 12000) + 3.216) < 0.02); // the same numbers as in mic/tests/effects.rs
  assert.deepEqual([bands(low), cuts(drawn, 20)], [[], 0]);
  assert.deepEqual([...SHAPES.map((x) => x.at)].sort(), [0, 1, 2, 3, 4]);
  assert.ok(decay(1) > decay(0) && decay(0.85) > 2 && decay(0.85) < 3.5);
  const mic = { on: true, input: 3, fx: ["gate", "eq", "comp"].map(effect) };
  mic.fx[0].on = false;
  assert.deepEqual([...mic.fx, effect("robot")].map((x) => stage(mic, x)), [-1, 0, 1, -1]);
  assert.equal(stage({ ...mic, on: false }, mic.fx[1]), -1);
});
test("hearing yourself follows the switch", () => {
  const mic = initialMic(true);
  assert.equal(live(mic), settings(mic));
  assert.equal(live({ ...mic, on: false }), "input 3");
});
test("the headphone's EQ and the microphone's effects stay apart", () => {
  const row = JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url))).find((r) => r[0] === eq.HD600);
  const st = eq.single(eq.initialState(eq.toPhone(row))), plain = eq.render(st), both = eq.render({ ...st, mic: initialMic(true) }, "a.dll");
  const [comments, bands] = [plain.match(/^(#.*\r\n)+/)[0], plain.replace(/^(#.*\r\n)+/, "")];
  const [head, mic, phone] = both.split(/If: stage == "capture"\r\n|Else:\r\n/);
  assert.equal(head, comments);
  assert.match(mic, /^VSTPlugin: Library "a.dll" ChunkData "[A-Za-z0-9+/=]+"\r\n$/);
  assert.equal(phone, bands + "EndIf:\r\n");
});
test("an EQ holds as many points as its name says", () => {
  for (const [type, most] of [["eq", 3], ["eq5", 5], ["eq8", 8]]) {
    const f = effect(type);
    assert.equal(count(f.v), 0);
    for (let i = 0; i < 9; i++) f.v.push(...band(200 * (i + 1), 2));
    const line = settings({ on: true, input: 3, fx: [f] }).split("\n")[1].split(" ");
    assert.deepEqual([line[0], line.length], ["eq", 2 + 4 * (most + 1)]);
  }
});
test("an EQ from before sounds the same", () => {
  const old = { type: "eq", on: true, v: [90, -1.5, -1.5, 2.5] }, five = { type: "eq5", on: true, v: [80, 100, 0, 0.71, 300, 2, 1, 1000, 0, 1, 3500, 0, 1, 9000, 3, 0.71] };
  const mic = upgrade({ on: true, input: 3, fx: [old, effect("gate"), five], profiles: [{ id: "m1", name: "a", fx: [old] }] });
  assert.equal(settings(mic), "input 3\neq 0 3 90 0 0.707 1 180 -1.5 0.707 0 1000 -1.5 0.6 2 5000 2.5 0.707\ngate -50\neq 0 3 80 0 0.707 0 300 2 1 2 9000 3 0.71");
  assert.equal(count(mic.profiles[0].fx[0].v), 4);
  assert.deepEqual(upgrade(mic), mic);
  const eight = { type: "eq8", on: true, v: [0, ...Array.from({ length: 6 }, () => [0, 500, 1, 1]).flat()] }; // as long as an old one, but new
  assert.deepEqual(upgrade({ on: true, input: 3, fx: [eight] }).fx[0], eight);
});
test("a ready-made voice is a new profile and leaves the others alone", () => {
  const tests = readFileSync(new URL("../mic/tests/effects.rs", import.meta.url), "utf8"), mine = saveAs(add(initialMic(true), "robot"), "Ses");
  for (const p of [...PRESETS, ...GUITARS]) {
    const mic = usePreset(mine, p, p.name);
    assert.deepEqual([mic.profiles.length, mic.profiles.at(-1).name, mic.profile], [2, p.name, "m2"]);
    assert.deepEqual(choose(mic, "m1").fx, mine.fx);
    const plain = settings(mic).split("\n").slice(1);
    assert.ok(tests.includes(JSON.stringify(plain.join("\n"))), p.name); // tried on a voice there, and nothing was out of range
    // With inputs apart only the one shown gets it.
    const own = settings(mine).split("\n").slice(1), apart = (second) => settings(usePreset(setInput(mine, SPLIT), p, p.name, second));
    assert.equal(apart(false), ["input 1", ...plain, "input 2", ...own].join("\n"));
    assert.equal(apart(true), ["input 1", ...own, "input 2", ...plain].join("\n"));
  }
});
test("every effect is offered once and has a picture", () => {
  assert.deepEqual(GROUPS.flatMap(([, types]) => types).sort(), Object.keys(FX).sort());
  assert.deepEqual(Object.keys(ICONS).sort(), Object.keys(FX).sort());
});
test("a locked profile stays as it is", () => {
  let mic = saveAs(saveAs(initialMic(true), "a"), "b");
  mic = setLock(mic, "m2", true);
  assert.equal(inUse(mic).lock, true);
  const kept = JSON.stringify(inUse(mic).fx);
  assert.equal(JSON.stringify(inUse(keep(add(mic, "robot"))).fx), kept);
  assert.equal(saveAs(mic, "c").profiles.at(-1).lock, undefined); // a copy can be changed
  assert.equal(inUse(setLock(mic, "m1", true)).lock, true);
  assert.ok(!("lock" in inUse(setLock(mic, "m2", false))));
});
test("undo and redo", () => {
  const steps = new Steps(); let mic = saveAs(initialMic(true), "a");
  const change = (next, gesture) => { mic = keep(next); steps.record(snapshot(mic), gesture); };
  const go = (by) => { const text = steps.step(by); if (text) mic = goTo(text, mic); return text; };
  change(mic, 0);
  const types = () => mic.fx.map((f) => f.type).join();
  const start = types();
  change(add(mic, "robot"), 1); const robot = types();
  for (const v of [-40, -35, -30]) change({ ...mic, fx: mic.fx.map((f, i) => (i ? f : { ...f, v: [v] })) }, 2); // one drag
  assert.equal(mic.fx[0].v[0], -30);
  mic.on = false;
  go(-1); assert.deepEqual([mic.fx[0].v[0], types(), mic.on], [-50, robot, false]); // the switch is left alone
  go(-1); assert.equal(types(), start);
  assert.equal(go(-1), null);
  go(1); go(1); assert.deepEqual([mic.fx[0].v[0], go(1)], [-30, null]);
  go(-1); change(add(mic, "delay"), 3); assert.equal(go(1), null); // a new change ends what could be redone
  change(remove(mic, "m1"), 4); go(-1); assert.deepEqual([mic.profile, mic.profiles.length], ["m1", 1]);
  mic = setLock(mic, "m1", true); const locked = types();
  while (go(-1));
  assert.deepEqual([types(), inUse(mic).lock], [locked, true]);
});
test("an empty profile is empty on both inputs", () => {
  const mic = usePreset(setInput(saveAs(initialMic(true), "a"), SPLIT), { fx: [] }, "b", true);
  assert.deepEqual([mic.fx, mic.fx2, mic.profiles.length], [[], [], 2]);
});
test("profiles can be put in another order, locked ones too", () => {
  let mic = setLock(saveAs(saveAs(saveAs(initialMic(true), "a"), "b"), "c"), "m1", true);
  const names = (m) => m.profiles.map((p) => p.name).join(""), before = snapshot(mic);
  mic = arrange(mic, "m1", 2);
  assert.deepEqual([names(mic), mic.profile, names(goTo(before, mic))], ["bca", "m3", "abc"]);
  assert.equal(mic.profiles[2].lock, true);
});
test("the tuner names the nearest note", () => {
  assert.deepEqual([82.41, 110, 146.83, 196, 246.94, 329.63].map((hz) => noteOf(hz).name).join(""), "EADGBE");
  assert.ok(Math.abs(noteOf(110 * 2 ** (20 / 1200)).cents - 20) < 0.01 && Math.abs(noteOf(108).cents + 31.77) < 0.1);
});
test("one device out of several", () => {
  const row = JSON.parse(readFileSync(new URL("../ui/opra.json", import.meta.url))).find((r) => r[0] === eq.HD600);
  const st = { ...eq.single(eq.initialState(eq.toPhone(row))), mic: initialMic(true) }, plain = eq.render(st, "a.dll");
  // What each device is left with, read as Equalizer APO does: `Device` hides every line after it, whatever it is.
  const seen = (config, id, capture) => {
    let on = true, skip = 0; const out = [];
    for (const l of config.trim().split("\r\n")) {
      if (l.startsWith("Device:")) on = l === "Device: all" || l === `Device: ${id}`;
      if (!on || l.startsWith("#") || l.startsWith("Device:")) continue;
      if (l.startsWith("If:")) skip = capture ? 0 : 1; else if (l === "Else:") skip = 1 - skip; else if (l === "EndIf:") skip = 0; else if (!skip) out.push(l);
    }
    return out;
  };
  const chosen = eq.render({ ...st, micDevice: "{m1}", outDevice: "{o1}" }, "a.dll");
  for (const capture of [true, false]) {
    const [own, other] = capture ? ["{m1}", "{m2}"] : ["{o1}", "{o2}"];
    assert.ok(seen(plain, own, capture).length);
    assert.deepEqual(seen(chosen, own, capture), seen(plain, own, capture));
    assert.deepEqual(seen(chosen, other, capture), []);
    assert.deepEqual(seen(eq.render({ ...st, [capture ? "outDevice" : "micDevice"]: "{x}" }, "a.dll"), other, capture), seen(plain, own, capture)); // the other choice does not matter
  }
  const { mic, ...phone } = st;
  assert.deepEqual([seen(eq.render({ ...phone, outDevice: "{o1}" }), "{o2}", false), seen(eq.render({ ...phone, outDevice: "{o1}" }), "{o1}", false)], [[], seen(eq.render(phone), "", false)]);
});
