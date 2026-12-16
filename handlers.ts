// Модуль Telegram-бота: маршрутизация обновлений, экраны и действия пользователя.

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { favorites, searchResults, searches, watchlist } from "@/db/schema";
import { checkUsername } from "./availability";
import { CATEGORIES, SETTINGS, isCategory } from "./config";
import { onSuccessfulPayment, startBonusSearch } from "./engine";
import { cleanSeed } from "./generator";
import { log } from "./logger";
import { createInvoice, handlePreCheckout } from "./payments";
import { favoritesLimit, watchLimit } from "./premium";
import { allow } from "./ratelimit";
import {
  answerCb,
  esc,
  sendMessage,
  show,
  type TgCallback,
  type TgMessage,
  type Update,
} from "./tg";
import { getUser, setState, upsertUser, type User } from "./users";
import {
  WELCOME,
  backKb,
  categoriesView,
  confirmView,
  findKb,
  menuKb,
  premiumView,
  referralView,
  renderFavorites,
  renderProfile,
  renderSearch,
  renderWatchlist,
  statusText,
} from "./views";

export async function handleUpdate(u: Update): Promise<void> {
  try {
    if (u.pre_checkout_query) {
      await handlePreCheckout(u.pre_checkout_query);
    } else if (u.message) {
      await handleMessage(u.message);
    } else if (u.callback_query) {
      await handleCallback(u.callback_query);
    }
  } catch (e) {
    log.error("update handling failed", u.update_id, e);
  }
}

/* ---------------- Сообщения ---------------- */

async function handleMessage(msg: TgMessage): Promise<void> {
  if (!msg.from || msg.from.is_bot) return;
  if (msg.successful_payment) {
    await onSuccessfulPayment(msg);
    return;
  }
  if (msg.chat.type !== "private" || !msg.text) return;
  const chatId = msg.chat.id;
  const text = msg.text.trim();

  if (!allow(msg.from.id, "msg", 25, 60_000)) {
    if (allow(msg.from.id, "msg-warn", 1, 60_000)) {
      await sendMessage(chatId, "⏳ Слишком много запросов. Подожди минуту, пожалуйста.");
    }
    return;
  }

  // реферальная ссылка
  let inviter: number | undefined;
  const startMatch = text.match(/^\/start(?:@\w+)?(?:\s+(\S+))?/);
  if (startMatch?.[1]?.startsWith("ref_")) {
    const id = Number(startMatch[1].slice(4));
    if (Number.isSafeInteger(id) && id > 0) inviter = id;
  }
  const { user } = await upsertUser(msg.from, inviter);

  if (startMatch || /^\/menu(@\w+)?$/.test(text) || /^\/cancel(@\w+)?$/.test(text)) {
    await setState(user.telegramId, "idle", {});
    await sendMessage(chatId, WELCOME, menuKb());
    return;
  }
  if (/^\/help(@\w+)?$/.test(text)) {
    await sendMessage(
      chatId,
      "<b>NickFinder</b> подбирает красивые и свободные Telegram-юзернеймы.\n\n1. Нажми «🔎 Найти юзернейм»\n2. Выбери способ и категорию\n3. Оплати поиск в Telegram Stars\n4. Получи подборку с оценкой AI и статусом доступности\n\nПоддержка по платежам: /paysupport",
      menuKb(),
    );
    return;
  }
  if (/^\/paysupport(@\w+)?$/.test(text)) {
    await sendMessage(
      chatId,
      "💳 <b>Поддержка по платежам</b>\n\nЕсли после оплаты поиск не запустился или завершился технической ошибкой, Stars возвращаются автоматически. " +
        "Если этого не произошло в течение нескольких минут — напиши администратору бота, указав свой Telegram ID: " +
        `<code>${user.telegramId}</code>.\n\nПовторно за один и тот же поиск Stars не списываются.`,
      backKb(),
    );
    return;
  }

  if (user.state === "await_input") {
    const method = String(user.stateData.method ?? "name");
    if (text.length > 40) {
      await sendMessage(chatId, "Слишком длинно. Введи короткое имя или слово (до 40 символов).");
      return;
    }
    const seed = cleanSeed(text);
    if (seed.length < 2) {
      await sendMessage(
        chatId,
        "Не получилось разобрать запрос. Введи имя или слово буквами (минимум 2 буквы), например <b>Alex</b> или <b>Анна</b>.",
      );
      return;
    }
    await setState(user.telegramId, "idle", { method, seed });
    const v = categoriesView(seed, method);
    await sendMessage(chatId, v.text, v.kb);
    return;
  }

  await sendMessage(chatId, "Выбери действие в меню 👇", menuKb());
}

/* ---------------- Callback-кнопки ---------------- */

async function ownSearch(userId: number, id: number) {
  const [s] = await db.select().from(searches).where(eq(searches.id, id)).limit(1);
  return s && s.userId === userId ? s : undefined;
}

async function ownResult(userId: number, id: number) {
  const [r] = await db.select().from(searchResults).where(eq(searchResults.id, id)).limit(1);
  if (!r) return undefined;
  const s = await ownSearch(userId, r.searchId);
  return s ? { r, s } : undefined;
}

