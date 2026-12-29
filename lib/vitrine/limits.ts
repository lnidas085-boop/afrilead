import { BillingError, type PlanSlug } from "../billing";
import {
  getOrCreateSubscription,
  isSubscriptionActive,
  planOf,
  type SubscriptionRow,
} from "../billing-service";
import { query } from "../db";
import { isUnlimitedAccountEmail } from "../whatsapp/access";

export type VitrineQuota = {
  services: number;
  documents: number;
  questions: number;
};

const DEFAULT_QUOTA: Record<PlanSlug, VitrineQuota> = {
  trial: { services: 3, documents: 1, questions: 20 },
  solo: { services: 10, documents: 5, questions: 200 },
  pro: { services: 50, documents: 30, questions: 1500 },
  business: { services: 200, documents: 100, questions: 10000 },
};

const UNLIMITED_QUOTA: VitrineQuota = {
  services: 1000,
  documents: 500,
  questions: 100000,
};

function currentMonthStart(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

async function accountEmail(userId: string): Promise<string | null> {
  const rows = await query<{ email: string | null }>(
    "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  return rows[0]?.email ?? null;
}

export async function getVitrineContext(userId: string): Promise<{
  subscription: SubscriptionRow;
  planSlug: PlanSlug;
  active: boolean;
  unlimited: boolean;
  quota: VitrineQuota;
}> {
  const subscription = await getOrCreateSubscription(userId);
  const plan = planOf(subscription);
  const unlimited = isUnlimitedAccountEmail(await accountEmail(userId));
  return {
    subscription,
    planSlug: plan.slug,
    active: isSubscriptionActive(subscription),
    unlimited,
    quota: unlimited ? UNLIMITED_QUOTA : DEFAULT_QUOTA[plan.slug],
  };
}

export async function getVitrineUsage(userId: string): Promise<{
  services: number;
  documents: number;
  questions: number;
}> {
  const monthStart = currentMonthStart().toISOString();
  const [services, documents, questions] = await Promise.all([
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_services WHERE user_id = $1",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_documents WHERE user_id = $1",
      [userId],
    ),
    query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM vitrine_chat_messages
        WHERE user_id = $1 AND role = 'user' AND created_at >= $2::timestamptz`,
      [userId, monthStart],
    ),
  ]);
  return {
    services: Number(services[0]?.count ?? 0),
    documents: Number(documents[0]?.count ?? 0),
    questions: Number(questions[0]?.count ?? 0),
  };
}

export async function assertVitrineCanAddService(userId: string): Promise<void> {
  const ctx = await getVitrineContext(userId);
  const usage = await getVitrineUsage(userId);
  if (usage.services >= ctx.quota.services) {
    throw new BillingError(
      `Quota de services atteint pour votre offre (${ctx.quota.services}). Passez à une offre supérieure pour en ajouter davantage.`,
      403,
      "quota_exceeded",
    );
  }
}

export async function assertVitrineCanAddDocument(userId: string): Promise<void> {
  const ctx = await getVitrineContext(userId);
  const usage = await getVitrineUsage(userId);
  if (usage.documents >= ctx.quota.documents) {
    throw new BillingError(
      `Quota de documents atteint pour votre offre (${ctx.quota.documents}). Passez à une offre supérieure pour en ajouter davantage.`,
      403,
      "quota_exceeded",
    );
  }
}

export async function assertVitrineCanAskQuestion(userId: string): Promise<void> {
  const ctx = await getVitrineContext(userId);
  if (!ctx.unlimited && !ctx.active) {
    throw new BillingError(
      "L'assistant de cette entreprise est momentanément indisponible. Vous pouvez laisser un message.",
      503,
      "vitrine_inactive",
    );
  }
  const usage = await getVitrineUsage(userId);
  if (usage.questions >= ctx.quota.questions) {
    throw new BillingError(
      "L'entreprise a atteint sa limite mensuelle de questions. Vous pouvez laisser un message.",
      429,
      "quota_exceeded",
    );
  }
}
