import { connection } from "next/server";
import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { activateSubscriptionFromIntent, getBillingSummary, markIntentStatus } from "@/lib/billing-service";
import { query } from "@/lib/db";
import {
  getCheckoutSessionStatus,
  SasPayError,
  verifySasPayPayment,
  type VerifiedPayment,
} from "@/lib/saspay";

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
  checkout_url: string | null;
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

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const parsedIntentId = parseId((await params).id);
    if (parsedIntentId === null) return jsonError("Identifiant invalide.");
    const intentId: number = parsedIntentId;
    const rows = await query<IntentRow>(
      "SELECT * FROM billing_intents WHERE id = $1 AND user_id = $2 LIMIT 1",
      [intentId, userId],
    );
    const intent = rows[0];
    if (!intent) return jsonError("Paiement introuvable.", 404);

    if (intent.status === "SUCCESS") {
      return Response.json({
        intentId,
        paymentId: intent.saspay_payment_id,
        status: "SUCCESS",
        activated: true,
        billing: await getBillingSummary(userId),
      });
    }
    if (!intent.saspay_payment_id) {
      return Response.json({
        intentId,
        paymentId: null,
        status: intent.status,
        checkoutUrl: intent.checkout_url,
      });
    }

    const metadata = parseMetadata(intent.metadata);
    const isCheckoutSession = metadata.flow === "checkout_session";

    async function confirmVerifiedPayment(verified: VerifiedPayment, paymentId: string, sessionId?: string) {
      const sameAmount = verified.requested_amount === intent.amount;
      const sameCurrency = verified.currency.toUpperCase() === intent.currency.toUpperCase();
      if (!sameAmount || !sameCurrency) {
        console.error("[billing] montant ou devise vérifié différent de l'intention", {
          intentId,
          expectedAmount: intent.amount,
          verifiedAmount: verified.requested_amount,
          expectedCurrency: intent.currency,
          verifiedCurrency: verified.currency,
        });
        return jsonError(
          "Le paiement vérifié ne correspond pas au montant de l'offre. Contactez le support avant toute activation.",
          409,
          { code: "amount_mismatch" },
        );
      }
      if (isCheckoutSession) {
        // On garde l'identifiant de session dans metadata et on enregistre l'id de transaction
        // pour que l'abonnement référence le paiement SasPay.
        await query(
          `UPDATE billing_intents
              SET saspay_payment_id = $2,
                  metadata = metadata || $3::jsonb,
                  updated_at = now()
            WHERE id = $1 AND status <> 'SUCCESS'`,
          [
            intentId,
            paymentId,
            JSON.stringify({ flow: "checkout_session", session_id: sessionId ?? null, transaction_id: paymentId }),
          ],
        );
      }
      const activation = await activateSubscriptionFromIntent(intentId);
      return Response.json({
        intentId,
        paymentId,
        ...(sessionId ? { sessionId } : {}),
        status: "SUCCESS",
        activated: activation.activated,
        billing: await getBillingSummary(userId),
      });
    }

    if (isCheckoutSession) {
      const sessionId =
        typeof metadata.session_id === "string" && metadata.session_id
          ? metadata.session_id
          : intent.saspay_payment_id;
      if (!sessionId) return jsonError("Paiement introuvable.", 404);
      try {
        const session = await getCheckoutSessionStatus(sessionId);
        if (session.status === "PAID") {
          if (!session.transactionId) {
            return Response.json({
              intentId,
              paymentId: sessionId,
              sessionId,
              status: "PENDING",
              checkoutUrl: intent.checkout_url,
            });
          }
          const verified = await verifySasPayPayment(session.transactionId);
          if (verified.status === "SUCCESS") {
            return await confirmVerifiedPayment(verified, session.transactionId, sessionId);
          }
          if (verified.status === "FAILED" || verified.status === "CANCELLED") {
            await markIntentStatus(intentId, verified.status === "FAILED" ? "FAILED" : "CANCELLED");
            return Response.json({
              intentId,
              paymentId: session.transactionId,
              sessionId,
              status: verified.status,
              checkoutUrl: intent.checkout_url,
              failureReason: verified.failure_reason,
              billing: await getBillingSummary(userId),
            });
          }
          return Response.json({
            intentId,
            paymentId: session.transactionId,
            sessionId,
            status: "PENDING",
            checkoutUrl: intent.checkout_url,
          });
        }
        if (session.status === "CANCELLED") {
          await markIntentStatus(intentId, "CANCELLED");
          return Response.json({
            intentId,
            paymentId: sessionId,
            sessionId,
            status: "CANCELLED",
            checkoutUrl: intent.checkout_url,
            billing: await getBillingSummary(userId),
          });
        }
        if (session.status === "EXPIRED") {
          await markIntentStatus(intentId, "FAILED");
          return Response.json({
            intentId,
            paymentId: sessionId,
            sessionId,
            status: "FAILED",
            checkoutUrl: intent.checkout_url,
            failureReason: "La session de paiement a expiré. Relancez le paiement pour obtenir une nouvelle page de paiement.",
            billing: await getBillingSummary(userId),
          });
        }
        return Response.json({
          intentId,
          paymentId: sessionId,
          sessionId,
          status: "PENDING",
          checkoutUrl: intent.checkout_url,
        });
      } catch (error) {
        if (error instanceof SasPayError) {
          if (error.status === 404) {
            await markIntentStatus(intentId, "FAILED");
            return Response.json({
              intentId,
              paymentId: sessionId,
              sessionId,
              status: "FAILED",
              checkoutUrl: intent.checkout_url,
              failureReason: "Session de paiement introuvable chez SasPay. Relancez le paiement.",
              error: error.message,
              billing: await getBillingSummary(userId),
            });
          }
          return jsonError(error.message, error.status === 429 ? 429 : 502, { code: error.code });
        }
        throw error;
      }
    }

    // Ancien flux softpay (intentions créées avant le checkout hébergé) : conservé pour compatibilité.
    try {
      const verified = await verifySasPayPayment(intent.saspay_payment_id);
      const status = verified.status;

      if (status === "SUCCESS") {
        return await confirmVerifiedPayment(verified, intent.saspay_payment_id);
      }

      if (status === "FAILED") await markIntentStatus(intentId, "FAILED");
      else if (status === "CANCELLED") await markIntentStatus(intentId, "CANCELLED");

      return Response.json({
        intentId,
        paymentId: intent.saspay_payment_id,
        status: ["PENDING", "FAILED", "CANCELLED"].includes(status) ? status : "PENDING",
        checkoutUrl: intent.checkout_url,
        failureReason: status === "FAILED" ? verified.failure_reason : null,
        billing: status === "PENDING" ? undefined : await getBillingSummary(userId),
      });
    } catch (error) {
      if (error instanceof SasPayError) {
        if (error.status === 404) {
          await markIntentStatus(intentId, "FAILED");
          return Response.json({
            intentId,
            paymentId: intent.saspay_payment_id,
            status: "FAILED",
            error: error.message,
          });
        }
        return jsonError(error.message, error.status === 429 ? 429 : 502, { code: error.code });
      }
      throw error;
    }
  } catch (error) {
    return serverError(error);
  }
}
