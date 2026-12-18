// Запуск бота: long polling (не требует публичного домена и вебхука).

import { handleUpdate } from "./handlers";
import { log } from "./logger";
import { startWorkers } from "./notifications";
import { setBotUsername } from "./state";
import { hasToken, tg, type Update } from "./tg";

const g = globalThis as typeof globalThis & { __nfBotStarted?: boolean };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MAX_CONSECUTIVE_ERRORS = 8;
const DEPLOY_COOLDOWN_MS = 15 * 60_000;
let lastDeployTriggerAt = 0;

export function startBot(): void {
  if (g.__nfBotStarted) return;
  g.__nfBotStarted = true;
  if (!hasToken()) {
    log.warn("TELEGRAM_BOT_TOKEN is not set — bot is disabled");
    return;
  }
  void loop();
}

async function triggerRenderDeploy(reason: string): Promise<void> {
  const hookUrl = process.env.RENDER_DEPLOY_HOOK_URL?.trim();
  if (!hookUrl) {
    log.warn("RENDER_DEPLOY_HOOK_URL is not set, skipping deploy trigger");
    return;
  }
  const now = Date.now();
  if (now - lastDeployTriggerAt < DEPLOY_COOLDOWN_MS) {
    log.warn("deploy hook cooldown active, skipping trigger");
    return;
  }
  lastDeployTriggerAt = now;
  try {
    log.warn(`triggering Render deploy hook (${reason})`);
    const res = await fetch(hookUrl, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
    });
    log.info(`Render deploy hook responded with status ${res.status}`);
  } catch (e) {
    log.error("failed to trigger Render deploy hook", e);
  }
}

async function initBot(): Promise<void> {
  for (;;) {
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
      return;
    } catch (e) {
      log.error("bot init failed, retrying in 10s", e);
      await sleep(10_000);
    }
  }
}

async function pollUpdates(): Promise<void> {
  let offset = 0;
  let backoff = 1000;
  let consecutiveErrors = 0;

  for (;;) {
    try {
      const updates = await tg<Update[]>(
        "getUpdates",
        { offset, timeout: 30, allowed_updates: ["message", "callback_query", "pre_checkout_query"] },
        45_000,
      );
      backoff = 1000;
      consecutiveErrors = 0;
      for (const u of updates) {
        offset = u.update_id + 1;
        void handleUpdate(u);
      }
    } catch (e) {
      consecutiveErrors += 1;
      log.error(`getUpdates failed (${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS})`, e);
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        await triggerRenderDeploy("consecutive getUpdates failures");
        return;
      }
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}

async function loop() {
  await initBot();
  startWorkers();

  for (;;) {
    await pollUpdates();
    await sleep(2000);
  }
}