async function busy(userId: number): Promise<boolean> {
  const rows = await db
    .select({ id: searches.id })
    .from(searches)
    .where(and(eq(searches.userId, userId), inArray(searches.status, ["paid", "generating"])))
    .limit(1);
  return rows.length > 0;
}

async function openConfirm(
  user: User,
  chatId: number,
  msgId: number | undefined,
  cbId: string,
  method: string,
  seed: string,
  category: string,
) {
  if (!isCategory(category)) {
    await answerCb(cbId, "Неизвестная категория", true);
    return;
  }
  if (await busy(user.telegramId)) {
    await answerCb(cbId, "Подожди: предыдущий поиск ещё выполняется.", true);
    return;
  }
  if (!allow(user.telegramId, "newsearch", 10, 60_000)) {
    await answerCb(cbId, "Слишком часто. Попробуй через минуту.", true);
    return;
  }
  // старые неоплаченные черновики этого пользователя закрываем
  await db
    .update(searches)
    .set({ status: "failed", error: "superseded", updatedAt: new Date() })
    .where(and(eq(searches.userId, user.telegramId), eq(searches.status, "pending_payment")));
  const [s] = await db
    .insert(searches)
    .values({ userId: user.telegramId, method, seed, category, price: CATEGORIES[category].price })
    .returning();
  await answerCb(cbId);
  const v = confirmView(s, user.bonusSearches);
  await show(chatId, msgId, v.text, v.kb);
}

