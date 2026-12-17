// Запуск бота: long polling (не требует публичного домена и вебхука).

import { handleUpdate } from "./handlers";
import { log } from "./logger";
import { startWorkers } from "./notifications";
import { setBotUsername } from "./state";
import { hasToken, tg, type Update } from "./tg";

const g = globalThis as typeof globalThis & { __nfBotStarted?: boolean };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function startBot(): void {
  if (g.__nfBotStarted) return;
  g.__nfBotStarted = true;
  if (!hasToken()) {
    log.warn("TELEGRAM_BOT_TOKEN is not set — bot is disabled");
    return;
  }
  void loop();
}

async function loop() {
  let ready = false;
  while (!ready) {
    try {
      const me = await tg<{ username?: string }>("getMe");
      if (me.username) setBotUsername(me.username);
      await tg("deleteWebhook", { drop_pending_updates: false });
      await tg("setMyCommands", {
        commands: [
          { command: "start", description: "Главное меню" },
          { command: "menu", description: "Открыть меню" },
          { command: "help", description: "Как это работает" },
          { command: "paysupport", description: "Поддержка по платежам" },
        ],
      });
      log.info(`bot started as @${me.username}`);
      ready = true;
    } catch (e) {
      log.error("bot init failed, retrying in 10s", e);
      await sleep(10_000);
    }
  }
  startWorkers();

  let offset = 0;
  let backoff = 1000;
  for (;;) {
    try {
      const updates = await tg<Update[]>(
        "getUpdates",
        { offset, timeout: 30, allowed_updates: ["message", "callback_query", "pre_checkout_query"] },
        45_000,
      );
      backoff = 1000;
      for (const u of updates) {
        offset = u.update_id + 1;
        void handleUpdate(u);
      }
    } catch (e) {
      log.error("getUpdates failed", e);
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}
