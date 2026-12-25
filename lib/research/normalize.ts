import { isValidEmail } from "../links";
import { phoneKey } from "../phone";
import type { ResearchBrief, ResearchCandidateLevel, ResearchSource } from "../types";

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

export function extractEmailFromText(text: string): string {
  const matches = text.match(EMAIL_REGEX) ?? [];
  for (const raw of matches) {
    const email = raw.trim().toLowerCase();
    if (!isValidEmail(email)) continue;
    if (/\.(png|jpe?g|gif|webp|svg|ico|css|js)$/i.test(email)) continue;
    if (/(sentry|wixpress|example\.(com|org)|domain\.com|email\.com)/i.test(email)) continue;
    return email.slice(0, 254);
  }
  return "";
}

function extractPhoneFromText(text: string): string {
  const matches = text.match(/(?:\+?\d[\d\s.\-()]{7,18}\d)/g) ?? [];
  for (const match of matches) {
    const value = match.trim();
    const digits = value.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (!/^(?:\+|00|0)/.test(value)) continue;
    return value.slice(0, 50);
  }
  return "";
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
};

export function scoreCandidateByRules(fields: CandidateFields, brief: ResearchBrief): RuleScore {
  let score = 0;
  const reasons: string[] = [];

  if (fields.email && isValidEmail(fields.email)) {
    score += 30;
    reasons.push("email direct");
  }
  const phoneDigits = fields.phone.replace(/\D/g, "");
  if (phoneDigits.length >= 9) {
    score += 20;
    reasons.push("téléphone");
  }
  if (fields.website) {
    score += 20;
    reasons.push("site web");
  }
  if (fields.facebook) {
    score += 5;
    reasons.push("page Facebook");
  }
  if (fields.linkedin) {
    score += 5;
    reasons.push("profil LinkedIn");
  }
  if (fields.instagram && !fields.facebook && !fields.linkedin) {
    score += 3;
    reasons.push("page Instagram");
  }
  if (fields.rating !== null) {
    if (fields.rating >= 4.2) {
      score += 10;
      reasons.push(`note ${fields.rating.toFixed(1)}/5`);
    } else if (fields.rating >= 3.5) {
      score += 6;
      reasons.push(`note ${fields.rating.toFixed(1)}/5`);
    } else {
      reasons.push(`note ${fields.rating.toFixed(1)}/5`);
    }
  }
  if (fields.reviewsCount !== null) {
    if (fields.reviewsCount >= 20) {
      score += 8;
      reasons.push(`${fields.reviewsCount} avis`);
    } else if (fields.reviewsCount >= 5) {
      score += 4;
      reasons.push(`${fields.reviewsCount} avis`);
    } else if (fields.reviewsCount >= 1) {
      score += 2;
      reasons.push(`${fields.reviewsCount} avis`);
    }
  }
  if (fields.followers !== null) {
    if (fields.followers >= 1000) {
      score += 5;
      reasons.push(`${fields.followers} abonnés`);
    } else if (fields.followers >= 100) {
      score += 3;
      reasons.push(`${fields.followers} abonnés`);
    }
  }
  if (fields.description.length >= 50) {
    score += 4;
    reasons.push("description détaillée");
  }

  const locationTokens = normalizeToken(brief.location)
    .split(" ")
    .filter((token) => token.length >= 3);
  const geoText = normalizeToken(`${fields.city} ${fields.address}`);
  if (locationTokens.length && geoText && locationTokens.some((token) => geoText.includes(token))) {
    score += 8;
    reasons.push("zone correspondante");
  }

  const sectorTokens = normalizeToken(brief.sector)
    .split(" ")
    .filter((token) => token.length >= 4);
  const textAll = normalizeToken(`${fields.name} ${fields.sector} ${fields.description}`);
  if (sectorTokens.length && sectorTokens.some((token) => textAll.includes(token))) {
    score += 6;
    reasons.push("secteur correspondant");
  }

  const exclusionHit = brief.exclusions.find((exclusion) => {
    const tokens = normalizeToken(exclusion)
      .split(" ")
      .filter((token) => token.length >= 3);
    return tokens.length > 0 && tokens.every((token) => textAll.includes(token));
  });
  if (exclusionHit) {
    score = Math.max(0, score - 35);
    reasons.push(`critère d'exclusion repéré (« ${exclusionHit} »)`);
  }

  score = Math.min(100, Math.max(0, Math.round(score)));
  const level: ResearchCandidateLevel = score >= 65 ? "qualified" : score >= 35 ? "review" : "low";
  let reason = reasons.length
    ? reasons.join(", ")
    : "aucune coordonnée ni site détecté : à vérifier manuellement";
  reason = reason.charAt(0).toUpperCase() + reason.slice(1) + ".";
  return { score, level, reason };
}
