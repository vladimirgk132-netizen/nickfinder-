import { eq } from "drizzle-orm";
import { db } from "@/db";
import { payments, searches } from "@/db/schema";
import { CATEGORIES, isCategory, SETTINGS, type CategoryKey } from "./config";

const VOWELS_RE = /^[aeiouyаеёиоуыэюя]$/i;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;

export function isVowel(ch: string): boolean {
  if (!ch) return false;
  return VOWELS_RE.test(ch.slice(0, 1));
}

export function isValidUsername(username: string): boolean {
  return USERNAME_RE.test(username.trim());
}

export function cleanSeed(seed: string): string {
  return seed
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_а-яё]/gi, "");
}

function resolveCategory(categoryInput?: string): CategoryKey {
  if (categoryInput && isCategory(categoryInput)) {
    return categoryInput;
  }
  const keys = Object.keys(CATEGORIES) as CategoryKey[];
  return keys[0];
}

export function generateCandidates(
  rawSeed: string,
  categoryInput?: string,
  count = 20
): string[] {
  const seed = cleanSeed(rawSeed) || "user";
  resolveCategory(categoryInput);

  const prefixes = ["neo", "pro", "x", "go", "get", "top"];
  const suffixes = ["hq", "app", "lab", "hub", "vip", "pro", "zone", "io"];
  const maxItems = Math.max(1, Math.min(count, 500));
  const result: string[] = [];
  const seen = new Set<string>();

  const addHandle = (candidate: string) => {
    const cleaned = candidate.replace(/[^a-z0-9_]/gi, "").toLowerCase();
    if (!isValidUsername(cleaned) || seen.has(cleaned)) return;
    seen.add(cleaned);
    result.push(cleaned);
  };

  addHandle(seed);

  for (let i = 0; i < prefixes.length && result.length < maxItems; i++) {
    addHandle(`${prefixes[i]}_${seed}`);
    addHandle(`${prefixes[i]}${seed}`);
  }

  for (let i = 0; i < suffixes.length && result.length < maxItems; i++) {
    addHandle(`${seed}_${suffixes[i]}`);
    addHandle(`${seed}${suffixes[i]}`);
  }

  let num = 1;
  while (result.length < maxItems && num <= 500) {
    addHandle(`${seed}${num}`);
    num += 1;
  }

  void db;
  void payments;
  void searches;
  void CATEGORIES;
  void SETTINGS;
  void eq;

  return result;
}
