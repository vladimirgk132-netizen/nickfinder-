// Модуль генерации: создаёт 100–300 предварительных вариантов под категорию.
// Это НЕ случайный набор букв: используются корни из запроса, словари стилей,
// слоговые шаблоны и фильтры по правилам Telegram и произносимости.

import { CATEGORIES, type CategoryKey } from "./config";

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Приводит ввод пользователя к латинскому корню [a-z0-9]. */
export function cleanSeed(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/^@/, "");
  let out = "";
  for (const ch of lower) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (TRANSLIT[ch] !== undefined) out += TRANSLIT[ch];
  }
  return out.replace(/^[0-9]+/, "").slice(0, 16);
}

export const VOWELS = "aeiouy";
export const isVowel = (c: string) => VOWELS.includes(c);

export function isValidUsername(u: string): boolean {
  return /^[a-z][a-z0-9_]{4,31}$/.test(u) && !u.includes("__") && !u.endsWith("_");
}

const BANK: Record<CategoryKey, { suffixes: string[]; prefixes: string[] }> = {
  aesthetic: {
    suffixes: ["nova", "wave", "vibe", "verse", "flow", "core", "dream", "space", "luna", "aura", "mist", "bloom", "haze", "glow", "muse", "velvet", "soul", "lumen", "eden", "orbit", "lune", "silk", "pearl", "cloud", "echo", "mood", "stellar", "bliss", "oasis", "lilac"],
    prefixes: ["luna", "soft", "dear", "nova", "velvet", "lumi", "aura", "sol", "mira", "eden"],
  },
  beautiful: {
    suffixes: ["ora", "elle", "ia", "ana", "ine", "elia", "ova", "essa", "ique", "lia", "belle", "vera", "lyn", "mira", "ari", "ette", "ness", "ael", "ona", "eli", "iel", "ura"],
    prefixes: ["bel", "ave", "lia", "mila", "sera", "vela", "elia", "ame"],
  },
  status: {
    suffixes: ["official", "prime", "king", "lord", "boss", "elite", "house", "group", "labs", "studio", "crown", "noble", "ace", "one", "pro", "max", "real", "royal", "state", "forge", "capital", "vault", "legacy", "empire"],
    prefixes: ["the", "mr", "sir", "real", "only", "iam", "its", "team", "ceo"],
  },
  rare: {
    suffixes: ["vyx", "qora", "zyn", "thar", "xel", "kyra", "vorn", "ixen", "ulm", "ryn", "qix", "zephyr", "onyx", "yxis", "oryn", "zael", "kyth", "vexa", "nyx", "quill", "zoren"],
    prefixes: ["xy", "zy", "qu", "vy", "kry", "ze", "ky", "ox", "ny"],
  },
  minimal: {
    suffixes: ["x", "o", "a", "io", "ly", "en", "on", "um", "ix", "ox", "us", "is", "ar", "el", "in"],
    prefixes: ["a", "o", "e", "i", "u"],
  },
  short: {
    suffixes: ["a", "o", "i", "x", "y", "ie", "en", "ar", "ik", "on", "ix", "um"],
    prefixes: ["x", "z", "k", "v"],
  },
  random: {
    suffixes: ["nova", "wave", "vibe", "verse", "flow", "core", "dream", "space", "ly", "ify", "hub", "land", "zone", "fox", "wolf", "pixel", "byte", "moon", "star", "fire", "storm", "wild", "lab", "ninja", "x", "pro"],
    prefixes: ["the", "my", "its", "xo", "neo", "mega", "super", "just", "pure", "nano"],
  },
};

const FREE_WORDS: Record<CategoryKey, string[]> = {
  aesthetic: ["velvet", "lunar", "aurora", "serene", "bloom", "mirage", "opal", "silken", "haven", "reverie", "solace", "lumina", "twilight", "ether"],
  beautiful: ["aurelia", "serena", "valora", "elaria", "mirana", "liora", "veloura", "amelie", "seraphine", "calista", "isolde"],
  status: ["monarch", "regal", "sovereign", "magnate", "primus", "apex", "vertex", "imperial", "patron", "dominus", "titan"],
  rare: ["zyphor", "quorix", "vexil", "nyxora", "kryzo", "xylon", "zorvak", "qyrel", "yvexa"],
  minimal: ["pure", "clean", "plain", "simple", "mono", "base", "calm", "nord", "lumo", "kino"],
  short: ["noxa", "veli", "luma", "zeno", "kiro", "miro", "nexo", "oria", "tavi"],
  random: ["panda", "rocket", "falcon", "mango", "turbo", "cosmo", "jolly", "fable", "gizmo", "yonder", "quokka"],
};