async function handleCallback(cb: TgCallback): Promise<void> {
  const msg = cb.message;
  if (!msg || !cb.data) {
    await answerCb(cb.id);
    return;
  }
  if (!allow(cb.from.id, "cb", 40, 60_000)) {
    await answerCb(cb.id, "⏳ Слишком часто. Подожди немного.", true);
    return;
  }
  const chatId = msg.chat.id;
  const msgId = msg.message_id;
  const { user } = await upsertUser(cb.from);
  const uid = user.telegramId;
  const [action, arg = ""] = cb.data.split(":");
  const id = Number(arg);

  switch (action) {
    case "menu": {
      await answerCb(cb.id);
      await setState(uid, "idle", {});
      await show(chatId, msgId, WELCOME, menuKb());
      return;
    }
    case "find": {
      await answerCb(cb.id);
      await show(chatId, msgId, "🔎 <b>Как будем искать?</b>", findKb());
      return;
    }
    case "m": {
      await answerCb(cb.id);
      if (arg === "rand") {
        await setState(uid, "idle", { method: "random", seed: "" });
        const v = categoriesView("", "rand");
        await show(chatId, msgId, v.text, v.kb);
        return;
      }
      const method = arg === "word" ? "word" : "name";
      await setState(uid, "await_input", { method });
      await show(
        chatId,
        msgId,
        method === "name"
          ? "🔤 Введи <b>имя</b>, по которому подобрать юзернеймы.\nНапример: <i>Alex</i> или <i>Анна</i>"
          : "💬 Введи <b>слово</b>, вокруг которого подобрать юзернеймы.\nНапример: <i>dream</i> или <i>космос</i>",
        [[{ text: "↩️ Назад", callback_data: "find" }]],
      );
      return;
    }
    case "c": {
      const method = String(user.stateData.method ?? "");
      if (!method) {
        await answerCb(cb.id, "Сессия устарела, начни заново", true);
        await show(chatId, msgId, "🔎 <b>Как будем искать?</b>", findKb());
        return;
      }
      await openConfirm(user, chatId, msgId, cb.id, method, String(user.stateData.seed ?? ""), arg);
      return;
    }
    case "chcat": {
      const s = await ownSearch(uid, id);
      if (!s) return void (await answerCb(cb.id, "Поиск не найден", true));
      await answerCb(cb.id);
      await setState(uid, "idle", { method: s.method, seed: s.seed });
      const v = categoriesView(s.seed, s.method === "random" ? "rand" : s.method);
      await sendMessage(chatId, v.text, v.kb);
      return;
    }
    case "more": {
      const s = await ownSearch(uid, id);
      if (!s) return void (await answerCb(cb.id, "Поиск не найден", true));
      await setState(uid, "idle", { method: s.method, seed: s.seed });
      await openConfirm(user, chatId, undefined, cb.id, s.method, s.seed, s.category);
      return;
    }
    case "pay": {
      if (!allow(uid, "invoice", 6, 60_000)) {
        return void (await answerCb(cb.id, "Слишком часто. Попробуй через минуту.", true));
      }
      if (await busy(uid)) {
        return void (await answerCb(cb.id, "Подожди: предыдущий поиск ещё выполняется.", true));
      }
      try {
        const ok = await createInvoice(chatId, uid, id);
        await answerCb(cb.id, ok ? "Счёт отправлен 👇" : "Этот поиск уже недоступен. Начни заново.", !ok);
      } catch (e) {
        log.error("createInvoice failed", e);
        await answerCb(cb.id, "Не удалось создать счёт. Попробуй ещё раз.", true);
      }
      return;
    }
    case "bonus": {
      await startBonusSearch(uid, chatId, id, cb.id, msgId);
      return;
    }
    case "rc": {
      if (!allow(uid, "recheck", 20, 60_000)) {
        return void (await answerCb(cb.id, "Слишком часто. Подожди немного.", true));
      }
      const o = await ownResult(uid, id);
      if (!o) return void (await answerCb(cb.id, "Не найдено", true));
      const res = await checkUsername(o.r.username);
      await db
        .update(searchResults)
        .set({ status: res.status, note: res.note, checkedAt: new Date() })
        .where(eq(searchResults.id, o.r.id));
      await answerCb(cb.id, `@${o.r.username}: ${statusText(res.status)}`);
      const v = await renderSearch(o.s.id);
      if (v) await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "fv": {
      const o = await ownResult(uid, id);
      if (!o) return void (await answerCb(cb.id, "Не найдено", true));
      const [existing] = await db
        .select()
        .from(favorites)
        .where(and(eq(favorites.userId, uid), eq(favorites.username, o.r.username)))
        .limit(1);
      if (existing) {
        await db.delete(favorites).where(eq(favorites.id, existing.id));
        await answerCb(cb.id, "Удалено из избранного");
      } else {
        const [{ n }] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(favorites)
          .where(eq(favorites.userId, uid));
        if (n >= favoritesLimit(user)) {
          return void (await answerCb(cb.id, `Лимит избранного: ${favoritesLimit(user)}. Удали что-нибудь или дождись Premium.`, true));
        }
        await db
          .insert(favorites)
          .values({
            userId: uid,
            username: o.r.username,
            score: o.r.score,
            lastStatus: o.r.status,
            lastCheckedAt: o.r.checkedAt,
          })
          .onConflictDoNothing();
        await answerCb(cb.id, "⭐ Добавлено в избранное");
      }
      const v = await renderSearch(o.s.id);
      if (v) await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "w": {
      const o = await ownResult(uid, id);
      if (!o) return void (await answerCb(cb.id, "Не найдено", true));
      await addWatch(user, o.r.username, o.r.status, cb.id);
      return;
    }
    case "favs": {
      await answerCb(cb.id);
      const v = await renderFavorites(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "fr": {
      if (!allow(uid, "recheck", 20, 60_000)) {
        return void (await answerCb(cb.id, "Слишком часто. Подожди немного.", true));
      }
      const [f] = await db.select().from(favorites).where(and(eq(favorites.id, id), eq(favorites.userId, uid))).limit(1);
      if (!f) return void (await answerCb(cb.id, "Не найдено", true));
      const res = await checkUsername(f.username);
      await db.update(favorites).set({ lastStatus: res.status, lastCheckedAt: new Date() }).where(eq(favorites.id, f.id));
      await answerCb(cb.id, `@${f.username}: ${statusText(res.status)}`);
      const v = await renderFavorites(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "fd": {
      await db.delete(favorites).where(and(eq(favorites.id, id), eq(favorites.userId, uid)));
      await answerCb(cb.id, "Удалено");
      const v = await renderFavorites(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "fw": {
      const [f] = await db.select().from(favorites).where(and(eq(favorites.id, id), eq(favorites.userId, uid))).limit(1);
      if (!f) return void (await answerCb(cb.id, "Не найдено", true));
      await addWatch(user, f.username, f.lastStatus, cb.id);
      return;
    }
    case "wl": {
      await answerCb(cb.id);
      const v = await renderWatchlist(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "wd": {
      await db.delete(watchlist).where(and(eq(watchlist.id, id), eq(watchlist.userId, uid)));
      await answerCb(cb.id, "Убрано из наблюдения");
      const v = await renderWatchlist(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "prof": {
      await answerCb(cb.id);
      const fresh = (await getUser(uid)) ?? user;
      const v = await renderProfile(fresh);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "ref": {
      await answerCb(cb.id);
      const v = referralView(uid);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    case "prem": {
      await answerCb(cb.id);
      const v = premiumView(user);
      await show(chatId, msgId, v.text, v.kb);
      return;
    }
    default:
      await answerCb(cb.id);
  }
}

async function addWatch(user: User, username: string, status: string | null, cbId: string) {
  const uid = user.telegramId;
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(watchlist)
    .where(eq(watchlist.userId, uid));
  const [exists] = await db
    .select({ id: watchlist.id })
    .from(watchlist)
    .where(and(eq(watchlist.userId, uid), eq(watchlist.username, username)))
    .limit(1);
  if (exists) return void (await answerCb(cbId, `@${username} уже в списке наблюдения`, true));
  if (n >= watchLimit(user)) {
    return void (await answerCb(cbId, `Лимит списка наблюдения: ${watchLimit(user)}. Удали что-нибудь.`, true));
  }
  await db.insert(watchlist).values({
    userId: uid,
    username,
    lastStatus: status,
    lastCheckedAt: new Date(),
  });
  await answerCb(
    cbId,
    `👁 Слежу за @${username}. Уведомлю, если статус изменится. Автоматически зарегистрировать имя я не смогу.`,
    true,
  );
}

void esc;
void SETTINGS;
