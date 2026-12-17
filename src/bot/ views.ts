// Отображение: тексты и клавиатуры экранов.

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { favorites, searchResults, searches, watchlist } from "@/db/schema";
import { CATEGORIES, CATEGORY_ORDER, SETTINGS, isCategory } from "./config";
import { favoritesLimit, isPremium } from "./premium";
import { esc, type Kb } from "./tg";
import { referralStats, type User } from "./users";
import { getBotUsername } from "./state";

export const STATUS_TEXT: Record<string, string> = {
  free: "🟢 Свободен",
  taken: "🔴 Занят",
  unknown: "⚪ Не удалось проверить",
};
export const statusText = (s: string | null | undefined) => STATUS_TEXT[s ?? ""] ?? "⚪ Не проверялся";

const fmtTime = (d: Date) =>
  d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }) + " МСК";
const fmtDate = (d: Date) =>
  d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Moscow" });

export const DISCLAIMER =
  "<i>Оценка AI — субъективная оценка качества, а не гарантия популярности или уникальности. Свободный юзернейм может стать занятым в любой момент — бот не резервирует его за тобой.</i>";

export const WELCOME =
  "Привет! Добро пожаловать в <b>NickFinder</b>!\n\nЯ помогу тебе найти красивый, оригинальный и свободный Telegram-юзернейм.\n\nВыбирай категорию, получай подборку лучших вариантов и сохраняй понравившиеся ники!";

export const menuKb = (): Kb => [
  [{ text: "🔎 Найти юзернейм", callback_data: "find" }],
  [
    { text: "⭐ Избранное", callback_data: "favs" },
    { text: "👤 Мой профиль", callback_data: "prof" },
  ],
  [{ text: "💎 Premium", callback_data: "prem" }],
];

export const backKb = (): Kb => [[{ text: "🏠 Вернуться в меню", callback_data: "menu" }]];

export const findKb = (): Kb => [
  [{ text: "🔤 По имени", callback_data: "m:name" }],
  [{ text: "💬 По определённому слову", callback_data: "m:word" }],
  [{ text: "🎲 Случайная генерация", callback_data: "m:rand" }],
  [{ text: "🏠 Меню", callback_data: "menu" }],
];

export function categoriesView(seed: string, method: string): { text: string; kb: Kb } {
  const lines = CATEGORY_ORDER.map((k) => {
    const c = CATEGORIES[k];
    return `${c.emoji} <b>${c.title}</b> — ${c.price} ⭐ · <i>${c.description}</i>`;
  });
  const head = seed
    ? `Запрос: <b>${esc(seed)}</b>`
    : method === "rand"
      ? "Режим: <b>случайная генерация</b>"
      : "";
  const kb: Kb = CATEGORY_ORDER.map((k) => [
    { text: `${CATEGORIES[k].emoji} ${CATEGORIES[k].title} — ${CATEGORIES[k].price} ⭐`, callback_data: `c:${k}` },
  ]);
  kb.push([{ text: "🏠 Меню", callback_data: "menu" }]);
  return { text: `${head ? head + "\n\n" : ""}Выбери категорию юзернеймов:\n\n${lines.join("\n")}`, kb };
}

export function confirmView(search: { id: number; category: string; seed: string; price: number }, bonus: number) {
  const c = isCategory(search.category) ? CATEGORIES[search.category] : null;
  const text =
    `${c?.emoji ?? ""} Категория: <b>${esc(c?.title ?? search.category)}</b>\n` +
    `${search.seed ? `Запрос: <b>${esc(search.seed)}</b>\n` : ""}` +
    `Стоимость поиска: <b>${search.price} ⭐ Telegram Stars</b>\n\n` +
    "AI сгенерирует сотни вариантов, оценит их и проверит доступность лучших. Генерация начнётся только после подтверждения оплаты от Telegram. " +
    "Если после оплаты произойдёт техническая ошибка — Stars будут возвращены автоматически.";
  const kb: Kb = [[{ text: `⭐ Оплатить ${search.price} Stars`, callback_data: `pay:${search.id}` }]];
  if (bonus > 0 && search.price <= SETTINGS.bonusMaxPrice) {
    kb.push([{ text: `🎁 Бонусный поиск (осталось ${bonus})`, callback_data: `bonus:${search.id}` }]);
  }
  kb.push([{ text: "↩️ Изменить категорию", callback_data: `chcat:${search.id}` }]);
  kb.push([{ text: "🏠 Меню", callback_data: "menu" }]);
  return { text, kb };
}

