import * as eq from "./eq.js";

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
const fmt = (v, d = 1) => v.toLocaleString("tr-TR", { maximumFractionDigits: d });
const signed = (v) => (v > 0.05 ? "+" : "") + fmt(Math.abs(v) < 0.05 ? 0 : v) + " dB";
const hz = (f) => (f >= 1000 ? fmt(f / 1000, 2) + " kHz" : fmt(f, 0) + " Hz");

let st = null;
let outputs = [], ready = false, selected = -1, timer = 0, writing = false, dirty = false;
const current = () => eq.find(st, st[st.active]);

// --- saving ---------------------------------------------------------------
function changed() {
  if ($("notice").dataset.kind === "undo") notice(); // undoing later would drop newer edits
  draw(); save();
}
// For edits made in the table: a full redraw would steal keyboard focus.
function edited() {
  if ($("notice").dataset.kind === "undo") notice();
  drawGraph(); drawPreampNote(); save();
}
function save() {
  if (!ready) return;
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
function notice(text, action, run, kind = "") {
  const n = $("notice"), [span, btn] = n.children;
  n.hidden = !text; n.className = kind; n.dataset.kind = kind;
  span.textContent = text ?? "";
  btn.hidden = !action; btn.textContent = action ?? "";
  btn.onclick = () => { notice(); run(); };
}

// --- actions --------------------------------------------------------------
function pick(slot) { st.active = slot; st.power = true; selected = -1; changed(); }
function use(id) { st[st.active] = id; st.power = true; selected = -1; changed(); }
function addProfile(name, bands, preamp) {
  const id = "p" + Date.now().toString(36);
  st.custom.push({ id, phone: st.phone.id, name, bands: structuredClone(bands), preamp });
  use(id);
}
function freeName(base) {
  const names = new Set(eq.allProfiles(st).map((p) => p.name));
  let name = base;
  for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
  return name;
}
function remove(p) {
  const before = structuredClone(st);
  st.custom = st.custom.filter((c) => c.id !== p.id);
  for (const s of ["a", "b"]) if (st[s] === p.id) st[s] = st.compare ? "none" : st.phone.profiles[0].id;
  selected = -1;
  changed();
  notice(`“${p.name}” silindi.`, "Geri al", () => { st = before; changed(); }, "undo");
}

// --- choosing a headphone ---------------------------------------------------
const KINDS = { in_ear: "Kulak içi", over_the_ear: "Kulak üstü", on_ear: "Kulağa oturan", earbuds: "Klasik kulakiçi" };
let database;
const loadDatabase = () => (database ??= fetch("opra.json").then((r) => r.json()).catch((e) => { database = null; throw e; }));
let openId = null; // the headphone whose profiles are unfolded
async function openPicker() {
  openId = st.phone.id;
  const row = (await loadDatabase().catch(() => [])).find((r) => r[0] === st.phone.id);
  if (row) st = eq.refresh(st, row);
  $("phoneSearch").value = "";
  if (!$("phoneDialog").open) $("phoneDialog").showModal();
  $("phoneSearch").focus();
  await drawPhones();
  $("phones").querySelector(".sub [aria-current=true]")?.scrollIntoView({ block: "nearest" });
}
async function drawPhones() {
  const list = $("phones"), info = $("phoneInfo");
  let db;
  try { db = await loadDatabase(); } catch { info.textContent = "Kulaklık listesi açılamadı."; return; }
  const q = $("phoneSearch").value, found = eq.search(db, q);
  const rows = q.trim() ? found.slice(0, 60) : [st.phone.id, ...Object.keys(st.picks).reverse()].map((id) => db.find((r) => r[0] === id)).filter(Boolean);
  info.textContent = !q.trim() ? `${fmt(db.length)} kulaklık içinde ara.`
    : !found.length ? "Bulunamadı. Daha kısa yazmayı dene."
    : found.length > rows.length ? `${fmt(found.length)} sonuç var, ilk ${rows.length} tanesi görünüyor.` : `${found.length} sonuç`;
  list.replaceChildren(...rows.map(phoneRow));
}
function phoneRow(r) {
  const here = r[0] === st.phone.id, open = r[0] === openId;
  const li = el("li", { "data-id": r[0] }, el("div", { className: "phone" + (here ? " here" : "") },
    el("button", { className: "pick", onclick: () => choose(r), "aria-current": here },
      el("span", {}, el("b", { textContent: r[2] }), el("small", { textContent: `${r[1]} · ${KINDS[r[3]] ?? "Kulaklık"}` }))),
    el("button", { className: "unfold", "aria-expanded": open, textContent: `${r[4].length + (r[0] === eq.HD600) + st.custom.filter((c) => c.phone === r[0]).length} profil`,
      onclick: () => { openId = open ? null : r[0]; refold(r); } })));
  li.select = () => { if (!here) choose(r); };
  li.copy = () => { const s = here ? st : eq.usePhone(st, eq.toPhone(r)); return eq.text(s.phone, eq.find(s, s[s.active])); };
  if (open) li.append(profileList(r, here));
  return li;
}
// Redraws the list in place, so unfolding does not lose the scroll position or the keyboard focus.
async function refold(r) {
  const top = $("phones").scrollTop;
  await drawPhones();
  $("phones").scrollTop = top;
  const i = [...$("phones").children].find((li) => li.dataset.id === r[0]);
  i?.querySelector(".unfold").focus();
  i?.scrollIntoView({ block: "nearest" });
}
function profileList(r, here) {
  const phone = here ? st.phone : eq.toPhone(r), best = phone.profiles[0]?.id, used = here ? st[st.active] : null;
  const all = eq.allProfiles({ ...st, phone }).filter((p) => p.id !== "none" || (here && st.compare));
  const item = (p) => {
    const b = el("button", { className: "pick", onclick: () => choose(r, p.id), "aria-current": p.id === used },
      el("span", {}, p.name, el("small", { textContent: p.source ?? (p.builtin ? "Ses düzeltilmeden geçer" : "Senin profilin") })));
    if (p.id === best) b.append(el("small", { className: "best", textContent: "Önerilen" }));
    if (here && st.compare) for (const s of ["a", "b"]) if (st[s] === p.id) b.append(el("em", { className: `tag ${s}`, textContent: s.toUpperCase() }));
    return el("li", { copy: () => eq.text(phone, p), select: () => { if (p.id !== used) choose(r, p.id); } }, b);
  };
  return el("div", { className: "sub" }, el("ul", {}, ...all.map(item)));
}
// New profiles belong to the unfolded headphone, or to the one in use.
let createFor = null;
$("createMenu").onbeforetoggle = async (e) => {
  if (e.newState !== "open") return;
  const at = $("create").getBoundingClientRect(); // right above the button, right edges aligned
  $("createMenu").style.right = innerWidth - at.right + "px"; $("createMenu").style.bottom = innerHeight - at.top + 6 + "px";
  const id = openId ?? st.phone.id;
  createFor = null; $("createFor").textContent = "";
  createFor = (await loadDatabase()).find((r) => r[0] === id);
  $("createFor").textContent = createFor ? `${createFor[1]} ${createFor[2]} için` : "";
};
$("createEmpty").onclick = () => { $("createMenu").hidePopover(); if (createFor) choose(createFor); editing = true; addProfile(freeName("Profilim"), [], 0); };
$("createText").onclick = () => { $("createMenu").hidePopover(); if (createFor) choose(createFor); openImport(); };
// Picks a headphone, and one of its profiles if given; otherwise its last used or recommended one.
function choose(row, profile) {
  if ($("phoneDialog").open) $("phoneDialog").close();
  if (row[0] !== st.phone.id) {
    st = eq.usePhone(st, eq.toPhone(row));
    st.power = true; selected = -1;
    if (!profile) changed();
  }
  if (profile) use(profile);
}

// --- drawing --------------------------------------------------------------
function draw() { drawLists(); drawEditor(); drawGraph(); }
function drawLists() {
  const p = current();
  $("model").textContent = eq.phoneTitle(st.phone); $("profile").textContent = p.source ? `${p.name} · ${p.source}` : p.name;
  $("power").setAttribute("aria-checked", st.power);
  $("powerText").textContent = st.power ? "EQ açık" : "EQ kapalı";
  drawOutput();
  $("match").checked = st.match; $("compare").checked = st.compare;
  $("slots").hidden = !st.compare;
  for (const b of document.querySelectorAll(".slot")) {
    b.setAttribute("aria-pressed", b.dataset.slot === st.active);
    b.lastElementChild.textContent = eq.find(st, st[b.dataset.slot]).name;
  }
}

// --- where the EQ runs ------------------------------------------------------
function drawOutput() {
  $("outputText").textContent = outputs.length ? `${eq.on(outputs.join(", "))} ${st.power ? "çalışıyor" : "kapalı"}` : "Hiçbir çıkışta çalışmıyor";
  if (outputs.length && $("notice").dataset.kind === "output") notice();
}
async function refreshOutputs() {
  try { outputs = await invoke("outputs"); } catch { return; }
  if (st) drawOutput();
}
const chooseOutputs = () => invoke("choose_outputs").then(() => ($("outputError").textContent = ""), (e) => ($("outputError").textContent = String(e)));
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
function drawPreampNote() {
  const note = $("preampNote");
  if (!note) return;
  const p = current(), over = p.preamp + eq.peak(p);
  note.className = "grow" + (over > 0.1 && !st.match ? " warn" : "");
  if (!editing && !note.classList.contains("warn")) return;
  note.textContent = st.match
    ? `Eşitlenmiş hali ${signed(eq.output({ ...st, power: true }).preamp)}`
    : over > 0.1 ? `Ses ${fmt(over)} dB taşabilir, ön kazancı düşür` : "";
}

// Bands, numbers and the dots on the graph are for experts: they show only after "İncele" in the right-click menu.
let editing = false;
function inspect(on) { editing = on; draw(); if (on) $("edit")?.focus(); }

function drawEditor() {
  const p = current(), box = $("editor"), own = !p.builtin, none = p.id === "none";
  const top = box.querySelector(".scroll")?.scrollTop ?? 0;
  const bar = el("div", { className: "bar" });
  if (own && editing) {
    const name = el("input", { className: "name", value: p.name, maxLength: 40, "aria-label": "Profil adı" });
    name.onchange = () => { name.value = p.name = name.value.trim() || p.name; drawLists(); drawGraph(); save(); };
    bar.append(name, el("label", { className: "num" }, "Ön kazanç ", numberInput("Ön kazanç, dB", p.preamp, "preamp", 0.1, (v) => (p.preamp = v)), " dB"),
      el("button", { textContent: "Otomatik", onclick: () => { p.preamp = eq.clamp(-Math.ceil(eq.peak(p) * 10) / 10, eq.LIMITS.preamp); changed(); } }),
      el("span", { id: "preampNote", className: "grow" }),
      el("button", { textContent: "Bant ekle", className: "primary", onclick: () => { p.bands.push({ type: "PK", fc: 1000, gain: 0, q: 1, on: true }); selected = p.bands.length - 1; changed(); $("editor").querySelector(".scroll").scrollTop = 1e6; } }),
      el("button", { textContent: "Sil", className: "quiet danger", onclick: () => remove(p) }));
  } else {
    const about = none ? "Ses düzeltilmeden geçer" : own ? "Senin profilin" : p.source;
    bar.append(el("h2", { textContent: p.name }),
      el("span", { ...(own ? { id: "preampNote" } : {}), className: "grow", textContent: editing && !none ? `${about} · Ön kazanç ${signed(eq.output({ ...st, power: true }).preamp)}` : about }));
    if (editing && !none) bar.append(el("button", { textContent: "Kopyala ve düzenle", onclick: () => { addProfile(freeName(p.name + " kopya"), p.bands, p.preamp); } }));
  }
  if (editing && !none) bar.append(el("button", { id: "edit", className: "quiet", textContent: "Kapat", onclick: () => inspect(false) }));
  box.classList.toggle("compact", !editing || none);
  const rows = p.bands.map((b, i) => p.builtin
    ? el("tr", {}, el("td", { textContent: eq.TYPES[b.type] }), el("td", { textContent: hz(b.fc) }), el("td", { textContent: b.type === "LP" ? "–" : signed(b.gain) }), el("td", { textContent: fmt(b.q, 2) }))
    : editRow(p, b, i));
  const heads = [...(p.builtin ? [] : [""]), "Tür", "Frekans", "Kazanç", "Q", ...(p.builtin ? [] : [""])];
  const body = rows.length
    ? el("table", {}, el("thead", {}, el("tr", {}, ...heads.map((h) => el("th", { textContent: h })))), el("tbody", {}, ...rows))
    : el("p", { className: "empty", textContent: p.builtin ? "Soldan bir profil seç." : "Henüz bant yok. “Bant ekle” ile başla." });
  box.replaceChildren(bar, el("div", { className: "scroll" }, body));
  box.querySelector(".scroll").scrollTop = top;
  drawPreampNote();
}
function editRow(p, b, i) {
  const on = el("input", { type: "checkbox", checked: b.on, "aria-label": "Bant açık", onchange: () => { b.on = on.checked; edited(); } });
  const type = el("select", { "aria-label": "Tür", onchange: () => { b.type = type.value; edited(); } },
    ...Object.entries(eq.TYPES).map(([v, t]) => el("option", { value: v, textContent: t, selected: v === b.type })));
  const cells = [on, type,
    el("span", {}, numberInput("Frekans, Hz", b.fc, "fc", 1, (v) => (b.fc = v)), " Hz"),
    el("span", {}, numberInput("Kazanç, dB", b.gain, "gain", 0.1, (v) => (b.gain = v)), " dB"),
    numberInput("Q", b.q, "q", 0.05, (v) => (b.q = v)),
    el("button", { textContent: "Kaldır", className: "quiet danger", onclick: () => { p.bands.splice(i, 1); selected = -1; changed(); } })];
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
  const p = current(), m = measurements && eq.measured(measurements, st.phone, p);
  const gain = eq.response(p.bands, freqs), fix = { cls: "fix", name: "Düzeltme", data: gain };
  if (!m) return [fix];
  const raw = m.raw(freqs);
  return [{ cls: "raw", name: "Normal hali", note: m.who, data: raw }, fix,
    { cls: "result", name: "Son hali", note: st.power ? undefined : "EQ kapalı", data: raw.map((v, i) => v + gain[i]) }];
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
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${eq.phoneTitle(st.phone)}, ${current().name}. ${lines.map((l) => l.name).join(", ")}` });
  const gs = 5, labels = [];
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
    ...(l.note ? [el("em", { textContent: l.note })] : []))),
    ...(measurements && every.length === 1 ? [el("em", { textContent: "Bu kulaklığın açık ölçümü yok, sadece düzeltme görünüyor." })] : []));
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
document.querySelectorAll(".slot").forEach((b) => (b.onclick = () => pick(b.dataset.slot)));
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
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("settingsDialog").open) openSettings(false); });
$("settingsClose").onclick = () => openSettings(false);
$("phoneClose").onclick = () => $("phoneDialog").close();
$("phoneSearch").oninput = () => { openId = null; drawPhones(); };
$("opra").onclick = () => invoke("open_opra").catch(() => {});
$("phoneDialog").onkeydown = (e) => {
  const all = [...$("phones").querySelectorAll(".pick")], i = all.indexOf(document.activeElement);
  if (e.key === "Enter" && e.target === $("phoneSearch")) { e.preventDefault(); if (e.target.value.trim()) all[0]?.click(); }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  (e.key === "ArrowDown" ? all[Math.min(i + 1, all.length - 1)] : all[i - 1] ?? $("phoneSearch"))?.focus();
};
$("compare").onchange = () => { st = eq.single({ ...st, compare: $("compare").checked }); selected = -1; changed(); };
function openImport() { $("importName").value = freeName("Yeni profil"); $("importText").value = ""; $("importError").textContent = ""; $("importDialog").showModal(); $("importText").focus(); }
$("importOk").onclick = (e) => {
  const r = eq.parse($("importText").value);
  if (r.bands.length && !r.skipped.length) return addProfile(freeName($("importName").value.trim() || "Yeni profil"), r.bands, r.preamp);
  e.preventDefault();
  $("importError").textContent = r.skipped.length ? `Bu satır desteklenmiyor: ${r.skipped[0]}` : "Metinde filtre bulamadım. “Filter” ile başlayan satırlar olmalı.";
};
// After a mouse click, focus leaves the button so Space keeps meaning "switch A/B".
document.addEventListener("click", (e) => { if (e.detail) e.target.closest?.("button")?.blur(); });
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat || !ready || document.querySelector("dialog[open]") || e.target.closest("input:not([type=radio]),select,textarea,button")) return;
  e.preventDefault();
  if (st.compare) pick(st.active === "a" ? "b" : "a");
  else $("power").click();
});

// Right click: one menu for the whole app. On a row it is about that row's EQ, elsewhere about the one in use.
const menu = $("menu"), [copyButton, inspectButton] = menu.children;
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (!st || menu.contains(e.target)) return;
  const row = e.target.closest?.("#phones li"), copy = row?.copy ?? (() => eq.text(st.phone, current()));
  // Showing the numbers of another profile means switching to it.
  inspectButton.hidden = $("settingsDialog").open || $("importDialog").open || (!row && (editing || current().id === "none"));
  inspectButton.onclick = () => { menu.hidePopover(); row?.select(); if ($("phoneDialog").open) $("phoneDialog").close(); inspect(true); };
  (document.querySelector("dialog:modal") ?? document.body).append(menu); // outside an open dialog it could not be clicked
  copyButton.textContent = "EQ’yu kopyala";
  copyButton.onclick = async () => {
    try { await navigator.clipboard.writeText(copy()); copyButton.textContent = "Kopyalandı"; } catch { copyButton.textContent = "Kopyalanamadı"; }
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

const appWindow = window.__TAURI__?.window.getCurrentWindow();
$("caption").hidden = !appWindow;
for (const b of document.querySelectorAll("[data-window]")) b.onclick = async () => {
  if (b.dataset.window === "close") { // closing ends this page, so write the last change first
    clearTimeout(timer); flush();
    for (let i = 0; i < 100 && (writing || dirty); i++) await new Promise((r) => setTimeout(r, 10));
  }
  appWindow[b.dataset.window]();
};
async function autostart(on) {
  try { $("autostart").checked = await invoke("autostart", { on }); $("autostartError").textContent = ""; }
  catch (e) { $("autostart").checked = !on; $("autostartError").textContent = String(e); }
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
    ready = true;
    outputs = d.outputs;
    st = eq.single(st);
    if (st.theme) { setTheme(st.theme); localStorage.setItem("theme", st.theme); }
    else if (localStorage.getItem("theme")) { st.theme = localStorage.getItem("theme"); if (d.state && sound(d.config) === sound(eq.render(st))) save(); }
    if (!outputs.length) notice("EQ hiçbir ses çıkışında kurulu değil. Kulaklığını taktığın çıkışı işaretle.", "Çıkış seç", chooseOutputs, "output");
    else if (sound(d.config) !== sound(eq.render(st))) notice("Seçili EQ henüz uygulanmadı.", "Uygula", save);
  } catch (e) {
    notice(String(e), "Tekrar dene", start, "error");
  }
  document.querySelector("section").inert = document.querySelector(".main-header").inert = !ready;
  if (!st) return;
  draw();
  if (first) openPicker();
}
start();
