import { isValidEmail } from "../links";
import { normalizePhone, phoneKey } from "../phone";
import type {
  ResearchBrief,
  ResearchCandidateEnrichment,
  ResearchCandidateLevel,
  ResearchScoreBreakdown,
  ResearchScoreCriterion,
  ResearchSource,
} from "../types";

/**
 * Normalisation des sorties hétérogènes des acteurs Apify vers un candidat
 * commun, calcul des clés de déduplication et score par règles locales.
 *
 * Règle : aucune donnée inventée. Les champs absents restent vides et les
 * emails/téléphones ne sont extraits que s'ils figurent explicitement dans le
 * texte fourni par la source.
 */

export type CandidateFields = {
  name: string;
  sector: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  facebook: string;
  linkedin: string;
  instagram: string;
  rating: number | null;
  reviewsCount: number | null;
  followers: number | null;
  description: string;
  sourceUrl: string;
};

export const EMPTY_CANDIDATE: CandidateFields = {
  name: "",
  sector: "",
  city: "",
  address: "",
  phone: "",
  email: "",
  website: "",
  facebook: "",
  linkedin: "",
  instagram: "",
  rating: null,
  reviewsCount: null,
  followers: null,
  description: "",
  sourceUrl: "",
};

/* --------------------------------- Utilitaires ----------------------------- */

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function cleanString(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function pickString(
  obj: Record<string, unknown>,
  keys: string[],
  max = 300,
): string {
  for (const key of keys) {
    const value = obj[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "string") {
      const cleaned = cleanString(value, max);
      if (cleaned) return cleaned;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim()) return cleanString(item, max);
        const nested = asRecord(item);
        if (nested) {
          const label = pickString(nested, ["name", "title", "label", "value", "text", "url", "link"], max);
          if (label) return label;
        }
      }
    }
  }
  return "";
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/\s/g, "").replace(",", ".").replace(/[^\d.]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const n = parseNumber(obj[key]);
    if (n !== null) return n;
  }
  return null;
}

function normalizeUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value.slice(0, 500);
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`.slice(0, 500);
  return "";
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function classifyWebsite(raw: string): {
  website: string;
  facebook: string;
  linkedin: string;
  instagram: string;
} {
  const url = normalizeUrl(raw);
  const result = { website: "", facebook: "", linkedin: "", instagram: "" };
  if (!url) return result;
  const host = hostOf(url);
  if (/(^|\.)facebook\.com$/.test(host)) result.facebook = url;
  else if (/(^|\.)linkedin\.com$/.test(host)) result.linkedin = url;
  else if (/(^|\.)instagram\.com$/.test(host)) result.instagram = url;
  else result.website = url;
  return result;
}

function pickUrl(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) {
      const url = normalizeUrl(value);
      if (url) return url;
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") {
          const url = normalizeUrl(item);
          if (url) return url;
        }
        const nested = asRecord(item);
        if (nested) {
          const url = normalizeUrl(pickString(nested, ["url", "link", "href"], 500));
          if (url) return url;
        }
      }
    }
  }
  return "";
}

const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function isUsableEmail(email: string): boolean {
  if (!isValidEmail(email)) return false;
  if (/\.(png|jpe?g|gif|webp|svg|ico|css|js)$/i.test(email)) return false;
  if (/(sentry|wixpress|example\.(com|org)|domain\.com|email\.com)/i.test(email)) return false;
  return true;
}

export function extractEmailsFromText(text: string, max = 5): string[] {
  const matches = text.match(EMAIL_REGEX) ?? [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const email = raw.trim().toLowerCase().slice(0, 254);
    if (!isUsableEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= max) break;
  }
  return out;
}

export function extractEmailFromText(text: string): string {
  return extractEmailsFromText(text, 1)[0] ?? "";
}

export function extractPhonesFromText(text: string, max = 5): string[] {
  const matches = text.match(/(?:\+?\d[\d\s.\-()]{7,18}\d)/g) ?? [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const value = raw.trim();
    const digits = value.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (!/^(?:\+|00|0)/.test(value)) continue;
    const key = digits;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value.slice(0, 50));
    if (out.length >= max) break;
  }
  return out;
}

function extractPhoneFromText(text: string): string {
  return extractPhonesFromText(text, 1)[0] ?? "";
}

function cleanEmail(raw: string, fallbackText: string): string {
  const candidate = raw.trim().toLowerCase();
  if (candidate && isValidEmail(candidate)) return candidate.slice(0, 254);
  return extractEmailFromText(fallbackText);
}

function normalizeRating(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value <= 0 || value > 5) return null;
  return Math.round(value * 10) / 10;
}

function normalizeCount(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function sanitizeFields(fields: CandidateFields): CandidateFields | null {
  const name = cleanString(fields.name, 200);
  if (!name) return null;

  let website = fields.website;
  let facebook = fields.facebook;
  let linkedin = fields.linkedin;
  let instagram = fields.instagram;

  if (website) {
    const classified = classifyWebsite(website);
    website = classified.website;
    facebook = facebook || classified.facebook;
    linkedin = linkedin || classified.linkedin;
    instagram = instagram || classified.instagram;
  }
  if (facebook && !/^https?:\/\//i.test(facebook)) {
    facebook = normalizeUrl(facebook.startsWith("/") ? `https://www.facebook.com${facebook}` : facebook);
  }
  if (linkedin && !/^https?:\/\//i.test(linkedin)) {
    linkedin = normalizeUrl(linkedin.startsWith("/") ? `https://www.linkedin.com${linkedin}` : linkedin);
  }

  const description = cleanString(fields.description, 1500);
  const email = cleanEmail(fields.email, `${description} ${name}`);
  const phone =
    cleanString(fields.phone, 50) || extractPhoneFromText(description) || "";

  return {
    name,
    sector: cleanString(fields.sector, 200),
    city: cleanString(fields.city, 150),
    address: cleanString(fields.address, 400),
    phone,
    email,
    website: website.slice(0, 500),
    facebook: facebook.slice(0, 500),
    linkedin: linkedin.slice(0, 500),
    instagram: instagram.slice(0, 500),
    rating: normalizeRating(fields.rating),
    reviewsCount: normalizeCount(fields.reviewsCount),
    followers: normalizeCount(fields.followers),
    description,
    sourceUrl: normalizeUrl(fields.sourceUrl),
  };
}

function flattenNested(items: unknown[], keys: string[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    let expanded = false;
    for (const key of keys) {
      const value = rec[key];
      if (Array.isArray(value) && value.length > 0 && value.every((entry) => asRecord(entry) !== null)) {
        for (const sub of value) {
          const subRec = asRecord(sub);
          if (subRec) out.push(subRec);
        }
        expanded = true;
        break;
      }
    }
    if (!expanded) out.push(rec);
  }
  return out;
}

/* ----------------------------- Normalisation par source -------------------- */

function normalizeGoogleMaps(items: unknown[]): CandidateFields[] {
  const out: CandidateFields[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    const description = pickString(rec, ["description", "intro", "about", "snippet", "text"], 1500);
    const rawWebsite = pickUrl(rec, ["website", "webSite", "websiteUrl", "site"]);
    const socialOrigin = rawWebsite ? classifyWebsite(rawWebsite) : null;
    const fields = sanitizeFields({
      ...EMPTY_CANDIDATE,
      name: pickString(rec, ["title", "name", "placeName", "businessName"], 200),
      sector: pickString(rec, ["categoryName", "category", "categories", "type"], 200),
      city: pickString(rec, ["city", "neighborhood", "borough"], 150),
      address: pickString(rec, ["address", "fullAddress", "street", "formattedAddress"], 400),
      phone: pickString(rec, ["phone", "phoneUnformatted", "phoneNumber", "telephone"], 50),
      email: pickString(rec, ["email", "emails", "emailAddress", "contactEmail"], 254),
      website: socialOrigin?.website ?? "",
      facebook:
        pickUrl(rec, ["facebooks", "facebook", "facebookUrl", "facebook_url"]) ||
        socialOrigin?.facebook ||
        "",
      linkedin:
        pickUrl(rec, ["linkedins", "linkedin", "linkedinUrl", "linkedin_url"]) ||
        socialOrigin?.linkedin ||
        "",
      instagram:
        pickUrl(rec, ["instagrams", "instagram", "instagramUrl", "instagram_url"]) ||
        socialOrigin?.instagram ||
        "",
      rating: pickNumber(rec, ["totalScore", "rating", "stars", "ratingValue"]),
      reviewsCount: pickNumber(rec, ["reviewsCount", "reviewCount", "reviews", "userRatingsTotal"]),
      followers: pickNumber(rec, ["followersCount", "followers", "likesCount", "likes"]),
      description,
      sourceUrl: pickString(rec, ["url", "googleMapsUrl", "placeUrl", "inputUrl", "link"], 1000),
    });
    if (fields) out.push(fields);
  }
  return out;
}

