import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { query } from "@/lib/db";
import { isSasPayConfigured, retrySasPayPayment, SasPayError } from "@/lib/saspay";

type Context = { params: Promise<{ id: string }> };

type IntentRow = {
  id: number | string;
  user_id: string;
  saspay_payment_id: string | null;
  status: string;
};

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
    if (!intent.saspay_payment_id) {
      return jsonError("Aucun paiement SasPay associé à cette intention.", 409, { code: "no_payment" });
    }

    try {
      // Une clé d'idempotence par tentative de relance (réutilisée par le client SasPay en cas de 429).
      const payment = await retrySasPayPayment(intent.saspay_payment_id, randomUUID());
      const checkoutUrl = payment.checkout_url?.trim() || null;
      // Le statut réel est toujours reconfirmé par GET /payments/{id}/verify/ avant activation.
      await query(
        `UPDATE billing_intents
            SET status = 'PENDING', checkout_url = COALESCE($2, checkout_url), updated_at = now()
          WHERE id = $1`,
        [intentId, checkoutUrl],
      );
      return Response.json({
        intentId,
        paymentId: intent.saspay_payment_id,
        status: "PENDING",
        checkoutUrl,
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
