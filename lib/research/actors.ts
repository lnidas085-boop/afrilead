import type { ResearchBrief, ResearchSource } from "../types";

/**
 * Acteurs Apify utilisés pour chaque source et construction de leur entrée.
 * Les identifiants peuvent être surchargés dans .env.local (même format
 * d'entrée que les acteurs par défaut).
 */

export const DEFAULT_ACTORS: Record<ResearchSource, string> = {
  google_maps: "compass/crawler-google-places",
  web: "apify/google-search-scraper",
  facebook: "apify/facebook-search-scraper",
  linkedin: "eiv/linkedin-people-search-scraper",
};

const ACTOR_ENV_KEYS: Record<ResearchSource, string> = {
  google_maps: "APIFY_ACTOR_GOOGLE_MAPS",
  web: "APIFY_ACTOR_WEB",
  facebook: "APIFY_ACTOR_FACEBOOK",
  linkedin: "APIFY_ACTOR_LINKEDIN",
};

function normalizeActorId(raw: string | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (!/^[A-Za-z0-9_.-]+[/~][A-Za-z0-9_.-]+$/.test(value)) return null;
  return value.replace("~", "/");
}

export function getActorId(source: ResearchSource): string {
  return normalizeActorId(process.env[ACTOR_ENV_KEYS[source]]) ?? DEFAULT_ACTORS[source];
}

export function getActorIds(): Record<ResearchSource, string> {
  return {
    google_maps: getActorId("google_maps"),
    web: getActorId("web"),
    facebook: getActorId("facebook"),
    linkedin: getActorId("linkedin"),
  };
}

/** Termes de recherche principaux : secteur puis mots-clés, sans doublon. */
export function buildSearchTerms(brief: ResearchBrief): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [brief.sector, ...brief.keywords]) {
    const value = raw.replace(/\s+/g, " ").trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function clampLimit(brief: ResearchBrief): number {
  return Math.min(100, Math.max(1, Math.round(brief.maxResultsPerSource)));
}

export type ActorInputPlan = {
  actorId: string;
  input: Record<string, unknown>;
};

export function buildActorInput(source: ResearchSource, brief: ResearchBrief): ActorInputPlan {
  const actorId = getActorId(source);
  const limit = clampLimit(brief);

  if (source === "google_maps") {
    const terms = buildSearchTerms(brief).slice(0, 2);
    const perTerm = Math.max(1, Math.ceil(limit / Math.max(1, terms.length)));
    return {
      actorId,
      input: {
        searchStringsArray: terms,
        locationQuery: brief.location,
        maxCrawledPlacesPerSearch: perTerm,
        language: "fr",
        skipClosedPlaces: true,
      },
    };
  }

  if (source === "web") {
    const terms = buildSearchTerms(brief).slice(0, 2);
    const queries = terms.map((term) => `${term} ${brief.location} contact email`);
    const resultsPerPage = Math.min(10, Math.max(1, limit));
    return {
      actorId,
      input: {
        queries: queries.join("\n"),
        maxPagesPerQuery: 1,
        resultsPerPage,
        languageCode: "fr",
        countryCode: "fr",
        mobileResults: false,
      },
    };
  }

  if (source === "facebook") {
    return {
      actorId,
      input: {
        categories: buildSearchTerms(brief).slice(0, 3),
        locations: brief.location ? [brief.location] : [],
        searchType: "pages",
        resultsLimit: limit,
      },
    };
  }

  // LinkedIn : recherche de profils/entreprises publiques.
  return {
    actorId,
    input: {
      searchQueries: buildSearchTerms(brief).slice(0, 2),
      locations: brief.location ? [brief.location] : [],
      currentJobTitles: brief.targetRoles.slice(0, 6),
      maxItems: limit,
      maxItemsPerSearch: limit,
      onlyCurrentEmployees: false,
      onlyMatchingJobTitles: false,
      enrichProfiles: false,
    },
  };
}
