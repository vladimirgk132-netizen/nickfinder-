import { randomUUID } from "node:crypto";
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

export interface GeneratedCandidate {
  id: string;
  handle: string;
  category: CategoryKey;
  score: number;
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
): GeneratedCandidate[] {
  const seed = cleanSeed(rawSeed) || "user";
  const category = resolveCategory(categoryInput);

  const prefixes = ["neo", "pro", "x", "go", "get", "top"];
  const suffixes = ["hq", "app", "lab", "hub", "vip", "pro", "zone", "io"];
  const maxItems = Math.max(1, Math.min(count, 500));
  const result: GeneratedCandidate[] = [];
  const seen = new Set<string>();

  const addHandle = (candidate: string, baseScore: number) => {
    const cleaned = candidate.replace(/[^a-z0-9_]/gi, "").toLowerCase();
    if (!isValidUsername(cleaned) || seen.has(cleaned)) return;
    seen.add(cleaned);
    result.push({
      id: randomUUID(),
      handle: cleaned,
      category,
      score: Math.min(100, Math.max(1, baseScore)),
    });
  };

  addHandle(seed, 95);

  for (let i = 0; i < prefixes.length && result.length < maxItems; i++) {
    addHandle(`${prefixes[i]}_${seed}`, 88 - i * 2);
    addHandle(`${prefixes[i]}${seed}`, 85 - i * 2);
  }

  for (let i = 0; i < suffixes.length && result.length < maxItems; i++) {
    addHandle(`${seed}_${suffixes[i]}`, 86 - i * 2);
    addHandle(`${seed}${suffixes[i]}`, 83 - i * 2);
  }

  let num = 1;
  while (result.length < maxItems && num <= 500) {
    addHandle(`${seed}${num}`, 75);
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
