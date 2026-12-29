import { query } from "../db";
import { WHATSAPP_PROVIDERS, type WhatsAppProvider } from "../types";

/** E-mail admin par défaut : accès aux deux fournisseurs et sans condition d'offre. */
export const DEFAULT_WHATSAPP_ADMIN_EMAILS = ["paolanguiamba12@gmail.com"];

/**
 * Comptes sans aucun plafond ni décompte (abonnement, quotas, crédits IA, prospects,
 * recherches, plafonds WhatsApp). Uniquement le compte fondateur par défaut ;
 * surchargeable côté serveur via UNLIMITED_ACCOUNT_EMAILS.
 */
export const DEFAULT_UNLIMITED_ACCOUNT_EMAILS = ["paolanguiamba12@gmail.com"];

export function getUnlimitedAccountEmails(): string[] {
  const configured = (process.env.UNLIMITED_ACCOUNT_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_UNLIMITED_ACCOUNT_EMAILS;
}

export function isUnlimitedAccountEmail(emailInput: string | null | undefined): boolean {
  const email = (emailInput ?? "").trim().toLowerCase();
  return email.length > 0 && getUnlimitedAccountEmails().includes(email);
}

export function normalizeWhatsAppProvider(value: unknown): WhatsAppProvider | null {
  return typeof value === "string" && (WHATSAPP_PROVIDERS as readonly string[]).includes(value)
    ? (value as WhatsAppProvider)
    : null;
}

export function getWhatsAppAdminEmails(): string[] {
  const configured = (process.env.WHATSAPP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_WHATSAPP_ADMIN_EMAILS;
}

export function isWhatsAppAdminEmail(emailInput: string | null | undefined): boolean {
  const email = (emailInput ?? "").trim().toLowerCase();
  return email.length > 0 && getWhatsAppAdminEmails().includes(email);
}

export async function getWhatsAppUserEmail(userId: string): Promise<string> {
  const rows = await query<{ email: string | null }>(
    "SELECT email FROM app_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  return (rows[0]?.email ?? "").trim();
}

/** Vrai si l'utilisateur fait partie des administrateurs autorisés à utiliser l'agent WhatsApp. */
export async function isWhatsAppAdminUser(userId: string): Promise<boolean> {
  const email = await getWhatsAppUserEmail(userId);
  return isWhatsAppAdminEmail(email);
}

export type WhatsAppAccessContext = {
  email: string;
  isAdmin: boolean;
  provider: WhatsAppProvider;
  availableProviders: WhatsAppProvider[];
};

/**
 * Résout le fournisseur actif :
 * - administrateur (WHATSAPP_ADMIN_EMAILS) : WaaConnect ou Evolution, selon son choix enregistré
 *   (WaaConnect par défaut) ;
 * - tous les autres comptes : Evolution API uniquement.
 */
export async function getWhatsAppAccessContext(
  userId: string,
  storedProvider?: string | null,
): Promise<WhatsAppAccessContext> {
  const email = await getWhatsAppUserEmail(userId);
  const isAdmin = isWhatsAppAdminEmail(email);
  const availableProviders: WhatsAppProvider[] = isAdmin ? ["waaconnect", "evolution"] : ["evolution"];
  if (!isAdmin) {
    return { email, isAdmin, provider: "evolution", availableProviders };
  }
  let selected = normalizeWhatsAppProvider(storedProvider);
  if (!selected) {
    const rows = await query<{ provider: string | null }>(
      "SELECT provider FROM whatsapp_settings WHERE user_id = $1 LIMIT 1",
      [userId],
    );
    selected = normalizeWhatsAppProvider(rows[0]?.provider) ?? "waaconnect";
  }
  return { email, isAdmin, provider: selected, availableProviders };
}
