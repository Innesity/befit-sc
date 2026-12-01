import "./style.css";
import * as db from "./db.js";
import { targets, etaDate, stepKcal, bmi, ACTIVITY } from "./calc.js";
import { analyzeMeal, prepareImage, AiError } from "./ai.js";

const $ = (s, r = document) => r.querySelector(s);
const view = $("#view");
const SHORTCUT_NAME = "BeFit Pasi";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("ro-RO");
const fmtDate = (key) =>
  new Date(key + "T12:00").toLocaleDateString("ro-RO", { weekday: "short", day: "numeric", month: "short" });

function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), ms);
}

// ---------------- routing ----------------
let tab = "azi";
let draft = null; // meal being edited on the "Adaugă" tab

function go(name) {
  tab = name;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  render();
  window.scrollTo(0, 0);
}

document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => go(b.dataset.tab)));

function render() {
  const s = db.state();
  if (!s.profile && tab !== "setari") tab = "setari";
  ({ azi: renderToday, adauga: renderAdd, istoric: renderHistory, progres: renderProgress, setari: renderSettings })[tab]();
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
}

// ---------------- UI helpers ----------------
function ring(value, goal, label, sub) {
  const pct = goal ? Math.min(value / goal, 1.5) : 0;
  const r = 54, C = 2 * Math.PI * r;
  const over = value > goal;
  return `<div class="ring">
    <svg viewBox="0 0 128 128" aria-hidden="true">
      <circle cx="64" cy="64" r="${r}" class="track"/>
      <circle cx="64" cy="64" r="${r}" class="fill ${over ? "over" : ""}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(pct, 1))}"/>
    </svg>
    <div class="ring-in"><b>${fmt(Math.abs(goal - value))}</b><small>${over ? "peste" : label}</small><em>${sub}</em></div>
  </div>`;
}

function bar(name, v, goal, unit, cls) {
  const pct = goal ? Math.min((v / goal) * 100, 100) : 0;
  return `<div class="bar ${cls}">
    <div class="bar-top"><span>${name}</span><span><b>${fmt(v)}</b> / ${fmt(goal)} ${unit}</span></div>
    <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
  </div>`;
}

