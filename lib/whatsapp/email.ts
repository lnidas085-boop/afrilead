/**
 * Envoi des e-mails d'alerte (leads chauds, rendez-vous) au responsable.
 * Fournisseur : Resend (API HTTP, sans dépendance). Si RESEND_API_KEY n'est
 * pas configuré, l'alerte reste disponible dans l'application et le statut
 * e-mail est marqué « ignoré » (aucune erreur bloquante).
 */
import { query } from "../db";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "AfriLead <onboarding@resend.dev>";
const EMAIL_TIMEOUT_MS = 10_000;

export function getResendApiKey(): string {
  return (process.env.RESEND_API_KEY ?? "").trim();
}

export function getAlertEmailFrom(): string {
  return (process.env.ALERT_EMAIL_FROM ?? "").trim() || DEFAULT_FROM;
}

export function isAlertEmailConfigured(): boolean {
  return getResendApiKey().length > 0;
}

export type AlertEmailResult =
  | { status: "sent" }
  | { status: "failed"; error: string }
  | { status: "skipped"; error: string };

export async function sendAlertEmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<AlertEmailResult> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    return {
      status: "skipped",
      error: "Alerte e-mail non activée pour ce compte — alerte disponible dans l'application.",
    };
  }
  if (!input.to.trim()) {
    return { status: "skipped", error: "Aucune adresse e-mail sur le compte." };
  }
  let response: Response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: getAlertEmailFrom(),
        to: [input.to.trim()],
        subject: input.subject.slice(0, 180),
        text: input.text.slice(0, 8000),
      }),
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "erreur réseau";
    return { status: "failed", error: `Envoi e-mail impossible : ${detail}` };
  }
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload.message === "string" && payload.message.trim()) {
        detail = payload.message.trim().slice(0, 300);
      }
    } catch {
      // Corps non JSON : on conserve le code HTTP.
    }
    console.error("[whatsapp] envoi e-mail d'alerte refusé :", detail);
    return { status: "failed", error: "L'e-mail d'alerte n'a pas pu être envoyé." };
  }
  return { status: "sent" };
}

/** Adresse e-mail du compte (app_users), destinataire des alertes par e-mail. */
export async function getAccountEmail(userId: string): Promise<string | null> {
  try {
    const rows = await query<{ email: string | null }>(
      "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
      [userId],
    );
    const email = rows[0]?.email?.trim() ?? "";
    return email || null;
  } catch {
    return null;
  }
}
