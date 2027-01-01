import * as eq from "./eq.js";
import * as mic from "./mic.js";
import { Steps, restored, unlocked } from "./steps.js";
import { LOGOS } from "./brands.js";
import { lang, setLang, t, tError, profileName } from "./lang.js";

// In a plain browser (no Tauri) the app runs against localStorage, for UI work only.
const invoke = window.__TAURI__?.core.invoke ?? (async (cmd, args) => {
  if (cmd === "apply") return void localStorage.setItem("demo", JSON.stringify(args));
  const outputs = [{ id: "{o1}", name: "Focusrite USB Audio", detail: "Speakers" }];
  if (cmd === "mics") return [{ id: "{m1}", name: "Analogue 1 + 2", detail: "Focusrite USB Audio" }];
  if (cmd === "mic_plugin") return "demo.dll";
  if (cmd === "mic_levels") { const x = (0.02 + Math.max(0, Math.sin(Date.now() / 300)) * 0.4) * Math.random(); return { ends: [[x, x * 0.8], [x * 0.9, x * 0.6]], stages: Array(32).fill([x, x * 0.7]), late: [1.5, 1.5], notes: [82.9, 82.9] }; }
  if (cmd === "outputs") return outputs;
  if (cmd !== "load") return !!args?.on;
  const d = JSON.parse(localStorage.getItem("demo") ?? "null");
  return { config: d?.config ?? "", state: d?.state ?? null, outputs };
});

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.includes("-") ? n.setAttribute(k, v) : (n[k] = v);
  n.append(...kids);
  return n;
}
function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}
const fmt = (v, d = 1) => v.toLocaleString(lang === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: d });
const signed = (v) => (v > 0.05 ? "+" : "") + fmt(Math.abs(v) < 0.05 ? 0 : v) + " dB";
const hz = (f) => (f >= 1000 ? fmt(f / 1000, 2) + " kHz" : fmt(f, 0) + " Hz");

let st = null;
let outputs = [], ready = false, selected = -1, timer = 0, writing = false, dirty = false;
const current = () => eq.find(st, st.a);

// --- saving ---------------------------------------------------------------
function changed() {
  if ($("notice").dataset.kind === "undo") notice(); // undoing later would drop newer edits
  draw(); save();
}
// For edits made in the table: a full redraw would steal keyboard focus.
function edited() {
  if ($("notice").dataset.kind === "undo") notice();
  drawGraph(); drawVolume(); save();
}
function save() {
  if (!ready) return;
  if (st.mic) st.mic = mic.keep(st.mic);
  if (st.guitar) st.guitar = mic.keep(st.guitar);
  record();
  if (listening || (st.mic && plugin)) invoke("mic_update", heard()).catch(() => {});
  quiet = performance.now() + 500; clip(false);
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flush, 80);
}
async function flush() {
  if (writing || !dirty) return; // the running write picks up newer changes when it ends
  writing = true; dirty = false;
  try {
    await invoke("apply", { config: eq.render(st, plugin, tuning), state: st });
    if (!["undo", "lock"].includes($("notice").dataset.kind)) notice();
  } catch (e) {
    notice(String(e), "Tekrar dene", save, "error");
    writing = false; dirty = true; // still to be written, also when another message takes the place of this one
    return;
  }
  writing = false;
  if (dirty) flush();
}
// `text` is a Turkish text, or a function when it has values in it.
let shown = [];
let noticeTimer = 0;
function notice(text, action, run, kind = "") {
  clearTimeout(noticeTimer);
  shown = [text, action, run, kind];
  const n = $("notice"), [span, btn] = n.children;
  n.hidden = !text; n.className = kind; n.dataset.kind = kind;
  span.textContent = typeof text === "function" ? text() : tError(text ?? "");
  btn.hidden = !action; btn.textContent = t(action ?? "");
  btn.onclick = () => { notice(); run(); };
  // The offer to undo goes away by itself, but not while someone is about to use it.
  const leave = () => { if (n.matches(":hover, :focus-within")) noticeTimer = setTimeout(leave, 1000); else notice(); };
  if (text && (kind === "undo" || kind === "lock")) noticeTimer = setTimeout(leave, 8000);
}

// --- undo -----------------------------------------------------------------
// The pages have steps of their own. A drag is one step, and so is a key held down or a turn of the wheel.
const steps = { phone: new Steps(), mic: new Steps(), guitar: new Steps() };
let gesture = 0, wheeled = 0;
const begin = () => { gesture++; };
addEventListener("pointerdown", begin, true);
addEventListener("keydown", (e) => { if (!e.repeat) begin(); }, true);
addEventListener("click", (e) => { if (!e.detail) begin(); }, true); // pressed without a pointer
addEventListener("wheel", (e) => { if (e.timeStamp - wheeled > 500) begin(); wheeled = e.timeStamp; }, { capture: true, passive: true });
const phoneState = () => JSON.stringify({ phone: st.phone, a: st.a, custom: unlocked(st.custom) });
function record() {
  steps.phone.record(phoneState(), gesture);
  for (const k of ["mic", "guitar"]) if (st[k]) steps[k].record(mic.snapshot(st[k]), gesture);
}
function step(by) {
  const own = steps[page], state = () => (page === "phone" ? phoneState() : mic.snapshot(voice())), before = state();
  let text;
  do { // past what is locked now
    if ((text = own.step(by)) === null) break;
    if (page !== "phone") {
      const at = voice().fx.indexOf(chosen), point = lastPoint.f === chosen ? lastPoint.k : 1;
      st[page] = mic.goTo(text, voice());
      const same = voice().fx[at];
      if (same && same.type === chosen?.type) { chosen = same; lastPoint = { f: same, k: point }; }
    } else {
      const then = JSON.parse(text);
      Object.assign(st, { ...then, custom: restored(then.custom, st.custom) });
      if (!eq.allProfiles(st).some((p) => p.id === st.a)) st.a = st.phone.profiles[0]?.id;
      selected = -1;
    }
  } while (state() === before);
  own.now = state();
  if (state() === before) return;
  dropUndo(); history = [];
  if (page !== "phone") drawMic(); else draw();
  save();
}
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !ready || naming !== null) return;
  const key = e.key.toLowerCase(), by = key === "z" ? (e.shiftKey ? 1 : -1) : key === "y" ? 1 : 0;
  // A text being written has its own undo.
  if (!by || document.querySelector("dialog[open]") || e.target.closest?.("textarea, input:not([type=range], [type=checkbox])")) return;
  e.preventDefault(); step(by);
});

// --- actions --------------------------------------------------------------
function use(id) { st.a = id; st.power = true; selected = -1; changed(); }
function addProfile(name, bands, preamp) {
  const id = "p" + Date.now().toString(36);
  st.custom.push({ id, phone: st.phone.id, name, bands: structuredClone(bands), preamp });
  use(id);
}
function freeName(base) {
  const names = new Set(eq.allProfiles(st).map(profileName));
  let name = base;
  for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
  return name;
}
function remove(p) {
  const { a, power } = st, at = st.custom.indexOf(p);
  st.custom = st.custom.filter((c) => c.id !== p.id);
  editing = false;
  if (a === p.id) st.a = st.phone.profiles[0].id;
  selected = -1;
  changed();
  notice(() => t("“{x}” silindi.", { x: p.name }), "Geri al", () => {
    // Only the profile comes back: the volume or language may have changed since.
    st.custom.splice(at, 0, p);
    if (p.phone === st.phone.id) Object.assign(st, { a, power });
    changed();
  }, "undo");
}

// --- choosing a headphone ---------------------------------------------------
let database;
const loadDatabase = () => (database ??= fetch("opra.json").then((r) => r.json()).catch((e) => { database = null; throw e; }));
let brand, kind = ""; // brand: null is none, undefined is that of the headphone in use
function setKind(name) {
  kind = name;
  for (const b of document.querySelectorAll("#kinds button")) b.setAttribute("aria-pressed", b.dataset.kind === kind);
}
async function openPicker() {
  brand = undefined; setKind("");
  $("brands").replaceChildren(); // drawn anew, so that it starts at the brand
  $("phoneSearch").value = "";
  document.querySelector("main").inert = true;
  await loadDatabase().catch(() => {}); // the list is there before the page fades in
  if (!$("phoneDialog").open) $("phoneDialog").show();
  $("phoneSearch").focus();
  await drawPhones();
}
async function drawPhones() {
  const list = $("phones"), note = (text) => el("li", { className: "none", role: "status", textContent: text });
  let db;
  try { db = await loadDatabase(); } catch { list.replaceChildren(note(t("Kulaklık listesi açılamadı."))); return; }
  const q = $("phoneSearch").value.trim(), fits = (r) => !kind || r[3] === kind;
  if (brand === undefined) brand = db.find((r) => r[0] === st.phone.id)?.[1] ?? null;
  const hits = q ? eq.search(db, q) : db;
  drawBrands(eq.brands(db, q, hits), !q);
  // Without a brand, a search or a type: the headphones used before.
  const found = brand || q || kind ? eq.versions(hits.filter((r) => fits(r) && (!brand || r[1] === brand)))
    : [st.phone.id, ...Object.keys(st.picks).reverse()].map((id) => db.find((r) => r[0] === id)).filter(Boolean).map((r) => ({ name: r[2], rows: [r] }));
  const shown = brand ? found : found.slice(0, 60);
  list.replaceChildren(...shown.length ? shown.map(phoneRow) : [note(t("Sonuç yok"))]);
  if (shown.length < found.length) list.append(note(t("İlk {n} kulaklık görünüyor. Aradığın yoksa adını yaz.", { n: shown.length })));
  list.parentElement.scrollTop = 0;
  if (!q) list.querySelector("[aria-current=true]")?.scrollIntoView({ block: "center" });
}
function logo(name) {
  const [width, height, viewBox, d] = LOGOS[name] ?? [];
  const icon = el("i");
  if (d) icon.append(svg("svg", { width, height, viewBox, "aria-hidden": "true" }));
  icon.firstChild?.append(svg("path", { d }));
  return icon;
}
function drawBrands(names, grouped) {
  const list = $("brands"), buttonOf = (name) => list.querySelectorAll("button")[names.indexOf(name)], view = grouped + names.join("\n");
  if (list.view !== view || !list.children.length) {
    list.view = view;
    const logos = !grouped && names.some((name) => LOGOS[name]); // in a search every row keeps the place of a logo
    list.replaceChildren(...names.map((name) => el("li", {}, el("button", { onclick: () => { brand = brand === name ? null : name; drawPhones(); } }, ...logos || (grouped && LOGOS[name]) ? [logo(name)] : [], name))));
    if (grouped) {
      list.querySelectorAll("button")[names.findIndex((b) => !eq.KNOWN.includes(b))]?.parentElement.classList.add("others");
    }
    list.scrollTop = 0;
    // Starts at the chosen brand. For a well-known one it only goes as far as needed, so the others stay in view.
    const own = buttonOf(brand)?.getBoundingClientRect(), box = list.getBoundingClientRect();
    if (own && own.bottom > box.bottom) list.scrollTop = eq.KNOWN.includes(brand) ? own.bottom - box.bottom + 12 : own.top - box.top;
  }
  // One stop for the Tab key, the arrows do the rest.
  const buttons = [...list.querySelectorAll("button")], at = Math.max(names.indexOf(brand), 0);
  buttons.forEach((b, i) => { b.setAttribute("aria-current", names[i] === brand); b.tabIndex = i === at ? 0 : -1; });
}
// One row per model. A model with several versions opens them under it, any other is picked at once.
function phoneRow({ name, rows }) {
  const own = rows.find((r) => r[0] === st.phone.id), r = own ?? rows[0], many = rows.length > 1;
  const item = (r, text, part, onclick) => el("li", {
    pick: () => choose(r),
    select: () => { if (r[0] !== st.phone.id) choose(r); },
    copy: () => { const s = r[0] === st.phone.id ? st : eq.usePhone(st, eq.toPhone(r)); return asText(s.phone, eq.find(s, s.a)); },
  }, el("button", { className: "pick" + part, onclick, "aria-current": r === own }, el("span", { textContent: text })));
  if (!many) return withBrand(item(r, name, "", () => choose(r)), r);
  const li = item(r, name, " many", () => {
    if (button.getAttribute("aria-expanded") === "true") { while (li.nextElementSibling?.classList.contains("variant")) li.nextElementSibling.remove(); }
    else li.after(...rows.map((v, i) => {
      const twins = rows.slice(0, i).filter((o) => o[2] === v[2]).length; // the database has a few twice
      const one = item(v, (eq.versionName(v[2]) || t("Standart")) + (twins ? ` ${twins + 1}` : ""), "", () => choose(v));
      one.className = "variant";
      return one;
    }));
    button.setAttribute("aria-expanded", button.getAttribute("aria-expanded") !== "true");
  }), button = li.firstChild;
  button.setAttribute("aria-expanded", false);
  return withBrand(li, r);
}
// The brand is only named where the list mixes brands.
function withBrand(li, r) {
  if (!brand) li.firstChild.firstChild.after(el("small", { textContent: r[1] }));
  return li;
}
// Picks a headphone, with the profile last used on it or the recommended one.
function choose(row) {
  $("phoneDialog").close();
  if (row[0] === st.phone.id) return;
  st = eq.usePhone(st, eq.toPhone(row));
  st.power = true; selected = -1; editing = false;
  changed();
  showUsed();
}

