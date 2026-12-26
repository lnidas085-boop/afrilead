import { jsonError, serverError } from "@/lib/api";
import { activateSubscriptionFromIntent, markIntentStatus } from "@/lib/billing-service";
import { query } from "@/lib/db";
import { verifySasPayPayment, verifySasPayWebhook } from "@/lib/saspay";

type IntentRow = {
  id: number | string;
  amount: string;
  currency: string;
  status: string;
  saspay_payment_id: string | null;
};

type WebhookPayload = {
  event?: unknown;
  data?: Record<string, unknown> | null;
};

// Journal temporaire de diagnostic (sonde du dashboard SasPay).
async function logWebhookProbe(request: Request, rawBody: string, outcome: string) {
  try {
    const interesting: Record<string, string> = {};
    for (const name of [
      "x-webhook-signature",
      "x-webhook-timestamp",
      "x-webhook-event",
      "content-type",
      "user-agent",
    ]) {
      const value = request.headers.get(name);
      if (value) interesting[name] = value.slice(0, 300);
    }
    await query(
      "INSERT INTO webhook_probe_log (method, headers, body, outcome) VALUES ($1, $2::jsonb, $3, $4)",
      [request.method, JSON.stringify(interesting), rawBody.slice(0, 2000), outcome],
    );
  } catch {
    // diagnostic uniquement : ne jamais bloquer le webhook
  }
}

export async function GET(request: Request) {
  await logWebhookProbe(request, "", "ok:get");
  return Response.json({ ok: true, endpoint: "afrilead-saspay-webhook" });
}

export async function HEAD(request: Request) {
  await logWebhookProbe(request, "", "ok:head");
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
    await logWebhookProbe(request, rawBody, verification.ok ? "ok" : `rejected:${verification.reason}`);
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

    if (event === "webhook.test") {
      return Response.json({ ok: true, received: true });
    }

    const paymentId = typeof data.id === "string" ? data.id : "";
    if (!paymentId) {
      return Response.json({ ok: true, ignored: true });
    }

    if (!["transaction.success", "transaction.failed", "transaction.cancelled"].includes(event)) {
      return Response.json({ ok: true, ignored: true });
    }

    const rows = await query<IntentRow>(
      "SELECT id, amount, currency, status, saspay_payment_id FROM billing_intents WHERE saspay_payment_id = $1 LIMIT 1",
      [paymentId],
    );
    const intent = rows[0];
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
