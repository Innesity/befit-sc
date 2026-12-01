// Local storage on the device. Small data in localStorage, meal photos in IndexedDB.

const KEY = "befit-data-v1";

const empty = () => ({
  profile: null, // { sex, birthYear, heightCm, startWeight, goalWeight, activity, pace, stepGoal }
  apiKey: "",
  days: {}, // "YYYY-MM-DD" -> { meals: [], waterMl: 0, steps: null }
  weights: [], // [{ date, kg }]
});

let data = load();

function load() {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return empty();
  }
}

export function save() {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export const state = () => data;

export function todayKey(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function day(key = todayKey()) {
  if (!data.days[key]) data.days[key] = { meals: [], waterMl: 0, steps: null };
  return data.days[key];
}

export function dayTotals(key = todayKey()) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  for (const m of data.days[key]?.meals ?? [])
    for (const it of m.items) for (const k in t) t[k] += Number(it[k]) || 0;
  for (const k in t) t[k] = Math.round(t[k]);
  return t;
}

/**
 * Previously eaten foods and meals, built from history (no API calls needed to reuse them).
 * Sorted by how often they were eaten, then by most recent.
 */
export function pastFoods() {
  const items = new Map();
  const meals = new Map();
  const keys = Object.keys(data.days).sort(); // oldest -> newest, so newer values overwrite
  for (const k of keys) {
    for (const m of data.days[k].meals) {
      const mk = m.title.trim().toLowerCase();
      if (mk && m.items.length > 1) {
        const prev = meals.get(mk);
        meals.set(mk, { title: m.title, items: m.items, count: (prev?.count || 0) + 1, last: k, photoId: m.photo ? m.id : prev?.photoId });
      }
      for (const it of m.items) {
        const ik = String(it.name || "").trim().toLowerCase();
        if (!ik) continue;
        const prev = items.get(ik);
        items.set(ik, { ...it, count: (prev?.count || 0) + 1, last: k });
      }
    }
  }
  const sort = (a, b) => b.count - a.count || b.last.localeCompare(a.last);
  return { items: [...items.values()].sort(sort), meals: [...meals.values()].sort(sort) };
}

export function currentWeight() {
  const w = [...data.weights].sort((a, b) => a.date.localeCompare(b.date));
  return w.length ? w[w.length - 1].kg : Number(data.profile?.startWeight) || null;
}

export function setWeight(kg, date = todayKey()) {
  data.weights = data.weights.filter((w) => w.date !== date);
  data.weights.push({ date, kg: Number(kg) });
  save();
}

export function exportJSON() {
  return JSON.stringify({ ...data, apiKey: undefined }, null, 2);
}

export function importJSON(text) {
  const parsed = JSON.parse(text);
  data = { ...empty(), ...parsed, apiKey: data.apiKey };
  save();
}

// ---------- photos (IndexedDB) ----------
let dbp;
function idb() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open("befit-photos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

export async function putPhoto(id, blob) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").put(blob, id);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
}

export async function getPhoto(id) {
  const db = await idb();
  return new Promise((res) => {
    const r = db.transaction("photos").objectStore("photos").get(id);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => res(null);
  });
}

export async function delPhoto(id) {
  const db = await idb();
  db.transaction("photos", "readwrite").objectStore("photos").delete(id);
}
