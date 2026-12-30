import * as eq from "./eq.js";
import { LOGOS } from "./brands.js";
import { lang, setLang, t, tError, profileName } from "./lang.js";

// In a plain browser (no Tauri) the app runs against localStorage, for UI work only.
const invoke = window.__TAURI__?.core.invoke ?? (async (cmd, args) => {
  if (cmd === "apply") return void localStorage.setItem("demo", JSON.stringify(args));
  const outputs = ["Focusrite USB Audio"];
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
  quiet = performance.now() + 500; clip(false);
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flush, 80);
}
async function flush() {
  if (writing || !dirty) return; // the running write picks up newer changes when it ends
  writing = true; dirty = false;
  try {
    await invoke("apply", { config: eq.render(st), state: st });
    if ($("notice").dataset.kind !== "undo") notice();
  } catch (e) {
    notice(String(e), "Tekrar dene", save, "error");
  }
  writing = false;
  if (dirty) flush();
}
// `text` is a Turkish text, or a function when it has values in it.
let shown = [];
function notice(text, action, run, kind = "") {
  shown = [text, action, run, kind];
  const n = $("notice"), [span, btn] = n.children;
  n.hidden = !text; n.className = kind; n.dataset.kind = kind;
  span.textContent = typeof text === "function" ? text() : tError(text ?? "");
  btn.hidden = !action; btn.textContent = t(action ?? "");
  btn.onclick = () => { notice(); run(); };
}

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
    return el("li", { copy: () => asText(st.phone, p), select: () => { if (p.id !== st.a) use(p.id); } }, b);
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
  $("wet").value = wet; $("wet").style.setProperty("--wet", wet / 100);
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

// --- the In and Out levels -----------------------------------------------------
const FLOOR = -60, FALL = 30; // dB, dB a second
const bars = [...document.querySelectorAll(".meter i")], levels = bars.map(() => FLOOR);
let rate = eq.FS, asked = 0, quiet = 0; // until `quiet` the sound may still be from the previous setting
const clip = (on) => $("out").classList.toggle("clip", on);
$("out").onclick = $("outName").onclick = () => { clip(false); $("out").blur(); };
async function meter(now) {
  if (now - asked < 30) return void requestAnimationFrame(meter);
  const o = eq.output(st), fall = Math.min(1, (now - asked) / 1000) * FALL; asked = now;
  // A low pass cannot be undone, so with one In misses what it cut.
  const bands = o.profile.bands.filter((b) => b.on && b.type !== "LP").map((b) => eq.coefs(b, rate));
  const m = await invoke("meter", { gain: 10 ** (o.preamp / 20), bands }).catch(() => null);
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
function draw() { drawLists(); drawProfiles(); drawVolume(); drawEditor(); drawGraph(); }
function drawLists() {
  $("model").textContent = eq.phoneTitle(st.phone);
  $("power").setAttribute("aria-checked", st.power);
  $("powerText").textContent = t(st.power ? "EQ açık" : "EQ kapalı");
  drawOutput();
  $("match").checked = st.match;
}

// --- where the EQ runs ------------------------------------------------------
function drawOutput() {
  $("outputText").textContent = !outputs.length ? t("Hiçbir çıkışta çalışmıyor")
    : t(st.power ? "{x} çalışıyor" : "{x} kapalı", { x: lang === "tr" ? eq.on(outputs.join(", ")) : outputs.join(", ") });
  if (outputs.length && $("notice").dataset.kind === "output") notice();
}
async function refreshOutputs() {
  try { outputs = await invoke("outputs"); } catch { return; }
  if (st) drawOutput();
}
const chooseOutputs = () => invoke("choose_outputs").then(() => ($("outputError").textContent = ""), (e) => ($("outputError").textContent = tError(String(e))));
$("changeOutput").onclick = chooseOutputs;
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
function inspect(on) { editing = on; draw(); if (on) $("edit")?.focus(); }

function drawEditor() {
  const p = current(), box = $("editor"), own = !p.builtin;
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
    const about = t(own ? "Senin profilin" : p.source);
    bar.append(el("h2", { textContent: profileName(p) }),
      el("span", { className: "grow", textContent: `${about} · ${t("Ön kazanç")} ${signed(p.preamp)}` }));
    if (editing) bar.append(el("button", { textContent: t("Kopyala ve düzenle"), onclick: () => { addProfile(freeName(t("{x} kopya", { x: profileName(p) })), p.bands, p.preamp); } }));
  }
  if (editing) bar.append(el("button", { id: "edit", className: "quiet", textContent: t("Kapat"), onclick: () => inspect(false) }));
  box.hidden = !editing; $("list").hidden = !box.hidden; // the numbers take the place of the list
  const rows = p.bands.map((b, i) => p.builtin
    ? el("tr", {}, el("td", { textContent: t(eq.TYPES[b.type]) }), el("td", { textContent: hz(b.fc) }), el("td", { textContent: b.type === "LP" ? "–" : signed(b.gain) }), el("td", { textContent: fmt(b.q, 2) }))
    : editRow(p, b, i));
  const heads = [...(p.builtin ? [] : [""]), t("Tür"), t("Frekans"), t("Kazanç"), "Q", ...(p.builtin ? [] : [""])];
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
  const every = graphLines(freqs), lines = every.filter((l) => !st.hidden?.includes(l.cls)), p = current(), dots = p.builtin || !editing ? [] : p.bands;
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
  const b = !current().builtin && current().bands[selected];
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
  if (open) { autostart(null); refreshOutputs(); showSection("general"); $("settingsDialog").show(); $("settingsClose").focus(); }
  else { $("settingsDialog").close(); $("settings").focus(); }
}
$("settings").onclick = () => openSettings(true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector(":popover-open")) return; // an open menu closes first
  if ($("settingsDialog").open) openSettings(false);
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
  $("power").click();
});

