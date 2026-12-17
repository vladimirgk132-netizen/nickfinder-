// Эвристическая оценка качества юзернейма (0–100) по отдельным критериям
// и отдельным правилам для каждой категории. Используется как база для AI-оценки
// и как полноценная замена, если AI API не настроен.

import { CATEGORIES, type CategoryKey } from "./config";
import { isVowel } from "./generator";

export interface ScoreParts {
  sound: number; // красивое звучание
  readability: number; // читаемость / запоминаемость
  length: number; // длина
  uniqueness: number; // уникальность сочетания
  visual: number; // визуальная привлекательность
  fit: number; // соответствие категории
}

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

const COMMON_WORDS = ["admin", "user", "telegram", "official", "best", "good", "test", "login", "support", "channel", "free", "money", "crypto", "casino", "bot"];
const AESTH_WORDS = ["nova", "luna", "aura", "dream", "wave", "vibe", "flow", "mist", "bloom", "glow", "muse", "soul", "lumen", "silk", "echo", "velvet", "eden", "orbit", "pearl", "haze", "verse", "space", "core", "bliss"];
const STATUS_WORDS = ["prime", "king", "lord", "elite", "crown", "noble", "royal", "empire", "legacy", "apex", "titan", "monarch", "sovereign", "capital", "house", "forge", "vault", "ace", "regal", "one", "max", "real"];
const SOFT_END = "aeilmnorsy";
const STRONG_END = "xkdtnrmz";

function sound(n: string): number {
  let s = 100;
  const clusters = n.match(/[^aeiouy]{3,}/g) ?? [];
  s -= clusters.length * 22 + clusters.filter((c) => c.length > 3).length * 20;
  const vc = n.match(/[aeiouy]{3,}/g) ?? [];
  s -= vc.length * 16;
  const vr = [...n].filter(isVowel).length / n.length;
  if (vr < 0.3) s -= (0.3 - vr) * 120;
  if (vr > 0.6) s -= (vr - 0.6) * 120;
  // чередование согласная/гласная — признак «певучести»
  let alt = 0;
  for (let i = 1; i < n.length; i++) if (isVowel(n[i]) !== isVowel(n[i - 1])) alt++;
  s += (alt / (n.length - 1) - 0.6) * 20;
  if (/[qjx]$/.test(n)) s -= 4;
  return clamp(s);
}

function readability(n: string): number {
  let s = 100;
  s -= (n.match(/[0-9]/g) ?? []).length * 25;
  s -= (n.match(/_/g) ?? []).length * 20;
  for (const bad of ["rn", "vv", "ii", "ll", "ww", "oo0"]) if (n.includes(bad)) s -= 8;
  if (/(.)\1/.test(n)) s -= 6;
  if (n.length > 9) s -= (n.length - 9) * 4;
  s -= (n.match(/[^aeiouy]{3,}/g) ?? []).length * 10;
  return clamp(s);
}

function lengthScore(n: string, cat: CategoryKey): number {
  const l = n.length;
  if (cat === "short") return l === 5 ? 100 : l === 6 ? 80 : 30;
  if (cat === "minimal") return l <= 6 ? 100 : l === 7 ? 85 : l === 8 ? 70 : 40;
  const base = l <= 7 ? 100 : l === 8 ? 90 : l === 9 ? 78 : l === 10 ? 66 : 52;
  return l < 5 ? 0 : base;
}

function uniqueness(n: string): number {
  let s = 58;
  const rareLetters = (n.match(/[xzqkjvyw]/g) ?? []).length;
  s += Math.min(rareLetters, 3) * 7;
  for (const w of COMMON_WORDS) if (n.includes(w)) s -= 25;
  const distinct = new Set(n).size / n.length;
  s += (distinct - 0.7) * 40;
  if (/^(the|my|its|mr|im)/.test(n)) s -= 8;
  if (/(official|pro|real)$/.test(n)) s -= 6;
  return clamp(s);
}

function visual(n: string): number {
  let s = 70;
  const distinct = new Set(n).size / n.length;
  if (distinct >= 0.8) s += 10;
  if (!isVowel(n[0]) && isVowel(n[n.length - 1])) s += 8;
  const thin = (n.match(/[li]/g) ?? []).length;
  if (thin > 2) s -= (thin - 2) * 8;
  if (/(.)\1/.test(n)) s -= 5;
  if (n.length >= 5 && n.length <= 8) s += 6;
  return clamp(s);
}

