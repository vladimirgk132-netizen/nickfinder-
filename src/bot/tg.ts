// Тонкая обёртка над Telegram Bot API (fetch). Токен читается только из env.

import { log } from "./logger";

export interface TgUser {
  id: number;
  username?: string;
  first_name?: string;
  is_bot?: boolean;
}
export interface SuccessfulPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id: string;
}
export interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
  successful_payment?: SuccessfulPayment;
}
export interface TgCallback {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}
export interface TgPreCheckout {
  id: string;
  from: TgUser;
  currency: string;
  total_amount: number;
  invoice_payload: string;
}
export interface Update {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallback;
  pre_checkout_query?: TgPreCheckout;
}

export interface Btn {
  text: string;
  callback_data?: string;
  url?: string;
  copy_text?: { text: string };
  pay?: boolean;
}
export type Kb = Btn[][];

export class TgError extends Error {
  constructor(
    public code: number,
    public description: string,
    public method: string,
  ) {
    super(`${method}: ${code} ${description}`);
  }
}

export function hasToken(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

export async function tg<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 20_000,
  attempt = 0,
): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      return tg<T>(method, params, timeoutMs, attempt + 1);
    }
    throw new Error(`${method}: network error (${(e as Error).message})`);
  }
  const data = (await res.json().catch(() => null)) as {
    ok: boolean;
    result?: T;
    error_code?: number;
    description?: string;
    parameters?: { retry_after?: number };
  } | null;
  if (data?.ok) return data.result as T;
  if (data?.error_code === 429 && attempt < 2) {
    const wait = (data.parameters?.retry_after ?? 1) * 1000;
    await new Promise((r) => setTimeout(r, Math.min(wait, 10_000)));
    return tg<T>(method, params, timeoutMs, attempt + 1);
  }
  throw new TgError(data?.error_code ?? res.status, data?.description ?? "unknown error", method);
}

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function sendMessage(chatId: number, text: string, kb?: Kb): Promise<TgMessage | null> {
  try {
    return await tg<TgMessage>("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}),
    });
  } catch (e) {
    log.warn("sendMessage failed", e);
    return null;
  }
}

export async function editMessage(
  chatId: number,
  messageId: number,
  text: string,
  kb?: Kb,
): Promise<boolean> {
  try {
    await tg("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: kb ?? [] },
    });
    return true;
  } catch (e) {
    if (e instanceof TgError && e.description.includes("message is not modified")) return true;
    log.warn("editMessage failed", e);
    return false;
  }
}

/** Показать экран
/** Показать экран: редактируем сообщение, если не получилось — отправляем новое. */
export async function show(chatId: number, messageId: number | undefined, text: string, kb?: Kb) {
  if (messageId && (await editMessage(chatId, messageId, text, kb))) return messageId;
  const m = await sendMessage(chatId, text, kb);
  return m?.message_id;
}

export async function answerCb(id: string, text?: string, alert = false) {
  try {
    await tg("answerCallbackQuery", { callback_query_id: id, ...(text ? { text, show_alert: alert } : {}) });
  } catch (e) {
    log.warn("answerCallbackQuery failed", e);
  }
}
