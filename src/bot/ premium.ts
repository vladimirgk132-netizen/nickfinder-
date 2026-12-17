// Модуль Premium (NickFinder PRO). В MVP — только статус и лимиты; покупка появится позже.
// Premium никогда не отменяет честную проверку доступности.

import { SETTINGS } from "./config";

export function isPremium(user: { premiumUntil: Date | null }): boolean {
  return Boolean(user.premiumUntil && user.premiumUntil.getTime() > Date.now());
}

export const favoritesLimit = (u: { premiumUntil: Date | null }) =>
  isPremium(u) ? SETTINGS.favoritesLimitPremium : SETTINGS.favoritesLimitFree;

export const watchLimit = (u: { premiumUntil: Date | null }) =>
  isPremium(u) ? SETTINGS.watchLimitPremium : SETTINGS.watchLimitFree;
