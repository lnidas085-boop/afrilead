import { promises as dns } from "node:dns";
import { isValidEmail } from "../links";
import { normalizePhone } from "../phone";
import type {
  ResearchCandidateEnrichment,
  ResearchEmailStatus,
  ResearchPhoneStatus,
  ResearchSiteStatus,
} from "../types";
import {
  extractEmailsFromText,
  extractPhonesFromText,
  type CandidateFields,
} from "./normalize";

/**
 * Enrichissement des candidats avant qualification :
 * - vérification syntaxique + MX de l'email ;
 * - normalisation du téléphone selon le pays du profil ;
 * - lecture légère du site officiel (titre, description, contacts, réseaux, formulaire).
 *
 * Aucune donnée n'est inventée : tout provient du candidat ou de sa page web publique.
 */

const EMAIL_MX_TIMEOUT_MS = 3_000;
const SITE_TIMEOUT_MS = 6_000;
const MAX_HTML_CHARS = 250_000;

const ROLE_LOCAL_PARTS = new Set([
  "admin", "contact", "hello", "info", "infos", "mail", "sales", "support", "service",
  "commercial", "commerciaux", "accueil", "direction", "secretariat", "office", "team",
  "equipe", "billing", "facturation", "jobs", "rh", "careers", "marketing", "communication",
]);

const mxCache = new Map<string, Promise<boolean>>();

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

async function domainHasMx(domain: string): Promise<boolean> {
  const key = domain.toLowerCase();
  let pending = mxCache.get(key);
  if (!pending) {
    pending = withTimeout(
      dns.resolveMx(key).then(
        (records) => records.length > 0,
        () => false,
      ),
      EMAIL_MX_TIMEOUT_MS,
      false,
    );
    mxCache.set(key, pending);
  }
  return pending;
}

export async function verifyEmailAddress(email: string): Promise<{
  status: ResearchEmailStatus;
  domain: string;
  mx: boolean;
}> {
  const value = email.trim().toLowerCase();
  if (!value || !isValidEmail(value)) {
    return { status: "invalid", domain: "", mx: false };
  }
  const domain = value.split("@")[1] ?? "";
  const mx = await domainHasMx(domain);
  if (!mx) return { status: "no_mx", domain, mx: false };
  const local = value.split("@")[0] ?? "";
  const isRole = ROLE_LOCAL_PARTS.has(local) || /^(contact|info|hello|admin)[._-]/i.test(local);
  return { status: isRole ? "role" : "valid", domain, mx: true };
}

function verifyPhoneNumber(raw: string, countryCode: string): {
  status: ResearchPhoneStatus;
  normalized: string;
} {
  const value = raw.trim();
  if (!value) return { status: "unverified", normalized: "" };
  const normalized = normalizePhone(value, countryCode) ?? "";
  return normalized
    ? { status: "valid", normalized }
    : { status: "invalid", normalized: "" };
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function cleanHtmlText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetaDescription(html: string): string {
  const patterns = [
    /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      const value = decodeEntities(match[1]).replace(/\s+/g, " ").trim();
      if (value) return value.slice(0, 400);
    }
  }
  return "";
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return "";
  return decodeEntities(match[1]).replace(/\s+/g, " ").trim().slice(0, 200);
}

