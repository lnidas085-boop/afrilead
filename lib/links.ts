import { normalizePhone } from "./phone";

/** Longueur maximale prudente d'un lien mailto (au-delà, certains clients mail tronquent). */
export const MAILTO_SAFE_LENGTH = 1800;

export function buildMailto(to: string, subject: string, body: string): string {
  // L'adresse ne doit PAS être encodée : "mailto:nom%40domaine.com" n'est pas
  // reconnu par la plupart des clients mail (Windows notamment), qui ne réagissent pas au clic.
  const address = (to ?? "").trim();
  const params: string[] = [];
  const cleanSubject = subject.replace(/[\r\n]+/g, " ").trim();
  const cleanBody = body.replace(/\r?\n/g, "\r\n");
  if (cleanSubject) params.push("subject=" + encodeURIComponent(cleanSubject));
  if (cleanBody.trim()) params.push("body=" + encodeURIComponent(cleanBody));
  return "mailto:" + address + (params.length ? "?" + params.join("&") : "");
}

/** Lien de secours vers la rédaction Gmail web (si aucune messagerie par défaut n'est configurée). */
export function buildGmailComposeUrl(to: string, subject: string, body: string): string {
  const params = new URLSearchParams();
  params.set("view", "cm");
  params.set("fs", "1");
  if ((to ?? "").trim()) params.set("to", to.trim());
  if (subject.trim()) params.set("su", subject.trim());
  if (body.trim()) params.set("body", body);
  return "https://mail.google.com/mail/?" + params.toString();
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
