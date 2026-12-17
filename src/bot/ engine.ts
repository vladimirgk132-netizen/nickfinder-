// Ядро поиска: подтверждение оплаты → запуск генерации → доставка результатов.
// Защита: идемпотентная обработка платежей, авто-возврат Stars при сбоях, восстановление зависших поисков.

import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { payments, searchResults, searches, users } from "@/db/schema";
import { SETTINGS, isCategory } from "./config";
import { cleanSeed } from "./generator";
import { log } from "./logger";
import { refundPayment } from "./payments";
import { runPipeline } from "./pipeline";
import { answerCb, sendMessage, show, tg, type TgMessage } from "./tg";
import { rewardReferralIfAny } from "./users";
import { backKb, renderSearch } from "./views";

async function previousUsernames(userId: number, seed: string): Promise<Set<string>> {
  const rows = await db
    .select({ u: searchResults.username })
    .from(searchResults)
    .innerJoin(searches, eq(searches.id, searchResults.searchId))
    .where(and(eq(searches.userId, userId), eq(searches.seed, seed)))
    .limit(600);
  return new Set(rows.map((r) => r.u));
}

export async function failAndRefund(searchId: number, reason: string): Promise<void> {
  const [s] = await db
    .update(searches)
    .set({ status: "failed", error: reason.slice(0, 500), updatedAt: new Date() })
    .where(and(eq(searches.id, searchId), inArray(searches.status, ["paid", "generating"])))
    .returning();
  if (!s) return;

  let refunded = true;
  if (s.paidWith === "bonus") {
    await db
      .update(users)
      .set({ bonusSearches: sql`${users.bonusSearches} + 1` })
      .where(eq(users.telegramId, s.userId));
  } else {
    const paid = await db
      .select()
      .from(payments)
      .where(and(eq(payments.searchId, s.id), inArray(payments.status, ["paid", "refund_failed"])));
    for (const p of paid) {
      if (!(await refundPayment(p.id, `search ${s.id} failed: ${reason}`))) refunded = false;
    }
    if (refunded) await db.update(searches).set({ status: "refunded" }).where(eq(searches.id, s.id));
  }

  await sendMessage(
    s.userId,
    s.paidWith === "bonus"
      ? "😔 Произошла техническая ошибка при поиске. Бонусный поиск возвращён на твой счёт — попробуй ещё раз."
      : refunded
        ? "😔 Произошла техническая ошибка при поиске. Оплаченные Stars <b>возвращены</b> на твой счёт — повторное списание не произойдёт. Попробуй ещё раз чуть позже."
        : "😔 Произошла техническая ошибка при поиске. Возврат Stars поставлен в очередь — я повторю его автоматически в ближайшие минуты. Повторно ты не платишь.",
    backKb(),
  );
}