function extractSocial(html: string, network: "facebook" | "linkedin" | "instagram"): string {
  const regex = new RegExp(
    `https?:\\/\\/(?:www\\.)?${network}\\.com\\/[A-Za-z0-9_\\-./?=&%#@]+`,
    "i",
  );
  const match = html.match(regex);
  return match?.[0] ? match[0].replace(/[),.;"']+$/, "").slice(0, 500) : "";
}

type SiteInfo = {
  status: ResearchSiteStatus;
  statusCode: number | null;
  title: string;
  description: string;
  emails: string[];
  phones: string[];
  facebook: string;
  linkedin: string;
  instagram: string;
  hasContactForm: boolean;
};

function emptySite(status: ResearchSiteStatus, statusCode: number | null = null): SiteInfo {
  return {
    status,
    statusCode,
    title: "",
    description: "",
    emails: [],
    phones: [],
    facebook: "",
    linkedin: "",
    instagram: "",
    hasContactForm: false,
  };
}

async function fetchSiteInfo(url: string): Promise<SiteInfo> {
  if (!url) return emptySite("none");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SITE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; AfriLeadBot/1.0; +https://afrilead-ten.vercel.app)",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    const statusCode = response.status;
    if (!response.ok) return emptySite("unreachable", statusCode);
    const raw = (await response.text()).slice(0, MAX_HTML_CHARS);
    const text = cleanHtmlText(raw);
    const metaDescription = extractMetaDescription(raw);
    const title = extractTitle(raw);
    const description = metaDescription || text.slice(0, 320);
    const emails = extractEmailsFromText(raw, 5);
    const phones = extractPhonesFromText(text.slice(0, 60_000), 3);
    const hasContactForm =
      /<form[\s\S]{0,2000}?(?:type=["']email["']|name=["'](?:email|mail|message|contact)["'])/i.test(raw) ||
      /<form[\s\S]{0,2000}?<\/form>/i.test(raw);
    return {
      status: "active",
      statusCode,
      title,
      description,
      emails,
      phones,
      facebook: extractSocial(raw, "facebook"),
      linkedin: extractSocial(raw, "linkedin"),
      instagram: extractSocial(raw, "instagram"),
      hasContactForm,
    };
  } catch {
    return emptySite("unreachable");
  } finally {
    clearTimeout(timer);
  }
}

export type CandidateEnrichmentResult = {
  fields: CandidateFields;
  enrichment: ResearchCandidateEnrichment;
};

export async function enrichCandidate(
  input: CandidateFields,
  countryCode: string,
): Promise<CandidateEnrichmentResult> {
  const fields: CandidateFields = { ...input };
  const site = fields.website ? await fetchSiteInfo(fields.website) : emptySite("none");

  // Complète uniquement les champs absents, sans écraser une donnée déjà fournie par la source.
  if (site.emails.length > 0 && !isValidEmail(fields.email)) {
    fields.email = site.emails[0];
  }
  if (site.phones.length > 0 && !normalizePhone(fields.phone, countryCode)) {
    fields.phone = site.phones[0];
  }
  if (site.facebook && !fields.facebook) fields.facebook = site.facebook;
  if (site.linkedin && !fields.linkedin) fields.linkedin = site.linkedin;
  if (site.instagram && !fields.instagram) fields.instagram = site.instagram;
  if (site.description && fields.description.trim().length < 40) {
    fields.description = site.description.slice(0, 1500);
  }

  const emailInfo = fields.email
    ? await verifyEmailAddress(fields.email)
    : { status: "unverified" as ResearchEmailStatus, domain: "", mx: false };
  const phoneInfo = verifyPhoneNumber(fields.phone, countryCode);

  const enrichment: ResearchCandidateEnrichment = {
    emailStatus: emailInfo.status,
    emailDomain: emailInfo.domain,
    emailMx: emailInfo.mx,
    phoneStatus: phoneInfo.status,
    phoneNormalized: phoneInfo.normalized,
    siteStatus: site.status,
    siteStatusCode: site.statusCode,
    siteTitle: site.title,
    siteDescription: site.description,
    siteEmails: site.emails,
    sitePhones: site.phones,
    siteHasContactForm: site.hasContactForm,
    checkedAt: new Date().toISOString(),
  };

  return { fields, enrichment };
}

/** Enrichit une liste limitée de candidats avec une concurrence contrôlée. */
export async function enrichCandidatesBatch(
  entries: { fields: CandidateFields }[],
  countryCode: string,
  concurrency = 6,
): Promise<CandidateEnrichmentResult[]> {
  const results: CandidateEnrichmentResult[] = new Array(entries.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await enrichCandidate(entries[index].fields, countryCode);
    }
  });
  await Promise.all(workers);
  return results;
}