// --- the profiles of the headphone, under the graph -------------------------
function drawProfiles() {
  const list = $("profiles"), top = list.scrollTop, focused = list.contains(document.activeElement);
  const best = st.phone.profiles[0]?.id, used = st.a;
  list.replaceChildren(...eq.allProfiles(st).map((p) => {
    const b = el("button", { role: "radio", "aria-checked": p.id === used, onclick: () => use(p.id) }, el("i"), el("span", { textContent: profileName(p) }));
    if (p.id === best) b.append(el("small", { className: "best", textContent: t("Önerilen") }));
    b.append(el("small", { textContent: t(p.source ?? "Senin profilin") }));
    if (p.lock) b.append(icon(LOCK));
    const li = el("li", { profile: p, copy: () => asText(st.phone, p), select: () => { if (p.id !== st.a) use(p.id); } }, b);
    if (!p.builtin) sortable(li, b, { list, rows: () => [...list.children].filter((r) => r.profile && !r.profile.builtin), place: (at) => {
      // Those of other headphones stay where they are between them.
      const own = mic.place(st.custom.filter((c) => c.phone === st.phone.id), st.custom.find((c) => c.id === p.id), at);
      st.custom = st.custom.map((c) => (c.phone === st.phone.id ? own.shift() : c));
      changed(); focusAt(list.querySelectorAll("button"), at);
    } });
    return li;
  }));
  const create = el("button", { id: "create", popoverTargetElement: $("createMenu") }, el("i"), el("span", { textContent: t("Oluştur") }));
  list.append(el("li", {}, create));
  list.scrollTop = top;
  if (focused) list.querySelector("[aria-checked=true]")?.focus();
}
const asText = (phone, p) => eq.text(phone, { ...p, name: profileName(p), source: p.source && t(p.source) });
const showUsed = () => $("profiles").querySelector("[aria-checked=true]")?.scrollIntoView({ block: "nearest" });
$("createMenu").onbeforetoggle = (e) => {
  if (e.newState !== "open") return;
  $("createMenu").style.left = "24px"; // above its row, which is the last one
  $("createMenu").style.bottom = innerHeight - $("create").getBoundingClientRect().top + 4 + "px";
};
$("createEmpty").onclick = () => { $("createMenu").hidePopover(); editing = true; addProfile(freeName(t("Profilim")), [], 0); };
$("createText").onclick = () => { $("createMenu").hidePopover(); openImport(); };

// --- volume -------------------------------------------------------------------
function drawVolume() {
  const o = eq.output(st), slider = $("volume"), over = eq.overshoot(st);
  slider.value = o.preamp;
  slider.setAttribute("aria-valuetext", signed(o.preamp));
  slider.parentElement.style.setProperty("--safe", o.safe / eq.VOLUME_MIN);
  $("gain").textContent = fmt(Math.abs(o.preamp) < 0.05 ? 0 : o.preamp);
  slider.closest("aside").classList.toggle("over", over > 0.1);
  $("headroom").setAttribute("aria-checked", !st.unlimited);
  $("headroomText").textContent = t(st.unlimited ? "Kapalı" : "Açık");
  const wet = Math.round((st.wet ?? 1) * 100);
  $("wetText").textContent = lang === "en" ? wet + "%" : "%" + wet;
  $("wet").value = wet; $("wet").style.setProperty("--v", wet / 100);
}
function volume(dB) { st = eq.setVolume(st, dB); drawVolume(); save(); }
// Dragging always snaps to the safe point; the wheel does the fine steps around it.
const SNAP = 10, THUMB = 18; // px
let grab = null;
$("volume").onmousedown = (e) => { if (!e.button) e.preventDefault(); }; // the browser's own dragging
$("volume").onpointerdown = (e) => {
  if (e.button) return;
  const slider = $("volume"), box = slider.getBoundingClientRect(), px = (box.height - THUMB) / -eq.VOLUME_MIN; // in a dB
  const zero = box.top + THUMB / 2, off = e.clientY - (zero - eq.output(st).preamp * px); // from the middle of the thumb
  const onThumb = Math.abs(off) <= THUMB / 2;
  grab = { px, zero: zero + (onThumb ? off : 0) };
  slider.setPointerCapture(e.pointerId);
  if (!onThumb) slider.onpointermove(e);
};
$("volume").onpointermove = (e) => {
  if (!grab) return;
  const dB = (grab.zero - e.clientY) / grab.px, { safe } = eq.output(st);
  volume(Math.abs(dB - safe) * grab.px <= SNAP ? safe : Math.round(dB * 10) / 10);
};
$("volume").onpointerup = $("volume").onpointercancel = $("volume").onlostpointercapture = () => { grab = null; };
$("volume").oninput = () => volume($("volume").valueAsNumber); // keyboard
$("volume").closest("aside").addEventListener("wheel", (e) => {
  e.preventDefault();
  if (!e.deltaY) return;
  const { preamp, safe } = eq.output(st), dB = Math.round((preamp - Math.sign(e.deltaY) * 0.1) * 10) / 10;
  volume(Math.abs(dB - safe) < 0.05 ? safe : dB); // the safe point itself has more digits
}, { passive: false });
$("volume").ondblclick = () => volume(eq.output(st).safe);
$("headroom").onclick = (e) => {
  st = eq.setHeadroom(st, st.unlimited); drawVolume(); save();
  if (e.detail) $("headroom").blur(); // the space key stays with the EQ switch
};

// --- dry/wet ------------------------------------------------------------------
function setWet(percent) { st.wet = eq.clamp(percent, [0, 100]) / 100; edited(); }
$("wet").oninput = () => setWet($("wet").valueAsNumber);
$("wet").ondblclick = () => setWet(100);
$("wetBox").addEventListener("wheel", (e) => {
  e.preventDefault();
  if (e.deltaY) setWet($("wet").valueAsNumber - Math.sign(e.deltaY));
}, { passive: false });

// --- the microphone and the guitar ---------------------------------------------
// Two pages that work the same way: each has its own effects and profiles, on its own input.
let page = "phone", mics = [], plugin = null, tuning = false;
const playing = () => page === "guitar", voice = () => st[playing() ? "guitar" : "mic"];
// Of the devices Equalizer APO is on, the one that was chosen; all of them while none is.
const running = (list, id) => (id ? list.filter((d) => d.id === id) : list), ids = (list) => list.map((d) => d.id).join();
const deviceNames = (list) => list.map((d) => d.name).join(", ");
// A press outside closes the menu before the click comes, which must not open it again.
let pressedOpen = false;
for (const id of ["micName", "changeOutput"]) $(id).addEventListener("pointerdown", () => { pressedOpen = $("deviceMenu").matches(":popover-open"); });
// Under `button`: which of them to run on. New ones are added in Equalizer APO's own window.
function openDevices(button, list, chosen, choose) {
  const box = $("deviceMenu");
  if (box.matches(":popover-open") || pressedOpen) { pressedOpen = false; return box.hidePopover(); }
  const item = (name, detail, current, onclick) => el("button", { "aria-current": current, onclick: () => { box.hidePopover(); if (!current) onclick(); } }, el("b", { textContent: name }), ...detail ? [el("small", { textContent: detail })] : []);
  const now = running(list, chosen);
  box.replaceChildren(...list.map((d) => item(d.name, d.detail, now.length === 1 && now[0] === d, () => choose(d.id))),
    ...list.length > 1 ? [item(t("Hepsi"), "", now.length > 1, () => choose(null))] : [], ...list.length ? [el("hr")] : [],
    el("button", { className: "add", onclick: () => { box.hidePopover(); chooseOutputs(); } }, el("i"), t("Cihaz ekle")));
  box.showPopover({ source: button });
  const at = button.getBoundingClientRect(), under = at.bottom + 6;
  box.style.left = Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8)) + "px";
  box.style.top = (under + box.offsetHeight > innerHeight - 8 ? Math.max(8, at.top - 6 - box.offsetHeight) : under) + "px";
}
async function refreshMics() {
  const before = ids(mics);
  try { mics = await invoke("mics"); } catch { return; }
  if (!st || (!st.mic && !mics.length)) return;
  try { plugin ??= await invoke("mic_plugin"); } catch (e) { if (page !== "phone") notice(String(e), "Tekrar dene", refreshMics, "error"); }
  const found = before !== ids(mics) && mics.length > 0;
  if (!st.mic) { st.mic = mic.initialMic(false); save(); } // also keeps the headphone's EQ off the microphone
  else if (found && page !== "phone") save();
  if (mics.length && $("notice").dataset.kind === "mic") notice();
  if (page !== "phone") { askForMic(); if (before !== ids(mics)) drawMic(); }
}
function askForMic() {
  if (!mics.length && $("notice").hidden) notice("Efektler henüz bir mikrofona takılı değil. Açılan pencerede mikrofonunu işaretle.", "Mikrofon seç", chooseOutputs, "mic");
}
async function showPage(name) {
  if (page === name) return;
  if (tuning) tune(false);
  page = name; chosen = null; history = []; micShown = [-200, -200]; late = null;
  const on = page !== "phone";
  $("micBody").hidden = $("micName").hidden = !on;
  document.querySelector(".body").hidden = $("phone").hidden = on;
  for (const b of document.querySelectorAll("[data-page]")) b.setAttribute("aria-pressed", b.dataset.page === page);
  if (!on && $("notice").dataset.kind === "mic") notice();
  if (!st) return;
  if (on) st.mic ??= mic.initialMic(true);
  if (playing() && !st.guitar) { st.guitar = mic.initialGuitar(st.mic, t); record(); }
  draw();
  if (on) { await refreshMics(); if (page !== "phone") askForMic(); }
}
for (const b of document.querySelectorAll("[data-page]")) b.onclick = () => showPage(b.dataset.page);
$("micName").onclick = () => openDevices($("micName"), mics, st?.micDevice, (id) => {
  if (id) st.micDevice = id; else delete st.micDevice;
  history = []; save(); drawMic();
  if (listening) listen(true); // starts again with it
});
function setMic(change) { dropUndo(); st[playing() ? "guitar" : "mic"] = { ...voice(), ...change }; save(); drawMic(); }
const dropUndo = () => { if ($("notice").dataset.kind === "undo") notice(); };

