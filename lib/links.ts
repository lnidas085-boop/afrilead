import { normalizePhone } from "./phone";

/** Longueur maximale prudente d'un lien mailto (au-delà, certains clients mail tronquent). */
export const MAILTO_SAFE_LENGTH = 1800;

export function buildMailto(to: string, subject: string, body: string): string {
  const address = (to ?? "").trim();
  const params: string[] = [];
  if (subject.trim()) params.push("subject=" + encodeURIComponent(subject));
  if (body.trim()) params.push("body=" + encodeURIComponent(body));
  return "mailto:" + encodeURIComponent(address) + (params.length ? "?" + params.join("&") : "");
}

export type WhatsAppLinkResult =
  | { ok: true; url: string; normalized: string }
  | { ok: false; reason: string };

export function buildWhatsAppLink(
  phone: string,
  message: string,
  countryCode: string,
): WhatsAppLinkResult {
  if (!phone.trim()) {
    return { ok: false, reason: "Aucun numéro de téléphone renseigné pour ce prospect." };
  }
  const normalized = normalizePhone(phone, countryCode);
  if (!normalized) {
    return {
      ok: false,
      reason:
        "Numéro de téléphone invalide ou non reconnu. Vérifiez le numéro ou l'indicatif pays dans le profil.",
    };
  }
  const url = "https://wa.me/" + normalized + "?text=" + encodeURIComponent(message.trim());
  return { ok: true, url, normalized };
}

export function isValidEmail(email: string): boolean {
  const value = (email ?? "").trim();
  if (!value) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}
