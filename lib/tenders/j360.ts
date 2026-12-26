import type { NullableText, TenderNotice, TenderSearchResponse } from "./types";

/**
 * Recherche d'appels d'offres J360 avec le compte J360 configuré côté serveur.
 * La connexion se fait directement sur app.j360.info (formulaire Django + CSRF),
 * puis les résultats sont lus sur l'API interne `/api/announces` avec la session
 * du compte. Les identifiants et cookies restent uniquement en mémoire serveur.
 */

export class J360Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = "J360Error";
  }
}

export type J360SearchParams = {
  domaine: string;
  ville?: string;
  pays: "Cameroun" | "Afrique";
  page: number;
  limit: number;
};

const APP_BASE = "https://app.j360.info";
const LOGIN_URL = `${APP_BASE}/login/?next=/`;
const API_BASE = `${APP_BASE}/api`;
const PUBLIC_BASE = "https://www.j360.info/appels-d-offres/afrique";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const API_PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 25_000;
const SESSION_MAX_AGE_MS = 30 * 60_000;

type J360Category = { slug: string; label: string; keywords: string[] };

const CATEGORIES: J360Category[] = [
  {
    slug: "it-telecoms",
    label: "Informatique, télécoms",
    keywords: [
      "informatique", "numerique", "logiciel", "telecom", "reseaux", "reseau",
      "cybersecurite", "donnees", "site web", "application", "digital", "tic",
    ],
  },
  {
    slug: "energy-environment-hygiene",
    label: "Énergie, environnement, hygiène",
    keywords: [
      "energie", "electricite", "solaire", "eau", "environnement", "hygiene",
      "nettoyage", "dechets", "climatisation", "forage", "pompage", "petrole",
      "assainissement",
    ],
  },
  {
    slug: "works-construction",
    label: "Travaux, construction",
    keywords: [
      "travaux", "construction", "batiment", "btph", "genie civil", "route",
      "pont", "renovation", "maconnerie", "bitumage", "ouvrage",
    ],
  },
  {
    slug: "mobility-transport",
    label: "Mobilité, transport",
    keywords: [
      "transport", "mobilite", "vehicule", "logistique", "fret", "aerien",
      "maritime", "portuaire", "automobile",
    ],
  },
  {
    slug: "sanitary-social",
    label: "Santé, social",
    keywords: [
      "sante", "medical", "hopital", "medicament", "social", "pharmaceutique",
      "vaccin", "clinique",
    ],
  },
  {
    slug: "consulting-training-finance",
    label: "Conseil, formation, finance",
    keywords: [
      "conseil", "consultant", "etude", "audit", "formation", "finance",
      "comptabilite", "recrutement", "ressources humaines", "juridique",
      "assurance", "banque",
    ],
  },
  {
    slug: "communication-media",
    label: "Communication, médias",
    keywords: [
      "communication", "media", "marketing", "publicite", "evenementiel",
      "impression", "imprimerie", "video", "photo", "radio", "graphisme",
    ],
  },
  {
    slug: "culture-leisure-catering",
    label: "Culture, loisirs, restauration",
    keywords: [
      "restauration", "hotel", "hebergement", "loisir", "culture", "tourisme",
      "traiteur", "sport", "catering",
    ],
  },
  {
    slug: "industry-security-equipments",
    label: "Industrie, sécurité, équipements",
    keywords: [
      "industrie", "industriel", "equipement", "securite", "gardiennage",
      "surveillance", "mobilier", "fourniture", "machine", "maintenance",
    ],
  },
  {
    slug: "urbanism-real-estate",
    label: "Urbanisme, immobilier",
    keywords: [
      "urbanisme", "immobilier", "foncier", "cadastre", "amenagement",
      "architecture", "topographie",
    ],
  },
];

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Associe le domaine saisi à une catégorie lisible, si un mot-clé connu est reconnu. */
export function inferJ360Category(domaine: string): J360Category | null {
  const normalized = ` ${normalize(domaine)} `;
  let best: { category: J360Category; score: number } | null = null;
  for (const category of CATEGORIES) {
    for (const keyword of category.keywords) {
      if (normalized.includes(` ${keyword} `) || normalized.includes(` ${keyword}s `)) {
        const score = keyword.length;
        if (!best || score > best.score) best = { category, score };
      }
    }
  }
  return best?.category ?? null;
}

