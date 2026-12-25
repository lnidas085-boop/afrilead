import type { TenderNotice, TenderSearchResponse } from "./types";
import {
  ApifyError,
  getApifyDatasetItems,
  getApifyActorRun,
  isApifyConfigured,
  startApifyActorRun,
} from "@/lib/research/apify";

export class SocialTenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SocialTenderError";
  }
}

export type SocialSearchParams = {
  domaine: string;
  ville?: string;
  page: number;
  limit: number;
};

const FACEBOOK_ACTOR = "automation-lab/facebook-public-post-keyword-search-scraper";
const LINKEDIN_ACTOR = "automation-lab/linkedin-public-post-search-scraper";

function actorFor(source: "FACEBOOK" | "LINKEDIN"): string {
  const envKey = source === "FACEBOOK" ? "APIFY_ACTOR_FACEBOOK_TENDERS" : "APIFY_ACTOR_LINKEDIN_TENDERS";
  const override = (process.env[envKey] ?? "").trim();
  return override || (source === "FACEBOOK" ? FACEBOOK_ACTOR : LINKEDIN_ACTOR);
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const result = value.replace(/\s+/g, " ").trim();
  return result || null;
}

function firstText(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
}

function nestedText(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") {
      const found = text(value);
      if (found) return found;
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const found = firstText(obj, ["name", "text", "title", "location", "city", "country"]);
      if (found) return found;
    }
  }
  return null;
}

function normalizeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizeSocialRecord(record: unknown, source: "FACEBOOK" | "LINKEDIN", domaine: string): TenderNotice | null {
  if (!record || typeof record !== "object") return null;
  const row = record as Record<string, unknown>;

  const lien = normalizeUrl(
    firstText(row, ["postUrl", "postURL", "url", "link", "permalink", "permalinkUrl", "facebookUrl", "linkedinUrl"]),
  );
  const postText = firstText(row, ["text", "postText", "description", "caption", "title", "headline", "message", "body"]);
  const author = nestedText(row, ["author", "page", "profile", "company", "pageName", "profileName", "authorName", "name", "username"]);
  const date = firstText(row, ["publishedAt", "publishedDate", "postDate", "date", "postedAt", "postedDate", "datePosted", "time"]);
  const location = nestedText(row, ["location", "city", "country", "authorLocation", "place"]);
  const id = firstText(row, ["postId", "id", "urn", "activityUrn", "post_id"]);

  if (!lien && !postText) return null;
  const fallbackId = lien ? `${source}:${lien}` : `${source}:${postText?.slice(0, 120) ?? "publication"}`;

  return {
    id: id ? `${source}:${id}` : fallbackId,
    objet: postText,
    organisme: author,
    dateLimite: null,
    budget: null,
    piecesDemandees: null,
    caution: null,
    prixDossier: null,
    lienOriginal: lien,
    ville: location,
    departement: null,
    famille: domaine,
    familleLibelle: domaine,
    typeMarche: "Publication sociale",
    procedure: "Non officielle — vérifier sur un portail institutionnel",
    dateParution: date,
    source,
  };
}

async function waitForRun(runId: string, timeoutSeconds: number): Promise<{ datasetId: string | null }> {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    const info = await getApifyActorRun(runId);
    if (info.status === "SUCCEEDED") return { datasetId: info.datasetId };
    if (["FAILED", "ABORTED", "TIMED-OUT"].includes(info.status)) {
      throw new SocialTenderError("Un acteur de recherche sociale a échoué ou a été interrompu.");
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new SocialTenderError("La recherche sociale dépasse le délai d'attente configuré. Réessayez avec moins de résultats.");
}

async function runSocialSource(source: "FACEBOOK" | "LINKEDIN", domaine: string, ville: string, limit: number): Promise<unknown[]> {
  const query = [domaine, ville].filter(Boolean).join(" ").trim();
  const actorId = actorFor(source);

  let started;
  try {
    if (source === "FACEBOOK") {
      started = await startApifyActorRun(actorId, {
        searchQueries: [query],
        sortBy: "recent",
        maxPostsPerQuery: Math.min(100, limit),
        maxItems: limit,
        postSource: "pages_and_profiles",
        mustContainQuery: false,
        proxyConfiguration: { useApifyProxy: true, apifyProxyGroups: ["SHADER"] },
      });
    } else {
      started = await startApifyActorRun(actorId, {
        searchQueries: [query],
        datePosted: "past-year",
        sortBy: "date",
        maxPostsPerQuery: Math.min(500, limit),
        maxPostsTotal: limit,
        region: "fr-fr",
        includeComments: false,
      });
    }
  } catch (error) {
    if (error instanceof ApifyError) throw new SocialTenderError(error.message);
    throw error;
  }

  const finished = await waitForRun(started.runId, 120);
  const datasetId = finished.datasetId ?? started.datasetId;
  if (!datasetId) return [];
  return getApifyDatasetItems(datasetId, limit);
}

export async function searchSocial(params: SocialSearchParams): Promise<TenderSearchResponse> {
  if (!isApifyConfigured()) {
    throw new SocialTenderError("La recherche sociale n'est pas configurée : le jeton APIFY_TOKEN est absent côté serveur.");
  }

  const page = Math.max(1, Math.floor(params.page));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit)));
  const ville = (params.ville ?? "").replace(/\s+/g, " ").trim();

  const [facebookRows, linkedinRows] = await Promise.all([
    runSocialSource("FACEBOOK", params.domaine, ville, limit).catch(() => []),
    runSocialSource("LINKEDIN", params.domaine, ville, limit).catch(() => []),
  ]);

  const mixed = [
    ...facebookRows.map((row) => normalizeSocialRecord(row, "FACEBOOK", params.domaine)),
    ...linkedinRows.map((row) => normalizeSocialRecord(row, "LINKEDIN", params.domaine)),
  ].filter((item): item is TenderNotice => item !== null);

  const unique = new Map<string, TenderNotice>();
  for (const item of mixed) {
    const key = item.lienOriginal
      ? item.lienOriginal.replace(/[?#].*$/, "")
      : `${item.source}:${item.objet ?? ""}:${item.organisme ?? ""}`;
    if (!unique.has(key)) unique.set(key, item);
  }

  const items = [...unique.values()].sort((a, b) => {
    const ad = a.dateParution ? Date.parse(a.dateParution) : 0;
    const bd = b.dateParution ? Date.parse(b.dateParution) : 0;
    return (Number.isFinite(bd) ? bd : 0) - (Number.isFinite(ad) ? ad : 0);
  });
  const offset = (page - 1) * limit;

  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    page,
    limit,
    source: "SOCIAL",
    sourceUrl: "https://www.facebook.com/",
    query: { domaine: params.domaine, ville, pays: "Réseaux sociaux" },
    warning: "Publications sociales non officielles : ces résultats peuvent annoncer ou commenter un marché sans être un avis institutionnel vérifié. Vérifiez toujours le document officiel, l'organisme et la date limite sur le portail public.",
  };
}
