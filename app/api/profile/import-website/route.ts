import { jsonError, readJson, serverError } from "@/lib/api";
import { AiError, getAiBackend } from "@/lib/ai";
import { requireUserId } from "@/lib/auth/current-user";
import { consumeCounters, refundCounters } from "@/lib/billing-service";
import {
  enforceWebsiteImportRateLimit,
  extractWebsiteFieldsWithAi,
  fetchWebsiteForImport,
  hasImportableFields,
  normalizeWebsiteUrl,
  WebsiteImportError,
} from "@/lib/website-import";
import type { WebsiteImportFields, WebsiteImportResponse } from "@/lib/types";

/**
 * Pré-remplit la fiche entreprise à partir d'un site web.
 * - Lecture HTML directe (aucun Firecrawl, aucun crédit d'enrichissement).
 * - 1 crédit IA est consommé uniquement si l'analyse IA aboutit ; remboursé sinon.
 */
export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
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

    const site = await fetchWebsiteForImport(url);

    const localResponse = (notice: string | null): WebsiteImportResponse => ({
      fields: site.local,
      mode: "local",
      notice,
    });

    // Mode démo, site trop pauvre en texte : aucun appel IA, aucun crédit consommé.
    if (getAiBackend() === "demo" || !site.hasUsableContent) {
      if (!hasImportableFields(site.local)) {
        return jsonError(
          "Le site web n'a pas fourni assez de contenu exploitable (page vide ou rendue uniquement en JavaScript). Complétez la fiche manuellement.",
          422,
        );
      }
      return Response.json(
        localResponse(
          getAiBackend() === "demo"
            ? "L'IA n'est pas configurée : les informations détectées directement dans le HTML ont été reprises. Vérifiez-les avant d'enregistrer."
            : "Le site contient peu de texte exploitable : seules les informations détectées directement dans le HTML ont été reprises. Vérifiez-les avant d'enregistrer.",
        ),
      );
    }

    const consumed = await consumeCounters(userId, { aiCredits: 1 });

    let fields: WebsiteImportFields;
    let mode: "ia" | "local" = "ia";
    let notice: string | null = null;

    try {
      const aiFields = await extractWebsiteFieldsWithAi(site);
      if (!hasImportableFields(aiFields)) {
        throw new AiError("L'IA n'a trouvé aucune information exploitable sur ce site.");
      }
      fields = aiFields;
    } catch (error) {
      await refundCounters(userId, consumed.periodStart, { aiCredits: 1 });
      if (!(error instanceof AiError)) throw error;
      if (!hasImportableFields(site.local)) {
        return jsonError(
          `L'IA n'a pas pu analyser ce site : ${error.message} Aucun champ n'a pu être détecté automatiquement. Complétez la fiche manuellement.`,
          422,
        );
      }
      fields = site.local;
      mode = "local";
      notice = `L'IA n'a pas pu analyser ce site : ${error.message} Les informations détectées directement dans le HTML ont été reprises et le crédit IA n'a pas été consommé. Vérifiez-les avant d'enregistrer.`;
    }

    return Response.json({ fields, mode, notice } satisfies WebsiteImportResponse);
  } catch (error) {
    if (error instanceof WebsiteImportError) {
      return jsonError(error.message, error.status);
    }
    return serverError(error);
  }
}