export async function renderSearch(searchId: number): Promise<{ text: string; kb: Kb } | null> {
  const [s] = await db.select().from(searches).where(eq(searches.id, searchId)).limit(1);
  if (!s) return null;
  const results = await db
    .select()
    .from(searchResults)
    .where(eq(searchResults.searchId, s.id))
    .orderBy(desc(searchResults.score), searchResults.id);
  const favs = await db.select({ u: favorites.username }).from(favorites).where(eq(favorites.userId, s.userId));
  const favSet = new Set(favs.map((f) => f.u));
  const cat = isCategory(s.category) ? CATEGORIES[s.category] : null;

  const lines = results.map(
    (r, i) =>
      `${i + 1}. <code>@${r.username}</code> — <b>${r.score}/100</b> · ${statusText(r.status)}${r.note ? `\n    <i>${esc(r.note)}</i>` : ""}`,
  );
  const last = results.reduce<Date | null>((a, r) => (!a || r.checkedAt > a ? r.checkedAt : a), null);
  const text =
    "<b>Поиск завершён!</b>\nМы нашли подходящие варианты для тебя:\n\n" +
    `${cat ? `${cat.emoji} ${cat.title}` : ""}${s.seed ? ` · запрос «${esc(s.seed)}»` : ""}\n\n` +
    `${lines.join("\n")}\n\n` +
    "Статус каждого варианта указан отдельно.\n" +
    `${last ? `Проверено: ${fmtTime(last)}\n` : ""}\n` +
    DISCLAIMER;

  const kb: Kb = results.map((r) => {
    const row = [
      { text: `📋 ${r.username}`, copy_text: { text: `@${r.username}` } },
      { text: favSet.has(r.username) ? "✅ В избранном" : "⭐ В избранное", callback_data: `fv:${r.id}` },
      { text: "🔄", callback_data: `rc:${r.id}` },
    ];
    if (r.status === "taken" && !r.note?.includes("формат")) row.push({ text: "👁", callback_data: `w:${r.id}` });
    return row;
  });
  kb.push([{ text: "🔁 Найти ещё", callback_data: `more:${s.id}` }]);
  kb.push([
    { text: "🗂 Изменить категорию", callback_data: `chcat:${s.id}` },
    { text: "🏠 Вернуться в меню", callback_data: "menu" },
  ]);
  return { text, kb };
}

export async function renderFavorites(userId: number): Promise<{ text: string; kb: Kb }> {
  const rows = await db
    .select()
    .from(favorites)
    .where(eq(favorites.userId, userId))
    .orderBy(desc(favorites.createdAt))
    .limit(15);
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(favorites)
    .where(eq(favorites.userId, userId));
  if (!rows.length) {
    return {
      text: "⭐ <b>Избранное</b>\n\nПока пусто. Нажимай «⭐ В избранное» рядом с понравившимися юзернеймами в результатах поиска.",
      kb: [
        [{ text: "🔎 Найти юзернейм", callback_data: "find" }],
        [{ text: "👁 Список наблюдения", callback_data: "wl" }],
        [{ text: "🏠 Меню", callback_data: "menu" }],
      ],
    };
  }
  const lines = rows.map(
    (f, i) =>
      `${i + 1}. <code>@${f.username}</code>${f.score ? ` — ${f.score}/100` : ""} · ${statusText(f.lastStatus)}`,
  );
  const kb: Kb = rows.map((f) => {
    const row = [
      { text: `📋 ${f.username}`, copy_text: { text: `@${f.username}` } },
      { text: "🔄", callback_data: `fr:${f.id}` },
      { text: "🗑", callback_data: `fd:${f.id}` },
    ];
    if (f.lastStatus === "taken") row.push({ text: "👁", callback_data: `fw:${f.id}` });
    return row;
  });
  kb.push([{ text: "👁 Список наблюдения", callback_data: "wl" }]);
  kb.push([{ text: "🏠 Меню", callback_data: "menu" }]);
  return {
    text:
      `⭐ <b>Избранное</b> (${total})\n\n${lines.join("\n")}\n\n` +
      "🔄 — перепроверить доступность, 🗑 — удалить, 👁 — следить за занятым юзернеймом.",
    kb,
  };
}

export async function renderWatchlist(userId: number): Promise<{ text: string; kb: Kb }> {
  const rows = await db.select().from(watchlist).where(eq(watchlist.userId, userId)).orderBy(desc(watchlist.createdAt));
  if (!rows.length) {
    return {
      text:
        "👁 <b>Охота за никами</b>\n\nСписок наблюдения пуст. Нажми 👁 рядом с занятым юзернеймом, и я буду периодически проверять его и сообщу, если статус изменится.\n\n" +
        "<i>Бот не регистрирует и не резервирует освободившиеся имена автоматически — только уведомляет.</i>",
      kb: [[{ text: "⭐ Избранное", callback_data: "favs" }], [{ text: "🏠 Меню", callback_data: "menu" }]],
    };
  }
  const lines = rows.map((w, i) => `${i + 1}. <code>@${w.username}</code> · ${statusText(w.lastStatus)}`);
  const kb: Kb = rows.map((w) => [
    { text: `📋 ${w.username}`, copy_text: { text: `@${w.username}` } },
    { text: "🗑 Убрать", callback_data: `wd:${w.id}` },
  ]);
  kb.push([{ text: "⭐ Избранное", callback_data: "favs" }, { text: "🏠 Меню", callback_data: "menu" }]);
  return {
    text:
      `👁 <b>Охота за никами</b> (${rows.length})\n\n${lines.join("\n")}\n\n` +
      `Проверяю каждые ~${SETTINGS.watchIntervalMin} мин. и пришлю уведомление при смене статуса. Автоматически зарегистрировать имя я не могу.`,
    kb,
  };
}

