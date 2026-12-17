import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { payments, searches } from "@/db/schema";
import { CATEGORIES, isCategory } from "./config";
import { log } from "./logger";
import { tg, type TgPreCheckout } from "./tg";

export async function createInvoice(
  chatId: number,
  userId: number,
  searchId: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(searchId) || searchId <= 0) return false;

  const [s] = await db
    .select()
    .from(searches)
    .where(and(eq(searches.id, searchId), eq(searches.userId, userId), eq(searches.status, "pending_payment")))
    .limit(1);

  if (!s || !isCategory(s.category)) return false;

  const amount = s.price > 0 ? s.price : CATEGORIES[s.category].price;
  const payload = `nf:${s.id}:${userId}:${Date.now()}`;

  const [payment] = await db
    .insert(payments)
    .values({
      payload,
      userId,
      searchId: s.id,
      amount,
      currency: "XTR",
      status: "invoiced",
    })
    .returning();

  const title = `Поиск юзернеймов (${CATEGORIES[s.category].title})`;
  const description = s.seed
    ? `Подборка вариантов по запросу «${s.seed.slice(0, 80)}» и проверка доступности.`
    : "Подборка случайных вариантов и проверка доступности.";

  try {
    await tg("sendInvoice", {
      chat_id: chatId,
      title: title.slice(0, 32),
      description: description.slice(0, 255),
      payload,
      provider_token: "",
      currency: "XTR",
      prices: [{ label: CATEGORIES[s.category].title.slice(0, 32), amount }],
    });
    return true;
  } catch (e) {
    log.error("sendInvoice failed", payment.id, e);
    await db
      .update(payments)
      .set({ status: "failed", error: String((e as Error)?.message ?? e).slice(0, 500) })
      .where(eq(payments.id, payment.id));
    throw e;
  }
}

export async function handlePreCheckout(q: TgPreCheckout): Promise<void> {
  const [p] = await db.select().from(payments).where(eq(payments.payload, q.invoice_payload)).limit(1);

  if (!p || p.userId !== q.from.id || q.currency !== "XTR" || q.total_amount !== p.amount) {
    await tg("answerPreCheckoutQuery", {
      pre_checkout_query_id: q.id,
      ok: false,
      error_message: "Платёж недействителен или устарел. Начни поиск заново.",
    }).catch((e) => log.error("answerPreCheckoutQuery(false) failed", e));
    return;
  }

  const [s] = await db.select().from(searches).where(eq(searches.id, p.searchId)).limit(1);
  if (!s || s.status !== "pending_payment") {
    await tg("answerPreCheckoutQuery", {
      pre_checkout_query_id: q.id,
      ok: false,
      error_message: "Этот поиск уже недоступен. Начни заново.",
    }).catch((e) => log.error("answerPreCheckoutQuery(false search) failed", e));
    return;
  }

  await db
    .update(payments)
    .set({ status: "pre_checkout_ok" })
    .where(and(eq(payments.id, p.id), eq(payments.status, "invoiced")));

  await tg("answerPreCheckoutQuery", {
    pre_checkout_query_id: q.id,
    ok: true,
  });
}

export async function refundPayment(paymentId: number, reason = "refund"): Promise<boolean> {
  const [p] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.id, paymentId), inArray(payments.status, ["paid", "refund_failed"])))
    .limit(1);

  if (!p || !p.telegramChargeId) return false;

  try {
    await tg("refundStarPayment", {
      user_id: p.userId,
      telegram_payment_charge_id: p.telegramChargeId,
    });
    await db
      .update(payments)
      .set({ status: "refunded", refundedAt: new Date(), error: null })
      .where(eq(payments.id, p.id));
    return true;
  } catch (e) {
    log.error("refundStarPayment failed", p.id, reason, e);
    await db
      .update(payments)
      .set({ status: "refund_failed", error: `${reason}: ${String((e as Error)?.message ?? e)}`.slice(0, 500) })
      .where(eq(payments.id, p.id));
    return false;
  }
}
