import { connection } from "next/server";
import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { activateSubscriptionFromIntent, getBillingSummary, markIntentStatus } from "@/lib/billing-service";
import { query } from "@/lib/db";
import { SasPayError, verifySasPayPayment } from "@/lib/saspay";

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
};

export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const intentId = parseId((await params).id);
    if (intentId === null) return jsonError("Identifiant invalide.");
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

    try {
      const verified = await verifySasPayPayment(intent.saspay_payment_id);
      const status = verified.status;

      if (status === "SUCCESS") {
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
        const activation = await activateSubscriptionFromIntent(intentId);
        return Response.json({
          intentId,
          paymentId: intent.saspay_payment_id,
          status: "SUCCESS",
          activated: activation.activated,
          billing: await getBillingSummary(userId),
        });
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