export async function renderProfile(user: User): Promise<{ text: string; kb: Kb }> {
  const [{ favCount }] = await db
    .select({ favCount: sql<number>`count(*)::int` })
    .from(favorites)
    .where(eq(favorites.userId, user.telegramId));
  const recent = await db
    .select()
    .from(searches)
    .where(and(eq(searches.userId, user.telegramId), eq(searches.status, "done")))
    .orderBy(desc(searches.createdAt))
    .limit(5);
  const refs = await referralStats(user.telegramId);
  const botName = getBotUsername();
  const link = botName ? `https://t.me/${botName}?start=ref_${user.telegramId}` : null;
  const premium = isPremium(user);

  const history = recent.length
    ? recent
        .map((s) => {
          const c = isCategory(s.category) ? CATEGORIES[s.category] : null;
          return `• ${fmtDate(s.createdAt)} — ${c?.emoji ?? ""} ${c?.title ?? s.category}${s.seed ? ` · «${esc(s.seed)}»` : ""}`;
        })
        .join("\n")
    : "пока нет";

  const text =
    "👤 <b>Мой профиль</b>\n\n" +
    `🆔 Telegram ID: <code>${user.telegramId}</code>\n` +
    `📅 Регистрация: ${fmtDate(user.createdAt)}\n` +
    `🔎 Поисков: <b>${user.searchesCount}</b>\n` +
    `🧬 Сгенерировано вариантов: <b>${user.generatedCount}</b>\n` +
    `⭐ Сохранено юзернеймов: <b>${favCount}</b> из ${favoritesLimit(user)}\n` +
    `💎 Premium: ${premium ? `активен до ${fmtDate(user.premiumUntil!)}` : "не активен"}\n` +
    `🎁 Бонусных поисков: <b>${user.bonusSearches}</b>\n\n` +
    `<b>Последние поиски:</b>\n${history}\n\n` +
    `<b>Приглашения:</b> ${refs.total} (с наградой: ${refs.rewarded})\n` +
    (link ? `Твоя ссылка: ${link}` : "");
  const kb: Kb = [
    [{ text: "👥 Пригласить друзей", callback_data: "ref" }],
    [{ text: "👁 Список наблюдения", callback_data: "wl" }],
    [{ text: "🏠 Меню", callback_data: "menu" }],
  ];
  return { text, kb };
}

export function referralView(userId: number): { text: string; kb: Kb } {
  const botName = getBotUsername();
  const link = botName ? `https://t.me/${botName}?start=ref_${userId}` : "";
  const kb: Kb = [];
  if (link) {
    kb.push([
      {
        text: "📤 Поделиться ссылкой",
        url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Ищу красивые Telegram-юзернеймы в NickFinder — попробуй!")}`,
      },
    ]);
  }
  kb.push([{ text: "↩️ Назад", callback_data: "prof" }]);
  return {
    text:
      "👥 <b>Приглашай друзей</b>\n\n" +
      "Когда приглашённый тобой пользователь совершит свой первый платный поиск, ты получишь <b>1 бонусный поиск</b> (для категорий до 5 ⭐).\n\n" +
      "Награда начисляется только за реальные оплаченные поиски — накрутка фиктивными аккаунтами не работает.\n\n" +
      (link ? `Твоя ссылка:\n${link}` : ""),
    kb,
  };
}

export function premiumView(user: User): { text: string; kb: Kb } {
  const active = isPremium(user);
  return {
    text:
      "💎 <b>NickFinder PRO</b>\n\n" +
      (active ? `Статус: активен до ${fmtDate(user.premiumUntil!)}\n\n` : "Статус: не активен\n\n") +
      "<b>Скоро в PRO:</b>\n" +
      "• увеличенное количество поисков\n" +
      "• дополнительные фильтры и настройки поиска\n" +
      "• расширенные возможности генерации\n" +
      `• до ${SETTINGS.favoritesLimitPremium} юзернеймов в избранном (сейчас ${SETTINGS.favoritesLimitFree}) и до ${SETTINGS.watchLimitPremium} в списке наблюдения (сейчас ${SETTINGS.watchLimitFree})\n` +
      "• автоматическая повторная проверка избранного\n\n" +
      "Покупка Premium откроется после тестирования MVP. Premium не отменяет честную проверку доступности.",
    kb: [[{ text: "🏠 Меню", callback_data: "menu" }]],
  };
}