// ---------------- TODAY ----------------
function renderToday() {
  const s = db.state();
  const key = db.todayKey();
  const d = db.day(key);
  const w = db.currentWeight();
  const t = targets(s.profile, w);
  const tot = db.dayTotals(key);

  view.innerHTML = `
  <header class="hdr"><h1>Azi</h1><span class="muted">${fmtDate(key)}</span></header>

  <section class="card hero">
    ${ring(tot.kcal, t.kcal, "kcal rămase", `${fmt(tot.kcal)} / ${fmt(t.kcal)}`)}
    <div class="macros">
      ${bar("Proteine", tot.protein, t.protein, "g", "p")}
      ${bar("Carbohidrați", tot.carbs, t.carbs, "g", "c")}
      ${bar("Grăsimi", tot.fat, t.fat, "g", "f")}
      ${bar("Fibre", tot.fiber, t.fiber, "g", "fi")}
    </div>
  </section>

  <section class="card">
    <div class="row-between"><h2>💧 Apă</h2><span><b>${fmt(d.waterMl)}</b> / ${fmt(t.waterMl)} ml</span></div>
    <div class="glasses">${Array.from({ length: Math.ceil(t.waterMl / 250) }, (_, i) =>
      `<span class="glass ${i < d.waterMl / 250 ? "full" : ""}"></span>`).join("")}</div>
    <div class="btns">
      <button class="btn ghost" data-water="-250">−250</button>
      <button class="btn" data-water="250">+ pahar 250 ml</button>
      <button class="btn" data-water="500">+ sticlă 500 ml</button>
    </div>
  </section>

  <section class="card">
    <div class="row-between"><h2>👟 Pași</h2><span><b>${d.steps == null ? "—" : fmt(d.steps)}</b> / ${fmt(t.steps)}</span></div>
    <div class="bar-track"><div class="bar-fill steps" style="width:${Math.min(((d.steps || 0) / t.steps) * 100, 100)}%"></div></div>
    ${d.steps ? `<p class="muted small">≈ ${fmt(stepKcal(d.steps, w))} kcal arse prin mers (deja incluse în necesarul tău zilnic).</p>` : ""}
    <form class="row2" id="stepsForm">
      <input id="stepsIn" type="number" inputmode="numeric" min="0" max="200000" placeholder="Pași de azi din Health" value="${d.steps ?? ""}" />
      <button class="btn primary">Salvează</button>
    </form>
    <p class="muted small">Deschide aplicația Health → Pași și scrie aici numărul de azi.</p>
    <details class="auto">
      <summary class="small">Sau automat, cu o scurtătură iOS</summary>
      <div class="btns">
        <a class="btn" href="shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}">Citește din Health</a>
        <button class="btn" id="pasteSteps">Lipește pașii</button>
      </div>
      <p class="muted small">„Citește din Health” rulează scurtătura „${SHORTCUT_NAME}”, care copiază pașii de azi. Revino apoi aici și apasă „Lipește pașii”. Cum creezi scurtătura: Setări → Pași din Health.</p>
    </details>
  </section>

  <section class="card">
    <div class="row-between"><h2>🍽 Mese azi</h2><button class="btn small" id="addMeal">+ Adaugă</button></div>
    <div id="meals">${mealsHTML(key)}</div>
  </section>`;

  view.querySelectorAll("[data-water]").forEach((b) =>
    b.addEventListener("click", () => {
      d.waterMl = Math.max(0, d.waterMl + Number(b.dataset.water));
      db.save();
      renderToday();
    })
  );
  $("#pasteSteps").addEventListener("click", pasteSteps);
  $("#stepsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#stepsIn").value.trim();
    const n = Number(v);
    if (v === "" || !Number.isFinite(n) || n < 0 || n > 200000) return toast("Introdu un număr de pași valid.");
    $("#stepsIn").blur();
    setSteps(n);
  });
  $("#addMeal").addEventListener("click", () => go("adauga"));
  bindMeals(key);
}

function setSteps(n, key = db.todayKey()) {
  db.day(key).steps = Math.round(n);
  db.save();
  toast(`Pași salvați: ${fmt(n)}`);
  if (tab === "azi") renderToday();
}

async function pasteSteps() {
  try {
    const txt = await navigator.clipboard.readText();
    const n = parseInt(String(txt).replace(/[^\d]/g, ""), 10);
    if (!Number.isFinite(n)) return toast("Clipboard-ul nu conține un număr de pași.");
    setSteps(n);
  } catch {
    toast("Nu am acces la clipboard. Folosește „Manual”.");
  }
}

function mealsHTML(key) {
  const meals = db.state().days[key]?.meals ?? [];
  if (!meals.length) return `<p class="muted">Nicio masă încă. Fă o poză la ce mănânci!</p>`;
  return meals
    .map((m) => {
      const k = m.items.reduce((a, i) => a + (Number(i.kcal) || 0), 0);
      const p = m.items.reduce((a, i) => a + (Number(i.protein) || 0), 0);
      return `<div class="meal" data-id="${m.id}">
        <div class="thumb" data-photo="${m.photo ? m.id : ""}">${m.photo ? "" : "🍽"}</div>
        <div class="meal-txt">
          <b>${esc(m.title)}</b>
          <span class="muted small">${m.time} · ${m.items.map((i) => esc(i.name)).join(", ")}</span>
        </div>
        <div class="meal-k"><b>${fmt(k)}</b><small>kcal · ${fmt(p)}g P</small></div>
        <button class="x" data-del="${m.id}" aria-label="Șterge">×</button>
      </div>`;
    })
    .join("");
}

