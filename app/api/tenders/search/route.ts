import { connection } from "next/server";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { assertJ360SearchAllowed, refundCounters } from "@/lib/billing-service";
import { BoampError, searchBoamp } from "@/lib/tenders/boamp";
import { J360Error, searchJ360 } from "@/lib/tenders/j360";
import { searchSocial, SocialTenderError } from "@/lib/tenders/social";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function parsePositiveInt(raw: string | null, fallback: number): number | null {
  if (raw === null || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 1) return null;
  return value;
}

export async function GET(request: Request) {
  await connection();

  let consumedJ360: { periodStart: string } | null = null;
  let queryUserId: string | null = null;
  try {
    const userId = await requireUserId();
    queryUserId = userId;
    const url = new URL(request.url);
    const domaine = (url.searchParams.get("domaine") ?? "").replace(/\s+/g, " ").trim();
    const ville = (url.searchParams.get("ville") ?? "").replace(/\s+/g, " ").trim();
    const paysRaw = (url.searchParams.get("pays") ?? "France").trim();
    const pays = paysRaw === "Cameroun" || paysRaw === "Afrique" || paysRaw === "Réseaux sociaux"
      ? paysRaw
      : "France";

    if (domaine.length < 2) {
      return jsonError("Le domaine est obligatoire (au moins 2 caractères), par exemple « travaux » ou « nettoyage ».", 400);
    }
    if (domaine.length > 80) {
      return jsonError("Le domaine est trop long (80 caractères maximum).", 400);
    }
    if (ville.length > 60) {
      return jsonError("Le nom de ville est trop long (60 caractères maximum).", 400);
    }

    const page = parsePositiveInt(url.searchParams.get("page"), 1);
    if (page === null) return jsonError("Numéro de page invalide.", 400);
    if (page > 500) return jsonError("Trop de pages demandées : affinez votre recherche.", 400);

    const limitParam = parsePositiveInt(url.searchParams.get("limit"), DEFAULT_LIMIT);
    if (limitParam === null) return jsonError("Nombre de résultats par page invalide.", 400);
    const limit = Math.min(MAX_LIMIT, limitParam);

    if (pays === "Cameroun" || pays === "Afrique") {
      consumedJ360 = await assertJ360SearchAllowed(userId, page);
    }
    const result = pays === "France"
      ? await searchBoamp({ domaine, ville, page, limit })
      : pays === "Réseaux sociaux"
        ? await searchSocial({ domaine, ville, page, limit })
        : await searchJ360({ domaine, ville, pays, page, limit });
    return Response.json(result);
  } catch (error) {
    if (consumedJ360 && queryUserId) {
      await refundCounters(queryUserId, consumedJ360.periodStart, { j360Searches: 1 }).catch(() => {});
    }
    if (error instanceof BoampError || error instanceof J360Error || error instanceof SocialTenderError) {
      return jsonError(error.message, 502);
    }
    return serverError(error);
  }
}
