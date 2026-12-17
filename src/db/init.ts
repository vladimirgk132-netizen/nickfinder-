import { sql } from "drizzle-orm";
import { db } from "./index";

let initialized: Promise<void> | null = null;

export function ensureTables(): Promise<void> {
  if (initialized) return initialized;

  initialized = (async () => {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" serial PRIMARY KEY NOT NULL,
        "telegram_id" bigint NOT NULL UNIQUE,
        "username" text,
        "first_name" text,
        "state" text DEFAULT 'idle' NOT NULL,
        "state_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
        "searches_count" integer DEFAULT 0 NOT NULL,
        "generated_count" integer DEFAULT 0 NOT NULL,
        "bonus_searches" integer DEFAULT 0 NOT NULL,
        "referred_by" bigint,
        "premium_until" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "last_seen_at" timestamp DEFAULT now() NOT NULL
      );

      CREATE TABLE IF NOT EXISTS "searches" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" bigint NOT NULL,
        "method" text NOT NULL,
        "seed" text DEFAULT '' NOT NULL,
        "category" text NOT NULL,
        "price" integer NOT NULL,
        "status" text DEFAULT 'pending_payment' NOT NULL,
        "paid_with" text,
        "candidates_count" integer DEFAULT 0 NOT NULL,
        "results_count" integer DEFAULT 0 NOT NULL,
        "ai_used" integer DEFAULT 0 NOT NULL,
        "error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS "searches_user_idx" ON "searches" ("user_id");

      CREATE TABLE IF NOT EXISTS "search_results" (
        "id" serial PRIMARY KEY NOT NULL,
        "search_id" integer NOT NULL,
        "username" text NOT NULL,
        "score" integer NOT NULL,
        "status" text DEFAULT 'unknown' NOT NULL,
        "note" text,
        "checked_at" timestamp DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS "results_search_idx" ON "search_results" ("search_id");

      CREATE TABLE IF NOT EXISTS "favorites" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" bigint NOT NULL,
        "username" text NOT NULL,
        "score" integer,
        "last_status" text,
        "last_checked_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "favorites_user_username_uq" ON "favorites" ("user_id", "username");

      CREATE TABLE IF NOT EXISTS "watchlist" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" bigint NOT NULL,
        "username" text NOT NULL,
        "last_status" text,
        "last_checked_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "watchlist_user_username_uq" ON "watchlist" ("user_id", "username");

      CREATE TABLE IF NOT EXISTS "payments" (
        "id" serial PRIMARY KEY NOT NULL,
        "payload" text NOT NULL UNIQUE,
        "user_id" bigint NOT NULL,
        "search_id" integer NOT NULL,
        "amount" integer NOT NULL,
        "currency" text DEFAULT 'XTR' NOT NULL,
        "status" text DEFAULT 'invoiced' NOT NULL,
        "telegram_charge_id" text UNIQUE,
        "provider_charge_id" text,
        "error" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "paid_at" timestamp,
        "refunded_at" timestamp
      );
      CREATE INDEX IF NOT EXISTS "payments_user_idx" ON "payments" ("user_id");

      CREATE TABLE IF NOT EXISTS "referrals" (
        "id" serial PRIMARY KEY NOT NULL,
        "inviter_id" bigint NOT NULL,
        "invitee_id" bigint NOT NULL UNIQUE,
        "status" text DEFAULT 'pending' NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "rewarded_at" timestamp
      );
    `);
  })().catch((err) => {
    initialized = null;
    throw err;
  });

  return initialized;
}
