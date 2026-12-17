// Настройки продукта: категории, цены, лимиты.

export type CategoryKey =
  | "beautiful"
  | "short"
  | "rare"
  | "status"
  | "aesthetic"
  | "minimal"
  | "random";

export interface CategoryInfo {
  key: CategoryKey;
  emoji: string;
  title: string;
  price: number; // Telegram Stars
  description: string;
  minLen: number;
  maxLen: number;
}

const envInt = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : def;
};

export const CATEGORIES: Record<CategoryKey, CategoryInfo> = {
  beautiful: {
    key: "beautiful",
    emoji: "💎",
    title: "Красивые",
    price: envInt("PRICE_BEAUTIFUL", 10),
    description: "приятные на слух, гармоничные сочетания",
    minLen: 5,
    maxLen: 10,
  },
  short: {
    key: "short",
    emoji: "⚡",
    title: "Короткие",
    price: 5,
    description: "минимальная длина (5–6 символов)",
    minLen: 5,
    maxLen: 6,
  },
  rare: {
    key: "rare",
    emoji: "💠",
    title: "Редкие",
    price: 20,
    description: "необычные сочетания, не похожие на шаблоны",
    minLen: 5,
    maxLen: 9,
  },
  status: {
    key: "status",
    emoji: "👑",
    title: "Статусные",
    price: 15,
    description: "лаконичные и выразительные, с ощущением солидности",
    minLen: 5,
    maxLen: 10,
  },
  aesthetic: {
    key: "aesthetic",
    emoji: "🌙",
    title: "Эстетичные",
    price: 15,
    description: "визуально гармоничные, красиво смотрятся в профиле",
    minLen: 5,
    maxLen: 11,
  },
  minimal: {
    key: "minimal",
    emoji: "✨",
    title: "Минималистичные",
    price: 5,
    description: "простые, чистые, легко читаются",
    minLen: 5,
    maxLen: 8,
  },
  random: {
    key: "random",
    emoji: "🎲",
    title: "Случайные",
    price: 1,
    description: "разнообразные варианты без привязки к стилю",
    minLen: 5,
    maxLen: 12,
  },
};

export const CATEGORY_ORDER: CategoryKey[] = [
  "beautiful",
  "short",
  "rare",
  "status",
  "aesthetic",
  "minimal",
  "random",
];

export function isCategory(k: string): k is CategoryKey {
  return k in CATEGORIES;
}

export const SETTINGS = {
  /** сколько вариантов показываем пользователю */
  resultsCount: envInt("RESULTS_COUNT", 8),
  /** сколько предварительных вариантов генерируем (100–300) */
  candidatesTarget: 240,
  /** сколько лучших по эвристике отправляем на AI-оценку */
  aiPoolSize: 60,
  /** сколько лучших по итоговой оценке проверяем на доступность */
  checkPoolSize: 24,
  /** максимум стоимости категории, которую можно оплатить бонусным поиском */
  bonusMaxPrice: 5,
  favoritesLimitFree: 20,
  favoritesLimitPremium: 100,
  watchLimitFree: 5,
  watchLimitPremium: 30,
  watchIntervalMin: envInt("WATCH_INTERVAL_MIN", 10),
  referralRewardsMax: 20,
  /** максимальная длительность одного поиска до авто-возврата Stars */
  stuckSearchMinutes: 4,
};