function normalizeWeb(items: unknown[]): CandidateFields[] {
  const out: CandidateFields[] = [];
  for (const item of items) {
    const rec = asRecord(item);
    if (!rec) continue;
    const flat: Record<string, unknown>[] = [];
    const organicKeys = ["organicResults", "paidResults", "results"];
    let expanded = false;
    for (const key of organicKeys) {
      const value = rec[key];
      if (Array.isArray(value)) {
        for (const entry of value) {
          const entryRec = asRecord(entry);
          if (entryRec) flat.push(entryRec);
        }
        expanded = true;
      }
    }
    if (!expanded) {
      if (typeof rec.url === "string" || typeof rec.link === "string") flat.push(rec);
    }

    for (const result of flat) {
      const url = normalizeUrl(pickString(result, ["url", "link", "href", "resultUrl"], 1000));
      const title = pickString(result, ["title", "name", "heading"], 200);
      const description = pickString(result, ["description", "snippet", "text", "content"], 1500);
      const classified = classifyWebsite(url);
      const host = hostOf(url);
      const name = title || host;
      if (!name) continue;
      const fields = sanitizeFields({
        ...EMPTY_CANDIDATE,
        name,
        email: pickString(result, ["email"], 254) || extractEmailFromText(`${description} ${title}`),
        phone: extractPhoneFromText(description),
        website: classified.website,
        facebook: classified.facebook,
        linkedin: classified.linkedin,
        instagram: classified.instagram,
        description: description || title,
        sourceUrl: url,
      });
      if (fields) out.push(fields);
    }
  }
  return out;
}

function normalizeFacebook(items: unknown[]): CandidateFields[] {
  const flat = flattenNested(items, ["pages", "results", "items", "data"]);
  const out: CandidateFields[] = [];
  for (const rec of flat) {
    const pageUrl =
      pickUrl(rec, ["pageUrl", "url", "link", "facebookUrl", "profileUrl"]) ||
      (() => {
        const handle = pickString(rec, ["pageHandle", "username", "slug"], 120);
        return handle ? normalizeUrl(`https://www.facebook.com/${handle}`) : "";
      })();
    const description = pickString(rec, ["intro", "description", "about", "bio", "text", "snippet"], 1500);
    const name = pickString(rec, ["pageName", "name", "title", "profileName"], 200);
    if (!name) continue;
    const fields = sanitizeFields({
      ...EMPTY_CANDIDATE,
      name,
      sector: pickString(rec, ["category", "categories", "pageCategory", "industry"], 200),
      city: pickString(rec, ["city", "addressCity"], 150),
      address: pickString(rec, ["address", "fullAddress", "location", "locationText"], 400),
      phone: pickString(rec, ["phone", "phoneNumber", "phone_number", "contactPhone"], 50),
      email: pickString(rec, ["email", "emails", "contactEmail"], 254),
      website: pickString(rec, ["website", "webSite", "site", "websiteUrl"], 500),
      facebook: pageUrl,
      linkedin: pickUrl(rec, ["linkedin", "linkedinUrl"]),
      instagram: pickUrl(rec, ["instagram", "instagramUrl"]),
      rating: pickNumber(rec, ["rating", "ratingValue", "overallRating", "averageRating"]),
      reviewsCount: pickNumber(rec, ["ratingCount", "reviewsCount", "reviews_count", "numberOfReviews"]),
      followers: pickNumber(rec, ["followersCount", "followers", "followers_count", "likes", "likesCount", "fanCount"]),
      description,
      sourceUrl: pageUrl,
    });
    if (fields) out.push(fields);
  }
  return out;
}

