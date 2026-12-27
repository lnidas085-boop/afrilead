import { query, nowIso } from "./db";
import { BillingError, PLANS, isPlanSlug, type PlanLimits, type PlanSlug } from "./billing";
import { isUnlimitedAccountEmail, isWhatsAppAdminEmail } from "./whatsapp/access";
import { trackServerEvent } from "./analytics/server";

/** Vrai si le compte (par e-mail) est un compte sans aucun plafond ni décompte. */
async function isUnlimitedUser(userId: string): Promise<boolean> {
  const rows = await query<{ email: string | null }>(
    "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  return isUnlimitedAccountEmail(rows[0]?.email);
}

export type SubscriptionRow = {
  id: number | string;
  user_id: string;
  plan: string;
  status: string;
  billing_period: string;
  trial_started_at: Date | string | null;
  trial_ends_at: Date | string | null;
  current_period_start: Date | string | null;
  current_period_end: Date | string | null;
  saspay_payment_id: string | null;
};

export type UsageRow = {
  period_start: Date | string;
  period_end: Date | string;
  prospects: number;
  drafts: number;
  enrichments: number;
  apify_runs: number;
  j360_searches: number;
  ai_credits: number;
};

export type CounterKey = "drafts" | "enrichments" | "apifyRuns" | "j360Searches" | "aiCredits";

const COUNTER_COLUMNS: Record<CounterKey, string> = {
  drafts: "drafts",
  enrichments: "enrichments",
  apifyRuns: "apify_runs",
  j360Searches: "j360_searches",
  aiCredits: "ai_credits",
};

const LIMIT_KEYS: Record<CounterKey, keyof PlanLimits> = {
  drafts: "drafts",
  enrichments: "enrichments",
  apifyRuns: "apifyRuns",
  j360Searches: "j360Searches",
  aiCredits: "aiCredits",
};

const COUNTER_LABELS: Record<CounterKey, string> = {
  drafts: "brouillons IA",
  enrichments: "enrichissements web",
  apifyRuns: "recherches de prospects (Apify)",
  j360Searches: "recherches J360",
  aiCredits: "crédits IA",
};

function iso(value: Date | string | null): string {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : value;
}

function date(value: Date | string | null): Date {
  if (!value) return new Date(0);
  return value instanceof Date ? value : new Date(value);
}

export function planOf(subscription: SubscriptionRow) {
  return isPlanSlug(subscription.plan) ? PLANS[subscription.plan as PlanSlug] : PLANS.trial;
}

/** Crée (une seule fois) l'essai Découverte de 7 jours puis expire automatiquement les périodes échues. */
export async function getOrCreateSubscription(userId: string): Promise<SubscriptionRow> {
  const createdTrial = await query<{ user_id: string }>(
    `INSERT INTO subscriptions
       (user_id, plan, status, billing_period, trial_started_at, trial_ends_at,
        current_period_start, current_period_end, created_at, updated_at)
     VALUES ($1, 'trial', 'active', 'trial', now(), now() + interval '7 days',
        now(), now() + interval '7 days', now(), now())
     ON CONFLICT (user_id) DO NOTHING
     RETURNING user_id`,
    [userId],
  );
  if (createdTrial.length > 0) {
    await trackServerEvent(userId, "trial_started", {}, { dedupeKey: `trial:${userId}` });
  }
  await query(
    `UPDATE subscriptions
        SET status = 'expired', updated_at = now()
      WHERE user_id = $1 AND status = 'active'
        AND current_period_end IS NOT NULL AND current_period_end <= now()`,
    [userId],
  );
  const rows = await query<SubscriptionRow>(
    "SELECT * FROM subscriptions WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  if (!rows[0]) throw new Error("Abonnement introuvable.");
  return rows[0];
}

/** Période de consommation courante (7 jours en essai, 30 jours glissants par cycle en annuel). */
export function currentUsagePeriod(subscription: SubscriptionRow): { start: Date; end: Date } {
  const start = date(subscription.current_period_start);
  const end = date(subscription.current_period_end);
  if (subscription.plan !== "trial" && subscription.billing_period === "annual") {
    const elapsed = Math.max(0, Date.now() - start.getTime());
    const cycleIndex = Math.floor(elapsed / (30 * 86400000));
    const cycleStart = new Date(start.getTime() + cycleIndex * 30 * 86400000);
    const cycleEnd = new Date(Math.min(cycleStart.getTime() + 30 * 86400000, end.getTime()));
    return { start: cycleStart, end: cycleEnd };
  }
  return { start, end };
}

export function isSubscriptionActive(subscription: SubscriptionRow, now = new Date()): boolean {
  return subscription.status === "active" && date(subscription.current_period_end).getTime() > now.getTime();
}

export async function assertActiveSubscription(userId: string): Promise<SubscriptionRow> {
  const subscription = await getOrCreateSubscription(userId);
  if (await isUnlimitedUser(userId)) return subscription;
  if (!isSubscriptionActive(subscription)) {
    throw new BillingError(
      "Votre essai ou votre abonnement est terminé. Choisissez une offre dans « Abonnement » pour continuer.",
      402,
      "subscription_required",
    );
  }
  return subscription;
}

async function ensureUsageRow(userId: string, start: Date, end: Date): Promise<UsageRow> {
  await query(
    `INSERT INTO usage_counters
       (user_id, period_start, period_end, prospects, drafts, enrichments, apify_runs, j360_searches, ai_credits, updated_at)
     VALUES ($1, $2, $3, 0, 0, 0, 0, 0, 0, now())
     ON CONFLICT (user_id, period_start) DO NOTHING`,
    [userId, start.toISOString(), end.toISOString()],
  );
  const rows = await query<UsageRow>(
    "SELECT * FROM usage_counters WHERE user_id = $1 AND period_start = $2 LIMIT 1",
    [userId, start.toISOString()],
  );
  if (!rows[0]) throw new Error("Compteur d'utilisation introuvable.");
  return rows[0];
}

export type BillingSummary = {
  subscription: {
    plan: PlanSlug;
    planName: string;
    status: string;
    billingPeriod: string;
    active: boolean;
    isTrial: boolean;
    trialEndsAt: string | null;
    periodStart: string;
    periodEnd: string;
    daysLeft: number;
  };
  limits: PlanLimits;
  usage: {
    prospects: number;
    drafts: number;
    enrichments: number;
    apifyRuns: number;
    j360Searches: number;
    aiCredits: number;
  };
  periodStart: string;
  periodEnd: string;
  /** Accès effectif à l'agent WhatsApp IA (inclut le bypass administrateur). */
  whatsappAccess: boolean;
  /** Vrai si le compte figure dans WHATSAPP_ADMIN_EMAILS (accès illimité aux deux fournisseurs). */
  whatsappAdmin: boolean;
  /** Vrai si le compte n'a aucun plafond ni décompte (compte fondateur). */
  unlimited: boolean;
};

export async function getBillingSummary(userId: string): Promise<BillingSummary> {
  const subscription = await getOrCreateSubscription(userId);
  const plan = planOf(subscription);
  const period = currentUsagePeriod(subscription);
  const usage = await ensureUsageRow(userId, period.start, period.end);
  const prospectRows = await query<{ count: number | string }>(
    "SELECT count(*)::int AS count FROM prospects WHERE user_id = $1",
    [userId],
  );
  const prospects = Number(prospectRows[0]?.count ?? 0);
  const active = isSubscriptionActive(subscription);
  const accountRows = await query<{ email: string | null }>(
    "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  const accountEmail = accountRows[0]?.email;
  const whatsappAdmin = isWhatsAppAdminEmail(accountEmail);
  const unlimited = isUnlimitedAccountEmail(accountEmail);
  const whatsappAccess = unlimited || whatsappAdmin || (active && plan.whatsappEnabled);
  const end = date(subscription.current_period_end);
  const periodDays = subscription.billing_period === "annual" ? 365 : plan.periodDays;
  // Plafonne pour absorber un léger décalage d'horloge entre la base et le serveur.
  const daysLeft = Math.min(
    periodDays,
    Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000)),
  );
  return {
    subscription: {
      plan: plan.slug,
      planName: plan.name,
      status: active ? subscription.status : "expired",
      billingPeriod: subscription.billing_period,
      active,
      isTrial: plan.slug === "trial",
      trialEndsAt: iso(subscription.trial_ends_at) || null,
      periodStart: iso(subscription.current_period_start),
      periodEnd: iso(subscription.current_period_end),
      daysLeft,
    },
    limits: {
      prospects: plan.prospects,
      drafts: plan.drafts,
      enrichments: plan.enrichments,
      apifyRuns: plan.apifyRuns,
      j360Searches: plan.j360Searches,
      j360MaxPages: plan.j360MaxPages,
      aiCredits: plan.aiCredits,
      whatsappEnabled: plan.whatsappEnabled,
    },
    usage: {
      prospects,
      drafts: usage.drafts,
      enrichments: usage.enrichments,
      apifyRuns: usage.apify_runs,
      j360Searches: usage.j360_searches,
      aiCredits: usage.ai_credits,
    },
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    whatsappAccess,
    whatsappAdmin,
    unlimited,
  };
}

export type ConsumedPeriod = { periodStart: string; periodEnd: string };

/** Consomme atomiquement un ou plusieurs compteurs si tous restent sous les limites de l'offre. */
export async function consumeCounters(
  userId: string,
  deltas: Partial<Record<CounterKey, number>>,
): Promise<ConsumedPeriod> {
  const subscription = await assertActiveSubscription(userId);
  const plan = planOf(subscription);
  const period = currentUsagePeriod(subscription);
  if (await isUnlimitedUser(userId)) {
    // Compte illimité : aucun plafond et aucun décompte.
    return { periodStart: period.start.toISOString(), periodEnd: period.end.toISOString() };
  }
  await ensureUsageRow(userId, period.start, period.end);

  const entries = (Object.entries(deltas) as [CounterKey, number][]).filter(([, amount]) => amount > 0);
  if (entries.length === 0) {
    return { periodStart: period.start.toISOString(), periodEnd: period.end.toISOString() };
  }

  const params: unknown[] = [userId, period.start.toISOString()];
  const sets: string[] = [];
  const conditions: string[] = [];
  for (const [key, amount] of entries) {
    const column = COUNTER_COLUMNS[key];
    const amountParam = `$${params.length + 1}`;
    const limitParam = `$${params.length + 2}`;
    params.push(amount, plan[LIMIT_KEYS[key]] as number);
    sets.push(`${column} = ${column} + ${amountParam}`);
    conditions.push(`${column} + ${amountParam} <= ${limitParam}`);
  }
  const updated = await query<UsageRow>(
    `UPDATE usage_counters
        SET ${sets.join(", ")}, updated_at = now()
      WHERE user_id = $1 AND period_start = $2 AND ${conditions.join(" AND ")}
      RETURNING *`,
    params,
  );
  if (!updated[0]) {
    const current = await ensureUsageRow(userId, period.start, period.end);
    const currentMap: Record<CounterKey, number> = {
      drafts: current.drafts,
      enrichments: current.enrichments,
      apifyRuns: current.apify_runs,
      j360Searches: current.j360_searches,
      aiCredits: current.ai_credits,
    };
    const blocked = entries.find(([key, amount]) => {
      const limit = plan[LIMIT_KEYS[key]] as number;
      return currentMap[key] + amount > limit;
    });
    const key = blocked?.[0] ?? entries[0][0];
    const limit = plan[LIMIT_KEYS[key]] as number;
    throw new BillingError(
      `Quota atteint : ${limit} ${COUNTER_LABELS[key]} sur votre offre ${plan.name}. Passez à une offre supérieure dans « Abonnement » pour continuer.`,
      402,
      "quota_exceeded",
    );
  }
  return { periodStart: period.start.toISOString(), periodEnd: period.end.toISOString() };
}

/** Rembourse des compteurs consommés lorsque l'action échoue avant livraison. */
export async function refundCounters(
  userId: string,
  periodStart: string,
  deltas: Partial<Record<CounterKey, number>>,
): Promise<void> {
  if (await isUnlimitedUser(userId)) return;
  const entries = (Object.entries(deltas) as [CounterKey, number][]).filter(([, amount]) => amount > 0);
  if (entries.length === 0) return;
  const params: unknown[] = [userId, periodStart];
  const sets: string[] = [];
  for (const [key, amount] of entries) {
    const column = COUNTER_COLUMNS[key];
    params.push(amount);
    sets.push(`${column} = GREATEST(0, ${column} - $${params.length})`);
  }
  await query(
    `UPDATE usage_counters SET ${sets.join(", ")}, updated_at = now()
      WHERE user_id = $1 AND period_start = $2`,
    params,
  );
}

/** Vérifie et réserve une place prospect avant tout ajout ou import. */
export async function assertProspectCapacity(userId: string, additional = 1): Promise<void> {
  const subscription = await assertActiveSubscription(userId);
  if (await isUnlimitedUser(userId)) return;
  const plan = planOf(subscription);
  const rows = await query<{ count: number | string }>(
    "SELECT count(*)::int AS count FROM prospects WHERE user_id = $1",
    [userId],
  );
  const current = Number(rows[0]?.count ?? 0);
  if (current + additional > plan.prospects) {
    throw new BillingError(
      `Quota atteint : ${plan.prospects} prospects maximum sur votre offre ${plan.name}. Passez à une offre supérieure dans « Abonnement » pour continuer.`,
      402,
      "quota_exceeded",
    );
  }
}

/** Une recherche J360 = page 1 ; les pages suivantes sont plafonnées par l'offre sans recompter. */
export async function assertJ360SearchAllowed(userId: string, page: number): Promise<ConsumedPeriod | null> {
  const subscription = await assertActiveSubscription(userId);
  if (await isUnlimitedUser(userId)) return null;
  const plan = planOf(subscription);
  if (page > plan.j360MaxPages) {
    throw new BillingError(
      `Votre offre ${plan.name} autorise ${plan.j360MaxPages} page(s) maximum par recherche J360.`,
      402,
      "quota_exceeded",
    );
  }
  if (page === 1) {
    return consumeCounters(userId, { j360Searches: 1 });
  }
  return null;
}

/** WhatsApp IA réservé aux offres qui l'incluent, avec accès illimité pour les administrateurs. */
export async function assertWhatsAppAccess(userId: string): Promise<void> {
  const accountRows = await query<{ email: string | null }>(
    "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  const email = (accountRows[0]?.email ?? "").trim().toLowerCase();
  if (isWhatsAppAdminEmail(email) || isUnlimitedAccountEmail(email)) {
    // Accès administrateur / compte illimité : sans condition d'abonnement ni liste blanche.
    return;
  }
  const subscription = await assertActiveSubscription(userId);
  const plan = planOf(subscription);
  if (!plan.whatsappEnabled) {
    throw new BillingError(
      "L'agent WhatsApp IA n'est pas disponible sur votre offre. Il est inclus à partir de l'offre Pro.",
      403,
      "feature_locked",
    );
  }
  const allowlist = (process.env.WHATSAPP_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  if (allowlist.length > 0 && !allowlist.includes(email)) {
    throw new BillingError(
      "L'agent WhatsApp IA est en accès restreint pour le moment.",
      403,
      "feature_locked",
    );
  }
}

export async function getUserContact(userId: string): Promise<{ email: string; firstName: string; lastName: string }> {
  const rows = await query<{ email: string | null; name: string | null }>(
    "SELECT email, name FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  const email = (rows[0]?.email ?? "").trim();
  if (!email) {
    throw new BillingError(
      "Votre compte n'a pas d'adresse e-mail exploitable pour le paiement. Reconnectez-vous puis réessayez.",
      400,
      "missing_email",
    );
  }
  const parts = (rows[0]?.name ?? "").trim().split(/\s+/).filter(Boolean);
  return {
    email,
    firstName: parts[0] ?? "Client",
    lastName: parts.slice(1).join(" ") || "AfriLead",
  };
}

/** Active l'abonnement une seule fois, de façon atomique, après un paiement SUCCESS vérifié. */
export async function activateSubscriptionFromIntent(intentId: number): Promise<{ activated: boolean; plan?: string }> {
  const rows = await query<{ user_id: string; plan: string; billing_period: string }>(
    `WITH claimed AS (
       UPDATE billing_intents
          SET status = 'SUCCESS', updated_at = now()
        WHERE id = $1 AND status <> 'SUCCESS'
        RETURNING user_id, plan, billing_period, saspay_payment_id
     ), upsert AS (
       INSERT INTO subscriptions
         (user_id, plan, status, billing_period, current_period_start, current_period_end,
          saspay_payment_id, created_at, updated_at)
       SELECT user_id, plan, 'active', billing_period, now(),
              now() + CASE WHEN billing_period = 'annual' THEN interval '365 days' ELSE interval '30 days' END,
              saspay_payment_id, now(), now()
         FROM claimed
       ON CONFLICT (user_id) DO UPDATE SET
         plan = EXCLUDED.plan,
         status = 'active',
         billing_period = EXCLUDED.billing_period,
         current_period_start = EXCLUDED.current_period_start,
         current_period_end = EXCLUDED.current_period_end,
         saspay_payment_id = EXCLUDED.saspay_payment_id,
         updated_at = now()
       RETURNING user_id, plan, billing_period
     )
     SELECT * FROM upsert`,
    [intentId],
  );
  if (!rows[0]) return { activated: false };
  await trackServerEvent(
    rows[0].user_id,
    "payment_succeeded",
    { plan: rows[0].plan, period: rows[0].billing_period, intentId },
    { dedupeKey: `payment:intent:${intentId}` },
  );
  return { activated: true, plan: rows[0].plan };
}

export async function markIntentStatus(
  intentId: number,
  status: "FAILED" | "CANCELLED" | "PENDING",
): Promise<void> {
  await query(
    `UPDATE billing_intents SET status = $2, updated_at = $3
      WHERE id = $1 AND status <> 'SUCCESS'`,
    [intentId, status, nowIso()],
  );
}