let naming = null; // the effect or the id of the profile being given a name
// Written over the name itself, so that nothing around it changes.
function nameInput(name, label, done) {
  let open = true;
  const input = el("input", { className: "naming", value: name, maxLength: 40, "aria-label": label, spellcheck: false });
  const end = (save) => {
    if (!open) return; // removing the field also takes the focus from it
    open = false; naming = null;
    const text = input.value.trim();
    if (save && text !== name) done(text); else drawMic();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") end(true);
    if (e.key === "Escape") { e.stopPropagation(); end(false); }
  };
  input.onblur = () => end(!!input.value.trim());
  return input;
}
const icon = (d, view = "0 0 16 16") => { const s = svg("svg", { viewBox: view, class: "icon", "aria-hidden": "true" }); s.append(svg("path", { d })); return s; };
const LOCK = "M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3 7h10v6.5H3z";
// A locked profile says so instead of changing.
function blocked(p = mic.inUse(voice())) {
  if (!p?.lock) return false;
  notice("Bu profil kilitli.", "Kilidi aç", () => setLock(p, false), "lock");
  return true;
}
function setLock(p, lock) { setMic(mic.setLock(voice(), p.id, lock)); }
let lastProfile = null;
function drawMicProfiles() {
  const m = voice(), box = $("micProfiles"), ROOM = 7; // pictures that fit in a card
  const chips = mic.profiles(m).map((p) => {
    // The name, and under it what the profile does.
    const does = p.fx.filter((f) => mic.FX[f.type]), more = does.length > ROOM ? ROOM - 1 : ROOM;
    const pictures = el("span", { className: "does" }, ...does.slice(0, more).map((f) => { const i = icon(mic.ICONS[f.type]); if (!f.on) i.classList.add("off"); return i; }),
      ...does.length > more ? [el("small", { textContent: "+" + (does.length - more) })] : [], ...does.length ? [] : [el("small", { textContent: t("Boş") })]);
    const label = [p.name, ...p.lock ? [t("Kilitli")] : [], does.filter((f) => f.on).map(typeName).join(", ") || t("Efekt yok")].join(", ");
    const chip = naming === p.id
      ? el("div", { className: "chip" + (p.id === m.profile ? " used" : "") }, nameInput(p.name, t("Profil adı"), (name) => setMic(name ? mic.rename(voice(), p.id, name) : {})), pictures)
      : el("button", { className: "chip" + (p.id === m.profile ? " used" : ""), role: "radio", "aria-checked": p.id === m.profile, "aria-label": label, onclick: () => chooseMicProfile(p.id), ondblclick: () => startNaming(p.id) },
        el("b", { textContent: p.name }), pictures);
    chip.profile = p;
    const menu = el("button", { className: "more", textContent: "⋯", "aria-label": t("Profil menüsü"), onclick: () => { const r = menu.getBoundingClientRect(); openProfileMenu(p, r.left, r.bottom + 4); } });
    const card = el("div", { className: "card" }, chip, ...p.lock ? [icon(LOCK)] : [], ...naming === p.id ? [] : [menu]);
    if (naming !== p.id) sortable(card, chip, { list: box, across: true, rows: () => [...box.querySelectorAll(".card")], place: (at) => { setMic(mic.arrange(voice(), p.id, at)); focusAt(box.querySelectorAll(".chip"), at); } });
    return card;
  });
  const left = box.scrollLeft;
  box.replaceChildren(...chips);
  box.scrollLeft = left;
  const used = box.querySelector(".card:has(.used)");
  if (used && m.profile !== lastProfile) used.scrollIntoView({ block: "nearest", inline: "center" });
  lastProfile = m.profile;
  fade(box);
}
// A row that goes on past an end fades out there.
function fade(row) {
  row.style.setProperty("--before", Math.min(28, row.scrollLeft) + "px");
  row.style.setProperty("--after", eq.clamp(row.scrollWidth - row.clientWidth - row.scrollLeft, [0, 28]) + "px");
}
// The rows of profiles and pedals move with the wheel, and with the middle button held down.
for (const row of [$("micProfiles"), $("effects")]) {
  const across = () => row.id === "micProfiles" || playing();
  let from = null;
  row.addEventListener("scroll", () => fade(row), { passive: true });
  new ResizeObserver(() => fade(row)).observe(row);
  row.addEventListener("wheel", (e) => { if (!e.deltaX && across()) row.scrollLeft += e.deltaY; }, { passive: true });
  row.addEventListener("mousedown", (e) => { if (e.button === 1 && across()) e.preventDefault(); }); // not the browser's own scrolling
  row.addEventListener("pointerdown", (e) => {
    if (e.button !== 1 || !across()) return;
    from = { x: e.clientX, left: row.scrollLeft }; row.setPointerCapture(e.pointerId); row.classList.add("held");
  });
  row.addEventListener("pointermove", (e) => { if (from) row.scrollLeft = from.left + from.x - e.clientX; });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) row.addEventListener(end, () => { from = null; row.classList.remove("held"); });
}
function startNaming(what) { if (blocked(mic.profiles(voice()).find((p) => p.id === what) ?? mic.inUse(voice()))) return; naming = what; drawMic(); const input = document.querySelector("#micBody .naming"); input?.focus(); input?.select(); }
const chooseMicProfile = (id) => { if (id !== voice().profile) otherEffects((m) => mic.choose(m, id)); };
function otherEffects(change) {
  const { fx, profile } = voice(), had = fx.length;
  setMic(change(voice()));
  if (!profile && had) notice("Kaydetmediğin efektler değişti.", "Geri al", () => setMic({ fx, profile: null }), "undo");
}
function newName() { // it gets a name by itself, which can be changed later
  let n = 1;
  while (mic.profiles(voice()).some((p) => p.name === t("Profil {x}", { x: n }))) n++;
  return t("Profil {x}", { x: n });
}
$("presetMenu").onbeforetoggle = (e) => {
  if (e.newState !== "open") return;
  const at = $("newProfile").getBoundingClientRect(), box = $("presetMenu");
  const item = (preset, name, note) => el("button", { onclick: () => { box.hidePopover(); otherEffects((m) => mic.usePreset(m, preset, name)); } }, el("b", { textContent: note ? name : t("Boş profil") }), ...note ? [el("small", { textContent: t(note) })] : []);
  // Effects that belong to no profile would be lost with another one.
  const save = !mic.inUse(voice()) && voice().fx.length ? [el("button", { onclick: () => { box.hidePopover(); setMic(mic.saveAs(voice(), newName())); } }, el("b", { textContent: t("Şu anki efektleri kaydet") }))] : [];
  const group = (name, list) => el("div", { role: "group", "aria-label": t(name) }, el("small", { textContent: t(name) }), ...list.map((p) => item(p, t(p.name), p.note)));
  box.replaceChildren(...save, item({ fx: [] }, newName()), el("hr"), group("Hazır sesler", playing() ? mic.GUITARS : mic.PRESETS));
  box.style.left = Math.max(8, Math.min(at.left, innerWidth - 288)) + "px"; box.style.top = at.bottom + 6 + "px";
};
const profileMenu = $("profileMenu"), [renameButton, duplicateButton, lockButton, deleteButton] = profileMenu.children;
function openProfileMenu(p, x, y) {
  openItemMenu(x, y, () => startNaming(p.id), () => setMic(mic.saveAs(mic.choose(voice(), p.id), p.name)), () => {
    setMic(mic.remove(voice(), p.id));
    notice(() => t("“{x}” silindi.", { x: p.name }), "Geri al", () => step(-1), "undo");
  });
  renameButton.hidden = deleteButton.hidden = !!p.lock; lockButton.hidden = false;
  lockButton.textContent = t(p.lock ? "Kilidi aç" : "Kilitle");
  lockButton.onclick = () => { profileMenu.hidePopover(); setLock(p, !p.lock); };
}
function openEffectMenu(f, x, y) {
  if (blocked()) return;
  openItemMenu(x, y, () => startNaming(f), () => {
    const { fx } = mic.duplicate(voice(), f);
    chosen = fx[fx.indexOf(f) + 1]; history = []; setEffects(fx);
  }, () => removeEffect(f));
  duplicateButton.hidden = voice().fx.length >= mic.MOST;
}
function openItemMenu(x, y, ...actions) {
  renameButton.hidden = duplicateButton.hidden = deleteButton.hidden = false; lockButton.hidden = true;
  [renameButton, duplicateButton, deleteButton].forEach((b, i) => { b.onclick = () => { profileMenu.hidePopover(); actions[i](); }; });
  profileMenu.hidePopover(); profileMenu.showPopover();
  profileMenu.style.left = Math.min(x, innerWidth - profileMenu.offsetWidth - 6) + "px";
  profileMenu.style.top = Math.min(y, innerHeight - profileMenu.offsetHeight - 6) + "px";
}
// These may change both, as each is on an input of its own.
function setBoth(change) { Object.assign(st, change); setMic({}); }
$("micPower").onclick = () => (playing() ? setBoth(mic.setOn(st, !st.guitar.on)) : setMic({ on: !st.mic.on }));
$("micInput").onchange = () => { const input = Number($("micInput").value); setBoth(playing() ? mic.setGuitarInput(st, input) : mic.setInput(st, input)); };
$("mute").onclick = () => setMic({ mute: !voice().mute });
const setEffects = (fx) => { if (!blocked()) setMic({ fx }); };
// While the guitar is tuned nobody else hears it. This is not saved.
function tune(on) { tuning = on; tunerBox = null; save(); drawMic(); }
$("tune").onclick = () => tune(!tuning);

let chosen = null; // the effect whose settings are shown
const typeName = (f) => t(mic.FX[f.type].name);
const effectName = (f) => { const n = mic.number(voice(), f); return f.name || typeName(f) + (n < 2 ? "" : /\d$/.test(typeName(f)) ? ` (${n})` : " " + n); };
const nameParts = (f) => [el("span", { textContent: effectName(f) }), ...f.name ? [el("small", { textContent: typeName(f) })] : []]; // a name of its own does not hide what it is
const about = (f, i) => mic.about(f.type, i);
function valueText(f, i) {
  const { min, max, unit } = about(f, i), v = f.v[i], text = (min < 0 && max > 0 && v > 0 ? "+" : "") + fmt(v);
  return unit === "%" ? (lang === "en" ? text + "%" : "%" + text) : text + (unit === ":1" || !unit ? unit : " " + unit);
}
// Every setting goes through here: in its range, on its step, then drawn and saved.
function setValue(f, i, v) {
  const { min, max, step } = about(f, i), value = eq.clamp(Number((Math.round(v / step) * step).toFixed(3)), [min, max]);
  if (value === f.v[i]) return;
  if (blocked()) return redraw();
  dropUndo(); f.v[i] = value; save(); redraw();
}
// Frequencies and Q are heard as ratios. Where a setting is in its range, from 0 to 1, and one or more steps from it:
const part = ({ min, max, log }, v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
const whole = ({ min, max, log }, p) => (log ? min * (max / min) ** eq.clamp(p, [0, 1]) : min + p * (max - min));
const nudge = (f, i, by) => { const { step, log } = about(f, i); setValue(f, i, log ? f.v[i] * 1.06 ** by : f.v[i] + by * step); };
// Dragging, arrow keys, the wheel and double click for anything that holds one setting.
// `value(e, start)` is the setting for where the pointer is.
function handle(node, f, i, value, atOnce = false) { // `atOnce`: a press alone sets it as well
  const { min, max, value: normal } = about(f, i);
  let start = null;
  node.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault(); (node.querySelector("input, [role=slider]") ?? node).focus({ focusVisible: false });
    start = { x: e.clientX, y: e.clientY, v: f.v[i] };
    node.setPointerCapture(e.pointerId);
    if (atOnce) setValue(f, i, value(e, start));
  });
  node.addEventListener("pointermove", (e) => { if (start) setValue(f, i, value(e, start)); });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) node.addEventListener(end, () => { start = null; });
  node.addEventListener("dblclick", () => setValue(f, i, normal));
  node.addEventListener("wheel", (e) => { e.preventDefault(); if (e.deltaY) nudge(f, i, -Math.sign(e.deltaY)); }, { passive: false });
  node.addEventListener("keydown", (e) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (!by && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (by) nudge(f, i, by); else setValue(f, i, e.key === "Home" ? min : max);
  });
}
const slider = (f, i) => ({ role: "slider", tabindex: "0", "aria-label": t(about(f, i).name), "aria-valuemin": about(f, i).min, "aria-valuemax": about(f, i).max });
function tell(node, f, i) { node.setAttribute("aria-valuenow", f.v[i]); node.setAttribute("aria-valuetext", valueText(f, i)); }

let drawn = []; // what to bring up to date when a setting or the size changes
const redraw = () => drawn.forEach((d) => d());

const TURN = (p) => { const a = (0.75 + 1.5 * p) * Math.PI; return [Math.cos(a), Math.sin(a)]; };
function knob(f, i) {
  const { name, min, max, step, key, shape, options } = about(f, i);
  if (shape) return shapePicker(f, i);
  if (about(f, i).row) return segments(f, i);
  if (key || options) {
    const keys = options?.map((o) => t(o)) ?? [t("Bütün notalar"), ...mic.NOTES.map((x) => t("{x} majör", { x })), ...mic.NOTES.map((x) => t("{x} minör", { x }))];
    const select = el("select", { "aria-label": t(name), onchange: () => setValue(f, i, select.selectedIndex) }, ...keys.map((k) => el("option", { textContent: k })));
    drawn.push(() => { select.selectedIndex = f.v[i]; });
    return el("label", { className: "keys" }, el("span", { textContent: t(name) }), select);
  }
  const arc = (p) => { const [x, y] = TURN(0), [u, v] = TURN(p); return `M${36 + 28 * x} ${36 + 28 * y}A28 28 0 ${p > 2 / 3 ? 1 : 0} 1 ${36 + 28 * u} ${36 + 28 * v}`; };
  const dial = svg("svg", { viewBox: "0 0 72 66", "aria-hidden": "true" }), value = svg("path", { class: "value" }), hand = svg("path", { class: "hand" });
  dial.append(svg("path", { class: "track", d: arc(1) }), value, svg("circle", { cx: 36, cy: 36, r: 19 }), hand);
  const out = el("output"), input = el("input", { type: "range", min, max, step, "aria-label": t(name) });
  input.oninput = () => setValue(f, i, input.valueAsNumber);
  const node = el("div", { className: "knob" }, dial, out, el("span", { textContent: t(name) }), input);
  handle(node, f, i, (e, start) => whole(about(f, i), part(about(f, i), start.v) + (start.y - e.clientY + (e.clientX - start.x)) / (e.shiftKey ? 900 : 180)));
  const zero = min < 0 && max > 0 ? -min / (max - min) : 0; // a setting with two directions fills from its middle
  drawn.push(() => {
    const p = part(about(f, i), f.v[i]), [from, to] = [Math.min(p, zero), Math.max(p, zero)], [a, b] = [TURN(from), TURN(to)], [x, y] = TURN(p);
    value.setAttribute("d", to - from < 0.004 ? "" : `M${36 + 28 * a[0]} ${36 + 28 * a[1]}A28 28 0 ${to - from > 2 / 3 ? 1 : 0} 1 ${36 + 28 * b[0]} ${36 + 28 * b[1]}`);
    hand.setAttribute("d", `M${36 + 8 * x} ${36 + 8 * y}L${36 + 16 * x} ${36 + 16 * y}`);
    out.textContent = valueText(f, i); input.value = f.v[i]; input.setAttribute("aria-valuetext", valueText(f, i));
  });
  return node;
}

