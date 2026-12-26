import { FirecrawlError, firecrawlScrape } from "@/lib/firecrawl";
import type { NullableText, TenderNotice, TenderSearchResponse } from "./types";

/**
 * Recherche d'appels d'offres sur J360 (https://www.j360.info).
 * Le site bloque les requêtes serveur directes : la page publique de résultats
 * est lue via Firecrawl, puis les champs sont extraits littéralement du HTML.
 * Sans abonnement, J360 expose au maximum 10 avis par recherche.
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

const BASE_URL = "https://www.j360.info/appels-d-offres/afrique";
const CAMEROON_URL = `${BASE_URL}/cameroun/`;
const AFRICA_URL = `${BASE_URL}/`;
const MAX_PUBLIC_RESULTS = 10;
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 30;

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

/** Associe le domaine saisi à une catégorie J360, si un mot-clé connu est reconnu. */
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
  const url = new URL(params.pays === "Cameroun" ? CAMEROON_URL : AFRICA_URL);
  const query = [params.domaine, params.ville ?? ""].map((part) => part.trim()).filter(Boolean).join(" ");
  if (query) url.searchParams.set("q", query.slice(0, 120));
  if (params.category) url.searchParams.set("cat", params.category.slug);
  return url.toString();
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  agrave: "à",
  acirc: "â",
  ccedil: "ç",
  ugrave: "ù",
  ucirc: "û",
  icirc: "î",
  ocirc: "ô",
  ograve: "ò",
  deg: "°",
  euro: "€",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const hex = code[1]?.toLowerCase() === "x";
      const parsed = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 0x10ffff) {
        try {
          return String.fromCodePoint(parsed);
        } catch {
          return match;
        }
      }
      return match;
    }
    return HTML_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function htmlToText(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanHref(value: string): string | null {
  const href = decodeEntities(value).trim();
  if (!href) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function firstMatch(text: string, regex: RegExp): string | null {
  const match = text.match(regex);
  return match && typeof match[1] === "string" ? match[1] : null;
}

function parseFrenchDate(value: string | null): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const slash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${slash[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return raw;
}

function translateType(raw: string | null): string | null {
  if (!raw) return null;
  const key = normalize(raw);
  if (key === "ongoing tender") return "Avis en cours";
  if (key === "prior information notice") return "Avis préalable";
  if (key === "award notice") return "Attribution";
  if (key === "calls for projects") return "Appel à projets";
  if (key === "closed tender" || key === "closed tenders") return "Avis clôturé";
  return raw;
}

function extractLocation(card: string): string | null {
  const marker = card.indexOf("used-to-test-location");
  if (marker < 0) return null;
  const block = card.slice(marker, marker + 900);
  const alt = firstMatch(block, /<img[^>]*alt="([^"]+)"/i);
  if (alt) {
    const text = htmlToText(alt);
    if (text) return text.charAt(0).toUpperCase() + text.slice(1);
  }
  const span = firstMatch(block, /<span>([^<]+)<\/span>/i);
  return span ? htmlToText(span) || null : null;
}

function extractDeadline(card: string): NullableText {
  const datetime = firstMatch(card, /itemprop="validThrough"[^>]*datetime="([^"]+)"/i);
  if (datetime) return parseFrenchDate(datetime);
  const raw = firstMatch(
    card,
    /class="[^"]*deadline[^"]*"[^>]*>\s*([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4})\s*</i,
  );
  return parseFrenchDate(raw);
}

/** Extrait les avis (au maximum 10) et le compteur total d'une page de résultats J360. */
export function parseJ360Results(html: string): { items: TenderNotice[]; count: number } {
  const totalMatch =
    firstMatch(html, /id="count_value"[^>]*>\s*([\d\s.,]+?)\s*</i) ??
    firstMatch(html, /([\d\s.,]+?)\s+(?:bids? found|appels? d['’]offres?)/i);
  const parsedCount = totalMatch ? Number(totalMatch.replace(/[^\d]/g, "")) : 0;
  const count = Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 0;

  const starts: Array<{ index: number; id: string }> = [];
  const marker = /data-item-id="(\d+)"/g;
  let match: RegExpExecArray | null;
  while ((match = marker.exec(html)) !== null) {
    starts.push({ index: match.index, id: match[1] });
  }

  const items: TenderNotice[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1].index : Math.min(html.length, start.index + 20_000);
    const card = html.slice(start.index, end);
    if (seen.has(start.id)) continue;

    const anchor = card.match(
      /<a[^>]*href="(https:\/\/www\.j360\.info\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
    );
    if (!anchor) continue;
    const lien = cleanHref(anchor[1]);
    const objet = htmlToText(anchor[2]) || null;
    if (!lien || !objet) continue;

    seen.add(start.id);
    const badge = firstMatch(card, /class="badge[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const location = extractLocation(card);

    items.push({
      id: start.id,
      objet,
      organisme: null,
      dateLimite: extractDeadline(card),
      budget: null,
      piecesDemandees: null,
      caution: null,
      prixDossier: null,
      lienOriginal: lien,
      ville: location,
      departement: null,
      famille: null,
      familleLibelle: null,
      typeMarche: translateType(badge ? htmlToText(badge) : null),
      procedure: null,
      dateParution: null,
      source: "J360",
    });
  }

  return { items, count: Math.max(count, items.length) };
}

type CacheEntry = { expiresAt: number; html: string };

const cache = new Map<string, CacheEntry>();

function readCache(key: string): string | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.html;
}

function writeCache(key: string, html: string): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, html });
}