function bindMeals(key) {
  view.querySelectorAll("[data-photo]").forEach(async (el) => {
    if (!el.dataset.photo) return;
    const blob = await db.getPhoto(el.dataset.photo);
    if (blob) el.style.backgroundImage = `url(${URL.createObjectURL(blob)})`;
  });
  view.querySelectorAll("[data-del]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!confirm("Ștergi această masă?")) return;
      const d = db.day(key);
      const m = d.meals.find((x) => x.id === b.dataset.del);
      d.meals = d.meals.filter((x) => x.id !== b.dataset.del);
      if (m?.photo) db.delPhoto(m.id);
      db.save();
      render();
    })
  );
  view.querySelectorAll(".meal").forEach((el) =>
    el.addEventListener("click", () => {
      const m = db.day(key).meals.find((x) => x.id === el.dataset.id);
      if (!m) return;
      draft = { ...structuredClone(m), editing: true, dayKey: key };
      go("adauga");
    })
  );
}

// ---------------- ADD MEAL ----------------
function newDraft() {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    dayKey: db.todayKey(),
    time: now.toTimeString().slice(0, 5),
    title: "",
    items: [],
    photo: false,
    thumb: null,
    base64: null,
    note: "",
    confidence: "",
  };
}

function renderAdd() {
  draft ??= newDraft();
  const s = db.state();
  const tot = draft.items.reduce(
    (a, i) => ({ kcal: a.kcal + (+i.kcal || 0), protein: a.protein + (+i.protein || 0), carbs: a.carbs + (+i.carbs || 0), fat: a.fat + (+i.fat || 0) }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const past = db.pastFoods();
  const hasPast = past.items.length > 0;

  view.innerHTML = `
  <header class="hdr"><h1>${draft.editing ? "Editează masa" : "Adaugă masă"}</h1></header>

  ${hasPast ? `<section class="card">
    <div class="row-between"><h2>↺ Consumate anterior</h2><span class="muted small">fără cost AI</span></div>
    <input id="pastQ" type="search" placeholder="Caută (ex. iaurt, ouă…)" value="${esc(pastQuery)}" autocomplete="off" />
    <div id="pastList">${pastHTML(past, pastQuery)}</div>
  </section>` : ""}

  <section class="card">
    <label class="photo-drop ${draft.thumb ? "has" : ""}" id="photoDrop">
      <input type="file" accept="image/*" capture="environment" id="cam" hidden />
      <input type="file" accept="image/*" id="lib" hidden />
      <span>📷<br/>Fă o poză la masă</span>
    </label>
    <div class="btns">
      <button class="btn ghost" id="fromLib">Alege din galerie</button>
    </div>
    <textarea id="hint" rows="2" placeholder="Opțional: detalii (ex. „2 ouă, prăjite în unt, o felie de pâine integrală”). Poți și doar să descrii masa, fără poză.">${esc(draft.hint || "")}</textarea>
    <button class="btn primary wide" id="analyze" ${s.apiKey ? "" : "disabled"}>✨ Analizează cu AI</button>
    ${s.apiKey ? "" : `<p class="warn small">Adaugă cheia API Claude în Setări ca să poți analiza pozele.</p>`}
    <div id="status"></div>
  </section>

  <section class="card">
    <div class="row2">
      <input id="title" placeholder="Nume masă" value="${esc(draft.title)}" />
      <input id="time" type="time" value="${draft.time}" />
    </div>
    ${draft.note ? `<p class="muted small">🤖 ${esc(draft.note)} ${draft.confidence ? `<i>(încredere ${esc(draft.confidence)})</i>` : ""}</p>` : ""}
    <div id="items">${draft.items.map(itemRow).join("")}</div>
    <button class="btn ghost wide" id="addItem">+ Aliment manual</button>
    <div class="sum">
      <span><b>${fmt(tot.kcal)}</b> kcal</span><span><b>${fmt(tot.protein)}</b>g P</span>
      <span><b>${fmt(tot.carbs)}</b>g C</span><span><b>${fmt(tot.fat)}</b>g G</span>
    </div>
    <div class="btns">
      <button class="btn ghost" id="cancel">Renunță</button>
      <button class="btn primary" id="saveMeal" ${draft.items.length ? "" : "disabled"}>Salvează</button>
    </div>
  </section>`;

  if (draft.thumb) $("#photoDrop").style.backgroundImage = `url(${URL.createObjectURL(draft.thumb)})`;
  else if (draft.editing && draft.photo)
    db.getPhoto(draft.id).then((b) => b && ($("#photoDrop").style.backgroundImage = `url(${URL.createObjectURL(b)})`));

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const { base64, thumb } = await prepareImage(f);
      Object.assign(draft, { base64, thumb, photo: true });
      renderAdd();
      if (db.state().apiKey) analyze();
    } catch {
      toast("Nu am putut citi imaginea.");
    }
  };
  if (hasPast) {
    $("#pastQ").addEventListener("input", (e) => {
      pastQuery = e.target.value;
      $("#pastList").innerHTML = pastHTML(past, pastQuery);
    });
    $("#pastList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-past]");
      if (!b) return;
      const [kind, idx] = b.dataset.past.split(":");
      if (kind === "m") {
        const m = past.meals[idx];
        draft.items.push(...structuredClone(m.items).map(cleanItem));
        if (!draft.title) draft.title = m.title;
        toast(`Adăugat: ${m.title}`);
      } else {
        const it = past.items[idx];
        draft.items.push(cleanItem(structuredClone(it)));
        toast(`Adăugat: ${it.name} – poți ajusta gramajul mai jos`);
      }
      renderAdd();
    });
  }
  $("#cam").addEventListener("change", onFile);
  $("#lib").addEventListener("change", onFile);
  $("#fromLib").addEventListener("click", () => $("#lib").click());
  $("#hint").addEventListener("input", (e) => (draft.hint = e.target.value));
  $("#title").addEventListener("input", (e) => (draft.title = e.target.value));
  $("#time").addEventListener("input", (e) => (draft.time = e.target.value));
  $("#analyze").addEventListener("click", analyze);
  $("#addItem").addEventListener("click", () => {
    draft.items.push({ name: "", grams: 100, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
    renderAdd();
  });
  $("#cancel").addEventListener("click", () => {
    draft = null;
    go("azi");
  });
  $("#saveMeal").addEventListener("click", saveMeal);

  view.querySelectorAll("[data-i]").forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelectorAll("input").forEach((inp) =>
      inp.addEventListener("change", () => {
        const it = draft.items[i];
        const f = inp.dataset.f;
        if (f === "name") it.name = inp.value;
        else if (f === "grams") {
          // scale all nutrients proportionally when the portion changes
          const ng = Number(inp.value) || 0;
          const r = it.grams ? ng / it.grams : 1;
          for (const k of ["kcal", "protein", "carbs", "fat", "fiber"]) it[k] = Math.round(it[k] * r * 10) / 10;
          it.grams = ng;
        } else it[f] = Number(inp.value) || 0;
        renderAdd();
      })
    );
    row.querySelector(".x").addEventListener("click", () => {
      draft.items.splice(i, 1);
      renderAdd();
    });
  });
}