export function buildJ360SearchUrl(params: {
  domaine: string;
  ville?: string;
  pays: "Cameroun" | "Afrique";
  category?: J360Category | null;
}): string {
  const url = new URL(params.pays === "Cameroun" ? `${PUBLIC_BASE}/cameroun/` : `${PUBLIC_BASE}/`);
  const query = [params.domaine, params.ville ?? ""].map((part) => part.trim()).filter(Boolean).join(" ");
  if (query) url.searchParams.set("q", query.slice(0, 120));
  if (params.category) url.searchParams.set("cat", params.category.slug);
  return url.toString();
}

function j360Credentials(): { email: string; password: string } | null {
  const email = (process.env.J360_EMAIL ?? "").trim();
  const password = (process.env.J360_PASSWORD ?? "").trim();
  if (!email || !password) return null;
  return { email, password };
}

export function isJ360Configured(): boolean {
  return j360Credentials() !== null;
}

/* -------------------------------------------------------------------------- */
/*  Session J360 (cookies en mémoire serveur uniquement)                      */
/* -------------------------------------------------------------------------- */

type J360Session = { cookies: Map<string, string>; createdAt: number };

let session: J360Session | null = null;
let loginPromise: Promise<J360Session> | null = null;
let africanCountryCodes: string[] | null = null;

function collectCookies(res: Response, jar: Map<string, string>): void {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const [pair] = raw.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

async function loginJ360(): Promise<J360Session> {
  const credentials = j360Credentials();
  if (!credentials) {
    throw new J360Error(
      "La recherche J360 n'est pas configurée : ajoutez J360_EMAIL et J360_PASSWORD côté serveur.",
    );
  }

  const jar = new Map<string, string>();
  try {
    const loginPage = await fetchWithTimeout(LOGIN_URL, {
      redirect: "manual",
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
    });
    collectCookies(loginPage, jar);
    const html = await loginPage.text();
    const csrf = html.match(/name="csrfmiddlewaretoken"\s+value="([^"]+)"/)?.[1];
    if (loginPage.status !== 200 || !csrf) {
      throw new J360Error("La page de connexion J360 est indisponible. Réessayez dans un instant.");
    }

    const body = new URLSearchParams({
      csrfmiddlewaretoken: csrf,
      username: credentials.email,
      password: credentials.password,
      remember_me: "on",
    });
    const response = await fetchWithTimeout(LOGIN_URL, {
      method: "POST",
      redirect: "manual",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: APP_BASE,
        Referer: LOGIN_URL,
        Cookie: cookieHeader(jar),
      },
      body: body.toString(),
    });
    collectCookies(response, jar);
    const location = response.headers.get("location") ?? "";
    const loggedIn = response.status >= 300 && response.status < 400 && !location.includes("/login");
    if (!loggedIn || !jar.has("sessionid")) {
      throw new J360Error(
        "J360 a refusé la connexion du compte configuré. Vérifiez J360_EMAIL et J360_PASSWORD côté serveur.",
      );
    }
    return { cookies: jar, createdAt: Date.now() };
  } catch (error) {
    if (error instanceof J360Error) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new J360Error("J360 n'a pas répondu à temps. Réessayez dans quelques instants.");
    }
    throw new J360Error("Impossible de joindre J360 pour le moment. Vérifiez votre connexion Internet.");
  }
}