const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T>(a: T[]): T => a[rnd(a.length)];
const between = (a: number, b: number) => a + rnd(b - a + 1);

/** Склеивает части, убирая «стык» одинаковых букв. */
function join(a: string, b: string): string {
  if (a.endsWith(b[0])) return a + b.slice(1);
  return a + b;
}

const CONS_COMMON = "bdfgklmnprstvzl";
const CONS_RARE = "xzqkjvyw";
const VOW = "aeiou";

function syllableWord(cat: CategoryKey, targetLen: number): string {
  const consPool = cat === "rare" ? CONS_COMMON + CONS_RARE + CONS_RARE : CONS_COMMON;
  const vowPool = cat === "rare" ? VOW + "y" : VOW;
  let out = "";
  let c = Math.random() < 0.85;
  while (out.length < targetLen) {
    out += c ? pick([...consPool]) : pick([...vowPool]);
    c = !c;
  }
  if (cat === "aesthetic" || cat === "beautiful") {
    const ends = ["a", "ia", "el", "is", "ora", "ine", "en", "iel", "ar", "ys"];
    if (Math.random() < 0.5) out = join(out.slice(0, Math.max(3, targetLen - 2)), pick(ends));
  }
  return out;
}

function mutate(stem: string): string {
  const chars = [...stem];
  const op = rnd(4);
  if (op === 0 && chars.length > 3) {
    // замена гласной
    const idx = chars.map((c, i) => (isVowel(c) ? i : -1)).filter((i) => i >= 0);
    if (idx.length) chars[pick(idx)] = pick([...VOW]);
  } else if (op === 1) {
    // добавляем гласную в конец
    if (!isVowel(chars[chars.length - 1])) chars.push(pick([...VOW]));
  } else if (op === 2 && chars.length > 4) {
    chars.pop();
  } else {
    chars.push(pick(["x", "o", "a", "y"]));
  }
  return chars.join("");
}

function trunc(stem: string, len: number): string {
  let s = stem.slice(0, Math.min(stem.length, len));
  // не режем на «зависшей» согласной, если можно
  while (s.length > 3 && !isVowel(s[s.length - 1]) && Math.random() < 0.4) s = s.slice(0, -1);
  return s;
}

export function generateCandidates(seedRaw: string, cat: CategoryKey, target = 240): string[] {
  const info = CATEGORIES[cat];
  const seed = cleanSeed(seedRaw);
  const bank = BANK[cat];
  const out = new Set<string>();

  const add = (s: string) => {
    const v = s.toLowerCase();
    if (v.length < info.minLen || v.length > info.maxLen) return;
    if (!isValidUsername(v)) return;
    if (/(.)\1\1/.test(v)) return; // три одинаковых подряд
    if (/[^aeiouy]{4,}/.test(v) && cat !== "random") return; // нечитаемые скопления согласных
    if (/[0-9_]/.test(v)) return; // чистые варианты без цифр и подчёркиваний
    out.add(v);
  };

  if (seed.length >= 2) {
    // детерминированная база: корень + все суффиксы/префиксы
    for (const s of bank.suffixes) add(join(seed, s));
    for (const p of bank.prefixes) add(join(p, seed));
    add(seed);
  }

  let attempts = 0;
  while (out.size < target && attempts < 6000) {
    attempts++;
    const r = Math.random();
    if (seed.length >= 2) {
      const stem = Math.random() < 0.55 ? seed : trunc(seed, between(2, 5));
      if (r < 0.32) add(join(stem, pick(bank.suffixes)));
      else if (r < 0.42) add(join(pick(bank.prefixes), stem));
      else if (r < 0.55) add(join(mutate(stem), pick(bank.suffixes)));
      else if (r < 0.68) add(mutate(stem));
      else if (r < 0.82) add(join(stem, syllableWord(cat, between(2, 4))));
      else if (r < 0.9) add(join(stem, pick(FREE_WORDS[cat])));
      else add(syllableWord(cat, between(info.minLen, Math.min(info.maxLen, 8))));
    } else {
      if (r < 0.45) add(syllableWord(cat, between(info.minLen, Math.min(info.maxLen, 8))));
      else if (r < 0.65) add(pick(FREE_WORDS[cat]));
      else if (r < 0.8) add(join(pick(bank.prefixes), syllableWord(cat, between(3, 5))));
      else if (r < 0.92) add(join(syllableWord(cat, between(3, 5)), pick(bank.suffixes)));
      else add(join(pick(FREE_WORDS[cat]), pick(bank.suffixes)));
    }
  }
  return [...out];
}
