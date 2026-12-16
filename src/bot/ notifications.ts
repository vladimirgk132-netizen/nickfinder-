// Модуль уведомлений и фоновых задач: «Охота за никами» и восстановление платежей.

import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { watchlist } from "@/db/schema";
import { checkUsername } from "./availability";
import { SETTINGS } from "./config";
import { recoverStuck } from "./engine";
import { log } from "./logger";
import { sendMessage } from "./tg";
import { statusText } from "./views";

let watching = false;

export async function checkWatchlistOnce(): Promise<void> {
  if (watching) return;
  watching = true;
  try {
    const rows = await db.select().from(watchlist).orderBy(asc(watchlist.lastCheckedAt)).limit(40);
    for (const w of rows) {
      try {
        const r = await checkUsername(w.username);
        if (r.status === "unknown") {
          await db.update(watchlist).set({ lastCheckedAt: new Date() }).where(eq(watchlist.id, w.id));
          continue;
        }
        const changed = w.lastStatus && w.lastStatus !== r.status;
        await db
          .update(watchlist)
          .set({ lastStatus: r.status, lastCheckedAt: new Date() })
          .where(eq(watchlist.id, w.id));
        if (changed) {
          const free = r.status === "free";
          await sendMessage(
            w.userId,
            `👁 <b>Статус юзернейма изменился</b>\n\n<code>@${w.username}</code>: ${statusText(w.lastStatus)} → ${statusText(r.status)}\n\n` +
              (free
                ? "Он сейчас выглядит свободным. Поторопись, если он тебе нужен — бот не резервирует и не регистрирует имена автоматически, а статус может измениться в любой момент."
                : "Продолжаю следить, пока ты не уберёшь его из списка наблюдения."),
            [
              [{ text: "📋 Копировать", copy_text: { text: `@${w.username}` } }],
              [{ text: "👁 Список наблюдения", callback_data: "wl" }],
            ],
          );
        }
        await new Promise((res) => setTimeout(res, 400));
      } catch (e) {
        log.warn("watch check failed", w.username, e);
      }
    }
  } catch (e) {
    log.error("watchlist worker failed", e);
  } finally {
    watching = false;
  }
}

export function startWorkers(): void {
  setInterval(() => void checkWatchlistOnce(), SETTINGS.watchIntervalMin * 60_000).unref?.();
  setInterval(() => void recoverStuck(), 60_000).unref?.();
  setTimeout(() => void recoverStuck(), 5_000).unref?.();
}
