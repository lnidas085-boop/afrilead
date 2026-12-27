import { randomUUID } from "node:crypto";
import { z } from "zod";
import { connection } from "next/server";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getPlanAmount, PLANS } from "@/lib/billing";
import { getUserContact } from "@/lib/billing-service";
import { trackServerEvent } from "@/lib/analytics/server";
import { query } from "@/lib/db";
import {
  createCheckoutSession,
  getAppUrl,
  isSasPayConfigured,
  normalizeCameroonPhone,
  SasPayError,
} from "@/lib/saspay";

const checkoutSchema = z.object({
  plan: z.enum(["solo", "pro", "business"]),
  period: z.enum(["monthly", "annual"]),
  // Le numéro est facultatif : il préremplit la page de paiement SasPay si fourni.
  phone: z.string().trim().max(30, "Numéro trop long.").optional().default(""),
  // Conservé pour compatibilité : le choix de l'opérateur se fait sur la page SasPay.
  network: z.enum(["mtn_cm", "orange_cm"]).optional(),
});

export async function POST(request: Request) {
  await connection();
  try {
    const userId = await requireUserId();
    if (!isSasPayConfigured()) {
      return jsonError(
        "Le paiement Mobile Money n'est pas encore configuré côté serveur.",
        503,
        { code: "not_configured" },
      );
    }
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");
    const parsed = checkoutSchema.safeParse(body.data);
    if (!parsed.success) return jsonError(firstIssue(parsed.error));
    const { plan, period } = parsed.data;
    let phone: string | null = null;
    if (parsed.data.phone) {
      phone = normalizeCameroonPhone(parsed.data.phone);
      if (!phone) {
        return jsonError(
          "Numéro camerounais invalide. Exemple : +237 6 XX XX XX XX ou 6 XX XX XX XX.",
          400,
        );
      }
    }

    const amount = getPlanAmount(plan, period === "annual");
    const contact = await getUserContact(userId);
    const idempotencyKey = randomUUID();
    const planName = PLANS[plan].name;
    const periodLabel = period === "annual" ? "12 mois" : "30 jours";
    const description = `AfriLead ${planName} — ${periodLabel}`;

    const inserted = await query<{ id: number | string }>(
      `INSERT INTO billing_intents
         (user_id, plan, billing_period, amount, currency, network, idempotency_key, status, metadata, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'XAF', NULL, $5, 'CREATING', $6::jsonb, now(), now())
       RETURNING id`,
      [
        userId,
        plan,
        period,
        amount,
        idempotencyKey,
        JSON.stringify({ phone: phone ?? null, planName, period, flow: "checkout_session" }),
      ],
    );
    const intentId = Number(inserted[0]?.id);
    if (!Number.isSafeInteger(intentId)) throw new Error("Impossible de créer l'intention de paiement.");

    try {
      const session = await createCheckoutSession({
        amount,
        currency: "XAF",
        description,
        country: "CM",
        customer_email: contact.email,
        customer_name: `${contact.firstName} ${contact.lastName}`.trim(),
        ...(phone ? { customer_phone: phone } : {}),
        return_url: `${getAppUrl()}/abonnement`,
        metadata: {
          intent_id: intentId,
          user_id: userId,
          plan,
          period,
          flow: "checkout_session",
        },
        // Les frais SasPay sont déduits de notre part : le client paie exactement le prix affiché.
        fee_charge_mode: "DEDUCTED",
      });

      // Une session fraîchement créée est toujours PENDING côté SasPay.
      const status = "PENDING";
      await query(
        `UPDATE billing_intents
            SET saspay_payment_id = $2,
                status = $3,
                checkout_url = $4,
                metadata = metadata || $5::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [
          intentId,
          session.id,
          status,
          session.checkout_url,
          JSON.stringify({ session_id: session.id }),
        ],
      );

      await trackServerEvent(
        userId,
        "checkout_started",
        { plan, period, amount },
        { dedupeKey: `checkout:intent:${intentId}` },
      );
      return Response.json(
        {
          intentId,
          paymentId: session.id,
          sessionId: session.id,
          status,
          checkoutUrl: session.checkout_url,
        },
        { status: 201 },
      );
    } catch (error) {
      await query(
        `UPDATE billing_intents
            SET status = 'FAILED',
                metadata = metadata || $2::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [intentId, JSON.stringify({ error: error instanceof SasPayError ? error.code : "unknown" })],
      );
      if (error instanceof SasPayError) {
        const status = [400, 409, 422, 429].includes(error.status) ? error.status : 502;
        return jsonError(error.message, status, { code: error.code });
      }
      throw error;
    }
  } catch (error) {
    return serverError(error);
  }
}
