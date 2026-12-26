/**
 * Client Firecrawl (côté serveur uniquement).
 * Sert à la recherche web pour enrichir la fiche d'un prospect (résumé de ses
 * activités) et à la lecture des résultats publics d'appels d'offres J360
 * (le site J360 bloque les requêtes serveur directes).
 */

export class FirecrawlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirecrawlError";
  }
}

export type FirecrawlSearchResult = {
  title: string;
  url: string;
  description: string;
  markdown: string;
};

export type FirecrawlScrapeResult = {
  url: string;
  markdown: string;
  html: string;
};

const DEFAULT_BASE_URL = "https://api.firecrawl.dev/v2";

function getApiKey(): string {
  return (process.env.FIRECRAWL_API_KEY ?? "").trim();
}

export function isFirecrawlConfigured(): boolean {
  return getApiKey().length > 0;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Indicatif téléphonique (profil) → code pays ISO pour la recherche Firecrawl. */
const COUNTRY_BY_DIAL_CODE: Record<string, string> = {
  "213": "DZ",
  "216": "TN",
  "218": "LY",
  "221": "SN",
  "223": "ML",
  "225": "CI",
  "226": "BF",
  "227": "NE",
  "228": "TG",
  "229": "BJ",
  "230": "MU",
  "233": "GH",
  "234": "NG",
  "235": "TD",
  "236": "CF",
  "237": "CM",
  "240": "GQ",
  "241": "GA",
  "242": "CG",
  "243": "CD",
  "244": "AO",
  "250": "RW",
  "257": "BI",
  "32": "BE",
  "33": "FR",
  "41": "CH",
  "1": "US",
  "44": "GB",
};

export function firecrawlCountryCode(dialCode: string | undefined): string | undefined {
  const clean = (dialCode ?? "").replace(/\D+/g, "");
  return clean ? COUNTRY_BY_DIAL_CODE[clean] : undefined;
}

function extractResults(payload: unknown): FirecrawlSearchResult[] {
  const root = payload as { data?: unknown } | null;
  const data = root?.data;
  const rawList: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { web?: unknown })?.web)
      ? ((data as { web: unknown[] }).web)
      : [];
  const results: FirecrawlSearchResult[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const url = typeof record.url === "string" ? record.url.trim() : "";
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const description =
      typeof record.description === "string"
        ? record.description.trim()
        : typeof record.snippet === "string"
          ? record.snippet.trim()
          : "";
    const markdown = typeof record.markdown === "string" ? record.markdown : "";
    if (!url && !title && !description && !markdown) continue;
    results.push({ title, url, description, markdown });
  }
  return results;
}

function providerErrorMessage(status: number, body: string): string {
  if (status === 401 || status === 403) {
    return "Firecrawl a refusé la clé API. Vérifiez la clé configurée côté serveur.";
  }
  if (status === 402 || status === 429) {
    return "Firecrawl : quota ou crédits insuffisants pour le moment. Réessayez plus tard.";
  }
  if (status >= 500) {
    return "Firecrawl rencontre une erreur temporaire. Réessayez dans un instant.";
  }
  let detail = "";
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === "string") detail = parsed.error;
    else if (typeof parsed.message === "string") detail = parsed.message;
  } catch {
    detail = body;
  }
  detail = detail.replace(/\s+/g, " ").trim().slice(0, 200);
  return `La recherche web Firecrawl a échoué (HTTP ${status})${detail ? " : " + detail : "."}`;
}

/** Recherche web Firecrawl avec contenu Markdown des pages (v2 /search). */
export async function firecrawlSearch(
  query: string,
  options: { limit?: number; country?: string; timeoutMs?: number } = {},
): Promise<FirecrawlSearchResult[]> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new FirecrawlError(
      "La recherche web n'est pas configurée : ajoutez la clé FIRECRAWL_API_KEY côté serveur.",
    );
  }
  const baseUrl = trimSlash((process.env.FIRECRAWL_BASE_URL ?? "").trim() || DEFAULT_BASE_URL);
  const limit = Math.min(Math.max(options.limit ?? 4, 1), 10);
  const timeoutMs = options.timeoutMs ?? 45_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body: Record<string, unknown> = {
      query: query.slice(0, 500),
      limit,
      timeout: Math.max(timeoutMs - 2_000, 5_000),
      highlights: { maxCharacters: 1200 },
      scrapeOptions: { formats: [{ type: "markdown" }] },
    };
    if (options.country) body.country = options.country;

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/search`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FirecrawlError("La recherche web a dépassé le temps imparti. Réessayez.");
      }
      throw new FirecrawlError("Impossible de joindre Firecrawl pour le moment. Réessayez.");
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new FirecrawlError(providerErrorMessage(response.status, text));
    }
    const payload = await response.json().catch(() => null);
    return extractResults(payload);
  } finally {
    clearTimeout(timer);
  }
}

/** Lit une page publique avec Firecrawl (v2 /scrape), au format HTML et Markdown. */
export async function firecrawlScrape(
  url: string,
  options: { timeoutMs?: number; waitForMs?: number; maxAgeMs?: number } = {},
): Promise<FirecrawlScrapeResult> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new FirecrawlError(
      "La lecture web n'est pas configurée : ajoutez la clé FIRECRAWL_API_KEY côté serveur.",
    );
  }
  const baseUrl = trimSlash((process.env.FIRECRAWL_BASE_URL ?? "").trim() || DEFAULT_BASE_URL);
  const timeoutMs = options.timeoutMs ?? 55_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body: Record<string, unknown> = {
      url,
      formats: ["html", "markdown"],
      onlyMainContent: true,
      waitFor: options.waitForMs ?? 1_200,
      timeout: Math.max(timeoutMs - 2_000, 5_000),
      maxAge: options.maxAgeMs ?? 300_000,
    };

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/scrape`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FirecrawlError("La lecture de la page a dépassé le temps imparti. Réessayez.");
      }
      throw new FirecrawlError("Impossible de joindre Firecrawl pour le moment. Réessayez.");
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new FirecrawlError(providerErrorMessage(response.status, text));
    }
    const payload = (await response.json().catch(() => null)) as
      | { success?: boolean; data?: { html?: unknown; markdown?: unknown; rawHtml?: unknown }; error?: unknown }
      | null;
    if (!payload || payload.success === false) {
      const detail =
        typeof payload?.error === "string" ? payload.error.replace(/\s+/g, " ").trim().slice(0, 200) : "";
      throw new FirecrawlError(`Firecrawl n'a pas pu lire la page${detail ? " : " + detail : "."}`);
    }
    const data = payload.data ?? {};
    return {
      url,
      html: typeof data.html === "string" ? data.html : typeof data.rawHtml === "string" ? data.rawHtml : "",
      markdown: typeof data.markdown === "string" ? data.markdown : "",
    };
  } finally {
    clearTimeout(timer);
  }
}
