// Генерация TG_SESSION для MTProto-проверки доступности (account.checkUsername).
// Использование: TG_API_ID=... TG_API_HASH=... node scripts/gen-session.mjs
// api_id/api_hash берутся на https://my.telegram.org. Используй ОТДЕЛЬНЫЙ аккаунт, не основной.
import readline from "node:readline/promises";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const client = new TelegramClient(
  new StringSession(""),
  Number(process.env.TG_API_ID),
  String(process.env.TG_API_HASH),
  { connectionRetries: 3 },
);
await client.start({
  phoneNumber: () => rl.question("Телефон (+...): "),
  phoneCode: () => rl.question("Код из Telegram: "),
  password: () => rl.question("Пароль 2FA (если есть): "),
  onError: (e) => console.error(e),
});
console.log("\nДобавь в .env:\nTG_SESSION=" + client.session.save());
await client.disconnect();
rl.close();
process.exit(0);
