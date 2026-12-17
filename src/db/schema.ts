import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const tgId = (name: string) => bigint(name, { mode: "number" });

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  telegramId: tgId("telegram_id").notNull().unique(),
  username: text("username"),
  firstName: text("first_name"),
  state: text("state").notNull().default("idle"),
  stateData: jsonb("state_data").$type<Record<string, unknown>>().notNull().default({}),
  searchesCount: integer("searches_count").notNull().default(0),
  generatedCount: integer("generated_count").notNull().default(0),
  bonusSearches: integer("bonus_searches").notNull().default(0),
  referredBy: tgId("referred_by"),
  premiumUntil: timestamp("premium_until"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
});

export const searches = pgTable(
  "searches",
  {
    id: serial("id").primaryKey(),
    userId: tgId("user_id").notNull(),
    method: text("method").notNull(), // name | word | random
    seed: text("seed").notNull().default(""),
    category: text("category").notNull(),
    price: integer("price").notNull(),
    // pending_payment | paid | generating | done | failed | refunded
    status: text("status").notNull().default("pending_payment"),
    paidWith: text("paid_with"), // stars | bonus
    candidatesCount: integer("candidates_count").notNull().default(0),
    resultsCount: integer("results_count").notNull().default(0),
    aiUsed: integer("ai_used").notNull().default(0),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("searches_user_idx").on(t.userId)],
);

export const searchResults = pgTable(
  "search_results",
  {
    id: serial("id").primaryKey(),
    searchId: integer("search_id").notNull(),
    username: text("username").notNull(),
    score: integer("score").notNull(),
    status: text("status").notNull().default("unknown"), // free | taken | unknown
    note: text("note"),
    checkedAt: timestamp("checked_at").notNull().defaultNow(),
  },
  (t) => [index("results_search_idx").on(t.searchId)],
);

export const favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    userId: tgId("user_id").notNull(),
    username: text("username").notNull(),
    score: integer("score"),
    lastStatus: text("last_status"),
    lastCheckedAt: timestamp("last_checked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("favorites_user_username_uq").on(t.userId, t.username)],
);

export const watchlist = pgTable(
  "watchlist",
  {
    id: serial("id").primaryKey(),
    userId: tgId("user_id").notNull(),
    username: text("username").notNull(),
    lastStatus: text("last_status"),
    lastCheckedAt: timestamp("last_checked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("watchlist_user_username_uq").on(t.userId, t.username)],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    payload: text("payload").notNull().unique(),
    userId: tgId("user_id").notNull(),
    searchId: integer("search_id").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull().default("XTR"),
    // invoiced | pre_checkout_ok | paid | refunded | refund_failed | failed
    status: text("status").notNull().default("invoiced"),
    telegramChargeId: text("telegram_charge_id").unique(),
    providerChargeId: text("provider_charge_id"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    paidAt: timestamp("paid_at"),
    refundedAt: timestamp("refunded_at"),
  },
  (t) => [index("payments_user_idx").on(t.userId)],
);

export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  inviterId: tgId("inviter_id").notNull(),
  inviteeId: tgId("invitee_id").notNull().unique(),
  status: text("status").notNull().default("pending"), // pending | rewarded
  createdAt: timestamp("created_at").notNull().defaultNow(),
  rewardedAt: timestamp("rewarded_at"),
});
