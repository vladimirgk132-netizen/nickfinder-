import { sql } from "drizzle-orm";
import { db } from "@/db";
import { searches, users } from "@/db/schema";
import { getBotUsername } from "@/bot/state";

export const dynamic = "force-dynamic";

const features = [
  ["🧠", "AI-подбор", "Сотни вариантов под выбранную категорию, оценка 0–100 по звучанию, читаемости, уникальности и стилю."],
  ["🟢", "Честная проверка", "Статусы «Свободен / Занят / Не удалось проверить» — непроверенное никогда не выдаётся за свободное."],
  ["⭐", "Оплата в Stars", "Генерация стартует только после подтверждения платежа от Telegram. При сбое — автоматический возврат."],
  ["👁", "Охота за никами", "Следи за занятым юзернеймом и получай уведомление, когда его статус изменится."],
];

export default async function HomePage() {
  const [u] = await db.select({ n: sql<number>`count(*)::int` }).from(users);
  const [s] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(searches)
    .where(sql`${searches.status} = 'done'`);
  const bot = getBotUsername() ?? "NuvexaNickFinder_bot";

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <p className="text-sm uppercase tracking-[0.12em] text-sky-600">Telegram-бот</p>
      <h1 className="mt-3 text-5xl font-bold tracking-tight text-slate-950 sm:text-6xl">NickFinder</h1>
      <p className="mt-5 max-w-2xl text-lg text-slate-600">
        Интеллектуальный поиск красивых, оригинальных и свободных Telegram-юзернеймов. Выбери категорию — получи
        подборку, оценённую AI и проверенную на доступность.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-4">
        <a
          href={`https://t.me/${bot}`}
          className="rounded-full bg-sky-600 px-7 py-3 font-medium text-white shadow-lg shadow-sky-600/30 transition hover:bg-sky-700"
        >
          Открыть @{bot}
        </a>
        <span className="text-sm text-slate-500">
          {u.n} пользователей · {s.n} завершённых поисков
        </span>
      </div>
      <div className="mt-14 grid gap-4 sm:grid-cols-2">
        {features.map(([icon, title, text]) => (
          <div key={title} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
            <div className="text-2xl">{icon}</div>
            <h2 className="mt-3 text-lg font-semibold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-600">{text}</p>
          </div>
        ))}
      </div>
      <p className="mt-10 text-xs text-slate-400">
        Оценка AI субъективна. Свободный юзернейм может стать занятым в любой момент — бот не резервирует имена.
      </p>
    </main>
  );
}
