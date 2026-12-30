import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as eq from "../ui/eq.js";
import { FX, add, bands, choose, decay, duplicate, effect, initialMic, keep, live, lowCut, move, number, remove, rename, render, saveAs, stage, settings } from "../ui/mic.js";

test("the settings are written the way the plug-in reads them", () => {
  assert.equal(settings(initialMic(true)), "input 3\ngate -50\neq 80 0 0 0\ncomp -26 3 5");
  const all = { on: true, input: 2, fx: Object.keys(FX).map(effect) }, lines = settings(all).split("\n");
  assert.equal(lines[0], "input 2");
  const chain = readFileSync(new URL("../mic/src/chain.rs", import.meta.url), "utf8");
  for (const type of Object.keys(FX)) assert.ok(chain.includes(`"${type}"`), type);
  assert.ok(lines.every((l) => /^[a-z]+( -?\d+(\.\d+)?)+$/.test(l)), lines.join());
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
  assert.deepEqual([mic.profile, mic.fx.length, mic.profiles.length], [null, 3, 1]);
  assert.equal(new Set(saveAs(saveAs(mic, "a"), "b").profiles.map((p) => p.id)).size, 3);
});
test("pictures follow the plug-in", () => {
  const dsp = readFileSync(new URL("../mic/src/dsp.rs", import.meta.url), "utf8");
  for (const [shape, { fc, q }] of ["Low", "Peak", "High"].map((s, i) => [s, bands([0, 1, 1, 1])[i]]))
    assert.match(dsp, new RegExp(`Shape::${shape}\\(\\w+ as f64\\), ${fc}\\.0, ${q}, rate`));
  assert.ok(Math.abs(eq.response(bands([80, 0, 6, 0]), [1000])[0] - 6) < 0.05);
  assert.ok(Math.abs(lowCut(80, 80) + 3.01) < 0.01 && lowCut(0, 20) === 0);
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
