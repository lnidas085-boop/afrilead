import { query } from "../db";
import { ANALYTICS_ADMIN_EMAIL } from "./server";
import { ensureAnalyticsSchema, maybeCleanupAnalytics } from "./schema";

export type AnalyticsRangeKey = "24h" | "7d" | "30d" | "90d";

export function parseAnalyticsRange(value: unknown): {
  key: AnalyticsRangeKey;
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  label: string;
} {
  const key: AnalyticsRangeKey =
    value === "24h" || value === "30d" || value === "90d" || value === "7d" ? value : "7d";
  const durations: Record<AnalyticsRangeKey, number> = {
    "24h": 24 * 60 * 60_000,
    "7d": 7 * 24 * 60 * 60_000,
    "30d": 30 * 24 * 60 * 60_000,
    "90d": 90 * 24 * 60 * 60_000,
  };
  const labels: Record<AnalyticsRangeKey, string> = {
    "24h": "24 dernières heures",
    "7d": "7 derniers jours",
    "30d": "30 derniers jours",
    "90d": "90 derniers jours",
  };
  // Marge d'une minute : les événements écrits pendant la requête restent inclus.
  const end = new Date(Date.now() + 60_000);
  const start = new Date(end.getTime() - durations[key]);
  const prevEnd = start;
  const prevStart = new Date(start.getTime() - durations[key]);
  return { key, start, end, prevStart, prevEnd, label: labels[key] };
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return null;
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value) || 0;
  return 0;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asProperties(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

type KpiRow = {
  visitors: unknown;
  sessions: unknown;
  pageviews: unknown;
  bounce_sessions: unknown;
  avg_duration: unknown;
  signups: unknown;
  payments: unknown;
};

async function loadKpis(start: Date, end: Date): Promise<{
  visitors: number;
  sessions: number;
  pageviews: number;
  bounceSessions: number;
  bounceRate: number;
  avgDuration: number;
  signups: number;
  payments: number;
}> {
  const rows = await query<KpiRow>(
    `WITH s AS (
       SELECT s.* FROM analytics_sessions s
       JOIN analytics_visitors v ON v.id = s.visitor_id
       WHERE s.started_at >= $1 AND s.started_at < $2 AND NOT v.is_internal
     )
     SELECT
       (SELECT count(DISTINCT visitor_id)::int FROM s) AS visitors,
       (SELECT count(*)::int FROM s) AS sessions,
       (SELECT count(*)::int FROM analytics_events e
         WHERE e.name = 'page_view' AND e.occurred_at >= $1 AND e.occurred_at < $2
           AND (e.visitor_id IS NULL OR NOT EXISTS (
             SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
           ))) AS pageviews,
       (SELECT count(*)::int FROM s WHERE pageviews <= 1) AS bounce_sessions,
       (SELECT COALESCE(AVG(duration_seconds), 0)::int FROM s) AS avg_duration,
       (SELECT count(*)::int FROM app_users
         WHERE created_at >= $1 AND created_at < $2
           AND lower(COALESCE(email, '')) <> $3
            AND id <> '__system__'
            AND lower(COALESCE(email, '')) NOT LIKE '%@example.com'
            AND lower(COALESCE(email, '')) NOT LIKE 'test-%') AS signups,
       (SELECT count(*)::int FROM analytics_events e
         WHERE e.name = 'payment_succeeded' AND e.occurred_at >= $1 AND e.occurred_at < $2
           AND lower(COALESCE((SELECT email FROM app_users u WHERE u.id = e.user_id), '')) <> $3
           AND (e.visitor_id IS NULL OR NOT EXISTS (
             SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
           ))) AS payments`,
    [start.toISOString(), end.toISOString(), ANALYTICS_ADMIN_EMAIL],
  );
  const row = rows[0];
  const visitors = asNumber(row?.visitors);
  const sessions = asNumber(row?.sessions);
  const bounceSessions = asNumber(row?.bounce_sessions);
  return {
    visitors,
    sessions,
    pageviews: asNumber(row?.pageviews),
    bounceSessions,
    bounceRate: sessions > 0 ? Math.round((bounceSessions / sessions) * 1000) / 10 : 0,
    avgDuration: asNumber(row?.avg_duration),
    signups: asNumber(row?.signups),
    payments: asNumber(row?.payments),
  };
}

export type FunnelStep = {
  key: string;
  label: string;
  count: number;
  rateFromPrev: number | null;
  rateFromStart: number | null;
};

type FunnelRow = {
  visitors: unknown;
  signups: unknown;
  onboarding: unknown;
  activated: unknown;
  wa_connected: unknown;
  wa_campaign: unknown;
  wa_initial: unknown;
  wa_reply: unknown;
  checkout: unknown;
  paid: unknown;
};

async function loadFunnel(start: Date, end: Date): Promise<FunnelStep[]> {
  const rows = await query<FunnelRow>(
    `WITH ev AS (
       SELECT e.name, e.user_id, e.visitor_id FROM analytics_events e
       WHERE e.occurred_at >= $1 AND e.occurred_at < $2
         AND e.user_id IS NOT NULL
         AND lower(COALESCE((SELECT email FROM app_users u WHERE u.id = e.user_id), '')) <> $3
         AND (e.visitor_id IS NULL OR NOT EXISTS (
           SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
         ))
     )
     SELECT
       (SELECT count(DISTINCT s.visitor_id)::int FROM analytics_sessions s
         JOIN analytics_visitors v ON v.id = s.visitor_id
         WHERE s.started_at >= $1 AND s.started_at < $2 AND NOT v.is_internal) AS visitors,
       (SELECT count(*)::int FROM app_users
         WHERE created_at >= $1 AND created_at < $2
           AND lower(COALESCE(email, '')) <> $3
           AND id <> '__system__'
           AND lower(COALESCE(email, '')) NOT LIKE '%@example.com'
           AND lower(COALESCE(email, '')) NOT LIKE 'test-%') AS signups,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'onboarding_completed') AS onboarding,
       (SELECT count(DISTINCT user_id)::int FROM ev
         WHERE name IN ('prospect_created', 'prospects_imported', 'research_started', 'draft_generated', 'enrichment_completed')) AS activated,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'whatsapp_session_connected') AS wa_connected,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'whatsapp_campaign_launched') AS wa_campaign,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'whatsapp_initial_sent') AS wa_initial,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'whatsapp_reply_received') AS wa_reply,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'checkout_started') AS checkout,
       (SELECT count(DISTINCT user_id)::int FROM ev WHERE name = 'payment_succeeded') AS paid`,
    [start.toISOString(), end.toISOString(), ANALYTICS_ADMIN_EMAIL],
  );
  const row = rows[0];
  const raw: { key: string; label: string; count: number }[] = [
    { key: "visitors", label: "Visiteurs uniques", count: asNumber(row?.visitors) },
    { key: "signups", label: "Compte créé", count: asNumber(row?.signups) },
    { key: "onboarding", label: "Onboarding terminé", count: asNumber(row?.onboarding) },
    { key: "activated", label: "Première action (prospect, recherche, IA)", count: asNumber(row?.activated) },
    { key: "wa_connected", label: "WhatsApp connecté", count: asNumber(row?.wa_connected) },
    { key: "wa_campaign", label: "Campagne WhatsApp lancée", count: asNumber(row?.wa_campaign) },
    { key: "wa_initial", label: "Message initial envoyé", count: asNumber(row?.wa_initial) },
    { key: "wa_reply", label: "Réponse prospect reçue", count: asNumber(row?.wa_reply) },
    { key: "checkout", label: "Paiement initié", count: asNumber(row?.checkout) },
    { key: "paid", label: "Paiement réussi", count: asNumber(row?.paid) },
  ];
  const startCount = raw[0]?.count ?? 0;
  return raw.map((step, index) => {
    const prev = index === 0 ? null : raw[index - 1].count;
    return {
      ...step,
      rateFromPrev: prev === null || prev === 0 ? null : Math.round((step.count / prev) * 1000) / 10,
      rateFromStart:
        index === 0 || startCount === 0 ? null : Math.round((step.count / startCount) * 1000) / 10,
    };
  });
}

export type SourceRow = {
  source: string;
  medium: string;
  campaign: string;
  visitors: number;
  signups: number;
  activated: number;
  paid: number;
};

async function loadSources(start: Date, end: Date): Promise<SourceRow[]> {
  const rows = await query<Record<string, unknown>>(
    `WITH base AS (
       SELECT v.id, v.first_source, v.first_medium, v.first_campaign, v.user_id
       FROM analytics_visitors v
       WHERE v.first_seen_at >= $1 AND v.first_seen_at < $2 AND NOT v.is_internal
     )
     SELECT
       COALESCE(NULLIF(first_source, ''), 'direct') AS source,
       COALESCE(first_medium, '') AS medium,
       COALESCE(first_campaign, '') AS campaign,
       count(*)::int AS visitors,
       count(*) FILTER (WHERE user_id IS NOT NULL)::int AS signups,
       count(*) FILTER (WHERE user_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM analytics_events e WHERE e.user_id = base.user_id AND e.name = 'onboarding_completed'
       ))::int AS activated,
       count(*) FILTER (WHERE user_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM analytics_events e WHERE e.user_id = base.user_id AND e.name = 'payment_succeeded'
       ))::int AS paid
     FROM base
     GROUP BY 1, 2, 3
     ORDER BY visitors DESC
     LIMIT 25`,
    [start.toISOString(), end.toISOString()],
  );
  return rows.map((row) => ({
    source: asString(row.source) || "direct",
    medium: asString(row.medium),
    campaign: asString(row.campaign),
    visitors: asNumber(row.visitors),
    signups: asNumber(row.signups),
    activated: asNumber(row.activated),
    paid: asNumber(row.paid),
  }));
}

async function loadTopPages(start: Date, end: Date): Promise<{ path: string; views: number; visitors: number }[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT e.path,
            count(*)::int AS views,
            count(DISTINCT e.visitor_id)::int AS visitors
       FROM analytics_events e
      WHERE e.name = 'page_view' AND e.occurred_at >= $1 AND e.occurred_at < $2
        AND (e.visitor_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
        ))
      GROUP BY e.path
      ORDER BY views DESC
      LIMIT 15`,
    [start.toISOString(), end.toISOString()],
  );
  return rows.map((row) => ({
    path: asString(row.path) || "/",
    views: asNumber(row.views),
    visitors: asNumber(row.visitors),
  }));
}

export type WhatsAppStats = {
  connected: number;
  connectedUsers: number;
  campaigns: number;
  initialSent: number;
  followupsSent: number;
  repliesSent: number;
  repliesReceived: number;
  conversationsReplied: number;
  hotLeads: number;
  appointments: number;
  optouts: number;
  needsHuman: number;
  activeAgentUsers: number;
};

async function loadWhatsAppStats(start: Date, end: Date): Promise<WhatsAppStats> {
  const rows = await query<Record<string, unknown>>(
    `WITH ev AS (
       SELECT e.name, e.user_id, e.properties, e.visitor_id FROM analytics_events e
       WHERE e.occurred_at >= $1 AND e.occurred_at < $2
         AND lower(COALESCE((SELECT email FROM app_users u WHERE u.id = e.user_id), '')) <> $3
         AND (e.visitor_id IS NULL OR NOT EXISTS (
           SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
         ))
     )
     SELECT
       count(*) FILTER (WHERE name = 'whatsapp_session_connected')::int AS connected,
       count(DISTINCT user_id) FILTER (WHERE name = 'whatsapp_session_connected')::int AS connected_users,
       count(*) FILTER (WHERE name = 'whatsapp_campaign_launched')::int AS campaigns,
       count(*) FILTER (WHERE name = 'whatsapp_initial_sent')::int AS initial_sent,
       count(*) FILTER (WHERE name = 'whatsapp_followup_sent')::int AS followups_sent,
       count(*) FILTER (WHERE name = 'whatsapp_reply_sent')::int AS replies_sent,
       count(*) FILTER (WHERE name = 'whatsapp_reply_received')::int AS replies_received,
       count(DISTINCT (properties->>'conversationId')) FILTER (WHERE name = 'whatsapp_reply_received')::int AS conversations_replied,
       count(*) FILTER (WHERE name = 'whatsapp_lead_hot')::int AS hot_leads,
       count(*) FILTER (WHERE name = 'whatsapp_appointment_booked')::int AS appointments,
       count(*) FILTER (WHERE name = 'whatsapp_opted_out')::int AS optouts,
       count(*) FILTER (WHERE name = 'whatsapp_needs_human')::int AS needs_human,
       count(DISTINCT user_id) FILTER (WHERE name LIKE 'whatsapp_%' AND name <> 'whatsapp_session_connected')::int AS active_agent_users
     FROM ev`,
    [start.toISOString(), end.toISOString(), ANALYTICS_ADMIN_EMAIL],
  );
  const row = rows[0];
  return {
    connected: asNumber(row?.connected),
    connectedUsers: asNumber(row?.connected_users),
    campaigns: asNumber(row?.campaigns),
    initialSent: asNumber(row?.initial_sent),
    followupsSent: asNumber(row?.followups_sent),
    repliesSent: asNumber(row?.replies_sent),
    repliesReceived: asNumber(row?.replies_received),
    conversationsReplied: asNumber(row?.conversations_replied),
    hotLeads: asNumber(row?.hot_leads),
    appointments: asNumber(row?.appointments),
    optouts: asNumber(row?.optouts),
    needsHuman: asNumber(row?.needs_human),
    activeAgentUsers: asNumber(row?.active_agent_users),
  };
}

export type WhatsAppEventRow = {
  id: number;
  name: string;
  email: string;
  occurredAt: string | null;
  properties: Record<string, unknown>;
};

async function loadWhatsAppEvents(start: Date, end: Date): Promise<WhatsAppEventRow[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT e.id, e.name, e.properties, e.occurred_at, COALESCE(u.email, '') AS email
       FROM analytics_events e
       LEFT JOIN app_users u ON u.id = e.user_id
      WHERE e.name LIKE 'whatsapp_%'
        AND e.occurred_at >= $1 AND e.occurred_at < $2
        AND lower(COALESCE(u.email, '')) <> $3
        AND (e.visitor_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM analytics_visitors v WHERE v.id = e.visitor_id AND v.is_internal
        ))
      ORDER BY e.occurred_at DESC
      LIMIT 40`,
    [start.toISOString(), end.toISOString(), ANALYTICS_ADMIN_EMAIL],
  );
  return rows.map((row) => ({
    id: asNumber(row.id),
    name: asString(row.name),
    email: asString(row.email),
    occurredAt: toIso(row.occurred_at),
    properties: asProperties(row.properties),
  }));
}

