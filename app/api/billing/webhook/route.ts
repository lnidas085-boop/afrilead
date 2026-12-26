import { jsonError, serverError } from "@/lib/api";
import { activateSubscriptionFromIntent, markIntentStatus } from "@/lib/billing-service";
import { query } from "@/lib/db";
import { getCheckoutSessionStatus, verifySasPayPayment, verifySasPayWebhook } from "@/lib/saspay";

type IntentRow = {
  id: number | string;
  amount: string;
  currency: string;
  status: string;
  saspay_payment_id: string | null;
  metadata: unknown;
};

type WebhookPayload = {
  event?: unknown;
  data?: Record<string, unknown> | null;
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

// Sonde de disponibilité (GET/HEAD sans effet de bord) ; seuls les POST signés sont traités.
export async function GET() {
  return Response.json({ ok: true, endpoint: "afrilead-saspay-webhook" });
}

export async function HEAD() {
  return new Response(null, { status: 204 });
}

export async function POST(request: Request) {
  try {
    // Le corps brut est indispensable : la signature HMAC est calculée dessus.
    const rawBody = await request.text();
    const verification = verifySasPayWebhook(
      rawBody,
      request.headers.get("x-webhook-signature"),
      request.headers.get("x-webhook-timestamp"),
    );
    if (!verification.ok) {
      if (verification.reason === "webhook_not_configured") {
        return jsonError("Webhook SasPay non configuré côté serveur.", 503);
      }
      return jsonError("Webhook refusé : horodatage ou signature invalide.", 403, {
        code: verification.reason,
      });
    }

    let payload: WebhookPayload;
    try {
      payload = JSON.parse(rawBody) as WebhookPayload;
    } catch {
      return jsonError("Corps de webhook invalide.", 400);
    }
    const event = typeof payload.event === "string" ? payload.event : "";
    const data = payload.data && typeof payload.data === "object" ? payload.data : {};

    // webhook.test / webhook.ping : événements de vérification envoyés par le dashboard SasPay.
    if (event === "webhook.test" || event === "webhook.ping") {
      return Response.json({ ok: true, received: true });
    }

    const paymentId = typeof data.id === "string" ? data.id : "";
    if (!paymentId) {
      return Response.json({ ok: true, ignored: true });
    }

    if (!["transaction.success", "transaction.failed", "transaction.cancelled"].includes(event)) {
      return Response.json({ ok: true, ignored: true });
    }

    const checkoutSessionId =
      typeof data.checkout_session === "string" ? data.checkout_session.trim() : "";

    const columns = "id, amount, currency, status, saspay_payment_id, metadata";
    let intent: IntentRow | undefined;
    // 1) Transaction déjà associée à une intention (paiement softpay ou checkout déjà confirmé).
    {
      const rows = await query<IntentRow>(
        `SELECT ${columns} FROM billing_intents WHERE saspay_payment_id = $1 LIMIT 1`,
        [paymentId],
      );
      intent = rows[0];
    }
    // 2) Checkout hébergé : la session SasPay est stockée comme saspay_payment_id à la création.
    if (!intent && checkoutSessionId) {
      const rows = await query<IntentRow>(
        `SELECT ${columns} FROM billing_intents
          WHERE saspay_payment_id = $1 OR metadata->>'session_id' = $1
          LIMIT 1`,
        [checkoutSessionId],
      );
      intent = rows[0];
    }
    // 3) Repli : metadata.intent_id transmis à la création de la session, avec contrôle du lien de session.
    if (!intent && checkoutSessionId) {
      const dataMetadata =
        data.metadata && typeof data.metadata === "object"
          ? (data.metadata as Record<string, unknown>)
          : {};
      const metaIntentId = Number(dataMetadata.intent_id);
      if (Number.isSafeInteger(metaIntentId) && metaIntentId > 0) {
        const rows = await query<IntentRow>(
          `SELECT ${columns} FROM billing_intents
            WHERE id = $1
              AND metadata->>'flow' = 'checkout_session'
              AND (saspay_payment_id = $2 OR metadata->>'session_id' = $2)
            LIMIT 1`,
          [metaIntentId, checkoutSessionId],
        );
        intent = rows[0];
      }
    }

    // 4) Checkout hébergé sans session dans le payload (les webhooks transaction.* n'exposent que
    // l'id de transaction) : on retrouve la session en interrogeant les intentions en attente.
    if (!intent) {
      const candidates = await query<IntentRow>(
        `SELECT ${columns} FROM billing_intents
          WHERE metadata->>'flow' = 'checkout_session'
            AND status IN ('PENDING', 'CREATING')
          ORDER BY created_at DESC
          LIMIT 10`,
      );
      for (const candidate of candidates) {
        const metadata = parseMetadata(candidate.metadata);
        const sessionId =
          typeof metadata.session_id === "string" && metadata.session_id
            ? metadata.session_id
            : candidate.saspay_payment_id;
        if (!sessionId) continue;
        try {
          const session = await getCheckoutSessionStatus(sessionId);
          if (session.transactionId === paymentId) {
            intent = candidate;
            break;
          }
        } catch {
          // Session introuvable ou erreur ponctuelle : on passe à la suivante.
        }
      }
    }

    if (!intent) {
      return Response.json({ ok: true, ignored: true });
    }

    if (event === "transaction.failed") {
      await markIntentStatus(Number(intent.id), "FAILED");
      return Response.json({ ok: true });
    }
    if (event === "transaction.cancelled") {
      await markIntentStatus(Number(intent.id), "CANCELLED");
      return Response.json({ ok: true });
    }

    // transaction.success : ne jamais livrer sur la seule foi du webhook.
    // On revérifie toujours le statut réel côté SasPay.
    if (intent.status === "SUCCESS") {
      return Response.json({ ok: true, alreadyDelivered: true });
    }

    try {
      const verified = await verifySasPayPayment(paymentId);
      if (verified.status !== "SUCCESS") {
        // Paiement encore PENDING ou non confirmé : on répond 2xx (accusé reçu) sans activer.
        return Response.json({ ok: true, verifiedStatus: verified.status, activated: false });
      }
      const sameAmount = verified.requested_amount === intent.amount;
      const sameCurrency = verified.currency.toUpperCase() === intent.currency.toUpperCase();
      if (!sameAmount || !sameCurrency) {
        console.error("[billing-webhook] montant ou devise incohérent", {
          intentId: intent.id,
          expectedAmount: intent.amount,
          verifiedAmount: verified.requested_amount,
          expectedCurrency: intent.currency,
          verifiedCurrency: verified.currency,
        });
        return Response.json({ ok: true, activated: false, reason: "amount_mismatch" });
      }
      const metadata = parseMetadata(intent.metadata);
      if (metadata.flow === "checkout_session") {
        const sessionId =
          checkoutSessionId ||
          (typeof metadata.session_id === "string" && metadata.session_id ? metadata.session_id : "") ||
          (intent.saspay_payment_id && intent.saspay_payment_id !== paymentId
            ? intent.saspay_payment_id
            : "");
        // Référence désormais la transaction SasPay (et conserve l'id de session pour le suivi).
        await query(
          `UPDATE billing_intents
              SET saspay_payment_id = $2,
                  metadata = metadata || $3::jsonb,
                  updated_at = now()
            WHERE id = $1 AND status <> 'SUCCESS'`,
          [
            intent.id,
            paymentId,
            JSON.stringify({
              flow: "checkout_session",
              ...(sessionId ? { session_id: sessionId } : {}),
              transaction_id: paymentId,
            }),
          ],
        );
      }
      const activation = await activateSubscriptionFromIntent(Number(intent.id));
      return Response.json({ ok: true, activated: activation.activated });
    } catch (error) {
      // Erreur temporaire de vérification : 500 pour que SasPay retente la livraison.
      console.error("[billing-webhook] vérification impossible", error);
      return jsonError("Vérification du paiement temporairement indisponible.", 500);
    }
  } catch (error) {
    return serverError(error);
  }
}