let pastQuery = "";

const cleanItem = ({ name, grams, kcal, protein, carbs, fat, fiber }) => ({ name, grams, kcal, protein, carbs, fat, fiber: fiber || 0 });

function pastHTML(past, q) {
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const nq = norm(q.trim());
  const match = (s) => !nq || norm(s).includes(nq);
  const meals = past.meals.map((m, i) => ({ m, i })).filter(({ m }) => match(m.title) || m.items.some((it) => match(it.name)));
  const items = past.items.map((it, i) => ({ it, i })).filter(({ it }) => match(it.name));
  const lim = nq ? 30 : 8;
  if (!meals.length && !items.length) return `<p class="muted small">Nimic găsit.</p>`;
  const mealRows = meals.slice(0, nq ? 10 : 4).map(({ m, i }) => {
    const k = m.items.reduce((a, x) => a + (+x.kcal || 0), 0);
    const p = m.items.reduce((a, x) => a + (+x.protein || 0), 0);
    return `<button class="past" data-past="m:${i}">
      <span><b>${esc(m.title)}</b><small>masă întreagă · ${m.items.length} alimente · de ${m.count}×</small></span>
      <span class="past-k">${fmt(k)} kcal<small>${fmt(p)}g P</small></span><span class="plus">＋</span></button>`;
  });
  const itemRows = items.slice(0, lim).map(({ it, i }) =>
    `<button class="past" data-past="i:${i}">
      <span><b>${esc(it.name)}</b><small>${fmt(it.grams)} g · de ${it.count}×</small></span>
      <span class="past-k">${fmt(it.kcal)} kcal<small>${fmt(it.protein)}g P</small></span><span class="plus">＋</span></button>`
  );
  return mealRows.join("") + itemRows.join("");
}

