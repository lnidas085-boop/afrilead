/**
 * Normalise un numéro de téléphone vers le format international sans "+"
 * attendu par wa.me (ex. 0612345678 + indicatif 33 -> 33612345678).
 * Retourne null si le numéro ne peut pas être interprété de façon fiable.
 */
export function normalizePhone(raw: string, countryCode: string): string | null {
  const cc = countryCode.replace(/\D/g, "") || "33";
  const value = (raw ?? "").trim();
  if (!value) return null;

  const plusPrefix = value.startsWith("+");
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;

  let result: string;

  if (plusPrefix) {
    result = digits;
  } else if (digits.startsWith("00")) {
    result = digits.slice(2);
  } else if (digits.startsWith("0")) {
    result = cc + digits.slice(1);
  } else if (digits.startsWith(cc) && digits.length >= cc.length + 8) {
    result = digits;
  } else if (digits.length === 9) {
    result = cc + digits;
  } else {
    result = digits;
  }

  if (!/^\d{8,15}$/.test(result)) return null;
  if (result.startsWith("0")) return null;
  return result;
}

/**
 * Compare deux numéros en ignorant un éventuel suffixe de session fournisseur
 * (ex. « 237655740092:3 » côté WaaConnect / Evolution).
 */
export function samePhoneNumber(a: string, b: string, countryCode: string): boolean {
  const strip = (value: string) => (value ?? "").split(":")[0] ?? value ?? "";
  const left = normalizePhone(strip(a), countryCode);
  const right = normalizePhone(strip(b), countryCode);
  if (left && right) return left === right;
  const leftDigits = strip(a).replace(/\D/g, "");
  const rightDigits = strip(b).replace(/\D/g, "");
  return leftDigits.length > 0 && leftDigits === rightDigits;
}

/** Clé de comparaison pour repérer des doublons (numéro normalisé ou chiffres bruts). */
export function phoneKey(raw: string, countryCode: string): string {
  const normalized = normalizePhone(raw, countryCode);
  if (normalized) return normalized;
  return (raw ?? "").replace(/\D/g, "");
}

/** Formate un numéro normalisé pour l'affichage (ex. +33 6 12 34 56 78). */
export function formatInternational(normalized: string): string {
  if (!normalized) return "";
  return "+" + normalized;
}