function fit(n: string, cat: CategoryKey): number {
  const hasAny = (words: string[]) => words.some((w) => n.includes(w));
  switch (cat) {
    case "short":
      return n.length === 5 ? 98 : n.length === 6 ? 80 : 20;
    case "minimal": {
      let s = 55;
      if (!/[0-9_]/.test(n)) s += 15;
      if (n.length <= 7) s += 15;
      if (sound(n) > 80) s += 15;
      return clamp(s);
    }
    case "rare": {
      let s = 45;
      s += Math.min((n.match(/[xzqkjvyw]/g) ?? []).length, 3) * 12;
      if (!hasAny(COMMON_WORDS)) s += 8;
      if (hasAny(AESTH_WORDS) || hasAny(STATUS_WORDS)) s -= 18;
      if (sound(n) < 60) s -= 15;
      return clamp(s);
    }
    case "status": {
      let s = 50;
      if (hasAny(STATUS_WORDS)) s += 25;
      if (n.length <= 8) s += 10;
      if (STRONG_END.includes(n[n.length - 1])) s += 10;
      if (/[0-9_]/.test(n)) s -= 25;
      return clamp(s);
    }
    case "aesthetic": {
      let s = 50;
      if (hasAny(AESTH_WORDS)) s += 25;
      if (SOFT_END.includes(n[n.length - 1])) s += 10;
      if (sound(n) > 75) s += 12;
      if (/[xqkz]{1}/.test(n)) s -= 6;
      return clamp(s);
    }
    case "beautiful": {
      let s = 50;
      s += (sound(n) - 60) * 0.5;
      if (isVowel(n[n.length - 1])) s += 12;
      if (SOFT_END.includes(n[n.length - 1])) s += 6;
      if (hasAny(AESTH_WORDS)) s += 8;
      return clamp(s);
    }
    default:
      return 70 + (n.length >= 5 && n.length <= 9 ? 10 : 0);
  }
}

const WEIGHTS: Record<CategoryKey, ScoreParts> = {
  beautiful: { sound: 0.3, readability: 0.12, length: 0.08, uniqueness: 0.12, visual: 0.1, fit: 0.28 },
  short: { sound: 0.18, readability: 0.12, length: 0.3, uniqueness: 0.1, visual: 0.08, fit: 0.22 },
  rare: { sound: 0.15, readability: 0.1, length: 0.05, uniqueness: 0.32, visual: 0.08, fit: 0.3 },
  status: { sound: 0.18, readability: 0.14, length: 0.14, uniqueness: 0.14, visual: 0.08, fit: 0.32 },
  aesthetic: { sound: 0.22, readability: 0.1, length: 0.06, uniqueness: 0.12, visual: 0.2, fit: 0.3 },
  minimal: { sound: 0.18, readability: 0.22, length: 0.18, uniqueness: 0.07, visual: 0.1, fit: 0.25 },
  random: { sound: 0.2, readability: 0.2, length: 0.12, uniqueness: 0.2, visual: 0.12, fit: 0.16 },
};

export function scoreHeuristic(name: string, cat: CategoryKey, seed = ""): { score: number; parts: ScoreParts } {
  void CATEGORIES;
  const parts: ScoreParts = {
    sound: sound(name),
    readability: readability(name),
    length: lengthScore(name, cat),
    uniqueness: uniqueness(name),
    visual: visual(name),
    fit: fit(name, cat),
  };
  const w = WEIGHTS[cat];
  let total =
    parts.sound * w.sound +
    parts.readability * w.readability +
    parts.length * w.length +
    parts.uniqueness * w.uniqueness +
    parts.visual * w.visual +
    parts.fit * w.fit;
  if (seed.length >= 3) {
    // варианты, связанные с запросом, важнее «посторонних»
    total += name.includes(seed.slice(0, 3)) ? 3 : -10;
  }
  // сдвиг, чтобы оценки не упирались в 100
  total = total * 0.93 + 1;
  return { score: Math.round(clamp(total, 1, 99)), parts };
}