function itemRow(it, i) {
  const n = (f, v, l) => `<label><input type="number" inputmode="decimal" step="any" data-f="${f}" value="${Math.round(v * 10) / 10}"/><small>${l}</small></label>`;
  return `<div class="item" data-i="${i}">
    <div class="item-top"><input data-f="name" value="${esc(it.name)}" placeholder="Aliment"/><button class="x">×</button></div>
    <div class="item-nums">${n("grams", it.grams, "g")}${n("kcal", it.kcal, "kcal")}${n("protein", it.protein, "P")}${n("carbs", it.carbs, "C")}${n("fat", it.fat, "G")}</div>
  </div>`;
}

async function analyze() {
  if (!draft.base64 && !draft.hint?.trim()) return toast("Fă o poză sau descrie masa.");
  const st = $("#status");
  const btn = $("#analyze");
  btn.disabled = true;
  st.innerHTML = `<p class="loading">Analizez masa<span>.</span><span>.</span><span>.</span></p>`;
  try {
    const r = await analyzeMeal({ apiKey: db.state().apiKey, imageBase64: draft.base64, text: draft.hint });
    draft.items = r.items;
    draft.title = draft.title || r.title;
    draft.note = r.note;
    draft.confidence = r.confidence;
    if (tab === "adauga") renderAdd();
    if (!r.items.length) toast("Nu am găsit mâncare în imagine.");
  } catch (e) {
    console.error(e);
    st.innerHTML = `<p class="warn">${esc(e instanceof AiError ? e.message : "Eroare neașteptată: " + e.message)}</p>`;
    btn.disabled = false;
  }
}

async function saveMeal() {
  const d = db.day(draft.dayKey);
  if (draft.thumb) await db.putPhoto(draft.id, draft.thumb);
  const meal = {
    id: draft.id,
    time: draft.time,
    title: draft.title || draft.items.map((i) => i.name).slice(0, 2).join(", ") || "Masă",
    items: draft.items,
    photo: draft.photo,
    note: draft.note,
  };
  const idx = d.meals.findIndex((m) => m.id === meal.id);
  if (idx >= 0) d.meals[idx] = meal;
  else d.meals.push(meal);
  d.meals.sort((a, b) => a.time.localeCompare(b.time));
  db.save();
  draft = null;
  pastQuery = "";
  toast("Masă salvată ✓");
  go("azi");
}

// ---------------- HISTORY ----------------
function renderHistory() {
  const s = db.state();
  const keys = Object.keys(s.days).filter((k) => s.days[k].meals.length || s.days[k].waterMl || s.days[k].steps).sort().reverse();
  const t = targets(s.profile, db.currentWeight());
  view.innerHTML = `
  <header class="hdr"><h1>Istoric</h1></header>
  ${keys.length ? "" : `<p class="muted card">Încă nu ai date.</p>`}
  ${keys
    .map((k) => {
      const tot = db.dayTotals(k);
      const d = s.days[k];
      const ok = tot.kcal <= t.kcal;
      return `<details class="card day">
        <summary>
          <span><b>${fmtDate(k)}</b><br/><span class="muted small">💧 ${fmt(d.waterMl)} ml · 👟 ${d.steps == null ? "—" : fmt(d.steps)}</span></span>
          <span class="${ok ? "good" : "bad"}"><b>${fmt(tot.kcal)}</b> kcal<br/><span class="small">${fmt(tot.protein)}g P · ${fmt(tot.carbs)}g C · ${fmt(tot.fat)}g G</span></span>
        </summary>
        <div>${mealsHTML(k)}</div>
      </details>`;
    })
    .join("")}`;
  view.querySelectorAll("details").forEach((det, i) =>
    det.addEventListener("toggle", () => det.open && bindMealsIn(det, keys[i]), { once: true })
  );
}