function normalizeLinkedIn(items: unknown[]): CandidateFields[] {
  const flat = flattenNested(items, ["profiles", "results", "items", "people", "data"]);
  const out: CandidateFields[] = [];
  for (const rec of flat) {
    const profileUrl =
      pickUrl(rec, ["profileUrl", "linkedinUrl", "url", "link", "publicProfileUrl"]) || "";
    const headline = pickString(rec, ["headline", "title", "occupation", "subtitle"], 300);
    const about = pickString(rec, ["about", "summary", "description", "bio"], 1200);
    const description = [headline, about].filter(Boolean).join(" — ");
    const name = pickString(rec, ["name", "fullName", "profileName", "title"], 200);
    if (!name) continue;
    const fields = sanitizeFields({
      ...EMPTY_CANDIDATE,
      name,
      sector: pickString(rec, ["industry", "companyIndustry"], 200),
      city: pickString(rec, ["location", "locationName", "geoLocation", "city"], 150),
      phone: pickString(rec, ["phone", "phoneNumber"], 50),
      email: pickString(rec, ["email", "emails"], 254),
      website: pickString(rec, ["website", "companyWebsite"], 500),
      linkedin: profileUrl,
      followers: pickNumber(rec, ["followers", "followersCount", "followerCount"]),
      description,
      sourceUrl: profileUrl,
    });
    if (fields) out.push(fields);
  }
  return out;
}

export function normalizeSourceItems(
  source: ResearchSource,
  items: unknown[],
): CandidateFields[] {
  try {
    switch (source) {
      case "google_maps":
        return normalizeGoogleMaps(items);
      case "web":
        return normalizeWeb(items);
      case "facebook":
        return normalizeFacebook(items);
      case "linkedin":
        return normalizeLinkedIn(items);
      default:
        return [];
    }
  } catch {
    return [];
  }
}

/* --------------------------------- Déduplication --------------------------- */

export function normalizeToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function domainOf(url: string): string {
  return hostOf(normalizeUrl(url));
}

