// Модуль платежей Telegram Stars (валюта XTR): счёт, pre_checkout, возврат.

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { payments, searches } from "@/db/schema";
import { CATEGORIES, isCategory } from "./config";
import { log } from "./logger";
import { tg, type TgPreCheckout } from "./tg";

export async function createInvoice(chatId: number, userId: number, searchId: number): Promise<boolean> {
  const [s] = await db.select().from(searches).where(eq(searches.id, searchId)).limit(1);
  if (!s || s.userId !== userId || s.status !== "pending_payment" || !isCategory(s.category)) return false;
  const cat = CATEGORIES[s.category];
  const payload = `nf_${s.id}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await db.insert(payments).values({
    payload,
    userId,
    searchId: s.id,
    amount: s.price,
    currency: "XTR",
    status: "invoiced",
  });

  await tg("sendInvoice", {
    chat_id: chatId,
    title: `Поиск: ${cat.title}`,
    description: `AI-подбор юзернеймов в категории «${cat.title}»${s.seed ? ` по запросу «${s.seed}»` : ""}. Генерация начнётся после подтверждения оплаты.`,
    payload,
    provider_token: "",
    currency: "XTR",
    prices: [{ label: `Категория «${cat.title}»`, amount: s.price }],
  });
  return true;
}

export async function handlePreCheckout(q: TgPreCheckout): Promise<void> {
  let ok = false;
  let error = "Платёж недоступен. Начни поиск заново.";
  try {
    const [p] = await db.select().from(payments).where(eq(payments.payload, q.invoice_payload)).limit(1);
    if (
      p &&
      p.userId === q.from.id &&
      p.amount === q.total_amount &&
      q.currency === "XTR" &&
      (p.status === "invoiced" || p.status === "pre_checkout_ok")
    ) {
      const [s] = await db.select().from(searches).where(eq(searches.id, p.searchId)).limit(1);
      if (s && s.status === "pending_payment") {
        await db.update(payments).set({ status: "pre_checkout_ok" }).where(eq(payments.id, p.id));
        ok = true;
      } else {
        error = "Этот поиск уже оплачен или отменён.";
      }
    }
  } catch (e) {
    log.error("pre_checkout failed", e);
    error = "Техническая ошибка. Попробуй ещё раз позже.";
  }
  try {
    await tg("answerPreCheckoutQuery", {
      pre_checkout_query_id: q.id,
      ok,
      ...(ok ? {} : { error_message: error }),
    });
  } catch (e) {
    log.error("answerPreCheckoutQuery failed", e);
  }
}

/** Идемпотентный возврат Stars. true — средства возвращены (или уже были возвращены). */
export async function refundPayment(paymentId: number, reason: string): Promise<boolean> {
  const [p] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!p || !p.telegramChargeId) return false;
  if (p.status === "refunded") return true;
  try {
    await tg("refundStarPayment", { user_id: p.userId, telegram_payment_charge_id: p.telegramChargeId });
  } catch (e) {
    const msg = String((e as Error).message);
    if (!/CHARGE_ALREADY_REFUNDED/i.test(msg)) {
      log.error("refundStarPayment failed", paymentId, e);
      await db
        .update(payments)
        .set({ status: "refund_failed", error: `${reason}; ${msg}`.slice(0, 500) })
        .where(eq(payments.id, p.id));
      return false;
    }
  }
  await db
    .update(payments)
    .set({ status: "refunded", refundedAt: new Date(), error: reason.slice(0, 500) })
    .where(eq(payments.id, p.id));
  log.info("payment refunded", paymentId, reason);
  return true;
}
export async function cleanSeed(..._args: unknown[]): Promise<unknown> {
  return null;
}

export async function generateCandidates(..._args: unknown[]): Promise<unknown> {
  return [];
}

