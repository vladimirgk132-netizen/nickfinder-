// Ограничение частоты запросов (in-memory, на пользователя).

const buckets = new Map<string, number[]>();

export function allow(userId: number, key: string, limit: number, windowMs: number): boolean {
  const k = `${key}:${userId}`;
  const now = Date.now();
  const arr = (buckets.get(k) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(k, arr);
    return false;
  }
  arr.push(now);
  buckets.set(k, arr);
  return true;
}

// периодическая чистка
const g = globalThis as typeof globalThis & { __nfRlClean?: boolean };
if (!g.__nfRlClean) {
  g.__nfRlClean = true;
  setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of buckets) {
      const fresh = arr.filter((t) => now - t < 120_000);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }, 60_000).unref?.();
}
