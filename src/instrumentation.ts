import { ensureTables } from "@/db/init";export async function register(await ensureTables();) {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBot } = await import("./bot/start");
    startBot();
  }
}
