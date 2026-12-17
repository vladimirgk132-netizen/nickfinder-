// Модуль проверки доступности юзернеймов.
// Статусы: free | taken | unknown. «Не удалось проверить» никогда не показывается как свободный.
//
// Источники (по убыванию надёжности):
//  1. MTProto account.checkUsername (если заданы TG_API_ID / TG_API_HASH / TG_SESSION)
//  2. Fragment — определяет коллекционные юзернеймы (продаются/проданы/аукцион)
//  3. t.me/<name> — публичная страница существующего пользователя/канала/бота
//  4. Bot API getChat — публичные каналы и группы

import { isValidUsername } from "./generator";
import { log } from "./logger";
import { tg } from "./tg";

export type AvailStatus = "free" | "taken" | "unknown";
export interface AvailResult {
  status: AvailStatus;
  note: string | null;
  method: "mtproto" | "public";
}

/* ---------- MTProto ---------- */

/* eslint-disable @typescript-eslint/no-explicit-any */
let clientPromise: Promise<any> | null = null;

export function mtprotoEnabled(): boolean {
  return Boolean(process.env.TG_API_ID && process.env.TG_API_HASH && process.env.TG_SESSION);
}

async function getClient(): Promise<any> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const { TelegramClient } = await import("telegram");
      const { StringSession } = await import("telegram/sessions/index.js");
      const client = new TelegramClient(
        new StringSession(process.env.TG_SESSION),
        Number(process.env.TG_API_ID),
        String(process.env.TG_API_HASH),
        { connectionRetries: 3 },
      );
      await client.connect();
      return client;
    })().catch((e) => {
      clientPromise = null;
      throw e;
    });
  }
  return clientPromise;
}

async function checkMtproto(name: string): Promise<"free" | "taken" | "unknown"> {
  try {
    const client = await getClient();
    const { Api } = await import("telegram");
    const ok = await client.invoke(new Api.account.CheckUsername({ username: name }));
    return ok ? "free" : "taken";
  } catch (e) {
    const m = String((e as { errorMessage?: string }).errorMessage ?? (e as Error).message);
    if (/USERNAME_OCCUPIED|USERNAME_PURCHASE_AVAILABLE|USERNAME_INVALID/.test(m)) return "taken";
    log.warn("MTProto checkUsername failed:", m);
    return "unknown";
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ---------- Публичные источники ---------- */

const UA = "Mozilla/5.0 (compatible; NickFinderBot/1.0)";

async function checkFragment(name: string): Promise<{ collectible: boolean; note?: string } | null> {
  try {
    const res = await fetch(`https://fragment.com/username/${name}`, {
      redirect: "manual",
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status >= 300 && res.status < 400) return { collectible: false };
    if (res.status === 200) {
      const html = await res.text();
      const m = html.match(/tm-section-header-status[^>]*>([^<]+)</);
      const st = (m?.[1] ?? "").trim();
      return { collectible: true, note: `Коллекционный юзернейм (Fragment${st ? `: ${st}` : ""})` };
    }
    return null;
  } catch {
    return null;
  }
}

async function checkTme(name: string): Promise<"exists" | "missing" | null> {
  try {
    const res = await fetch(`https://t.me/${name}`, {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    if (!html.includes("tgme_page")) return null;
    return html.includes("tgme_page_title") ? "exists" : "missing";
  } catch {
    return null;
  }
}

async function checkBotApi(name: string): Promise<"exists" | "missing" | null> {
  try {
    await tg("getChat", { chat_id: `@${name}` }, 10_000);
    return "exists";
  } catch (e) {
    const m = String((e as Error).message);
    if (/chat not found/i.test(m)) return "missing";
    return null;
  }
}

export async function checkUsername(nameRaw: string): Promise<AvailResult> {
  const name = nameRaw.toLowerCase().replace(/^@/, "");
  if (!isValidUsername(name)) {
    return { status: "taken", note: "Недопустимый формат юзернейма", method: "public" };
  }

  const useMt = mtprotoEnabled();
  const method = useMt ? "mtproto" : "public";

  if (useMt) {
    const mt = await checkMtproto(name);
    if (mt === "taken") return { status: "taken", note: null, method };
    if (mt === "free") {
      const fr = await checkFragment(name);
      if (fr?.collectible) return { status: "taken", note: fr.note ?? null, method };
      if (fr === null) return { status: "free", note: null, method }; // MTProto — основной источник
      return { status: "free", note: null, method };
    }
    // MTProto недоступен для этого запроса — пробуем публичные источники
  }

  const tme = await checkTme(name);
  if (tme === "exists") return { status: "taken", note: null, method };

  const fr = await checkFragment(name);
  if (fr?.collectible) return { status: "taken", note: fr.note ?? null, method };

  const bot = await checkBotApi(name);
  if (bot === "exists") return { status: "taken", note: null, method };

  // «Свободен» только если ВСЕ публичные источники ответили и ни один не нашёл имя
  if (tme === "missing" && fr !== null && bot === "missing") {
    return { status: "free", note: null, method };
  }
  return { status: "unknown", note: "Не удалось получить ответ от источников проверки", method };
}

/** Проверка списка с ограничением параллелизма. */
export async function checkMany(names: string[], concurrency = 5): Promise<Map<string, AvailResult>> {
  const out = new Map<string, AvailResult>();
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, names.length) }, async () => {
    while (i < names.length) {
      const name = names[i++];
      try {
        out.set(name, await checkUsername(name));
      } catch (e) {
        log.warn("checkUsername crashed", name, e);
        out.set(name, { status: "unknown", note: "Ошибка проверки", method: "public" });
      }
    }
  });
  await Promise.all(workers);
  return out;
}
