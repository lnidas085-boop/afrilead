import { connection } from "next/server";
import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { isPlanSlug, PLANS } from "@/lib/billing";
import { getUserContact } from "@/lib/billing-service";
import { query } from "@/lib/db";
import { createCheckoutSession, getAppUrl, isSasPayConfigured, SasPayError } from "@/lib/saspay";

type Context = { params: Promise<{ id: string }> };

type IntentRow = {
  id: number | string;
  user_id: string;
  plan: string;
  billing_period: string;
  amount: string;
  currency: string;
  saspay_payment_id: string | null;
  status: string;
  metadata: unknown;
};

function parseMetadata(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export async function POST(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const intentId = parseId((await params).id);
    if (intentId === null) return jsonError("Identifiant invalide.");
    if (!isSasPayConfigured()) {
      return jsonError("Le paiement Mobile Money n'est pas configuré côté serveur.", 503);
    }
    const rows = await query<IntentRow>(
      "SELECT * FROM billing_intents WHERE id = $1 AND user_id = $2 LIMIT 1",
      [intentId, userId],
    );
    const intent = rows[0];
    if (!intent) return jsonError("Paiement introuvable.", 404);
    if (intent.status === "SUCCESS") {
      return jsonError("Ce paiement est déjà réussi.", 409, { code: "already_success" });
    }

    const metadata = parseMetadata(intent.metadata);
    const previousPhone = typeof metadata.phone === "string" && metadata.phone ? metadata.phone : null;
    const contact = await getUserContact(userId);
    const planName = isPlanSlug(intent.plan) ? PLANS[intent.plan].name : intent.plan;
    const description = `AfriLead ${planName} — ${intent.billing_period === "annual" ? "12 mois" : "30 jours"}`;

    try {
      // Nouvelle session de paiement hébergée (l'ancienne est échouée, annulée ou expirée).
      const session = await createCheckoutSession({
        amount: intent.amount,
        currency: intent.currency || "XAF",
        description,
        country: "CM",
        customer_email: contact.email,
        customer_name: `${contact.firstName} ${contact.lastName}`.trim(),
        ...(previousPhone ? { customer_phone: previousPhone } : {}),
        return_url: `${getAppUrl()}/abonnement`,
        metadata: {
          intent_id: intentId,
          user_id: userId,
          plan: intent.plan,
          period: intent.billing_period,
          flow: "checkout_session",
        },
        fee_charge_mode: "DEDUCTED",
      });

      await query(
        `UPDATE billing_intents
            SET saspay_payment_id = $2,
                status = 'PENDING',
                checkout_url = $3,
                metadata = metadata || $4::jsonb,
                updated_at = now()
          WHERE id = $1 AND status <> 'SUCCESS'`,
        [
          intentId,
          session.id,
          session.checkout_url,
          JSON.stringify({
            flow: "checkout_session",
            session_id: session.id,
            transaction_id: null,
            planName,
            period: intent.billing_period,
          }),
        ],
      );
      return Response.json({
        intentId,
        paymentId: session.id,
        sessionId: session.id,
        status: "PENDING",
        checkoutUrl: session.checkout_url,
      });
    } catch (error) {
      if (error instanceof SasPayError) {
        const status = [400, 404, 409, 422, 429].includes(error.status) ? error.status : 502;
        return jsonError(error.message, status, { code: error.code });
      }
      throw error;
    }
  } catch (error) {
    return serverError(error);
  }
}
