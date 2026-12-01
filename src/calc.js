// Nutrition math: Mifflin-St Jeor BMR, TDEE, deficit for the chosen pace, macro split.

export const ACTIVITY = {
  sedentar: { label: "Sedentar (birou, fără sport)", f: 1.2 },
  usor: { label: "Ușor activ (1–3 antrenamente/săpt.)", f: 1.375 },
  moderat: { label: "Moderat (3–5 antrenamente/săpt.)", f: 1.55 },
  activ: { label: "Foarte activ (6–7/săpt.)", f: 1.725 },
};

export const KCAL_PER_KG_FAT = 7700;

export function age(birthYear) {
  return new Date().getFullYear() - Number(birthYear);
}

export function bmr(p, weightKg) {
  const base = 10 * weightKg + 6.25 * Number(p.heightCm) - 5 * age(p.birthYear);
  return p.sex === "f" ? base - 161 : base + 5;
}

/** Daily targets for the given profile and current weight. */
export function targets(p, weightKg) {
  if (!p || !weightKg || !p.heightCm || !p.birthYear) return null;
  const tdee = bmr(p, weightKg) * (ACTIVITY[p.activity]?.f ?? 1.2);
  const losing = Number(p.goalWeight) < weightKg;
  const deficit = losing ? (Number(p.pace) * KCAL_PER_KG_FAT) / 7 : 0;
  // never go below a safe floor
  const floor = p.sex === "f" ? 1200 : 1500;
  const kcal = Math.round(Math.max(tdee - deficit, floor));
  // protein: 1.8 g per kg of goal weight (keeps muscle while losing fat)
  const protein = Math.round(1.8 * Number(p.goalWeight || weightKg));
  const fat = Math.round((kcal * 0.27) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const waterMl = Math.round((weightKg * 35) / 250) * 250;
  return {
    tdee: Math.round(tdee),
    kcal,
    protein,
    fat,
    carbs,
    fiber: p.sex === "f" ? 25 : 30,
    waterMl,
    steps: Number(p.stepGoal) || 8000,
    realDeficit: Math.round(tdee - kcal),
  };
}

/** Estimated date to reach the goal at the real daily deficit. */
export function etaDate(p, weightKg) {
  const t = targets(p, weightKg);
  if (!t || t.realDeficit <= 0) return null;
  const kg = weightKg - Number(p.goalWeight);
  if (kg <= 0) return null;
  const days = Math.ceil((kg * KCAL_PER_KG_FAT) / t.realDeficit);
  const d = new Date();
  d.setDate(d.getDate() + days);
  return { date: d, days };
}

/** Rough calories burned by walking: ~0.5 kcal per kg per 1000 steps. */
export function stepKcal(steps, weightKg) {
  return Math.round((steps / 1000) * 0.5 * (weightKg || 75));
}

export function bmi(weightKg, heightCm) {
  const h = Number(heightCm) / 100;
  return h ? weightKg / (h * h) : null;
}