async function getSession(forceNew = false): Promise<J360Session> {
  if (!forceNew && session && Date.now() - session.createdAt < SESSION_MAX_AGE_MS) return session;
  if (!loginPromise) {
    loginPromise = loginJ360()
      .then((created) => {
        session = created;
        return created;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

async function j360ApiGet(
  path: string,
  params: Array<[string, string]> = [],
  timeoutMs = REQUEST_TIMEOUT_MS,
  notFoundAsEmpty = false,
): Promise<unknown> {
  const url = new URL(`${API_BASE}/${path.replace(/^\/+/, "")}`);
  for (const [key, value] of params) url.searchParams.append(key, value);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await getSession(attempt > 0);
    let response: Response;
    try {
      response = await fetchWithTimeout(
        url.toString(),
        {
          redirect: "manual",
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
            Referer: `${APP_BASE}/`,
            Cookie: cookieHeader(current.cookies),
          },
        },
        timeoutMs,
      );
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new J360Error("J360 n'a pas répondu à temps. Réessayez dans quelques instants.");
      }
      throw new J360Error("Impossible de joindre J360 pour le moment. Réessayez.");
    }

    if (response.status === 401 || response.status === 403 || (response.status >= 300 && response.status < 400)) {
      if (attempt === 0) {
        session = null;
        continue;
      }
      throw new J360Error("La session J360 a expiré. Réessayez dans un instant.");
    }
    if (response.status === 404 && notFoundAsEmpty) {
      return { count: 0, results: [], total_pages: 0 };
    }
    if (!response.ok) {
      if (response.status === 429) {
        throw new J360Error("J360 limite temporairement les requêtes. Réessayez dans quelques instants.");
      }
      throw new J360Error(`J360 est momentanément indisponible (HTTP ${response.status}). Réessayez plus tard.`);
    }
    const payload = await response.json().catch(() => null);
    if (payload === null) {
      throw new J360Error("La réponse de J360 est illisible. Réessayez plus tard.");
    }
    return payload;
  }
  throw new J360Error("La session J360 a expiré. Réessayez dans un instant.");
}

async function getAfricanCountryCodes(): Promise<string[]> {
  if (africanCountryCodes) return africanCountryCodes;
  const payload = await j360ApiGet("countries");
  if (!Array.isArray(payload)) return ["CM"];
  const codes: string[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const record = item as { code?: unknown; zone?: { code?: unknown } };
    if (typeof record.code === "string" && record.code && record.zone?.code === "03") {
      codes.push(record.code);
    }
  }
  if (!codes.includes("CM")) codes.push("CM");
  africanCountryCodes = codes;
  return codes;
}

/* -------------------------------------------------------------------------- */
/*  Mapping des avis J360 → TenderNotice                                      */
/* -------------------------------------------------------------------------- */

function cleanText(value: unknown, maxLen = 500): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trimEnd()}…` : text;
}

function formatAmount(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { montant?: unknown; devise?: unknown };
  const montant = typeof record.montant === "number" ? record.montant : Number(record.montant);
  if (!Number.isFinite(montant)) return null;
  const devise = typeof record.devise === "string" ? record.devise.trim() : "";
  const formatted = montant.toLocaleString("fr-FR", { maximumFractionDigits: 0 });
  return devise ? `${formatted} ${devise}` : formatted;
}

function formatDeadline(value: unknown): NullableText {
  const raw = cleanText(value, 60);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  // J360 ne publie souvent que la date (minuit) : on n'affiche pas une heure inventée.
  if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?$/.test(raw)) return raw.slice(0, 10);
  return raw;
}

/**
 * Construit le slug de l'URL publique J360 : accents conservés, apostrophes retirées,
 * espaces et ponctuation remplacés par des tirets (l'identifiant numérique suffit à retrouver l'avis).
 */
function buildPublicNoticeUrl(id: string, title: string): string {
  const slug = title
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72)
    .replace(/-+$/g, "");
  return `https://www.j360.info/en/tenders/${encodeURIComponent(id)}${slug ? `-${encodeURIComponent(slug)}` : ""}/`;
}

function mapNotice(record: Record<string, unknown>, category: J360Category | null): TenderNotice | null {
  const id = typeof record.id === "number" || typeof record.id === "string" ? String(record.id).trim() : "";
  const objet = cleanText(record.title, 600);
  if (!id || !objet) return null;

  const place =
    record.buyer_place && typeof record.buyer_place === "object"
      ? (record.buyer_place as { country_name?: unknown; dept_name?: unknown })
      : null;
  const location =
    cleanText(record.execution_places_display, 160) ?? cleanText(place?.country_name, 120) ?? null;
  const departement = cleanText(place?.dept_name, 120);

  return {
    id,
    objet,
    organisme: cleanText(record.buyer, 300),
    dateLimite: formatDeadline(record.limit_date),
    budget: formatAmount(record.amount),
    piecesDemandees: null,
    caution: null,
    prixDossier: null,
    lienOriginal: buildPublicNoticeUrl(id, objet),
    ville: location,
    departement: departement && departement !== location ? departement : null,
    famille: category?.slug ?? null,
    familleLibelle: category?.label ?? cleanText(record.source_name, 120),
    typeMarche: cleanText(record.announce_category, 120) ?? cleanText(record.announce_type, 40),
    procedure: null,
    dateParution: cleanText(record.date_publication, 60),
    source: "J360",
  };
}