// A choice of a few, side by side.
function segments(f, i) {
  const { name, options } = about(f, i), buttons = options.map((o, k) => el("button", { className: "slot", textContent: t(o), onclick: () => setValue(f, i, k) }));
  drawn.push(() => buttons.forEach((b, k) => b.setAttribute("aria-pressed", f.v[i] === k)));
  return el("div", { className: "segments", role: "group", "aria-label": t(name) }, ...buttons);
}
// The speaker, with the microphone before it. Only how far it is from the middle can be heard.
const EDGE = 96, MIC = "M8 1.500a2 2 0 0 1 2 2v4a2 2 0 0 1-4 0v-4a2 2 0 0 1 2-2zM3.500 7.500a4.500 4.500 0 0 0 9 0M8 12v2.500";
function speakerView(f) {
  const graph = svg("svg", { viewBox: "0 0 250 250", "aria-hidden": "true" }), dot = el("div", { className: "dot", ...slider(f, 1) }, icon(MIC)), says = el("b");
  dot.tabIndex = 0;
  graph.append(...[108, 96, 66, 34].map((r) => svg("circle", { cx: 125, cy: 125, r, ...(r === 66 && { "stroke-dasharray": "2 7" }), ...(r === 34 && { class: "cap" }) })));
  const speaker = el("div", { className: "speaker" }, graph, dot);
  handle(speaker, f, 1, (e) => {
    const r = speaker.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, far = (Math.hypot(x, y) / r.width) * 250;
    if (far > 2 && !mic.inUse(voice())?.lock) { f.turn = Number(Math.atan2(y, x).toFixed(2)); save(); redraw(); }
    return Math.min(100, (far / EDGE) * 100);
  }, true);
  drawn.push(() => {
    const away = (f.v[1] / 100) * EDGE, turn = f.turn ?? 0;
    dot.style.left = ((125 + away * Math.cos(turn)) / 250) * 100 + "%"; dot.style.top = ((125 + away * Math.sin(turn)) / 250) * 100 + "%";
    says.textContent = t(f.v[1] < 25 ? "Parlak" : f.v[1] < 65 ? "Dengeli" : "Yumuşak");
    tell(dot, f, 1); dot.setAttribute("aria-valuetext", says.textContent);
  });
  return el("div", { className: "view cabinet" }, speaker, el("div", { className: "where" }, says, segments(f, 0), el("small", { textContent: t("Mikrofonu sürükle: ortası parlak, kenarı yumuşak.") })));
}

// What a band of the EQ does, with its shape drawn before the name.
function shapePicker(f, i) {
  const box = $("shapeMenu"), button = el("button", { className: "shape", popoverTargetElement: box }), named = (s) => [icon(s.icon, "0 0 20 16"), el("span", { textContent: t(s.name) })];
  button.addEventListener("click", () => {
    const at = button.getBoundingClientRect();
    box.replaceChildren(...mic.SHAPES.map((s) => el("button", { "aria-current": s.at === f.v[i], onclick: () => {
      box.hidePopover();
      if (s.at === f.v[i] || blocked()) return;
      // A cut with the Q of a bell has a bump, and a bell with that of a cut is very wide.
      if (mic.isCut(s.at) !== mic.isCut(f.v[i])) f.v[i + 3] = mic.isCut(s.at) ? 0.71 : 1;
      setValue(f, i, s.at);
    } }, ...named(s))));
    box.style.left = Math.max(8, at.left) + "px"; box.style.bottom = innerHeight - at.top + 6 + "px";
  });
  drawn.push(() => {
    const s = mic.SHAPES.find((s) => s.at === f.v[i]);
    if (button.at !== s) { button.at = s; button.replaceChildren(...named(s)); button.setAttribute("aria-label", `${t(about(f, i).name)}: ${t(s.name)}`); }
  });
  return el("div", { className: "keys" }, el("span", { textContent: t(about(f, i).name) }), button);
}

// The EQ. A click on an empty place adds a point, up to as many as this EQ has; a right click takes it away.
// Points are dragged anywhere, the wheel sets the Q. The one used last has its knobs under the picture.
let lastPoint = { f: null, k: 1 };
function eqView(f) {
  const view = el("div", { className: "view eq" }), graph = svg("svg"), LOW = 20, HIGH = 20000, RANGE = 16, limit = mic.FX[f.type].bands;
  const grid = svg("g"), area = svg("path", { class: "area" }), curve = svg("path", { class: "curve" }), dots = svg("g"), hint = el("p");
  graph.append(grid, area, curve, dots); view.append(graph, hint);
  view.knobs = el("div", { className: "knobs" });
  const px = (hz) => (Math.log(hz / LOW) / Math.log(HIGH / LOW)) * view.clientWidth, hzAt = (x) => LOW * (HIGH / LOW) ** (x / view.clientWidth);
  const py = (dB) => view.clientHeight * (0.5 - dB / (2 * RANGE)), dBAt = (y) => (0.5 - y / view.clientHeight) * 2 * RANGE;
  const gain = (hz) => eq.response(mic.bands(f.v), [hz])[0] + mic.cuts(f.v, hz);
  // Points count from 1. Where the frequency, the gain and the Q of one are; a cut has no gain:
  const count = () => mic.count(f.v), hzOf = (k) => k * 4 - 2, dBOf = (k) => k * 4 - 1, qOf = (k) => k * 4, cutAt = (k) => mic.isCut(f.v[k * 4 - 3]);
  const chosen = () => Math.min(lastPoint.f === f ? lastPoint.k : 1, count());
  let own = [], full = 0, shownCut = null; // what draws the knobs of the chosen point; until when to say that no more fit
  function choose(k) {
    lastPoint = { f, k };
    const rest = drawn;
    drawn = [];
    shownCut = k ? cutAt(k) : null;
    view.knobs.hidden = !k;
    view.knobs.replaceChildren(...(k ? [k * 4 - 3, hzOf(k), ...shownCut ? [] : [dBOf(k)], qOf(k)] : []).map((i) => knob(f, i)));
    own = drawn; drawn = rest;
    redraw();
  }
  const change = (k) => { dropUndo(); save(); choose(k); };
  function remove(k) {
    if (blocked()) return;
    f.v.splice(k * 4 - 3, 4);
    change(Math.min(k, count()));
  }
  function dot(k) {
    const g = svg("g", { class: "point", "data-k": k, ...slider(f, hzOf(k)), "aria-label": t("{x}. bant", { x: k }) });
    g.append(svg("circle", { class: "hit", r: 18 }), svg("circle", { r: 11 }), svg("text", { class: "number", "text-anchor": "middle", y: 4 }, k));
    g.addEventListener("focus", () => { if (chosen() !== k) choose(k); });
    g.addEventListener("keydown", (e) => {
      const side = { ArrowRight: 1, ArrowLeft: -1 }[e.key], up = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (side) nudge(f, hzOf(k), side); else if (up) nudge(f, cutAt(k) ? qOf(k) : dBOf(k), up); else if (e.key === "Delete") remove(k); else return;
      e.preventDefault();
    });
    return g;
  }
  const pointOf = (e) => e.target.closest?.(".point");
  let hold = null;
  graph.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    if (!pointOf(e)) {
      if (blocked()) return;
      if (count() >= limit) { full = performance.now() + 2500; redraw(); setTimeout(redraw, 2600); return; }
      const box = view.getBoundingClientRect();
      f.v.push(...mic.band(hzAt(e.clientX - box.left), dBAt(e.clientY - box.top)));
      change(count());
    }
    const node = pointOf(e) ?? dots.lastChild, k = Number(node.dataset.k);
    node.focus({ focusVisible: false });
    hold = { k, x: e.clientX, y: e.clientY, hz: f.v[hzOf(k)], dB: f.v[dBOf(k)] };
    graph.setPointerCapture(e.pointerId);
  });
  graph.addEventListener("pointermove", (e) => {
    if (!hold) return;
    const { k } = hold;
    setValue(f, hzOf(k), hzAt(px(hold.hz) + e.clientX - hold.x));
    if (!cutAt(k)) setValue(f, dBOf(k), hold.dB + ((hold.y - e.clientY) * 2 * RANGE) / view.clientHeight);
  });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) graph.addEventListener(end, () => { hold = null; });
  graph.addEventListener("contextmenu", (e) => { if (pointOf(e) && !hold) remove(Number(pointOf(e).dataset.k)); });
  graph.addEventListener("wheel", (e) => {
    if (!pointOf(e)) return;
    e.preventDefault();
    const k = Number(pointOf(e).dataset.k);
    if (chosen() !== k) choose(k);
    if (e.deltaY) nudge(f, qOf(k), -Math.sign(e.deltaY));
  }, { passive: false });
  drawn.push(() => {
    if (count() && shownCut !== cutAt(chosen())) return choose(chosen()); // another shape has other knobs
    own.forEach((d) => d()); // first: the knobs decide how high the picture is
    const w = view.clientWidth, h = view.clientHeight;
    if (!w) return;
    grid.replaceChildren(svg("path", { d: `M0 ${h / 2}H${w}`, stroke: "var(--text)", "stroke-opacity": 0.3 }), ...[[100, "100"], [1000, "1k"], [5000, "5k"], [10000, "10k"]].flatMap(([hz, text]) =>
      [svg("path", { d: `M${px(hz)} 0V${h}`, stroke: "var(--divider)" }), svg("text", { x: px(hz) + 6, y: h - 10 }, text)]));
    let d = "";
    for (let x = 0; x <= w + 4; x += 4) d += `${x ? "L" : "M"}${x} ${eq.clamp(py(gain(hzAt(x))), [-9, h + 9]).toFixed(1)}`;
    curve.setAttribute("d", d); area.setAttribute("d", `${d}V${h + 9}H0Z`);
    while (dots.childElementCount > count()) dots.lastChild.remove();
    while (dots.childElementCount < count()) dots.append(dot(dots.childElementCount + 1));
    [...dots.children].forEach((g, i) => {
      const k = i + 1, x = eq.clamp(px(f.v[hzOf(k)]), [16, w - 16]), y = eq.clamp(py(cutAt(k) ? 0 : f.v[dBOf(k)]), [16, h - 32]);
      g.setAttribute("transform", `translate(${x} ${y})`);
      g.classList.toggle("chosen", chosen() === k);
      tell(g, f, hzOf(k));
      g.setAttribute("aria-valuetext", `${t(mic.SHAPES.find((s) => s.at === f.v[k * 4 - 3]).name)}, ${valueText(f, hzOf(k))}${cutAt(k) ? "" : ", " + valueText(f, dBOf(k))}`);
    });
    hint.textContent = !count() ? t("Nokta eklemek için tıkla, silmek için noktaya sağ tıkla.") : full > performance.now() ? t("Bu EQ’da en çok {x} nokta olur.", { x: limit }) : "";
  });
  choose(chosen());
  return view;
}

// Gate and compressor: the voice runs by, with the threshold to drag across it.
const SILENCE = -75, COLUMN = 6, TICK = 40; // dB, px and ms of a column
let history = []; // [column, before, after], in dB, newest last
// Columns are as long as each other, however unevenly the levels come in.
function hear(now, before, after) {
  const n = Math.floor(now / TICK), last = history.at(-1);
  if (last && n === last[0]) { last[1] = Math.max(last[1], before); last[2] = Math.max(last[2], after); return; }
  if (last && n - last[0] < 10) for (let k = last[0] + 1; k < n; k++) { const p = (k - last[0]) / (n - last[0]); history.push([k, last[1] + (before - last[1]) * p, last[2] + (after - last[2]) * p]); }
  history.push([n, before, after]);
  if (history.length > 700) history.splice(0, 200);
}
function levelView(f) {
  const view = el("div", { className: "view" }), canvas = el("canvas"), label = el("b"), line = el("div", { className: "threshold", ...slider(f, 0) }, label);
  view.append(canvas, line);
  handle(line, f, 0, (e, start) => start.v + ((start.y - e.clientY) * -SILENCE) / view.clientHeight);
  const paint = (now = performance.now()) => {
    const w = view.clientWidth, h = view.clientHeight, dpr = devicePixelRatio, c = canvas.getContext("2d"), css = getComputedStyle(view);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const y = (dB) => h * eq.clamp(dB / SILENCE, [0, 1]), quiet = css.color, loud = css.getPropertyValue("--accent");
    // A little behind, so that a column is whole by the time it comes in from the right.
    const right = now / TICK - 3;
    for (let k = history.length - 1; k >= 0; k--) {
      const [n, before, after] = history[k], x = w - (right - n) * COLUMN;
      if (x > w) continue;
      if (x < -COLUMN) break;
      const draw = (dB) => { const top = y(dB); if (h - top > 0.5) { c.beginPath(); c.roundRect(x + 1, top, COLUMN - 2, h - top + 4, 2); c.fill(); } };
      c.globalAlpha = 0.28; c.fillStyle = quiet; draw(before);
      c.globalAlpha = 1; c.fillStyle = loud; draw(Math.min(before, after));
    }
  };
  view.paint = paint;
  drawn.push(() => {
    line.style.top = (f.v[0] / SILENCE) * 100 + "%";
    label.textContent = `${t(about(f, 0).name)} ${valueText(f, 0)}`; tell(line, f, 0);
    paint();
  });
  return view;
}

