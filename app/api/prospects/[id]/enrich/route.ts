import { connection } from "next/server";
import { jsonError, parseId, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { consumeCounters, refundCounters } from "@/lib/billing-service";
import { enrichProspectFromWeb } from "@/lib/enrichment";
import { FirecrawlError, isFirecrawlConfigured } from "@/lib/firecrawl";
import { getProfile, getProspect, updateProspectDescription } from "@/lib/repo";
import { trackServerEvent } from "@/lib/analytics/server";

type Context = { params: Promise<{ id: string }> };

/**
 * Enrichit la fiche d'un prospect : recherche web Firecrawl + résumé des
 * activités enregistré dans `description`.
 */
export async function POST(_request: Request, { params }: Context) {
  await connection();
  try {
    const userId = await requireUserId();
    const id = parseId((await params).id);
    if (id === null) return jsonError("Identifiant invalide.");
    if (!isFirecrawlConfigured()) {
      return jsonError(
        "La recherche web n'est pas configurée : ajoutez la clé FIRECRAWL_API_KEY côté serveur.",
        503,
      );
    }
    const prospect = await getProspect(userId, id);
    if (!prospect) return jsonError("Prospect introuvable.", 404);
    const profile = await getProfile(userId);

    const consumed = await consumeCounters(userId, { enrichments: 1, aiCredits: 2 });
    let result;
    try {
      try {
        result = await enrichProspectFromWeb(prospect, profile);
      } catch (error) {
        if (error instanceof FirecrawlError) {
          await refundCounters(userId, consumed.periodStart, { enrichments: 1, aiCredits: 2 });
          return jsonError(error.message, 502);
        }
        throw error;
      }

      const updated = await updateProspectDescription(userId, id, result.description);
      if (!updated) {
        await refundCounters(userId, consumed.periodStart, { enrichments: 1, aiCredits: 2 });
        return jsonError("Prospect introuvable.", 404);
      }
      await trackServerEvent(userId, "enrichment_completed", {
        sources: result.sources.length,
        mode: result.generatedBy,
      });
      return Response.json({
        prospect: updated,
        sources: result.sources,
        generatedBy: result.generatedBy,
        notice: result.notice,
      });
    } catch (error) {
      await refundCounters(userId, consumed.periodStart, { enrichments: 1, aiCredits: 2 });
      throw error;
    }
  } catch (error) {
    return serverError(error);
  }
}