export type VisitorRow = {
  id: string;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  firstPath: string;
  source: string;
  medium: string;
  campaign: string;
  country: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  timezone: string | null;
  userId: string | null;
  email: string;
  userName: string;
  signupAt: string | null;
  plan: string | null;
  subscriptionStatus: string | null;
  billingPeriod: string | null;
  periodEnd: string | null;
  sessionsCount: number;
  pageviewsCount: number;
  onboarded: boolean;
  paid: boolean;
  whatsappActive: boolean;
};

async function loadVisitors(start: Date, end: Date): Promise<VisitorRow[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT v.id, v.first_seen_at, v.last_seen_at, v.first_path, v.first_source, v.first_medium,
            v.first_campaign, v.country, v.device, v.browser, v.os, v.timezone, v.user_id,
            COALESCE(u.email, '') AS email, COALESCE(u.name, '') AS user_name, u.created_at AS signup_at,
            s.plan, s.status AS subscription_status, s.billing_period, s.current_period_end,
            (SELECT count(*)::int FROM analytics_sessions se WHERE se.visitor_id = v.id) AS sessions_count,
            (SELECT count(*)::int FROM analytics_events ev WHERE ev.visitor_id = v.id AND ev.name = 'page_view') AS pageviews_count,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name = 'onboarding_completed') AS onboarded,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name = 'payment_succeeded') AS paid,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name IN ('whatsapp_session_connected', 'whatsapp_campaign_launched', 'whatsapp_reply_received')) AS whatsapp_active
       FROM analytics_visitors v
       LEFT JOIN app_users u ON u.id = v.user_id
       LEFT JOIN subscriptions s ON s.user_id = v.user_id
      WHERE v.last_seen_at >= $1 AND v.last_seen_at < $2
        AND NOT v.is_internal
        AND lower(COALESCE(u.email, '')) <> $3
      ORDER BY v.last_seen_at DESC
      LIMIT 100`,
    [start.toISOString(), end.toISOString(), ANALYTICS_ADMIN_EMAIL],
  );
  return rows.map((row) => ({
    id: asString(row.id),
    firstSeenAt: toIso(row.first_seen_at),
    lastSeenAt: toIso(row.last_seen_at),
    firstPath: asString(row.first_path) || "/",
    source: asString(row.first_source) || "direct",
    medium: asString(row.first_medium),
    campaign: asString(row.first_campaign),
    country: (row.country as string | null) ?? null,
    device: (row.device as string | null) ?? null,
    browser: (row.browser as string | null) ?? null,
    os: (row.os as string | null) ?? null,
    timezone: (row.timezone as string | null) ?? null,
    userId: (row.user_id as string | null) ?? null,
    email: asString(row.email),
    userName: asString(row.user_name),
    signupAt: toIso(row.signup_at),
    plan: (row.plan as string | null) ?? null,
    subscriptionStatus: (row.subscription_status as string | null) ?? null,
    billingPeriod: (row.billing_period as string | null) ?? null,
    periodEnd: toIso(row.current_period_end),
    sessionsCount: asNumber(row.sessions_count),
    pageviewsCount: asNumber(row.pageviews_count),
    onboarded: row.onboarded === true,
    paid: row.paid === true,
    whatsappActive: row.whatsapp_active === true,
  }));
}

export type AnalyticsOverview = {
  range: { key: AnalyticsRangeKey; label: string; start: string; end: string };
  generatedAt: string;
  kpis: Awaited<ReturnType<typeof loadKpis>>;
  previousKpis: Awaited<ReturnType<typeof loadKpis>>;
  funnel: FunnelStep[];
  sources: SourceRow[];
  topPages: { path: string; views: number; visitors: number }[];
  whatsapp: WhatsAppStats;
  whatsappEvents: WhatsAppEventRow[];
  visitors: VisitorRow[];
};

export async function getAnalyticsOverview(rangeKey: unknown): Promise<AnalyticsOverview> {
  await ensureAnalyticsSchema();
  await maybeCleanupAnalytics();
  const range = parseAnalyticsRange(rangeKey);
  const [kpis, previousKpis, funnel, sources, topPages, whatsapp, whatsappEvents, visitors] =
    await Promise.all([
      loadKpis(range.start, range.end),
      loadKpis(range.prevStart, range.prevEnd),
      loadFunnel(range.start, range.end),
      loadSources(range.start, range.end),
      loadTopPages(range.start, range.end),
      loadWhatsAppStats(range.start, range.end),
      loadWhatsAppEvents(range.start, range.end),
      loadVisitors(range.start, range.end),
    ]);
  return {
    range: {
      key: range.key,
      label: range.label,
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    },
    generatedAt: new Date().toISOString(),
    kpis,
    previousKpis,
    funnel,
    sources,
    topPages,
    whatsapp,
    whatsappEvents,
    visitors,
  };
}

export type VisitorTimelineEvent = {
  id: number;
  name: string;
  path: string;
  source: string;
  occurredAt: string | null;
  properties: Record<string, unknown>;
};

export type VisitorDetail = {
  visitor: VisitorRow & { language: string | null; firstReferrer: string };
  sessions: {
    id: string;
    startedAt: string | null;
    lastSeenAt: string | null;
    entryPath: string;
    exitPath: string;
    pageviews: number;
    source: string;
    medium: string;
    campaign: string;
    durationSeconds: number;
  }[];
  events: VisitorTimelineEvent[];
};

export async function getVisitorDetail(visitorId: string): Promise<VisitorDetail | null> {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(visitorId)) return null;
  await ensureAnalyticsSchema();
  const rows = await query<Record<string, unknown>>(
    `SELECT v.id, v.first_seen_at, v.last_seen_at, v.first_path, v.first_referrer, v.first_source,
            v.first_medium, v.first_campaign, v.country, v.device, v.browser, v.os, v.timezone, v.language,
            v.user_id, COALESCE(u.email, '') AS email, COALESCE(u.name, '') AS user_name,
            u.created_at AS signup_at, s.plan, s.status AS subscription_status, s.billing_period,
            s.current_period_end,
            (SELECT count(*)::int FROM analytics_sessions se WHERE se.visitor_id = v.id) AS sessions_count,
            (SELECT count(*)::int FROM analytics_events ev WHERE ev.visitor_id = v.id AND ev.name = 'page_view') AS pageviews_count,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name = 'onboarding_completed') AS onboarded,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name = 'payment_succeeded') AS paid,
            EXISTS (SELECT 1 FROM analytics_events ev WHERE ev.user_id = v.user_id AND ev.name IN ('whatsapp_session_connected', 'whatsapp_campaign_launched', 'whatsapp_reply_received')) AS whatsapp_active
       FROM analytics_visitors v
       LEFT JOIN app_users u ON u.id = v.user_id
       LEFT JOIN subscriptions s ON s.user_id = v.user_id
      WHERE v.id = $1
      LIMIT 1`,
    [visitorId],
  );
  const row = rows[0];
  if (!row) return null;
  const userId = (row.user_id as string | null) ?? null;

  const [sessionRows, eventRows] = await Promise.all([
    query<Record<string, unknown>>(
      `SELECT id, started_at, last_seen_at, entry_path, exit_path, pageviews, source, medium, campaign, duration_seconds
         FROM analytics_sessions
        WHERE visitor_id = $1
        ORDER BY started_at DESC
        LIMIT 30`,
      [visitorId],
    ),
    query<Record<string, unknown>>(
      `SELECT id, name, path, properties, source, occurred_at
         FROM analytics_events
        WHERE (visitor_id = $1 OR ($2::text IS NOT NULL AND user_id = $2))
          AND occurred_at > now() - interval '90 days'
        ORDER BY occurred_at ASC
        LIMIT 600`,
      [visitorId, userId],
    ),
  ]);

  return {
    visitor: {
      id: asString(row.id),
      firstSeenAt: toIso(row.first_seen_at),
      lastSeenAt: toIso(row.last_seen_at),
      firstPath: asString(row.first_path) || "/",
      firstReferrer: asString(row.first_referrer),
      source: asString(row.first_source) || "direct",
      medium: asString(row.first_medium),
      campaign: asString(row.first_campaign),
      country: (row.country as string | null) ?? null,
      device: (row.device as string | null) ?? null,
      browser: (row.browser as string | null) ?? null,
      os: (row.os as string | null) ?? null,
      timezone: (row.timezone as string | null) ?? null,
      language: (row.language as string | null) ?? null,
      userId,
      email: asString(row.email),
      userName: asString(row.user_name),
      signupAt: toIso(row.signup_at),
      plan: (row.plan as string | null) ?? null,
      subscriptionStatus: (row.subscription_status as string | null) ?? null,
      billingPeriod: (row.billing_period as string | null) ?? null,
      periodEnd: toIso(row.current_period_end),
      sessionsCount: asNumber(row.sessions_count),
      pageviewsCount: asNumber(row.pageviews_count),
      onboarded: row.onboarded === true,
      paid: row.paid === true,
      whatsappActive: row.whatsapp_active === true,
    },
    sessions: sessionRows.map((item) => ({
      id: asString(item.id),
      startedAt: toIso(item.started_at),
      lastSeenAt: toIso(item.last_seen_at),
      entryPath: asString(item.entry_path) || "/",
      exitPath: asString(item.exit_path) || "/",
      pageviews: asNumber(item.pageviews),
      source: asString(item.source),
      medium: asString(item.medium),
      campaign: asString(item.campaign),
      durationSeconds: asNumber(item.duration_seconds),
    })),
    events: eventRows.map((item) => ({
      id: asNumber(item.id),
      name: asString(item.name),
      path: asString(item.path),
      source: asString(item.source),
      occurredAt: toIso(item.occurred_at),
      properties: asProperties(item.properties),
    })),
  };
}
