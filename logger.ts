// Простое логирование. Токены и ключи API никогда не попадают в логи.

function redact(s: string): string {
  return s.replace(/\d{6,}:[A-Za-z0-9_-]{30,}/g, "[REDACTED_TOKEN]");
}

function fmt(args: unknown[]): string {
  return redact(
    args
      .map((a) => {
        if (a instanceof Error) return `${a.name}: ${a.message}`;
        if (typeof a === "string") return a;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(" "),
  );
}

const ts = () => new Date().toISOString();

export const log = {
  info: (...a: unknown[]) => console.log(`[${ts()}] [nickfinder] INFO ${fmt(a)}`),
  warn: (...a: unknown[]) => console.warn(`[${ts()}] [nickfinder] WARN ${fmt(a)}`),
  error: (...a: unknown[]) => console.error(`[${ts()}] [nickfinder] ERROR ${fmt(a)}`),
};
