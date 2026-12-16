// Модуль работы с пользователями и рефералами.

import { eq, sql, and } from "drizzle-orm";
import { db } from "@/db";
import { referrals, users } from "@/db/schema";
import { SETTINGS } from "./config";
import { sendMessage, type TgUser } from "./tg";

export type User = typeof users.$inferSelect;

export async function getUser(telegramId: number): Promise<User | undefined> {
  const [u] = await db.select().from(users).where(eq(users.telegramId, telegramId)).limit(1);
  return u;
}

export async function upsertUser(
  from: TgUser,
  refInviter?: number,
): Promise<{ user: User; isNew: boolean }> {
  const inserted = await db
    .insert(users)
    .values({
      telegramId: from.id,
      username: from.username ?? null,
      firstName: from.first_name ?? null,
      referredBy: refInviter && refInviter !== from.id ? refInviter : null,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) {
    const user = inserted[0];
    if (user.referredBy) {
      const inviter = await getUser(user.referredBy);
      if (inviter) {
        await db
          .insert(referrals)
          .values({ inviterId: user.referredBy, inviteeId: user.telegramId })
          .onConflictDoNothing();
      } else {
        await db.update(users).set({ referredBy: null }).where(eq(users.id, user.id));
      }
    }
    return { user, isNew: true };
  }

  const [user] = await db
    .update(users)
    .set({ username: from.username ?? null, firstName: from.first_name ?? null, lastSeenAt: new Date() })
    .where(eq(users.telegramId, from.id))
    .returning();
  return { user, isNew: false };
}

export async function setState(telegramId: number, state: string, data: Record<string, unknown> = {}) {
  await db.update(users).set({ state, stateData: data }).where(eq(users.telegramId, telegramId));
}

/**
 * Реферальная награда. Начисляется только когда приглашённый совершил первый РЕАЛЬНЫЙ платный
 * поиск через Telegram Stars — защита от накрутки фиктивными аккаунтами.
 */
export async function rewardReferralIfAny(inviteeId: number): Promise<void> {
  const [ref] = await db
    .select()
    .from(referrals)
    .where(and(eq(referrals.inviteeId, inviteeId), eq(referrals.status, "pending")))
    .limit(1);
  if (!ref) return;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(referrals)
    .where(and(eq(referrals.inviterId, ref.inviterId), eq(referrals.status, "rewarded")));
  if (count >= SETTINGS.referralRewardsMax) return;

  const claimed = await db
    .update(referrals)
    .set({ status: "rewarded", rewardedAt: new Date() })
    .where(and(eq(referrals.id, ref.id), eq(referrals.status, "pending")))
    .returning();
  if (!claimed.length) return;

  await db
    .update(users)
    .set({ bonusSearches: sql`${users.bonusSearches} + 1` })
    .where(eq(users.telegramId, ref.inviterId));
  await sendMessage(
    ref.inviterId,
    "🎉 Твой друг совершил первый поиск по твоей ссылке! Тебе начислен <b>1 бонусный поиск</b> (для категорий до 5 ⭐).",
  );
}

export async function referralStats(telegramId: number) {
  const rows = await db
    .select({ status: referrals.status, c: sql<number>`count(*)::int` })
    .from(referrals)
    .where(eq(referrals.inviterId, telegramId))
    .groupBy(referrals.status);
  const total = rows.reduce((a, r) => a + r.c, 0);
  const rewarded = rows.find((r) => r.status === "rewarded")?.c ?? 0;
  return { total, rewarded };
}