function bindMealsIn(container, key) {
  container.querySelectorAll("[data-photo]").forEach(async (el) => {
    if (!el.dataset.photo) return;
    const blob = await db.getPhoto(el.dataset.photo);
    if (blob) el.style.backgroundImage = `url(${URL.createObjectURL(blob)})`;
  });
  container.querySelectorAll(".meal").forEach((el) =>
    el.addEventListener("click", () => {
      const m = db.day(key).meals.find((x) => x.id === el.dataset.id);
      draft = { ...structuredClone(m), editing: true, dayKey: key };
      go("adauga");
    })
  );
  container.querySelectorAll("[data-del]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!confirm("Ștergi această masă?")) return;
      const d = db.day(key);
      d.meals = d.meals.filter((x) => x.id !== b.dataset.del);
      db.delPhoto(b.dataset.del);
      db.save();
      renderHistory();
    })
  );
}

// ---------------- PROGRESS ----------------
function renderProgress() {
  const s = db.state();
  const p = s.profile;
  const w = db.currentWeight();
  const start = Number(p.startWeight);
  const goal = Number(p.goalWeight);
  const t = targets(p, w);
  const eta = etaDate(p, w);
  const done = start !== goal ? Math.max(0, Math.min(1, (start - w) / (start - goal))) : 1;
  const b = bmi(w, p.heightCm);

  // last 7 days average intake
  const last7 = [...Array(7)].map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return db.dayTotals(db.todayKey(d)).kcal;
  }).filter((k) => k > 0);
  const avg = last7.length ? last7.reduce((a, c) => a + c, 0) / last7.length : null;

  view.innerHTML = `
  <header class="hdr"><h1>Progres</h1></header>
  <section class="card">
    <div class="row-between"><h2>Greutate</h2><span class="muted small">IMC ${b ? b.toFixed(1) : "—"}</span></div>
    <div class="big-stats">
      <div><small>Start</small><b>${start}</b></div>
      <div><small>Acum</small><b class="accent">${w}</b></div>
      <div><small>Țintă</small><b>${goal}</b></div>
    </div>
    <div class="bar-track"><div class="bar-fill steps" style="width:${done * 100}%"></div></div>
    <p class="muted small">${Math.round(done * 100)}% din drum · ${w > goal ? `mai ai ${(w - goal).toFixed(1)} kg` : "🎉 ai atins ținta!"}
    ${eta ? ` · estimat <b>${eta.date.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" })}</b>` : ""}</p>
    <div class="row2">
      <input id="wIn" type="number" inputmode="decimal" step="0.1" placeholder="Greutate azi (kg)" />
      <button class="btn primary" id="wSave">Salvează</button>
    </div>
    ${chart(s.weights, goal)}
  </section>

  <section class="card">
    <h2>Planul tău zilnic</h2>
    <ul class="plan">
      <li><span>Necesar de menținere (TDEE)</span><b>${fmt(t.tdee)} kcal</b></li>
      <li><span>Țintă calorii</span><b>${fmt(t.kcal)} kcal</b></li>
      <li><span>Deficit zilnic</span><b>${fmt(t.realDeficit)} kcal</b></li>
      <li><span>Proteine / Carbohidrați / Grăsimi</span><b>${t.protein} / ${t.carbs} / ${t.fat} g</b></li>
      <li><span>Apă</span><b>${fmt(t.waterMl)} ml</b></li>
      <li><span>Media ultimelor 7 zile</span><b>${avg ? fmt(avg) + " kcal" : "—"}</b></li>
    </ul>
    <p class="muted small">Ținta se recalculează automat pe măsură ce slăbești. Valorile sunt estimări; pentru un plan medical, consultă un medic sau nutriționist.</p>
  </section>`;

  $("#wSave").addEventListener("click", () => {
    const v = Number($("#wIn").value);
    if (!v || v < 30 || v > 300) return toast("Introdu o greutate validă.");
    db.setWeight(v);
    toast("Greutate salvată ✓");
    renderProgress();
  });
}

function chart(weights, goal) {
  const pts = [...weights].sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
  if (pts.length < 2) return `<p class="muted small">Notează-ți greutatea regulat (de ex. dimineața) ca să vezi graficul.</p>`;
  const W = 320, H = 140, pad = 24;
  const vals = pts.map((p) => p.kg).concat(goal);
  const min = Math.min(...vals) - 0.5, max = Math.max(...vals) + 0.5;
  const t0 = new Date(pts[0].date).getTime(), t1 = new Date(pts.at(-1).date).getTime() || t0 + 1;
  const x = (d) => pad + ((new Date(d).getTime() - t0) / (t1 - t0 || 1)) * (W - pad * 2);
  const y = (v) => H - pad - ((v - min) / (max - min)) * (H - pad * 2);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <line x1="${pad}" x2="${W - pad}" y1="${y(goal)}" y2="${y(goal)}" class="goal"/>
    <text x="${W - pad}" y="${y(goal) - 4}" text-anchor="end" class="lbl">țintă ${goal}</text>
    <path d="${path}" class="line"/>
    ${pts.map((p) => `<circle cx="${x(p.date)}" cy="${y(p.kg)}" r="3" class="dot"/>`).join("")}
    <text x="${pad}" y="${H - 6}" class="lbl">${fmtDate(pts[0].date)}</text>
    <text x="${W - pad}" y="${H - 6}" text-anchor="end" class="lbl">${fmtDate(pts.at(-1).date)}</text>
  </svg>`;
}

