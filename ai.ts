// Модуль AI-анализа. Работает с любым OpenAI-совместимым API (AI_API_KEY, AI_BASE_URL, AI_MODEL).
// AI оценивает каждый вариант по отдельным критериям категории и может предложить свои варианты.
// Если ключ не задан или API недоступен — используется встроенный эвристический анализ.

import { CATEGORIES, type CategoryKey } from "./config";
import { isValidUsername } from "./generator";
import { log } from "./logger";

const CRITERIA: Record<CategoryKey, string> = {
  beautiful: "приятное на слух, гармоничное сочетание гласных и согласных, мелодичность",
  short: "минимальная длина (5–6 символов) при сохранении произносимости и смысла",
  rare: "необычное, нешаблонное сочетание, не выглядит как типовой ник; при этом читаемо",
  status: "лаконичное, выразительное, создаёт впечатление индивидуальности и солидности",
  aesthetic: "визуально гармоничное, мягкое, хорошо смотрится в профиле, ассоциации с настроением/атмосферой",
  minimal: "простое, чистое, без лишних символов, легко читается и запоминается",
  random: "разнообразное, без привязки к стилю; оценивай общую приятность и запоминаемость",
};

export function aiEnabled(): boolean {
  return Boolean(process.env.AI_API_KEY);
}

export interface AiResult {
  scores: Map<string, number>;
  extra: Map<string, number>;
}

function extractJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

export async function aiAnalyze(seed: string, cat: CategoryKey, candidates: string[]): Promise<AiResult | null> {
  const key = process.env.AI_API_KEY;
  if (!key) return null;
  const base = (process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL ?? "gpt-4o-mini";
  const info = CATEGORIES[cat];

  const system =
    "Ты эксперт по брендингу и Telegram-юзернеймам. Оцениваешь юзернеймы строго и честно. Отвечай только JSON.";
  const user = `Категория: «${info.title}» — ${CRITERIA[cat]}.
Запрос пользователя: ${seed ? `"${seed}"` : "(нет, свободная генерация)"}.
Критерии: красивое звучание, визуальная привлекательность, длина, уникальность сочетания, простота запоминания, читаемость, соответствие категории.
Оцени каждый вариант от 0 до 100 (не завышай, плохие варианты — ниже 50) и предложи до 20 собственных лучших вариантов
(только a-z, длина ${info.minLen}-${info.maxLen}, без цифр и подчёркиваний).
Варианты: ${candidates.join(", ")}
Ответ строго в JSON: {"scores":[{"u":"name","s":87}],"extra":[{"u":"name","s":90}]}`;

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) {
      log.warn("AI API returned", res.status);
      return null;
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const parsed = extractJson(data.choices?.[0]?.message?.content ?? "") as {
      scores?: { u?: string; s?: number }[];
      extra?: { u?: string; s?: number }[];
    } | null;
    if (!parsed) return null;
    const set = new Set(candidates);
    const scores = new Map<string, number>();
    const extra = new Map<string, number>();
    for (const r of parsed.scores ?? []) {
      const u = String(r.u ?? "").toLowerCase().replace(/^@/, "");
      const s = Number(r.s);
      if (set.has(u) && Number.isFinite(s)) scores.set(u, Math.max(0, Math.min(100, Math.round(s))));
    }
    for (const r of parsed.extra ?? []) {
      const u = String(r.u ?? "").toLowerCase().replace(/^@/, "");
      const s = Number(r.s);
      if (
        !set.has(u) &&
        /^[a-z]+$/.test(u) &&
        isValidUsername(u) &&
        u.length >= info.minLen &&
        u.length <= info.maxLen &&
        Number.isFinite(s)
      ) {
        extra.set(u, Math.max(0, Math.min(100, Math.round(s))));
      }
    }
    return { scores, extra };
  } catch (e) {
    log.warn("AI analysis failed, falling back to heuristics:", e);
    return null;
  }
}
