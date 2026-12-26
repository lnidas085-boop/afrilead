import { randomUUID } from "node:crypto";
import { z } from "zod";
import { connection } from "next/server";
import { firstIssue, jsonError, readJson, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getPlanAmount, PLANS } from "@/lib/billing";
import { getUserContact } from "@/lib/billing-service";
import { query } from "@/lib/db";
import {
  createSoftpayPayment,
  getAppUrl,
  isSasPayConfigured,
  normalizeCameroonPhone,
  SasPayError,
} from "@/lib/saspay";

const checkoutSchema = z.object({
  plan: z.enum(["solo", "pro", "business"]),
  period: z.enum(["monthly", "annual"]),
  network: z.enum(["mtn_cm", "orange_cm"]),
  phone: z.string().trim().min(6, "Numéro de téléphone requis.").max(30, "Numéro trop long."),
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
    const { plan, period, network } = parsed.data;
    const phone = normalizeCameroonPhone(parsed.data.phone);
    if (!phone) {
      return jsonError(
        "Numéro camerounais invalide. Exemple : +237 6 XX XX XX XX ou 6 XX XX XX XX.",
        400,
      );
    }

    const amount = getPlanAmount(plan, period === "annual");
    const contact = await getUserContact(userId);
    const idempotencyKey = randomUUID();
    const planName = PLANS[plan].name;
    const description = `AfriLead ${planName} — ${period === "annual" ? "12 mois" : "30 jours"}`;

    const inserted = await query<{ id: number | string }>(
      `INSERT INTO billing_intents
         (user_id, plan, billing_period, amount, currency, network, idempotency_key, status, metadata, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'XAF', $5, $6, 'CREATING', $7::jsonb, now(), now())
       RETURNING id`,
      [
        userId,
        plan,
        period,
        amount,
        network,
        idempotencyKey,
        JSON.stringify({ phone, planName, period }),
      ],
    );
    const intentId = Number(inserted[0]?.id);
    if (!Number.isSafeInteger(intentId)) throw new Error("Impossible de créer l'intention de paiement.");

    try {
      const payment = await createSoftpayPayment({
        amount,
        currency: "XAF",
        country: "CM",
        network,
        description,
        customer: {
          email: contact.email,
          first_name: contact.firstName,
          last_name: contact.lastName,
          phone,
        },
        metadata: {
          intent_id: intentId,
          user_id: userId,
          plan,
          period,
        },
        // Les frais SasPay sont déduits de notre part : le client paie exactement le prix affiché.
        fee_charge_mode: "DEDUCTED",
        // Retour automatique sur la page Abonnement après un checkout hébergé (Orange Money, carte…).
        return_url: `${getAppUrl()}/abonnement`,
        idempotencyKey,
      });

      const checkoutUrl = payment.checkout_url?.trim() || null;
      const status = ["PENDING", "SUCCESS", "FAILED", "CANCELLED"].includes(payment.status.toUpperCase())
        ? payment.status.toUpperCase()
        : "PENDING";
      await query(
        `UPDATE billing_intents
            SET saspay_payment_id = $2, status = $3, checkout_url = $4, updated_at = now()
          WHERE id = $1`,
        [intentId, payment.id, status, checkoutUrl],
      );

      return Response.json(
        {
          intentId,
          paymentId: payment.id,
          status,
          checkoutUrl,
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