export async function runPaidSearch(searchId: number, chatId: number, loadingMsgId?: number): Promise<void> {
  const [s] = await db
    .update(searches)
    .set({ status: "generating", updatedAt: new Date() })
    .where(and(eq(searches.id, searchId), eq(searches.status, "paid")))
    .returning();
  if (!s || !isCategory(s.category)) return;

  let delivered: Awaited<ReturnType<typeof renderSearch>> = null;
  try {
    const exclude = await previousUsernames(s.userId, cleanSeed(s.seed));
    const out = await runPipeline(s.seed, s.category, exclude);
    if (out.items.length === 0) throw new Error("no results after pipeline");

    const done = await db.transaction(async (tx) => {
      const [upd] = await tx
        .update(searches)
        .set({
          status: "done",
          candidatesCount: out.candidates,
          resultsCount: out.items.length,
          aiUsed: out.aiUsed ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(and(eq(searches.id, s.id), eq(searches.status, "generating")))
        .returning();
      if (!upd) return false;
      await tx.insert(searchResults).values(
        out.items.map((i) => ({
          searchId: s.id,
          username: i.username,
          score: i.score,
          status: i.avail.status,
          note: i.avail.note,
        })),
      );
      await tx
        .update(users)
        .set({
          searchesCount: sql`${users.searchesCount} + 1`,
          generatedCount: sql`${users.generatedCount} + ${out.candidates}`,
        })
        .where(eq(users.telegramId, s.userId));
      return true;
    });
    if (!done) return; // уже обработан восстановлением (возврат)
    delivered = await renderSearch(s.id);
  } catch (e) {
    log.error("search pipeline failed", s.id, e);
    if (loadingMsgId) await show(chatId, loadingMsgId, "⚠️ Не удалось завершить поиск…");
    await failAndRefund(s.id, (e as Error).message ?? "pipeline error");
    return;
  }

  if (delivered) await show(chatId, loadingMsgId, delivered.text, delivered.kb);
  if (s.paidWith === "stars") {
    await rewardReferralIfAny(s.userId).catch((e) => log.warn("referral reward failed", e));
  }
}

export async function onSuccessfulPayment(msg: TgMessage): Promise<void> {
  const sp = msg.successful_payment;
  if (!sp || !msg.from) return;
  const chatId = msg.chat.id;

  const [p] = await db.select().from(payments).where(eq(payments.payload, sp.invoice_payload)).limit(1);
  if (!p) {
    // неизвестный платёж — безопасно возвращаем
    log.error("successful_payment with unknown payload; refunding", sp.telegram_payment_charge_id);
    await tg("refundStarPayment", {
      user_id: msg.from.id,
      telegram_payment_charge_id: sp.telegram_payment_charge_id,
    }).catch((e) => log.error("refund of unknown payment failed", e));
    return;
  }

  // Идемпотентность: фиксируем оплату ровно один раз (и charge_id уникален в БД)
  let upd;
  try {
    upd = await db
      .update(payments)
      .set({
        status: "paid",
        telegramChargeId: sp.telegram_payment_charge_id,
        providerChargeId: sp.provider_payment_charge_id || null,
        paidAt: new Date(),
      })
      .where(
        and(
          eq(payments.id, p.id),
          inArray(payments.status, ["invoiced", "pre_checkout_ok"]),
          eq(payments.amount, sp.total_amount),
        ),
      )
      .returning();
  } catch (e) {
    log.error("duplicate charge id or db error", e);
    return;
  }
  if (!upd.length) {
    log.warn("duplicate or mismatching successful_payment ignored", p.id);
    return;
  }

  // Только один платёж может «забрать» поиск; лишний — возвращаем
  const claimed = await db
    .update(searches)
    .set({ status: "paid", paidWith: "stars", updatedAt: new Date() })
    .where(and(eq(searches.id, p.searchId), eq(searches.status, "pending_payment")))
    .returning();
  if (!claimed.length) {
    await refundPayment(p.id, "search already paid or cancelled");
    await sendMessage(chatId, "Этот поиск уже был оплачен ранее — повторный платёж возвращён тебе в Stars.", backKb());
    return;
  }

  const loading = await sendMessage(
    chatId,
    "✅ <b>Оплата получена!</b>\n\n🧠 AI генерирует и анализирует варианты, затем проверяю доступность. Это займёт до минуты…",
  );
  void runPaidSearch(p.searchId, chatId, loading?.message_id);
}

export async function startBonusSearch(
  userId: number,
  chatId: number,
  searchId: number,
  cbId: string,
  msgId?: number,
): Promise<void> {
  const [s] = await db.select().from(searches).where(eq(searches.id, searchId)).limit(1);
  if (!s || s.userId !== userId || s.status !== "pending_payment") {
    await answerCb(cbId, "Этот поиск уже недоступен", true);
    return;
  }
  if (s.price > SETTINGS.bonusMaxPrice) {
    await answerCb(cbId, `Бонусный поиск подходит для категорий до ${SETTINGS.bonusMaxPrice} ⭐`, true);
    return;
  }
  const dec = await db
    .update(users)
    .set({ bonusSearches: sql`${users.bonusSearches} - 1` })
    .where(and(eq(users.telegramId, userId), sql`${users.bonusSearches} > 0`))
    .returning();
  if (!dec.length) {
    await answerCb(cbId, "Бонусных поисков нет", true);
    return;
  }
  const claimed = await db
    .update(searches)
    .set({ status: "paid", paidWith: "bonus", updatedAt: new Date() })
    .where(and(eq(searches.id, s.id), eq(searches.status, "pending_payment")))
    .returning();
  if (!claimed.length) {
    await db
      .update(users)
      .set({ bonusSearches: sql`${users.bonusSearches} + 1` })
      .where(eq(users.telegramId, userId));
    await answerCb(cbId);
    return;
  }
  await answerCb(cbId);
  const loadingId = await show(
    chatId,
    msgId,
    "🎁 <b>Бонусный поиск активирован!</b>\n\n🧠 AI генерирует и анализирует варианты, затем проверяю доступность…",
  );
  void runPaidSearch(s.id, chatId, loadingId);
}

/** Восстановление: зависшие поиски → возврат; неудачные возвраты → повтор; оплаченные без поиска → возврат. */
export async function recoverStuck(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - SETTINGS.stuckSearchMinutes * 60_000);
    const stuck = await db
      .select({ id: searches.id })
      .from(searches)
      .where(and(inArray(searches.status, ["paid", "generating"]), lt(searches.updatedAt, cutoff)));
    for (const s of stuck) await failAndRefund(s.id, "stuck search timeout");

    const failedRefunds = await db.select().from(payments).where(eq(payments.status, "refund_failed"));
    for (const p of failedRefunds) {
      if (await refundPayment(p.id, "retry refund")) {
        await db.update(searches).set({ status: "refunded" }).where(eq(searches.id, p.searchId));
        await sendMessage(p.userId, "✅ Возврат Stars за неудавшийся поиск выполнен.");
      }
    }

    const orphan = await db
      .select({ pid: payments.id, sid: payments.searchId })
      .from(payments)
      .innerJoin(searches, eq(searches.id, payments.searchId))
      .where(
        and(
          eq(payments.status, "paid"),
          eq(searches.status, "pending_payment"),
          lt(payments.paidAt, new Date(Date.now() - 3 * 60_000)),
        ),
      );
    for (const o of orphan) {
      if (await refundPayment(o.pid, "paid but search was never started")) {
        await db.update(searches).set({ status: "refunded" }).where(eq(searches.id, o.sid));
      }
    }
  } catch (e) {
    log.error("recoverStuck failed", e);
  }
}