export async function searchJ360(params: J360SearchParams): Promise<TenderSearchResponse> {
  const domaine = params.domaine.replace(/\s+/g, " ").trim().slice(0, 80);
  const ville = (params.ville ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(params.page));
  const limit = Math.min(50, Math.max(1, Math.floor(params.limit)));
  const category = inferJ360Category(domaine);
  const searchUrl = buildJ360SearchUrl({ domaine, ville, pays: params.pays, category });
  const baseQuery = { domaine, ville, pays: params.pays };

  if (page > 1) {
    return {
      items: [],
      total: 0,
      page,
      limit,
      source: "J360",
      sourceUrl: searchUrl,
      query: baseQuery,
      warning:
        "J360 ne propose pas de pagination publique sans abonnement : seuls les 10 premiers avis sont accessibles. Affinez le domaine ou la ville pour cibler d'autres avis.",
    };
  }

  let html = readCache(searchUrl);
  if (!html) {
    try {
      const scraped = await firecrawlScrape(searchUrl, { timeoutMs: 55_000, waitForMs: 1_200 });
      html = scraped.html;
    } catch (error) {
      if (error instanceof FirecrawlError) {
        const quota = /quota|crédits|credits|trop de demandes/i.test(error.message);
        throw new J360Error(
          quota
            ? "La recherche J360 est momentanément limitée (quota Firecrawl atteint). Réessayez dans quelques instants."
            : `La recherche J360 n'a pas abouti : ${error.message}`,
        );
      }
      throw new J360Error("La recherche J360 a échoué. Réessayez dans un instant.");
    }
    if (!html || !/results-item/.test(html)) {
      throw new J360Error(
        "J360 n'a pas renvoyé de résultats lisibles (page ralentie ou modifiée). Réessayez dans quelques instants.",
      );
    }
    writeCache(searchUrl, html);
  }

  const parsed = parseJ360Results(html);
  for (const item of parsed.items) {
    item.famille = category?.slug ?? null;
    item.familleLibelle = category?.label ?? null;
  }
  const items = parsed.items.slice(0, Math.min(limit, MAX_PUBLIC_RESULTS));

  const countLabel = parsed.count.toLocaleString("fr-FR");
  const warning =
    parsed.items.length === 0
      ? "J360 n'a retourné aucun avis public pour cette recherche. Essayez un mot-clé plus large ou vérifiez la zone sélectionnée."
      : `Source J360 : sans abonnement, J360 affiche les 10 avis les plus pertinents (${countLabel} trouvé${parsed.count > 1 ? "s" : ""} au total). L'organisme acheteur, le budget, les pièces, la caution et l'heure limite ne sont pas publics : précisez le domaine ou la ville, puis vérifiez la fiche J360 avant de répondre.`;

  return {
    items,
    total: parsed.count,
    page,
    limit,
    source: "J360",
    sourceUrl: searchUrl,
    query: baseQuery,
    warning,
  };
}