// Right click: one menu for the whole app. On a row it is about that row's EQ, elsewhere about the one in use.
const menu = $("menu"), [copyButton, inspectButton] = menu.children;
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (!st || menu.contains(e.target)) return;
  const row = e.target.closest?.("#phones li, #profiles li"), copy = row?.copy ?? (() => asText(st.phone, current()));
  // Showing the numbers of another profile means switching to it.
  inspectButton.hidden = $("settingsDialog").open || $("importDialog").open || (!row && editing);
  inspectButton.onclick = () => { menu.hidePopover(); row?.select?.(); if ($("phoneDialog").open) $("phoneDialog").close(); inspect(true); };
  (document.querySelector("dialog:modal") ?? document.body).append(menu); // outside an open dialog it could not be clicked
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
setTheme(themes.find((t) => t.value === localStorage.getItem("theme"))?.value ?? "graphite");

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
    await settle();
  }
  appWindow[b.dataset.window]();
};
async function autostart(on) {
  try { $("autostart").checked = await invoke("autostart", { on }); $("autostartError").textContent = ""; }
  catch (e) { $("autostart").checked = on === false; $("autostartError").textContent = tError(String(e)); }
}
$("autostart").onchange = () => autostart($("autostart").checked);

const sound = (config) => config.replace(/^#.*\r?\n/gm, ""); // comments may differ between versions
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
    ready = true;
    if (st.unlimited === undefined && st.trim > 0) { // from before the Safe Headroom switch
      const old = { ...st, unlimited: true };
      if (st.trim > 0.15) st = old; // clearly wanted: it stays as loud as it was
      else { st.trim = 0; if (sound(d.config) === sound(eq.render(old))) { d.config = eq.render(st); save(); } }
    }
    if (st.theme) { setTheme(st.theme); localStorage.setItem("theme", st.theme); }
    else if (localStorage.getItem("theme")) { st.theme = localStorage.getItem("theme"); if (d.state && sound(d.config) === sound(eq.render(st))) save(); }
    if (!outputs.length) notice("EQ hiçbir ses çıkışında kurulu değil. Kulaklığını taktığın çıkışı işaretle.", "Çıkış seç", chooseOutputs, "output");
    else if (sound(d.config) !== sound(eq.render(st))) notice("Seçili EQ henüz uygulanmadı.", "Uygula", save);
  } catch (e) {
    if (!ready) st = null;
    notice(String(e), "Tekrar dene", start, "error");
  }
  document.querySelector(".body").inert = document.querySelector(".main-header").inert = !ready;
  if (!st) return;
  draw(); showUsed();
  if (!asked) meter(performance.now());
  if (first) openPicker();
  const row = (await loadDatabase().catch(() => [])).find((r) => r[0] === st.phone.id); // the list may have grown since it was saved
  if (row) { st = eq.refresh(st, row); drawProfiles(); }
}
start();
