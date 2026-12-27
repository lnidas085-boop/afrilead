import { query } from "../db";
import { ensureAnalyticsSchema } from "./schema";

/** Seul compte autorisé à consulter les analytics (et exclu du suivi). */
export const ANALYTICS_ADMIN_EMAIL = "paolanguiamba12@gmail.com";

export function isAnalyticsAdminEmail(emailInput: string | null | undefined): boolean {
  return (emailInput ?? "").trim().toLowerCase() === ANALYTICS_ADMIN_EMAIL;
}

const globalForAnalyticsServer = globalThis as unknown as {
  __afrileadAnalyticsLinked?: Set<string>;
};

function linkedVisitors(): Set<string> {
  if (!globalForAnalyticsServer.__afrileadAnalyticsLinked) {
    globalForAnalyticsServer.__afrileadAnalyticsLinked = new Set();
  }
  return globalForAnalyticsServer.__afrileadAnalyticsLinked;
}

export async function getAnalyticsUserEmail(userId: string): Promise<string> {
  try {
    const rows = await query<{ email: string | null }>(
      "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
      [userId],
    );
    return (rows[0]?.email ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

export async function isAnalyticsAdminUser(userId: string): Promise<boolean> {
  return isAnalyticsAdminEmail(await getAnalyticsUserEmail(userId));
}

const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

export function isValidTrackingId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** Lit les cookies de suivi de la requête courante (tolérant hors contexte HTTP). */
export async function readTrackingCookies(): Promise<{ visitorId: string | null; sessionId: string | null }> {
  try {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    const notrack = store.get("afrilead_notrack")?.value;
    if (notrack === "1") return { visitorId: null, sessionId: null };
    const consent = store.get("afrilead_consent")?.value;
    if (consent !== "granted") return { visitorId: null, sessionId: null };
    const visitorId = store.get("afrilead_vid")?.value ?? null;
    const sessionId = store.get("afrilead_sid")?.value ?? null;
    return {
      visitorId: isValidTrackingId(visitorId) ? visitorId : null,
      sessionId: isValidTrackingId(sessionId) ? sessionId : null,
    };
  } catch {
    return { visitorId: null, sessionId: null };
  }
}

/** Relie un visiteur anonyme à un compte utilisateur (inscription, connexion, retour OAuth). */
export async function linkVisitorToUser(visitorId: string | null | undefined, userId: string): Promise<void> {
  if (!isValidTrackingId(visitorId) || !userId) return;
  const key = `${visitorId}:${userId}`;
  if (linkedVisitors().has(key)) return;
  linkedVisitors().add(key);
  try {
    await ensureAnalyticsSchema();
    const email = await getAnalyticsUserEmail(userId);
    if (!email) {
      linkedVisitors().delete(key);
      return;
    }
    const internal = isAnalyticsAdminEmail(email);
    await query(
      `UPDATE analytics_visitors
          SET user_id = $2,
              is_internal = is_internal OR $3,
              last_seen_at = GREATEST(last_seen_at, now())
        WHERE id = $1`,
      [visitorId, userId, internal],
    );
    await query(
      `UPDATE analytics_sessions SET user_id = $2 WHERE visitor_id = $1 AND (user_id IS NULL OR user_id = $2)`,
      [visitorId, userId],
    );
    await query(
      `UPDATE analytics_events SET user_id = $2 WHERE visitor_id = $1 AND user_id IS NULL`,
      [visitorId, userId],
    );
  } catch (error) {
    linkedVisitors().delete(key);
    console.warn("[analytics] liaison visiteur ignorée", error instanceof Error ? error.message : error);
  }
}

export type ServerEventOptions = {
  dedupeKey?: string;
  path?: string;
};

/**
 * Enregistre un événement de conversion côté serveur (fiable, même sans tracker).
 * N'échoue jamais la requête appelante et ignore les événements du compte admin.
 */
export async function trackServerEvent(
  userId: string,
  name: string,
  properties: Record<string, unknown> = {},
  options: ServerEventOptions = {},
): Promise<void> {
  try {
    if (!userId || !/^[a-z0-9_]{1,64}$/.test(name)) return;
    if (await isAnalyticsAdminUser(userId)) return;
    await ensureAnalyticsSchema();
    const { visitorId, sessionId } = await readTrackingCookies();
    if (visitorId) await linkVisitorToUser(visitorId, userId);
    const safeProps = JSON.stringify(properties ?? {}).slice(0, 4000);
    await query(
      `INSERT INTO analytics_events
         (visitor_id, session_id, user_id, name, path, properties, source, occurred_at, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'server', now(), $7)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [visitorId, sessionId, userId, name, options.path ?? "", safeProps, options.dedupeKey ?? null],
    );
    if (visitorId && sessionId) {
      await query(
        `UPDATE analytics_sessions SET last_seen_at = now(), user_id = COALESCE(user_id, $2)
          WHERE id = $1 AND visitor_id = $3`,
        [sessionId, userId, visitorId],
      );
    }
  } catch (error) {
    console.warn("[analytics] événement serveur ignoré", name, error instanceof Error ? error.message : error);
  }
}