function urlKey(raw: string): string {
  const url = normalizeUrl(raw);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return (parsed.hostname.replace(/^www\./i, "") + parsed.pathname).replace(/\/+$/, "").toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

export function candidateDedupeKeys(
  fields: Pick<
    CandidateFields,
    "email" | "phone" | "website" | "name" | "city" | "sourceUrl" | "facebook" | "linkedin"
  >,
  countryCode: string,
): string[] {
  const keys: string[] = [];
  const email = fields.email.trim().toLowerCase();
  if (email) keys.push(`email:${email}`);
  if (fields.phone.trim()) {
    const pk = phoneKey(fields.phone, countryCode);
    if (pk) keys.push(`phone:${pk}`);
  }
  const domain = domainOf(fields.website);
  if (domain) keys.push(`domain:${domain}`);
  if (fields.facebook) {
    const key = urlKey(fields.facebook);
    if (key) keys.push(`url:${key}`);
  }
  if (fields.linkedin) {
    const key = urlKey(fields.linkedin);
    if (key) keys.push(`url:${key}`);
  }
  if (fields.sourceUrl) {
    const key = urlKey(fields.sourceUrl);
    if (key && !/^google\.[a-z.]+\/maps/.test(key)) keys.push(`url:${key}`);
  }
  const name = normalizeToken(fields.name);
  const city = normalizeToken(fields.city);
  if (name && city) keys.push(`name:${name}|${city}`);
  if (keys.length === 0 && name) keys.push(`name:${name}`);
  return keys;
}

/** Clés de rapprochement avec un prospect existant (email, téléphone, nom + ville). */
export function prospectMatchKeys(
  prospect: { email: string; phone: string; name: string; city: string },
  countryCode: string,
): string[] {
  const keys: string[] = [];
  const email = prospect.email.trim().toLowerCase();
  if (email) keys.push(`email:${email}`);
  if (prospect.phone.trim()) {
    const pk = phoneKey(prospect.phone, countryCode);
    if (pk) keys.push(`phone:${pk}`);
  }
  const name = normalizeToken(prospect.name);
  if (name) keys.push(`name:${name}|${normalizeToken(prospect.city)}`);
  return keys;
}

/* ------------------------------ Score par règles --------------------------- */

export type RuleScore = {
  score: number;
  level: ResearchCandidateLevel;
  reason: string;
  breakdown: ResearchScoreBreakdown;
};

const SCORE_STOP_WORDS = new Set([
  "les", "des", "une", "pour", "avec", "dans", "sur", "par", "aux", "est", "sont", "et",
  "the", "and", "for", "with", "from", "services", "service", "societe", "entreprise",
  "entreprises", "cameroon", "cameroun", "afrique", "africa", "contact", "email", "mail",
]);

function scoreTokens(value: string): string[] {
  return Array.from(
    new Set(
      normalizeToken(value)
        .split(" ")
        .filter((token) => token.length >= 3 && !SCORE_STOP_WORDS.has(token)),
    ),
  );
}

function levelFromScore(score: number, disqualified: boolean): ResearchCandidateLevel {
  if (disqualified) return "low";
  return score >= 65 ? "qualified" : score >= 35 ? "review" : "low";
}

export function scoreCandidateByRules(
  fields: CandidateFields,
  brief: ResearchBrief,
  options: {
    enrichment?: ResearchCandidateEnrichment | null;
    countryCode?: string;
  } = {},
): RuleScore {
  const enrichment = options.enrichment ?? null;
  const countryCode = options.countryCode ?? "33";
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const disqualifiers: string[] = [];
  const criteria: ResearchScoreCriterion[] = [];

  const textAll = normalizeToken(
    [
      fields.name,
      fields.sector,
      fields.description,
      enrichment?.siteTitle ?? "",
      enrichment?.siteDescription ?? "",
    ].join(" "),
  );

  /* ------------------------------ Contact (25) ---------------------------- */
  let contactScore = 0;
  const contactDetails: string[] = [];
  const email = fields.email.trim().toLowerCase();
  if (email) {
    if (!isValidEmail(email)) {
      weaknesses.push("email invalide");
      contactDetails.push("email invalide");
    } else if (enrichment?.emailStatus === "valid") {
      contactScore += 15;
      strengths.push("email vérifié (MX)");
      contactDetails.push("email vérifié MX");
    } else if (enrichment?.emailStatus === "role") {
      contactScore += 12;
      strengths.push("email générique vérifié");
      contactDetails.push("email générique vérifié");
    } else if (enrichment?.emailStatus === "no_mx") {
      contactScore += 6;
      weaknesses.push("email sans MX confirmé");
      contactDetails.push("email sans MX");
    } else if (enrichment?.emailStatus === "invalid") {
      weaknesses.push("email invalide");
      contactDetails.push("email invalide");
    } else {
      contactScore += 9;
      strengths.push("email détecté");
      contactDetails.push("email non vérifié");
    }
  }
  const phoneNormalized = enrichment?.phoneNormalized || normalizePhone(fields.phone, countryCode) || "";
  if (fields.phone) {
    if (enrichment?.phoneStatus === "invalid") {
      weaknesses.push("téléphone invalide");
      contactDetails.push("téléphone invalide");
    } else if (phoneNormalized) {
      contactScore += 10;
      strengths.push("téléphone valide");
      contactDetails.push("téléphone valide");
    } else {
      weaknesses.push("téléphone à vérifier");
      contactDetails.push("téléphone à vérifier");
    }
  }
  contactScore = Math.min(25, contactScore);
  criteria.push({
    key: "contact",
    label: "Contact",
    score: contactScore,
    max: 25,
    detail: contactDetails.length ? contactDetails.join(", ") : "aucune coordonnée",
  });

  /* ------------------------------ Secteur (20) ---------------------------- */
  const sectorQuery = normalizeToken(`${brief.sector} ${brief.keywords.join(" ")}`).trim();
  const sectorTokens = scoreTokens(`${brief.sector} ${brief.keywords.join(" ")}`);
  let sectorScore = 0;
  let sectorDetail = "secteur non confirmé";
  if (sectorQuery && textAll.includes(sectorQuery)) {
    sectorScore = 20;
    sectorDetail = "correspondance directe";
    strengths.push("secteur correspondant");
  } else if (sectorTokens.length > 0) {
    const hits = sectorTokens.filter((token) => textAll.includes(token)).length;
    if (hits > 0) {
      sectorScore = Math.min(18, Math.round((hits / Math.min(sectorTokens.length, 3)) * 18));
      sectorDetail = `${hits} terme${hits > 1 ? "s" : ""} sur ${sectorTokens.length}`;
      if (sectorScore >= 9) strengths.push("secteur partiellement correspondant");
      else weaknesses.push("secteur à confirmer");
    } else {
      weaknesses.push("secteur non confirmé");
    }
  }
  criteria.push({
    key: "sector",
    label: "Secteur",
    score: sectorScore,
    max: 20,
    detail: sectorDetail,
  });

  /* ------------------------------- Zone (15) ------------------------------ */
  const zoneQuery = normalizeToken(brief.location).trim();
  const zoneTokens = scoreTokens(brief.location);
  const geoText = normalizeToken(`${fields.city} ${fields.address} ${enrichment?.siteDescription ?? ""}`);
  let zoneScore = 0;
  let zoneDetail = "zone non confirmée";
  if (zoneQuery && geoText.includes(zoneQuery)) {
    zoneScore = 15;
    zoneDetail = "zone confirmée";
    strengths.push("zone correspondante");
  } else if (zoneTokens.length > 0) {
    const hits = zoneTokens.filter((token) => geoText.includes(token)).length;
    if (hits > 0) {
      zoneScore = Math.min(12, Math.round((hits / zoneTokens.length) * 12));
      zoneDetail = `${hits} terme${hits > 1 ? "s" : ""} sur ${zoneTokens.length}`;
      strengths.push("zone partiellement confirmée");
    } else {
      weaknesses.push("zone à confirmer");
    }
  }
  criteria.push({
    key: "zone",
    label: "Zone",
    score: zoneScore,
    max: 15,
    detail: zoneDetail,
  });

  /* -------------------------------- Web (15) ------------------------------ */
  let webScore = 0;
  const webDetails: string[] = [];
  if (fields.website) {
    if (enrichment?.siteStatus === "unreachable") {
      webScore += 2;
      webDetails.push("site inaccessible");
      weaknesses.push("site web inaccessible");
    } else if (enrichment?.siteStatus === "active") {
      webScore += 10;
      webDetails.push("site actif");
      strengths.push("site web actif");
    } else {
      webScore += 8;
      webDetails.push("site détecté");
      strengths.push("site web");
    }
  }
  let socialScore = 0;
  if (fields.facebook) socialScore += 3;
  if (fields.linkedin) socialScore += 3;
  if (fields.instagram) socialScore += 2;
  socialScore = Math.min(5, socialScore);
  if (socialScore > 0) {
    webDetails.push("réseaux sociaux");
    if (!fields.website) strengths.push("présence sociale");
  }
  webScore = Math.min(15, webScore + socialScore);
  criteria.push({
    key: "web",
    label: "Présence web",
    score: webScore,
    max: 15,
    detail: webDetails.length ? webDetails.join(", ") : "aucune présence web",
  });

  /* ------------------------------ Signaux (15) ---------------------------- */
  let signalsScore = 0;
  const signalDetails: string[] = [];
  if (fields.rating !== null) {
    if (fields.rating >= 4.2) {
      signalsScore += 5;
      signalDetails.push(`note ${fields.rating.toFixed(1)}/5`);
    } else if (fields.rating >= 3.5) {
      signalsScore += 3;
      signalDetails.push(`note ${fields.rating.toFixed(1)}/5`);
    }
  }
  if (fields.reviewsCount !== null) {
    if (fields.reviewsCount >= 20) {
      signalsScore += 5;
      signalDetails.push(`${fields.reviewsCount} avis`);
    } else if (fields.reviewsCount >= 5) {
      signalsScore += 3;
      signalDetails.push(`${fields.reviewsCount} avis`);
    } else if (fields.reviewsCount >= 1) {
      signalsScore += 1;
      signalDetails.push(`${fields.reviewsCount} avis`);
    }
  }
  if (fields.followers !== null) {
    if (fields.followers >= 1000) {
      signalsScore += 4;
      signalDetails.push(`${fields.followers} abonnés`);
    } else if (fields.followers >= 100) {
      signalsScore += 2;
      signalDetails.push(`${fields.followers} abonnés`);
    }
  }
  if (fields.description.length >= 50) {
    signalsScore += 2;
    signalDetails.push("description détaillée");
  }
  signalsScore = Math.min(15, signalsScore);
  if (signalsScore >= 8) strengths.push("signaux d'activité solides");
  criteria.push({
    key: "signals",
    label: "Signaux",
    score: signalsScore,
    max: 15,
    detail: signalDetails.length ? signalDetails.join(", ") : "peu de signaux d'activité",
  });

  /* --------------------------- Qualité du site (10) ----------------------- */
  let siteScore = 0;
  const siteDetails: string[] = [];
  if (enrichment?.siteStatus === "active") {
    if (/^https:\/\//i.test(fields.website)) {
      siteScore += 2;
      siteDetails.push("HTTPS");
    }
    if (enrichment.siteTitle) {
      siteScore += 2;
      siteDetails.push("titre présent");
    }
    if (enrichment.siteDescription) {
      siteScore += 3;
      siteDetails.push("description présente");
    }
    if (enrichment.siteHasContactForm) {
      siteScore += 2;
      siteDetails.push("formulaire de contact");
    }
    if (enrichment.siteEmails.length > 0) {
      siteScore += 1;
      siteDetails.push("email sur le site");
    }
    siteScore = Math.min(10, siteScore);
  } else if (fields.website) {
    siteDetails.push("site non analysé ou inaccessible");
  }
  criteria.push({
    key: "site",
    label: "Qualité du site",
    score: siteScore,
    max: 10,
    detail: siteDetails.length ? siteDetails.join(", ") : "non applicable",
  });

  /* ---------------------------- Éliminatoires ----------------------------- */
  const exclusionHit = brief.exclusions.find((exclusion) => {
    const tokens = scoreTokens(exclusion);
    return tokens.length > 0 && tokens.every((token) => textAll.includes(token));
  });
  if (exclusionHit) {
    disqualifiers.push(`critère d'exclusion repéré (« ${exclusionHit} »)`);
  }
  const hasUsableEmail = Boolean(email && isValidEmail(email) && enrichment?.emailStatus !== "invalid");
  const hasUsablePhone = Boolean(phoneNormalized && enrichment?.phoneStatus !== "invalid");
  const hasWebPresence = Boolean(
    fields.website || fields.facebook || fields.linkedin || fields.instagram,
  );
  if (!hasUsableEmail && !hasUsablePhone && !hasWebPresence) {
    disqualifiers.push("aucune coordonnée ni présence web vérifiable");
  }

  const disqualified = disqualifiers.length > 0;
  let score = disqualified
    ? 0
    : Math.min(
        100,
        Math.max(
          0,
          Math.round(criteria.reduce((sum, criterion) => sum + criterion.score, 0)),
        ),
      );
  const level = levelFromScore(score, disqualified);

  let reason: string;
  if (disqualified) {
    reason = `Écarté : ${disqualifiers.join(" ; ")}.`;
  } else {
    const strongPart = strengths.length
      ? `Points forts : ${Array.from(new Set(strengths)).slice(0, 4).join(", ")}.`
      : "Aucun signal fort détecté.";
    const weakPart = weaknesses.length
      ? ` À vérifier : ${Array.from(new Set(weaknesses)).slice(0, 3).join(", ")}.`
      : "";
    reason = `${strongPart}${weakPart}`;
  }
  reason = reason.charAt(0).toUpperCase() + reason.slice(1);

  const breakdown: ResearchScoreBreakdown = {
    total: score,
    criteria,
    disqualifiers,
    strengths: Array.from(new Set(strengths)),
    weaknesses: Array.from(new Set(weaknesses)),
  };
  return { score, level, reason, breakdown };
}
