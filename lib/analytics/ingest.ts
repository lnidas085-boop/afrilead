import { z } from "zod";
import { query } from "../db";
import { ensureAnalyticsSchema, maybeCleanupAnalytics } from "./schema";
import { isValidTrackingId } from "./server";

/** Noms d'événements qu'un navigateur est autorisé à envoyer (les conversions sont serveur). */
export const CLIENT_EVENT_ALLOWLIST = new Set([
  "page_view",
  "oauth_google_clicked",
  "signup_form_started",
  "checkout_clicked",
  "whatsapp_connect_clicked",
]);

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((value) => (value ?? "").trim());

export const clientEventSchema = z.object({
  eventId: optionalText(80),
  name: z.string().trim().min(1).max(64),
  path: optionalText(512),
  visitorId: optionalText(80),
  sessionId: optionalText(80),
  referrer: optionalText(1024),
  utmSource: optionalText(120),
  utmMedium: optionalText(120),
  utmCampaign: optionalText(200),
  timezone: optionalText(80),
  language: optionalText(24),
  screen: optionalText(40),
  properties: z.record(z.string(), z.unknown()).optional(),
});

export const trackPayloadSchema = z.object({
  events: z.array(clientEventSchema).min(1).max(20),
});

export type ClientEvent = z.infer<typeof clientEventSchema>;

export type RequestMeta = {
  userAgent: string;
  country: string | null;
  ip: string;
  host: string;
};

const BOT_PATTERN =
  /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|headless|lighthouse|pagespeed|monitor|uptime|pingdom|curl\/|wget\/|python-requests|go-http-client|node-fetch|axios\//i;

export function isBotUserAgent(userAgent: string): boolean {
  return !userAgent || BOT_PATTERN.test(userAgent);
}