// Delay and reverb: what is left of the voice over time.
function tailView(f) {
  const view = el("div", { className: "view" }), graph = svg("svg");
  view.append(graph);
  drawn.push(() => {
    const w = view.clientWidth, h = view.clientHeight, base = h - 34, top = base - 20, bars = [];
    const bar = (x, width, size, own, text) => {
      if (size > 0.004) bars.push(svg("rect", { x, y: base - size * top, width, height: size * top, rx: Math.min(4, width / 2), fill: own ? "var(--text)" : "var(--accent)", opacity: own ? 0.85 : 1 }));
      if (text) bars.push(svg("text", { x: x + width / 2, y: h - 13, "text-anchor": "middle" }, text));
    };
    if (!(w > 0 && top > 0)) return;
    bar(32, 24, 1, true, t(playing() ? "Çaldığın" : "Sesin"));
    if (f.type === "delay") {
      const [ms, back, wet] = f.v, room = 78;
      for (let k = 1; 32 + k * room + 40 < w; k++) bar(32 + k * room, 24, (wet / 100) * (back / 100) ** (k - 1), false, `${fmt(ms * k, 0)} ms`);
    } else {
      const [size, wet] = f.v, seconds = (f.type === "spring" ? mic.ring : mic.decay)(size / 100), wide = w - 84 - 24, WHOLE = 4;
      for (let x = 0; x < wide; x += 8) bar(76 + x, 5, wet ? Math.max(0, 1 + (20 * Math.log10(wet / 100) - (60 * (x / wide) * WHOLE) / seconds) / 60) * 0.9 : 0, false);
      for (let s = 1; s < WHOLE; s++) bars.push(svg("text", { x: 76 + (s / WHOLE) * wide, y: h - 13, "text-anchor": "middle" }, t("{x} sn", { x: s })));
    }
    graph.replaceChildren(...bars);
  });
  return view;
}

// The tuner: the string that was played, how far it is from its note, and which strings are done.
let was = null; // the notes the strings had before, as far as is known: those of a tuning until another was reached
function tunerView(ready) {
  const needle = el("i"), note = el("b"), say = el("p", { role: "status" }), list = el("ol"), names = mic.TUNINGS.map((x) => el("option", { value: x.id, textContent: t(x.name) }));
  const pick = el("select", {}, ...names.slice(0, -1), el("hr"), names.at(-1));
  pick.setAttribute("aria-label", t("Akort"));
  const view = el("div", { className: "view tuner" }, pick, note, el("div", { className: "scale" }, needle), say, el("div", { className: "strings" }, el("small", { textContent: t("Kalın") }), list, el("small", { textContent: t("İnce") })));
  let last, heard, since, side, done, notes, strings, picked; // picked: the string that was pressed, until it is in tune
  const start = () => {
    notes = mic.tuningOf(st?.strings).strings; picked = null; last = null;
    if (was?.length !== notes.length) was = [...notes];
    heard = -Infinity; since = 0; side = ""; done = notes.map(() => false);
    list.replaceChildren(...strings = notes.map((n, k) => el("li", {}, el("button", { "aria-label": t("{x}. tel, {y}", { x: notes.length - k, y: mic.noteName(n) }), onclick: () => { picked = picked === k ? null : k; last = null; view.hear(0); } }, el("i"), el("span", { textContent: mic.noteName(n) })))));
  };
  pick.onchange = () => { if (pick.value) st.strings = pick.value; else delete st.strings; start(); view.hear(0); save(); };
  const show = (text, state, name = "", cents = 0) => {
    note.textContent = name; if (say.textContent !== text) say.textContent = text;
    view.dataset.state = state; needle.style.left = 50 + eq.clamp(cents, [-50, 50]) + "%";
    strings.forEach((li, k) => { li.classList.toggle("on", k === (picked ?? (last?.sure ? last.string : null))); li.firstChild.setAttribute("aria-pressed", k === picked); li.classList.toggle("done", done[k]); });
  };
  view.hear = (hz, now = performance.now()) => {
    if (!ready()) { last = null; return show(t("Akort için efektleri aç."), "off"); }
    if (hz > 0) {
      const ringing = now - heard < 400 && !!last && Math.abs(Math.log2(hz / last.hz)) < 0.06; // another string starts anew
      const n = { ...mic.stringOf(hz, notes, ringing && last.sure ? last.string : undefined, was), hz };
      if (picked !== null) Object.assign(n, { string: picked, cents: 1200 * Math.log2(hz / 440) - (notes[picked] - 69) * 100, sure: true });
      heard = now;
      if (!n.sure) { last = n; return show(t("Hangi tel bu? Aşağıdan seç."), "off", "?"); }
      // Calm, but at once on another string.
      last = ringing && last.sure && last.string === n.string ? { ...n, cents: last.cents + (n.cents - last.cents) * 0.15 } : n;
      const place = last.string + (Math.abs(last.cents) > 4 ? "off" : "in");
      if (!ringing || side !== place) { side = place; since = now; }
      done = mic.tuned(done, last, now - since);
      if (done[last.string]) { was[last.string] = notes[last.string]; if (Math.abs(last.cents) <= 4) picked = null; }
    } else if (now - heard > 1500) last = null;
    if (!last) return show(t("Bir tel çal."), "off");
    if (!last.sure) return;
    const off = Math.abs(last.cents) > 4;
    show(t(!off ? "Tamam" : last.cents < 0 ? "Teli sık" : "Teli gevşet"), off ? "wrong" : "right", mic.noteName(notes[last.string]), last.cents);
  };
  pick.value = mic.tuningOf(st?.strings).id; start(); view.hear(0);
  return view;
}

const VIEWS = { tuner: [(f) => tunerView(() => f.on && voice().on), 0], cab: [speakerView, 2], spring: [tailView, 0], eq: [eqView, 1], eq5: [eqView, 1], eq8: [eqView, 1], gate: [levelView, 1], comp: [levelView, 1], delay: [tailView, 0], reverb: [tailView, 0] }; // and how many settings are in the picture
let levelsOf = null, tuner = null, tunerBox = null; // the picture that shows the voice, and the tuner
function drawDetail(f) {
  const box = $("detail");
  drawn = []; levelsOf = null; tuner = null; resized.disconnect();
  if (!f) return box.replaceChildren(el("p", { className: "start", textContent: t(playing() ? "Bu profil boş. Yukarıdaki + ile başla." : "Bu profil boş. Soldaki Efekt ekle ile başla.") }));
  const [view, inside] = VIEWS[f.type] ?? [null, 0], picture = view?.(f);
  const all = mic.FX[f.type].set.map((_, i) => i).slice(inside), first = all.length && about(f, all[0]).row ? [knob(f, all.shift())] : [], knobs = all.map((i) => knob(f, i));
  box.classList.toggle("off", !f.on);
  box.replaceChildren(...picture ? [picture] : [], ...picture?.knobs ? [picture.knobs] : [],
    ...first, ...knobs.length ? [el("div", { className: "knobs" + (picture ? "" : " alone") }, ...knobs)] : []);
  if (picture) resized.observe(picture);
  if (picture?.hear) tuner = picture;
  if (picture?.paint) levelsOf = { f, paint: picture.paint };
  redraw();
}
const resized = new ResizeObserver(redraw);
// Dragging one of `rows()` along a list changes the order; Alt with an arrow key does too. `pick` is what is held.
function sortable(row, pick, { list, rows, place, across = false, key }) {
  let from = null, to = 0, moved = false;
  const at = (e) => (across ? e.clientX : e.clientY), scrolled = () => (across ? list.scrollLeft : list.scrollTop), shift = (px) => (px ? (across ? `${px}px 0` : `0 ${px}px`) : "");
  pick.addEventListener("pointerdown", (e) => { if (!e.button) { from = { at: at(e), scroll: scrolled() }; moved = false; pick.setPointerCapture(e.pointerId); } });
  pick.addEventListener("pointermove", (e) => {
    if (!from || (!moved && Math.abs(at(e) - from.at) < 6)) return;
    moved = true;
    const all = rows(), own = all.indexOf(row), last = all.at(-1), box = list.getBoundingClientRect(), [start, end] = across ? [box.left, box.right] : [box.top, box.bottom];
    // Near an end of the list it goes on by itself.
    list.scrollBy(...(at(e) < start + 30 ? [-10, -10] : at(e) > end - 30 ? [10, 10] : [0, 0]).map((by, i) => (across === !i ? by : 0)));
    const edge = (r) => (across ? r.offsetLeft : r.offsetTop), long = (r) => (across ? r.offsetWidth : r.offsetHeight), middle = (r) => edge(r) + long(r) / 2;
    const size = all[1] ? edge(all[1]) - edge(all[0]) - long(all[0]) + long(row) : 1; // what it leaves free, with the gap
    const by = eq.clamp(at(e) - from.at + scrolled() - from.scroll, [edge(all[0]) - edge(row), edge(last) + long(last) - edge(row) - long(row)]);
    to = own + all.filter((r, i) => i > own && edge(row) + long(row) + by > middle(r)).length - all.filter((r, i) => i < own && edge(row) + by < middle(r)).length;
    row.classList.add("moving");
    all.forEach((r, i) => { r.style.translate = shift(r === row ? by : i > own && i <= to ? -size : i < own && i >= to ? size : 0); });
  });
  const end = (e) => {
    if (!from) return;
    from = null;
    if (!moved) return;
    row.classList.remove("moving");
    rows().forEach((r) => { r.style.translate = ""; });
    if (e.type === "pointerup" && to !== rows().indexOf(row)) place(to);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) pick.addEventListener(type, end);
  pick.addEventListener("click", (e) => { if (moved) { moved = false; e.stopImmediatePropagation(); } }, { capture: true });
  pick.addEventListener("keydown", (e) => {
    if (key?.(e)) return;
    const by = e.altKey && (across ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 })[e.key], now = rows().indexOf(row);
    if (!by) return;
    e.preventDefault();
    if (now + by >= 0 && now + by < rows().length) place(now + by);
  });
}
const focusAt = (nodes, at) => nodes[at]?.focus({ focusVisible: false });
function removeEffect(f) {
  if (blocked()) return;
  const { fx } = voice(), at = fx.indexOf(f), rest = fx.filter((o) => o !== f);
  chosen = rest[at] ?? rest.at(-1) ?? null;
  const name = effectName(f);
  setEffects(rest);
  notice(() => t("“{x}” silindi.", { x: name }), "Geri al", () => { step(-1); chosen = voice().fx[at] ?? null; drawMic(); }, "undo");
}
function drawMic() {
  for (const k of ["mic", "guitar"]) document.querySelector(`[data-page=${k}]`).classList.toggle("muted", !!st?.[k]?.mute);
  if (page === "phone" || !st?.[page]) return;
  const m = voice(), list = $("effects"), body = $("micBody");
  body.classList.toggle("guitar", playing());
  $("micName").firstChild.textContent = deviceNames(running(mics, st.micDevice)) || t("Mikrofon seç");
  $("micPower").setAttribute("aria-checked", m.on);
  $("micPower").lastChild.textContent = t(m.on ? "Efektler açık" : "Efektler kapalı");
  $("micPower").setAttribute("aria-label", t(playing() ? "Enstrüman efektleri" : "Mikrofon efektleri"));
  const input = $("micInput"), plugs = playing() ? [1, 2] : [1, 2, mic.BOTH];
  if (input.length !== plugs.length || input.lang !== lang) { input.lang = lang; input.replaceChildren(...plugs.map((n) => el("option", { value: n, textContent: n === mic.BOTH ? t("Stereo") : n }))); }
  input.value = m.input;
  input.setAttribute("aria-label", $("inputName").textContent = t(playing() ? "Enstrüman girişi" : "Mikrofon girişi"));
  $("lateBox").hidden = playing(); $("tune").hidden = !playing();
  $("tune").setAttribute("aria-pressed", tuning);
  $("mute").setAttribute("aria-pressed", tuning || !!m.mute); $("mute").disabled = tuning;
  $("mute").lastChild.textContent = t(tuning || m.mute ? "Susturuldu" : "Sustur");
  $("tuner").hidden = !tuning;
  if (tuning && !tunerBox) { tunerBox = tunerView(() => true); $("tuner").replaceChildren(tunerBox, el("small", { textContent: t("Akort açıkken çaldığını karşı taraf duymaz.") })); }
  $("micProfiles").inert = $("chain").inert = tuning;
  drawListen();
  drawMicProfiles();
  const known = m.fx.filter((f) => mic.FX[f.type]);
  // In another profile it is the same kind of effect.
  const shown = known.includes(chosen) ? chosen : known.find((f) => f.type === chosen?.type) ?? known[0] ?? null;
  if (chosen !== shown) history = [];
  chosen = shown;
  const rows = known.map((f) => {
    const on = el("button", { className: "switch", role: "switch", "aria-checked": f.on, "aria-label": effectName(f), onclick: () => {
      if (blocked()) return;
      dropUndo(); f.on = !f.on; on.setAttribute("aria-checked", f.on); row.classList.toggle("off", !f.on); save();
      if (f === chosen) $("detail").classList.toggle("off", !f.on);
      drawMicProfiles();
    } });
    const pick = el("button", { className: "pick", "aria-current": f === shown, ondblclick: () => startNaming(f), onclick: () => {
      if (chosen === f) return;
      chosen = f; history = [];
      for (const b of list.querySelectorAll(".pick")) { b.setAttribute("aria-current", b === pick); b.parentElement.classList.toggle("used", b === pick); }
      drawDetail(f);
    } }, ...nameParts(f));
    const row = el("div", { className: "effect" + (f.on ? "" : " off") + (f === shown ? " used" : ""), role: "listitem" }, on, naming === f ? el("div", { className: "pick" }, nameInput(effectName(f), typeName(f), (name) => {
      if (name && name !== typeName(f)) f.name = name; else delete f.name; // empty: back to what it is
      setMic({});
    }), ...f.name ? [el("small", { textContent: typeName(f) })] : []) : pick);
    if (playing()) { const box = row.querySelector(".pick"); box.prepend(icon(mic.ICONS[f.type])); if (f.type === "amp" || f.type === "cab") box.dataset.wide = ""; }
    const more = el("button", { className: "more", textContent: "⋯", "aria-label": t("Efekt menüsü"), onclick: () => { const r = more.getBoundingClientRect(); openEffectMenu(f, r.left, r.bottom + 4); } });
    if (naming !== f) row.append(more);
    row.effect = f;
    sortable(row, pick, {
      list, across: playing(), rows: () => [...list.querySelectorAll(".effect")],
      place: (at) => { setEffects(mic.move(voice(), f, at).fx); focusAt(list.querySelectorAll(".pick"), at); },
      key: (e) => (e.key === "F2" ? (startNaming(f), true) : e.key === "Delete" && (removeEffect(f), true)),
    });
    return row;
  });
  $("addEffect")?.remove();
  const add = m.fx.length < mic.MOST ? [el("button", { id: "addEffect", popoverTargetElement: $("effectMenu") }, el("i"), el("span", { textContent: t(playing() ? "Pedal ekle" : "Efekt ekle") }))] : [];
  if (playing()) list.after(...add); else rows.push(...add);
  const left = list.scrollLeft;
  list.replaceChildren(...rows);
  list.scrollLeft = left; fade(list);
  $("effectMenu").replaceChildren(...(playing() ? mic.PEDALS : mic.GROUPS).map(([group, types]) => el("div", { role: "group", "aria-label": t(group) }, el("small", { textContent: t(group) }), ...types.map((type) => el("button", { onclick: () => {
    $("effectMenu").hidePopover();
    if (blocked()) return;
    const { fx } = mic.add(voice(), type, chosen, playing());
    chosen = fx.find((f) => !voice().fx.includes(f)) ?? chosen; history = []; setEffects(fx);
    list.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  } }, icon(mic.ICONS[type]), el("span", { textContent: t(mic.FX[type].name) }))))));
  drawDetail(shown);
}