// ---------------- SETTINGS ----------------
function renderSettings() {
  const s = db.state();
  const p = s.profile || { sex: "m", birthYear: "", heightCm: "", startWeight: "", goalWeight: "", activity: "usor", pace: 0.5, stepGoal: 8000 };
  const first = !s.profile;
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${l}</option>`;

  view.innerHTML = `
  <header class="hdr"><h1>${first ? "Bun venit 👋" : "Setări"}</h1></header>
  ${first ? `<p class="card muted">Completează profilul ca să-ți calculez necesarul zilnic de calorii și macronutrienți pentru ținta ta.</p>` : ""}
  <form class="card form" id="pf">
    <h2>Profil & obiectiv</h2>
    <label>Sex<select name="sex">${opt("m", "Bărbat", p.sex)}${opt("f", "Femeie", p.sex)}</select></label>
    <label>Anul nașterii<input name="birthYear" type="number" inputmode="numeric" required value="${p.birthYear}" /></label>
    <label>Înălțime (cm)<input name="heightCm" type="number" inputmode="numeric" required value="${p.heightCm}" /></label>
    <label>Greutate de start (kg)<input name="startWeight" type="number" inputmode="decimal" step="0.1" required value="${p.startWeight}" /></label>
    <label>Greutate țintă (kg)<input name="goalWeight" type="number" inputmode="decimal" step="0.1" required value="${p.goalWeight}" /></label>
    <label>Nivel de activitate<select name="activity">${Object.entries(ACTIVITY).map(([k, a]) => opt(k, a.label, p.activity)).join("")}</select></label>
    <label>Ritm de slăbire<select name="pace">
      ${opt(0.25, "Lent – 0,25 kg/săpt.", p.pace)}${opt(0.5, "Recomandat – 0,5 kg/săpt.", p.pace)}
      ${opt(0.75, "Rapid – 0,75 kg/săpt.", p.pace)}${opt(1, "Agresiv – 1 kg/săpt.", p.pace)}</select></label>
    <label>Obiectiv pași/zi<input name="stepGoal" type="number" inputmode="numeric" value="${p.stepGoal}" /></label>
    <button class="btn primary wide">${first ? "Începe" : "Salvează profilul"}</button>
  </form>

  <section class="card form">
    <h2>Cheie API Claude</h2>
    <p class="muted small">Necesară pentru recunoașterea mâncării din poze. O creezi la console.anthropic.com → API Keys. Cheia rămâne doar pe acest telefon.</p>
    <input id="key" type="password" autocomplete="off" placeholder="sk-ant-..." value="${esc(s.apiKey)}" />
    <button class="btn wide" id="saveKey">Salvează cheia</button>
  </section>

  <section class="card">
    <h2>Pași din Health</h2>
    <p class="small">Cel mai simplu: scrii pașii manual pe ecranul Azi. Opțional, ca să nu-i mai tastezi, poți crea o singură dată o scurtătură care îi copiază din Health (aplicațiile web nu pot citi Health direct):</p>
    <ol class="small steps-howto">
      <li>Deschide aplicația <b>Scurtături</b> (Shortcuts) → <b>+</b>.</li>
      <li>Adaugă acțiunea <b>Găsește mostre de sănătate</b> (Find Health Samples): Tip = <b>Pași</b>, Dată de început = <b>Azi</b>.</li>
      <li>Adaugă <b>Calculează statistici</b> (Calculate Statistics): <b>Sumă</b>.</li>
      <li>Adaugă <b>Copiază în clipboard</b> (Copy to Clipboard).</li>
      <li>Denumește scurtătura exact <b>${SHORTCUT_NAME}</b>. La prima rulare, permite accesul la Health.</li>
    </ol>
    <p class="muted small">Apoi, pe ecranul Azi: „Citește din Health” → revii în BeFit → „Lipește pașii”.</p>
  </section>

  <section class="card">
    <h2>Backup</h2>
    <div class="btns">
      <button class="btn" id="exp">Exportă datele</button>
      <label class="btn">Importă<input type="file" accept="application/json" id="imp" hidden /></label>
    </div>
    <p class="muted small">Datele stau doar pe acest telefon. Fă un export din când în când (pozele nu sunt incluse).</p>
  </section>`;

  $("#pf").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    for (const k of ["birthYear", "heightCm", "startWeight", "goalWeight", "pace", "stepGoal"]) f[k] = Number(f[k]);
    s.profile = f;
    if (!s.weights.length) db.setWeight(f.startWeight);
    db.save();
    toast("Profil salvat ✓");
    if (first) go("azi");
  });
  $("#saveKey").addEventListener("click", () => {
    s.apiKey = $("#key").value.trim();
    db.save();
    toast(s.apiKey ? "Cheie salvată ✓" : "Cheie ștearsă");
  });
  $("#exp").addEventListener("click", () => {
    const blob = new Blob([db.exportJSON()], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `befit-backup-${db.todayKey()}.json` });
    a.click();
  });
  $("#imp").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f || !confirm("Importul înlocuiește datele actuale. Continui?")) return;
    try {
      db.importJSON(await f.text());
      toast("Date importate ✓");
      render();
    } catch {
      toast("Fișier invalid.");
    }
  });
}

// ---------------- boot ----------------
// Steps passed in the URL (e.g. from a Shortcut "Open URL ...#steps=1234")
function readStepsFromHash() {
  const m = location.hash.match(/steps=(\d+)/);
  if (m) {
    setSteps(Number(m[1]));
    history.replaceState(null, "", location.pathname);
  }
}

go(db.state().profile ? "azi" : "setari");
if (db.state().profile) readStepsFromHash();
window.addEventListener("hashchange", readStepsFromHash);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("./sw.js");
}