export function extractRequestMeta(request: Request): RequestMeta {
  const headers = request.headers;
  const userAgent = headers.get("user-agent") ?? "";
  const ip =
    headers.get("x-nf-client-connection-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  let host = "";
  try {
    host = new URL(request.url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    host = "";
  }
  return { userAgent, country: extractCountry(headers), ip, host };
}

function extractCountry(headers: Headers): string | null {
  const direct = headers.get("x-country") ?? headers.get("cf-ipcountry");
  if (direct && /^[A-Za-z]{2}$/.test(direct)) return direct.toUpperCase();
  const geo = headers.get("x-nf-geo");
  if (!geo) return null;
  try {
    const candidates = [geo];
    try {
      candidates.push(Buffer.from(geo, "base64").toString("utf8"));
    } catch {
      // pas du base64
    }
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate) as Record<string, unknown>;
        const rawCountry = parsed.country;
        if (typeof rawCountry === "string" && rawCountry) return rawCountry.slice(0, 2).toUpperCase();
        if (rawCountry && typeof rawCountry === "object") {
          const code = (rawCountry as Record<string, unknown>).code;
          if (typeof code === "string" && code) return code.slice(0, 2).toUpperCase();
        }
      } catch {
        // format inattendu : on essaie le candidat suivant
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function parseUserAgent(userAgent: string): { device: string; browser: string; os: string } {
  const ua = userAgent || "";
  let os = "Autre";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Autre";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\/|CriOS\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  let device = "Ordinateur";
  if (/iPad|Tablet/i.test(ua)) device = "Tablette";
  else if (/Mobi|Android|iPhone/i.test(ua)) device = "Mobile";

  return { device, browser, os };
}

const SOURCE_ALIASES: Record<string, string> = {
  fb: "facebook",
  facebook: "facebook",
  "facebook ads": "facebook",
  ig: "instagram",
  instagram: "instagram",
  wa: "whatsapp",
  whatsapp: "whatsapp",
  li: "linkedin",
  linkedin: "linkedin",
  google: "google",
  adwords: "google",
  tiktok: "tiktok",
  x: "x",
  twitter: "x",
  youtube: "youtube",
  email: "email",
  newsletter: "email",
};

function normalizeSourceName(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return SOURCE_ALIASES[key] ?? key.slice(0, 60);
}

export function classifySource(input: {
  referrer: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  host: string;
}): { source: string; medium: string; campaign: string } {
  const campaign = input.utmCampaign.trim().slice(0, 120);
  const utmSource = input.utmSource.trim().toLowerCase();
  const utmMedium = input.utmMedium.trim().toLowerCase();
  if (utmSource) {
    return {
      source: normalizeSourceName(utmSource),
      medium: (utmMedium || "campagne").slice(0, 60),
      campaign,
    };
  }
  let host = "";
  try {
    if (input.referrer) host = new URL(input.referrer).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    host = "";
  }
  if (!host || host === input.host) return { source: "direct", medium: "direct", campaign: "" };
  const rules: [RegExp, string, string][] = [
    [/google\./, "google", "organic"],
    [/bing\./, "bing", "organic"],
    [/yahoo\./, "yahoo", "organic"],
    [/duckduckgo\./, "duckduckgo", "organic"],
    [/facebook\.|^fb\.|^m\.facebook\.|^lm\.facebook\./, "facebook", "social"],
    [/instagram\./, "instagram", "social"],
    [/linkedin\.|^lnkd\.in$/, "linkedin", "social"],
    [/tiktok\./, "tiktok", "social"],
    [/whatsapp\.|^wa\.me$|^api\.whatsapp\./, "whatsapp", "social"],
    [/t\.co$|^x\.com$|twitter\./, "x", "social"],
    [/youtube\.|youtu\.be$/, "youtube", "social"],
    [/mail\.google\.|outlook\.|mail\.yahoo\./, "email", "email"],
  ];
  for (const [pattern, source, medium] of rules) {
    if (pattern.test(host)) return { source, medium, campaign: "" };
  }
  return { source: host.slice(0, 80), medium: "referral", campaign: "" };
}

const globalForRate = globalThis as unknown as {
  __afrileadAnalyticsRate?: Map<string, { count: number; resetAt: number }>;
};

export function allowTrackingRequest(ip: string): boolean {
  if (!globalForRate.__afrileadAnalyticsRate) globalForRate.__afrileadAnalyticsRate = new Map();
  const map = globalForRate.__afrileadAnalyticsRate;
  const now = Date.now();
  if (map.size > 5000) {
    for (const [key, value] of map) {
      if (value.resetAt <= now) map.delete(key);
    }
  }
  const current = map.get(ip);
  if (!current || current.resetAt <= now) {
    map.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (current.count >= 240) return false;
  current.count += 1;
  return true;
}

function sanitizeProperties(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, unknown> = {};
  let size = 0;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    const serialized = JSON.stringify(entry ?? null);
    if (serialized === undefined) continue;
    size += key.length + serialized.length;
    if (size > 3000 || result[key] !== undefined) break;
    result[key] = entry;
  }
  return result;
}

export type IngestOptions = {
  meta: RequestMeta;
  allowedHost: string;
};

export async function ingestClientEvents(events: ClientEvent[], options: IngestOptions): Promise<number> {
  const { meta } = options;
  if (isBotUserAgent(meta.userAgent)) return 0;
  await ensureAnalyticsSchema();
  await maybeCleanupAnalytics();

  const ua = parseUserAgent(meta.userAgent);
  let accepted = 0;

  for (const event of events) {
    if (!CLIENT_EVENT_ALLOWLIST.has(event.name)) continue;
    if (!isValidTrackingId(event.visitorId) || !isValidTrackingId(event.sessionId)) continue;
    const visitorId = event.visitorId;
    const sessionId = event.sessionId;
    const path = (event.path || "/").slice(0, 512);
    const isPageView = event.name === "page_view";
    const referrer = event.referrer.slice(0, 1024);
    const parsed = classifySource({
      referrer,
      utmSource: event.utmSource,
      utmMedium: event.utmMedium,
      utmCampaign: event.utmCampaign,
      host: meta.host || options.allowedHost,
    });
    const timezone = event.timezone.slice(0, 80) || null;
    const language = event.language.slice(0, 24) || null;
    const screen = event.screen.slice(0, 40) || null;
    const country = meta.country;

    await query(
      `INSERT INTO analytics_visitors
         (id, first_seen_at, last_seen_at, first_path, first_referrer, first_source, first_medium,
          first_campaign, country, device, browser, os, timezone, language)
       VALUES ($1, now(), now(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
         last_seen_at = now(),
         country = COALESCE(analytics_visitors.country, EXCLUDED.country),
         device = COALESCE(analytics_visitors.device, EXCLUDED.device),
         browser = COALESCE(analytics_visitors.browser, EXCLUDED.browser),
         os = COALESCE(analytics_visitors.os, EXCLUDED.os),
         timezone = COALESCE(analytics_visitors.timezone, EXCLUDED.timezone),
         language = COALESCE(analytics_visitors.language, EXCLUDED.language)`,
      [
        visitorId,
        path,
        referrer,
        parsed.source,
        parsed.medium,
        parsed.campaign,
        country,
        ua.device,
        ua.browser,
        ua.os,
        timezone,
        language,
      ],
    );

    const increment = isPageView ? 1 : 0;
    await query(
      `INSERT INTO analytics_sessions
         (id, visitor_id, started_at, last_seen_at, entry_path, exit_path, pageviews, referrer,
          source, medium, campaign, country, device, browser, os, timezone, duration_seconds, user_id)
       VALUES ($1, $2, now(), now(), $3, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 0,
         (SELECT user_id FROM analytics_visitors WHERE id = $2))
       ON CONFLICT (id) DO UPDATE SET
         last_seen_at = now(),
         exit_path = EXCLUDED.exit_path,
         pageviews = analytics_sessions.pageviews + $4,
         duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (now() - analytics_sessions.started_at))::int),
         user_id = COALESCE(analytics_sessions.user_id, EXCLUDED.user_id)`,
      [
        sessionId,
        visitorId,
        path,
        increment,
        referrer,
        parsed.source,
        parsed.medium,
        parsed.campaign,
        country,
        ua.device,
        ua.browser,
        ua.os,
        timezone,
      ],
    );

    const dedupeKey = /^[A-Za-z0-9_-]{8,80}$/.test(event.eventId) ? `client:${event.eventId}` : null;
    const properties = sanitizeProperties({
      ...(event.properties ?? {}),
      ...(screen ? { screen } : {}),
      ...(language ? { lang: language } : {}),
    });
    await query(
      `INSERT INTO analytics_events
         (visitor_id, session_id, user_id, name, path, properties, source, occurred_at, dedupe_key)
       VALUES ($1, $2, (SELECT user_id FROM analytics_visitors WHERE id = $1),
               $3, $4, $5::jsonb, 'client', now(), $6)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [visitorId, sessionId, event.name, path, JSON.stringify(properties), dedupeKey],
    );
    accepted += 1;
  }

  return accepted;
}