// How loud the voice is. Asked for only while the page can be seen: it keeps the microphone open.
const micBars = [$("micIn"), $("micOut")], toDb = (x) => (x > 0 ? 20 * Math.log10(x) : -200);
let late = null, lateShown = 0; // smoothed, as autotune moves around a little
let metering = false, micShown = [-200, -200], micAsking = false, micAsked = 0;
function micMeter(now) {
  requestAnimationFrame(micMeter);
  if (page !== "phone" && levelsOf && history.length) levelsOf.paint(now); // moves on between two levels as well
  if (page === "phone" || !ready || micAsking || now - micAsked < 25 || !voice() || !mics.length) return;
  micAsking = true; micAsked = now;
  invoke("mic_levels", { device: st.micDevice ?? null }).then((l) => {
    if (!l || page === "phone") return;
    const own = playing() ? 1 : 0;
    micBars.forEach((bar, k) => {
      micShown[k] = Math.max(toDb(l.ends[own][k]), micShown[k] - 0.6);
      const level = eq.clamp(1 + micShown[k] / 60, [0, 1]) * 100 + "%";
      for (const i of bar.querySelectorAll("i")) i.style.setProperty("--level", level);
    });
    late = l.late[own] && late ? late + (l.late[own] - late) * 0.03 : l.late[own];
    if (now - lateShown > 400) { lateShown = now; $("lateText").textContent = `${fmt(late, late < 9.5 ? 1 : 0)} ms`; }
    (tuning ? tunerBox : tuner)?.hear(l.notes[own]);
    if (!levelsOf) return;
    const { f } = levelsOf, at = mic.stage(voice(), f, playing()), pair = l.stages[at] ?? Array(2).fill(l.stages[own * mic.MOST]?.[0] || l.ends[own][0]); // switched off: what comes in
    const makeup = f.type === "comp" && l.stages[at] ? f.v[2] : 0; // what was turned down, without the gain that follows
    hear(performance.now(), toDb(pair[0]), toDb(pair[1]) - makeup);
  }).catch(() => {}).finally(() => { micAsking = false; });
}
// To the right of the list, where there is room, and level with the button as far as that fits.
$("effectMenu").onbeforetoggle = (e) => {
  if (e.newState !== "open") return;
  const at = $("addEffect").getBoundingClientRect(), box = $("effectMenu");
  box.style.left = at.right + 10 + "px";
  requestAnimationFrame(() => {
    if (playing()) { box.style.left = eq.clamp(at.left, [12, innerWidth - box.offsetWidth - 12]) + "px"; box.style.top = Math.max(8, Math.min(at.bottom + 10, innerHeight - box.offsetHeight - 8)) + "px"; return; }
    box.style.top = eq.clamp(at.top + at.height / 2 - box.offsetHeight / 2, [56, Math.max(56, innerHeight - box.offsetHeight - 12)]) + "px"; });
};

// Hearing yourself, through the effects.
let listening = false, asio = null; // through the sound card's own driver, with this delay in ms
// As loud as everything else: the headphone's EQ lowers the sound, and this way goes past it.
const heard = () => ({ settings: mic.settings(st.mic, st.guitar, tuning), gain: 10 ** (eq.output(st).preamp / 20) });
function drawListen() {
  $("listen").setAttribute("aria-checked", listening);
  $("listenText").textContent = !listening ? t("Kapalı") : asio === null ? t("Açık") : t("Açık · ASIO, {x} ms", { x: fmt(asio, 0) });
  $("bufferText").textContent = listening && asio !== null ? t("Şu an {x} ms", { x: fmt(asio, 0) }) : "";
}
async function listen(on) {
  if (!on && !listening) return;
  try { ({ on: listening, asio } = await invoke("mic_listen", { on, ...heard(), buffer: st.buffer ?? null, device: st.micDevice ?? null })); } catch (e) { listening = false; notice(String(e), undefined, undefined, "error"); }
  drawListen();
}
$("listen").onclick = () => listen(!listening);
// Samples; none is automatic, 0 leaves what is set in the driver.
$("buffer").onchange = () => {
  if ($("buffer").value) st.buffer = +$("buffer").value; else delete st.buffer;
  save();
  if (listening) listen(true); // starts again with it
};
setInterval(() => { if (listening) listen(null); }, 1000); // it also ends by itself, as when a device is unplugged

// --- the In and Out levels -----------------------------------------------------
const FLOOR = -60, FALL = 30; // dB, dB a second
const bars = [...document.querySelectorAll("#in i, #out i")], levels = bars.map(() => FLOOR);
let rate = eq.FS, asked = 0, quiet = 0; // until `quiet` the sound may still be from the previous setting
const clip = (on) => $("out").classList.toggle("clip", on);
$("out").onclick = $("outName").onclick = () => { clip(false); $("out").blur(); };
async function meter(now) {
  if (now - asked < 30) return void requestAnimationFrame(meter);
  const o = eq.output(st), fall = Math.min(1, (now - asked) / 1000) * FALL; asked = now;
  // A low pass cannot be undone, so with one In misses what it cut.
  const bands = o.profile.bands.filter((b) => b.on && b.type !== "LP").map((b) => eq.coefs(b, rate));
  const m = await invoke("meter", { gain: 10 ** (o.preamp / 20), bands, device: st.outDevice ?? null }).catch(() => null);
  if (m?.rate) rate = m.rate;
  const peaks = m ? [...m.before, ...m.after] : [0, 0, 0, 0];
  bars.forEach((bar, i) => {
    const next = Math.max(FLOOR, levels[i] - fall, Math.min(0, 20 * Math.log10(peaks[i])));
    if (next !== levels[i]) bar.style.setProperty("--level", (levels[i] = next) / -FLOOR * 100 + 100 + "%");
  });
  // Above the safe point Windows may hold the sound just under full scale.
  if (now > quiet && Math.max(peaks[2], peaks[3]) >= (eq.overshoot(st) > 0.1 ? 0.985 : 1)) clip(true);
  requestAnimationFrame(meter); // stops with the window out of sight
}

// --- drawing --------------------------------------------------------------
function draw() { drawMic(); drawLists(); drawProfiles(); drawVolume(); drawEditor(); drawGraph(); }
function drawLists() {
  $("model").textContent = eq.phoneTitle(st.phone);
  $("power").setAttribute("aria-checked", st.power);
  $("powerText").textContent = t(st.power ? "EQ açık" : "EQ kapalı");
  drawOutput();
  $("match").checked = st.match;
}

// --- where the EQ runs ------------------------------------------------------
function drawOutput() {
  const names = deviceNames(running(outputs, st.outDevice));
  $("outputText").textContent = !names ? t("Hiçbir çıkışta çalışmıyor")
    : t(st.power ? "{x} çalışıyor" : "{x} kapalı", { x: lang === "tr" ? eq.on(names) : names });
  if (outputs.length && $("notice").dataset.kind === "output") notice();
}
async function refreshOutputs() {
  try { outputs = await invoke("outputs"); } catch { return; }
  if (st) drawOutput();
  await refreshMics();
}
const chooseOutputs = () => invoke("choose_outputs").then(() => ($("outputError").textContent = ""), (e) => ($("outputError").textContent = tError(String(e))));
$("changeOutput").onclick = () => openDevices($("changeOutput"), outputs, st?.outDevice, (id) => { if (id) st.outDevice = id; else delete st.outDevice; save(); drawOutput(); });
window.addEventListener("focus", refreshOutputs); // the choice is made in Equalizer APO's own window

function numberInput(label, value, key, step, set) {
  const [min, max] = eq.LIMITS[key];
  const i = el("input", { type: "number", min, max, step, value: Number(value.toFixed(2)), "aria-label": label });
  i.oninput = () => {
    if (i.value === "" || !i.validity.valid && !i.validity.stepMismatch) return;
    value = i.valueAsNumber; set(value); edited();
  };
  i.onchange = () => {
    if (Number.isFinite(i.valueAsNumber)) value = eq.clamp(i.valueAsNumber, eq.LIMITS[key]);
    i.value = value; set(value); edited();
  };
  return i;
}

// Bands, numbers and the dots on the graph are for experts: they show only after "İncele" in the right-click menu.
let editing = false;
const fixed = (p) => p.builtin || !!p.lock; // not to be changed
function lockPhone(p, lock) { const own = st.custom.find((c) => c.id === p.id); if (lock) own.lock = true; else delete own.lock; draw(); save(); }
function inspect(on) { editing = on; draw(); if (on) $("edit")?.focus(); }