export async function searchJ360(params: J360SearchParams): Promise<TenderSearchResponse> {
  if (!isJ360Configured()) {
    throw new J360Error(
      "La recherche J360 n'est pas configurée : ajoutez J360_EMAIL et J360_PASSWORD côté serveur.",
    );
  }

  const domaine = params.domaine.replace(/\s+/g, " ").trim().slice(0, 80);
  const ville = (params.ville ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(params.page));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit)));
  const category = inferJ360Category(domaine);
  const sourceUrl = buildJ360SearchUrl({ domaine, ville, pays: params.pays, category });

  const countries = params.pays === "Cameroun" ? ["CM"] : await getAfricanCountryCodes();
  const offset = (page - 1) * limit;
  const query = [domaine, ville].filter(Boolean).join(" ");
  const timeoutMs = countries.length > 5 ? 30_000 : REQUEST_TIMEOUT_MS;

  // L'API J360 pagine par 20 : on enchaîne les pages API nécessaires pour servir
  // exactement la tranche demandée, quel que soit `limit` (20, 30, 50…).
  const collected: unknown[] = [];
  let apiPage = Math.floor(offset / API_PAGE_SIZE) + 1;
  let skip = offset % API_PAGE_SIZE;
  let total: number | null = null;
  let totalPages: number | null = null;

  while (collected.length < limit) {
    if (totalPages !== null && apiPage > totalPages) break;
    const queryParams: Array<[string, string]> = [
      ["q", query.slice(0, 200)],
      ["op", "AND"],
      ["search_all_fields", "true"],
      ["type", "mc,ma"],
      ["order_by", "-created"],
      ["page", String(apiPage)],
    ];
    for (const code of countries) queryParams.push(["countries", code]);

    const payload = (await j360ApiGet("announces", queryParams, timeoutMs, true)) as {
      count?: unknown;
      results?: unknown;
      total_pages?: unknown;
    } | null;
    const rawResults = Array.isArray(payload?.results) ? (payload.results as unknown[]) : [];

    if (total === null) {
      total =
        typeof payload?.count === "number" && Number.isFinite(payload.count)
          ? payload.count
          : rawResults.length;
    }
    if (totalPages === null) {
      totalPages =
        typeof payload?.total_pages === "number" && Number.isFinite(payload.total_pages)
          ? payload.total_pages
          : null;
    }

    for (const raw of rawResults.slice(skip)) {
      if (collected.length >= limit) break;
      collected.push(raw);
    }
    if (rawResults.length < API_PAGE_SIZE) break;
    apiPage += 1;
    skip = 0;
  }

  const totalCount = total ?? collected.length;
  const items: TenderNotice[] = [];
  for (const raw of collected) {
    if (!raw || typeof raw !== "object") continue;
    const mapped = mapNotice(raw as Record<string, unknown>, category);
    if (mapped) items.push(mapped);
  }

  const warning =
    totalCount === 0
      ? "Aucun avis J360 ne correspond à cette recherche. Essayez un mot-clé plus large ou vérifiez la zone sélectionnée."
      : "Source J360 (compte connecté) : l'organisme acheteur et le budget sont affichés lorsqu'ils sont publiés. Les pièces demandées, la caution et le prix du dossier figurent dans le dossier de consultation : vérifiez la fiche J360 avant de répondre.";

  return {
    items,
    total: totalCount,
    page,
    limit,
    source: "J360",
    sourceUrl,
    query: { domaine, ville, pays: params.pays },
    warning,
  };
}
