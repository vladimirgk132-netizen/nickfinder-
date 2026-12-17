import { ensureTables } from "@/db/init";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await ensureTables();
    const { startBot } = await import("./bot/start");
    startBot();
  }
}