function drawEditor() {
  const p = current(), box = $("editor"), own = !fixed(p);
  const top = box.querySelector(".scroll")?.scrollTop ?? 0;
  const bar = el("div", { className: "bar" });
  if (own && editing) {
    const name = el("input", { className: "name", value: p.name, maxLength: 40, "aria-label": t("Profil adı") });
    name.onchange = () => { name.value = p.name = name.value.trim() || p.name; drawLists(); drawProfiles(); drawGraph(); save(); };
    bar.append(name, el("label", { className: "num" }, t("Ön kazanç") + " ", numberInput(t("Ön kazanç, dB"), p.preamp, "preamp", 0.1, (v) => (p.preamp = v)), " dB"),
      el("button", { textContent: t("Otomatik"), onclick: () => { p.preamp = eq.clamp(-Math.ceil(eq.peak(p) * 10) / 10, eq.LIMITS.preamp); changed(); } }),
      el("span", { className: "grow" }),
      el("button", { textContent: t("Bant ekle"), className: "primary", onclick: () => { p.bands.push({ type: "PK", fc: 1000, gain: 0, q: 1, on: true }); selected = p.bands.length - 1; changed(); $("editor").querySelector(".scroll").scrollTop = 1e6; } }),
      el("button", { textContent: t("Sil"), className: "quiet danger", onclick: () => remove(p) }));
  } else {
    const about = t(p.source ?? "Senin profilin");
    bar.append(el("h2", { textContent: profileName(p) }),
      el("span", { className: "grow", textContent: `${about} · ${t("Ön kazanç")} ${signed(p.preamp)}` }));
    if (editing && p.lock) bar.append(el("button", { textContent: t("Kilidi aç"), onclick: () => lockPhone(p, false) }));
    if (editing) bar.append(el("button", { textContent: t("Kopyala ve düzenle"), onclick: () => { addProfile(freeName(t("{x} kopya", { x: profileName(p) })), p.bands, p.preamp); } }));
  }
  if (editing) bar.append(el("button", { id: "edit", className: "quiet", textContent: t("Kapat"), onclick: () => inspect(false) }));
  box.hidden = !editing; $("list").hidden = !box.hidden; // the numbers take the place of the list
  const rows = p.bands.map((b, i) => fixed(p)
    ? el("tr", {}, el("td", { textContent: t(eq.TYPES[b.type]) }), el("td", { textContent: hz(b.fc) }), el("td", { textContent: b.type === "LP" ? "–" : signed(b.gain) }), el("td", { textContent: fmt(b.q, 2) }))
    : editRow(p, b, i));
  const heads = [...(fixed(p) ? [] : [""]), t("Tür"), t("Frekans"), t("Kazanç"), "Q", ...(fixed(p) ? [] : [""])];
  const body = rows.length
    ? el("table", {}, el("thead", {}, el("tr", {}, ...heads.map((h) => el("th", { textContent: h })))), el("tbody", {}, ...rows))
    : el("p", { className: "empty", textContent: t("Henüz bant yok. “Bant ekle” ile başla.") });
  box.replaceChildren(bar, el("div", { className: "scroll" }, body));
  box.querySelector(".scroll").scrollTop = top;
}
function editRow(p, b, i) {
  const on = el("input", { type: "checkbox", checked: b.on, "aria-label": t("Bant açık"), onchange: () => { b.on = on.checked; edited(); } });
  const type = el("select", { "aria-label": t("Tür"), onchange: () => { b.type = type.value; edited(); } },
    ...Object.entries(eq.TYPES).map(([v, name]) => el("option", { value: v, textContent: t(name), selected: v === b.type })));
  const cells = [on, type,
    el("span", {}, numberInput(t("Frekans, Hz"), b.fc, "fc", 1, (v) => (b.fc = v)), " Hz"),
    el("span", {}, numberInput(t("Kazanç, dB"), b.gain, "gain", 0.1, (v) => (b.gain = v)), " dB"),
    numberInput("Q", b.q, "q", 0.05, (v) => (b.q = v)),
    el("button", { textContent: t("Kaldır"), className: "quiet danger", onclick: () => { p.bands.splice(i, 1); selected = -1; changed(); } })];
  const row = el("tr", { className: i === selected ? "sel" : "" }, ...cells.map((c) => el("td", {}, c)));
  row.onfocusin = () => select(i);
  return row;
}
function select(i) {
  selected = i;
  document.querySelectorAll("#editor tbody tr").forEach((r, n) => r.classList.toggle("sel", n === i));
  drawGraph();
}

// One graph: the headphone as measured, what the EQ does to it, and the result (their sum).
let measurements = null;
async function loadMeasurements() {
  try { measurements = await (await fetch("measurements.json")).json(); } catch { measurements = { targets: [], phones: {} }; }
  if (st) drawGraph();
}
// Lines to draw, back to front: { cls, name, note, data }. Switching the EQ off only fades its lines.
function graphLines(freqs) {
  const own = current(), m = measurements && eq.measured(measurements, st.phone, own);
  const p = editing && !own.builtin ? own : eq.mix(own, st.wet); // the editor is about the whole profile
  const gain = eq.response(p.bands, freqs), fix = { cls: "fix", name: t("Düzeltme"), data: gain };
  if (!m) return [fix];
  const raw = m.raw(freqs);
  return [{ cls: "raw", name: t("Normal hali"), note: m.who, data: raw }, fix,
    { cls: "result", name: t("Son hali"), note: st.power ? undefined : t("EQ kapalı"), data: raw.map((v, i) => v + gain[i]) }];
}

let geo = null, drag = null;
function drawGraph() {
  const box = $("graph"), W = box.clientWidth, H = box.clientHeight;
  if (!W || !H) return;
  document.querySelector("section").classList.toggle("off", !st.power);
  const m = { l: 0, r: 0, t: 14, b: 28 }; // edge to edge; the dB labels sit on the grid lines
  const step = Math.max(1, Math.floor((W - m.l - m.r) / 300));
  const n = Math.floor((W - m.l - m.r) / step), freqs = Array.from({ length: n + 1 }, (_, i) => 20 * 1000 ** (i / n));
  const every = graphLines(freqs), lines = every.filter((l) => !st.hidden?.includes(l.cls)), p = current(), dots = fixed(p) || !editing ? [] : p.bands;
  const all = [...every.flatMap((l) => l.data), ...dots.map((b) => b.gain)];
  let lo, hi;
  if (drag !== null) ({ lo, hi } = geo);
  else if (every.length > 1) [lo, hi] = [Math.max(-30, Math.min(-8, ...all) - 1), Math.min(25, Math.max(6, ...all) + 1)];
  else { hi = Math.max(10, Math.ceil(Math.max(...all.map(Math.abs)) / 5) * 5); lo = -hi; }
  const x = (f) => m.l + (Math.log10(f / 20) / 3) * (W - m.l - m.r);
  const y = (g) => m.t + ((hi - g) / (hi - lo)) * (H - m.t - m.b);
  geo = { W, H, m, lo, hi, x, y, freqs, every, lines,
    f: (px) => 20 * 1000 ** ((px - m.l) / (W - m.l - m.r)), g: (py) => hi - ((py - m.t) / (H - m.t - m.b)) * (hi - lo) };
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${eq.phoneTitle(st.phone)}, ${profileName(current())}. ${lines.map((l) => l.name).join(", ")}` });
  const gs = y(0) - y(5) < 24 ? 10 : 5, labels = []; // fewer lines where they would crowd
  for (let g = Math.ceil(lo / gs) * gs; g <= hi; g += gs) {
    s.append(svg("line", { x1: m.l, x2: W - m.r, y1: y(g), y2: y(g), class: g ? "grid" : "grid zero" }));
    if (y(g) > 22) labels.push(svg("text", { class: "db", x: 24, y: y(g) - 6 }, (g > 0 ? "+" : "") + g));
  }
  for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000])
    s.append(svg("line", { x1: x(f), x2: x(f), y1: m.t, y2: H - m.b, class: "grid" }),
      svg("text", { x: f === 20 ? 24 : f === 20000 ? W - 24 : x(f), y: H - 9, "text-anchor": f === 20 ? "start" : f === 20000 ? "end" : "middle" }, f >= 1000 ? f / 1000 + "k" : f));
  const path = (l) => l.data.map((g, i) => `${x(freqs[i]).toFixed(1)} ${y(eq.clamp(g, [lo, hi])).toFixed(1)}`).join("L");
  for (const l of every) s.append(svg("path", { class: `curve ${l.cls}${lines.includes(l) ? "" : " gone"}`, d: "M" + path(l) }));
  s.append(...labels, svg("line", { class: "cross", y1: m.t, y2: H - m.b, visibility: "hidden" }));
  dots.forEach((b, i) => s.append(svg("circle", { class: `dot${i === selected ? " sel" : ""}${b.on ? "" : " muted"}`, cx: x(b.fc), cy: y(b.gain), r: 7, "data-i": i })));
  $("legend").replaceChildren(...every.map((l) => el("button", { className: l.cls + (lines.includes(l) ? "" : " gone"), "aria-pressed": lines.includes(l), onclick: () => toggleLine(l.cls) }, el("i"), el("span", { textContent: l.name }),
    ...(l.note ? [el("em", { textContent: `(${l.note})` })] : []))),
    ...(measurements && every.length === 1 ? [el("em", { textContent: t("Bu kulaklığın açık ölçümü yok, sadece düzeltme görünüyor.") })] : []));
  box.querySelector("svg")?.remove();
  box.prepend(s);
}
// The line under the pointer, on the graph or in the legend, stays; the others fade.
function focusLine(cls) { document.querySelector("section").dataset.focus = cls ?? ""; }
function lineAt(px, py) {
  const { m, W, lo, hi, y, freqs, lines } = geo, step = (W - m.l - m.r) / (freqs.length - 1), mid = Math.round((px - m.l) / step);
  let best = null, near = 12;
  for (const l of lines)
    for (let i = Math.max(0, mid - 12); i <= Math.min(freqs.length - 1, mid + 12); i++) {
      const d = Math.hypot(m.l + i * step - px, y(eq.clamp(l.data[i], [lo, hi])) - py);
      if (d < near) { near = d; best = l.cls; }
    }
  return best;
}
// Clicking a line's name hides it from the graph or brings it back. The sound does not change.
function toggleLine(cls) {
  const hide = !st.hidden?.includes(cls);
  st.hidden = hide ? [...(st.hidden ?? []), cls] : st.hidden.filter((c) => c !== cls);
  geo.lines = geo.every.filter((l) => !st.hidden.includes(l.cls));
  // Changed in place: a redraw would replace the elements and skip the animation.
  for (const n of document.querySelectorAll(`.curve.${cls}, #legend > .${cls}`)) n.classList.toggle("gone", hide);
  $("legend").querySelector("." + cls).setAttribute("aria-pressed", !hide);
  focusLine(hide ? null : cls);
  save();
}
$("legend").onpointerover = (e) => focusLine(e.target.closest("#legend > button:not(.gone)")?.className);
$("legend").onpointerleave = () => focusLine();
const tip = el("div", { className: "tip", hidden: true });
$("graph").append(tip);
function hover(e) {
  const r = $("graph").getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const { m, W, H, freqs, lines, f } = geo, inside = lines.length && px >= m.l && px <= W - m.r && py < H - m.b;
  const line = $("graph").querySelector(".cross");
  tip.hidden = !inside; line.setAttribute("visibility", inside ? "visible" : "hidden");
  focusLine(inside && drag === null && e.target.dataset?.i === undefined ? lineAt(px, py) : null);
  if (!inside) return;
  const i = Math.round(((px - m.l) / (W - m.l - m.r)) * (freqs.length - 1));
  line.setAttribute("x1", px); line.setAttribute("x2", px);
  tip.replaceChildren(el("div", { textContent: hz(f(px)) }), ...lines.map((l) =>
    el("div", { className: l.cls }, el("i"), `${l.name}  ${signed(l.data[i])}`)));
  tip.style.left = (px > W - 190 ? px - tip.offsetWidth - 14 : px + 14) + "px";
  tip.style.top = eq.clamp(py - 30, [6, H - tip.offsetHeight - 6]) + "px";
}
$("graph").onpointerdown = (e) => {
  const i = e.target.dataset?.i;
  if (i === undefined) return;
  drag = Number(i); select(drag); $("graph").setPointerCapture(e.pointerId);
};
$("graph").onpointermove = (e) => {
  if (drag !== null) {
    const r = $("graph").getBoundingClientRect(), b = current().bands[drag];
    b.fc = Math.round(eq.clamp(geo.f(e.clientX - r.left), eq.LIMITS.fc));
    b.gain = Math.round(eq.clamp(geo.g(e.clientY - r.top), eq.LIMITS.gain) * 10) / 10;
    drawGraph(); save();
  }
  hover(e);
};
$("graph").onpointerup = $("graph").onpointercancel = () => { if (drag !== null) { drag = null; changed(); } };
$("graph").onpointerleave = () => { if (drag === null) { focusLine(); tip.hidden = true; $("graph").querySelector(".cross")?.setAttribute("visibility", "hidden"); } };
$("graph").addEventListener("wheel", (e) => {
  const b = !fixed(current()) && current().bands[selected];
  if (!b) return;
  e.preventDefault();
  b.q = eq.clamp(Math.round(b.q * (e.deltaY < 0 ? 1.1 : 1 / 1.1) * 100) / 100, eq.LIMITS.q);
  changed();
}, { passive: false });
new ResizeObserver(() => st && drawGraph()).observe($("graph"));

