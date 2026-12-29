import { jsonError, readJson, serverError } from "@/lib/api";
import { AiError } from "@/lib/ai";
import { requireUserId } from "@/lib/auth/current-user";
import { consumeCounters, refundCounters } from "@/lib/billing-service";
import { getProfile } from "@/lib/repo";
import { fetchUrlContent } from "@/lib/vitrine/knowledge";
import {
  extractVitrineFieldsFromText,
  hasVitrineImportableFields,
  normalizeWebsiteUrl,
} from "@/lib/vitrine/import";
import { enforceWebsiteImportRateLimit, WebsiteImportError } from "@/lib/website-import";

export const maxDuration = 60;

/**
 * Pré-remplit les informations de la vitrine à partir d'un site web.
 * - Lecture de la page via fetchUrlContent (Firecrawl en secours pour les sites JavaScript).
 * - 1 crédit IA est consommé uniquement si l'analyse IA aboutit ; remboursé sinon.
 * - Rien n'est enregistré : les champs sont renvoyés au formulaire pour relecture.
 */
export async function POST(request: Request) {
  let userId = "";
  let consumed: Awaited<ReturnType<typeof consumeCounters>> | null = null;
  try {
    userId = await requireUserId();
    const body = await readJson(request);
    if (!body.ok) return jsonError("Requête invalide.");

    const rawUrl =
      body.data && typeof body.data === "object" && "url" in body.data
        ? (body.data as { url?: unknown }).url
        : undefined;
    if (typeof rawUrl !== "string" || !rawUrl.trim()) {
      return jsonError("Renseignez l'adresse du site web.");
    }

    const url = normalizeWebsiteUrl(rawUrl);
    enforceWebsiteImportRateLimit(userId, url.href);

    let text = "";
    try {
      text = await fetchUrlContent(url.href);
    } catch (error) {
      return jsonError(
        error instanceof Error ? error.message : "Impossible de lire ce site web.",
        422,
      );
    }
    if (text.trim().length < 40) {
      return jsonError("Le site web ne contient pas assez de texte exploitable.", 422);
    }

    consumed = await consumeCounters(userId, { aiCredits: 1 });

    let fields;
    let notice: string | null = null;
    try {
      const profile = await getProfile(userId);
      fields = await extractVitrineFieldsFromText(text, url.href, profile.countryCode);
      if (!hasVitrineImportableFields(fields)) {
        throw new AiError("L'IA n'a trouvé aucune information exploitable sur ce site.");
      }
    } catch (error) {
      await refundCounters(userId, consumed.periodStart, { aiCredits: 1 });
      consumed = null;
      if (!(error instanceof AiError)) throw error;
      return jsonError(
        `L'IA n'a pas pu analyser ce site : ${error.message} Le crédit IA n'a pas été consommé. Complétez les champs manuellement.`,
        422,
      );
    }

    return Response.json({ fields, notice });
  } catch (error) {
    if (consumed && userId) {
      await refundCounters(userId, consumed.periodStart, { aiCredits: 1 });
    }
    if (error instanceof WebsiteImportError) {
      return jsonError(error.message, error.status);
    }
    return serverError(error);
  }
}
