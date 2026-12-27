import { query } from "../db";

/**
 * Schéma analytics interne (first-party) stocké dans Neon.
 * Les tables sont créées à la demande (CREATE IF NOT EXISTS) puis mises en cache
 * par processus pour éviter toute migration manuelle.
 */

const globalForAnalytics = globalThis as unknown as {
  __afrileadAnalyticsSchema?: Promise<void>;
  __afrileadAnalyticsCleanup?: string;
};

const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS analytics_visitors (
    id text PRIMARY KEY,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    first_path text NOT NULL DEFAULT '',
    first_referrer text NOT NULL DEFAULT '',
    first_source text NOT NULL DEFAULT '',
    first_medium text NOT NULL DEFAULT '',
    first_campaign text NOT NULL DEFAULT '',
    country text,
    device text,
    browser text,
    os text,
    timezone text,
    language text,
    user_id text,
    is_internal boolean NOT NULL DEFAULT false
  )`,
  `CREATE TABLE IF NOT EXISTS analytics_sessions (
    id text PRIMARY KEY,
    visitor_id text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    entry_path text NOT NULL DEFAULT '',
    exit_path text NOT NULL DEFAULT '',
    pageviews integer NOT NULL DEFAULT 0,
    referrer text NOT NULL DEFAULT '',
    source text NOT NULL DEFAULT '',
    medium text NOT NULL DEFAULT '',
    campaign text NOT NULL DEFAULT '',
    country text,
    device text,
    browser text,
    os text,
    timezone text,
    duration_seconds integer NOT NULL DEFAULT 0,
    user_id text
  )`,
  `CREATE TABLE IF NOT EXISTS analytics_events (
    id bigserial PRIMARY KEY,
    visitor_id text,
    session_id text,
    user_id text,
    name text NOT NULL,
    path text NOT NULL DEFAULT '',
    properties jsonb NOT NULL DEFAULT '{}'::jsonb,
    source text NOT NULL DEFAULT 'client',
    occurred_at timestamptz NOT NULL DEFAULT now(),
    dedupe_key text
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS analytics_events_dedupe_idx
     ON analytics_events (dedupe_key) WHERE dedupe_key IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS analytics_events_occurred_idx ON analytics_events (occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_events_visitor_idx ON analytics_events (visitor_id, occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_events_user_idx ON analytics_events (user_id, occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_events_name_idx ON analytics_events (name, occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_sessions_started_idx ON analytics_sessions (started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_sessions_visitor_idx ON analytics_sessions (visitor_id, started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_visitors_last_seen_idx ON analytics_visitors (last_seen_at DESC)`,
  `CREATE INDEX IF NOT EXISTS analytics_visitors_user_idx ON analytics_visitors (user_id)`,
];

export async function ensureAnalyticsSchema(): Promise<void> {
  if (!globalForAnalytics.__afrileadAnalyticsSchema) {
    globalForAnalytics.__afrileadAnalyticsSchema = (async () => {
      for (const statement of STATEMENTS) {
        await query(statement);
      }
    })().catch((error) => {
      globalForAnalytics.__afrileadAnalyticsSchema = undefined;
      throw error;
    });
  }
  await globalForAnalytics.__afrileadAnalyticsSchema;
}

/** Purge les données de plus de 13 mois (au plus une fois par jour et par processus). */
export async function maybeCleanupAnalytics(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  if (globalForAnalytics.__afrileadAnalyticsCleanup === today) return;
  globalForAnalytics.__afrileadAnalyticsCleanup = today;
  try {
    await query(`DELETE FROM analytics_events WHERE occurred_at < now() - interval '13 months'`);
    await query(
      `DELETE FROM analytics_sessions WHERE started_at < now() - interval '13 months'
         AND NOT EXISTS (SELECT 1 FROM analytics_events e WHERE e.session_id = analytics_sessions.id)`,
    );
    await query(
      `DELETE FROM analytics_visitors WHERE last_seen_at < now() - interval '13 months'
         AND NOT EXISTS (SELECT 1 FROM analytics_events e WHERE e.visitor_id = analytics_visitors.id)
         AND NOT EXISTS (SELECT 1 FROM analytics_sessions s WHERE s.visitor_id = analytics_visitors.id)`,
    );
  } catch (error) {
    console.warn("[analytics] purge ignorée", error instanceof Error ? error.message : error);
    globalForAnalytics.__afrileadAnalyticsCleanup = undefined;
  }
}