// --- wiring ---------------------------------------------------------------
$("power").onclick = () => { st.power = !st.power; changed(); };
$("match").onchange = () => { st.match = $("match").checked; changed(); };
$("phone").onclick = openPicker;
loadMeasurements();
function showSection(name) {
  for (const b of document.querySelectorAll("[data-section]")) {
    b.setAttribute("aria-current", b.dataset.section === name);
    $("settings-" + b.dataset.section).hidden = b.dataset.section !== name;
  }
  document.querySelector(".sections").scrollTop = 0;
}
for (const b of document.querySelectorAll("[data-section]")) b.onclick = () => showSection(b.dataset.section);
// Settings cover the app but not the title bar, so the window can still be moved and closed.
function openSettings(open) {
  document.querySelector("main").inert = open;
  if (open) { $("buffer").value = st?.buffer ?? ""; $("buffer").disabled = !st; drawListen(); autostart(null); refreshOutputs(); showSection("general"); $("settingsDialog").show(); $("settingsClose").focus(); }
  else { $("settingsDialog").close(); $("settings").focus(); }
}
$("settings").onclick = () => openSettings(true);
const OPEN = ":popover-open" + (CSS.supports("selector(select:open)") ? ", select:open" : "");
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector(OPEN)) return; // an open menu closes first
  if ($("settingsDialog").open) openSettings(false);
  else if (tuning) tune(false);
  $("phoneDialog").close();
});
$("settingsClose").onclick = () => openSettings(false);
$("phoneClose").onclick = () => $("phoneDialog").close();
$("phoneDialog").onclose = () => { document.querySelector("main").inert = false; $("phone").focus(); };
$("phoneSearch").oninput = () => { brand = $("phoneSearch").value.trim() ? null : undefined; drawPhones(); };
for (const b of document.querySelectorAll("#kinds button")) b.onclick = () => { setKind(b.dataset.kind); drawPhones(); };
for (const page of ["opra", "source"]) $(page).onclick = () => invoke("open_page", { page }).catch(() => {});
$("phoneDialog").onkeydown = (e) => {
  const list = $("brands").contains(document.activeElement) ? $("brands") : $("phones");
  const all = [...list.querySelectorAll("button")], i = all.indexOf(document.activeElement);
  if (e.key === "Enter" && e.target === $("phoneSearch")) { e.preventDefault(); if (e.target.value.trim()) all[0]?.parentElement.pick(); }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  (e.key === "ArrowDown" ? all[Math.min(i + 1, all.length - 1)] : all[i - 1] ?? $("phoneSearch"))?.focus();
};
function openImport() { $("importName").value = freeName(t("Yeni profil")); $("importText").value = ""; $("importError").textContent = ""; $("importDialog").showModal(); $("importText").focus(); }
$("importOk").onclick = (e) => {
  const r = eq.parse($("importText").value);
  if (r.bands.length && !r.skipped.length) return addProfile(freeName($("importName").value.trim() || t("Yeni profil")), r.bands, r.preamp);
  e.preventDefault();
  $("importError").textContent = r.skipped.length ? t("Bu satır desteklenmiyor: {x}", { x: r.skipped[0] }) : t("Metinde filtre bulamadım. “Filter” ile başlayan satırlar olmalı.");
};
// After a mouse click, focus leaves the button so Space keeps switching the EQ.
document.addEventListener("click", (e) => { if (e.detail) e.target.closest?.("button")?.blur(); });
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat || !ready || drag !== null || document.querySelector("dialog[open]") || e.target.closest("input:not([type=radio]),select,textarea,button")) return;
  e.preventDefault();
  if (!tuning) $(page === "phone" ? "power" : "micPower").click();
});

// Right click: one menu for the whole app. On a row it is about that row's EQ, elsewhere about the one in use.
const menu = $("menu"), [copyButton, inspectButton, phoneLock] = menu.children;
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (!st || menu.contains(e.target)) return;
  if (page !== "phone" && !$("settingsDialog").open) {
    const chip = e.target.closest?.("#micProfiles button.chip");
    const row = e.target.closest?.("#effects .effect");
    if (chip) openProfileMenu(chip.profile, e.clientX, e.clientY);
    else if (row && naming !== row.effect) openEffectMenu(row.effect, e.clientX, e.clientY);
    return; // the other menu is about the headphone's EQ
  }
  const row = e.target.closest?.("#phones li, #profiles li"), copy = row?.copy ?? (() => asText(st.phone, current()));
  // Showing the numbers of another profile means switching to it.
  inspectButton.hidden = $("settingsDialog").open || $("importDialog").open || (!row && editing);
  inspectButton.onclick = () => { menu.hidePopover(); row?.select?.(); if ($("phoneDialog").open) $("phoneDialog").close(); inspect(true); };
  (document.querySelector("dialog:modal") ?? document.body).append(menu); // outside an open dialog it could not be clicked
  const own = row?.profile && !row.profile.builtin ? row.profile : null;
  phoneLock.hidden = !own;
  phoneLock.textContent = t(own?.lock ? "Kilidi aç" : "Kilitle");
  phoneLock.onclick = () => { menu.hidePopover(); lockPhone(own, !own.lock); };
  copyButton.textContent = t("EQ’yu kopyala");
  copyButton.onclick = async () => {
    try { await navigator.clipboard.writeText(copy()); copyButton.textContent = t("Kopyalandı"); } catch { copyButton.textContent = t("Kopyalanamadı"); }
    setTimeout(() => menu.hidePopover(), 800);
  };
  menu.hidePopover(); menu.showPopover();
  menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 6) + "px";
  menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 6) + "px";
});

// The theme is saved with the rest; localStorage only avoids a flash of the default one at start.
const themes = [...document.querySelectorAll(".themes input")];
function setTheme(name) {
  document.documentElement.dataset.theme = name;
  for (const t of themes) t.checked = t.value === name;
}
for (const t of themes) t.onchange = () => { localStorage.setItem("theme", t.value); setTheme(t.value); if (st) { st.theme = t.value; save(); } };
setTheme(themes.find((t) => t.value === localStorage.getItem("theme"))?.value ?? "black");

// The page itself is in Turkish; every text and label in it is replaced from its Turkish original.
const texts = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
while (walker.nextNode()) if (walker.currentNode.data.trim()) texts.push([walker.currentNode, walker.currentNode.data]);
const labels = ["aria-label", "placeholder"].flatMap((a) => [...document.querySelectorAll(`[${a}]`)].map((n) => [n, a, n.getAttribute(a)]));
function setLanguage(name) {
  setLang(name);
  document.documentElement.lang = lang;
  for (const [n, text] of texts) n.data = text.replace(text.trim(), () => t(text.trim()));
  for (const [n, a, text] of labels) n.setAttribute(a, t(text));
  for (const b of languages) b.setAttribute("aria-pressed", b.dataset.lang === lang);
  invoke("tray_menu", { open: t("Aç"), quit: t("Çık") }).catch(() => {});
}
const languages = [...document.querySelectorAll("[data-lang]")];
for (const b of languages) b.onclick = () => {
  localStorage.setItem("lang", b.dataset.lang); setLanguage(b.dataset.lang);
  if (!$("notice").hidden) notice(...shown);
  drawUpdate();
  tunerBox = null;
  if (st) { st.lang = lang; draw(); save(); }
};
setLanguage(localStorage.getItem("lang") ?? (navigator.language.startsWith("tr") ? "tr" : "en"));

// --- updates ----------------------------------------------------------------
let version = "", available = null, updateState = ""; // "", "checking", "current", "installing" or an error
async function settle() {
  clearTimeout(timer); flush();
  for (let i = 0; i < 100 && (writing || dirty); i++) await new Promise((r) => setTimeout(r, 10));
}
function drawUpdate() {
  const busy = updateState === "installing", checking = updateState === "checking";
  $("version").textContent = version && t("Sürüm {x}", { x: version });
  $("update").hidden = !available; $("update").disabled = $("updateNow").disabled = busy;
  $("update").textContent = t(busy ? "İndiriliyor…" : "Güncelle");
  $("updateNow").hidden = !available; $("updateCheck").hidden = !!available; $("updateCheck").disabled = checking;
  $("updateText").textContent = checking ? t("Denetleniyor…") : busy ? t("İndiriliyor…") : updateState === "current" ? t("Program güncel.")
    : updateState ? tError(updateState) : available ? t("Sürüm {x} hazır.", { x: available }) : "";
}
// Most checks are silent and only bring up the button; one asked for by hand also tells that nothing is new, or what went wrong.
let checked = -Infinity;
async function checkUpdate(asked) {
  if (updateState === "installing" || updateState === "checking") return;
  if (asked) { updateState = "checking"; drawUpdate(); }
  checked = performance.now();
  let result = "";
  try { available = await invoke("update_check") || null; if (!available) result = "current"; } catch (e) { result = String(e); }
  if (updateState !== "installing" && (asked || (available && updateState === "current"))) updateState = asked ? result : "";
  drawUpdate();
}
async function installUpdate() {
  updateState = "installing"; drawUpdate();
  await settle();
  try { await invoke("update_install"); } catch (e) { updateState = String(e); drawUpdate(); }
}
$("updateCheck").onclick = () => checkUpdate(true);
$("update").onclick = async () => { await installUpdate(); if (updateState !== "installing") notice(updateState, "Tekrar dene", installUpdate, "error"); };
$("updateNow").onclick = installUpdate;
window.__TAURI__?.app.getVersion().then((v) => { version = v; drawUpdate(); }).catch(() => {});
// At start, when the window is used again and now and then in between, so a new version shows up by itself.
if (window.__TAURI__) {
  const look = (after) => { if (!available && performance.now() - checked >= after) checkUpdate(false); };
  look(0);
  addEventListener("focus", () => look(60e3));
  setInterval(() => look(0), 10 * 60e3);
}

const appWindow = window.__TAURI__?.window.getCurrentWindow();
$("caption").hidden = !appWindow;
for (const b of document.querySelectorAll("[data-window]")) b.onclick = async () => {
  if (b.dataset.window === "close") { // closing ends this page, so write the last change first
    if (tuning) tune(false);
    await settle();
  }
  appWindow[b.dataset.window]();
};
async function autostart(on) {
  try { $("autostart").checked = await invoke("autostart", { on }); $("autostartError").textContent = ""; }
  catch (e) { $("autostart").checked = on === false; $("autostartError").textContent = tError(String(e)); }
}
$("autostart").onchange = () => autostart($("autostart").checked);

const sound = (config) => config.replace(/^#.*\r?\n/gm, "").replace(/javelin-mic-\w+/, ""); // comments and the plug-in may differ between versions
async function start() {
  let first = false;
  try {
    const d = await invoke("load");
    if (d.state?.version === 2) st = d.state;
    else {
      const hd600 = eq.toPhone((await loadDatabase()).find((r) => r[0] === eq.HD600));
      first = !d.state;
      st = d.state ? eq.migrate(d.state, hd600) : eq.initialState(hd600);
    }
    // Not a usable file: stop here, so nothing can be saved over it.
    if (!Array.isArray(st.custom) || !st.phone?.profiles?.length || !st.picks) throw "Profil dosyası bozuk";
    outputs = d.outputs;
    st.lang ??= d.state ? "tr" : lang; // before there was a choice, the app was Turkish
    if (st.lang !== lang) { setLanguage(st.lang); drawUpdate(); }
    localStorage.setItem("lang", lang);
    if ("headroom" in st) { delete st.headroom; delete st.trim; } // an earlier build had a switch for it
    st = eq.single(st);
    const voices = () => JSON.stringify([st.mic, st.guitar]), oldMic = st.mic && voices();
    for (const [k, v] of Object.entries(mic.upgrade(st))) if (v) st[k] = v;
    const hadMic = !!st.mic;
    ready = true;
    await refreshMics();
    if (st.unlimited === undefined && st.trim > 0) { // from before the Safe Headroom switch
      const old = { ...st, unlimited: true };
      if (st.trim > 0.15) st = old; // clearly wanted: it stays as loud as it was
      else { st.trim = 0; if (sound(d.config) === sound(eq.render(old, plugin))) { d.config = eq.render(st, plugin); save(); } }
    }
    if (st.theme) { setTheme(st.theme); localStorage.setItem("theme", st.theme); }
    else if (localStorage.getItem("theme")) { st.theme = localStorage.getItem("theme"); if (d.state && sound(d.config) === sound(eq.render(st, plugin))) save(); }
    if (!outputs.length) notice("EQ hiçbir ses çıkışında kurulu değil. Kulaklığını taktığın çıkışı işaretle.", "Çıkış seç", chooseOutputs, "output");
    else if (plugin && st.mic && oldMic && oldMic !== voices()) save(); // the same effects, written the new way
    else if (hadMic === !!st.mic && sound(d.config) !== sound(eq.render(st, plugin))) notice("Seçili EQ henüz uygulanmadı.", "Uygula", save);
    else if (plugin && st.mic && !d.config.includes(plugin) && eq.render(st, plugin).includes(plugin)) save(); // a newer plug-in
  } catch (e) {
    if (!ready) st = null;
    notice(String(e), "Tekrar dene", start, "error");
  }
  $("micBody").inert = document.querySelector(".body").inert = document.querySelector(".main-header").inert = !ready;
  if (!st) return;
  draw(); showUsed();
  if (!asked) meter(performance.now());
  if (!metering) { metering = true; requestAnimationFrame(micMeter); }
  if (first) openPicker();
  const row = (await loadDatabase().catch(() => [])).find((r) => r[0] === st.phone.id); // the list may have grown since it was saved
  if (row) { st = eq.refresh(st, row); drawProfiles(); }
}
start();
