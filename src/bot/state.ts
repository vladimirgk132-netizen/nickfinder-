// Глобальное состояние процесса (имя бота).

const g = globalThis as typeof globalThis & { __nfBotUsername?: string };

export const setBotUsername = (u: string) => {
  g.__nfBotUsername = u;
};
export const getBotUsername = (): string | undefined => g.__nfBotUsername;
