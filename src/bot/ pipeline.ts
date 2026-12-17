// Конвейер поиска: генерация 100–300 вариантов → анализ и оценка → проверка доступности → отбор.

import { aiAnalyze } from "./ai";
import { checkMany, type AvailResult } from "./availability";
import { SETTINGS, type CategoryKey } from "./config";
import { cleanSeed, generateCandidates } from "./generator";
import { scoreHeuristic } from "./scoring";

export interface PipelineItem {
  username: string;
  score: number;
  avail: AvailResult;
}
export interface PipelineOutput {
  candidates: number;
  aiUsed: boolean;
  items: PipelineItem[];
}

const rank = { free: 0, unknown: 1, taken: 2 } as const;

export async function runPipeline(
  seedRaw: string,
  cat: CategoryKey,
  exclude: Set<string>,
): Promise<PipelineOutput> {
  const seed = cleanSeed(seedRaw);
  const candidates = generateCandidates(seed, cat, SETTINGS.candidatesTarget).filter((n) => !exclude.has(n));
  if (candidates.length < 10) throw new Error("generator produced too few candidates");

  // 1. базовая оценка и отбор пула для AI
  const scored = candidates
    .map((n) => ({ n, h: scoreHeuristic(n, cat, seed).score }))
    .sort((a, b) => b.h - a.h);
  const pool = scored.slice(0, SETTINGS.aiPoolSize);

  // 2. AI-анализ (если настроен)
  const ai = await aiAnalyze(seed, cat, pool.map((p) => p.n));
  const finals = new Map<string, number>();
  for (const p of pool) {
    const a = ai?.scores.get(p.n);
    finals.set(p.n, a === undefined ? p.h : Math.round(0.65 * a + 0.35 * p.h));
  }
  if (ai) {
    for (const [n, a] of ai.extra) {
      if (exclude.has(n)) continue;
      const h = scoreHeuristic(n, cat, seed).score;
      finals.set(n, Math.round(0.65 * a + 0.35 * h));
    }
  }

  // 3. лучшие по итоговой оценке идут на проверку доступности (максимально близко ко времени показа)
  const top = [...finals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, SETTINGS.checkPoolSize);
  const avail = await checkMany(top.map(([n]) => n), 5);

  const checked: PipelineItem[] = top
    .map(([username, score]) => ({
      username,
      score: Math.min(99, score),
      avail: avail.get(username)!,
    }))
    .filter((i) => i.avail);

  // 4. свободные в приоритете; если их мало — добираем непроверенными и занятыми (с явным статусом)
  const selected = [...checked]
    .sort((a, b) => rank[a.avail.status] - rank[b.avail.status] || b.score - a.score)
    .slice(0, SETTINGS.resultsCount)
    .sort((a, b) => b.score - a.score);

  return { candidates: candidates.length, aiUsed: Boolean(ai), items: selected };
}
